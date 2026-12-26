import * as core from '@actions/core';
import * as fs from 'fs';
import { ActionInputs, OrchestrationStepRef } from './types.js';
import { parseShieldKeyPins } from './shield-pins.js';
import { parseShieldEnvelopeVersion } from './shield-version.js';
import { DEFAULT_ORCHESTRATION_API_URL, DEFAULT_ZEKT_API_URL, validateApiUrl } from './hosts.js';

/** The OIDC audience Core validates. Shared, so a token re-minted mid-run asks for the same one. */
export const OIDC_AUDIENCE = 'api://zekt';

/**
 * Get and validate action inputs
 */
export function getActionInputs(): ActionInputs {
  const eventType = core.getInput('event-type', { required: false }) || '';
  const payload = core.getInput('payload', { required: false }) || '{}';
  const zektApiUrl = validateApiUrl(
    'zekt-api-url',
    core.getInput('zekt-api-url', { required: false }) || DEFAULT_ZEKT_API_URL
  );
  const orchestrationApiUrl = validateApiUrl(
    'orchestration-api-url',
    core.getInput('orchestration-api-url', { required: false }) || DEFAULT_ORCHESTRATION_API_URL
  );
  const shieldInput = core.getInput('shield', { required: false });
  const orchestrateInput = core.getInput('orchestrate', { required: false });
  const executionMode = core.getInput('execution_mode', { required: false }) || 'sequential';
  const waitInput = core.getInput('wait', { required: false });
  const waitTimeoutMinutes = core.getInput('wait-timeout-minutes', { required: false });
  const maskStepOutputs = core.getInput('mask-step-outputs', { required: false }) === 'true';

  const shieldKeyPins = parseShieldKeyPins(core.getInput('shield-key-pins', { required: false }) || '');
  const shieldEnvelopeVersion = parseShieldEnvelopeVersion(core.getInput('shield-envelope-version', { required: false }) || '');

  const shield = shieldInput === 'true';
  const orchestrate = orchestrateInput === 'true';
  const wait = waitInput === 'true';

  return {
    eventType,
    payload,
    zektApiUrl,
    orchestrationApiUrl,
    shield,
    shieldKeyPins,
    shieldEnvelopeVersion,
    orchestrate,
    executionMode,
    wait,
    waitTimeoutMinutes,
    maskStepOutputs,
  };
}

/**
 * Reads orchestration_step_ref from the GitHub event file when running inside
 * a repository_dispatch-triggered workflow that is part of an orchestration.
 * Returns null for all standard (non-orchestrated) runs.
 *
 * Wire format expected in client_payload._zekt.orchestration (camelCase):
 *   { executionId: string, stepId: string, requestorRepository?: string }
 * Returned ref (snake_case, per RegisterRunOrchestrationRef DTO):
 *   { execution_id: string, step_id: string }
 *
 * If _zekt.orchestration exists but is missing/empty on either required field,
 * a ::warning:: is emitted and null is returned (never send a partial ref —
 * the backend would accept it and then fail to advance the step).
 */
export function readOrchestrationStepRef(): OrchestrationStepRef | null {
  const eventName = process.env.GITHUB_EVENT_NAME;
  const eventPath = process.env.GITHUB_EVENT_PATH;

  if (eventName !== 'repository_dispatch' || !eventPath) {
    return null;
  }

  let event: unknown;
  try {
    event = JSON.parse(fs.readFileSync(eventPath, 'utf-8'));
  } catch {
    return null;
  }

  const orch = (event as { client_payload?: { _zekt?: { orchestration?: unknown } } })
    ?.client_payload?._zekt?.orchestration;

  if (!orch || typeof orch !== 'object') {
    return null;
  }

  const executionId = (orch as { executionId?: unknown }).executionId;
  const stepId = (orch as { stepId?: unknown }).stepId;
  const hasExec = typeof executionId === 'string' && executionId.length > 0;
  const hasStep = typeof stepId === 'string' && stepId.length > 0;

  if (hasExec && hasStep) {
    return { execution_id: executionId as string, step_id: stepId as string };
  }

  core.warning(
    '_zekt.orchestration present but incomplete (executionId and stepId required) — dropping orchestration_step_ref'
  );
  return null;
}

/**
 * core.summary.addTable wraps cell text in <td> without escaping it
 * (@actions/core summary.js). Caller-supplied values therefore reach the job
 * summary as HTML. spec 162 (ZA6) adds a free-text column
 * (condition_description), so every caller-supplied cell is escaped here.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * A response body reduced to plain text for a log line or an error message (CodeQL
 * js/incomplete-multi-character-sanitization):
 * - tags are stripped repeatedly until none is left, so a nested tag such as `<scr<script>ipt>` cannot leave
 *   `<script>` behind after one pass;
 * - any `<` or `>` still there (a broken tag) is dropped;
 * - whitespace is collapsed.
 */
export function toPlainText(body: string): string {
  let text = body;
  let previous: string;
  do {
    previous = text;
    text = text.replace(/<[^>]*>/g, '');
  } while (text !== previous);
  return text.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
}
