import * as core from '@actions/core';
import { OrchestrationStepStatus } from './types.js';

/**
 * Writes an orchestration's step outputs as action outputs, under `wait: true` (spec 187 Phase 4, SEC-2).
 *
 * The values come from the service's repository: usually another account, and possibly any workflow run in that
 * repository (KP-CORR-01). Zekt stores them as reported. They are untrusted input for the caller's workflow. This
 * module cannot make a value safe for a script (only `env:` does that, see SECURITY.md), but it keeps the output
 * *names* honest:
 *
 * - **Field names.** A field is written as `step_<id>_outputs_<field>` only when it matches OUTPUT_FIELD_RE. A dotted
 *   field is written and readable with bracket syntax, but a `$zekt{{ … }}` template cannot address it, because there
 *   `.` is a path separator; the charset agreed with Core for templates is TEMPLATE_FIELD_RE (A4.1).
 * - **Collisions.** `step_id` may contain `_`, so two pairs can produce one name. Step `a` with field `b_outputs_c`
 *   and step `a_outputs_b` with field `c` both make `step_a_outputs_b_outputs_c`. Such a name is written for neither
 *   pair (owner's choice, Q5). The same goes for a name the action writes itself (RESERVED_OUTPUT_NAMES, and every
 *   `step_<id>_status`).
 * - **Values.** Strings are written as they are. Objects and arrays are written as JSON (owner's choice, Q4), not as
 *   "[object Object]" or "1,2". Numbers, booleans and null are written with String().
 * - **`step_outputs`.** Every step's outputs, exactly as reported, in one JSON object read with `fromJSON()`. It has
 *   no flattening and no collisions. It is left out, with a warning, when it would exceed STEP_OUTPUTS_MAX_BYTES
 *   (GitHub allows 1 MB of outputs per job).
 */

/** The charset of a field written as its own output. */
export const OUTPUT_FIELD_RE = /^[a-zA-Z0-9_.-]{1,128}$/;

/** The charset of a top-level field a `$zekt{{ steps.<id>.outputs.<field> }}` template can address (A4.1). */
export const TEMPLATE_FIELD_RE = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Output names the action writes, or will write, itself. `resumed_from` and `attempt` are reserved for spec 184
 * (A4.6).
 */
export const RESERVED_OUTPUT_NAMES: readonly string[] = [
  'execution_id',
  'execution_status',
  'excluded_steps',
  'step_outputs',
  'resumed_from',
  'attempt',
];

export const STEP_OUTPUTS_MAX_BYTES = 900 * 1024;

export function encodeOutputValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value !== null && typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** A field name as it appears in a log line: quoted, and cut short if it is long. */
function shown(field: string): string {
  return JSON.stringify(field.length > 80 ? `${field.slice(0, 80)}…` : field);
}

/** Registers every non-empty string inside `value` with core.setSecret, and the encoded value itself. */
function mask(value: unknown): void {
  if (typeof value === 'string') {
    if (value !== '') core.setSecret(value);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const inner of Object.values(value)) mask(inner);
    const encoded = JSON.stringify(value);
    if (encoded !== '{}' && encoded !== '[]') core.setSecret(encoded);
    return;
  }
  if (value !== null && value !== undefined) core.setSecret(String(value));
}

export function writeStepOutputs(steps: OrchestrationStepStatus[], options: { mask: boolean }): void {
  const reserved = new Set<string>([...RESERVED_OUTPUT_NAMES, ...steps.map((s) => `step_${s.step_id}_status`)]);
  const byName = new Map<string, { stepId: string; field: string; value: unknown }[]>();
  const structured: Record<string, unknown> = {};

  for (const step of steps) {
    const outputs = step.outputs as unknown;
    if (outputs === undefined || outputs === null) continue;
    structured[step.step_id] = outputs;

    // Core returns an array or scalar output as reported (A4.3); older Core may not. Neither has fields to flatten.
    if (typeof outputs !== 'object' || Array.isArray(outputs)) {
      core.warning(
        `Step '${step.step_id}' reported outputs that are not a JSON object, so no step_${step.step_id}_outputs_* ` +
          'output is written for it. Read them from the step_outputs output.'
      );
      continue;
    }

    for (const [field, value] of Object.entries(outputs as Record<string, unknown>)) {
      if (!OUTPUT_FIELD_RE.test(field)) {
        core.warning(
          `Step '${step.step_id}' reported the output field ${shown(field)}, which is not 1-128 characters of ` +
            'a-z, A-Z, 0-9, _, - and ., so it is not written as its own output. Read it from the step_outputs output.'
        );
        continue;
      }
      const name = `step_${step.step_id}_outputs_${field}`;
      const entries = byName.get(name) ?? [];
      entries.push({ stepId: step.step_id, field, value });
      byName.set(name, entries);
    }
  }

  for (const [name, entries] of byName) {
    if (reserved.has(name)) {
      core.warning(
        `Step '${entries[0].stepId}' field ${shown(entries[0].field)} would be written as ${name}, a name this ` +
          'action writes itself, so it is not written. Read it from the step_outputs output.'
      );
      continue;
    }
    if (entries.length > 1) {
      const pairs = entries.map((e) => `step '${e.stepId}' field ${shown(e.field)}`).join(' and ');
      core.warning(
        `${pairs} would all be written as ${name}, so it is written for none of them. ` +
          'Read them from the step_outputs output.'
      );
      continue;
    }
    if (options.mask) mask(entries[0].value);
    core.setOutput(name, encodeOutputValue(entries[0].value));
  }

  const json = JSON.stringify(structured);
  if (Buffer.byteLength(json, 'utf8') > STEP_OUTPUTS_MAX_BYTES) {
    core.warning(
      `The step_outputs output would be ${Buffer.byteLength(json, 'utf8')} bytes, more than the ` +
        `${STEP_OUTPUTS_MAX_BYTES} this action writes (GitHub allows 1 MB of outputs per job), so it is not written.`
    );
    return;
  }
  if (options.mask) mask(structured);
  core.setOutput('step_outputs', json);
}
