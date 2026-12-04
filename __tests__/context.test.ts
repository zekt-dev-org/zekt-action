// src/context.ts replaced @actions/github's context (spec 187 Phase 5). The request body Core receives must not change
// (A5.1): Core refuses a body `repository` other than the token's claim, and a `workflow_run_id` other than the token's
// run. These are the values @actions/github derived from the same variables.

import { getRunContext } from '../src/context';

const env = {
  GITHUB_REPOSITORY: 'test-org/test-repo',
  GITHUB_RUN_ID: '123456789',
  GITHUB_ACTOR: 'octocat',
  GITHUB_SHA: 'deadbeef',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_WORKFLOW: 'Deploy',
  GITHUB_WORKFLOW_REF: 'test-org/test-repo/.github/workflows/deploy.yml@refs/heads/main',
};

describe('getRunContext', () => {
  it('reads every field from the runner variables, as @actions/github did', () => {
    expect(getRunContext(env)).toEqual({
      repository: 'test-org/test-repo',
      owner: 'test-org',
      repo: 'test-repo',
      runId: 123456789,
      actor: 'octocat',
      sha: 'deadbeef',
      ref: 'refs/heads/main',
      workflow: 'Deploy',
    });
  });

  it('keeps the repository exactly as GITHUB_REPOSITORY spells it (Core compares it with the token claim)', () => {
    expect(getRunContext({ ...env, GITHUB_REPOSITORY: 'Test-Org/Test.Repo' }).repository).toBe('Test-Org/Test.Repo');
  });

  it('defaults to process.env', () => {
    const saved = process.env.GITHUB_REPOSITORY;
    process.env.GITHUB_REPOSITORY = 'a/b';
    try {
      expect(getRunContext().repository).toBe('a/b');
    } finally {
      process.env.GITHUB_REPOSITORY = saved;
    }
  });

  it.each(['', 'just-owner', 'a/b/c', '/repo', 'owner/'])('refuses GITHUB_REPOSITORY "%s" by name', (value) => {
    expect(() => getRunContext({ ...env, GITHUB_REPOSITORY: value })).toThrow(/GITHUB_REPOSITORY must be "owner\/repo"/);
  });

  it('refuses a missing GITHUB_REPOSITORY', () => {
    const { GITHUB_REPOSITORY: _omitted, ...rest } = env;
    void _omitted;
    expect(() => getRunContext(rest)).toThrow(/GITHUB_REPOSITORY/);
  });

  it('reads an unset optional variable as empty (and an unset run id as NaN), as @actions/github did', () => {
    const ctx = getRunContext({ GITHUB_REPOSITORY: 'a/b' });
    expect(ctx).toMatchObject({ repository: 'a/b', actor: '', sha: '', ref: '', workflow: '' });
    expect(Number.isNaN(ctx.runId)).toBe(true);
  });
});
