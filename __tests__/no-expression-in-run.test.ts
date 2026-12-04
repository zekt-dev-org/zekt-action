// A `${{ … }}` expression inside a `run:` script is pasted into the shell before it runs, so a value from another
// repository (a step output, a client_payload field) can execute as code in the caller's job. The README once taught
// exactly that (spec 187 SEC-2). This guard keeps every `run:` in the README's YAML examples and in this repository's
// workflows free of expressions; values reach scripts through `env:` instead. Core has the same guard for its pages.

import * as fs from 'fs';
import * as path from 'path';

const repoRoot = path.join(__dirname, '..');

/** Lines of `run:` scripts that contain `${{`, as "line: text". Indentation decides where a block scalar ends. */
export function expressionsInRun(yaml: string): string[] {
  const found: string[] = [];
  const lines = yaml.replace(/\r\n/g, '\n').split('\n');
  let runIndent = -1;
  lines.forEach((line, i) => {
    const start = line.match(/^(\s*)(?:- )?run:\s*(.*)$/);
    if (start) {
      runIndent = start[1].length;
      if (start[2].includes('${{')) found.push(`${i + 1}: ${line.trim()}`);
      return;
    }
    if (runIndent < 0) return;
    const indent = line.match(/^(\s*)/)![1].length;
    if (line.trim() !== '' && indent <= runIndent) {
      runIndent = -1;
      return;
    }
    if (line.includes('${{')) found.push(`${i + 1}: ${line.trim()}`);
  });
  return found;
}

describe('expressionsInRun (the scanner itself)', () => {
  it('finds an expression in a one-line and in a block run', () => {
    expect(expressionsInRun('- run: echo ${{ x }}')).toHaveLength(1);
    expect(expressionsInRun('- run: |\n    echo ok\n    echo ${{ x }}\n- uses: a')).toHaveLength(1);
  });

  it('ignores env: and with:, and stops at the end of the block', () => {
    const yaml = '- env:\n    A: ${{ x }}\n  run: |\n    echo "$A"\n- with:\n    b: ${{ y }}';
    expect(expressionsInRun(yaml)).toEqual([]);
  });
});

describe('no ${{ }} inside run:', () => {
  it('in the README YAML examples', () => {
    const readme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf-8').replace(/\r\n/g, '\n');
    const blocks = [...readme.matchAll(/```ya?ml\n([\s\S]*?)```/g)].map((m) => m[1]);
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.flatMap(expressionsInRun)).toEqual([]);
  });

  it.each(fs.readdirSync(path.join(repoRoot, '.github', 'workflows')))('in .github/workflows/%s', (file) => {
    const yaml = fs.readFileSync(path.join(repoRoot, '.github', 'workflows', file), 'utf-8');
    expect(expressionsInRun(yaml)).toEqual([]);
  });
});
