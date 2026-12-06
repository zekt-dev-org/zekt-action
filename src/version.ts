/**
 * The released version of this action, and the user agent every HTTP call sends.
 *
 * package.json, the first version heading in CHANGELOG.md and this constant must agree
 * (__tests__/user-agent.test.ts, __tests__/changelog-version.test.ts). The scheme is MAJOR.MINOR.PATCH with MINOR and
 * PATCH 0-99, never zero-padded (spec 187 § 3): 3.10.0, not 3.10.00.
 */
export const VERSION = '3.9.0';

export const USER_AGENT = `zekt-action/${VERSION}`;
