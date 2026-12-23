# Zekt Event Action

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Let a GitHub workflow in one organization start workflows in others. This action sends an event, with a message of your
choice, to [Zekt](https://www.zekt.dev). When your workflow run finishes, Zekt delivers the event to every repository
whose subscription you have approved.

- **No secrets to store.** The action signs in with GitHub OIDC. You give no other organization a token, and need none
  from them.
- **You approve who receives it.** Nobody gets your events until you accept their subscription.
- **A message with context.** Attach a JSON payload, such as a version or an environment.
- **Multi-step orchestration.** Call several services in order and use one step's outputs in the next.
- **Optional end-to-end encryption.** With the Shield add-on, your workflow encrypts the payload for the subscribers who
  have uploaded a public key. Zekt passes on the ciphertext and never holds their private keys.

## Before you start

The action is free and open source. It needs the Zekt service, which is paid: see
[pricing](https://www.zekt.dev/zekt-pricing.html).

1. [Enable your repository](https://zekt-dev-org.github.io/zekt-docs/provider/enable-repository/) in Zekt as a provider.
   This installs the Zekt GitHub App on it. See
   [what the App can access, and why](https://zekt-dev-org.github.io/zekt-docs/security/github-access/).
2. [Allow the workflow and publish a service](https://zekt-dev-org.github.io/zekt-docs/provider/workflows-and-services/)
   that others can subscribe to.

Each subscriber needs Zekt too: an account, and the receiving repository
[enabled as a consumer](https://zekt-dev-org.github.io/zekt-docs/consumer/enable-repository/). They then
[request access](https://zekt-dev-org.github.io/zekt-docs/consumer/request-access/) to your service, and you approve it.

If you only trigger workflows inside your own organization, a GitHub App of your own is often enough.
[See how the options compare](https://www.zekt.dev/zekt-vs-alternatives.html).

## Quick Start

**1. Send an event from your workflow.** The job needs `permissions: id-token: write`.

```yaml
name: Deploy
on: [push]

jobs:
  deploy:
    runs-on: ubuntu-latest
    permissions:
      id-token: write   # lets the action sign in to Zekt with GitHub OIDC
      contents: read

    steps:
      - uses: actions/checkout@v4

      - name: Deploy application
        run: ./deploy.sh

      - name: Notify Zekt
        uses: zekt-dev-org/zekt-action@v3
        with:
          event-type: 'deployment-complete'
          payload: |
            {
              "version": "1.2.3",
              "environment": "production"
            }
```

**2. A subscriber's workflow starts, in its own repository.** It needs no Zekt action and no token. The workflow file
must be on the repository's default branch.

```yaml
name: React to a deployment
on:
  repository_dispatch:
    types: [deployment-complete]

jobs:
  react:
    runs-on: ubuntu-latest
    steps:
      - env:
          VERSION: ${{ github.event.client_payload.zekt.payload.version }}
        run: echo "Version $VERSION was deployed"
```

Zekt delivers one event per workflow run, after the run has finished, whether the run succeeded or failed. See
[One event per workflow run](#one-event-per-workflow-run).

## Inputs

| Input | Required | Default | Description |
|-------|----------|---------|-------------|
| `event-type` | When `orchestrate: false` | — | The event type to send (e.g. `deployment`, `release`) |
| `payload` | No | `{}` | JSON event payload **or** orchestration plan (see [Orchestration](#orchestration)) |
| `shield` | No | `false` | Enable end-to-end payload encryption. Not for orchestration step outputs: see [Provider Workflow: Reporting Outputs Back to Zekt](#provider-workflow-reporting-outputs-back-to-zekt) |
| `orchestrate` | No | `false` | When `true`, treat `payload` as a multi-step orchestration plan |
| `execution_mode` | No | `sequential` | Execution strategy; only evaluated when `orchestrate: true` |
| `wait` | No | `false` | Block until the orchestration reaches a terminal state (only when `orchestrate: true`). Use v3.3.5 or later: see [Minimum version for `wait: true`](#minimum-version-for-wait-true) |
| `wait-timeout-minutes` | No | `300` | With `wait: true`, stop waiting after this many whole minutes and fail the step. The orchestration is not cancelled (v3.3.3+) |
| `mask-step-outputs` | No | `false` | With `wait: true`, mask every step output value in this job's logs (v3.6.0+). Short values are masked wherever they appear |
| `shield-key-pins` | No | — | With `shield: true`, the consumer keys you accept, one `cust-<id>=SHA256:…` per line (v3.9.3+). See [Pinning consumer keys](#pinning-consumer-keys) |
| `shield-envelope-version` | No | `auto` | With `shield: true`, the envelope version to send: `auto`, `1` or `2` (v3.9.4+). See [Envelope version](#envelope-version) |
| `zekt-api-url` | No | `https://api.zekt.dev` | Zekt API URL for events and Shield keys. Before v3.7.0 the default was `https://fxdevzektapp.azurewebsites.net`, the same Zekt service, which keeps working when set explicitly. The run's OIDC token is sent here. See [API URL rules](#api-url-rules) |
| `orchestration-api-url` | No | `https://www.zekt.dev` | Zekt API URL for the orchestration endpoints. The same rules apply |
| `show-logo` | No | `false` | Print the Zekt logo at the top of the step's log (v3.8.0+). Display only: nothing that is sent changes. See [Version line and logo](#version-line-and-logo) |

### API URL rules

Both URL inputs receive the run's OIDC token, so from v3.5.0 the action checks them before anything is sent:

- **`https://` only.** `http://` is accepted only for `localhost`, `127.0.0.1` and `[::1]`, for a backend run
  locally. Any other `http://` URL fails the step, because the token would cross the network in clear text.
- **No credentials, query string or fragment** (`https://user:pass@…`, `?…`, `#…`).
- **A trailing `/` is dropped.**
- **Hosts.** Zekt's hosts are `www.zekt.dev`, `api.zekt.dev`, `fxdevzektapp.azurewebsites.net` and their staging
  counterparts (`staging.zekt.dev`, `api.staging.zekt.dev`, `fxstagzektapp.azurewebsites.net`). Any other host works,
  but the step logs a warning naming it.

## Outputs

| Output | Set when | Description |
|--------|----------|-------------|
| `event-id` | `orchestrate: false` | The correlation id of the sent event — the value consumers receive as `zekt.correlationId` |
| `status` | `orchestrate: false` | `success` or `failed` |
| `consumers-notified` | `orchestrate: false` | **Deprecated — removed in the next major version.** Zekt no longer answers a consumer count, so this is `0`. |
| `execution_id` | `orchestrate: true` | Orchestration execution ID (e.g. `exec-{uuid}`) |
| `execution_status` | `orchestrate: true` + `wait: true` | Terminal status: `completed` \| `failed` \| `timed_out` \| `cancelled`. Not set when the wait stopped on an unknown status or on `wait-timeout-minutes` |
| `step_outputs` | `orchestrate: true` + `wait: true` | **Recommended.** Every step's outputs as one JSON object, `{ "<step_id>": { "<field>": value } }`, exactly as reported. Read with `fromJSON()`. `{}` when no step reported outputs (v3.6.0+) |
| `step_{step_id}_outputs_{field}` | `orchestrate: true` + `wait: true` | Individual step output values; objects and arrays as JSON (v3.6.0+). See [Reading step outputs](#reading-step-outputs) |
| `step_{step_id}_status` | `orchestrate: true` + `wait: true` | Terminal status of that step: `completed` \| `excluded` \| `failed` \| `skipped` \| `timed_out` |
| `excluded_steps` | `orchestrate: true` + `wait: true` | Number of steps excluded by their conditions. Always written — `0` when none were |

### Reading step outputs

**Step outputs come from the service's repository, usually another account's: treat them as untrusted input.** Pass
them to a script through `env:`, never with `${{ }}` inside `run:`:

```yaml
- name: Use step outputs
  env:
    SUBSCRIPTION_ID: ${{ fromJSON(steps.orch.outputs.step_outputs)['create-sub'].subscription_id }}
  run: echo "Subscription ID: $SUBSCRIPTION_ID"
```

From v3.6.0 the per-field outputs follow these rules:

- **Which fields get their own output.** A field gets `step_{step_id}_outputs_{field}` only when its name is 1–128
  characters of `a-z A-Z 0-9 _ - .`. Any other field is skipped with a warning, and stays readable in `step_outputs`.
- **Dotted fields.** A field such as `x.y` gets an output, which you read with bracket syntax:
  `steps.orch.outputs['step_a_outputs_x.y']`. A `$zekt{{ steps.a.outputs.x.y }}` template cannot address it, because
  there `.` reads a *nested* field. Templates address top-level fields named with `a-z A-Z 0-9 _ -`.
- **Name collisions.** A `step_id` may contain `_`, so two step/field pairs can produce one name: step `a` with field
  `b_outputs_c`, and step `a_outputs_b` with field `c`. Such a name is written for neither pair, with a warning naming
  both. The same goes for a name the action writes itself: `step_{step_id}_status`, `execution_status`,
  `excluded_steps`, `step_outputs`, `resumed_from` and `attempt`. `step_outputs` never collides.
- **Values.** Objects and arrays are written as JSON, not as `[object Object]` or `1,2`.
- **`step_outputs` size.** It is left out, with a warning, above 900 KB. GitHub allows 1 MB of outputs per job.
- **Masking.** `mask-step-outputs: true` registers every value as a secret, so GitHub masks it in the job's logs.

---

## Standard Usage (Event Dispatch)

### Basic

```yaml
jobs:
  notify:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
      contents: read
    steps:
      - uses: zekt-dev-org/zekt-action@v3
        with:
          event-type: 'build-complete'
```

### One event per workflow run

**Zekt delivers at most one event per workflow run, and the first send wins.** A later send in the same run is
answered with success but **not delivered**: its `event-type` and `payload` are dropped. It returns the same `event-id`
as the first send. This applies across all jobs and matrix legs of the run. A re-run of the workflow counts as a new
run, and can send its own event.

The `event-id` is the run's correlation id, `<run id>-default`, or `<run id>-attempt<n>-default` from the second run
attempt on. It is what consumers receive as `zekt.correlationId`, and their de-duplication key.

Zekt delivers the event once the workflow run has **completed**, not at the moment the action sends it.

If you need to announce several things from one workflow, send **one** event with a payload that carries all of them,
or send each from its own workflow run:

```yaml
- uses: zekt-dev-org/zekt-action@v3
  with:
    event-type: 'release'
    payload: '{"build": "complete", "deployment": "production", "version": "1.4.0"}'
```

### With Custom Payload

```yaml
- uses: zekt-dev-org/zekt-action@v3
  with:
    event-type: 'deployment'
    payload: |
      {
        "version": "${{ github.sha }}",
        "environment": "production",
        "deployed_by": "${{ github.actor }}"
      }
```

### Capture Outputs

```yaml
- name: Send Event
  id: zekt
  uses: zekt-dev-org/zekt-action@v3
  with:
    event-type: 'release'
    payload: '{"version": "3.0.0"}'

- name: Show Results
  # Outputs reach the script through env:, never through ${{ }} inside run: (see SECURITY.md).
  # consumers-notified is deprecated and removed in the next major version: it is always 0.
  env:
    EVENT_ID: ${{ steps.zekt.outputs.event-id }}
    STATUS: ${{ steps.zekt.outputs.status }}
  run: |
    echo "Event ID: $EVENT_ID"
    echo "Status: $STATUS"
```

### With Shield Encryption

```yaml
- uses: zekt-dev-org/zekt-action@v3
  with:
    event-type: 'deployment'
    shield: true
    payload: |
      {
        "version": "1.0.0",
        "environment": "production"
      }
```

> 🛡️ **Shield** encrypts the payload so only subscribed consumers with registered keys can decrypt it.

From v3.9.2, the log names the key used for each consumer:

```text
✅ Wrapped AES key for consumer: cust-000003
🔑 Key fingerprint for cust-000003: SHA256:E7:B4:38:6E:…
```

The consumer sees the same fingerprint on its Shield page in Zekt. If the two differ, the payload was not encrypted for
the key that page shows. A consumer key that is not an SPKI RSA public key of at least 2048 bits fails the step, and
nothing is sent.

#### Pinning consumer keys

The consumers' public keys come from Zekt. From v3.9.3 you can tell the action which keys you accept, so that a replaced
key fails the step instead of getting your payload:

```yaml
- uses: zekt-dev-org/zekt-action@v3
  with:
    event-type: 'deployment'
    shield: true
    shield-key-pins: |
      cust-000003=SHA256:E7:B4:38:6E:06:3E:72:7C:42:6B:70:FB:02:93:54:F2:5A:2B:AA:37:50:C5:45:34:38:E5:81:EB:AA:E0:8C:84
    payload: '{"version": "1.0.0"}'
```

**Getting a fingerprint.** Ask the consumer for the one on their Shield page in Zekt, over a channel that is not Zekt.
Zekt also shows it to you under Provider → Subscribers, and the action logs it, but both come from the key Zekt serves:
pinning that value only guards against a later change.

**What happens on a run:**

| Case | Result |
|---|---|
| The key matches its pin | The log line ends in `(pinned)` |
| The key has another fingerprint | The step fails, and nothing is sent to anyone |
| A subscribed consumer has no pin | A warning, and the payload is encrypted for it |
| A pinned consumer has no key, or no active subscription | A warning |
| A line that is not a pin, or two different pins for one consumer | The step fails |
| The input is empty | No key is pinned |

**When a consumer replaces its key** (Zekt recommends every 90 days), your step fails until you update the pin. Agree the
date with them, confirm the new fingerprint, and change the line. Take care with a pin list kept in a variable: if the
variable is missing, the input is empty and nothing is pinned.

#### Envelope version

From v3.9.4 the action can send version 2 of the Shield envelope. Version 2 binds the encrypted payload to its event type
and workflow run, so an envelope taken from one event is refused when it arrives as another. Version 1 has no such binding.

A consumer can only read version 2 with a decrypt step that supports it. It declares that with a switch on its Shield page
in Zekt, which is off by default. All recipients of an event get the same envelope, so one consumer that has not declared
version 2 keeps the event on version 1.

| `shield-envelope-version` | Every consumer declared version 2 | At least one has not |
|---|---|---|
| `auto` (default) | Version 2 | Version 1, and the log names each consumer that has not |
| `1` | Version 1 | Version 1 |
| `2` | Version 2 | The step fails, naming each consumer that has not, and no event is sent |

The log says which version was used:

```text
📦 Shield envelope version: 1, because these consumers have not declared version 2: cust-000003
```

With `auto`, the version can change from one run to the next as consumers subscribe or change their switch. The decrypt
step on the Shield page reads both versions.

### Error Handling

Use `continue-on-error` with the `status` output to react to a failed delivery without failing the job:

```yaml
- name: Send to Zekt
  id: zekt
  uses: zekt-dev-org/zekt-action@v3
  with:
    event-type: 'notification'
    payload: '{"message": "Hello"}'
  continue-on-error: true

- name: Handle failure
  if: steps.zekt.outputs.status != 'success'
  run: echo "Event delivery failed!"
```

### Version line and logo

From v3.8.0, the first line of the step's log names the action version that ran and the ref the workflow used. With
`@v3`, the ref alone does not say which release ran, because `v3` moves with every release:

```
zekt-action 3.8.0 (zekt-dev-org/zekt-action@v3)
```

When the action runs from a local checkout (`uses: ./`), the line ends in `(local checkout)` instead. From v3.8.2, the
job summary shows the same text in a `zekt-action` row, under "Zekt Event Delivery" and under "Zekt Orchestration".

Set `show-logo: 'true'` to print the Zekt logo above that line. It only changes the log:

```yaml
- uses: zekt-dev-org/zekt-action@v3
  with:
    event-type: 'deployment'
    show-logo: 'true'
```

```
 _____ _____ _  _______
|__  /| ____| |/ /_   _|
  / / |  _| | ' /  | |
 / /_ | |___| . \  | |
/____||_____|_|\_\ |_|
zekt-action 3.8.0 (zekt-dev-org/zekt-action@v3)
```

---

## Orchestration

> **Requires `orchestrate: true`** — the standard event path is completely unchanged.

Orchestration lets a consumer workflow submit a **multi-step service chain** in a single action call. Zekt dispatches each step as a `repository_dispatch` event to the target service workflow, resolving inter-step output references at dispatch time.

### Orchestration Payload Schema

When `orchestrate: true`, the `payload` input must be a JSON object with a `services` array:

```json
{
  "default_service_owner": "platform-team-org",
  "services": [
    {
      "step_id": "create-sub",
      "service_slug": "new-azure-subscription",
      "requested_by": "dev-team-a",
      "input": {
        "billing_account": "ba-123",
        "display_name": "dev-team-a-sub"
      }
    },
    {
      "step_id": "create-rg",
      "service_slug": "new-azure-resource-group",
      "depends_on": ["create-sub"],
      "input": {
        "subscription_id": "$zekt{{ steps.create-sub.outputs.subscription_id }}"
      }
    },
    {
      "step_id": "create-kv",
      "service_slug": "new-azure-keyvault",
      "depends_on": ["create-rg"],
      "input": {
        "resource_group": "$zekt{{ steps.create-rg.outputs.resource_group_name }}"
      }
    }
  ]
}
```

#### Top-level fields

| Field | Required | Description |
|-------|----------|-------------|
| `services` | ✅ Yes | Ordered list of steps (1–20 items) |
| `default_service_owner` | See note | GitHub org name used for any step that omits `service_owner_name` |
| `execution_mode` | No | `"sequential"` (default). Overrides the `execution_mode` action input when set here. |
| `strict_output_schema_resolution` | No | Boolean, default `false`. When `true`, a `$zekt{{ steps.X.outputs.Y }}` reference fails the step at dispatch time if `Y` is not declared in service X's published step-output schema. Must be a JSON boolean — the string `"true"` is rejected. See [Strict Output Schema Resolution](#strict-output-schema-resolution). |

> **Owner resolution:** every step must have a service owner — either set directly on the step via `service_owner_name`, or inherited from the request-level `default_service_owner`. At least one of the two must be present.

#### Per-step fields

| Field | Required | Description |
|-------|----------|-------------|
| `step_id` | ✅ Yes | Unique caller-defined name (`^[a-zA-Z0-9_-]+$`, max 64 chars). Used in `depends_on` and output references. |
| `service_slug` | ✅ Yes | Immutable machine-readable service identifier (`^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$`). The only field used for routing — the human-readable name is never used. |
| `input` | ✅ Yes | Arbitrary JSON object passed to the target service. String values may contain `$zekt{{ steps.STEP_ID.outputs.FIELD }}` references to an earlier step's output — resolved by Zekt at dispatch time, **not** by this action. The `$zekt` prefix is required: see [Cross-Step Output References](#cross-step-output-references). |
| `service_owner_name` | See note | GitHub org name of the service owner. Overrides `default_service_owner` for this step. |
| `requested_by` | No | Informational team name (max 256 chars). Never used for auth or routing. |
| `depends_on` | No | Array of `step_id` values that must complete before this step is dispatched. Omit for linear chains — Zekt infers sequential ordering automatically. |
| `condition` | No | JSON boolean (`true` / `false`) deciding whether the step is included. Evaluated by the GitHub runner before the action sees it — write the expression **unquoted**. See [Step Conditions](#step-conditions). |
| `condition_description` | No | Display-only text shown with the condition in Zekt (max 200 chars). Never evaluated. Only allowed on a step that has a `condition`. |

> **`condition` and `condition_description` are optional and opt-in.** A plan that omits them runs exactly as it did
> on v3.2.0: the same request body, the same outputs, the same exit code, and a job summary with no `condition`
> column. Nothing about conditions appears until a step carries one.

### Cross-Step Output References

A step's `input` can use an earlier step's output. Write it with the **`$zekt` prefix**:

```json
{ "step_id": "create-rg", "depends_on": ["create-sub"],
  "input": { "subscription_id": "$zekt{{ steps.create-sub.outputs.subscription_id }}" } }
```

**Why the prefix.** `${{ … }}` is GitHub's own expression syntax, and GitHub evaluates it **inside your `with:`
block, before this action runs**. The step ids in an orchestration plan are Zekt steps, not GitHub workflow steps, so
there is nothing for GitHub to resolve — it substitutes an **empty string** and the plan reaches Zekt with
`"subscription_id": ""`. Nothing errors; the step is dispatched with a blank value and fails later, somewhere that
looks unrelated.

`$zekt{{ … }}` is not valid GitHub syntax, so the runner leaves it alone. It arrives intact, and Zekt resolves it at
dispatch time once the referenced step has reported. Dot paths work: `$zekt{{ steps.STEP_ID.outputs.a.b.c }}`.

| Where you are writing | Form | Who resolves it |
|---|---|---|
| Inside the orchestration `payload`, referring to a **Zekt step** | `$zekt{{ steps.X.outputs.Y }}` | Zekt, at dispatch time |
| In your workflow, referring to a **GitHub step** (including this action's own outputs) | `${{ steps.zekt.outputs.execution_id }}` | the GitHub runner |

Both forms are correct in their own place — `${{ steps.zekt.outputs.… }}` is how you read this action's outputs, and
it must keep the plain prefix.

> ⚠️ The action warns if it finds a literal `${{ steps.… }}` in a step input, but it can only see what survives the
> runner. In the common case — the expression written inline in `payload:` — GitHub has already replaced it with an
> empty string, so there is nothing left to warn about. Getting the prefix right is the only protection.
>
> A reference also creates a dependency for [step conditions](#step-conditions): excluding a step excludes anything
> that reads its outputs, whether or not `depends_on` says so.

### Usage Examples

#### Fire-and-Forget (no wait)

```yaml
jobs:
  orchestrate:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
      contents: read
    steps:
      - name: Submit orchestration
        id: orch
        uses: zekt-dev-org/zekt-action@v3
        with:
          orchestrate: true
          payload: |
            {
              "default_service_owner": "platform-team-org",
              "services": [
                {
                  "step_id": "create-sub",
                  "service_slug": "new-azure-subscription",
                  "input": { "billing_account": "ba-123" }
                },
                {
                  "step_id": "create-rg",
                  "service_slug": "new-azure-resource-group",
                  "depends_on": ["create-sub"],
                  "input": {
                    "subscription_id": "$zekt{{ steps.create-sub.outputs.subscription_id }}"
                  }
                }
              ]
            }

      - name: Log execution ID
        env:
          EXECUTION_ID: ${{ steps.orch.outputs.execution_id }}
        run: echo "Execution started: $EXECUTION_ID"
```

#### Wait for Completion

```yaml
      - name: Submit and wait
        id: orch
        uses: zekt-dev-org/zekt-action@v3
        with:
          orchestrate: true
          wait: true          # Block until completed | failed | timed_out | cancelled
          payload: |
            {
              "default_service_owner": "platform-team-org",
              "services": [
                {
                  "step_id": "create-sub",
                  "service_slug": "new-azure-subscription",
                  "input": { "billing_account": "ba-123" }
                },
                {
                  "step_id": "create-rg",
                  "service_slug": "new-azure-resource-group",
                  "depends_on": ["create-sub"],
                  "input": {
                    "subscription_id": "$zekt{{ steps.create-sub.outputs.subscription_id }}"
                  }
                }
              ]
            }

      # Step outputs come from the service's repository, often another account: untrusted input.
      # Pass them through env: and quote them; never put ${{ }} for them inside run: (see SECURITY.md).
      - name: Use step outputs
        env:
          STATUS: ${{ steps.orch.outputs.execution_status }}
          SUBSCRIPTION_ID: ${{ steps.orch.outputs.step_create-sub_outputs_subscription_id }}
          RESOURCE_GROUP: ${{ steps.orch.outputs.step_create-rg_outputs_resource_group_name }}
        run: |
          echo "Status:          $STATUS"
          echo "Subscription ID: $SUBSCRIPTION_ID"
          echo "Resource group:  $RESOURCE_GROUP"
```

#### How long `wait: true` waits

With `wait: true` the action polls every 30 seconds and stops at the first of:

- **A terminal status** — `completed` ends the step successfully; `failed`, `timed_out` and `cancelled` write the job
  summary and fail the step with `Orchestration ended with status: <status>`.
- **A status this version does not know** — anything other than `pending`, `running` or the four terminal statuses.
  The step fails at once with a message naming the status, instead of polling a status that may never change.
  Updating to the latest v3 release is the fix.
- **`wait-timeout-minutes`** (default `300`) — the step fails with a message naming the last status.

In the last two cases the job summary is still written, `execution_status` is not set, and the orchestration itself
is **not cancelled**: it carries on in Zekt; only the wait ends.

The default of 300 minutes stays below the 360-minute job limit of GitHub-hosted runners, so the step fails with a
message and a summary rather than the runner killing the job, and leaves an hour for the job's other steps. A plan
that needs longer raises `wait-timeout-minutes`; past 360 that only helps on a self-hosted runner whose job
`timeout-minutes` is raised too.

```yaml
      - uses: zekt-dev-org/zekt-action@v3
        with:
          orchestrate: true
          wait: true
          wait-timeout-minutes: 90   # whole minutes, 1 or more
          payload: ...
```

#### Minimum version for `wait: true`

**Orchestration with `wait: true` needs v3.3.5 or later.** `@v3` resolves to the latest v3 release. Every earlier
release holds one OIDC token for the whole wait, so the wait ends after about five minutes whatever else that
release does:

| Pin | What `wait: true` does |
|-----|------------------------|
| `@v3.0.0` – `@v3.3.4` | Fails the step with `HTTP 401` as soon as the run outlives the single OIDC token minted before the submit — about five minutes. `@v3.0.3` and later name the cause (`… (HTTP 401): OIDC token validation failed: Token expired`); `@v3.0.0` – `@v3.0.2` report the status code alone. The orchestration carries on in Zekt, but the step fails with no job summary and no `execution_status` |
| `@v2`, any `v2.x` | Nothing: v2 has no `orchestrate` or `wait` inputs, so it never submits an orchestration (GitHub only warns about the unexpected inputs). No v2 release will add orchestration or this fix |

Those releases also have no bound on the wait of their own: `@v3.0.0` – `@v3.3.0` do not stop on a **cancelled**
orchestration, `@v3.0.0` – `@v3.3.1` keep polling a status they do not know, and `wait-timeout-minutes` arrived in
v3.3.3. That is why they would poll every 30 seconds without limit — but they never get the chance, because Zekt
refuses the expired token first and the step fails there. Releases of this action before v3.3.6 described that
unbounded poll as running to GitHub's 6-hour job limit, which no run can actually reach.

Move such pins to `@v3`, or to `@v3.3.5` or later if you pin exact versions. There is no `@v3.3.2`: that version
was never released, and its fix first shipped in v3.3.3.

#### Per-Step Owner Override

```yaml
          payload: |
            {
              "default_service_owner": "platform-team-org",
              "services": [
                {
                  "step_id": "create-sub",
                  "service_slug": "new-azure-subscription",
                  "input": { "billing_account": "ba-123" }
                },
                {
                  "step_id": "create-dns",
                  "service_slug": "register-dns-zone",
                  "service_owner_name": "networking-team-org",
                  "depends_on": ["create-sub"],
                  "input": {
                    "subscription_id": "$zekt{{ steps.create-sub.outputs.subscription_id }}"
                  }
                }
              ]
            }
```

### Client-Side Validation

The action validates the orchestration payload **before** making any API call and fails with a descriptive error if:

- `services` is absent, empty, or has more than 20 items
- Any `step_id` is duplicated, contains invalid characters, or exceeds 64 chars
- Any `service_slug` does not match `^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$`
- A step has no resolvable service owner
- A `depends_on` entry references a `step_id` that does not exist in the request
- Any `input` is not a JSON object
- `payload` is not valid JSON
- `strict_output_schema_resolution` is present but is not a JSON boolean

A step's `condition` is deliberately **not** checked here — the backend refuses a non-boolean with an error naming the
step, and a check in the action would refuse plans a later backend accepts. See [Step Conditions](#step-conditions).

> **Backend advisories are surfaced as `::warning::` annotations.** After a successful submit, every entry in the response `warnings[]` array (e.g. target service missing `supportsOrchestration`, nested-timeout advisories, or a step referencing an output field the target service does not declare) is emitted to the workflow log. Warnings never fail the run.

### Step Conditions

A step may carry a `condition`: a JSON boolean that decides whether the step is part of the execution at all. The
condition is evaluated **by the GitHub runner**, before this action parses the payload, so it is an ordinary GitHub
expression — and it must be written **without quotes**, so that it renders as a JSON boolean rather than a string:

```yaml
- name: Submit orchestration
  uses: zekt-dev-org/zekt-action@v3
  with:
    orchestrate: true
    wait: true
    payload: |
      {
        "default_service_owner": "platform-team-org",
        "services": [
          { "step_id": "build", "service_slug": "builder", "input": {} },
          {
            "step_id": "scan",
            "service_slug": "security-scanner",
            "input": {},
            "condition": ${{ inputs.region == 'westeurope' }},
            "condition_description": "Only for production subscriptions"
          },
          { "step_id": "ship", "service_slug": "shipper", "input": {}, "depends_on": ["scan"] }
        ]
      }
```

**Vocabulary.** A step with a `condition` is **conditioned**. It ends up **included** (`true`) or **excluded**
(`false`). An excluded step is never called "skipped" — `skipped` is what a step becomes when an *earlier* step
failed, which is a different thing entirely.

**An excluded step is not a failure.** Nothing is dispatched for it, it holds no approval gate, it costs nothing, and
an execution whose steps are all completed or excluded ends `completed`. The action logs one info line per excluded
step — never a warning or an error — and the exit code is unaffected.

**Exclusion cascades.** Everything that depends on an excluded step is excluded too, transitively, with
`exclusion_reason: dependency_excluded`. Dependencies count both ways round:

- an explicit `depends_on` entry naming the excluded step, and
- a `$zekt{{ steps.X.outputs.Y }}` reference to it, even with no `depends_on` at all.

In the example above, excluding `scan` also excludes `ship`.

**Sequential mode passes over an excluded step.** A step with no `depends_on` of its own depends on the nearest
earlier step that is included. `build → scan (false) → ship` runs `build`, then `ship`.

**Reading the result.** With `wait: true`, every step gets a `step_{step_id}_status` output (`excluded` for an
excluded one) and `excluded_steps` carries the count. This matters because an excluded step writes no
`step_{step_id}_outputs_*` values, which on its own is indistinguishable from a step that ran and reported nothing.
On a fire-and-forget run, a plan whose every step was excluded is reported in the log; no outputs are written,
because outputs are a `wait: true` surface.

**Validation lives in the backend.** `condition` must be a JSON boolean: Zekt refuses a string, a number or `null`
with an error naming the step, which this action surfaces verbatim. Two mistakes get an extra hint from the action
because only it can see them:

- `"condition": "${{ … }}"` (quoted) renders as the *string* `"false"` — the error gains "Remove the quotes around
  the expression."
- an expression that renders to nothing leaves `"condition": ,` behind, which is not valid JSON at all. The payload
  never reaches Zekt, and the parse error explains that the expression produced nothing.

**Not supported.** Conditions are booleans the caller has already evaluated. Zekt-side expressions, and conditions
over another step's outputs, are not part of this feature — the runner cannot see a value that does not exist until
dispatch time.

> **Not the same as an approval gate's "conditions".** Approval gates on a service are a separate mechanism with an
> unfortunate name overlap: a gate holds an *included* step until someone approves it, while a condition decides
> whether the step exists in the execution at all. An excluded step reaches no gate.

### Strict Output Schema Resolution

Setting `strict_output_schema_resolution: true` at the top level of the payload makes the backend fail a step at dispatch time if any of its `$zekt{{ steps.X.outputs.Y }}` references names a field that service X has not declared in its published step-output schema — even when the value happens to be present in the run.

Without the flag, the same plan submits with a `::warning::` advisory and runs, resolving the value from whatever the step actually reported.

```yaml
- name: Submit orchestration with strict output references
  id: orch
  uses: zekt-dev-org/zekt-action@v3
  with:
    orchestrate: true
    payload: |
      {
        "default_service_owner": "platform-team-org",
        "strict_output_schema_resolution": true,
        "services": [
          {
            "step_id": "create-sub",
            "service_slug": "new-azure-subscription",
            "input": { "billing_account": "ba-123" }
          },
          {
            "step_id": "create-rg",
            "service_slug": "new-azure-resource-group",
            "depends_on": ["create-sub"],
            "input": {
              "subscription_id": "$zekt{{ steps.create-sub.outputs.subscription_id }}"
            }
          }
        ]
      }
```

Notes:
- Chosen per run by the requestor — never a service-side or backend default.
- A service that has published **no** step-output schema is unaffected by the flag.
- Independent of any per-service input validation — this flag governs only cross-step output references.

### Provider Workflow: Reporting Outputs Back to Zekt

When Zekt dispatches an orchestration step to a provider repo, it sends a `repository_dispatch` event with this shape:

```json
{
  "input": { "billing_account": "ba-123" },
  "_zekt": {
    "orchestration": {
      "executionId": "exec-abc123",
      "stepId": "create-sub",
      "requestorRepository": "dev-team-org/dev-repo"
    }
  }
}
```

The provider workflow reads its parameters from `client_payload.input`, does its work, then calls `zekt-action` with the output values in `payload`. **The action auto-detects the `_zekt` orchestration context and forwards it to the backend** — no `orchestrate: true` is used here.

```yaml
# .github/workflows/create-subscription.yml  (provider service repo)
on:
  repository_dispatch:
    types: [new-azure-subscription-request]

jobs:
  create-subscription:
    runs-on: ubuntu-latest
    permissions:
      id-token: write   # required for zekt-action OIDC auth
      contents: read

    steps:
      # client_payload is written by whoever requested the step: untrusted input. It reaches the script through
      # env: (never ${{ }} inside run:), and a value with a newline is refused so it cannot add outputs of its own.
      - name: Extract inputs
        id: input
        env:
          BILLING_ACCOUNT: ${{ github.event.client_payload.input.billing_account }}
        run: |
          case "$BILLING_ACCOUNT" in *$'\n'*) echo "::error::billing_account contains a newline"; exit 1;; esac
          echo "billing_account=$BILLING_ACCOUNT" >> "$GITHUB_OUTPUT"

      - name: Create Azure subscription
        id: work
        run: |
          # ... real provisioning logic here ...
          SUBSCRIPTION_ID="sub-$(date +%s)"
          TENANT_ID="tenant-abc123"
          echo "subscription_id=$SUBSCRIPTION_ID" >> "$GITHUB_OUTPUT"
          echo "tenant_id=$TENANT_ID"             >> "$GITHUB_OUTPUT"

      - name: Report outputs to Zekt
        uses: zekt-dev-org/zekt-action@v3
        with:
          # No orchestrate: true — this is the provider reporting its output.
          # zekt-action auto-detects _zekt.orchestration from the event file and
          # forwards it as orchestration_step_ref so the backend can advance the chain.
          payload: |
            {
              "subscription_id": "${{ steps.work.outputs.subscription_id }}",
              "tenant_id":        "${{ steps.work.outputs.tenant_id }}"
            }
```

The fields you put in `payload` become the step's outputs in the orchestration — available as `$zekt{{ steps.create-sub.outputs.subscription_id }}` in any downstream step's `input` on the consumer side. (The `${{ steps.work.outputs.… }}` above is a plain GitHub reference to this workflow's own step, which is correct here — see [Cross-Step Output References](#cross-step-output-references).)

> **Report step outputs in plaintext — Shield does not cover them.** Leave `shield` unset here. A report has no
> `event-type`, and Shield encrypts the payload with the keys `POST /api/shield/keys` answers for the repository the
> action runs in — this provider's own Shield subscribers. The repository that requested the step is not among them,
> so it receives an envelope it holds no key for and the step's outputs are unusable downstream. **v3.3.3 and later
> warn** when a run does this; every earlier release encrypts silently.

#### Supporting both orchestrated and direct dispatches

If the provider workflow also needs to handle a direct (non-orchestrated) `repository_dispatch` where input arrives at the root of `client_payload` rather than under `.input`:

```yaml
      - name: Extract inputs (dual-mode)
        id: input
        env:
          # Called via Zekt orchestration: input is under client_payload.input.
          # Called directly: input is at the root of client_payload.
          # The expression picks the value; the script only ever sees it as data.
          BILLING_ACCOUNT: ${{ github.event.client_payload._zekt && github.event.client_payload.input.billing_account || github.event.client_payload.billing_account }}
        run: |
          case "$BILLING_ACCOUNT" in *$'\n'*) echo "::error::billing_account contains a newline"; exit 1;; esac
          echo "billing_account=$BILLING_ACCOUNT" >> "$GITHUB_OUTPUT"
```

The `zekt-action` report step at the end is identical in both cases — it silently skips `orchestration_step_ref` when there is no `_zekt` context present.

### API Endpoints Used

| Method | Path | When |
|--------|------|------|
| `POST` | `/api/events/receive` | `orchestrate: false` |
| `POST` | `/api/orchestration/submit` | `orchestrate: true` |
| `GET` | `/api/orchestration/{execution_id}/status` | `orchestrate: true` + `wait: true` |

---

## How It Works

1. **OIDC Token Request** — The action requests an OIDC token from GitHub with the `api://zekt` audience
2. **Authenticated Request** — The token is sent to the Zekt API in the `Authorization` header
3. **Event Distribution / Orchestration** — Zekt validates the token and stores your event. Once the workflow run completes, Zekt forwards it to subscribed consumers: one event per run, the first send wins (see [One event per workflow run](#one-event-per-workflow-run)). An orchestration plan is dispatched as its service chain instead

```
┌─────────────────┐     OIDC Token      ┌─────────────────┐
│                 │ ◄───────────────────│                 │
│  GitHub Actions │                     │  GitHub OIDC    │
│  (Your Workflow)│                     │  Provider       │
└────────┬────────┘                     └─────────────────┘
         │
         │ Event / Orchestration Plan + Bearer Token
         ▼
┌─────────────────┐
│                 │
│    Zekt API     │ ──► Validates token
│                 │ ──► Distributes to consumers / dispatches service chain
└─────────────────┘
```

## Requirements

- **Permissions:** `id-token: write` must be set in your workflow
- **Zekt:** a Zekt account, and the repository enabled in it. See [Before you start](#before-you-start)

## Security

- 🔐 **No secrets to manage** — Authentication is automatic via OIDC
- ✅ **Token masking** — OIDC tokens are masked in logs
- 🔒 **Repository verification** — Backend validates token claims match the repository
- 🧾 **Verifiable releases (3.3.8+)** — every release carries a build-provenance attestation. Verify it in a checkout of the tag with `gh attestation verify dist/index.js --repo zekt-dev-org/zekt-action`
- ⚠️ **Step outputs are untrusted input** — pass them to scripts through `env:`, never `${{ }}` inside `run:`

See [SECURITY.md](SECURITY.md) for the full model and how to report a vulnerability.

## Migrating from Previous Versions

### From v2.x to v3.0.0

✅ **100% backward compatible** — no changes required for existing workflows.

Orchestration with `wait: true` needs **v3.3.5 or later** (see
[Minimum version for `wait: true`](#minimum-version-for-wait-true)); v2 has no orchestration at all.

v3.0.0 adds orchestration as an **opt-in** capability. Existing `event-type` + `payload` workflows continue to work without modification.

**Optional: Enable Orchestration**

```yaml
- uses: zekt-dev-org/zekt-action@v3
  with:
    orchestrate: true   # NEW: opt-in orchestration
    payload: |
      { "services": [ ... ] }
```

### From v1 to v2 / v3

**Before (v1):**
```yaml
- uses: zekt-dev-org/zekt-action@v1
  with:
    zekt_run_id: ${{ github.run_id }}
    zekt_payload: '{"data": "example"}'
    github_token: ${{ secrets.GITHUB_TOKEN }}
```

**After (v3):**
```yaml
permissions:
  id-token: write
  contents: read

steps:
  - uses: zekt-dev-org/zekt-action@v3
    with:
      event-type: 'custom-event'
      payload: '{"data": "example"}'
```

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

## Support

- 🐛 [Report Issues](https://github.com/zekt-dev-org/zekt-action/issues)
- 💬 [Discussions](https://github.com/zekt-dev-org/zekt-action/discussions)

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for version history.
