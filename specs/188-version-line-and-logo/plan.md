# Spec 188 — Version line and optional logo in the workflow log

**Spec ID:** 188-version-line-and-logo
**Created:** 2026-12-05
**Source of truth:** this file, in `zekt-dev-org/zekt-action`. Core links to it with the pointer README
`zektMainWeb/specs/188-version-line-and-logo/README.md` (Core commit `3f4bd0b1`, 2026-12-05). As with spec 187,
answers and changes are made here, in place, and the plan is never copied into Core.

**Status:** 🔨 **Phases 1 and 2 released as 3.8.0; Phase 3 (version row only, Q4 (a)) built for 3.9.0 (#24), not
yet merged or released** (§ 9).

*Amended 2026-12-05 (owner decisions):* the owner answered Q1, Q2, Q3 and Q5, each with the recommended option, and
authorised Phases 1 and 2. § 7 records the answers. Q4 (Phase 3) stays open.
*Amended 2026-12-05 (later):* Phases 1 and 2 are merged (#21). The owner answered Q4: **(a) "Version row only"**.
That authorises Phase 3 item 1 and drops item 2 (the logo image), so nothing in this spec needs Core.

**Spec number.** 188, claimed in Core by the pointer README's commit (`3f4bd0b1`). Right before that commit, neither
`zektMainWeb/specs` nor Core's `git log --all` had a spec above 187. Under Core's rule
(`zektMainWeb/docs/working-in-this-repo.md`, "The committed claim wins"), that commit is the claim.

---

## 0. Summary

Two small, self-contained additions to what the action writes to the calling workflow's log. Neither needs Core.

| Phase | Change | Risk | Core work | Default behaviour |
|---|---|---|---|---|
| 1 | The first log line names the action version that ran and the ref it was called with | 🟢 Low | none | always on |
| 2 | A new input `show-logo` prints a Zekt ASCII logo above that line | 🟢 Low | none | off |
| 3 (optional) | The job summary shows the version, and optionally the logo as an image | 🟢 Low | none, or a public logo URL | always on / follows `show-logo` |

Phases 1 and 2 can ship together in one release (§ 2, R4 of spec 187).

---

## 1. Where this came from

On 2026-12-05 the owner asked two questions, investigation only:

1. Could the action print the version of zekt-action that is executing into the calling workflow's output?
2. If the payload carried a property such as `showLogo: true`, could the action show a predefined Zekt ASCII logo in
   the workflow log?

The answer to both was yes, with one change to question 2: the switch should be an action input, not a payload
property (§ 4.1). This spec records those findings.

**State of `main` that this spec builds on** (`origin/main` at `9e48518`, release `v3.4.0`):
- `src/version.ts` exports `VERSION` (`'3.4.0'`) and `USER_AGENT`. It is the single source of the version since
  spec 187 Phase 0.
- `__tests__/user-agent.test.ts` and `__tests__/changelog-version.test.ts` keep `package.json`, `CHANGELOG.md` and
  `VERSION` equal. So the constant is always the version that was actually built into `dist/`.
- `run()` in `src/main.ts` starts with `core.info(\`Orchestrate: ${inputs.orchestrate}\`)` (line 14). Nothing earlier
  in the log says which version of the action ran.
- The job summary is written by `writeJobSummary` in `src/main.ts` (heading "Zekt Event Delivery") and by
  `src/orchestrate.ts` (heading "Zekt Orchestration").
- Boolean inputs are parsed as `getInput(...) === 'true'` in `src/utils.ts`.

---

## 2. Rules

The rules of spec 187 § 2 apply unchanged. The ones that matter here are:
- **R2.** No breaking change inside v3. The logo is therefore off by default. The version line adds one log line and
  changes nothing else.
- **R4.** One release, one CHANGELOG entry, with the version bumped in `package.json`, `src/version.ts` and
  `CHANGELOG.md`.

This spec adds one rule of its own:
- **R188-1. Nothing the action prints may be read as a workflow command.** The runner treats a log line that starts
  with `::` as a workflow command. No logo line and no version line may start with `::`, and a test enforces it.

---

## 3. Phase 1 — Version line

### 3.1 Problem

A caller who pins `@v3` cannot see in the log which release ran. `v3` moves with every release, so a log read
later, for a support question or an incident, does not say whether the run had a given fix.

### 3.2 Resolution

1. As the very first statement of `run()`, before inputs are read so the line appears even when input parsing
   fails, log:

   ```
   zekt-action 3.4.0 (zekt-dev-org/zekt-action@v3)
   ```

2. **Two sources, both printed:**
   - `VERSION` from `src/version.ts`. This is the build that actually ran, whatever ref the caller wrote.
   - `GITHUB_ACTION_REPOSITORY` and `GITHUB_ACTION_REF`, which the runner sets for the step. They give the ref the
     caller wrote: `v3`, `v3.4.0`, a branch such as `main`, or a commit SHA.
3. **When the runner sets no ref,** for example `uses: ./` in this repository's own `test-integration.yml`, print
   `zekt-action 3.4.0 (local checkout)`.
4. Put the formatting in one small function, for example `versionLine(env)` in a new `src/banner.ts`, so it can be
   tested without running `run()`.

### 3.3 Considerations

- **Not yet verified:** that `GITHUB_ACTION_REF` is set for a `node24` action called by tag. GitHub documents the
  variable, and the known gaps are reported for composite actions. The integration workflow cannot prove it because
  it calls `./`. Verify it on the first release with a run in an example repository that pins the new tag, and keep
  the `(local checkout)` fallback whatever the result.
- The runner sets both variables, not the caller, so printing them exposes nothing new. The values are still
  printed as plain text, never as part of a workflow command.
- **Possible addition (Q3):** an output `action-version` with the same `VERSION`, for workflows that want to record
  it.

### 3.4 Acceptance

- The first line of every run's log for this step is the version line, on both the event path and the
  orchestration path, and also when the step then fails.
- A unit test covers three cases: ref set, ref empty, and repository set with ref empty.
- The released tag, called from an example repository with `@v3` and with the full version tag, shows the right
  ref in each run.

---

## 4. Phase 2 — `show-logo` input

### 4.1 Why an input and not a payload property

The owner's question suggested `showLogo: true` inside `payload`. This spec uses an input instead:

- **The payload belongs to consumers.** On the event path it is forwarded unchanged, so every consumer would receive
  a `showLogo` field that means nothing to them.
- **With `shield: true` the payload is encrypted** before it leaves the runner (`src/shield.ts`). The action would
  have to read a display flag out of data that is meant to be opaque, before encrypting it.
- **With `orchestrate: true` the payload is the orchestration plan.** The plan is cast and sent whole (spec 162,
  ZA2), so the flag would be submitted to Core as part of the plan. Stripping it would break that rule.
- **Every other switch is already an input:** `shield`, `orchestrate`, `wait`.

### 4.2 Resolution

1. **`action.yml`:** a new input `show-logo`, `required: false`, `default: 'false'`, described as "Print the Zekt
   logo in the step's log. Display only: it changes nothing that is sent."
2. **`src/utils.ts`:** `showLogo = core.getInput('show-logo', { required: false }) === 'true'`, the same parsing as
   the other boolean inputs. `ActionInputs` gains `showLogo: boolean`.
3. **`src/banner.ts`:** the logo as a constant array of lines. When `showLogo` is true, print the lines with
   `core.info` immediately before the version line.
   - Phase 1 prints the version line before inputs are read. So that this one input can be read first, read
     `show-logo` directly at the top of `run()` instead of waiting for `getActionInputs()`, or move the version line
     to just after it. The owner chooses (Q2).
4. **What the logo looks like:**
   - Plain 7-bit ASCII only: no emoji, no box-drawing characters, and no tab characters. It then looks the same in
     the web log, in a downloaded raw log and on any runner locale.
   - At most 60 columns wide and 8 lines high.
   - No ANSI colour by default. The web log renders ANSI codes, but a downloaded log shows them as raw escape codes.
     Colour, in the `orange` of `action.yml`'s `branding`, is Q1.
   - No line starts with `::` (R188-1).
5. **README:** one row in the inputs table, and one example.

### 4.3 Considerations

- The logo should be designed or approved by the owner. A text placeholder can ship first.
- Each line is printed with a separate `core.info` call, so the runner adds a timestamp to each line. That is
  normal for multi-line output and does not distort the logo.

### 4.4 Acceptance

- With no `show-logo`, the log is the same as Phase 1 alone: no logo line.
- With `show-logo: 'true'`, the logo comes immediately before the version line, on both paths.
- Unit tests: off by default; on prints every line; every line matches `^[\x20-\x7E]*$`, is at most 60 characters
  long and does not start with `::`.
- What is sent to Core is byte-identical with the logo on and off, on the event path, with Shield, and on the
  orchestration path. Existing contract tests cover this; add one assertion that the request body does not change.

---

## 5. Phase 3 (optional) — Job summary

1. **Version in both summaries:** add a row "zekt-action" with the version line's text to the table under "Zekt Event
   Delivery" (`src/main.ts`) and under "Zekt Orchestration" (`src/orchestrate.ts`). The value passes through the
   same HTML escaping that `src/orchestrate.ts` already applies to summary cells.
2. **Logo in the summary, when `show-logo` is true:** the summary accepts HTML, so it can show the real Zekt logo
   instead of ASCII art, with `core.summary.addImage(url, 'Zekt')`.
   - This needs a stable public image URL, for example on `www.zekt.dev`. GitHub then fetches the image through its
     own image proxy when someone opens the summary.
   - The URL is a constant in the code, never an input, so a caller cannot use it to put an arbitrary image in
     the summary.
   - Whether to do this, and which URL to use, is Q4.
   - *Not built: Q4 was answered (a), version row only.*

---

## 6. Core: implications and alignment

None for Phases 1 and 2: nothing that is sent changes, and Core does not read the log. Phase 3 needs Core only if the
logo image is hosted on a Core-owned domain (Q4). *Q4 was answered (a), so Core has nothing to do for this spec.
Core's pointer folder is deleted when this spec closes.*

---

## 7. Open questions

| # | Question | Options | Answer (owner, 2026-12-05) |
|---|---|---|---|
| Q1 | Colour in the logo? | (a) none (recommended: the downloaded log stays clean); (b) ANSI orange to match `branding` | **(a) "No colour"** |
| Q2 | Where does the version line go, given that the logo comes before it? | (a) read `show-logo` directly at the top of `run()`, so both lines come first; (b) both after `getActionInputs()` | **(a) "Very first lines"** |
| Q3 | Add an `action-version` output? | (a) no; (b) yes, same value as `VERSION` | **(a) "No"** |
| Q4 | Phase 3: logo image in the job summary? | (a) no, version row only; (b) yes, from a fixed URL on `www.zekt.dev` | **(a) "Version row only"** |
| Q5 | Default of `show-logo`? | (a) `false` (recommended, R2); (b) `true`, which changes every caller's log | **(a) "false"** |

---

## 8. Files touched

| File | Phase | Change |
|---|---|---|
| `src/banner.ts` (new) | 1, 2 | `versionLine(env)`, logo lines, `printBanner(showLogo)` |
| `src/main.ts` | 1, 2 | call the banner first in `run()` |
| `src/utils.ts`, `src/types.ts` | 2 | ~~`show-logo` input, `showLogo` on `ActionInputs`~~ not touched: under Q2 (a) `printBanner()` reads `show-logo` itself (§ 9) |
| `action.yml` | 2 | `show-logo` input (Q3 answered "No": no `action-version` output) |
| `src/orchestrate.ts`, `src/main.ts` | 3 | version row in both summaries (no image: Q4 (a)) |
| `__tests__/banner.test.ts` (new) | 1, 2 | the tests in §§ 3.4 and 4.4 |
| `README.md`, `CHANGELOG.md`, `package.json`, `src/version.ts`, `dist/` | release | docs, version bump, rebuilt bundle |

---

## 9. Progress

**Phases 1 and 2, built 2026-12-05** on branch `feat/188-version-line-and-logo`, from `main` at `f7fef96` (3.7.0).
Release 3.8.0, which is the next minor after spec 187 Phase 6.

| Item | Where | State |
|---|---|---|
| Version line, first in every run, before `getActionInputs()` | `src/banner.ts` `versionLine()`, `printBanner()`; `src/main.ts` | built |
| `show-logo` input, default `false`, plain ASCII, no colour | `action.yml`; `src/banner.ts` `LOGO` | built |
| Control characters stripped from `GITHUB_ACTION_REPOSITORY` and `GITHUB_ACTION_REF`, so the line cannot split (R188-1) | `src/banner.ts` | built |
| Unit tests (§§ 3.4, 4.4) | `__tests__/banner.test.ts` | pass; `banner.ts` 100 % lines, branches and functions |
| Run-level tests: version line first on both paths and before an input error; event, Shield keys request and orchestration inputs identical with the logo on and off | `__tests__/standard-path-and-shield-keys.test.ts` | pass |
| Docs, version bump, bundle | `README.md` (input row, "Version line and logo"), `CHANGELOG.md` 3.8.0, `package.json`, `package-lock.json`, `src/version.ts`, `dist/` | done; two builds give identical `dist/index.js` |

**One change from § 4.2.** Items 2 and 3 put `showLogo` on `ActionInputs`. Under Q2 (a) the banner runs before
`getActionInputs()`, so `printBanner()` reads `show-logo` itself and `ActionInputs` is unchanged. That also keeps the
inputs object handed to `runOrchestration` byte-identical with the logo on and off.

**Phases 1 and 2, released 2026-12-05 as 3.8.0.**
- **Merged:** #21, merge commit `bf03154`, after `validate`, `analyze` and CodeQL passed on its last commit `816a032`.
- **Tagged:** annotated `v3.8.0` on `bf03154`. Release run `47576050346` passed every step: the tag checks, lint, tests,
  build, the `dist/` drift check, build provenance, the GitHub release ("Release v3.8.0", marked Latest) and the move
  of `v3`.
- **`v3`:** moved by that run to `bf03154` ("Update v3 to v3.8.0"), so every `@v3` caller has the version line.
- **Provenance:** `gh attestation verify dist/index.js --repo zekt-dev-org/zekt-action`, run on `dist/index.js` at the
  tag, passes. Its attestation names `refs/tags/v3.8.0` at `bf03154`.

**Phase 3, built 2026-12-05** on branch `feat/188-phase-3-version-row`, from `main` at `bf03154`. The branch was cut
before 3.8.0 was tagged and first joined 3.8.0. 3.8.0 was then released without it, so on 2026-12-06 it moved to
3.9.0, with its own CHANGELOG entry, and the 3.8.0 entry went back to the text that was released.

| Item | Where | State |
|---|---|---|
| `zekt-action` row, last in the "Zekt Event Delivery" table, with `versionLine()`'s text, escaped | `src/main.ts` `writeJobSummary` | built |
| The same row, last in the "Zekt Orchestration" overview, escaped with the other cells | `src/orchestrate.ts` `writeOrchestrationSummary` | built |
| Tests: the row on both paths, `(local checkout)` without the runner variables, a ref holding `<` and `>` escaped | `__tests__/standard-path-and-shield-keys.test.ts`, `__tests__/orchestration-wait.test.ts` | pass (failed before the change) |
| Logo image in the summary (§ 5 item 2) | none | not built: Q4 (a) |
| Docs, version bump, bundle | `README.md` ("Version line and logo"), `CHANGELOG.md` 3.9.0, `package.json`, `package-lock.json`, `src/version.ts`, `dist/` | done |

**Still to do:**
- Merge #24 and release 3.9.0. Moving `v3` is the owner's call (spec 187 R3).
- § 3.3: check that `GITHUB_ACTION_REF` is set for this `node24` action when it is called by tag. 3.8.0 is out, so
  this can run now: an example repository on `@v3` and on `@v3.8.0` should log
  `zekt-action 3.8.0 (zekt-dev-org/zekt-action@v3)` (or `@v3.8.0`), not `(local checkout)`. `test-integration.yml`
  calls `./`, so it can only show `(local checkout)`.
