// spec 187 Phase 3 (SEC-4): the API URL inputs decide where the run's OIDC token goes. Plain http to a non-loopback
// host, credentials, a query or a fragment are refused by name; a host that is not Zekt's runs with a warning. The
// known hosts and the defaults are pinned to Core's contract fixture, copied byte for byte (A3.2, A6.2).

vi.mock('@actions/core', () => {
  const warnings: string[] = [];
  const inputs: Record<string, string> = {};
  return {
    __warnings: warnings,
    __inputs: inputs,
    warning: (msg: string) => warnings.push(msg),
    getInput: (name: string) => inputs[name] ?? '',
  };
});

import * as fs from 'fs';
import * as path from 'path';
import * as coreModule from '@actions/core';
import {
  DEFAULT_ORCHESTRATION_API_URL,
  DEFAULT_ZEKT_API_URL,
  KNOWN_HOSTS,
  validateApiUrl,
} from '../src/hosts';
import { getActionInputs } from '../src/utils';

const core = coreModule as unknown as { __warnings: string[]; __inputs: Record<string, string> };

const repoRoot = path.join(__dirname, '..');
const read = (file: string): string => fs.readFileSync(path.join(repoRoot, file), 'utf-8').replace(/\r\n/g, '\n');

interface EndpointsFixture {
  releases: { from: string; hosts: Record<'zekt-api-url' | 'orchestration-api-url', string> }[];
  knownHosts: string[];
}
const fixture = JSON.parse(read('__tests__/fixtures/zekt-action-endpoints.json')) as EndpointsFixture;
const { version } = JSON.parse(read('package.json')) as { version: string };

/** Numeric comparison of MAJOR.MINOR.PATCH: never compare versions as strings (spec 187 § 3). */
function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

/** The fixture entry that covers this version: the highest `from` <= it (A6.2, as amended by Core). */
function entryFor(v: string): EndpointsFixture['releases'][number] {
  const covering = fixture.releases.filter((r) => compareVersions(r.from, v) <= 0);
  covering.sort((x, y) => compareVersions(x.from, y.from));
  const entry = covering[covering.length - 1];
  if (!entry) throw new Error(`no releases entry covers ${v}`);
  return entry;
}

beforeEach(() => {
  core.__warnings.length = 0;
  for (const key of Object.keys(core.__inputs)) delete core.__inputs[key];
});

describe('compareVersions and entryFor (the helpers themselves)', () => {
  it('compares numerically, so 3.10.0 is after 3.9.0', () => {
    expect(compareVersions('3.10.0', '3.9.0')).toBeGreaterThan(0);
    expect(compareVersions('3.7.0', '3.7.0')).toBe(0);
  });

  it('picks the entry whose from is the highest one not after the version', () => {
    expect(entryFor('3.6.99').from).toBe('3.0.4');
    expect(entryFor('3.7.0').from).toBe('3.7.0');
    expect(entryFor('3.10.0').from).toBe('3.7.0');
  });
});

describe('pinned to Core\'s endpoint fixture', () => {
  it('KNOWN_HOSTS is exactly the fixture\'s knownHosts', () => {
    expect([...KNOWN_HOSTS].sort()).toEqual([...fixture.knownHosts].sort());
  });

  it('the defaults are the releases entry covering this version', () => {
    const entry = entryFor(version);
    expect(DEFAULT_ZEKT_API_URL).toBe(entry.hosts['zekt-api-url']);
    expect(DEFAULT_ORCHESTRATION_API_URL).toBe(entry.hosts['orchestration-api-url']);
  });

  it('action.yml declares the same defaults', () => {
    const yml = read('action.yml');
    const defaultOf = (input: string): string | undefined =>
      yml.match(new RegExp(`\\n  ${input}:\\n(?:    .*\\n)*?    default: '([^']*)'`))?.[1];
    expect(defaultOf('zekt-api-url')).toBe(DEFAULT_ZEKT_API_URL);
    expect(defaultOf('orchestration-api-url')).toBe(DEFAULT_ORCHESTRATION_API_URL);
  });

  it('every default is a known host', () => {
    for (const url of [DEFAULT_ZEKT_API_URL, DEFAULT_ORCHESTRATION_API_URL]) {
      expect(KNOWN_HOSTS).toContain(new URL(url).hostname);
    }
  });
});

describe('validateApiUrl', () => {
  it.each(KNOWN_HOSTS)('accepts https://%s without a warning', (host) => {
    expect(validateApiUrl('zekt-api-url', `https://${host}`)).toBe(`https://${host}`);
    expect(core.__warnings).toEqual([]);
  });

  it.each(['http://localhost:7071', 'http://127.0.0.1:7071', 'http://[::1]:7071'])(
    'accepts plain http to loopback (%s), without a warning',
    (url) => {
      expect(validateApiUrl('zekt-api-url', url)).toBe(url);
      expect(core.__warnings).toEqual([]);
    }
  );

  it.each(['http://www.zekt.dev', 'http://example.com', 'http://fxdevzektapp.azurewebsites.net'])(
    'refuses plain http to %s, naming the input',
    (url) => {
      expect(() => validateApiUrl('zekt-api-url', url)).toThrow(/"zekt-api-url" must be an https:\/\/ URL/);
    }
  );

  it.each(['ftp://www.zekt.dev', 'file:///etc/passwd', 'javascript:alert(1)'])('refuses the scheme of %s', (url) => {
    expect(() => validateApiUrl('orchestration-api-url', url)).toThrow(/"orchestration-api-url" must be an https/);
  });

  it.each(['not a url', 'www.zekt.dev', ''])('refuses "%s" as not a URL', (raw) => {
    expect(() => validateApiUrl('zekt-api-url', raw)).toThrow(/"zekt-api-url" is not a URL/);
  });

  it('refuses credentials', () => {
    expect(() => validateApiUrl('zekt-api-url', 'https://user:pass@www.zekt.dev')).toThrow(/credentials/);
  });

  it.each(['https://www.zekt.dev/?x=1', 'https://www.zekt.dev/#frag'])('refuses a query or fragment: %s', (url) => {
    expect(() => validateApiUrl('zekt-api-url', url)).toThrow(/query string or a fragment/);
  });

  it.each([
    ['https://www.zekt.dev/', 'https://www.zekt.dev'],
    ['https://www.zekt.dev//', 'https://www.zekt.dev'],
    ['  https://api.zekt.dev  ', 'https://api.zekt.dev'],
    ['https://WWW.Zekt.Dev', 'https://www.zekt.dev'],
    ['https://api.zekt.dev/base/', 'https://api.zekt.dev/base'],
    ['https://api.zekt.dev:443', 'https://api.zekt.dev'],
  ])('normalises %s to %s', (raw, normalised) => {
    expect(validateApiUrl('zekt-api-url', raw)).toBe(normalised);
  });

  it('runs a host that is not Zekt\'s, with one warning naming the input and the host', () => {
    expect(validateApiUrl('zekt-api-url', 'https://zekt.example.com')).toBe('https://zekt.example.com');
    expect(core.__warnings).toHaveLength(1);
    expect(core.__warnings[0]).toMatch(/"zekt-api-url" points at zekt\.example\.com, which is not a Zekt host/);
    expect(core.__warnings[0]).toMatch(/OIDC token/);
  });
});

describe('getActionInputs', () => {
  it('uses the defaults when the inputs are unset', () => {
    const inputs = getActionInputs();
    expect(inputs.zektApiUrl).toBe(DEFAULT_ZEKT_API_URL);
    expect(inputs.orchestrationApiUrl).toBe(DEFAULT_ORCHESTRATION_API_URL);
    expect(core.__warnings).toEqual([]);
  });

  it('normalises a set input', () => {
    core.__inputs['zekt-api-url'] = 'https://api.zekt.dev/';
    expect(getActionInputs().zektApiUrl).toBe('https://api.zekt.dev');
  });

  it('refuses an insecure input before anything is sent', () => {
    core.__inputs['orchestration-api-url'] = 'http://www.zekt.dev';
    expect(() => getActionInputs()).toThrow(/"orchestration-api-url" must be an https:\/\/ URL/);
  });
});
