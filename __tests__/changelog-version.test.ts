// The first released heading in CHANGELOG.md must be the version package.json declares, so a release cannot ship
// with a changelog that describes the one before it (spec 187 Phase 0).

import * as fs from 'fs';
import * as path from 'path';

const repoRoot = path.join(__dirname, '..');
const read = (file: string): string => fs.readFileSync(path.join(repoRoot, file), 'utf-8');

describe('CHANGELOG.md', () => {
  it('opens its released entries with the version package.json declares', () => {
    const { version } = JSON.parse(read('package.json')) as { version: string };
    const first = read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m);
    expect(first?.[1]).toBe(version);
  });
});
