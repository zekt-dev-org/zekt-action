# Schemas

JSON Schemas for the request bodies this action sends to Zekt. They describe the wire format; the action does not
load them at run time, and the backend's own validation is what decides.

| File | Describes |
|---|---|
| `submit-orchestration-request.schema.json` | The `orchestrate: true` payload sent to `POST /api/orchestration/submit` |
| `register-run-extension.schema.json` | The orchestration fields added to `POST /api/zekt/register-run` (`orchestration_step_ref`, set when a provider workflow runs as an orchestration step) |

Keep `submit-orchestration-request.schema.json` in step with `OrchestrationStep` in `src/types.ts`: a field the
backend accepts but the schema does not declare is refused by `additionalProperties: false`.

Both came from Zekt spec 113 (orchestration), which is closed. Its zekt-action brief is in git history
(`1d8132d:specs/113-true-github-orchestration/zekt-action-v3-brief.md`); the rules are in Core's
`docs/decisions/orchestration.md`.
