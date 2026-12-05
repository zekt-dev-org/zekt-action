import * as core from '@actions/core';

/**
 * Where the action sends the run's OIDC token, and which URLs it accepts for that (spec 187 Phase 3, SEC-4).
 *
 * KNOWN_HOSTS and the two defaults are pinned to Core's contract fixture, copied byte for byte as
 * __tests__/fixtures/zekt-action-endpoints.json: its `knownHosts`, and the `releases` entry that covers this action's
 * version (__tests__/hosts.test.ts). Core's own test derives `knownHosts` from both environments' infra-configs, so a
 * host Core adds fails there until the fixture, and then this list, follow.
 */
export const KNOWN_HOSTS: readonly string[] = [
  'www.zekt.dev',
  'api.zekt.dev',
  'fxdevzektapp.azurewebsites.net',
  'staging.zekt.dev',
  'api.staging.zekt.dev',
  'fxstagzektapp.azurewebsites.net',
];

/** Plain http is allowed only here, for a backend run locally (`func start`). WHATWG spells IPv6 hosts in brackets. */
export const LOOPBACK_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '[::1]'];

/** The defaults for an unset input. They must equal action.yml's `default:` values. */
export const DEFAULT_ZEKT_API_URL = 'https://fxdevzektapp.azurewebsites.net';
export const DEFAULT_ORCHESTRATION_API_URL = 'https://www.zekt.dev';

/**
 * Checks and normalises an API URL input. Returns the URL without a trailing slash, so `${url}/api/...` never
 * produces `//api`.
 *
 * Refused, naming the input:
 * - anything `new URL` cannot parse;
 * - a scheme other than https, except http to a loopback host. A plain-http URL to any other host sends the bearer
 *   token in clear text before Core's 301 to https: "insecure even though it works", the one exception spec 187
 *   § 2 R2 names;
 * - credentials, a query string or a fragment, none of which an API base URL has.
 *
 * A host that is not Zekt's runs, with a warning that names it: self-hosted and test deployments keep working (R2).
 */
export function validateApiUrl(input: string, raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error(`"${input}" is not a URL (got "${raw}")`);
  }

  const loopback = LOOPBACK_HOSTS.includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Error(
      `"${input}" must be an https:// URL (got "${raw}"). The run's OIDC token is sent to it, and plain http ` +
        'exposes that token in transit. http:// is accepted only for localhost, 127.0.0.1 and [::1].'
    );
  }
  if (url.username || url.password) {
    throw new Error(`"${input}" must not contain credentials (user:password@host)`);
  }
  if (url.search || url.hash) {
    throw new Error(`"${input}" must not contain a query string or a fragment (got "${raw}")`);
  }

  if (!loopback && !KNOWN_HOSTS.includes(url.hostname)) {
    core.warning(
      `"${input}" points at ${url.hostname}, which is not a Zekt host. This run's OIDC token, valid for Zekt for ` +
        'about five minutes, is sent there. Remove the input to use Zekt\'s default.'
    );
  }

  const path = url.pathname.replace(/\/+$/, '');
  return `${url.protocol}//${url.host}${path}`;
}
