import * as core from '@actions/core';
import { printBanner, versionLine } from './banner.js';
import { getRunContext, RunContext } from './context.js';
import { getActionInputs, readOrchestrationStepRef, OIDC_AUDIENCE, escapeHtml } from './utils.js';
import { getConsumerKeys, encryptPayload } from './shield.js';
import { chooseEnvelopeVersion } from './shield-version.js';
import { sendEvent } from './api-client.js';
import { runOrchestration } from './orchestrate.js';
import {
  ActionInputs,
  EventRequest,
  EventResponse,
  ShieldEnvelope,
  ShieldEnvelopeV2,
  ShieldEventBinding,
} from './types.js';

/** The event type of a run that reports an orchestration step's outputs. */
const STEP_OUTPUT_EVENT_TYPE = 'orchestration-step-output';

export async function run(): Promise<void> {
  try {
    // 0. The logo (show-logo) and the version that ran, before anything that can fail (spec 188)
    printBanner();

    // 1. Get inputs
    const inputs = getActionInputs();
    const run = getRunContext();
    core.info(`Orchestrate: ${inputs.orchestrate}`);

    // Whoever pins keys expects encryption, and neither of these paths encrypts.
    if (inputs.shieldKeyPins && (inputs.orchestrate || !inputs.shield)) {
      core.warning(
        `shield-key-pins is ignored ${inputs.orchestrate ? 'with orchestrate: true' : 'without shield: true'}: ` +
          'the payload is not encrypted and no key is checked.'
      );
    }

    // 2. Get OIDC token (used by both paths)
    const oidcToken = await core.getIDToken(OIDC_AUDIENCE);
    core.setSecret(oidcToken);
    core.info('✅ OIDC token obtained');

    // ── Orchestration path ──────────────────────────────────────────────────
    if (inputs.orchestrate) {
      await runOrchestration(inputs, oidcToken);
      return;
    }

    // ── Standard (v2) path ──────────────────────────────────────────────────
    // Auto-detect orchestration context early — provider workflows reporting
    // step outputs don't need event-type when _zekt context is present.
    const orchestrationStepRef = readOrchestrationStepRef();
    if (orchestrationStepRef) {
      core.info(`🔗 Orchestration context detected — execution_id: ${orchestrationStepRef.execution_id}, step_id: ${orchestrationStepRef.step_id}`);
    }

    if (!inputs.eventType && !orchestrationStepRef) {
      throw new Error('"event-type" input is required when orchestrate is false and not in orchestration context');
    }

    // A step-output report (no `event-type`) that asks for Shield encrypts with THIS repository's subscriber keys,
    // because that is what POST /api/shield/keys answers for the repository the action runs in. The orchestration
    // requester is not among them, so it receives an envelope it holds no key for. A warning rather than a refusal:
    // the step output still reaches Zekt, and a provider may have subscribers of its own that do want it.
    if (inputs.shield && !inputs.eventType) {
      core.warning(
        'shield: true with no event-type: this run reports orchestration step outputs, and Shield encrypts them ' +
          "for this repository's own Shield subscribers, not for the repository that requested the step — which " +
          'therefore receives an envelope it cannot decrypt. Report step outputs in plaintext by leaving shield ' +
          'unset; Shield does not cover step outputs.'
      );
    }

    if (inputs.eventType) {
      core.info(`Event Type: ${inputs.eventType}`);
    }
    core.info(`Shield: ${inputs.shield}`);

    // 3. Parse payload
    let payloadObject: unknown;
    try {
      payloadObject = JSON.parse(inputs.payload);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new Error(`Invalid JSON payload: ${errorMessage}`, { cause: error });
    }

    const eventType = inputs.eventType || STEP_OUTPUT_EVENT_TYPE;
    const workflowRunId = run.runId.toString();

    // 4. Shield encryption (if enabled)
    let finalPayload: unknown | ShieldEnvelope | ShieldEnvelopeV2 = payloadObject;

    if (inputs.shield) {
      core.info('🛡️ Shield encryption enabled');

      // Get consumer keys
      const consumerKeys = await getConsumerKeys(
        inputs.zektApiUrl,
        oidcToken,
        run.repository
      );

      core.info(`📋 Retrieved ${consumerKeys.length} consumer keys`);

      if (consumerKeys.length === 0) {
        throw new Error(
          'Shield encryption requested but no consumers have uploaded a public key. ' +
          'Upload consumer public keys in the Zekt dashboard (Settings > Shield/Consumer Keys) before enabling Shield.'
        );
      }

      // A consumer compares a broadcast's values with the event it received, so they are the ones posted below. For a
      // step output Zekt's decrypt step expects this event type, also when the run sets an event-type of its own.
      const boundTo: ShieldEventBinding = orchestrationStepRef
        ? { eventType: STEP_OUTPUT_EVENT_TYPE, workflowRunId, stepId: orchestrationStepRef.step_id }
        : { eventType, workflowRunId };
      const version = chooseEnvelopeVersion(consumerKeys, inputs.shieldEnvelopeVersion);

      finalPayload = await encryptPayload(
        payloadObject,
        consumerKeys,
        inputs.shieldKeyPins,
        version === 2 ? boundTo : undefined
      );
      core.info('✅ Payload encrypted successfully');
    }

    // 5. Build event request
    const eventRequest: EventRequest = {
      eventType,
      repository: run.repository,
      workflowRunId,
      triggeredBy: run.actor,
      commitSha: run.sha,
      ref: run.ref,
      workflow: run.workflow,
      payload: finalPayload,
      timestamp: new Date().toISOString(),
      // omit key entirely when null so existing backend ignores the absence
      ...(orchestrationStepRef && { orchestration_step_ref: orchestrationStepRef }),
    };

    // 6. Send to Zekt
    const response = await sendEvent(inputs.zektApiUrl, oidcToken, eventRequest);

    // 7. Set outputs
    core.setOutput('event-id', response.eventId || '');
    core.setOutput('status', response.success ? 'success' : 'failed');
    core.setOutput('consumers-notified', response.consumersNotified || 0);

    // 8. Write job summary
    await writeJobSummary(inputs, run, response, inputs.shield);

    core.info('✅ Event sent successfully');
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    core.error(`❌ Failed: ${errorMessage}`);
    // `status` is documented as success/failed. Setting it on failure lets a `continue-on-error` caller branch on it,
    // and lets CI tell "the action loaded and failed" from "action.yml never loaded" (spec 187, 3.7.1 incident).
    core.setOutput('status', 'failed');
    throw error;
  }
}

async function writeJobSummary(
  inputs: ActionInputs,
  run: RunContext,
  response: EventResponse,
  shieldEnabled: boolean
): Promise<void> {
  await core.summary
    .addHeading('Zekt Event Delivery')
    .addTable([
      [
        { data: 'Property', header: true },
        { data: 'Value', header: true },
      ],
      // Caller- and Zekt-supplied cells reach the summary as HTML unless escaped (escapeHtml; review finding L9).
      ['Event Type', escapeHtml(inputs.eventType)],
      [
        'Repository',
        escapeHtml(run.repository),
      ],
      ['Workflow', escapeHtml(run.workflow)],
      ['Run ID', run.runId.toString()],
      ['Shield', shieldEnabled ? '🛡️ Enabled' : 'Disabled'],
      ['Status', response.success ? '✅ Success' : '❌ Failed'],
      ['Event ID', escapeHtml(response.eventId || 'N/A')],
      ['Consumers Notified', (response.consumersNotified || 0).toString()],
      // The build that ran, as the log's first line says it (spec 188 Phase 3). The ref is the runner's, still escaped.
      ['zekt-action', escapeHtml(versionLine())],
    ])
    .addRaw('<hr>')
    .addRaw(
      '_Sent via [Zekt Action](https://github.com/zekt-dev-org/zekt-action)_'
    )
    .write();
}
