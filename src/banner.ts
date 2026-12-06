/**
 * The first lines of every run's log: an optional Zekt logo, then the version that ran (spec 188 Phases 1 and 2).
 *
 * Display only. Nothing here reads or changes what the action sends, and `show-logo` is an input rather than a
 * payload property for that reason: the payload is forwarded to consumers, is encrypted under Shield, and is the
 * orchestration plan itself under `orchestrate: true` (spec 188 § 4.1).
 *
 * No line printed here may start with `::`, which the runner reads as a workflow command (spec 188 R188-1).
 *
 * Spec 188 is closed; its plan, which the section numbers here refer to, is in git history:
 * `git show 7500a7f:specs/188-version-line-and-logo/plan.md`.
 */
import * as core from '@actions/core';
import { VERSION } from './version.js';

/**
 * The logo `show-logo: true` prints: 7-bit printable ASCII only, at most 60 columns and 8 lines, no colour (spec 188
 * § 4.2 item 4, Q1). __tests__/banner.test.ts enforces those limits.
 */
export const LOGO: readonly string[] = [
  String.raw` _____ _____ _  _______`,
  String.raw`|__  /| ____| |/ /_   _|`,
  String.raw`  / / |  _| | ' /  | |`,
  String.raw` / /_ | |___| . \  | |`,
  String.raw`/____||_____|_|\_\ |_|`,
];

/**
 * `zekt-action <VERSION> (<repository>@<ref>)`: the build that ran, and the ref the caller wrote (`v3`, a full version
 * tag, a branch or a SHA). The runner sets neither variable for `uses: ./`, which prints `(local checkout)`.
 */
export function versionLine(env: NodeJS.ProcessEnv = process.env): string {
  // The runner sets both, and a git ref cannot hold a control character, but a newline here would start a log line
  // of its own, which could then be read as a workflow command. Strip them rather than trust that.
  const clean = (value: string | undefined): string => (value ?? '').replace(/\p{Cc}/gu, '').trim();
  const repository = clean(env.GITHUB_ACTION_REPOSITORY);
  const ref = clean(env.GITHUB_ACTION_REF);
  const source = repository && ref ? `${repository}@${ref}` : 'local checkout';
  return `zekt-action ${VERSION} (${source})`;
}

/**
 * Prints the logo when `show-logo` is `'true'`, then the version line. It reads `show-logo` itself so that it can run
 * before getActionInputs(), whose URL checks may throw: the version is in the log even when a later input is
 * invalid (spec 188 Q2).
 */
export function printBanner(env: NodeJS.ProcessEnv = process.env): void {
  if (core.getInput('show-logo', { required: false }) === 'true') {
    for (const line of LOGO) core.info(line);
  }
  core.info(versionLine(env));
}
