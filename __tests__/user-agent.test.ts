// The version lives in package.json and in src/version.ts, which the one HTTP client (src/api-client.ts, makeClient)
// takes its user agent from.
// Releases 3.0.0 through 3.3.2 bumped package.json and api-client.ts and left shield.ts at 2.0.2, so every
// POST /api/shield/keys reported a two-year-old client. Since spec 187 Phase 0 the user agent has one source, and
// these tests keep it that way.
//
// This reads the files as text rather than importing them: src/api-client.ts is mocked out of every other suite,
// and loading it here only to read one string would add the whole module to the coverage denominator.

import * as fs from 'fs';
import * as path from 'path';

const repoRoot = path.join(__dirname, '..');

const read = (file: string): string => fs.readFileSync(path.join(repoRoot, file), 'utf-8');

const { version } = JSON.parse(read('package.json')) as { version: string };

/**
 * Spec 187 § 3: MAJOR.MINOR.PATCH; MAJOR 1 or more, MINOR and PATCH 0-99; no leading zeros anywhere.
 * The same pattern guards release.yml and create-release.ps1.
 */
const VERSION_RE = /^[1-9][0-9]*\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)$/;

describe('version scheme', () => {
  it.each(['3.3.6', '3.10.0', '3.4.12', '3.99.99', '4.0.0', '10.0.0'])('accepts %s', (v) => {
    expect(v).toMatch(VERSION_RE);
  });

  it.each(['3.04.0', '3.4.00', '3.100.0', '3.4.100', '03.4.0', '3.4', 'v3.4.0', '.0.1', '3.4.0-rc1'])(
    'refuses %s',
    (v) => {
      expect(v).not.toMatch(VERSION_RE);
    }
  );

  it('package.json follows it', () => {
    expect(version).toMatch(VERSION_RE);
  });

  it('release.yml and create-release.ps1 use the same pattern', () => {
    const pattern = '^[1-9][0-9]*\\.(0|[1-9][0-9]?)\\.(0|[1-9][0-9]?)$';
    expect(read('.github/workflows/release.yml')).toContain(pattern.replace('^', '^v'));
    expect(read('create-release.ps1')).toContain(pattern.replace('^', '^v'));
  });
});

describe('user agent', () => {
  it('src/version.ts declares the version package.json declares', () => {
    const declared = [...read('src/version.ts').matchAll(/export const VERSION = '([^']+)';/g)].map((m) => m[1]);
    expect(declared).toEqual([version]);
  });

  it('src/api-client.ts sends USER_AGENT', () => {
    expect(read('src/api-client.ts')).toMatch(/new HttpClient\(USER_AGENT\)/);
  });

  const sources = fs.readdirSync(path.join(repoRoot, 'src')).map((file) => `src/${file}`);

  it.each(sources)('%s builds no HTTP client of its own and spells no version', (file) => {
    const source = read(file);
    expect([...source.matchAll(/new HttpClient\(/g)]).toHaveLength(file === 'src/api-client.ts' ? 1 : 0);
    expect(source).not.toMatch(/zekt-action\/\d/);
  });
});
