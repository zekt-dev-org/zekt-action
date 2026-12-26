import type { ShieldKeyPins } from './shield-pins.js';
import type { ShieldEnvelopeVersionInput } from './shield-version.js';

// ============================================================================
// Action Inputs
// ============================================================================

export interface ActionInputs {
  eventType: string;
  payload: string;
  zektApiUrl: string;
  orchestrationApiUrl: string;
  shield: boolean;
  orchestrate: boolean;
  executionMode: string;
  wait: boolean;
  /** The raw `wait-timeout-minutes` input; read only under `wait: true` (see parseWaitTimeoutMinutes). */
  waitTimeoutMinutes?: string;
  /** `shield-key-pins`, parsed; undefined when unset (spec 187 Phase 7b). */
  shieldKeyPins?: ShieldKeyPins;
  /** `shield-envelope-version`; undefined means auto (spec 187 Phase 7c). */
  shieldEnvelopeVersion?: ShieldEnvelopeVersionInput;
  /** `mask-step-outputs`: register every step output value as a secret before writing it (spec 187 Phase 4). */
  maskStepOutputs?: boolean;
}

// ============================================================================
// Shield API Types
// ============================================================================

export interface ShieldKeysRequest {
  repository: string;
}

export interface ConsumerKey {
  consumerId: string;
  publicKey: string; // PEM format
  /** Zekt's own computation of the key's fingerprint; absent for a key it cannot read, and before spec 187 Phase 7b. */
  fingerprint?: string;
  /** When the consumer uploaded the key, ISO 8601. */
  uploadedAt?: string;
  /** The envelope versions the consumer declared it can decrypt; absent before spec 187 Phase 7c, which means [1]. */
  envelopeVersions?: number[];
}

export interface ShieldKeysResponse {
  keys: ConsumerKey[];
}

// ============================================================================
// Shield Envelope Types (hybrid: AES-256-GCM payload + RSA-OAEP wrapped key)
// ============================================================================

export interface ShieldEnvelope {
  type: 'zekt-shield-envelope';
  iv: string;         // standard base64, 12 bytes
  authTag: string;    // standard base64, 16 bytes
  ciphertext: string; // standard base64, AES-256-GCM of UTF-8 JSON payload
  recipients: Record<string, string>; // consumerId -> base64 RSA-OAEP-SHA256 wrapped AES key
}

/** Version 2: version 1 plus its version and the event it belongs to, authenticated with the payload (spec 187 § 11.4). */
export interface ShieldEnvelopeV2 extends ShieldEnvelope {
  version: 2;
  aad: string; // standard base64 of the UTF-8 JSON of a ShieldEventBinding
}

/**
 * What a version 2 envelope is bound to. The consumer compares it with the event it received, so it holds only what a
 * consumer is told: never the provider's repository, which Zekt withholds.
 */
export interface ShieldEventBinding {
  eventType: string;
  workflowRunId: string;
  /** Only for an orchestration step output. */
  stepId?: string;
}

// ============================================================================
// Event API Types
// ============================================================================

export interface EventRequest {
  eventType: string;
  repository: string;
  workflowRunId: string;
  triggeredBy: string;
  commitSha: string;
  ref: string;
  workflow: string;
  payload: unknown | ShieldEnvelope | ShieldEnvelopeV2; // Any of them
  timestamp: string;
  orchestration_step_ref?: OrchestrationStepRef | null;
}

/**
 * The 200 body of POST /api/events/receive. The field names are Core's exactly —
 * JSON.parse is case-sensitive — and are pinned by
 * __tests__/fixtures/events-receive-response.json, a byte-identical copy of Core's
 * contract fixture. KP-ACTION-04.
 */
export interface EventResponse {
  success?: boolean;
  /** The event's correlation id; the value consumers receive as `zekt.correlationId`. */
  eventId?: string;
  /**
   * @deprecated Core does not answer a consumer count, so the `consumers-notified`
   * output reads `0`. The output is kept for compatibility and is removed in the
   * next major version.
   */
  consumersNotified?: number;
  message?: string;
  error?: string;
}

// ============================================================================
// Encryption Internal Types
// ============================================================================
// (Removed - using direct RSA-OAEP, no AES layer)

// ============================================================================
// Orchestration Types
// ============================================================================

export interface OrchestrationStepRef {
  execution_id: string;
  step_id: string;
}

export interface OrchestrationStepRef {
  execution_id: string;
  step_id: string;
}

export interface OrchestrationStep {
  step_id: string;
  service_slug: string;
  service_owner_name?: string;
  requested_by?: string;
  depends_on?: string[];
  input: Record<string, unknown>;
  // spec 162: a step may carry a condition the GitHub runner already evaluated.
  // Strict JSON boolean — validated by Core, not here (see ZA3 / the rule below).
  condition?: boolean;
  // spec 162: display-only text shown with the condition. Never evaluated.
  condition_description?: string;
  // Forwarded verbatim before this release but never declared; declared now so
  // the pass-through is visible in the type rather than only in the cast.
  timeout_minutes?: number;
  input_schema_version?: string;
}

export interface OrchestrationPayload {
  default_service_owner?: string;
  execution_mode?: string;
  strict_output_schema_resolution?: boolean;
  services: OrchestrationStep[];
}

export interface SubmitOrchestrationRequest {
  workflow_run_id: number;
  execution_mode: string;
  default_service_owner?: string;
  strict_output_schema_resolution?: boolean;
  services: OrchestrationStep[];
}

export interface SubmitOrchestrationResponse {
  execution_id: string;
  // Advisory messages from the backend (spec 113/115). Absent when there are none;
  // never fails the run — surfaced as ::warning:: annotations only.
  warnings?: string[];
  // spec 162: 'completed' already at submit when every step was excluded and
  // nothing was dispatched. Otherwise the execution's opening status.
  status?: string;
}

export interface OrchestrationStepStatus {
  step_id: string;
  /**
   * Stored step status. Known values: pending, dispatched, running, completed,
   * failed, skipped, timed_out and — spec 162 — `excluded`, which is terminal
   * and is never a failure (D4). Deliberately `string`: a status Core adds later
   * must not become a compile error here, and must still be reported verbatim.
   */
  status: string;
  outputs?: Record<string, unknown>;
  // spec 162. Present only on a step that was conditioned or excluded; on a
  // cascade-excluded step `condition` is present and null. Treat absent and
  // null alike.
  condition?: boolean | null;
  condition_description?: string | null;
  /**
   * Why the step was excluded. Known values: `condition_false` (its own
   * condition was false) and `dependency_excluded` (cascade, D3). Deliberately
   * `string`, not a union (F1): a reason Core adds later must still log.
   */
  exclusion_reason?: string | null;
  // Step id of the conditioned step at the root of the cascade. Only on
  // `dependency_excluded`.
  excluded_by?: string | null;
}

export interface OrchestrationStatusResponse {
  execution_id: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'timed_out' | 'cancelled';
  steps: OrchestrationStepStatus[];
  // spec 162: present only when at least one step was excluded.
  excluded_steps?: number;
}
