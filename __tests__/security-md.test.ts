// SECURITY.md once described a pre-commit hook, a redaction function, a source file and a test suite that did not
// exist (spec 187, SEC-6). Every repository path it names in backticks must exist, so it cannot drift that way again.

import * as fs from 'fs';
import * as path from 'path';

const repoRoot = path.join(__dirname, '..');
const securityMd = fs.readFileSync(path.join(repoRoot, 'SECURITY.md'), 'utf-8');

const PATH_RE = /`((?:src|__tests__|dist|\.github|docs|specs)\/[^`\s]+)`/g;
const named = [...new Set([...securityMd.matchAll(PATH_RE)].map((m) => m[1]))];

describe('SECURITY.md', () => {
  it('names repository paths at all (so this test means something)', () => {
    expect(named.length).toBeGreaterThan(0);
  });

  it.each(named)('names %s, which exists', (file) => {
    expect(fs.existsSync(path.join(repoRoot, file))).toBe(true);
  });

  it('names the published contact and GitHub private reporting, and promises no response time', () => {
    expect(securityMd).toContain('mailto:hello@zekt.dev');
    expect(securityMd).toContain('https://www.zekt.dev/.well-known/security.txt');
    expect(securityMd).toMatch(/private vulnerability reporting/i);
    expect(securityMd).not.toMatch(/within \d+ (hours|days|business days)/i);
  });
});
