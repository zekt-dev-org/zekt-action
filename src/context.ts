/**
 * The run's context, read from the variables the runner sets for every job.
 *
 * This replaces `@actions/github`'s `context`, which the action used for these six values only: dropping the package
 * removes octokit and a second undici copy from the bundle (spec 187 Phase 5). The values are the ones
 * `@actions/github` derived from the same variables, so the request body Core receives is unchanged (A5.1): Core
 * requires its `repository` to equal the OIDC token's `repository` claim, and submit's `workflow_run_id` to equal the
 * token's `run_id`.
 *
 * If a keys request ever sends `workflowPath`, derive it from `GITHUB_WORKFLOW_REF`, never from `workflow` (the
 * display name): Core refuses a path other than the token's `workflow_ref` (KP-SHIELD-04).
 */
export interface RunContext {
  /** `owner/repo`, as `GITHUB_REPOSITORY`. */
  repository: string;
  owner: string;
  repo: string;
  /** `GITHUB_RUN_ID` as a number. */
  runId: number;
  actor: string;
  sha: string;
  ref: string;
  /** The workflow's display name, `GITHUB_WORKFLOW`. */
  workflow: string;
}

export function getRunContext(env: NodeJS.ProcessEnv = process.env): RunContext {
  const repository = env.GITHUB_REPOSITORY ?? '';
  const [owner, repo, ...rest] = repository.split('/');
  if (!owner || !repo || rest.length > 0) {
    throw new Error(
      `GITHUB_REPOSITORY must be "owner/repo" (got "${repository}"). zekt-action runs only inside a GitHub Actions job.`
    );
  }
  return {
    repository: `${owner}/${repo}`,
    owner,
    repo,
    runId: parseInt(env.GITHUB_RUN_ID ?? '', 10),
    actor: env.GITHUB_ACTOR ?? '',
    sha: env.GITHUB_SHA ?? '',
    ref: env.GITHUB_REF ?? '',
    workflow: env.GITHUB_WORKFLOW ?? '',
  };
}
