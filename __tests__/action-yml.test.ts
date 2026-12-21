// GitHub evaluates `${{ … }}` anywhere in action.yml, descriptions included, and refuses to load the action when one
// is not a valid expression. 3.6.0 and 3.7.0 shipped a description containing the literal text `${{ }}`, and every run
// of the action failed with "An expression was expected" before it started. This keeps action.yml free of `${{`.

import * as fs from 'fs';
import * as path from 'path';

describe('action.yml', () => {
  it('contains no ${{, which GitHub would try to evaluate', () => {
    const yml = fs.readFileSync(path.join(__dirname, '..', 'action.yml'), 'utf-8');
    const lines = yml.split(/\r?\n/).flatMap((line, i) => (line.includes('${{') ? [`${i + 1}: ${line.trim()}`] : []));
    expect(lines).toEqual([]);
  });

  // GitHub Marketplace refuses a longer description when the owner publishes a release, after the tag exists.
  it('has a description short enough for GitHub Marketplace', () => {
    const yml = fs.readFileSync(path.join(__dirname, '..', 'action.yml'), 'utf-8');
    const description = /^description: '(.*)'$/m.exec(yml)?.[1] ?? '';
    expect(description).not.toBe('');
    expect(description.length).toBeLessThan(125);
  });
});
