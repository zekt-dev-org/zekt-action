# Specs

A spec's folder is deleted when it closes. Its text stays in git history, and comments, the changelog and CI messages keep
citing its sections.

| Spec | Closed | Read it with |
|---|---|---|
| 187, security hardening (3.3.7 to 3.9.4) | 2026-12-26 | `git show 1b9ecd2:specs/187-zekt-action-security-hardening/plan.md` |
| 188, version line and logo (3.8.0 to 3.8.2) | 2026-12-06 | `git show 7500a7f:specs/188-version-line-and-logo/plan.md` |

## Rules from spec 187 that still hold

- **Zekt first, then `main`.** Repositories pin `zekt-action@main`, so a merge reaches them at once. A change that needs
  something from Zekt merges only after Zekt's side is on production.
- **No breaking change inside v3.** Refuse something new only when it is insecure and could not work against Zekt anyway.
  Anything else that tightens behaviour starts as a warning.
- **Shared fixtures change on both sides together,** Zekt's first, and stay byte-identical (`__tests__/fixtures/`).
- **SECURITY.md says only what the code does,** and changes in the same release as the behaviour.
- **Versions** are `MAJOR.MINOR.PATCH` with MINOR and PATCH 0–99, never zero-padded and never compared as strings.
  Releases raise only PATCH for now (owner, 2026-12-22).
- **A published release is immutable.** To withdraw a bad one, move `v3` back and release the next PATCH.
- **Moving `v3` is the owner's call.**
