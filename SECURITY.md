# Security Policy

This file describes how `zekt-dev-org/zekt-action` handles credentials and data, and how to report a vulnerability.
Every statement here is meant to be true of the code. `__tests__/security-md.test.ts` checks that each repository
path it names exists.

## Supported versions

| Version | Supported |
|---|---|
| Latest `v3` minor (`@v3` always resolves to it) | ✅ Security fixes |
| Older `v3.x.y` | ❌ Upgrade to the latest `v3` |
| `v1`, `v2` | ❌ Unsupported |

Version numbers are `MAJOR.MINOR.PATCH`, with MINOR and PATCH 0–99 and never zero-padded.

## Verifying a release

**Every release from 3.3.8 on is built and attested by the release workflow** (`.github/workflows/release.yml`).
Before it publishes anything, the workflow checks:
- that the tagged commit is on `main`;
- that the tag equals `package.json`'s version;
- that lint and tests pass;
- that `dist/` is exactly what `src/` builds to.

It then records a build-provenance attestation for `dist/index.js` and `action.yml`. To verify one, run this in a
checkout of the tag:

```sh
gh attestation verify dist/index.js --repo zekt-dev-org/zekt-action
```

**How the repository is protected:**
- Every workflow pins third-party actions to a full commit SHA and starts from `permissions: {}`.
- Dependabot keeps those pins and the npm dependencies current (`.github/dependabot.yml`).
- CodeQL and OpenSSF Scorecard run on `main`.
- Changes to `dist/`, `action.yml` and `.github/` need the owner's review (`.github/CODEOWNERS`).

## Reporting a vulnerability

Do **not** open a public issue. Use either:

- **GitHub private vulnerability reporting** on this repository: *Security → Report a vulnerability*.
- **Zekt's security contact:** `mailto:hello@zekt.dev`, as published in
  [`https://www.zekt.dev/.well-known/security.txt`](https://www.zekt.dev/.well-known/security.txt).

No response times are promised yet.

## Authentication

- **There are no secrets to configure.** The action takes no token, key or password input.
- **Each run gets its own OIDC token.** The action requests a GitHub OIDC token for the audience `api://zekt`
  (`core.getIDToken` in `src/main.ts`). The workflow must grant `permissions: id-token: write`.
- **The token is masked.** It is registered with `core.setSecret` as soon as it is issued, so GitHub masks it in logs.
- **It goes only in the `Authorization` header.** The token is sent as `Authorization: Bearer <token>` to the two
  configured API hosts, and never in a URL, a request body or a log line.
- **Long waits use fresh tokens.** With `wait: true`, the action requests a fresh token once the current one is four
  minutes old, and retries a refused status call once with a new one (`src/orchestrate.ts`).
- **Zekt checks the token.** It verifies issuer, audience, signature and lifetime. It also binds the call to the
  token's repository (by GitHub repository id) and to its run.

## What leaves the runner

| Call | Host input | Sent |
|---|---|---|
| `POST /api/events/receive` | `zekt-api-url` | repository, run id, actor, commit SHA, ref, workflow name, event type, a timestamp, the payload (or a Shield envelope), and the orchestration step reference when the run reports a step output |
| `POST /api/shield/keys` (only with `shield: true`) | `zekt-api-url` | the repository name |
| `POST /api/orchestration/submit` (only with `orchestrate: true`) | `orchestration-api-url` | the run id, execution mode and the orchestration plan |
| `GET /api/orchestration/{id}/status` (only with `wait: true`) | `orchestration-api-url` | the execution id |

**One event per workflow run.** Zekt stores the first event a run sends and delivers it once the run completes. A
later send in the same run is answered with success but not stored or delivered; it returns the first send's
`event-id`. So a payload sent after the first in a run never reaches consumers.

Every call also carries the user agent `zekt-action/<version>` (`src/version.ts`). Every call except the Shield key
request also carries the `X-GitHub-Repository` header. On the orchestration calls, Zekt requires it to equal the
token's repository.

**Where the token may go** (`src/hosts.ts`). Before anything is sent, the action checks both host inputs:
- **Refused:**
  - plain `http://`, except to `localhost`, `127.0.0.1` and `[::1]`;
  - credentials, a query string or a fragment in the URL.
- **Allowed with a warning:** a host that is not one of Zekt's. The warning names the host and says that the token is
  sent there.

Redirects can't move the token either. The HTTP client refuses an https → http redirect and drops `Authorization`
on a redirect to another host.

## Shield (`shield: true`)

**How the payload is encrypted** (`src/shield.ts`):
- The payload is encrypted once with AES-256-GCM, using a random 256-bit key and a random 96-bit IV.
- That key is wrapped separately for each subscribed consumer with RSA-OAEP-SHA256.
- Each consumer's key must be an SPKI PEM (`BEGIN PUBLIC KEY`) holding an RSA key of at least 2048 bits. The action
  checks this itself, whatever Zekt accepted.
- If a key is refused or wrapping fails for any one consumer, the run fails and names that consumer. Nothing is sent to
  only some consumers.
- The log names the key used for each consumer by its fingerprint: SHA-256 over the key's SPKI DER, written
  `SHA256:AB:CD:…`. Zekt's Shield page shows the consumer the same fingerprint.

**What Shield protects, and what it relies on.**
- **The ciphertext is opaque to Zekt.** Zekt holds only consumers' public keys and never decrypts. Consumers decrypt
  in their own workflows.
- **The consumers' public keys are served by Zekt** (`POST /api/shield/keys`), so a provider relies on Zekt to serve
  the right keys. Unless the provider pins them, a substituted key still gets the payload.
- **A provider can pin consumers' keys** with `shield-key-pins` (`src/shield-pins.ts`). The action compares each pin with
  the fingerprint it computes from the key it received, before it encrypts anything. A different key fails the run, and
  nothing is sent.
  - A consumer without a pin is only warned about, and still gets the payload. So pins protect the consumers they name;
    they do not stop Zekt from adding a recipient.
  - A pin is worth as much as the way its fingerprint reached you: get it from the consumer, not from Zekt.
- **Zekt states each key's fingerprint too.** If it differs from the action's own, the run fails. This catches a mistake,
  not a dishonest server, which could state a matching one.
- **A version 2 envelope is bound to its event** (`src/shield-version.ts` chooses the version). The event type and the
  workflow run id, and the step id for a step output, are authenticated with the payload as AES-GCM additional data. If
  they are altered, decryption fails, and Zekt's decrypt step also compares them with the event that arrived.
  - They are readable in the envelope. They do not include the provider's repository name.
  - It does not tell apart two attempts of the same run, or two deliveries of the same event.
  - A version 1 envelope has no such binding: it can be passed off as another event of the same provider.
  - Zekt tells the action which consumers accept version 2. With the default, `auto`, a wrong answer there leads to
    version 1. `shield-envelope-version: 2` fails the run instead.
- **Which keys Zekt accepts:** SPKI RSA public keys of at least 2048 bits. Private keys and other formats are refused
  at upload.
- **Which keys Zekt releases.** Only to the calling run's repository, bound by GitHub repository id, and to that run's
  workflow (`workflow_ref`). Only for consumers whose subscription is active and whose scope names that repository and
  either that workflow or no workflow.
- **Who can change a key.** Only an owner of the consumer account can upload, replace or delete its key. Zekt tells every
  active member of the account about each change, and its audit entry names the member who made it.
- **Shield does not cover orchestration step outputs.**

## Orchestration step outputs are untrusted input

With `orchestrate: true` and `wait: true`, the action writes each step's outputs as step outputs, named
`step_<step_id>_outputs_<field>`.

**Where the values come from.** The service's repository reports them. That is usually another account, and possibly
any workflow in that repository. Zekt stores them as reported.

**How to use them safely.** Never put such a value straight into a `run:` script with `${{ … }}`. Pass it through
`env:` instead:

```yaml
- env:
    SUB_ID: ${{ steps.orch.outputs.step_create-sub_outputs_subscription_id }}
  run: echo "Subscription ID: $SUB_ID"
```

See GitHub's guidance on
[script injection](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions#understanding-the-risk-of-script-injections).

The action cannot make a value safe for your script; `env:` does that. What it does keep honest is the output
*names* (`src/step-outputs.ts`):
- **Field names.** A field gets its own output only if its name is 1–128 characters of `a-z A-Z 0-9 _ - .`.
- **Collisions.** A name that two step/field pairs would share is written for neither.
- **Reserved names.** A field can't overwrite an output the action writes itself, such as `step_<id>_status`.
- **`step_outputs`.** Every step's outputs, collision-free, in one JSON object.
- **Masking.** `mask-step-outputs: true` masks every value in the job's logs.

## Job summaries

Values supplied by the caller or returned by Zekt are HTML-escaped before they are written to the job summary, on
both the standard and the orchestration path (`escapeHtml` in `src/utils.ts`).

## Logging

- **The OIDC token is never logged** and is masked if it appears in a log.
- **Errors carry the error message in Zekt's response, or at most 400 characters of a response that has none.** For the
  Shield key request it is at most 200 characters in both cases.
