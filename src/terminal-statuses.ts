/**
 * The orchestration execution statuses, as Core writes them, split by what a `wait: true` poll does with each.
 *
 * Core's lists are the contract fixture `__tests__/fixtures/orchestration-terminal-statuses.json`, a byte-identical
 * copy of zektMainWeb's `backend/api/CustomerApi.Tests/Contracts/orchestration-terminal-statuses.json`, and
 * `__tests__/terminal-statuses.test.ts` keeps both sets equal to it. A status in neither set fails the step by name
 * rather than being polled: a status the action does not know may never change again, and polling it would run until
 * GitHub's job limit on the customer's minutes.
 */

/** Statuses that end the poll. Every one but `completed` fails the step. */
export const TERMINAL_STATUSES: ReadonlySet<string> = new Set(['completed', 'failed', 'timed_out', 'cancelled']);

/** Statuses that keep the poll going, until `wait-timeout-minutes`. */
export const NON_TERMINAL_STATUSES: ReadonlySet<string> = new Set(['pending', 'running']);
