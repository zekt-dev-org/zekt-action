// The version lives in three places that must agree: package.json, and the HttpClient user agent in src/api-client.ts
// and src/shield.ts. Releases 3.0.0 through 3.3.2 bumped package.json and api-client.ts and left shield.ts at
// 2.0.2, so every POST /api/shield/keys reported a two-year-old client. Nothing failed, because nothing checked.
//
// This reads the two files as text rather than importing them: src/api-client.ts is mocked out of every other suite,
// and loading it here only to read one string would add the whole module to the coverage denominator.

import * as fs from 'fs';
import * as path from 'path';

const repoRoot = path.join(__dirname, '..');

const read = (file: string): string => fs.readFileSync(path.join(repoRoot, file), 'utf-8');

const { version } = JSON.parse(read('package.json')) as { version: string };

describe('user agent', () => {
  it('is the version package.json declares', () => {
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it.each(['src/api-client.ts', 'src/shield.ts'])('%s sends it, and no other version', (file) => {
    const source = read(file);
    const sent = [...source.matchAll(/new HttpClient\('zekt-action\/([^']+)'\)/g)].map((m) => m[1]);

    expect(sent.length).toBeGreaterThan(0);
    expect([...new Set(sent)]).toEqual([version]);
  });
});
