// Spec 188 Phases 1 and 2: the version line every run prints first, and the logo `show-logo: 'true'` prints above it.
// Both are display only; the run-level checks that nothing sent changes are in standard-path-and-shield-keys.test.ts.

vi.mock('@actions/core', () => {
  const infos: string[] = [];
  const inputValues: Record<string, string> = {};
  return {
    __infos: infos,
    __inputValues: inputValues,
    info: (msg: string) => infos.push(msg),
    getInput: (name: string) => inputValues[name] ?? '',
  };
});

import { LOGO, printBanner, versionLine } from '../src/banner';
import { VERSION } from '../src/version';

import * as coreModule from '@actions/core';
const core = coreModule as unknown as { __infos: string[]; __inputValues: Record<string, string> };

const tagged = { GITHUB_ACTION_REPOSITORY: 'zekt-dev-org/zekt-action', GITHUB_ACTION_REF: 'v3' };

beforeEach(() => {
  core.__infos.length = 0;
  for (const key of Object.keys(core.__inputValues)) delete core.__inputValues[key];
});

describe('versionLine', () => {
  it('names the build that ran and the ref the caller wrote', () => {
    expect(versionLine(tagged)).toBe(`zekt-action ${VERSION} (zekt-dev-org/zekt-action@v3)`);
  });

  it.each(['v3.8.0', 'main', '0123456789abcdef0123456789abcdef01234567'])('keeps the ref %s as written', (ref) => {
    expect(versionLine({ ...tagged, GITHUB_ACTION_REF: ref })).toBe(
      `zekt-action ${VERSION} (zekt-dev-org/zekt-action@${ref})`
    );
  });

  it('says "local checkout" when the runner sets neither variable (uses: ./)', () => {
    expect(versionLine({})).toBe(`zekt-action ${VERSION} (local checkout)`);
  });

  it('says "local checkout" when the repository is set and the ref is empty', () => {
    expect(versionLine({ GITHUB_ACTION_REPOSITORY: 'zekt-dev-org/zekt-action', GITHUB_ACTION_REF: '' })).toBe(
      `zekt-action ${VERSION} (local checkout)`
    );
  });

  it('says "local checkout" when the ref is set and the repository is empty', () => {
    expect(versionLine({ GITHUB_ACTION_REF: 'v3' })).toBe(`zekt-action ${VERSION} (local checkout)`);
  });

  it('cannot be split into a second log line (R188-1)', () => {
    const line = versionLine({ ...tagged, GITHUB_ACTION_REF: 'v3\n::set-output name=x::y' });
    expect(line).not.toMatch(/[\r\n]/);
    expect(line.startsWith('zekt-action ')).toBe(true);
  });

  it('defaults to process.env', () => {
    const saved = { repo: process.env.GITHUB_ACTION_REPOSITORY, ref: process.env.GITHUB_ACTION_REF };
    process.env.GITHUB_ACTION_REPOSITORY = 'a/b';
    process.env.GITHUB_ACTION_REF = 'v9';
    try {
      expect(versionLine()).toBe(`zekt-action ${VERSION} (a/b@v9)`);
    } finally {
      for (const [name, value] of [
        ['GITHUB_ACTION_REPOSITORY', saved.repo],
        ['GITHUB_ACTION_REF', saved.ref],
      ] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});

describe('LOGO', () => {
  it.each(LOGO.map((line, i) => [i, line]))('line %i is printable 7-bit ASCII', (_i, line) => {
    expect(line).toMatch(/^[\x20-\x7E]*$/);
  });

  it('is at most 60 columns wide and 8 lines high, with no blank or padded line', () => {
    expect(LOGO.length).toBeGreaterThan(0);
    expect(LOGO.length).toBeLessThanOrEqual(8);
    for (const line of LOGO) {
      expect(line.length).toBeLessThanOrEqual(60);
      expect(line.trim()).not.toBe('');
      expect(line).toBe(line.trimEnd());
    }
  });

  it('has no line the runner would read as a workflow command (R188-1)', () => {
    for (const line of LOGO) expect(line.trimStart().startsWith('::')).toBe(false);
  });
});

describe('printBanner', () => {
  it('prints only the version line when show-logo is not set', () => {
    printBanner(tagged);
    expect(core.__infos).toEqual([versionLine(tagged)]);
  });

  it.each(['false', 'TRUE', 'yes', '1'])('prints no logo for show-logo "%s"', (value) => {
    core.__inputValues['show-logo'] = value;
    printBanner(tagged);
    expect(core.__infos).toEqual([versionLine(tagged)]);
  });

  it('prints every logo line, then the version line, for show-logo "true"', () => {
    core.__inputValues['show-logo'] = 'true';
    printBanner(tagged);
    expect(core.__infos).toEqual([...LOGO, versionLine(tagged)]);
  });
});
