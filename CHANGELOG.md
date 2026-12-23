# Changelog

All notable changes to the Zekt Action will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [3.9.4] - 2026-12-23

**With `shield: true`, the encrypted payload can be bound to its event: Shield envelope version 2** (spec 187 Phase 7c). A consumer gets version 2 only after its owner has turned it on in Zekt. Until every consumer of an event has, the action sends the same version 1 envelope as before.

### Added
- **Envelope version 2.** It adds `version` and `aad` to the envelope. `aad` holds the event type and the workflow run id, plus the step id for an orchestration step output, and is authenticated with the payload. A consumer can therefore refuse an envelope that was taken from another event or run.
- **`shield-envelope-version` input** (default `auto`). `auto` sends version 2 when every consumer has declared that it can decrypt it, otherwise version 1. `1` always sends version 1. `2` fails the step when a consumer has not declared version 2, naming each one, and no event is sent. Any other value fails the step before Zekt is contacted.
- **The envelope version in the log.** When `auto` sends version 1, the line names each consumer that has not declared version 2.

## [3.9.3] - 2026-12-22

**With `shield: true`, you can pin the consumer keys you accept** (spec 187 Phase 7b). Without the new input, nothing changes in what the action encrypts or sends.

### Added
- **`shield-key-pins` input.** One `cust-<id>=SHA256:AB:CD:…` per line. If a pinned consumer's key has another fingerprint, the step fails before anything is sent, naming the consumer and both fingerprints. A consumer without a pin, and a pin whose consumer has no key, give a warning. The log marks a key that matched its pin with `(pinned)`.
- **A cross-check of each key's fingerprint.** Zekt now states each key's fingerprint beside the key. If it differs from the one the action computes, the step fails, with or without pins. The action never uses Zekt's value as the key's fingerprint.

## [3.9.2] - 2026-12-22

**With `shield: true`, the action checks each consumer's public key and names it in the log** (spec 187 Phase 7a). What is sent to Zekt does not change.

### Added
- **Each consumer's key fingerprint in the log.** After "Wrapped AES key for consumer", the log has a line `Key fingerprint for cust-…: SHA256:AB:CD:…`. It is the fingerprint Zekt's Shield page shows that consumer, so the two of you can compare them.

### Changed
- **Each key is parsed before it is used.** It must be an SPKI public key (`-----BEGIN PUBLIC KEY-----`) holding an RSA key of at least 2048 bits, which is what Zekt accepts at upload. Any other key fails the step, naming the consumer and what they must upload. Before, the action only looked for the words "BEGIN PUBLIC KEY", and would have encrypted for a shorter RSA key.
- **A failed Shield key request reports Zekt's own error message** instead of the raw response body. The log and the error hold at most 200 characters of it, with debug logging on too.

## [3.9.1] - 2026-12-21

**The text for GitHub Marketplace.** Nothing the action does or sends to Zekt changes.

### Changed
- **`action.yml`'s description** says what the action is for, in fewer than the 125 characters the Marketplace shows.
- **The README** opens with what the action does, what you need first, and how a subscriber receives the event.

## [3.9.0] - 2026-12-06

**Housekeeping: two closed specs leave the repository** (specs 113 and 162). Nothing the action does or sends to Zekt changes.

### Changed
- **Request schemas moved to `schemas/`.** `submit-orchestration-request.schema.json` and `register-run-extension.schema.json` were under `specs/113-true-github-orchestration/schemas/`; they describe the wire format rather than a plan, so they now sit at the top level with a `schemas/README.md` saying what each describes. Their `$id` URLs are unchanged.

### Removed
- **Spec 113's zekt-action brief** (`specs/113-true-github-orchestration/zekt-action-v3-brief.md`). Every step it asked for shipped between 3.0.0 and 3.2.0, and Core closed spec 113 on 2026-10-06. The text is in git history at `1d8132d`.
- **Spec 162's pointer** (`specs/162-orchestration-step-conditions/README.md`). Spec 162 shipped in 3.3.0 and Core closed it on 2026-11-10; its rules are in Core's `docs/decisions/orchestration.md`, "Step conditions". The text is in git history at `25cd5bc`.

## [3.8.2] - 2026-12-06

**The job summary names the action version that ran** (spec 188 Phase 3). It changes only the summary: nothing that is sent to Zekt changes.

### Added
- **Version row in the job summary.** The table under "Zekt Event Delivery" and under "Zekt Orchestration" ends in a `zekt-action` row with the same text as the version line 3.8.0 added to the log, for example `zekt-action 3.8.2 (zekt-dev-org/zekt-action@v3)`.

## [3.8.1] - 2026-12-05

### Fixed
- **The `status` output is `failed` when the step fails.** It was documented as `success/failed`, but was left unset on failure. Now a failure on either path sets it to `failed` before the step fails, so a caller using `continue-on-error` can branch on it.

### Changed
- **CI loads the action through GitHub's runner on every pull request.** A new `load-action` job in `build.yml` runs `uses: ./` without `id-token`. The action loads, fails at the OIDC step without contacting Zekt, and sets `status: failed`. If `action.yml` doesn't load, `status` stays empty and the job fails. This would have caught 3.6.0 and 3.7.0 before release.

## [3.8.0] - 2026-12-05

**The log names the action version that ran, and a new `show-logo` input prints the Zekt logo** (spec 188 Phases 1 and 2). Both change only the log: nothing that is sent to Zekt changes.

### Added
- **Version line.** The first line of every run's log is `zekt-action <version> (<repository>@<ref>)`, for example `zekt-action 3.8.0 (zekt-dev-org/zekt-action@v3)`. The version is the build that ran, so a workflow pinned to `@v3` can see which release it got. With `uses: ./` the line ends in `(local checkout)`. It comes before anything that can fail, so it is in the log even when an input is invalid.
- **`show-logo` input** (default `false`). With `'true'`, the step prints a plain-ASCII Zekt logo above the version line.

## [3.7.1] - 2026-12-05

**Fixes 3.6.0 and 3.7.0, which could not run at all.** Anyone on `@v3`, `@v3.6.0` or `@v3.7.0` should take this release; `@v3` gets it on the next run.

### Fixed
- **`action.yml` failed to load:** "An expression was expected", so every run of the action failed before it started. The `step_outputs` output's description, added in 3.6.0, contained the literal text `${{ }}`, and GitHub evaluates `${{` anywhere in `action.yml`, descriptions included. The description now says "never as an expression inside run:". `__tests__/action-yml.test.ts` keeps `${{` out of `action.yml`.

## [3.7.0] - 2026-12-05

**`zekt-api-url` defaults to `https://api.zekt.dev`** (spec 187 Phase 6). The new default is Zekt's own custom domain on the same production service, and nothing else changes for callers.

### Changed
- **New default for `zekt-api-url`, used for events and Shield keys:** `https://api.zekt.dev`, replacing `https://fxdevzektapp.azurewebsites.net`.
  - The old name lives under Azure's shared `azurewebsites.net` domain; the new one is in DNS Zekt controls.
  - Zekt has committed never to release the old Function App name, so `zekt-api-url: https://fxdevzektapp.azurewebsites.net` keeps working, and so does every earlier release that defaults to it.
  - `orchestration-api-url` still defaults to `https://www.zekt.dev`.
  - The default follows Zekt Core's contract fixture: its `releases` entry from 3.7.0 on names `api.zekt.dev`.

## [3.6.0] - 2026-12-05

**Orchestration step outputs keep honest names, and a new `step_outputs` output carries all of them** (spec 187 Phase 4). Step outputs come from the service's repository: untrusted input. Pass them to scripts through `env:`; see SECURITY.md.

### Added
- **`step_outputs` output** (with `wait: true`). Every step's outputs as one JSON object, `{ "<step_id>": { "<field>": value } }`, exactly as reported. Read it with `fromJSON()`. It is collision-free and recommended. It is `{}` when no step reported outputs, and left out, with a warning, above 900 KB.
- **`mask-step-outputs` input** (default `false`). Registers every step output value as a secret, so GitHub masks it in the job's logs.

### Changed
- **Object and array values are written as JSON** in `step_{step_id}_outputs_{field}`. Before, they were written as `[object Object]` and `1,2`.
- **Only valid field names get their own output.** A field gets `step_{step_id}_outputs_{field}` only when its name is 1–128 characters of `a-z A-Z 0-9 _ - .`. Any other field is skipped with a warning and stays in `step_outputs`. A dotted field is still written, readable with bracket syntax. `$zekt{{ … }}` templates cannot address it, because there `.` reads a nested field.
- **Colliding names are written for neither pair.** Before, the later write silently replaced the earlier one. This applies to:
  - a name two step/field pairs would share (step `a` field `b_outputs_c`, and step `a_outputs_b` field `c`); the warning names both pairs;
  - a name the action writes itself: `step_{step_id}_status`, `execution_status`, `excluded_steps`, `step_outputs`, and `resumed_from` / `attempt`, reserved for orchestration resume.
- **Outputs that are not a JSON object** (an array or a scalar) no longer fail the step. They are skipped with a warning and kept in `step_outputs`.

### Fixed
- **The standard-path job summary escapes HTML.** `event-type`, the repository, the workflow name and Zekt's `eventId` are now HTML-escaped there, as the orchestration summary already was.

## [3.5.0] - 2026-12-05

**The API URL inputs can no longer send the OIDC token somewhere unsafe without anyone noticing** (spec 187 Phase 3). The defaults are unchanged.

### Security
- **`zekt-api-url` and `orchestration-api-url` are checked before anything is sent.**
  - **Plain `http://` now fails the step,** except to `localhost`, `127.0.0.1` and `[::1]`. This is the one deliberate refusal of something that may have worked before: Zekt answers `http://` with a redirect to `https://`, but only after the bearer token has crossed the network in clear text. Use `https://`.
  - **Also refused:** a URL with credentials, a query string or a fragment.
  - **A trailing `/` is dropped.**
  - **A host that is not one of Zekt's runs, with a warning** that names the host and says the token is sent there. Zekt's hosts are `www.zekt.dev`, `api.zekt.dev`, `fxdevzektapp.azurewebsites.net` and their staging counterparts.

### Changed
- **The known hosts and the defaults are pinned to Zekt Core's contract fixture.** `__tests__/fixtures/zekt-action-endpoints.json` is a byte-for-byte copy of Core's. Tests check that `src/hosts.ts`, `src/utils.ts` and `action.yml` agree with its `knownHosts` and with the `releases` entry covering this version.
- **A rethrown error now carries the original as its `cause`.** This covers an invalid JSON payload, an invalid orchestration plan, a failed OIDC re-mint, an invalid Shield keys answer and a failed Shield key wrap. The messages are unchanged.
- **Development tooling.** ESLint 10 with `@eslint/js` 10, TypeScript 6.0.3, `@types/node` 26, `@vercel/ncc` 0.45 (which rebuilt `dist/`) and Prettier 3.10. Dependabot skips TypeScript 6.1 and later until `typescript-eslint` supports it.

### Documentation
- **One event per workflow run.** Zekt delivers at most one event per workflow run, and the first send wins. A later send in the same run is answered with success and the first send's `event-id`, but is not delivered. The README (new section "One event per workflow run", and "How It Works"), SECURITY.md and the `event-id` output's description now say so. The behaviour is Zekt Core's, by design (KP-CORR-01), not new; it was not documented.
- **The integration test asserts it.** It used to count three sends in one run as three successes, although Zekt delivered only the first. It now checks that the first send's `event-id` is the run's correlation id, and that the later sends return that same `event-id`.

## [3.4.0] - 2026-12-04

**No vulnerable dependency ships in the bundle any more** (spec 187 Phase 5). The action is built as an ES module on the current `@actions/*` majors. Inputs, outputs, logs and the requests Zekt receives are unchanged.

### Security
- **Vulnerable dependencies gone from the bundle.** `undici 5.29.0` and `@fastify/busboy` are no longer bundled: GHSA-x8mw-p69m-v3mx and GHSA-gxm5-99cw-xjw9, two high and two moderate advisories in production dependencies. The action did not reach the vulnerable multipart parsing, but every scanner flagged it.
  - `npm audit` now reports nothing, for production or development dependencies.
  - CI's production audit is now a required check.
- **An HTML error body is reduced to plain text completely.** CodeQL alert 7 (`js/incomplete-multi-character-sanitization`): the single-pass tag strip in `src/api-client.ts` left `<script>` behind from `<scr<script>ipt>`. Any `<` or `>` left after the strip is now removed too. The text only ever reached logs and error messages, never HTML.

### Changed
- **`@actions/github` is gone.** The run context (repository, run id, actor, SHA, ref, workflow) is read from the runner's `GITHUB_*` variables, the same ones `@actions/github` read. The request body Zekt receives is byte-identical. This removes octokit from the bundle.
- **`@actions/core` 3 and `@actions/http-client` 4** (undici 6). Both are published as ES modules only, so the action is now an ES module too: `"type": "module"`, TypeScript `NodeNext`. `dist/index.js` is an ESM bundle, run by the same `node24` runtime.
- **Development tooling.**
  - Tests run on Vitest 5 instead of Jest. The same 162 tests and assertions, with the same 80% coverage thresholds.
  - ESLint 9 with a flat config and typescript-eslint 8.

## [3.3.8] - 2026-12-04

**The release pipeline is hardened, and releases are verifiable** (spec 187 Phase 2). Nothing in the action's behaviour changes.

### Security
- **Least privilege.** Every workflow starts from `permissions: {}`, and each job asks only for what it needs. The release job alone holds `contents: write`. Checkouts that don't push set `persist-credentials: false`.
- **Pinned actions.** Every third-party action is pinned to a full commit SHA. Dependabot keeps those pins and the npm dependencies current.
- **CI runs the real checks:** `npm ci`, lint, tests and build. It fails when `dist/` is not exactly what `src/` builds to, and runs `npm audit` on production dependencies, non-blocking until 3.4.0.
- **The release workflow verifies before it publishes.** It refuses a tag that is not on `main` or that differs from `package.json`'s version. It lints, tests, rebuilds and checks `dist/` before publishing anything. It passes values to scripts through `env:`.
- **Build provenance.** Every release records a provenance attestation for `dist/index.js` and `action.yml`. Verify it with `gh attestation verify dist/index.js --repo zekt-dev-org/zekt-action`.
- **CodeQL and OpenSSF Scorecard run on `main`,** and `.github/CODEOWNERS` requires the owner's review for `dist/`, `action.yml` and `.github/`.
- The integration test passes the action's outputs to its scripts through `env:`.
- **The README no longer teaches script injection.**
  - Its examples put step outputs, and in the provider example `client_payload` fields, straight into `run:` scripts with `${{ }}`. A value from another repository could therefore run as shell in the caller's job.
  - Every example now passes values through `env:`. The provider examples also refuse a value containing a newline before writing it to `GITHUB_OUTPUT`.
  - `__tests__/no-expression-in-run.test.ts` keeps the README examples and this repository's workflows free of `${{ }}` inside `run:` (spec 187 SEC-2, item 8.2 a).

### Removed
- `delete-workflow-entries.ps1`, which deleted every workflow run and artifact and with them the CI audit trail. Run history now follows GitHub's Actions retention settings.
- **Files in `dist/` that the action never loads.** The action runs only `dist/index.js`, which `ncc` builds. Removed:
  - leftover `tsc` output: `api-client.js`, `main.js`, `shield.js`, `types.js` and `utils.js`, with their maps;
  - the `*.d.ts` declaration files and their maps. The maps embedded the absolute path of the machine that built them, so CI's drift check could never pass. `tsconfig.json` no longer emits declarations.

### Changed
- **`.gitattributes` keeps every checkout LF, on every OS** (`* text=auto eol=lf`). `ncc` embeds the source text in `dist/index.js.map`, so a CRLF checkout on Windows built a different map than CI on Linux, and the drift check failed on line endings alone.

## [3.3.7] - 2026-12-04

**SECURITY.md now describes what the action actually does** (spec 187 Phase 1). Nothing in the action's behaviour changes, except two log lines.

### Fixed
- **SECURITY.md described controls that did not exist.** It named a Husky pre-commit hook, a `redactSensitiveInfo()` function, `src/run.ts`, a `github_token` input and `tests/utils.test.ts`; none of them existed. It is rewritten from the code:
  - the OIDC authentication model;
  - what each call sends;
  - Shield's trust model, including that consumer keys are served by Zekt;
  - why orchestration step outputs are untrusted input and must reach `run:` through `env:`;
  - the reporting channel: GitHub private vulnerability reporting and `mailto:hello@zekt.dev`, as published in Zekt's `security.txt`.

  A new test checks that every repository path it names exists.
- **The Shield key request no longer logs the OIDC token's length and its first 20 characters.** On a failed key request it logs at most 200 characters of Zekt's response body, not the whole body.

### Changed
- **Version scheme (spec 187 Phase 0).** Versions are `MAJOR.MINOR.PATCH` with MINOR and PATCH 0–99, never zero-padded: `3.10.0`, not `3.10.00`.
  - `release.yml` releases only tags of that shape. Its first step refuses any other tag, so a malformed tag such as `v.0.1` can no longer cut a release or force-move a major tag named `v`.
  - `create-release.ps1` uses the same pattern and refuses a MINOR or PATCH above 99.
- **One source for the user agent.** `src/version.ts` holds the version, and both HTTP clients send `USER_AGENT` from it. Tests check it against `package.json` and against the first released heading here.

## [3.3.6] - 2026-12-03

**Documentation only: the pin table no longer promises a 6-hour poll that cannot happen.** Nothing in the action's behaviour changes, and the minimum version for `wait: true` is still v3.3.5.

### Fixed
- **"Minimum version for `wait: true`" said that `@v3.0.0`–`@v3.3.0` and `@v3.3.1` can keep polling until GitHub's 6-hour job limit. No release can reach it.** Every release before 3.3.5 holds the one OIDC token minted before the submit, `getOrchestrationStatus` throws on any non-2xx, and the poll has no `catch` around that call in any v3 tag up to v3.3.4 — so the step fails after about five minutes, long before an unbounded poll could run on. Those releases genuinely do lack the bounds (`cancelled` became terminal in 3.3.1, an unrecognised status stopped being polled in 3.3.2, and `wait-timeout-minutes` arrived in 3.3.3), and the table now gives that as the reason they *would* poll without limit rather than as an outcome a run can observe. The 3.3.1, 3.3.2 and 3.3.3 entries below are left as they were written; this entry is the correction. Caught by the zekt-docs session, which noticed that the table's own two claims could not both be true.
- The table now also distinguishes what the log says: `@v3.0.3` and later append Zekt's response text, so the failure reads `… (HTTP 401): OIDC token validation failed: Token expired`, while `@v3.0.0`–`@v3.0.2` report the status code alone.
- `action.yml`'s `wait` description drops the 6-hour clause. The user agent is `zekt-action/3.3.6` on both calls.

## [3.3.5] - 2026-12-03

**Fixes a production failure: `wait: true` failed any orchestration that ran for more than about five minutes.** Anyone using `wait: true` should take this release; `@v3` gets it on the next run, and exact pins should move to `@v3.3.5`.

### Fixed
- **The status poll mints a fresh OIDC token instead of holding the one from before the submit.** A GitHub OIDC token lives about five minutes. The poll held the single token `main.ts` minted before submitting and sent it on every status call, while `wait-timeout-minutes` defaults to 300 — the action advertised five-hour waits on a five-minute credential. Once the token expired, Core answered `401 OIDC token validation failed: Token expired`, the step failed, and the orchestration was left running in Zekt with no job summary and no `execution_status`, because the throw came before the summary is written. Present since orchestration shipped in 3.0.0, and it stayed hidden only because executions finished quickly: the run that exposed it spent two minutes waiting for a repository another orchestration had taken four seconds earlier, and every other execution in the preceding 30 days had finished polling within 4.6 minutes.

  The poll now mints a fresh token once the current one is more than four minutes old, and retries a call refused with `HTTP 401` once with a new token, so a shorter lifetime than assumed or clock skew between the runner and Zekt cannot strand a run either. The audience is unchanged (`api://zekt`, now a shared constant so a re-minted token asks for the same one), and so is the `X-GitHub-Repository` header. A token that cannot be minted at all fails the step with a message saying so and that the orchestration was not cancelled.
- The minimum version for `wait: true` reads **v3.3.5** in the README's input table, its "Minimum version for `wait: true`" section and compatibility note, and `action.yml`'s `wait` description, with a row in the pin table for the 401. The user agent is `zekt-action/3.3.5` on both calls.

## [3.3.4] - 2026-12-02

**Documentation only: every version number the action quotes is now one that exists.** 3.3.2 was built and its CHANGELOG section dated, but it was never tagged and never released; its changes reached users in 3.3.3. The README and `action.yml` went out in 3.3.3 still naming v3.3.2 as the minimum for `wait: true` and telling anyone who pins exact versions to move to `@v3.3.2`, which does not resolve. Nothing in the action's behaviour changes.

### Fixed
- **The minimum version for `wait: true` reads v3.3.3**, in the README's input table, its "Minimum version for `wait: true`" section, the compatibility note near the end, and `action.yml`'s `wait` description. The pin advice now says `@v3` or `@v3.3.3` and states outright that there is no `@v3.3.2`.
- The `wait-timeout-minutes` row reads `v3.3.3+`.
- The Shield step-output note said `v3.3.2` and older encrypt silently; it now says every earlier release does, since 3.3.2 is not a release anyone can pin.
- The 3.3.2 section of this file opens by saying it was never released and that its content shipped in 3.3.3.
- The user agent is `zekt-action/3.3.4` on both the event and Shield key calls.

## [3.3.3] - 2026-12-02

**3.3.3 adds one warning and changes nothing else about what the action sends.** It warns when a run would Shield-encrypt orchestration step outputs, deprecates the `consumers-notified` output in the documentation, corrects the user agent the Shield key request sends, and pins two more of Core's contract fixtures. `@v3` gets this release on its next run.

### Fixed
- **The README no longer claims that a `step_id` containing `-` needs bracket access.** It told readers to write `${{ steps.zekt.outputs['step_my-step_status'] }}` because `${{ steps.zekt.outputs.step_my-step_status }}` would not work. Both work: a GitHub expression may dereference a property with a dot when the name starts with a letter or `_` and contains only alphanumerics, `-` or `_`, which is why GitHub's own `strategy.job-index` reads that way. The advice was wrong, not merely redundant, and has been in the README since 3.3.0. The genuine caveat about `_` in a step id is unchanged.

### Deprecated
- **`consumers-notified`** — removed in the next major version. Zekt no longer answers a consumer count, so the output reads `0`. The id to use is `event-id`, which carries the event's correlation id — the value consumers receive as `zekt.correlationId`. The output and its job summary row still exist, so nothing pinned to `@v3` breaks.

### Added
- **A warning when `shield: true` would encrypt orchestration step outputs.** A run that reports a step's outputs has no `event-type`, and Shield encrypts the payload with the keys `POST /api/shield/keys` answers for the repository the action runs in — that provider's own Shield subscribers. The repository that requested the step is not among them, so it receives an envelope it holds no key for, and the step's outputs are unusable downstream. The run still reports the output and still succeeds; the warning names the cause and says to report step outputs in plaintext. `v3.3.2` and older encrypt silently. The `shield` input and the provider-workflow section of the README say the same.
- Two more of Core's contract fixtures are copied into `__tests__/fixtures/` and tested against. `events-receive-response.json` pins the field names of the `POST /api/events/receive` 200 body, so a rename on either side cannot quietly empty the `event-id` output. `shield-envelope.json` pins the Shield envelope's wire shape, its 12-byte IV and 16-byte auth tag, the `consumerId` recipient keys, and that a consumer public key must be SPKI and not PKCS#1.

## [3.3.2] - 2026-12-02

**Never released.** 3.3.2 got no Git tag and no GitHub release, and everything below first shipped in 3.3.3. `@v3.3.2` does not resolve — use `@v3` or `@v3.3.3`, which is the minimum version for orchestration with `wait: true`. Workflows pinned to `@v3.3.0` and older can poll a cancelled orchestration, or a status they do not know, every 30 seconds until GitHub's 6-hour job limit; `@v3.3.1` still polls a status it does not know. v2 has no orchestration (`orchestrate` and `wait` are not v2 inputs), so no v2 release follows.

### Fixed
- **`wait: true` fails the step on a status it does not know, instead of polling it.** The poll used to stop only on a terminal status, so any other value Core returned (a status added after this release, or a malformed response) was polled until GitHub's 6-hour job limit, on the workflow's Actions minutes and on metered status calls. Now only `pending` and `running` keep the poll going; anything else writes the job summary and fails the step with a message naming the status. Both lists come from Core's contract fixture (`__tests__/fixtures/orchestration-terminal-statuses.json`, which now lists the non-terminal statuses too) and are tested against it.

### Added
- **`wait-timeout-minutes`** (default `300`): with `wait: true`, stop waiting after this many whole minutes and fail the step, naming the last status. The default stays below the 360-minute job limit of GitHub-hosted runners, so the step fails with a message and a job summary rather than the runner killing the job, and leaves an hour for the job's other steps. A value that is not a whole number of minutes, 1 or more, fails the run before anything is submitted. The orchestration is not cancelled when the wait ends: it carries on in Zekt.

### Changed
- `execution_status` is not set when the wait stopped on an unknown status or on `wait-timeout-minutes`; the job summary's overview gains a `Stopped Waiting` row in those cases.

## [3.3.1] - 2026-11-26

### Fixed
- **`wait: true` stops on a cancelled orchestration.** Core reports `cancelled` as a terminal status, and the action's set lacked it, so a cancelled orchestration was polled every 30 seconds until GitHub's 6-hour job timeout, on the workflow's Actions minutes. The run now ends, writes its summary, and fails with `Orchestration ended with status: cancelled`; `execution_status` can be `cancelled`. The set lives in `src/terminal-statuses.ts` and is tested against a copy of Core's contract fixture (`__tests__/fixtures/orchestration-terminal-statuses.json`).
- **Documentation: cross-step output references now show the required `$zekt` prefix.** The request schema and the README orchestration examples wrote them as `${{ steps.X.outputs.Y }}`, which is GitHub expression syntax: the consumer's runner evaluates it inside the `with:` block before this action reads the payload, and since a step id in a plan names a Zekt step rather than a GitHub workflow step, it resolves to an empty string. Anyone copying those examples submitted a plan carrying `""` with no error anywhere. Both now use `$zekt{{ … }}`, and the schema's `input` description says why the prefix is required.
- **New README section "Cross-Step Output References"**, which is the anchor the action's own `${{ steps.… }}` warning has always linked to (`#cross-step-output-references`) and which did not exist, so the warning landed at the top of the page. It also records that the warning cannot catch the inline case, because the runner has already consumed the expression by then.
- References to this action's own outputs (`${{ steps.zekt.outputs.execution_id }}`) are unchanged: those are genuine GitHub step references and keep the plain prefix.

## [3.3.0] - 2026-11-10

Orchestration step conditions (spec 162). A step may be included or excluded before anything is dispatched. The backend decides; this release is about carrying the fields and reporting the result.

### Added
- **Step conditions** — a `services[]` step may carry `condition` (a JSON boolean the GitHub runner has already evaluated; write the expression **unquoted**) and `condition_description` (display-only, max 200 chars). Both are forwarded verbatim and decided by the backend.
- New outputs with `wait: true`: `step_{step_id}_status` (`completed` | `excluded` | `failed` | `skipped` | `timed_out`) for every step, and `excluded_steps` (always written, `0` when none). An excluded step writes no `step_{step_id}_outputs_*`, which until now was indistinguishable from a step that ran and reported nothing.
- One info line per excluded step, naming the step that excluded it in a cascade. Exclusion is never a warning or an error and never changes the exit code.
- On a fire-and-forget run whose every step was excluded, a line saying nothing was sent.
- Job summary: a `condition` column, and a `status` column when the action waited (`excluded (by <step>)` for a cascade).
- A warning when the backend ignored the submitted `condition` fields entirely — i.e. a backend that predates conditions, where every step ran.
- Hints for the two mistakes only the action can see: a `condition` whose expression rendered to nothing (invalid JSON, so the payload never reaches the backend), and a quoted `"${{ … }}"` that the backend refuses as a string.
- `timeout_minutes` and `input_schema_version` are now declared on `OrchestrationStep`. They were already forwarded; only the type was missing.

### Changed
- **A failed or timed-out orchestration now writes a job summary.** `pollUntilTerminal` returns the terminal status response and the summary is written before the run is failed; previously the throw came first, so no summary was written at all for the one case where it is most wanted. The run still fails, with the same error and exit code.
- Every caller-supplied job-summary cell is HTML-escaped. `core.summary.addTable` does not escape cell text, and the new `condition` column carries free text.
- User-agent bumped to `zekt-action/3.3.0`.

### Fixed
- **Request schema brought up to date** (`specs/113-true-github-orchestration/schemas/submit-orchestration-request.schema.json`, since moved to `schemas/submit-orchestration-request.schema.json`). `OrchestrationStep` is `additionalProperties: false`, so it rejected fields the backend already accepts: `condition` and `condition_description` are now declared (with `dependentRequired` tying the description to the condition), along with `timeout_minutes` and `input_schema_version`, which the action has forwarded for some time without the schema listing them. `execution_mode` admits `parallel` and no longer describes it as reserved.
- **README: removed a stale duplicated v2 tail.** A second copy of Features / Quick Start / Inputs / Outputs from the v2.0.2 era sat below the current documentation, so the file carried two contradictory inputs tables and two outputs tables — the stale pair listed no orchestration inputs or outputs at all, still described `event-type` as always required, pinned examples to `@v2.0.2`, and claimed the action runs bash scripts on Ubuntu (it has been a Node action since 2.0.2). The v2 `Error Handling` example was the only section the current half lacked; it is kept, updated to `@v3`, under Standard Usage.

### Notes
- `condition` is **not** validated client-side: the backend refuses a non-boolean with an error naming the step, and a copy of that rule here would refuse plans a later backend accepts. The rule this follows — validate on the client only what the backend cannot report back — is written up in Core's `docs/decisions/orchestration.md`, "Step conditions" (this repository's pointer, `specs/162-orchestration-step-conditions/README.md`, is in git history at `25cd5bc`).
- Backward compatible: `condition` is opt-in and absent means included, so an existing plan behaves exactly as before.

## [3.2.0] - 2026-09-10

### Added
- **Forward `strict_output_schema_resolution` in the orchestration payload** (Zekt spec 115). Optional top-level boolean on the `orchestrate: true` payload — passed through verbatim to `POST /api/orchestration/submit`. When `true`, the backend fails a step at dispatch time if a `$zekt{{ steps.X.outputs.Y }}` reference names a field not declared in service X's published step-output schema. Defaults to `false` (unchanged resolution behavior). Rejects string coercions like `"true"` with a client-side error.
- **Surface `warnings[]` from the submit response as `::warning::` annotations.** Every advisory the backend returns on a successful submit — missing `supportsOrchestration`, nested-timeout advisories, references to undeclared output fields — is now emitted to the workflow log. Never fails the run.

### Changed
- Agent user-agent string bumped to `zekt-action/3.2.0`.

### Backward Compatibility
✅ **100% backward compatible.** Payloads that omit `strict_output_schema_resolution` produce byte-identical request bodies, and a response with no `warnings` key produces no annotations.

## [3.1.0] - 2026-09-01

### Changed
- **Shield encryption is now genuinely hybrid.** Payload is encrypted once with AES-256-GCM; the 32-byte AES key is RSA-OAEP-SHA256 wrapped per consumer. Removes the ~446-byte RSA plaintext ceiling that made `shield: true` unusable for any real payload.
- Shield envelope shape: `{ type, iv, authTag, ciphertext, recipients: { [consumerId]: wrappedKey } }` (standard base64). The `type` marker is unchanged, so the backend contract is preserved.
- Fail-fast if `/api/shield/keys` returns zero keys (previously sent payload unencrypted with a warning).
- Fail-fast if RSA wrapping fails for any consumer, surfacing the `consumerId` (previously continued on partial failure).

### Removed
- Obsolete "Payload too large for RSA encryption" error and "contact Zekt for hybrid encryption support" hint.
- Internal `EncryptedRecipient` type and the `algorithm` / `version` envelope fields.

### Inputs
- No changes — `payload` and `shield: true` remain the only Shield-related inputs.

## [3.0.0] - 2026-08-08

### Added
- **Orchestration** (`orchestrate: true`) — submit a multi-step service chain to `POST /api/orchestration/submit` in a single action call
  - New inputs: `orchestrate`, `execution_mode` (default `sequential`), `wait`
  - New outputs: `execution_id`, `execution_status`, `step_{step_id}_outputs_{field}`
  - Client-side payload validation before any API call (step_id uniqueness, service_slug format, owner resolution, depends_on references, input shape)
  - Optional poll loop (`wait: true`) — polls `GET /api/orchestration/{execution_id}/status` every 30 s until `completed | failed | timed_out`
- **Provider auto-detection** — when running inside a `repository_dispatch`-triggered workflow that is part of an orchestration, `orchestration_step_ref` is automatically read from `client_payload._zekt` and forwarded to the backend. Transparent to provider workflows — no changes required on the provider side.

### Changed
- `event-type` input is now `required: false` in `action.yml` (still required at runtime when `orchestrate: false`; validated in code)
- Agent user-agent string bumped to `zekt-action/3.0.0`

### Backward Compatibility
✅ **100% backward compatible** with v2.x — the `orchestrate` input defaults to `false` and the entire orchestration feature is opt-in. Existing provider and consumer workflows require zero changes.

## [2.0.2] - 2026-01-23

### Added
- **Shield Encryption** - Optional end-to-end payload encryption using hybrid cryptography (AES-256-GCM + RSA-OAEP)
- New `shield` input parameter (optional, default: `false`)
- POST `/api/shield/keys` endpoint integration to fetch consumer public keys
- Automatic workflow path extraction from GitHub context
- Shield envelope structure for encrypted payloads
- TypeScript migration from bash composite action
- Node.js 20 runtime (replacing bash scripts)
- Comprehensive type definitions for all API contracts
- Enhanced error handling with specific Shield-related error messages
- Job summary now shows Shield status

### Changed
- **Action runtime**: Changed from `composite` (bash) to `node20` (JavaScript)
- **API client**: Migrated from `curl` to `@actions/http-client`
- **OIDC handling**: Now uses `core.getIDToken()` instead of manual curl
- **Payload processing**: Native JSON handling instead of `jq`
- Action is now built with `@vercel/ncc` (bundled JavaScript)
- API URL default updated to `https://fxdevzektapp.azurewebsites.net`

### Dependencies
- Added `@actions/core` ^1.10.1
- Added `@actions/github` ^6.0.0
- Added `@actions/http-client` ^2.2.0
- Added `node-rsa` ^1.1.1
- Added TypeScript development toolchain

### Security
- Shield encryption uses industry-standard cryptography:
  - AES-256-GCM for symmetric encryption
  - RSA-OAEP with SHA-256 for key encryption
  - Unique AES key generated per event
  - Automatic key masking in logs

### Backward Compatibility
✅ **100% backward compatible** with v2.0.1 - Shield is opt-in only

### Migration
No changes required when upgrading from v2.0.1 to v2.0.2.
To use Shield encryption, add `shield: true` to your workflow.

## [2.0.0] - 2025-12-05

### ⚠️ BREAKING CHANGES
- **Complete rewrite** - Action is now a composite action using bash scripts
- **Zero-secret authentication** - Uses GitHub OIDC tokens instead of `GITHUB_TOKEN`
- **New inputs** - `event-type` (required), `payload`, `zekt-api-url` replace old inputs
- **New outputs** - `event-id`, `status`, `consumers-notified` replace old outputs
- **Required permission** - Workflows must set `permissions: id-token: write`
- **Removed TypeScript** - No longer a Node.js action

### Added
- GitHub OIDC authentication for zero-secret usage
- Automatic OIDC token request and handling
- Token masking in workflow logs
- Job summary with event delivery details
- Rich workflow context sent with each event (repository, actor, sha, ref, workflow)
- New API endpoint: `POST /api/events/receive`

### Removed
- TypeScript source code and bundled JavaScript
- `zekt_run_id`, `zekt_step_id`, `zekt_payload`, `github_token` inputs
- `success`, `run_id`, `step_id`, `error_message` outputs
- Node.js tooling (package.json, tsconfig.json, Jest, etc.)
- Pre-commit hooks (no longer needed)
- Coverage requirements and unit tests

### Migration Guide
**Before (v1):**
```yaml
- uses: zekt-dev-org/zekt-action@v1
  with:
    zekt_run_id: ${{ github.run_id }}
    zekt_payload: '{"data": "example"}'
    github_token: ${{ secrets.GITHUB_TOKEN }}
```

**After (v2):**
```yaml
permissions:
  id-token: write
  contents: read

steps:
  - uses: zekt-dev-org/zekt-action@v2
    with:
      event-type: 'custom-event'
      payload: '{"data": "example"}'
```

## [1.0.0] - 2025-11-26

### Added
- Initial release of Zekt Action
- Send custom JSON payloads from GitHub workflows to Zekt backend
- Payload validation (max 512 KB)
- Warning at 80% payload capacity (400 KB)
- Automatic retry logic with exponential backoff (max 3 attempts)
- Support for multiple steps in same workflow via `zekt_step_id`
- Comprehensive error handling and user-friendly error messages
- Pre-commit hooks to prevent GitHub token leaks
- TypeScript implementation with full type safety
- Jest test suite with >90% coverage
- GitHub Actions workflows for CI/CD
- Integration tests
- Detailed documentation and usage examples

### Security
- Token redaction in error messages
- Pre-commit hooks scan for token patterns
- Secure Authorization header handling
- No token logging anywhere in codebase

[Unreleased]: https://github.com/zekt-dev-org/zekt-action/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/zekt-dev-org/zekt-action/releases/tag/v2.0.0
[1.0.0]: https://github.com/zekt-dev-org/zekt-action/releases/tag/v1.0.0
