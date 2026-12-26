# Spec 187 — zekt-action security hardening

**Spec ID:** 187-zekt-action-security-hardening
**Created:** 2026-12-04
**Source of truth:** this file, in `zekt-dev-org/zekt-action`. Core links to it with the pointer README
`zektMainWeb/specs/187-zekt-action-security-hardening/README.md` (Core commit `7a957516`, 2026-12-04, approved by the
owner). This is the reverse of spec 162, whose source of truth lives in Core. Answers and changes are made here, in
place, and the plan is never copied into Core.

**Status:** 🚧 **In progress** (*amended 2026-12-22; this line used to say "Draft for discussion. Nothing is built and
nothing is authorised"*). Phases 0–6 are released and on production. Phase 7a is released as 3.9.2, with Core's half on
production (§ 15). Phase 7b is released as 3.9.3, also with Core's half on
production. Phase 7c is merged as 3.9.4 and not released, with Core's half on
production (*amended 2026-12-26*).
- § 2 sets the rules every phase follows.
- § 3 fixes the version scheme.
- §§ 4–11 hold one phase per finding.
- § 12 collects every item that needs Core's agreement.
- § 13 lists the open questions.

A phase that has Core work may start only once both sides have signed off its rows in § 12.

*Amended 2026-12-04 (Core review):* Core reviewed § 12 and § 13 in the `zekt-action-to-core` session. The review was a
read-only pass over zektMainWeb at `9e477516`.
- **Five fact corrections (C1–C5), applied in place:**
  - C1: the endpoint fixture must keep the old host pair (§ 10.3 A6.2).
  - C2: new fields in the keys response are a contract change, not an additive one (A7.2, A7.7).
  - C3: Core's fingerprint format is `SHA256:AB:CD:…` (§ 11.2).
  - C4: stored PKCS#1 keys may exist (§ 11.2).
  - C5: smaller nuances in §§ 8, 10 and 11.
- **Positions on every row** are recorded in § 12, together with the rows that still need the owner's yes.

Core's "agree" is a technical position. For the owner-gated rows, it is not the owner's yes.

*Amended 2026-12-04 (owner decisions):*
- **Where the answers come from.** In the `zekt-action-to-core` session, the owner answered every open question in
  § 13 and every owner-gated row in § 12 by choosing from options Core put to them. Each answer is recorded in place
  with the chosen option's label quoted.
- **Nothing left open.** § 13 has no open question.
- **A changed premise (Q2).** The malformed tags are `v` and `v.0.1`, which are public, plus `vv1.0.0`, which was
  never pushed (§ 4.1).

**Spec number.** 187, claimed in Core by the pointer README's commit (`7a957516`). Under Core's rule
(`zektMainWeb/docs/working-in-this-repo.md:86-87`, "The committed claim wins"), that commit is the claim. Q1 is
closed.

---

## 0. Summary

A security review on 2026-12-04 scored the action **3 / 5**. The runtime code is sound: OIDC authentication with no
stored secrets, token masking, correct AES-256-GCM + RSA-OAEP-SHA256, and tight validation of the orchestration plan.
The weak spots are the CI and release pipeline, a few trust boundaries left to the user, and documentation that
claims protections the code does not have.

This spec covers the review's **High** and **Medium** findings. Phases are ordered from lowest to highest
implementation risk, so the easy, contained wins ship first.

| Phase | Finding | Severity | Implementation risk | Core work | Target release |
|---|---|---|---|---|---|
| 0 | — Version scheme `x.yy.zz` and release-tag hygiene | — | 🟢 Low | none | none (tooling) |
| 1 | **SEC-6** SECURITY.md describes controls that do not exist | Medium | 🟢 Low | wording only | 3.3.7 |
| 2 | **SEC-3** CI and release pipeline not hardened | High | 🟢🟡 Low–Medium | none (optional) | 3.3.8 |
| 3 | **SEC-4** API URL inputs accept any scheme and host | Medium | 🟢🟡 Low–Medium | confirmations + `knownHosts` fixture key | 3.4.0 |
| 4 | **SEC-2** Remote step outputs flow into the caller's workflow unchecked | High | 🟡 Medium | charset agreement, status-500 fix; docs in zekt-docs | 3.5.0 |
| 5 | **SEC-7** Vulnerable transitive dependencies in the shipped bundle | Medium | 🟡 Medium | none | 3.6.0 |
| 6 | **SEC-1** Default API host is a `*.azurewebsites.net` name (severity revised, § 10) | ~~High~~ Medium | 🟠 Medium–High | fixture, KP-ACTION-12, smoke check, cert alert | 3.7.0 |
| 7a | **SEC-5** Shield: defence in depth inside the action | Medium | 🟢 Low | read-only count + fingerprint robustness | ~~3.8.0~~ **3.9.2** (§ 3) |
| 7b | **SEC-5** Shield: opt-in pinning of consumer key fingerprints | Medium | 🟡 Medium | contract (keys response) | ~~3.9.0~~ **3.9.3** (§ 3) |
| 7c | **SEC-5** Shield: envelope v2 with authenticated context (AAD) | Medium | 🔴 High | contract + consumer recipe | ~~3.10.0~~ **3.9.4** (§ 3) |

Phases 1, 2 and 3 do not depend on one another and can run in parallel. Phases 4, 6, 7b and 7c are gated on Core
(§ 12). Low findings from the review are listed in Appendix A, together with the phase that absorbs each one.

---

## 1. Where this came from

The owner asked for an investigation-only security review of this repository against GitHub Actions best practice,
scored from 1 to 5. Nothing was changed. The review did the following:

1. **Read all runtime code:** `src/index.ts`, `main.ts`, `api-client.ts`, `utils.ts`, `shield.ts` and
   `orchestrate.ts`, plus `action.yml`, `package.json` and `tsconfig.json`.
2. **Read the repository's automation:**
   - all three workflows in `.github/workflows/`;
   - `create-release.ps1` and `delete-workflow-entries.ps1`;
   - `SECURITY.md`, `README.md` and `CHANGELOG.md`.
3. **Checked that the shipped bundle matches the source.** It ran `ncc build src/index.ts` into a scratch folder and
   diffed the result against `dist/index.js`. The only difference was the source-map line, so the bundle is
   reproducible.
4. **Audited dependencies** with `npm audit --package-lock-only`, once for production dependencies only
   (`--omit=dev`) and once for everything. It also used `npm view` to see which major versions of `@actions/*` are
   current and whether they ship as ES modules.
5. **Read the vendored `@actions/http-client`** (`node_modules/@actions/http-client/lib/index.js:320-333`) to see how
   it handles redirects. It refuses an https → http downgrade, and it removes the `Authorization` header when a
   redirect goes to a different host.
6. **Read Core** (`C:\Develop\zektMainWeb`, read-only) to establish what each fix means for Core:
   - hosts and routing;
   - the endpoint contract fixture;
   - OIDC validation;
   - the Shield key endpoints and key upload;
   - how step outputs are stored and returned;
   - whether Core parses the action's version.

   Core paths below are relative to that repository.

**Corrections from the Core read.** Two conclusions in the original review were wrong:
- **SEC-1:** `fxdevzektapp.azurewebsites.net` is the *production* Function App. `infra-config.prod.json:2` says:
  "Its resources are named 'dev' for historical reasons: 'dev' means production". The "dev host" concern is
  withdrawn, and the finding is re-rated in § 10.
- **Low L10:** Core does not trust the `x-github-repository` header without checking it. Appendix A closes that item.

---

## 2. Rules every phase follows

- **R1. No feature degradation in Core.** Every Core change is additive, or keeps today's behaviour as its default.
  No endpoint is removed, no field is renamed, and no response shape changes for existing callers. Older action
  versions keep working: Core's catalogue lists callers pinned to `@main`, `@v2.1.0` and `@v3.2.0`
  (`specs/181-key-properties/catalogue.md:3028-3030`).
- **R2. No breaking change inside v3.** The action refuses something new only when it is already insecure *and*
  cannot work against Core today. Anything else that tightens behaviour starts as a `core.warning`. A refusal names
  the input and says how to fix it.

  **One named exception, "insecure even though it works":** a plain `http://` API URL (§ 7). It may work today
  through Core's 301 to https, but only after the bearer has crossed the wire in clear text.
- **R3. Core first, then `main`.** Several example repositories pin `zekt-action@main`, so a merge reaches them at
  once (the same constraint as spec 162). A phase whose action change depends on Core merges to `main` only after
  Core's side of that phase is on production. Moving the `v3` tag is the owner's call.
- **R4. One phase, one release.** Each phase ships as one release with one CHANGELOG entry. A phase that changes only
  the repository's tooling ships with the next release. The version is bumped in `package.json` and in both
  `HttpClient` user agents, which `__tests__/user-agent.test.ts` already enforces.
- **R5. Shared contracts change in both repositories together.** Three fixtures must be byte-identical between Core
  and this repository (`zektMainWeb/tests/contract-fixture-copies.test.mjs:18-24`): `shield-envelope.json`,
  `events-receive-response.json` and `orchestration-terminal-statuses.json`. A change to one of them is a coordinated
  pair of commits, Core's first.
- **R6. A security claim in the docs must be true of the code.** Every phase that changes behaviour updates
  `SECURITY.md` (§ 5) in the same release.

---

## 3. Version scheme — `x.yy.zz`

This spec adds about nine releases on top of 3.3.6, and later work will add more. So MINOR and PATCH may each grow
to two digits.

**Format:** `MAJOR.MINOR.PATCH`, and every git tag is `v` followed by that version.

| Part | Range | Leading zeros | Example |
|---|---|---|---|
| MAJOR (`x`) | 1 or more | never | `3` |
| MINOR (`yy`) | 0–99 | never | `3.10.0`, not `3.10.00` |
| PATCH (`zz`) | 0–99 | never | `3.10.12` |

- **"Two digits" means up to two digits, not zero-padded.** `3.04.00` is not valid SemVer: SemVer 2.0.0 § 2 says
  numbers "MUST NOT contain leading zeroes". Padded tags would also sort wrongly and break `@v3` resolution.
- **When MINOR would reach 100, release the next MAJOR** (`4.0.0`). When PATCH would reach 100, release the next
  MINOR.
- **Never compare versions as strings.** As strings, `"3.10.0" < "3.9.0"`. Code, scripts and docs compare the
  numeric parts. Range notation in docs, such as "`@v3.0.0` – `@v3.3.4`", is for human readers only.

*Amended 2026-12-22 (owner decision):* **releases raise only PATCH for now.** In the owner's words: "bump version to
3.9.2 <-- keep using "build" version incraments for now, not minor versions".
- **Phase 7a is 3.9.2,** not 3.8.0. Spec 188 and later work had already used 3.8.0 to 3.9.1.
- **Phases 7b and 7c** take the next PATCH at the time they ship, not 3.9.0 and 3.10.0. Where §§ 11.2–11.4 still name
  3.8.0, 3.9.0 or 3.10.0 for a phase, read it this way.
- The format and ranges above are unchanged.

**What already handles two-digit numbers** (checked 2026-12-04):

| Place | Today | Two-digit safe? |
|---|---|---|
| `__tests__/user-agent.test.ts:19` | `^\d+\.\d+\.\d+$` | ✅ yes, but allows three or more digits and leading zeros |
| `create-release.ps1:12` | `git tag --sort=-v:refname` + `^v\d+\.\d+\.\d+$` | ✅ sorts by number (`v3.10.0` > `v3.9.0`) |
| `.github/workflows/release.yml` | `cut -d. -f1` for the major tag | ✅ |
| `.github/workflows/release.yml:6` | trigger `tags: ['v*']` | ⚠️ any tag starting with `v` triggers a release, including malformed ones |
| Core | no User-Agent or version parsing in `backend/api/CustomerApi`; public snippets may only say `@v3` (`tests/zekt-action-refs.test.mjs:26,29`) | ✅ unaffected |

---

## 4. Phase 0 — Version scheme and release-tag hygiene

**Risk:** 🟢 Low. **Effort:** S. **Core work:** none. **Release:** none of its own; lands on `main` before 3.3.7.

### 4.1 Problem
- Nothing enforces the scheme in § 3. A typo such as `v3.4.00` or `v3.100.0` would be tagged and released.
- `release.yml` triggers on `v*`. A malformed tag starts a full release and force-moves a malformed major tag.
  **It has already happened.**
  - The public tag `v.0.1` gave `VERSION=.0.1`, then `MAJOR_VERSION=` (empty), and the workflow created and pushed
    the annotated tag **`v`**, made by github-actions.
  - Both `v` and `v.0.1` are on GitHub, each with a GitHub release, "Release v" and "Release v.0.1", dated
    2026-01-23. This was checked with `git ls-remote --tags origin` and `gh release list` on 2026-12-04.
  - A third malformed tag, `vv1.0.0`, exists **only locally** and was never pushed.
- The version lives in three places (`package.json`, `src/api-client.ts:11`, `src/shield.ts:19`). A test keeps them
  equal, but each bump still means hand-editing three files.

### 4.2 Resolution
1. **One pattern, used everywhere:**
   `^[1-9][0-9]*\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)$`.
   - Applies it in `__tests__/user-agent.test.ts`, which tightens the existing `toMatch`.
   - Applies it in `create-release.ps1`.
   - Applies it in a new first step of `release.yml` that fails the run on a mismatch.
2. **`release.yml` trigger:** `tags: ['v[0-9]+.[0-9]+.[0-9]+']`, with the regex step above as the exact check (the
   GitHub filter pattern cannot express "no leading zeros").
3. **`create-release.ps1`** refuses to produce a MINOR or PATCH above 99 and says to release the next MAJOR instead.
4. **A new test, `__tests__/changelog-version.test.ts`,** checks that the first `## [x.y.z]` heading in `CHANGELOG.md`
   equals `package.json`'s version.
5. **Delete the three malformed tags (Q2, owner chose "Delete all three").**
   - The tags: the local `vv1.0.0`, and the public `v` and `v.0.1` together with their GitHub releases.
   - **This cannot be undone** for anyone who pinned `@v` or `@v.0.1`.
   - It runs as a Phase 0 step, and only after the owner confirms again in the session at the moment it runs. The
     2026-12-04 approval is the decision, not the go-ahead for a specific run.
   - It runs after the `release.yml` trigger fix (item 2), so no new malformed tag can appear in between.
   - Commands, for reference: `gh release delete v --cleanup-tag`, `gh release delete v.0.1 --cleanup-tag` and
     `git tag -d vv1.0.0`. Then check with `git ls-remote --tags origin` that both public tags are gone.
6. **Optional: one version constant.** Export `USER_AGENT` from `src/version.ts` and import it in `api-client.ts` and
   `shield.ts`. The user-agent test then checks one file. It removes the class of bug the test's own comment
   describes, where the user agent in `shield.ts` stayed at 2.0.2 through several releases.

### 4.3 Core: implications and alignment
None. Core does not parse the version, and its public-snippet test allows only `@v3`, which keeps working for 3.10.x.
Row **A0.1** (§ 12) records that as a confirmation, not as work.

### 4.4 Considerations, risks, dependencies
- **Deleting `v` and `v.0.1` breaks any workflow that pinned `@v` or `@v.0.1`.** The owner accepted this (Q2).
  Deleting `vv1.0.0` affects only the local checkout.
- The stricter trigger means a mistyped tag no longer releases anything at all. That is the intent.

### 4.5 Acceptance
- A tag `v3.4.00`, `v3.100.0`, `vv3.4.0` or `v.0.1` fails at the first step of `release.yml`.
- `git ls-remote --tags origin` lists neither `v` nor `v.0.1`, and their releases are gone.
- `v3.10.0` releases and moves `v3`.
- All tests pass.

---

## 5. Phase 1 — SEC-6: SECURITY.md describes controls that do not exist

**Severity:** Medium. **Risk:** 🟢 Low. **Effort:** S. **Core work:** wording alignment. **Release:** 3.3.7 (docs).

### 5.1 Problem
`SECURITY.md` claims controls that the repository does not have. The review checked each claim against the tree:

| Claim | Reality |
|---|---|
| A Husky pre-commit hook in `.husky/pre-commit` blocks token leaks | No `.husky/` directory, and Husky is not in `package.json` |
| Errors pass through `redactSensitiveInfo()` in `src/utils.ts` | The function does not exist; `grep -rn redact src dist/index.js` returns nothing |
| The token is read via `core.getInput('github_token')` in `src/run.ts` | Neither the input nor the file exists. The action uses OIDC (`core.getIDToken`) |
| Tests in `tests/utils.test.ts` | Not present; tests live in `__tests__/` |
| "Store `GITHUB_TOKEN` as a repository secret" | The action takes no token input |
| Last updated 2024, version 1.0.0 | Current version is 3.3.6 |

A security policy that overstates what the code does is itself a security problem. Reviewers and users rely on it,
and it gives no real reporting channel.

### 5.2 Resolution
Rewrite `SECURITY.md` to describe what the code actually does:
1. **Supported versions.** The latest MINOR of `v3` gets fixes, and `@v3` always resolves to it. `v1` and `v2` are
   unsupported.
2. **Reporting.** GitHub private vulnerability reporting on this repository (the owner enables it under Settings, as
   in § 6.2 h), plus Zekt's published RFC 9116 contact, `https://www.zekt.dev/.well-known/security.txt`.
   - **Owner's choice (Q7, "hello@ + GitHub"):** `SECURITY.md` names `mailto:hello@zekt.dev`, the same contact as
     `security.txt`, and links to that file. Core's `tests/security-surface.test.mjs` guards it. Core changes nothing.
   - **No response-time promises** until the owner sets them.
3. **Authentication model.**
   - A GitHub OIDC token with audience `api://zekt`, issued per run and masked with `core.setSecret`.
   - Refreshed every four minutes during `wait: true`.
   - Sent only in the `Authorization` header, to the two configured hosts.
   - No long-lived secret is accepted or needed.
4. **What leaves the runner.** Each endpoint, and which fields of the run's context and payload it receives.
5. **Shield trust model, stated honestly.** The ciphertext is opaque to Zekt. The consumers' public keys, however, are
   served by Zekt, so Zekt is trusted to serve the right keys. This stays true until Phase 7b gives providers a way to
   pin them. The paragraph also states (A1.1):
   - **Key type:** keys are SPKI RSA of at least 2048 bits.
   - **Who gets which keys.** Core releases keys only to the calling run's repository, bound by GitHub repository id,
     and to that run's `workflow_ref`. It releases them only for consumers whose subscription is active and whose
     scope names that repository and either that workflow or no workflow.
   - **Who can change a key.** Today any member of a consumer account can replace that account's key, until A7.4 is
     decided.
6. **The trust boundary on orchestration outputs.** Step outputs come from another repository's workflow and must be
   handled as untrusted input (§ 8).
7. **A short "how to verify a release" section.** Filled in by Phase 2 (provenance).

Add `__tests__/security-md.test.ts`. It collects every back-ticked repository path in `SECURITY.md`, such as
`` `src/…` `` or `` `__tests__/…` ``, and asserts that each one exists. This stops the document from drifting again.

### 5.3 Core: implications and alignment
- **A1.1:** the Shield trust-model paragraph must agree with Core's key properties:
  - **KP-SHIELD-01:** Zekt holds only consumer public keys, SPKI RSA of at least 2048 bits.
  - **KP-SHIELD-04:** keys are released only for the token's repository and workflow.

  *Core: agree with change.* The three statements in § 5.2 item 5 are Core's additions.

  Core-side follow-up, the owner's call: Core's own copy over-claims in the same way. `Shield.js:326` says "only YOU
  can read … (Zero-Knowledge)" with no caveat about the key directory. It should carry the same honest sentence.
- **A1.2:** the public Shield pages advertise "RSA-4096" in two places, `Shield.js:326` and
  `public/zekt-terminology.html:400`. The enforced floor is 2048 bits (`UpdateConsumerShieldKeyFunction.cs:394-474`).

  *Core: agree.* Fix the copy and keep the floor. Reuse `Shield.js:297`'s wording, "at least 2048 bits (4096
  recommended)". This is Core's work, wording only, and does not gate the phase.
- **A1.3:** the disclosure contact (Q7). Core already publishes `https://www.zekt.dev/.well-known/security.txt`, with
  `Contact: mailto:hello@zekt.dev`, expiring 2027-10-01.

  **Owner: "hello@ + GitHub".** `SECURITY.md` names that address and GitHub private vulnerability reporting, with no
  response times yet. Core changes nothing.

### 5.4 Considerations, risks, dependencies
- No runtime change and no risk to callers.
- Later phases amend `SECURITY.md` as each control lands (R6).

### 5.5 Acceptance
- Every statement in `SECURITY.md` points to code or a setting that exists.
- The path-existence test passes.
- Core has signed off A1.1–A1.3.

---

## 6. Phase 2 — SEC-3: CI and release pipeline not hardened

**Severity:** High. **Risk:** 🟢🟡 Low–Medium. **Effort:** M. **Core work:** none required. **Release:** 3.3.8, the
first release cut by the hardened pipeline.

### 6.1 Problem
The action's code is only as trustworthy as the pipeline that publishes `dist/index.js` and moves `v3`. Every
`@v3` caller runs whatever that tag points to. The review found these gaps:

| Gap | Where |
|---|---|
| Third-party actions pinned to movable tags, not commit SHAs (`actions/checkout@v7`, `softprops/action-gh-release@v3`) | all workflows |
| No `permissions:` block, so the job gets the repository's default token permissions, which can be write-all | `build.yml` |
| CI never runs `npm test` or `npm run lint` | `build.yml` |
| No check that `dist/` matches `src/`; a hand-edited bundle would ship unnoticed | `build.yml`, `release.yml` |
| The release job neither builds nor tests; it publishes whatever the tag points at, with `contents: write` at workflow level | `release.yml` |
| Step outputs and `github.ref_name` interpolated straight into `run:` scripts | `release.yml`, "Update major version tag" |
| The release can be cut from a commit that is not on `main` | `release.yml` |
| `v3` is force-moved with no protection on who may move it | `release.yml`, `create-release.ps1` |
| No build provenance or attestation for `dist/index.js` | — |
| No Dependabot, CodeQL, OpenSSF Scorecard or CODEOWNERS | `.github/` holds only `workflows/` |
| `checkout` keeps the token in `.git/config` (`persist-credentials` defaults to true) | all workflows |
| `delete-workflow-entries.ps1` deletes every workflow run and artifact, which erases the CI audit trail | repository root |

### 6.2 Resolution
a. **Least privilege.**
   - `permissions: {}` at the top of every workflow.
   - Each job then gets only what it needs: `contents: read` for build, `contents: write` only on the release job
     (plus `id-token: write` and `attestations: write` for item f).
   - `integration-test.yml` keeps `id-token: write` and `contents: read`, as today.

b. **Pin every action to a full commit SHA** with a version comment, for example
   `actions/checkout@<sha> # v7.0.1`. Add `.github/dependabot.yml` for `github-actions` and `npm`: weekly, with minor
   and patch updates grouped.

c. **CI runs the real checks.** `build.yml` runs `npm ci`, then `npm run lint`, `npm test` and `npm run build`, with
   `persist-credentials: false` on checkout. Two clean-ups come with it:
   - remove the `if: contains(github.event.head_commit.message, 'node') || …` condition, so the build always runs;
   - add `npm audit --omit=dev --audit-level=high`. It runs as a warning until Phase 5 clears today's advisories,
     then becomes a required check.

d. **Bundle drift check.** After `npm run build`, run `git diff --exit-code -- dist/`. Add a `.gitattributes` entry,
   `dist/** text eol=lf`. This repository is developed on Windows, and a CRLF checkout would otherwise make the check
   fail for reasons that have nothing to do with the code.

e. **Release workflow.**
   - Validate the tag (Phase 0) and check that the tagged commit is on `main`
     (`git merge-base --is-ancestor "$GITHUB_SHA" origin/main`).
   - `npm ci`, then lint, test, build and the drift check, before anything is published.
   - Pass values through `env:` instead of `${{ }}` inside `run:`, for example `VERSION: ${{ steps.v.outputs.VERSION }}`
     and then `"$VERSION"` in the script.
   - Put `contents: write` on the job only.

f. **Provenance.** Add `actions/attest-build-provenance` on `dist/index.js` and `action.yml` in the release job. Add
   a "Verify a release" section to `SECURITY.md` and the README, using `gh attestation verify`.

g. **Code scanning and ownership.**
   - A CodeQL workflow (`javascript-typescript`) on pull requests and weekly.
   - An OpenSSF Scorecard workflow, so the score is published.
   - `.github/CODEOWNERS` covering `dist/`, `action.yml`, `.github/` and `src/shield.ts`.

h. **Repository settings.** These are the owner's to change, not code:
   - a branch ruleset on `main`: PR required, the checks from item c required, no force-push;
   - a tag ruleset on `v*`: only the release workflow, through its bypass, and admins may create or move tags;
   - private vulnerability reporting, secret scanning and push protection switched on;
   - immutable releases for `vX.Y.Z`. **Owner: "Yes, after a test" (Q8).** Switch them on only after a throw-away
     release proves the workflow can still move `v3`. The same test checks the effect on `v2`, which has a release
     object of its own. This is a repository setting, changed by the owner. *Amended 2026-12-22: tested, then switched
     on (§ 15).*

i. **Delete `delete-workflow-entries.ps1`. Owner: "Retire it" (Q9).** Run history is then governed by GitHub's
   Actions retention settings.

### 6.3 Core: implications and alignment
- No API, contract or behaviour change. Callers see the same action.
- **A2.1 (optional, recommended):** the example repositories that pin `zekt-action@main`
  (`specs/181-key-properties/catalogue.md:3028-3030`) move to `@v3`. Then an unreleased `main` never reaches them, and
  R3 is needed less. `@v3` always resolves to the latest release, so nothing is lost.

  *Core: agree.* The pins live in the example repositories, not in zektMainWeb, so this is the owner's work there.

  The `@v2.1.0` pins (`zekt-hello-provider-repo`, `zekt-disciple-provider-repo`, `zekt-demo-provider`) are exactly
  the callers A6.4 protects. They can stay where they are.
- **A2.2 (optional):** the customer docs explain how to check the attestation.

  *Core: agree.* Customer docs live in **zekt-docs**, not in Core's `public/`, so this is a zekt-docs change. Core's
  public-snippet test already enforces `@v3` (`tests/zekt-action-refs.test.mjs`).

### 6.4 Considerations, risks, dependencies
- **SHA pins go stale without Dependabot.** Items b and c land together.
- **A tag ruleset can block the workflow's own force-move of `v3`.** Give the release workflow a bypass and test it
  with a throw-away tag, for example `v0.0.1`, which is deleted afterwards.
- **The drift check will fail on the first run if `dist/` was committed with CRLF line endings.** Normalise once in
  the same PR.
- **The CI audit step stays non-blocking until Phase 5,** or it would block every PR from today.
- Rulesets and the other settings in item h are account changes the owner makes. This spec lists them; it does not
  make them.

### 6.5 Acceptance
- Every `uses:` points at a 40-character SHA.
- Every workflow has a top-level `permissions:` block.
- A PR that changes `src/` without rebuilding `dist/` fails CI.
- A tag on a commit that is not on `main` fails the release.
- 3.3.8 carries a verifiable provenance attestation.
- The OpenSSF Scorecard result is published.

---

## 7. Phase 3 — SEC-4: API URL inputs accept any scheme and host

**Severity:** Medium. **Risk:** 🟢🟡 Low–Medium. **Effort:** S. **Core work:** confirmations, plus the `knownHosts` fixture key. **Release:** 3.4.0.

### 7.1 Problem
`zekt-api-url` and `orchestration-api-url` are used exactly as given (`src/utils.ts:15-20`):
- **Plain `http://` is accepted,** so the OIDC bearer goes over the wire in clear text.
- **Any host is accepted,** so a typo or a malicious value sends the token to that host.

A token captured either way can be **replayed against Core** until it expires (about five minutes):
- Core checks issuer, audience, signature and lifetime, with a 30 s clock skew
  (`Services/GitHubOidcValidationService.cs:200-206`).
- It keeps no `jti` replay cache (same file: `jti` is not among the extracted claims, :218-234).

Redirects are **not** the problem: `@actions/http-client` refuses an https → http downgrade and removes
`Authorization` on a redirect to another host (verified in the vendored code). The exposure is the first request.

### 7.2 Resolution
In `getActionInputs()`, normalise both URLs with a new `validateApiUrl(name, raw)`:
1. Parse with `new URL(raw)`. If parsing fails, refuse and name the input.
2. **Require `https:`.** Allow `http:` only for the loopback hosts `localhost`, `127.0.0.1` and `[::1]`, which local
   `func start` development uses. Any other `http:` is refused with a message that names the input.
3. Refuse credentials in the URL (`https://user:pass@host`), a query string and a fragment.
4. Drop a trailing `/`, so `${apiUrl}/api/...` never produces `//api`.
5. **Known hosts give no warning. Any other host gets a `core.warning`, not a refusal (R2).** The known hosts are:
   - `www.zekt.dev` and `staging.zekt.dev`;
   - `api.zekt.dev` and `api.staging.zekt.dev`;
   - `fxdevzektapp.azurewebsites.net` and `fxstagzektapp.azurewebsites.net`;
   - loopback.

   The warning names the host and says that the run's OIDC token is sent there.
6. Unit tests for each rule, and the README input table updated.
7. **The zekt-action half of the endpoint fixture lands in this phase.** Copy `Contracts/zekt-action-endpoints.json`
   to `__tests__/fixtures/` with **today's** values and add it to Core's `contract-fixture-copies.test.mjs`. This
   closes the pending row `docs/pending-checks.md:136`; it does not wait for Phase 6.

   The known-hosts list in item 5 is read from that fixture's `knownHosts` key (A3.2), not hard-coded twice. Core
   writes the key first (R5).

### 7.3 Core: implications and alignment
- **A3.1:** Core confirms that the Function Apps (production and staging) and the Static Web Apps are HTTPS-only.

  *Core: agree, confirmed.*
  - `functionsApp.bicep:804` sets `httpsOnly: true`, with `minTlsVersion: '1.2'` and `ftpsState: 'Disabled'`
    (:795-796). One template serves both environments.
  - Static Web Apps redirect http to https at the platform, and the site sends HSTS
    (`max-age=31536000; includeSubDomains; preload`).

  Because `httpsOnly` answers http with a 301 to https, and the client re-sends to that location, an `http://` URL
  probably *works* today, after the token has crossed the wire in clear. That makes the refusal the named R2 exception
  (§ 2), not a case of "cannot work". Core accepts refusing it.
- **A3.2:** the known-hosts list in § 7.2 item 5.

  *Core: agree with change.*
  - The six hosts are exactly production's and staging's `publicHost`, `publicApiBaseUrl` and
    `functionAppCustomHostname` (`Helpers/DeploymentUrls.cs:22-23`; `infra-config.prod.json:15,40-43`;
    `infra-config.stag.json:41-44`).
  - They go under a **separate key, `knownHosts`,** in `zekt-action-endpoints.json`, not inside its `hosts`. `hosts`
    means "what an unset input calls" and is pinned to production.
  - Core's test derives the expected set from both infra-configs, so a new Core host fails the test until the list
    follows it.
- **A3.3:** a `jti` replay cache. *Core: declined for now.*
  - Tokens are already bound to the audience, the repository id and the run, and they live about five minutes.
  - A cache would have to be shared across Function instances, not held in memory, and keyed per endpoint and
    `run_id` so `wait: true` keeps working.
  - If the owner wants one, it goes into Core's `docs/deferred/`. Out of scope for spec 187.

### 7.4 Considerations, risks, dependencies
- **Who could break:** a caller who sets an `http://` URL to a non-loopback host. Such a call may work today through
  Core's 301 (A3.1), but it sends the bearer in clear first. Refusing it is the R2 exception named in § 2, and the
  CHANGELOG says so plainly.
- Self-hosted or test deployments on other hosts keep working; they only get a warning.
- The list of known hosts must be kept in step with Core. The `knownHosts` key (A3.2) is how drift gets caught.

### 7.5 Acceptance
- `http://example.com` is refused, naming the input.
- `http://localhost:7071` is accepted.
- `https://evil.example` runs with a warning.
- A trailing slash is normalised.
- `__tests__/fixtures/zekt-action-endpoints.json` is byte-identical to Core's, including `knownHosts`.
- Core has signed off A3.1 and A3.2.

---

## 8. Phase 4 — SEC-2: Remote step outputs flow into the caller's workflow unchecked

**Severity:** High. **Risk:** 🟡 Medium. **Effort:** M. **Core work:** additive. **Release:** 3.5.0.

### 8.1 Problem
With `orchestrate: true` and `wait: true`, the action writes one output per step output field
(`src/orchestrate.ts:562-573`):

```ts
core.setOutput(`step_${step.step_id}_outputs_${field}`, String(value));
```

**The data crosses a trust boundary.** The values are reported by the service's repository, which is usually a
different account from the requester.

**Any workflow run in that repository can report them, not only the dispatched one.** Between dispatch and binding,
`events/receive` accepts a step output from any workflow run of the step's repository. This is a known Core defect,
recorded in `docs/pending-checks.md` (spec 181 § 11 A2, KP-CORR-01), and it is waiting on an owner decision. The
untrusted source is therefore "any workflow in the provider's repository".

Core stores the raw JSON (`EventReceiverFunction.cs:430`, `GetRawText`) and enforces no validation of field names,
values, types or sizes, beyond a 1,048,576-character body cap (`EventReceiverFunction.cs:43,164-178`). When the
service declares a step-output schema, Core adds *advisory* warnings (`CollectOutputValidationWarningsAsync`, stored
as `OutputValidationWarnings`, `OrchestrationService.cs:1961-2018,2087-2123`), but it never refuses an output. The
status response returns the values unchanged (`OrchestrationQueryService.cs:101-103`).

`@actions/core` writes outputs through `GITHUB_OUTPUT` with a random delimiter, so a value cannot inject further
outputs. The problems are downstream:

1. **Script injection in the caller's workflow.** The README's own example (`README.md:341-344`) puts these outputs
   straight into `run:`:
   ```yaml
   run: |
     echo "Subscription ID: ${{ steps.orch.outputs.step_create-sub_outputs_subscription_id }}"
   ```
   A malicious or compromised service repository can return a value such as `"; curl … | sh; "`. That runs in the
   requester's job, with the requester's token and secrets. This is the classic GitHub Actions injection pattern, and
   the documentation teaches it.
2. **Output names that collide.** `step_id` may contain `_` (`STEP_ID_RE = /^[a-zA-Z0-9_-]+$/`), and field names are
   unconstrained. So two different outputs can produce the same name, and the later write silently replaces the
   earlier. For example, step `a` with field `b_outputs_c`, and step `a_outputs_b` with field `c`, both become
   `step_a_outputs_b_outputs_c`. That lets one step shadow another step's output.
3. **Field names are not checked.** A name with spaces, `.`, or characters GitHub expressions cannot address produces
   an output no workflow can read.
4. **Non-string values are flattened badly.** `String(value)` turns an object into `"[object Object]"` and an array
   into `"1,2"`.
5. **Unescaped job summary (Low L9, folded in here).** The standard-path job summary writes `event-type` and the
   server's `eventId` without HTML escaping (`src/main.ts:137,146`). The orchestration summary already escapes its
   cells (`escapeHtml`, `src/orchestrate.ts:220`).

### 8.2 Resolution
a. **Docs first.** This is the most effective change and has no runtime risk.
   - Every README example passes outputs through `env:`, for example
     `env: { SUB_ID: "${{ steps.orch.outputs.… }}" }` with `run: echo "$SUB_ID"`.
   - A new section, "Treat step outputs as untrusted input", explains the trust boundary and links to GitHub's
     guidance on script injection.
   - `action.yml`'s output descriptions say the same.

b. **Field-name allow-list.** Two charsets are involved, and they must not be confused:

   - **Template-addressable (agreed with Core, A4.1):** `^[a-zA-Z0-9_-]{1,128}$`. In Core, a `.` in a template
     reference is a *path separator*. `$zekt{{ steps.a.outputs.x.y }}` walks into the nested field `x` → `y`
     (`OrchestrationTemplateResolver.cs:32,128,210`). It never addresses a top-level field literally named `x.y`.
   - **Written as an action output (the action's call):** `^[a-zA-Z0-9_.-]{1,128}$`. A dotted top-level field is
     still written. A workflow can read it with bracket syntax, `steps.orch.outputs['step_a_outputs_x.y']`, and today
     it is written too, so dropping it would remove a working output (R1/R2). The docs say plainly that such a field
     is *not* template-addressable.

   Any other field is skipped with one `core.warning` naming the step and the field, never the value. Every field a
   template can address, and every field a workflow can read today, keeps its output.

c. **Collision guard.** Build the full name → (step, field) map before writing anything.
   - A name produced by two different pairs is written for neither, and a warning names both pairs. Owner: "Write
     neither + warn" (Q5).
   - These names are reserved: the always-present outputs `execution_status`, `excluded_steps` and
     `step_<id>_status`, plus `resumed_from` and `attempt`, which spec 184 introduces (A4.6). An output field that
     would collide with a reserved name is skipped.

d. **A new structured output, `step_outputs`.** It is additive: one JSON object
   `{ "<step_id>": { "<field>": <value> } }` with no flattening and no collisions, read in a workflow with `fromJSON()`.
   - It is documented as the recommended way to read outputs.
   - GitHub limits a job's outputs to 1 MB in total, and Core caps a body at about 1 M characters. When the JSON
     would exceed 900 KB, the output is left out with a warning.

e. **Value encoding. Owner: "JSON" (Q4).** Strings are written unchanged. Numbers and booleans keep `String(value)`. Objects and
   arrays become `JSON.stringify(value)` instead of `"[object Object]"` or `"1,2"`.

   This changes the value of an output that is useless today ("[object Object]"), so it is called out in the
   CHANGELOG as a fix, not presented as a feature.

f. **Defensive reading of the response.** If a step's `outputs` is not a plain object, skip it with a warning instead
   of throwing.

g. **Optional input `mask-step-outputs` (default `false`).** When it is `true`, each output value is passed to
   `core.setSecret` before it is written. It is for callers who must not see provider data in logs. Additive.

h. **Escape the standard-path summary cells** (`main.ts:137,146`) with the same `escapeHtml`, moved to `src/utils.ts`
   and shared.

### 8.3 Core: implications and alignment
- **A4.1 — output field-name charset.** The shared *template-addressable* charset for top-level step output fields
  is `^[a-zA-Z0-9_-]{1,128}$`, with no `.` because `.` is Core's path separator.
  - Core *may* add an **advisory** warning at write time in `CaptureStepOutputAsync` when a field falls outside it,
    in the same style as the existing advisory schema check (`OrchestrationService.cs:2087-2123`). Core does not
    commit to building it.
  - Core does **not** refuse such outputs. Refusing would degrade providers who report them today (R1).
  - Whether the action still writes dotted fields as outputs is the action's call. It does, as described in 8.2 b.

  *Core: agree with change.* The change is the charset without `.`.
- **A4.2 — step_id charset in Core (Core-only, not gating). Owner: "Refuse / \ ? # now".**
  - Core refuses those four characters at validation.
  - It counts stored step IDs outside `^[a-zA-Z0-9_-]{1,64}$`, and enforces the rest only if the count is 0.
  - KP-ACTION-09 is amended in place.

  Background:
  - Core checks only that step IDs are unique (`OrchestrationPlanValidator.cs:53-60`). The missing format check is
    KP-ACTION-09, a known gap; step IDs end up in Cosmos ids `step-{exec}-{step}` (`catalogue.md:3229-3234`). The
    action already enforces `^[a-zA-Z0-9_-]{1,64}$` on submit, but other submitters (console, MCP) may not.
  - *Core's refinement:* the characters Cosmos refuses in ids (`/`, `\`, `?`, `#`) already make such a plan fail when
    it is written. Refusing them at validation therefore degrades nothing and needs no measurement.
  - For the rest of the action's charset, Core counts stored step IDs outside it first, and enforces only if the
    count is 0.
- **A4.3 — robust status response.** `OrchestrationQueryService.cs:101-103` deserialises `outputs` as
  `Dictionary<string, object>`. An array or scalar output throws `JsonException`, which
  `GetOrchestrationStatusFunction`'s catch (:220) turns into a 500 **for the whole status response**, not only for
  that step. Spec 181 now accepts such outputs (plan :775).

  *Core: agree, very likely real.* Core first confirms it with a test that fails, then fixes it by returning
  non-object outputs unchanged, an additive change. Item 8.2 f stays, for older Core and for the window before the
  fix.
- **A4.4 — public docs.** *Core: agree; nothing to change in Core's own pages.*
  - Core's `public/` has no step output inside `run:`. Its only two `${{ steps.*.outputs.* }}` snippets
    (`public/zekt-action.html:197`, `public/zekt-terminology.html:407`) pass an output into a `with:` input, which is
    not a script-injection sink.
  - Customer reference docs live in **zekt-docs**. The `env:` move and the `step_outputs` mention go there.
  - Optional for Core: a test that no public snippet puts `${{ … }}` inside `run:`.
- **A4.5 — spec 185 (Redaction Guard on step outputs).** It is a draft and complements this phase. Once it is built:
  - redacted values reach the action as `***REDACTED***`;
  - an additive `redactionGuard` field appears per step (P14).

  The action will show it in the summary in a later minor release. Neither spec blocks the other.
- **A4.6 — spec 184 (resume).** It adds the input `resume_on_rerun` and the submit-response fields `resumed_from` and
  `attempt` (spec 184 plan :173). This phase reserves `resumed_from` and `attempt` (8.2 c). *Core: agree.*

### 8.4 Considerations, risks, dependencies
- **Behaviour changes for edge cases only:**
  - outputs with unaddressable names disappear (they could not be read anyway);
  - colliding names are no longer written at all (before, one silently replaced the other);
  - object and array values change from useless to JSON.

  Each is listed in the CHANGELOG.
- The docs fix protects callers on every version, including pinned old ones. The code changes protect 3.5.0 and
  later.
- Values stay unvalidated by design: the action cannot know what is "safe" for the caller's script. The safe-usage
  pattern (`env:`) is the actual fix. Masking stays opt-in.

### 8.5 Acceptance
- The README contains no `${{ steps.*.outputs.* }}` inside `run:`.
- The collision example in 8.1 writes neither output and warns.
- An object output arrives as JSON.
- `step_outputs` round-trips through `fromJSON`.
- A non-object `outputs` does not fail the step.
- A dotted field is still written, and the docs say it is not template-addressable.
- Core has signed off A4.1 and A4.4.
- The zekt-docs change for A4.4 is merged.

---

## 9. Phase 5 — SEC-7: Vulnerable transitive dependencies in the shipped bundle

**Severity:** Medium. **Risk:** 🟡 Medium. **Effort:** M–L. **Core work:** none. **Release:** 3.6.0.

### 9.1 Problem
`npm audit --omit=dev --package-lock-only` (2026-12-04) reports 4 advisories, 2 high and 2 moderate, in dependencies
that are **bundled into `dist/index.js`**:

- `@fastify/busboy ≤ 3.2.1`, via `undici 5.29.0`. Two advisories: **GHSA-x8mw-p69m-v3mx** (denial of service through
  a prototype-named multipart header) and **GHSA-gxm5-99cw-xjw9** (CRLF injection through a multipart filename).
- They are pulled in by `@actions/http-client 2.2.3` (`undici ^5.25.4`) and `@actions/github 6.0.1`
  (`undici ^5.28.5`).

**Exploitability in this action is low.** The vulnerable code parses *multipart* bodies (`Response.formData()`), and
the action only sends and reads JSON. Still, every user's scanner flags the bundle, and the next undici advisory may
not be as benign.

**The fix is a module-system migration.** npm's proposed fix, `@actions/http-client@4.0.1`, is a major version. The
current majors are `@actions/core 3.0.1`, `@actions/http-client 4.0.1` and `@actions/github 9.1.1`, and all three are
**ES-module only** (`"type": "module"`, checked with `npm view` on 2026-12-04).

Dev-only dependencies add 2 critical, 11 high, 2 moderate and 1 low advisory (20 in total, including the 4
production ones). They do not ship, but they run in CI with a token.

### 9.2 Resolution
1. **Drop `@actions/github` entirely.** It is used only for `context`: `repo`, `runId`, `actor`, `sha`, `ref` and
   `workflow`. Read those from `GITHUB_REPOSITORY`, `GITHUB_RUN_ID`, `GITHUB_ACTOR`, `GITHUB_SHA`, `GITHUB_REF` and
   `GITHUB_WORKFLOW`, in a small `src/context.ts` with tests.

   This removes octokit and one undici copy from the bundle, and roughly halves `dist/index.js` (1.18 MB today).
2. **Move to `@actions/core` 3.x and `@actions/http-client` 4.x** (undici 6.x, no busboy for JSON paths). Switch the
   TypeScript output to ESM (`"module": "nodenext"`, `"type": "module"`). ncc bundles ESM, and `runs.using: node24`
   supports it.
3. **Test harness.** Jest's mocks of `@actions/core` and `./api-client` must work under ESM. Use ts-jest's ESM preset
   with `jest.unstable_mockModule`, or move to Vitest. Choose whichever keeps the existing tests unchanged in intent.
   All 10 suites must pass before and after, with the same assertions.
4. **Dev dependencies:** ESLint 9 (flat config) with typescript-eslint 8, and Jest 30 or Vitest. Dev-only, so no
   effect on callers.
5. **CI audit becomes blocking.** `npm audit --omit=dev --audit-level=high`, introduced in Phase 2, becomes a required
   check.
6. **Interim option, if the migration slips.** An npm `overrides` entry forcing a patched `@fastify/busboy` under
   undici 5. Valid only if undici 5 runs correctly against busboy 3.x, which tests must prove. Treat it as a stopgap,
   not the fix.

### 9.3 Core: implications and alignment
- No API or contract change.
- **A5.1 (confirmation):** the request body fields must stay byte-identical after the context replacement in item 1:
  `repository`, `workflowRunId`, `triggeredBy`, `commitSha`, `ref` and `workflow`. This matters because:
  - Core requires body `repository` to equal the token's `repository` claim, ignoring case, and answers 403 otherwise
    (`EventReceiverFunction.cs:203-209`);
  - submit refuses a `workflow_run_id` that differs from the token's (`SubmitOrchestrationFunction.cs:147-157`).

  `GITHUB_REPOSITORY` is what `@actions/github` derives `context.repo` from. A test pins that equality. Core's
  contract fixtures do not change.

  *Core: agree, confirmed.* Core adds one condition. KP-SHIELD-04 refuses a keys-request `workflowPath` that names a
  workflow other than the token's `workflow_ref`. The action sends only `repository` today. If `src/context.ts` ever
  starts sending `workflowPath`, it must derive it from `GITHUB_WORKFLOW_REF`, never from `GITHUB_WORKFLOW`, which is
  the workflow's display name.

### 9.4 Considerations, risks, dependencies
- **Medium risk:** a module-system change touches every file and the whole test harness, even though behaviour is
  meant to stay the same. Ship it as its own release, with no other behaviour changes.
- If a later Core change needs `@octokit` (for example, calling the GitHub API), it comes back as a deliberate
  dependency, not as a side effect of `context`.
- Depends on Phase 2 (drift check and audit gate), which proves the rebuilt bundle is the one that ships.

### 9.5 Acceptance
- `npm audit --omit=dev` reports 0 high and 0 critical.
- `@actions/github` is no longer in `package.json`.
- All tests pass on ESM.
- An integration-test run posts an identical request body (compared field by field with a 3.5.x run).

---

## 10. Phase 6 — SEC-1: Default API host is a `*.azurewebsites.net` name

**Severity:** High at review, **revised to Medium**. **Risk:** 🟠 Medium–High. **Effort:** M.
**Core work:** fixture, decision and KP-ACTION-12 amendment, smoke check, certificate alert. **Release:** 3.7.0.

### 10.1 Problem
`zekt-api-url` defaults to `https://fxdevzektapp.azurewebsites.net` (`src/utils.ts:17`, `action.yml`). The action
sends `events/receive` and `shield/keys` there, carrying the OIDC token and the payload, which is plain text unless
Shield is on.

**Correction.** This is the production Function App, named "dev" for historical reasons (`infra-config.prod.json:2,8,15`;
`Helpers/DeploymentUrls.cs:22-23`). The review's "dev host as production default" concern is withdrawn. Three real
concerns remain:

1. **The name sits in a namespace Zekt does not control.** `*.azurewebsites.net` names are global, and a released
   name can be claimed by any Azure customer. If the Function App is ever deleted, recreated under another name
   (`functionsApp.bicep:152` derives it as `fx${instanceName}zektapp`), or moved, the name becomes claimable. Every
   action release that defaults to it, back to v1, would then send OIDC tokens and payloads to whoever claims it.
   Pinned old versions cannot be fixed afterwards.
2. **Hosting is welded to the action.** Core cannot rename, re-region or front the Function App without breaking
   every caller that relies on the default.
3. **Two unrelated hosts serve one product.** The other is `www.zekt.dev` for orchestration. That makes it harder for
   users and reviewers to tell what is legitimate.

Re-rated Medium: exploiting it requires Zekt to release the name first. The impact if that happens is high and
permanent.

### 10.2 Resolution
1. **Default `zekt-api-url` → `https://api.zekt.dev`.** That custom domain is already bound to the production
   Function App (`infra-config.prod.json:40-43`, `functionAppCustomHostname`, bound by deploy "Stage 0-host"). It
   lives in DNS that Zekt controls, and Azure's `asuid` TXT verification stops another tenant from binding it.
2. **`orchestration-api-url` keeps `https://www.zekt.dev`.** The orchestration routes are not EasyAuth-excluded on
   the Function App (`infra-deploy/config/easyauth-excluded-paths.json`), so they work only through the Static Web
   App. Core keeps two hosts (A6.6, Q3 closed).
3. **An explicit `zekt-api-url: https://fxdevzektapp.azurewebsites.net` keeps working unchanged** (R1/R2). Phase 3
   keeps it on the known-hosts list, so it gives no warning.
4. **No automatic fallback** to the old host on failure. A silent fallback would bring back exactly the exposure this
   phase removes.
5. **Endpoint fixture, per release (A6.2).** The fixture copy already exists from Phase 3. Core changes the fixture
   first (R5): `hosts` becomes a `releases` list, keeping the 3.0.4 entry and adding a 3.7.0 entry, so it records what
   *every* released version calls:
   ```json
   "releases": [
     { "from": "3.0.4", "hosts": { "zekt-api-url": "https://fxdevzektapp.azurewebsites.net", "orchestration-api-url": "https://www.zekt.dev" } },
     { "from": "3.7.0", "hosts": { "zekt-api-url": "https://api.zekt.dev",                  "orchestration-api-url": "https://www.zekt.dev" } }
   ]
   ```
   The action's test checks that the defaults in `action.yml` and `src/utils.ts` equal the entry that covers the action's own version: the one with the highest `from` ≤ `package.json`'s version. The 3.7.0 entry exists before 3.7.0 ships, because Core keeps a host live first, so comparing with the last entry would fail Phase 3's copy. The copy
   stays byte-identical.
6. README input table, `SECURITY.md` and the CHANGELOG all name the new default and how to keep the old host.

### 10.3 Core: implications and alignment
- **A6.1 — decision amendment. Owner: "Approve both" (with A6.4).** The amendments land in place with Phase 6's Core
  work. Two texts change:
  - `docs/decisions/environments.md:69-79`, which scopes `api.zekt.dev` to webhooks only ("zekt-action, MCP and
    every URL shown to a user still come from `publicApiBaseUrl`, unchanged"), is amended to include zekt-action's
    `zekt-api-url`;
  - **KP-ACTION-12's rule text** (`environments.md:87-112`), which says every release from 3.0.4 on sends events and
    keys to `fxdevzektapp`, names both host pairs from 3.7.0 on.

  `publicApiBaseUrl` does not change. *Core: agree with change.*
- **A6.2 — contract fixture.** *Correction C1:* changing `hosts.zekt-api-url` in place would fail
  `ZektActionEndpointsContractTests.TheHosts_AreProductionsFunctionAppAndSite` (about :97-110). That test requires
  `zekt-api-url` to equal `https://` + the Bicep Function App name and production's `publicApiBaseUrl`. It would also
  drop the guard for every pinned 3.0.4–3.6.x caller.

  The fixture therefore holds both host sets (the `releases` shape in § 10.2 item 5). Core's test then checks:
  - the 3.0.4 entry exactly as today;
  - the 3.7.0 entry equals `https://` + production's `functionAppCustomHostname`;
  - every `zekt-api-url` host has the EasyAuth exclusion.

  Core writes the fixture first. The shape was open to a counter-proposal from zekt-action; the action accepts it as
  written. *Core: agree with change.*
- **A6.3 — prove the custom domain serves both routes.** Today this is only an inference:
  `EasyAuthExclusionMirrorTests` uses `https://api.zekt.dev` only as a mocked URL.

  *Core: agree, Core takes it.*
  - Core already has a related gate: deploy "Stage 0-host" refuses unless `https://<functionAppCustomHostname>/api/health`
    answers 200.
  - The new check is a post-Stage-3 step in `deploy-unified-stack.yml`, on both environments. It sends
    `POST /api/events/receive` and `POST /api/shield/keys` with no token, and expects **401 with Core's JSON body**
    (`CreateErrorResponse`), not a 302 or HTML.
  - It runs against **both** `api.<env>` and `fx<env>zektapp.azurewebsites.net`, because pinned callers use the old
    host.
  - It reaches production through the normal staging → promote → production deploy, which the owner runs.

  **This is the gate for merging Phase 6.**
- **A6.4 — keep the old name, for good. Owner: "Approve both" (with A6.1).** Core never releases the `fxdevzektapp`
  or `fxstagzektapp` Function App names.
  - **Consequence accepted by the owner:** the old app must stay alive for good, even through a future move from the
    Y1 plan to Flex Consumption (`docs/deferred/dispatch.md`).
  - If the app is ever replaced, the replacement keeps the old name as a reserved app that refuses requests.
  - This is the only protection for callers pinned to releases before 3.7.0. Those include the `@v2.1.0` example
    pins (A2.1).
  - *Core: agree with change.* Instead of adding a new KP-ACTION-13, Core amends **KP-ACTION-12** in place. KP-ACTION-12
    already says "Production's Function App keeps its name", and the mutation `zekt-action-host-renamed` pins it. The
    new wording is: "the name is never released; a replacement keeps the old name as a reserved app that refuses
    requests". The reserved-app half is recorded as "Not pinned" because it is operational.
  - Staging's `fxstagzektapp` is the default of no released version; it is only on the known-hosts list. It goes into
    the same amendment as a lower-stakes clause.
- **A6.5 — measure the migration.** *Core: agree, probably no code.* App Insights request telemetry already records
  the request URL, including the host, so a KQL query split by host may be enough. Core adds a log line only if the
  host turns out to be missing.
- **A6.6 / Q3 — one host for everything. *Core: keep two hosts.* Closed for spec 187.**
  - Excluding `/api/orchestration/*` from EasyAuth would make `x-ms-client-principal` something the caller can set on
    those paths. That is a KP-AUTH-02 security change and needs its own review.
  - Routing everything through `www.zekt.dev` would instead need an anonymous SWA route for `/api/shield/keys`.
    Without it, the `/api/*` catch-all redirects to login with a 302 (`public/staticwebapp.config.json:93-97`).
- **A6.7 — certificate expiry alert (gates the merge).** After this phase, a lapsed certificate or broken DNS on
  `api.zekt.dev` fails every `@v3` caller.
  - Core found no certificate-expiry alert in `infra-deploy/` or `.github/` today.
  - *Core: agree, Core owns it.* Core adds a pending-checks item, and the alert, before Phase 6 merges.

### 10.4 Considerations, risks, dependencies
- **The highest-impact change in the spec for callers who do not pin.** Every unpinned `@v3` run moves to a new host
  on its next run, which is why the risk is Medium–High.
- **Rollback is quick:** 3.7.1 restores the old default.
- R3 applies strictly: merge only after A6.1–A6.4 and A6.7 are done, and the smoke check is green on production
  for both hosts.
- **The pinned-version exposure does not go away** with this phase. A6.4 is what covers it, so A6.4 is mandatory.
- Depends on Phase 3, whose known-hosts list must include `api.zekt.dev` and `api.staging.zekt.dev`.

### 10.5 Acceptance
- 3.7.0 defaults to `https://api.zekt.dev`.
- The integration test passes against it.
- Core's smoke check passes on both environments and both hosts.
- The `releases` fixture is byte-identical in both repositories, and the action's defaults equal the entry covering its own version.
- KP-ACTION-12 is amended (A6.1, A6.4).
- The certificate alert exists (A6.7).

---

## 11. Phase 7 — SEC-5: Shield trust model

**Severity:** Medium. Implementation risk varies by sub-phase. **Core work:** from a confirmation (7a) to a contract
change (7c).

### 11.1 Problem
Shield's cryptography is correct. What it does not protect against is the choice of keys and the context the
ciphertext belongs to:

1. **Keys come from Zekt, with no way to check them.**
   - `POST /api/shield/keys` returns `{consumerId, publicKey}` with no key id, fingerprint or version
     (`GetSubscriberKeysFunction.cs:289-296`).
   - The action accepts any text containing `BEGIN PUBLIC KEY` and `END PUBLIC KEY` (`src/shield.ts:109`).
   - A key that Core, or anyone with write access to Core's data, substitutes is used without question. The payload
     is then readable by whoever holds the substitute's private key. "End-to-end" is therefore conditional on trusting
     Zekt's key directory.
2. **Any account member can replace a consumer's key.** Key upload requires `[RequireAuth]` and
   `[AccountScope(Effective)]` but no `[RequireAccountRole]` (`UpdateConsumerShieldKeyFunction.cs:136-140`;
   `security.md:1787-1789`). A member who replaces the key receives that consumer's future payloads.

   Each account has one key (:198-206). Every upload, update and delete writes a best-effort `ConsentAuditLogService`
   entry with the fingerprint in `Notes`. But its `actorCustomerId` is the *account* id, so the trail cannot say which
   member replaced a key.
3. **The ciphertext is not bound to its context.** The envelope carries no version and no AAD. An envelope captured
   from one event can be replayed as the payload of another event, a different `eventType`, run or repository of the
   same provider, and it still decrypts without complaint.
4. **The key's strength is not checked in the action.** Core enforces at least 2048 bits on upload, but the action
   would wrap for any key it receives.
5. **Logging (Low L8, folded in here):**
   - the first 20 characters of the OIDC token and the token's length are logged (`src/shield.ts:29-30`);
   - the full error body from the key endpoint is logged (`src/shield.ts:46`).

Constraint for any fix: **Core never decrypts.** Consumers decrypt in their own workflows by copying the recipe that
Core publishes (`public/js/management/modules/Shield.js:359-435`). That recipe uses no AAD, reads
`recipients[ZEKT_ACCOUNT_ID]`, and has no version field.

Shared contract: `Contracts/shield-envelope.json`. Its `fields` list is checked as **exact and ordered**
(`ShieldEnvelopeContractTests.cs:26-31`), and its recipient-key pattern is `^cust-\d{6,}$`.

Core detects an envelope only by `type == "zekt-shield-envelope"` (`SchemaValidationService.cs:65-69`) and never
modifies it. The Redaction Guard skips envelopes (KP-SHIELD-07). The intake gate checks only `type` (spec 181 item
1.3).

### 11.2 Phase 7a — Defence in depth inside the action

**Risk:** 🟢 Low. **Effort:** S. **Core work:** one confirmation. **Release:** ~~3.8.0~~ **3.9.2** (§ 3, amended 2026-12-22).

**Resolution:**
1. **Load each key properly, without accepting new formats.** The key must still be an SPKI PEM
   (`-----BEGIN PUBLIC KEY-----`), as today.
   - Parse it with `crypto.createPublicKey({ key, format: 'pem', type: 'spki' })` instead of only searching for the
     markers.
   - Require `asymmetricKeyType === 'rsa'` and `asymmetricKeyDetails.modulusLength >= 2048`, which matches
     KP-SHIELD-01.
   - Any other key fails with the consumer's id, as wrapping failures do today.

   *Correction C4:* a bare `createPublicKey(publicKey)` would also accept PKCS#1 `BEGIN RSA PUBLIC KEY` keys.
   - Core accepted those until `bfdace1d`, which has been on production since `60e7c0c2` (2026-12-03), so some may be
     stored.
   - Today's action already refuses them because it looks for `BEGIN PUBLIC KEY`.
   - Accepting them now would *widen* behaviour, so 7a deliberately does not.
2. **Log each consumer's key fingerprint in Core's existing format,** next to the existing "Wrapped AES key for
   consumer" line. This gives providers and consumers an audit trail and prepares 7b.
   - **Format (correction C3):** `"SHA256:"` + uppercase hex, two digits per byte, colon-separated (`SHA256:AB:CD:…`,
     32 bytes), computed over the SPKI DER.
   - That is what Core's `GenerateKeyFingerprint` produces (`UpdateConsumerShieldKeyFunction.cs:479-504`). Consumers
     already see it after upload (`Shield.js:593`), and it appears in audit notes, so neither side needs a new
     display.
3. **Remove the token-length and token-prefix log lines** (`shield.ts:29-30`).
4. **Shorten the logged error body** (`shield.ts:46`). Log at most 200 characters, through the same
   `extractErrorMessage` that `api-client.ts` uses, and move `getConsumerKeys` onto `api-client.ts`'s shared client.

**Core: implications and alignment**
- **A7.1:** the fingerprint is the same computation on both sides. *Core: agree with change (C3, C4).*
  - **The action adopts Core's format** (item 2 above).
  - **Core makes its side robust:** it hashes `ExportSubjectPublicKeyInfo()` of the parsed key instead of the
    base64-decoded PEM body. That gives the same result for every valid stored SPKI key, and a well-defined result
    for a stored PKCS#1 key.
  - **Key size:** the 2048-bit floor has been in the upload validator since its first commit (`878b9c749`,
    2026-01-19), and upload is the only write path. So no key under 2048 bits is stored through the API.
  - **The check that matters before 3.8.0** is a read-only production **count of stored PKCS#1 keys** (C4). Core runs
    it. Those consumers already fail today's action, and 7a keeps refusing them, so the count tells Core whom to ask
    to re-upload. It does not decide whether 7a ships.
- No Core runtime behaviour changes for this phase.

**Risks:**
- A consumer with a stored PKCS#1 key keeps failing, with a clearer message, until they re-upload. That is not a
  regression.
- If the two fingerprint computations diverge, the cross-check in 7b fails. A shared test vector in
  `shield-envelope.json` catches it. *Core: agree, on three conditions:*
  1. **Placement.** The vector sits at the fixture's **top level, outside `subscriberKeys`.** Core's test requires
     the live keys answer to deep-equal `subscriberKeys`, so a vector inside it would tie it to the A7.2 response
     change.
  2. **Content.** It reuses the key the fixture already holds, for example
     `"fingerprints": { "cust-000003": "SHA256:AB:CD:…" }`, computed over that key's SPKI DER.
     - Core's half tests `GenerateKeyFingerprint(subscriberKeys.keys[0].publicKey)` against it.
     - The action's half tests its own computation against it.
  3. **Timing.** It lands with A7.1 as an R5 pair: Core's fixture and test first, then the action's byte-identical
     copy. It is a KP-SHIELD-02 fixture, so the Core commit runs `dotnet test --filter Property=KP-SHIELD-02`.

**Acceptance:**
- A 1024-bit key, an EC key and a PKCS#1 key are refused, naming the consumer.
- The fingerprint in the run log equals the one Core shows, character for character.
- No token-derived string appears in the logs.
- Core has reported the PKCS#1 count.

### 11.3 Phase 7b — Opt-in pinning of consumer key fingerprints

**Risk:** 🟡 Medium. **Effort:** M. **Core work:** contract change (keys response). **Release:** ~~3.9.0~~ **3.9.3** (§ 3, amended 2026-12-22).

**Resolution:**
1. **A new optional input, `shield-key-pins`:** a newline-separated list of `cust-<id>=SHA256:AB:CD:…`, in the A7.1
   format.
   - When it is set, encryption refuses any consumer whose key fingerprint does not match its pin. The error names
     the consumer and both fingerprints.
   - It warns about any consumer that is returned but has no pin. Owner: "Warn" (Q10). There is no strict input for
     now.
   - It warns about any pinned consumer that is not returned at all, because a pin that never matches is usually
     stale.
2. **When the input is not set, behaviour is exactly as in 7a** (R2).
3. **The README** explains how to obtain consumer fingerprints (A7.3) and how to rotate pins when a consumer rotates
   its key (Core recommends rotation every 90 days, `UpdateConsumerShieldKeyFunction.cs:91`).

**Core: implications and alignment**
- **A7.2 — new response fields: a contract change (correction C2).** `GetSubscriberKeys` adds `fingerprint` (the A7.1
  format) and `uploadedAt` to each key: `{consumerId, publicKey, fingerprint, uploadedAt}`. Existing clients ignore
  unknown fields.

  It is still a contract change: `ShieldEnvelopeContractTests` (about :218) requires the live keys answer to
  deep-equal `subscriberKeys` in `shield-envelope.json`, a KP-SHIELD-02 shared fixture. So it goes as an R5 pair:
  - Core changes the fixture first, and the action's byte-identical copy follows.
  - `uploadedAt` changes with time, so Core's test seeds it.
  - The value comes from `consumerConfig.shieldPublicKeyUploadedAt`, falling back to `shieldEnabledAt` and then to
    `updatedAt`, as GetKey does (`UpdateConsumerShieldKeyFunction.cs:84-86`).

  The action still computes the fingerprint itself and treats Core's value only as a cross-check. If the two
  disagree, it fails. The pin is compared with the *computed* value, never with the one Core sent.
  *Core: agree with change.*
- **A7.3 — show the fingerprint.** *Core: agree.*
  - **Consumer side:** this already exists in part. The full fingerprint shows after upload (`Shield.js:593`), and a
    shortened one appears in the status line (:679).
  - **Provider side:** each consumer's fingerprint in the provider's subscriber view is new work.
  - Showing it to providers exposes nothing new, because they already receive the key itself.
- **A7.4 — who may replace a key. Owner: "Owner/admin + notify" (Q6).**
  - Only the owner and admin roles may upload, replace or delete a consumer's Shield key.
  - Every account member is notified when the key changes.
  - The audit entry names the acting **member**, not only the account.

  This is Core work and does not gate 7b. When it is built, it amends KP-SHIELD-01's note, which today records the
  missing role check as "nobody has decided". It narrows who can act today, and the owner chose that knowingly
  under R1.
- **A7.5 — rotation and pins.** Before a consumer's key changes, it is useful if Core can tell providers about it
  (for example, a notice in their subscriber list), so pins are updated before runs fail. Optional.
  *Amended 2026-12-23: built on Core's `main` as a notice **when** the key is replaced or deleted, not before. A key
  changes at once and nothing schedules it, so there is no earlier moment. It goes to each provider with an active
  subscription on a repository with Shield enabled, names the account and the new fingerprint, and says what to do about
  a pin. A first upload tells no provider.*

**Considerations, risks, dependencies:**
- **Pinning is operationally heavy.** A rotation breaks pinned providers until they update their pins. That is why it
  stays opt-in and the docs explain rotation, and why A7.5 is helpful.
- Pins protect only providers that use them. Without them, the honest wording in `SECURITY.md` (Phase 1) stands.
- Depends on 7a.

**Acceptance:**
- With pins set, a substituted key fails the run before anything is sent.
- Without pins, the run behaves as in 3.8.0.
- Core returns `fingerprint` and `uploadedAt`.
- The fingerprints on both sides agree.

### 11.4 Phase 7c — Envelope v2 with authenticated context (AAD)

**Risk:** 🔴 High. **Effort:** L. **Core work:** contract, published recipe, consumer capability.
**Release:** 3.10.0.

**Resolution:**
1. **Envelope v2.** The same shape as v1 plus two fields:
   - `version: 2`;
   - `aad`: a base64 encoding of the canonical JSON `{"repository":…,"eventType":…,"workflowRunId":…}`, plus
     `stepId` when the payload is a step output.

   *Amended 2026-12-23, Core's build:* **`repository` is not in the `aad`.** Core never tells a consumer the provider's
   repository name (`KP-DISPATCH-01`), the `aad` is readable by whoever holds the envelope, and the consumer has nothing to
   compare it with. A run id is unique across GitHub, so `workflowRunId` already binds the repository. The `aad` is the
   base64 of the UTF-8 bytes of `JSON.stringify({ eventType, workflowRunId })`, with `stepId` last for a step output; every
   value is a string, and a step output's `eventType` is `orchestration-step-output`. The fields are, in this order:
   `type`, `version`, `iv`, `authTag`, `aad`, `ciphertext`, `recipients`. `shield-envelope.json` holds both, with an envelope
   both sides decrypt.
2. **AES-GCM uses those bytes as additional authenticated data** (`cipher.setAAD`). A decryptor must pass the same
   bytes, and must check that the decoded `aad` matches the event it received in the clear. That binds the
   ciphertext to its context.
3. **v1 stays the default,** and every v1 consumer keeps working.
4. **Which version the action produces:**
   - **Automatic (target):** v2 when every recipient declares that it can decrypt v2 (A7.7), otherwise v1. No caller
     configuration and no consumer breakage.
   - **Explicit override:** `shield-envelope-version: 1|2|auto`, default `auto`. `2` fails the run if any recipient
     has not declared v2 support, rather than sending something that recipient cannot read.
5. **Recipients stay keyed by `cust-<id>`.** RSA-OAEP-SHA256 key wrapping is unchanged.
6. **The run log names the version** (*added 2026-12-23, owner*). The action logs which envelope version it sent. When
   `auto` falls back to v1, it also names each recipient that has not declared v2 (`cust-<id>`). With `2`, the error
   names them too. No key material and no `aad` content is logged.

**Core: implications and alignment**
- **A7.6 — the contract.** `Contracts/shield-envelope.json` becomes versioned:
  - the v1 field list stays exactly as it is, still checked as exact and ordered;
  - a v2 list is added;
  - `ShieldEnvelopeContractTests` checks both;
  - the copy in this repository changes in the same coordinated pair of commits (R5).

  `SchemaValidationService` keeps detecting by `type`, and the intake gate and the Redaction Guard skip are
  unchanged. **No Core runtime behaviour changes.** *Amended 2026-12-23: true of this row. A7.10–A7.12 below do add
  Core work: a setting, a field in the subscriber view and a stored version.*
- **A7.7 — consumer capability flag: a contract change, like A7.2.** The consumer's Shield config gains
  `envelopeVersions: [1]` (or `[1,2]`). `GetSubscriberKeys` returns it per key, which changes `subscriberKeys` in
  `shield-envelope.json`, so it is another R5 pair.
  - **Only the consumer sets it,** after updating their own decryption step. Core never infers it.
  - This is how "no degradation" holds: a consumer that never upgrades keeps receiving v1 indefinitely.

  *Core: agree with change.*
- **A7.8 — the published recipe.** `Shield.js:359-435` publishes the v2 recipe, in Node and PowerShell, next to the v1
  recipe. The page says how to declare v2 support once the consumer's workflow uses it. Both recipes are tested
  against the fixture.
  *Amended 2026-12-23, Core's build: there is **one** recipe per language and it reads both versions, in place of a v2
  recipe next to the v1 one. After a consumer turns v2 on, v1 still arrives: from older runs, from replays, and whenever
  another recipient of the same event has not declared v2. A v2-only recipe would fail on those.*
- **A7.9 — no Core decryption, still.** Core does not decrypt or verify v2 envelopes either. KP-SHIELD-02 is amended
  in place to name both versions. **Owner: "Approve in principle".** The two-version approach is agreed. The
  amendment text lands with Phase 7c's Core commit, and nothing is recorded in Core before then.

  Core keeps detecting envelopes by `type` and forwards them unchanged and in order, so KP-SHIELD-02's "forwarded as
  sent" mutation keeps holding. The KP-SHIELD-07 skip is also by `type`. *Core: agree with A7.6, A7.8 and A7.9.*

*Added 2026-12-23 (owner: "Add to the plan").* The rows above describe v2 and store the consumer's capability, but gave
the consumer no way to set it and showed nobody which version is in use. A7.10–A7.12 close that. ~~They authorise no
build: 7c is still not started.~~ *Amended 2026-12-23: the owner asked for the build the same day, Core first, then this
repository. Core's half is built on its `main`; this repository's merges once that is on production (R3).*
- **A7.10 — the consumer's v2 switch. Required: without it nobody can declare v2, so `auto` never sends it.**
  - **Where:** the Shield page, next to the consumer's key. It sets A7.7's `envelopeVersions` to `[1,2]`, or back to
    `[1]`. The default is `[1]`.
  - **Who:** only the `owner` role, as for the key itself (A7.4). Every active member is notified, and the audit entry
    names the member who acted.
  - **Before it turns on,** it warns that every workflow that decrypts Shield events must use the v2 recipe first,
    because the v1 recipe fails on a v2 envelope. It links to A7.8's recipe.
  - **It can be turned off again at any time.** New events then go back to v1. Events already sent as v2 stay v2, also
    when they are retried or replayed, because Core forwards an envelope as it was sent.
- **A7.11 — v2 support shown to the provider. Recommended.** Provider → Subscribers and the MCP tool
  `zekt_list_subscribers` show, beside each consumer's fingerprint (A7.3), whether it accepts v2. A provider can then see
  which consumer keeps an event on v1. It shows nothing new: the keys response already gives providers this value (A7.7).
- **A7.12 — the version on a delivery. Recommended.** The delivery's Shield badge says v1 or v2, which helps to explain a
  failed decryption.
  - **Core reads one more field.** At intake, Core reads the envelope's `version` and stores it with the correlation and
    the delivery. An envelope without `version` is v1. Core still reads no other field, decrypts nothing and forwards the
    envelope unchanged.
  - **It never refuses an event.** A `version` Core does not know is stored as unknown, and the event is delivered.
  - **It follows `wasShieldEnvelope`, not `wasShieldEncrypted`.** Today's badge shows for either one, and the second can
    be true when no envelope was sent (`DeliveryService.CreateDeliveryRecordAsync`). Only a real envelope has a version.
    Deliveries stored before this show no version.
  - **Retries and replays must carry it.** Their delivery records copy or recompute `wasShieldEncrypted` but not
    `wasShieldEnvelope` today (`DeliveryRetryService`, `ReplayService`), so their badge would otherwise lose the version.
    *Amended 2026-12-23, Core's build: the version is read from the payload each delivery record stores, not at intake and
    not copied through the correlation, so every record says what it sent. This also marks retries and replays as
    encrypted, which they were not.*
  - **It touches KP-SHIELD-02.** `shield-envelope.json` says that Core "never reads the other fields", so that sentence
    changes with A7.6's fixture, and A7.9's amendment covers it.

**Considerations, risks, dependencies:**
- **The highest-risk item in this spec.** If it goes wrong, consumers silently cannot decrypt the data they pay for.
  The capability flag and the "never send v2 to a consumer that has not declared it" rule exist for that reason, and
  tests must cover the mixed case: one recipient on v1 and one on v2, which falls back to v1.
- **It depends on consumers changing their own workflows.** Uptake will be slow. v1 must stay supported for a long
  time, and retiring it would be a future v4 decision, not part of this spec.
- **AAD canonicalisation must be identical in the action and in both recipes:** key order, no whitespace, UTF-8.
  Shipping the `aad` bytes inside the envelope, rather than having the consumer reconstruct them, removes most of that
  risk. The consumer then compares the decoded values with the event's.
- **A consumer can turn v2 on too early** (*added 2026-12-23*). Its decryption then fails until it updates the workflow
  or turns the switch off (A7.10). Zekt cannot check this, because it never sees the consumer's decryption step. The
  warning, and being able to turn it off, are the protection.
- Depends on 7a. Independent of 7b.

**Acceptance:**
- A v2 envelope decrypts with both published recipes. *(2026-12-23: and a v1 envelope does.)*
- The same envelope fails to decrypt if `aad` is altered.
- A mixed set of recipients falls back to v1.
- v1 consumers see no change.
- The contract fixture is versioned and byte-identical in both repositories.
- *Added 2026-12-23:*
  - an owner can turn v2 on and off again, and the next event follows; another member cannot (A7.10);
  - the run log names the version sent, and on a fallback each recipient that caused it;
  - if A7.11 and A7.12 are built: the provider sees which consumers accept v2, and a delivery shows v1 or v2. An envelope
    with an unknown `version` is still delivered unchanged.

---

## 12. Alignment register

Every row needs a sign-off from both sides before its phase merges to `main` (R3).

**Columns:**
- **Core:** the technical position from the `zekt-action-to-core` review (2026-12-04, zektMainWeb `9e477516`):
  - ✔ agree, or agree with a change that has been applied in this spec;
  - ✘ declined;
  - ◐ waiting on the owner. No row is waiting any more as of 2026-12-04;
  - "built 2026-12-23": added after that review (A7.10–A7.12); Core built them the same day, with the amendments in § 11.4.
- **Owner:** rows that also need the owner's yes, because they change a key property, a published contact or a
  permission.
- **Action:** zekt-action accepts the row as written now.
- **Where:** most work is in zektMainWeb ("Core"). Some lands in **zekt-docs** or in the example repositories, as
  noted.

| Row | Phase | Item | Kind | Gates merge? | Core | Owner | Action |
|---|---|---|---|---|---|---|---|
| A0.1 | 0 | Core parses no version; `@v3` snippets unaffected | confirmation | no | ✔ | — | ✔ |
| A1.1 | 1 | Shield trust-model wording: SPKI RSA ≥ 2048, release binding, any member can replace a key | wording | yes | ✔ (with change) | — | ✔ |
| A1.2 | 1 | fix "RSA-4096" in `Shield.js:326` and `zekt-terminology.html:400`; keep the floor | wording (Core) | no | ✔ | — | ✔ |
| A1.3 | 1 | disclosure contact: `mailto:hello@zekt.dev` + GitHub reporting; no response times (Q7) | decision | yes | ✔ | ✔ "hello@ + GitHub" | ✔ |
| A2.1 | 2 | example repositories: `@main` → `@v3` (in those repositories) | optional | no | ✔ | owner's work | ✔ |
| A2.2 | 2 | document attestation checks (**zekt-docs**) | optional | no | ✔ | — | ✔ |
| A3.1 | 3 | HTTPS-only confirmed; the `http:` refusal is the named R2 exception | confirmation | yes | ✔ | — | ✔ |
| A3.2 | 3 | known hosts under `knownHosts` in the endpoint fixture, derived from both infra-configs | contract | yes | ✔ (with change) | — | ✔ |
| A3.3 | 3 | `jti` replay cache | optional, Core-only | no | ✘ declined | — | — |
| A4.1 | 4 | template-addressable charset `^[a-zA-Z0-9_-]{1,128}$`; advisory only, never refused | agreement | yes | ✔ (with change) | — | ✔ |
| A4.2 | 4 | step_id: refuse `/ \ ? #` now; measure the rest first | Core-only | no | ✔ | ✔ "Refuse / \ ? # now" (KP-ACTION-09 amended) | — |
| A4.3 | 4 | non-object outputs no longer turn status into a 500; test first | Core fix | no | ✔ | — | ✔ |
| A4.4 | 4 | `env:` pattern: no change in Core's `public/`; customer docs in **zekt-docs** | docs | yes | ✔ | — | ✔ |
| A4.5 | 4 | spec 185 interplay | coordination | no | ✔ | — | ✔ |
| A4.6 | 4 | reserve `resumed_from` and `attempt` (spec 184) | coordination | no | ✔ | — | ✔ |
| A5.1 | 5 | request body byte-identical; `workflowPath` only from `GITHUB_WORKFLOW_REF` | confirmation | yes | ✔ | — | ✔ |
| A6.1 | 6 | amend `environments.md:69-79` and KP-ACTION-12 (`:87-112`) | decision | yes | ✔ (with change) | ✔ "Approve both" | ✔ |
| A6.2 | 6 | endpoint fixture keeps the 3.0.4 hosts and adds 3.7.0 (`releases`) | contract | yes | ✔ (with change, C1) | — | ✔ |
| A6.3 | 6 | post-Stage-3 smoke check on `api.<env>` and `fx<env>zektapp` | test | **yes** | ✔ (Core takes it) | runs deploys | ✔ |
| A6.4 | 6 | the `fxdevzektapp` name is never released: amend KP-ACTION-12, no new KP | commitment | **yes** | ✔ (with change) | ✔ "Approve both" (the old app stays alive for good) | ✔ |
| A6.5 | 6 | migration measured by host (App Insights KQL) | additive | no | ✔ | — | ✔ |
| A6.6 | 6 | one host for all four calls (Q3) | — | — | ✘ two hosts kept | — | ✔ |
| A6.7 | 6 | certificate-expiry alert for `api.zekt.dev` | ops (Core) | **yes** | ✔ | — | ✔ |
| A7.1 | 7a | same fingerprint (`SHA256:AB:…` over SPKI); Core hashes the parsed SPKI; PKCS#1 count; top-level `fingerprints` vector in `shield-envelope.json` (R5, Core first) | confirmation + contract | yes | ✔ (with change, C3/C4) | — | ✔ |
| A7.2 | 7b | `fingerprint` and `uploadedAt` in the keys response | contract (C2) | yes | ✔ (with change) | — | ✔ |
| A7.3 | 7b | fingerprints shown to the consumer (exists) and to the provider (new) | UI | yes | ✔ | — | ✔ |
| A7.4 | 7b | key replacement limited to owner and admin; notify; audit the acting member (Q6) | permission (Core) | no | ✔ | ✔ "Owner/admin + notify" | — |
| A7.5 | 7b | notice to providers before a key rotation | optional, later | no | ✔ | — | ✔ |
| A7.6 | 7c | versioned `shield-envelope.json`, v1 unchanged | contract | yes | ✔ | — | ✔ |
| A7.7 | 7c | `envelopeVersions`, set only by the consumer | contract (C2) | yes | ✔ (with change) | — | ✔ |
| A7.8 | 7c | v2 recipes (Node and PowerShell), tested against the fixture | docs + tests | yes | ✔ | — | ✔ |
| A7.9 | 7c | KP-SHIELD-02 amended in place for two versions | properties | yes | ✔ | ✔ "Approve in principle" (the text lands with 7c) | ✔ |
| A7.10 | 7c | the consumer's v2 switch on the Shield page: owner only, notify, audit, reversible | UI + permission (Core) | yes | ✔ built 2026-12-23 | ✔ "Add to the plan" (2026-12-23) | — |
| A7.11 | 7c | v2 support per consumer, shown to the provider | UI (Core) | no | ✔ built 2026-12-23 | ✔ "Add to the plan" (2026-12-23) | — |
| A7.12 | 7c | v1 or v2 on the delivery badge: Core reads and stores `version` | UI + stored field (Core) | no | ✔ built 2026-12-23 | ✔ "Add to the plan" (2026-12-23) | — |

---

## 13. Questions and answers

**All answered.** The owner answered Q2 and Q4–Q10 in the `zekt-action-to-core` session on 2026-12-04, choosing from
options Core put to them. The chosen option's label is quoted.

| # | Question | Answer | Applies in |
|---|---|---|---|
| Q1 | Spec number? | **187.** The owner approved the pointer README, and Core committed it as `7a957516` (`zektMainWeb/specs/187-zekt-action-security-hardening/README.md`). | — |
| Q2 | Malformed tags? | **"Delete all three":** local `vv1.0.0`, and public `v` and `v.0.1` with their releases. Cannot be undone. Runs as a Phase 0 step, with the owner confirming again at the moment it runs. | Phase 0 (§ 4.2 item 5) |
| Q3 | One host or two? | **Two hosts** (A6.6, KP-AUTH-02). | — |
| Q4 | Non-string output values? | **"JSON":** objects and arrays become `JSON.stringify(value)`. | Phase 4 (8.2 e) |
| Q5 | Colliding output names? | **"Write neither + warn".** | Phase 4 (8.2 c) |
| Q6 | Who may replace a Shield key? | **"Owner/admin + notify",** and the audit entry names the acting member. This is Core work and does not gate 7b. | Phase 7b (A7.4) |
| Q7 | Security contact? | **"hello@ + GitHub":** `mailto:hello@zekt.dev`, as in `security.txt`, plus GitHub private vulnerability reporting. No response times yet. | Phase 1 (§ 5.2) |
| Q8 | Immutable releases? | **"Yes, after a test":** a throw-away release must first prove `v3` can still be moved. Also check the effect on `v2`. A repository setting, changed by the owner. *Amended 2026-12-22: tested, then switched on (§ 15).* | Phase 2 (6.2 h) |
| Q9 | `delete-workflow-entries.ps1`? | **"Retire it":** delete the script and rely on GitHub's Actions retention settings. | Phase 2 (6.2 i) |
| Q10 | A consumer without a pin, when pins are set? | **"Warn".** There is no strict input for now. | Phase 7b (§ 11.3) |

---

## 14. Core progress

Written by the `zekt-action-to-core` session in zektMainWeb, and edited only by that session. Each row says what Core
built and where it is.
- **Committed:** in zektMainWeb's local `main`.
- **Pushed:** on `origin/main`.
- **On production:** deployed through promotion; R3's gate.

The owner asked for few pushes, to save runner minutes. So "committed" here does not mean "pushed".

**Scope:** Phases 1–6. Phase 7 (Shield) is excluded on the owner's instruction (2026-12-04). *Amended 2026-12-22:* Core
has since built A7.1 and A7.4. Those two rows were written by the zekt-action session that built 7a, from facts Core's
session gave it for this section.

| Row | What Core did | Core commit | State |
|---|---|---|---|
| A1.2 | `Shield.js` and `zekt-terminology.html` say "an RSA key of at least 2048 bits, 4096 recommended" instead of "RSA-4096"; the module pins are bumped | `61de5a49` | on production |
| A3.2 | `knownHosts` added to `Contracts/zekt-action-endpoints.json`, holding the six hosts. `TheKnownHosts_AreExactlyTheHostsBothEnvironmentsServe` derives the set from both infra-configs; mutation `zekt-action-custom-host-moved` (KP-ACTION-12). **For your Phase 3 copy:** the fixture is final for Phases 3 and 6; copy Core's file byte for byte | `11ff391a` | on production |
| A4.2 | A `step_id` holding `/`, `\`, `?` or `#` is refused with a 400 that names the step. The rule sits in `KP-ORCH-02` (the plan validator's property), and `KP-ACTION-09`'s known gap is amended in place. Two new mutations. Count of stored ids: a pending check in Core. zekt-docs `reference/limits.mdx` should mention the refusal | `11ff391a` | on production |
| A4.3 | Confirmed red first: an array output made the whole status response a 500. A status step's `outputs` is now a dictionary for an object, unchanged, and the reported JSON otherwise. Test: `TheStatusEndpoint_ReturnsEachStepsOutputsAsReported_ObjectOrNot`; KP-ORCH-06 mutations red | `804fd9a5` | on production |
| A4.4 | **Found while doing it:** three snippets in Core's management pages (`ConsumerFeatures.js`, two in `SchemaRegistry.js`) put `${{ toJson(github.event.client_payload…) }}` inside `run:`, an injection sink for the provider's payload. All three now use `env:` + `"$PAYLOAD"`. New guard in `tests/zekt-action-refs.test.mjs`: no `${{ }}` inside any `run:` script under `public/`. zekt-docs should be checked for the same pattern | `ee154238` | on production |
| A6.1, A6.4 | Amended in place:<br>- `environments.md`: `api.zekt.dev` is no longer webhooks-only.<br>- `KP-ACTION-12`: the fixture's `releases` and `knownHosts`, and **the `fx*zektapp` names are never released**; if an app is replaced, the old name serves or refuses but is never deleted.<br>- `deferred/dispatch.md`: the Y1-or-Flex hosting question records that cost. | `b44ed9d5` | on production |
| A6.2 | `releases`: `3.0.4` names `fxdevzektapp.azurewebsites.net` (checked exactly as before), and `3.7.0` names `api.zekt.dev` (checked against prod `functionAppCustomHostname`). **For the action's test:** compare its defaults with the entry that covers its own version (the highest `from` ≤ `package.json` version), not the last entry, or Phase 3's copy fails until 3.7.0 | `11ff391a` | on production |
| A6.3 | Deploy **Stage 4e**, before Stage 4d, so a failing staging run is never recorded and cannot be promoted. It posts each `zekt-api-url` call, with no token, to the Function App's machine hostname and its custom hostname, and passes only on Core's 401 `application/json` with `{ error }`; EasyAuth's 401 is HTML. `tests/zekt-action-live-routes.test.mjs` keeps its paths equal to the fixture's. **Read live on 2026-12-04:** all eight pairs (two environments, two hosts, two paths) answer Core's 401 JSON. The same script fails on a gated path. Gate condition: green on a production deploy | `22c9e3b9` | on production; Stage 4e green on both hosts (staging run `47358398379`, production run `47361010209`) |
| A6.5 | No code needed: `AppRequests.Url` carries the host (read 2026-12-04: 30 days, 508 `EventReceiver` 200s, all on `fxdevzektapp`). The KQL is a Core pending check, triggered by the 3.7.0 release | `8222325a` | on production |
| A6.7 | Owner chose "Availability test". Production's monitoring module gets an App Insights standard availability test on `https://<functionAppCustomHostname>/api/health`: every 15 minutes from one location; it fails on a non-200 or on a certificate with fewer than 14 days left. A metric alert pushes through the existing action group. About $1.70 a month; staging has no alerts. `functionAppCustomHostname` is now a template key. Bicep compiles; `tests/zekt-action-live-routes.test.mjs` pins the wiring | `02b6671a` | on production; web test and alert exist |
| A7.1 | The fingerprint is computed over the **parsed** key's SPKI DER, no longer over the pasted text; a valid key keeps its fingerprint. `Contracts/shield-envelope.json` gains the top-level `fingerprints` example, and both sides are tested against it (`KP-SHIELD-02`). **Stored keys, counted read-only on production 2026-12-22 10:23Z:** 1 account with a Shield key, an SPKI RSA key of at least 2048 bits; 0 PKCS#1; 0 unreadable. Nobody has to re-upload | `468317a8` | on production since 2026-12-22 (deploy run `51068824663`, started 13:24Z) |
| A7.4 | Only the `owner` role may upload, replace or delete the key: Core has no account role "admin". Every active member is notified, and the audit entry names the member who acted | `ccc131d1` | on production since 2026-12-22 (deploy run `51068824663`, started 13:24Z) |
| A7.2 | Each key in the keys response has `fingerprint` and `uploadedAt`. A stored key Core cannot read is answered without a `fingerprint`, never left out. `subscriberKeys` in `Contracts/shield-envelope.json` holds both (`KP-SHIELD-02`), and Core's test keeps it equal to the live answer | `3902adab` | on production since 2026-12-22 (with `d14116c9`, deploy run `51187067380`) |
| A7.3 | Provider → Subscribers and the MCP tool `zekt_list_subscribers` show each consumer's fingerprint and upload date, only on an active subscription | `3902adab` | on production since 2026-12-22 (with `d14116c9`, deploy run `51187067380`) |
| A7.6–A7.12 | The version 2 contract, `envelopeVersions` in the keys response, decrypt steps that read both versions, the owner's switch, its display to providers and the version on a delivery. § 11.4 holds the amendments. `a85c1ac7` adds `v2.stepOutputEventType` to the fixture | `36fb14c4`, `a85c1ac7` | on production since 2026-12-23 (with `005ec15d`, deploy run `51354168549`) |

**Where this stands (2026-12-04).** Core's side of Phases 1–6 is built and committed on zektMainWeb's local `main`, `61de5a49` … `02b6671a`, pushed to `origin/main` on 2026-12-04, and **on production since 2026-12-04 15:05Z** (promoted `8bb4f39c`, run `47361010209`). Full suites green: node 1,246; .NET 8,439. Every mutation tagged on the touched properties went red: KP-ACTION-12 (5), KP-ORCH-02 (5), KP-ORCH-06 (2).

**Still owed by Core:**
- **The count of stored step ids (A4.2).** A pending check; it decides whether the full charset is ever enforced.
- **R3's gate.** The owner pushes `main`, deploys staging, promotes, and deploys production; Stage 4e runs on each deploy. Until that production deploy, no phase that depends on Core may merge to zekt-action's `main`.

**Since production (2026-12-05):**
- R3 no longer holds back Phases 3 and 6; zekt-action was told. Phase 4 still waits on zekt-docs' `env:` examples (A4.4).
- `docs/releases.md`: the live entry `2026-12-04 · 8ce92955` names the promoted `8bb4f39c` and lists spec 187's customer-visible Core changes (Core `76f66a30`).
- zekt-docs was briefed on the `step_id` refusal (A4.2) and on one event per workflow run (KP-CORR-01).
- Still owed by Core: the stored `step_id` count (A4.2); the `copy:` row for the endpoints fixture once Phase 3 is on zekt-action's `main`; the host measure after 3.7.0 (A6.5); the production read of the 3.4.0 body fields (A5.1), which is the owner's call.

---

## 15. zekt-action progress

This section is zekt-action's; § 14 is Core's.

**Where the work is.** Built on 2026-12-04 in the worktree `C:\Develop\zekt-action-187`, cut from `origin/main` (`4125305`). It is one linear history on `sec/187-impl`, and each phase has a branch marking its last commit.

**Merged into `main` on the owner's instruction (2026-12-04), in order, as merge commits:**

| Phase | Branch | Pull request | Merge commit |
|---|---|---|---|
| 0 | `sec/187-p0` | [#3](https://github.com/zekt-dev-org/zekt-action/pull/3) | `40e48bd` |
| 1 | `sec/187-p1` | [#4](https://github.com/zekt-dev-org/zekt-action/pull/4) | `233bb65` |
| 2 | `sec/187-p2` | [#5](https://github.com/zekt-dev-org/zekt-action/pull/5) | `de22d5e` |
| 5 | `sec/187-p5` | [#6](https://github.com/zekt-dev-org/zekt-action/pull/6) | `729d64a` |

- **[#12](https://github.com/zekt-dev-org/zekt-action/pull/12) is merged as `7f6550d`.** It fixes CodeQL alerts 7 and 8 (below). `main` is at 3.4.0, and Validate, CodeQL and Scorecard all pass on `7f6550d`.

**Released on the owner's go-ahead (2026-12-04).** One tag at a time, each after the previous release run finished:

| Tag | Commit | Release run | `v3` after the run |
|---|---|---|---|
| `v3.3.7` | `233bb65` | `47333114380`, success. This used Phase 0's `release.yml`: no attestation | `233bb65` |
| `v3.3.8` | `de22d5e` | `47333191568`, success. **The first run of the hardened workflow**: every step passed, including on-`main`, version, lint/test/build, drift check and **attestation** | `de22d5e` |
| `v3.4.0` | `7f6550d` | `47333452047`, success | `7f6550d` |
| `v3.5.0` | `1859581` (#17, Phase 3) | `47574139841`, success, every step including attestation. Released 2026-12-05 on the owner's go-ahead in this session. **First live test of the tag ruleset:** the admin bypass allowed creating the tag, and the workflow moved the excluded `v3` | `1859581` |
| `v3.6.0` | `474f415` (#18, Phase 4) | `47574556781`, success. **Broken: `action.yml` does not load** (see the incident below) | `474f415` |
| `v3.7.0` | `f7fef96` (#19, Phase 6) | `47574821433`, success. **Broken: the same `action.yml`** | `f7fef96`, then rolled back to `1859581` |
| `v3.7.1` | `eaaf754` (#20, fix) | `47575410442`, success; attestations verify. Released on the owner's choice, "Roll back, then 3.7.1" | **`eaaf754`** |

**Incident, 2026-12-05: 3.6.0 and 3.7.0 failed to load.**
- **What happened.** Phase 4 added a `step_outputs` output description containing the literal text `${{ }}`. GitHub evaluates `${{` anywhere in `action.yml`, descriptions included, so the file failed to load with "An expression was expected" (line 103). Every run on `@v3`, `@v3.6.0` or `@v3.7.0` failed before the action started, and no request reached Zekt.
- **How long.** About 22:02Z (`v3` → 3.6.0) to about 22:09Z (`v3` rolled back to 3.5.0, and 3.5.0 marked Latest, on the owner's choice). Then about 22:12Z, `v3` moved to 3.7.1.
- **How it was found.** The integration test on 3.7.0 (run `47574945002`). zekt-docs also raised it independently.
- **Why nothing caught it earlier.** CI runs the unit tests and the build, but never loads the action through GitHub's runner. The integration test does, but it runs only on demand and on a daily schedule.
- **The fix.** 3.7.1 (#20) rewords the description and adds `__tests__/action-yml.test.ts`, which forbids `${{` in `action.yml`. Before release, the integration test on the fix branch (run `47575090050`) and on `main` (run `47575481910`) passed end to end against the new default `https://api.zekt.dev`.
- **Follow-up, built on the owner's go-ahead:** [#22](https://github.com/zekt-dev-org/zekt-action/pull/22), as 3.8.1. **Done (2026-12-06), on the owner's go-ahead:** merged, released and made required.
  - **A new `load-action` job in `build.yml`** runs `uses: ./` without `id-token`. The action loads, fails at the OIDC step without contacting Zekt, and sets `status: failed`. If `action.yml` doesn't load, `status` stays empty and the job fails.
  - **To make that signal exist,** `run()` now sets the documented `status` output to `failed` on any failure. It was left unset before. Tests cover a failed send and an invalid payload.
  - **Proven on a throw-away draft PR (#23, closed, branch deleted).** It put the 3.6.0 bug back (`${{ }}` in a description). `load-action` failed with "The action did not run (status: ''). action.yml probably failed to load" (run `47576970729`), and the `action-yml` unit test failed too.
  - **Renumbered from 3.7.2 to 3.8.1.** Another session's spec 188 work (#21, 3.8.0: version line and `show-logo`) was released while #22 was open. #22 now has `main` merged in: 260 tests pass, and `dist/` is rebuilt.
  - **Merged** as `f6f6b6e`. On `main`, `validate` and `load-action` both pass.
  - **Released `v3.8.1`:** release run `47582392661` succeeded; `v3` points to `f6f6b6e`; Latest; attestations verify.
  - **End to end:** the integration test on `main` (run `47582473707`) passed, and its log opens with spec 188's version line, `zekt-action 3.8.1`.
  - **Required check:** ruleset `28757222` now requires `validate`, `analyze` and `load-action` from GitHub Actions (app 15368). Its other rules are unchanged, with no bypass.
  - **Effect on spec 188's open PR #24** (session "zekt-action workflow output and logging"): it conflicts with 3.8.1, and its branch has no `load-action` until it merges `main`. That session was told.
- **Release notes.** "Release v3.6.0" and "Release v3.7.0" stay published, but are not Latest. ~~Marking them as broken is the owner's call.~~ *Done 2026-12-22, on the owner's instruction:* both titles and notes now say the release is broken and point to 3.7.1 or later.


- **"Release v3.4.0" is Latest.** `@v3` callers get 3.4.0 on their next run.
- **Provenance is verified.** In a fresh clone of `v3.4.0`, `gh attestation verify` passes for `dist/index.js` (one attestation) and `action.yml` (two: its content is unchanged since 3.3.8). Both were signed by `release.yml@refs/tags/v3.4.0` from `7f6550d`.
  - Note for the docs: in a non-interactive shell, a successful verification prints nothing; only exit code 0 says it passed.

**The held branches are up to date with `main` and still local.** `main` (3.4.0 and #12) is merged into each of them, `dist/` rebuilt, and on `p6` 229 tests pass (83.7% branch coverage with the runner variables set) with no conflict markers.

| Branch | Commit | Version |
|---|---|---|
| `sec/187-p3` | `f169995` | 3.5.0 |
| `sec/187-p4` | `fef45ac` | 3.6.0 |
| `sec/187-p6` | `df71679` | 3.7.0 |

**What these tips include:**
- `main` after the Dependabot merges below: `ncc` 0.45, ESLint 10, TypeScript 6.0.3 and the error causes;
- #15, one event per run. Its `[Unreleased]` CHANGELOG entry moved into 3.5.0's, which also gained lines for the error causes and the tooling.

Release dates are now 2026-12-05. 229 tests pass and lint shows 0 errors.

The one real conflict was in `src/utils.ts`, on `p4`: Phase 4's `escapeHtml` and `main`'s `toPlainText` had both been appended to the end of the file. Both are kept.

**R3 is met (2026-12-05):** Core's side of Phases 1–6 is on production (§ 14).
- Production deploy run `47361010209`, at `8bb4f39c`, 2026-12-04 15:05Z.
- Stage 4e was green on `fxdevzektapp.azurewebsites.net` and `api.zekt.dev`, and on both staging hosts.
- A6.7's certificate and health alert exists in production.

Phases 3, 4 and 6 can therefore be pushed, merged and released in order (3.5.0, 3.6.0, 3.7.0), on the owner's go-ahead.

The branches stack: each contains the phases before it. They merge in release order, and a fix to a lower branch is merged forward into the ones above it, never rebased.

**Release order changed.** Phase 5 does not depend on Core, but Phases 3 and 4 do. So Phase 5 moved ahead of them, and the release numbers moved with it:
- Phase 5: 3.6.0 → **3.4.0**
- Phase 3: 3.4.0 → **3.5.0**
- Phase 4: 3.5.0 → **3.6.0**

Phase 6 stays **3.7.0**, which keeps Core's `releases` entry `from: "3.7.0"` correct. Core was told.

| Phase | Release | Branch (last commit) | What landed | Merge |
|---|---|---|---|---|
| 0 | — | `sec/187-p0` (`a00162e`), #3 | Version pattern in tests, `release.yml` (trigger + first-step check) and `create-release.ps1` (refuses MINOR/PATCH > 99); `src/version.ts` as the single source of `USER_AGENT`; test that CHANGELOG's first heading equals `package.json` | now |
| 1 | 3.3.7 | `sec/187-p1` (`b571ee6`), #4 | SECURITY.md rewritten from the code with the A1.1 wording and the owner's contact (Q7), guarded by `__tests__/security-md.test.ts`. **Also review finding L8**, moved here from 7a so SECURITY.md's logging section is true when it ships: no token length or prefix in the log, and an error body capped at 200 characters | now |
| 2 | 3.3.8 | `sec/187-p2` (`793f7b2`), #5 | `permissions: {}` everywhere; every action pinned to a full SHA; Dependabot; CI runs lint, test, build, the drift check and a non-blocking audit; `release.yml` refuses a tag that is off `main` or differs from `package.json`, rebuilds, checks `dist/` and attests provenance; CodeQL, Scorecard, CODEOWNERS, `.gitattributes` (LF for every file, see below); `delete-workflow-entries.ps1` retired (Q9). **Also 8.2 a**, docs only, so it ships now: the README examples pass values through `env:`, guarded by `__tests__/no-expression-in-run.test.ts` | now |
| 5 | **3.4.0** | `sec/187-p5` (`2a97296`), #6 | `@actions/github` dropped for `src/context.ts` (A5.1, pinned by `__tests__/context.test.ts`, including its fallbacks for unset variables); ESM on `@actions/core` 3.0.1 and `@actions/http-client` 4.0.1; Jest → Vitest 5 (same tests and thresholds); ESLint 9; `npm audit` 0 for production and dev; the CI audit is required | now |
| 3 | **3.5.0** | `sec/187-p3` (`f169995`), merged as #17 `1859581` | `src/hosts.ts` checks the URL inputs; `__tests__/fixtures/zekt-action-endpoints.json` is Core's `11ff391a` byte for byte; tests pin `KNOWN_HOSTS` and both defaults to it | **released 3.5.0.** The fixture at `v3.5.0` is byte-identical to Core's; Core was told it can set its `copy:` row |
| 4 | **3.6.0** | `sec/187-p4` (`fef45ac`), merged as #18 `474f415` | `src/step-outputs.ts`: field charset, collisions written for neither (Q5), reserved names, JSON values (Q4), non-object outputs skipped; the `step_outputs` output and the `mask-step-outputs` input; standard-path summary escaped (L9) | now: Core is on production. zekt-docs' side of A4.4 is already met: its live `main` at `eef0bba` has no `${{ }}` inside any `run:` script and writes only single-line values to `GITHUB_OUTPUT`, so no change was needed (zekt-docs session, 2026-12-04). **Released 3.6.0, broken; working from 3.7.1** |
| 6 | 3.7.0 | `sec/187-p6` (`df71679`), merged as #19 `f7fef96` | `zekt-api-url` defaults to `https://api.zekt.dev` | **Released 3.7.0, broken; working from 3.7.1.** The default host `api.zekt.dev` is verified end to end (run `47575481910`) |
| 7a | **3.9.2** | `claude/sec-187-p7a-c2ff3a`, cut from `efacebd` (3.9.1) | Keys parsed and checked, fingerprints logged, the key request on the shared client. See "Phase 7a" below | **Released 3.9.2** ([#32](https://github.com/zekt-dev-org/zekt-action/pull/32), merged as `27f6f31`), after Core's `468317a8` reached production (R3) |
| 7b | **3.9.3** | `claude/sec-187-p7b`, cut from `27f6f31` (3.9.2) | `shield-key-pins`, and the cross-check of Zekt's fingerprint. See "Phase 7b" below | **Released 3.9.3** ([#34](https://github.com/zekt-dev-org/zekt-action/pull/34), merged as `ad58ff1`), after Core's `3902adab` reached production (R3) |
| 7c | **3.9.4** | `claude/sec-187-p7c`, cut from `ad58ff1` (3.9.3) | Envelope version 2 and `shield-envelope-version`. See "Phase 7c" below | **Merged, not released** ([#36](https://github.com/zekt-dev-org/zekt-action/pull/36), merged as `af51d8d`), after Core's `a85c1ac7` reached production (R3) |

**Phase 7a, built and released 2026-12-22 (3.9.2).** [#32](https://github.com/zekt-dev-org/zekt-action/pull/32) merged as `27f6f31` at 18:31Z, after Core's half was on production.
- **Release.** Tag `v3.9.2` at `27f6f31`, on the owner's instruction. Release run `51138446057` succeeded; `v3` points to `27f6f31`; Latest; attestations verify. It is the first immutable release.
- **A real Shield run passed, end to end,** on `zekt-action@main` at `27f6f31`, after the release:
  - **Provider:** `zekt-provider-example-repo` run `51139345864`. `POST /api/shield/keys` answered 200 with one key, the key passed the new check, its fingerprint was logged and the event was sent.
  - **Consumer:** `zekt-consumer-example-repo` run `51139431628` received the envelope and decrypted it to the original text.
- **Key check** (`loadConsumerKey` in `src/shield.ts`). Only the `BEGIN PUBLIC KEY` block is handed to `createPublicKey`; then the key must be RSA with at least 2048 bits. Every refusal names the consumer and says what to upload.
  - **`type: 'spki'` does not refuse PKCS#1.** Node ignores `type` for PEM input: on the whole text it accepts a PKCS#1 key, and even derives a public key from a private one. A test records this.
  - The old search for the words "BEGIN PUBLIC KEY" is not enough beside the parse either: a PKCS#1 key with those words in front of it would pass. Extracting the block refuses it.
- **Fingerprint.** Logged per consumer, after "Wrapped AES key for consumer". `__tests__/fixtures/shield-envelope.json` is Core's `468317a8` byte for byte, and the logged value equals its `fingerprints`.
- **Key request.** `getConsumerKeys` uses `makeClient` and `extractErrorMessage` from `src/api-client.ts`.
  - **What is sent is unchanged.** The shared headers would have added `x-github-repository`. Core ignores it on this call (Appendix A, L10) and SECURITY.md says it is not sent, so it stays out.
  - **The 200-character cap is applied by `getConsumerKeys`,** because `extractErrorMessage` returns a JSON body's own message at full length. The debug line that logged 500 characters of any body now runs only after a success.
- **Token.** The lines went in Phase 1. A test now runs the whole step with a 3,719-character token and finds no 8-character part of it, and not its length, in any log line.
- **SECURITY.md** now says only an owner can change a consumer's key (A7.4). That is true since `ccc131d1` reached production on 2026-12-22. It is an ancestor of `468317a8`, so R3's gate covered it.
- **Each test of a changed behaviour was seen to fail** with that change taken out, one at a time, and against the 3.9.1 sources where the behaviour is new.
- **Not verified:** that Zekt's Shield page shows the consumer the fingerprint the live run logged. The two computations are tested against the same fixture.
- **When this reaches `main`:** Core removes `awaiting` for `shield-envelope.json` in `tests/contract-fixture-copies.test.mjs` (its `docs/pending-checks.md`).

**Phase 7b, built and released 2026-12-22 (3.9.3).** [#34](https://github.com/zekt-dev-org/zekt-action/pull/34) merged as `ad58ff1` at 22:40Z, after Core's half was on production.
- **Release.** Tag `v3.9.3` at `ad58ff1`; release run `51189175605` succeeded; `v3` points to the same commit.
- **Pins** (`src/shield-pins.ts`). As § 11.3 says, and where it says nothing:
  - A line that is not a pin fails the step before anything is contacted. So do two different pins for one consumer: a run
    that needs the old and the new key at once during a rotation is not supported.
  - Every key Zekt returns is compared, also when it returns two for one consumer.
  - Pins with `shield` off, or with `orchestrate: true`, give a warning: neither path encrypts.
- **Cross-check.** A `fingerprint` from Zekt that differs from the computed one fails the run, with or without pins. One
  that is left out is not an error: Core leaves it out for a key it cannot read, and did not send it before A7.2.
- **What a pin does not do** is stated in SECURITY.md: Q10's "Warn" means a recipient Zekt adds without a pin still gets
  the payload.
- **A real Shield run without pins passed on it** (2026-12-23): `zekt-provider-example-repo` run `51284117864`.
- **Not verified:** a real run with pins.
- **When this reaches `main`:** Core removes `awaiting` for `shield-envelope.json` in `tests/contract-fixture-copies.test.mjs`
  (its `docs/pending-checks.md`).

**Phase 7c, built 2026-12-23 and merged 2026-12-26 (3.9.4).** [#36](https://github.com/zekt-dev-org/zekt-action/pull/36) merged as `af51d8d` at 18:21Z, after Core's half was on production. Not released yet.
- **Which version is sent** (`src/shield-version.ts`). As § 11.4 says, and where it says nothing:
  - A missing or malformed `envelopeVersions` means version 1 only.
  - Every key Zekt returns must list 2, also when it returns two for one consumer.
  - A value other than `auto`, `1` or `2` fails the step before Zekt is contacted. `2` with a recipient that has not
    declared it fails after the keys are read and before the event is sent.
- **Envelope** (`encryptPayload` in `src/shield.ts`). Version 1 keeps its fields and their order.
- **What the `aad` holds** (`src/main.ts`). For a broadcast, the event type and run id that are posted. A step output is a
  run that sends `orchestration_step_ref`: it adds `stepId`, and its event type is always `orchestration-step-output`,
  also when the run sets an `event-type`. The posted event type does not change.
- **What version 2 does not do** is stated in SECURITY.md: it does not tell apart two attempts of one run, and under `auto`
  a wrong answer from Zekt about a consumer leads to version 1.
- **Fixture.** `__tests__/fixtures/shield-envelope.json` is Core's `a85c1ac7` byte for byte. The tests decrypt its version 2
  envelope with its `contentKey`, and fail to when the `aad` is altered.
- **Core's decrypt steps, Node and PowerShell, were run on envelopes built by this code** (from `a85c1ac7`, locally, not
  part of this repository's tests). They read both versions and refused each altered or mismatched one.
- **Six faults put into the new code, one at a time, each made a test fail.**
- **Not verified:** a real run against Zekt, with version 1 or 2.
- **When this reaches `main`:** Core removes `awaiting` for `shield-envelope.json` in `tests/contract-fixture-copies.test.mjs`
  (its `docs/pending-checks.md`).

**Where the build differs from the plan text above:**
- **Known hosts.** § 7.2 item 7 says the list is "read from" the fixture. A test fixture is not in the bundle, so the list lives in `src/hosts.ts`, and a test requires it to equal the fixture's `knownHosts`. There is still one source of truth, enforced by the test.
- **Bundle size.** § 9.2 expected dropping `@actions/github` to roughly halve `dist/index.js`. In practice:
  - 1.18 MB → 1.02 MB after dropping `@actions/github`;
  - 1.09 MB on undici 6, which is larger than undici 5.
- **Declaration files.** `dist/*.d.ts` and `dist/*.d.ts.map` are no longer emitted. Their maps held the absolute local path of the machine that built them, so CI's drift check could never pass. The action never loads them.
- **Test runner.** Vitest 5, not Vitest 3, so dev dependencies audit clean too. One mock needed a constructible function.
- **Line endings.** `.gitattributes` forces LF for every file (`* text=auto eol=lf`), not only for `dist/` as § 6.2 d planned. See the first CI fix below.

**CI fixes after the first runs on GitHub (2026-12-04):**
1. **Drift check failed on #5 (`validate`).** Only `dist/index.js.map` differed; `dist/index.js` matched.
   - Cause: `ncc` embeds the source text in the map. The Windows checkout (`core.autocrlf`) gave `src/*.ts` CRLF line endings, so the committed map carried `
` where the Linux build has `
`.
   - Fix: `.gitattributes` sets `* text=auto eol=lf`, and `dist/` was rebuilt from an LF checkout. Committed as `793f7b2` on `sec/187-p2`.
   - Carried forward by merge: `1e45a1e` into `sec/187-p5`, then into `p3`, `p4` and `p6`, each rebuilt and checked for leftover carriage returns and conflict markers.
2. **Branch coverage failed on #6 (`validate`): 79.49%, under the 80% threshold.**
   - Cause: on a runner every `GITHUB_*` variable is set, so `getRunContext`'s `?? ''` fallbacks never ran there. Locally the variables are unset, which covered them and gave 81%.
   - Fix: a test passes an environment holding only `GITHUB_REPOSITORY`. That gives 81.07% with or without the variables, reproduced locally with them set. Committed as `2a97296` on `sec/187-p5`.
   - Merged forward into `p3`, `p4` and `p6`.

**Verified on GitHub:**
- `validate` and CodeQL `analyze` pass on #3, #4, #5 and #6. That confirms the drift check: a Linux build of `dist/` equals the committed Windows build.
- After the merges, `main` at `729d64a` passes Validate, CodeQL and OpenSSF Scorecard.

**What the first scans of `main` found:**
- **CodeQL alert 7, `js/incomplete-multi-character-sanitization`, warning,** in `src/api-client.ts`. The single-pass tag strip on a non-JSON error body left `<script>` behind from `<scr<script>ipt>`. The text only reached logs and error messages, never HTML. Fixed in #12, in two steps:
  1. `toPlainText` in `src/utils.ts` (`a2b220b`) stripped tags once, then removed any leftover `<` or `>`. CodeQL still raised **alert 8, high,** on the new tag strip, because it judges each `replace()` on its own and does not credit the second pass.
  2. The tag strip now **repeats until the text stops changing** (`cd0d2d5`), the fixed-point form CodeQL recognises. The `[<>]` pass stays, for a broken tag. Every test input gives the same result as before: 169 tests pass.
- **Scorecard, five checks failing:**
  - `BranchProtection` and `CodeReview` clear with the § 6.2 h rulesets (owner);
  - `SAST` improves as CodeQL runs on every commit;
  - `CIIBestPractices` needs an OpenSSF badge application (owner);
  - `Fuzzing` is not planned.

**Integration test against Zekt, second run: passed (2026-12-04).** The owner enabled `zekt-dev-org/zekt-action` in Zekt; then `test-integration.yml` passed for the first time in 54 runs.
- **The run:** `47355724859`, on `main` at `49bc9ca` (3.4.0), 14:36:23–14:36:36Z.
- **All steps passed:**
  - three `POST /api/events/receive` calls (`integration-test`, `minimal-test`, `complex-test`), each answered success. The first returned `event-id` `47355724859-default`;
  - an invalid-JSON payload refused locally by name.
- **What Core read in production** (App Insights, read-only, 2026-12-04). Three `EventReceiver` requests, all 200, at 14:36:29.87Z, 14:36:32.08Z and 14:36:32.97Z. On each one:
  - the OIDC signature and claims validated (`repository=zekt-dev-org/zekt-action`);
  - the body repository passed the claim comparison;
  - the run id was `47355724859`.

  The first call also passed the repository-id binding.
- **A5.1 on events/receive:** repository and run id are proven. `triggeredBy`, `commitSha`, `ref` and `workflow` are not in the traces. Checking them needs a read of the stored correlation document in production Cosmos, which is the owner's call (Core's permission check refused it).
- **Only one event was created.** `integration-test` was stored (114-byte payload). `minimal-test` and `complex-test` were answered 200 with "Correlation already exists: 47355724859-default", and nothing was stored. This is Core's first-write-wins de-duplication, keyed on run id and step id (KP-CORR-01), and a duplicate answers 200 so that retries are safe. So steps 2 and 3 of the test prove only authentication.
- **Still not exercised:** `shield/keys`. The test does not use Shield. *Amended 2026-12-22: exercised by real runs since (see "Not verified" below); this test still does not use Shield.*

**Open item, outside spec 187's phases: several sends in one run.**
- The action has no `step-id` input on the standard path, so every event a run sends gets the step `default`.
- In a customer workflow that calls zekt-action more than once in the same run, every send after the first is therefore answered 200 and dropped. Meanwhile the action outputs `status: success` and the first send's `event-id`.
- **Core's answer (2026-12-04): Zekt delivers at most one event per workflow run, by design.**
  - **Where the step id comes from.** A body `stepId` (`EventReceiverFunction.cs:795ff.`), or `orchestration_step_ref.step_id` for a step output, otherwise `"default"` (:408-410). The run id and the attempt come from the token. The correlation is `{runId}-{stepId}`, or `{runId}-attempt{n}-{stepId}` (KP-CORR-01).
  - **Delivery happens at run completion, not at `events/receive`.** The `workflow_run.completed` webhook reads `{runId}-default`, and otherwise *one* pending correlation of that run attempt (`LookupCorrelationByRunId`, `FirstOrDefault`, `WebhookReceiverFunction.cs:1360-1395`).
  - **So a `step-id` input would not help.** Every send would be stored, but only one would still be delivered, and nondeterministically. That is worse than today. Delivering several events per run would change KP-CORR-01, the one-fan-out rule (KP-EVENT-03), billing and consumer de-duplication (`zekt.correlationId`). That is the owner's decision and its own spec.
  - **Marking a duplicate** with an additive `duplicate: true` in the 200 response: yes in principle. It is a contract change to `events-receive-response.json` (KP-ACTION-04), an R5 pair with Core first, and it needs the owner's yes. With that field the action could warn that a send was not delivered.
  - **Core is raising the multi-event model and the duplicate field with the owner, separately from spec 187.**
- **What zekt-action can do without Core:**
  - **Document the rule** in the README and SECURITY.md: one Zekt event per workflow run; the first send wins; later sends in the same run are acknowledged but not delivered.
  - **Fix the integration test**, so it no longer presents three de-duplicated sends as three successes. For example, assert that a second send in the same run returns the first send's `event-id`.
  - **Done on the owner's go-ahead:** [#15](https://github.com/zekt-dev-org/zekt-action/pull/15), merged as `9e48518`.
    - The README ("One event per workflow run", "How It Works"), SECURITY.md and the `event-id` output state the rule.
    - `test-integration.yml` now checks that the first send's `event-id` is the run's correlation id, and that later sends return the same id.
    - Verified before the merge by dispatching the new test on the PR branch (run `47357933854`). The first send returned `47357933854-default`; the second and third were acknowledged with that same id.
    - It ships in the next release, under `[Unreleased]` in the CHANGELOG. The held branches merge it when they are updated for release.

**Integration test against Zekt, first run** (`test-integration.yml`, dispatched on `main` at `729d64a`, run `47332107149`): **failed, as every one of its 53 earlier runs did.**
- The 3.4.0 bundle itself works: it got an OIDC token, sent the event and reported Zekt's answer.
- **It also partly proves A5.1** (Core confirmed it on 2026-12-04 from the code at `02b6671a` and the production log).
  - `EventReceiverFunction` checks the bearer (401, :128/:137), then the body `repository` against the token claim (403 "Repository mismatch", :204-208), then step-output and Shield checks, and only then looks up the repository row (404 "Repository not enabled in Zekt", :307-308).
  - The 12:12:40Z 404 carries that :307 trace. So the 3.4.0 body's `repository` passed the claim comparison.
  - **Still unproven:**
    - the other body fields (`workflowRunId`, `triggeredBy`, `commitSha`, `ref`, `workflow`), which nothing checked before the 404;
    - `shield/keys`, which was not reached;
    - a 200.

    A real `@v3` run from an enabled repository settles all three. Core reads production again after one.
- Zekt answered `404 Repository not enabled in Zekt` for `zekt-dev-org/zekt-action`. This repository is not an enabled Zekt repository, so the test cannot pass as written; it was never a regression check.
- The daily schedule stopped in March 2026, when GitHub disables schedules after 60 days without activity.

**Dependabot** opened #7–#11 on its first run: dev-dependency bumps, including majors. On the owner's instruction (2026-12-04) they were reviewed and merged one at a time, after CI passed on each:

| PR | Bump | Outcome |
|---|---|---|
| #10 | `@types/node` 26 | Merged, `a4b755a` |
| #8 | `eslint` 10 | Merged, `e797df9` |
| #9 | `@eslint/js` 10 | Its new recommended rule `preserve-caught-error` flagged five rethrows that dropped the original error. Each now passes `{ cause }`, with unchanged messages (`main.ts`, `orchestrate.ts` ×2, `shield.ts` ×2). `main` merged in and the lockfile regenerated (`c952288`). Merged, `0b7bd45` |
| #7 | `@vercel/ncc` 0.45, Prettier 3.10 | The drift check rightly failed: `ncc` 0.45 emits a different bundle. `dist/` rebuilt from an LF checkout; still ESM; smoke-run on Node 24 (`4307400`). Merged, `bf0219a` |
| #11 | TypeScript 7 | **Not merged.** `npm ci` fails: `typescript-eslint` 8 accepts TypeScript `>=4.8.4 <6.1.0` only. On the owner's instruction, #13 (merged as `9282658`) adds a Dependabot ignore rule for `typescript` `>=6.1.0` until `typescript-eslint` supports newer versions. Dependabot then closed #11 itself, and opened #14 for TypeScript 6.0.3, which the rule still allows. |
| #14 | TypeScript 6.0.3 | Merged, `49bc9ca`. CI passed, including the drift check: TypeScript 6 builds the same `dist/` |

`main` at `49bc9ca` passes Validate. No Dependabot PR is open. These changes ship in the next release (3.5.0). They are developer tooling plus `cause` on rethrown errors; nothing a caller sees changes.

**Verified locally on `sec/187-p6`:**
- 223 tests pass, with 83.7% branch coverage when the runner variables are set; lint has 0 errors; `npm audit` reports 0 vulnerabilities.
- `dist/` was rebuilt at every phase.
- A smoke run of `dist/index.js` on Node 24 refuses `http://evil.example` by name, and otherwise fails only for lack of an OIDC environment.

**Not verified:**
- **Not yet run on GitHub:**
  - CI for the local branches `p3`, `p4` and `p6`;
  - the release workflow for Phases 3, 4 and 6. It has run for 3.3.8 and 3.4.0.
- **End-to-end:** events/receive succeeds from 3.4.0 (run `47355724859`). ~~Not yet exercised against Zekt: `shield/keys`, orchestration submit and status.~~ *Amended 2026-12-22:* all three have run from the new bundle, in `zekt-provider-example-repo`:
  - `shield/keys`: run `48128464327` (2026-12-08, 3.9.0) and run `51139345864` (3.9.2, see "Phase 7a" above);
  - orchestration submit and status, with `wait: true`: run `50912779265` (2026-12-21, 3.9.0). Four orchestrations completed, the first after more than five minutes.

**Still owed by zekt-action, or by the owner:**
- **The malformed tags are deleted** (Q2), after the owner confirmed again at the moment it ran (2026-12-04):
  - "Release v" and "Release v.0.1" deleted, with their tags `v` (`1339615`) and `v.0.1` (`2131931`): `gh release delete --cleanup-tag`;
  - the local tags `v`, `v.0.1` and `vv1.0.0` (`927fe68`) deleted too.

  `git ls-remote` now lists neither public tag. `v3` is untouched at `7f6550d`. Phase 0's acceptance criteria are met.
- **Repository settings** (§ 6.2 h): ~~only immutable releases remain, after a test (Q8)~~ all done.
  - **Immutable releases are on** (2026-12-22, on the owner's instruction), after the test Q8 asked for:
    - **How it was tested.** `release.yml` refuses a `v0` tag, so a throw-away branch ran its release action (the same pin) and its tag-move script, unchanged. A stand-in major tag, `v0`, took the place of `v3`, which was not touched.
    - **Result.** Run `51026055325` created an immutable release and force-moved `v0` to it. An earlier run, `51025745310`, failed because of the test's own setup: a workflow token may not push a tag onto a commit whose workflow file exists on no branch.
    - **What an immutable release allows.** Its notes can still be edited. Its tag could not be moved, even by an admin.
    - **`v2`.** Its existing release stayed `immutable: false`. Moving the `v2` tag was not tried.
    - **Not tested:** the "Publish this Action to the GitHub Marketplace" checkbox on an immutable release. 3.9.1 and earlier are not immutable.
    - **Cleaned up.** The test's tags, releases and branch are deleted.
    - **Consequence.** A bad release can't be corrected in place: move `v3` back and release the next PATCH.
  - **Secret scanning and push protection are done** (2026-12-04, on the owner's instruction). Both report `enabled`. Push protection now blocks a push that contains a detected secret.
    - **First check:** 0 open alerts. GitHub's scan of the full history runs in the background, so any later finding appears under Security → Secret scanning.
    - **Left off:** non-provider patterns, validity checks and Dependabot security updates. None was in § 6.2 h.
  - **Rulesets are done** (2026-12-04, on the owner's instruction). Both are active:

    | Ruleset | Applies to | Rules | Bypass |
    |---|---|---|---|
    | `28757222`, "main: pull requests and passing checks" | the default branch | no deletion, no force-push, changes only through a pull request (0 approvals, because a single maintainer cannot approve their own PRs), `validate` and `analyze` from GitHub Actions (app 15368) must pass | **none**, admins included |
    | `28757258`, "release tags vX.Y.Z: only admins" | `refs/tags/v*`, **excluding `v?` and `v??`** | no creation, update, deletion or force-move | the admin role |

    **Deviation from § 6.2 h.** GitHub refuses the GitHub Actions app as a bypass actor on a repository ruleset ("must be part of the ruleset source or owner organization"). So the release workflow cannot be given a bypass. Instead, the moving major tags (`v1`, `v2`, `v3` …) are excluded, so `release.yml` can still force-move `v3`. The cost: anyone with write access could move a major tag; today, only admins have it.

    **The rules aren't tested live yet.** That would mean a deliberate push to `main`, which would land if a rule were wrong. The first real tests come at the next PR merge and the next release, which moves `v3`. An organization-level ruleset could restore the GitHub Actions bypass if the owner wants it.
  - **Scorecard:** `BranchProtection` and `CodeReview` should improve on its next run. With 0 required approvals, `CodeReview` may not reach full marks.
  - **Private vulnerability reporting is done.** It was switched on 2026-12-04 on the owner's instruction (`{"enabled": true}`). zekt-docs found it off: SECURITY.md, released in 3.3.7, already named it as a channel.
- **Core:** when zekt-action's fixture copy reaches `main`, change `zekt-action-endpoints.json` in `tests/contract-fixture-copies.test.mjs` from `copy: null` to `"__tests__/fixtures/zekt-action-endpoints.json"`.

---

## Appendix A — Low findings from the review, and where they go

| # | Finding | Disposition |
|---|---|---|
| L8 | The token prefix and length are logged (`shield.ts:29-30`), and the full error body of the key endpoint is logged (`shield.ts:46`) | Folded into **Phase 7a**; built in **Phase 1** instead (§ 15) |
| L9 | The standard-path job summary does not escape `event-type` or `eventId` (`main.ts:137,146`) | Folded into **Phase 4** (8.2 h) |
| L10 | `x-github-repository` is a header the client sets | **Closed, no action.** Core checks it: `events/receive` and `shield/keys` ignore the header and require body `repository` to equal the token claim (`EventReceiverFunction.cs:203-209`, `GetSubscriberKeysFunction.cs:105-111`). Submit and status require the header to equal the claim, with 400 if missing and 401 if different (`SubmitOrchestrationFunction.cs:74-79,120-126`, `GetOrchestrationStatusFunction.cs:65-70,87-92`). Every path then binds the token's `repository_id` (`Helpers/RepositoryIdentityBinding.cs:40-71`). Spec 178 P7 promises no wire change for zekt-action. |
| L11 | `release.yml` interpolates `${{ }}` into `run:` | Folded into **Phase 2** (6.2 e) |
| L12 | Malformed tags (`v` and `v.0.1`, public; `vv1.0.0`, local); leftover tsc output next to the bundle in `dist/`; `delete-workflow-entries.ps1` | **Phase 0** (Q2: delete all three), **Phase 2** (6.2 d: the drift check uses a clean `dist/`; 6.2 i: retire the script) |

## Appendix B — Evidence (2026-12-04)

| What | How | Result |
|---|---|---|
| Bundle reproducible | `npx ncc build src/index.ts -o <scratch>`, then diff with `dist/index.js` | Equal apart from the `sourcemap-register` require and the `sourceMappingURL` line |
| Production advisories | `npm audit --omit=dev --package-lock-only` | 2 high, 2 moderate (`@fastify/busboy` via `undici 5.29.0`) |
| All advisories | `npm audit --package-lock-only` | 20 (1 low, 4 moderate, 13 high, 2 critical); everything above production's 4 is in dev-only dependencies |
| Current `@actions/*` majors | `npm view @actions/{core,http-client,github} version type` | 3.0.1, 4.0.1 and 9.1.1, all `"type": "module"` |
| Redirect handling | `node_modules/@actions/http-client/lib/index.js:320-333` | Refuses an https → http downgrade; removes `Authorization` on a redirect to another host |
| SECURITY.md claims | `ls .husky`; `grep -rn redact src dist/index.js` | Neither exists |
| Core facts | Read-only review of `C:\Develop\zektMainWeb`, cited inline | — |
