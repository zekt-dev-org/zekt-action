import type { Mock } from 'vitest';
// wait: true has two bounds besides the terminal set (KP-ACTION-10): a status the action does not know fails the step
// by name, and the wait stops after wait-timeout-minutes. Without them the poll ran until GitHub's 6-hour job limit,
// on the customer's Actions minutes and on metered status calls.

vi.mock('@actions/core', () => {
  const infos: string[] = [];
  const errors: string[] = [];
  const outputs: Record<string, string> = {};
  const tables: unknown[][] = [];
  const inputValues: Record<string, string> = {};
  const tokenRequests: string[] = [];
  return {
    __infos: infos,
    __errors: errors,
    __outputs: outputs,
    __tables: tables,
    __inputValues: inputValues,
    __tokenRequests: tokenRequests,
    info: (msg: string) => infos.push(msg),
    warning: () => undefined,
    error: (msg: string) => errors.push(msg),
    setOutput: (name: string, value: unknown) => {
      outputs[name] = String(value);
    },
    setSecret: () => undefined,
    getIDToken: async (audience: string) => {
      tokenRequests.push(audience);
      return `fresh-token-${tokenRequests.length}`;
    },
    getInput: (name: string) => inputValues[name] ?? '',
    summary: {
      addHeading: function () {
        return this;
      },
      addTable: function (rows: unknown[]) {
        tables.push(rows);
        return this;
      },
      addRaw: function () {
        return this;
      },
      write: async () => undefined,
    },
  };
});

// The run context comes from the runner's variables (src/context.ts), as in a real job.
process.env.GITHUB_REPOSITORY = 'test-org/test-repo';
process.env.GITHUB_RUN_ID = '123456789';

vi.mock('../src/api-client', () => ({
  submitOrchestration: vi.fn(),
  getOrchestrationStatus: vi.fn(),
}));

import * as coreModule from '@actions/core';
const core = coreModule as unknown as {
  __infos: string[];
  __errors: string[];
  __outputs: Record<string, string>;
  __tables: unknown[][];
  __inputValues: Record<string, string>;
  __tokenRequests: string[];
  getIDToken: (audience: string) => Promise<string>;
};
import * as apiClientModule from '../src/api-client';
const apiClient = apiClientModule as unknown as {
  submitOrchestration: Mock;
  getOrchestrationStatus: Mock;
};

import {
  DEFAULT_WAIT_TIMEOUT_MINUTES,
  parseWaitTimeoutMinutes,
  runOrchestration,
} from '../src/orchestrate';
import { ActionInputs } from '../src/types';
import { getActionInputs } from '../src/utils';
import { VERSION } from '../src/version';

const plan = {
  default_service_owner: 'o',
  services: [{ step_id: 'a', service_slug: 'svc', input: {} }],
};

function inputs(waitTimeoutMinutes?: string, wait = true): ActionInputs {
  return {
    eventType: '',
    payload: JSON.stringify(plan),
    zektApiUrl: 'https://api.example.test',
    orchestrationApiUrl: 'https://orch.example.test',
    shield: false,
    orchestrate: true,
    executionMode: 'sequential',
    wait,
    waitTimeoutMinutes,
  };
}

function status(value: string) {
  return { execution_id: 'exec-1', status: value, steps: [{ step_id: 'a', status: value }] };
}

/** The overview table is the first addTable call; row 0 is the header. */
function overview(): Record<string, string> {
  const rows = (core.__tables[0] as string[][]).slice(1);
  return Object.fromEntries(rows.map(([k, v]) => [k, v]));
}

/** Runs the orchestration under fake timers and lets `ms` of poll time pass. */
async function runFor(ms: number, i: ActionInputs): Promise<unknown> {
  const outcome = runOrchestration(i, 'token').then(
    () => undefined,
    (err: unknown) => err
  );
  await vi.advanceTimersByTimeAsync(ms);
  return outcome;
}

beforeEach(() => {
  core.__infos.length = 0;
  core.__errors.length = 0;
  core.__tables.length = 0;
  core.__tokenRequests.length = 0;
  for (const k of Object.keys(core.__outputs)) delete core.__outputs[k];
  for (const k of Object.keys(core.__inputValues)) delete core.__inputValues[k];
  apiClient.submitOrchestration.mockReset();
  apiClient.getOrchestrationStatus.mockReset();
  apiClient.submitOrchestration.mockResolvedValue({ execution_id: 'exec-1' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('an unknown status', () => {
  it('fails the step with a message naming it, after one poll', async () => {
    apiClient.getOrchestrationStatus.mockResolvedValue(status('paused'));
    await expect(runOrchestration(inputs(), 'token')).rejects.toThrow(/'paused'/);
    expect(apiClient.getOrchestrationStatus).toHaveBeenCalledTimes(1);
  });

  it('writes the job summary first and sets no execution_status', async () => {
    apiClient.getOrchestrationStatus.mockResolvedValue(status('paused'));
    await expect(runOrchestration(inputs(), 'token')).rejects.toThrow();
    expect(core.__tables).toHaveLength(2);
    expect(overview()['Execution Status']).toBe('paused');
    expect(core.__outputs).not.toHaveProperty('execution_status');
    expect(core.__errors.join('\n')).toMatch(/'paused'/);
  });

  it('fails on an unknown status that follows a known one', async () => {
    vi.useFakeTimers();
    apiClient.getOrchestrationStatus
      .mockResolvedValueOnce(status('running'))
      .mockResolvedValue(status('archived'));
    const err = await runFor(60_000, inputs());
    expect(String(err)).toMatch(/'archived'/);
    expect(apiClient.getOrchestrationStatus).toHaveBeenCalledTimes(2);
  });

  it('fails on a missing status rather than polling it', async () => {
    apiClient.getOrchestrationStatus.mockResolvedValue({ execution_id: 'exec-1', steps: [] });
    await expect(runOrchestration(inputs(), 'token')).rejects.toThrow(/'undefined'/);
    expect(apiClient.getOrchestrationStatus).toHaveBeenCalledTimes(1);
  });
});

describe('a non-terminal status', () => {
  it('keeps polling until a terminal status arrives', async () => {
    vi.useFakeTimers();
    apiClient.getOrchestrationStatus
      .mockResolvedValueOnce(status('pending'))
      .mockResolvedValueOnce(status('running'))
      .mockResolvedValue(status('completed'));
    const err = await runFor(120_000, inputs());
    expect(err).toBeUndefined();
    expect(apiClient.getOrchestrationStatus).toHaveBeenCalledTimes(3);
    expect(core.__outputs.execution_status).toBe('completed');
  });
});

describe('wait-timeout-minutes', () => {
  it('stops waiting after the given minutes and fails the step, naming the last status', async () => {
    vi.useFakeTimers();
    apiClient.getOrchestrationStatus.mockResolvedValue(status('running'));
    const err = await runFor(60_000, inputs('1'));
    expect(err).toBeInstanceOf(Error);
    expect(String(err)).toMatch(/after 1 minute\b/);
    expect(String(err)).toMatch(/wait-timeout-minutes/);
    expect(String(err)).toMatch(/'running'/);
    expect(String(err)).toMatch(/not cancelled/);
    // t=0, t=30s and a last one at the deadline.
    expect(apiClient.getOrchestrationStatus).toHaveBeenCalledTimes(3);
    expect(core.__tables).toHaveLength(2);
    expect(core.__outputs).not.toHaveProperty('execution_status');
  });

  it('never sleeps past the deadline when status calls are slow', async () => {
    vi.useFakeTimers();
    // Each status call takes 10 seconds: answers at 10s, 50s and 70s. The sleep after the 50s answer is cut to the
    // 10 seconds left, so the last poll answers at 70s; a full 30-second sleep would push it to 90s.
    apiClient.getOrchestrationStatus.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(status('running')), 10_000))
    );
    const err = await runFor(70_000, inputs('1'));
    expect(String(err)).toMatch(/after 1 minute\b/);
    expect(apiClient.getOrchestrationStatus).toHaveBeenCalledTimes(3);
  });

  it('defaults to a bound below GitHub-hosted runners\' 360-minute job limit', async () => {
    expect(DEFAULT_WAIT_TIMEOUT_MINUTES).toBe(300);
    expect(DEFAULT_WAIT_TIMEOUT_MINUTES).toBeLessThan(360);
    vi.useFakeTimers();
    apiClient.getOrchestrationStatus.mockResolvedValue(status('pending'));
    const err = await runFor(300 * 60_000, inputs());
    expect(String(err)).toMatch(/after 300 minutes/);
  });

  it('is read from the action input', () => {
    core.__inputValues['wait-timeout-minutes'] = '45';
    expect(getActionInputs().waitTimeoutMinutes).toBe('45');
  });

  it.each([
    ['', 300],
    [undefined, 300],
    ['  ', 300],
    ['1', 1],
    ['45', 45],
    [' 90 ', 90],
    ['1440', 1440],
  ])('reads %p as %p minutes', (raw, expected) => {
    expect(parseWaitTimeoutMinutes(raw)).toBe(expected);
  });

  it.each(['0', '-5', '1.5', 'abc', '30m', '1e3'])('refuses %p, naming it', (raw) => {
    expect(() => parseWaitTimeoutMinutes(raw)).toThrow(`(got "${raw}")`);
  });

  it('refuses an invalid value before anything is submitted', async () => {
    await expect(runOrchestration(inputs('soon'), 'token')).rejects.toThrow(/wait-timeout-minutes/);
    expect(apiClient.submitOrchestration).not.toHaveBeenCalled();
  });

  it('is ignored without wait: true, like the other wait settings', async () => {
    await runOrchestration(inputs('soon', false), 'token');
    expect(apiClient.submitOrchestration).toHaveBeenCalledTimes(1);
    expect(apiClient.getOrchestrationStatus).not.toHaveBeenCalled();
  });
});

// A GitHub OIDC token lives about five minutes. Before 3.3.5 the poll held the single token minted before the submit,
// so any execution that took longer failed with Core's 401 "Token expired", leaving the orchestration running in Zekt
// — a production incident on exec-753bb9e1, which spent two minutes waiting for a contended repository.
describe('the OIDC token during a long wait', () => {
  const refused = (): Error =>
    new Error('Failed to get orchestration status (HTTP 401): OIDC token validation failed: Token expired');

  /** The token each status call was given, in order. */
  const tokensUsed = (): string[] =>
    apiClient.getOrchestrationStatus.mock.calls.map((call: unknown[]) => call[1] as string);

  it('keeps the pre-submit token while it is young', async () => {
    apiClient.getOrchestrationStatus.mockResolvedValue(status('completed'));

    await runOrchestration(inputs(), 'token');

    expect(core.__tokenRequests).toHaveLength(0);
    expect(tokensUsed()).toEqual(['token']);
  });

  it('mints a fresh token once the wait outlives it, and polls on without interruption', async () => {
    vi.useFakeTimers();
    // Terminal on the 10th poll, which falls at t=270s — past the 4-minute bound, so the 9th poll re-mints.
    apiClient.getOrchestrationStatus.mockImplementation(async () =>
      apiClient.getOrchestrationStatus.mock.calls.length >= 10 ? status('completed') : status('running')
    );

    const err = await runFor(300_000, inputs('10'));

    expect(err).toBeUndefined();
    expect(core.__tokenRequests).toEqual(['api://zekt']);
    expect(tokensUsed()[0]).toBe('token');
    expect(tokensUsed()[7]).toBe('token');
    expect(tokensUsed()[8]).toBe('fresh-token-1');
    expect(tokensUsed()[9]).toBe('fresh-token-1');
    expect(core.__outputs.execution_status).toBe('completed');
  });

  it('retries a refused call once with a fresh token, rather than failing the run', async () => {
    apiClient.getOrchestrationStatus.mockRejectedValueOnce(refused()).mockResolvedValue(status('completed'));

    await runOrchestration(inputs(), 'token');

    expect(core.__tokenRequests).toEqual(['api://zekt']);
    expect(tokensUsed()).toEqual(['token', 'fresh-token-1']);
    expect(core.__outputs.execution_status).toBe('completed');
  });

  it('fails the step when the fresh token is refused too, without retrying for ever', async () => {
    apiClient.getOrchestrationStatus.mockRejectedValue(refused());

    await expect(runOrchestration(inputs(), 'token')).rejects.toThrow(/HTTP 401/);

    expect(apiClient.getOrchestrationStatus).toHaveBeenCalledTimes(2);
    expect(core.__tokenRequests).toHaveLength(1);
  });

  it('does not mint a token for a failure that is not an authorization one', async () => {
    apiClient.getOrchestrationStatus.mockRejectedValue(
      new Error('Failed to get orchestration status (HTTP 503): upstream unavailable')
    );

    await expect(runOrchestration(inputs(), 'token')).rejects.toThrow(/HTTP 503/);

    expect(apiClient.getOrchestrationStatus).toHaveBeenCalledTimes(1);
    expect(core.__tokenRequests).toHaveLength(0);
  });

  it('says why the run failed when no token can be minted at all', async () => {
    vi.useFakeTimers();
    apiClient.getOrchestrationStatus.mockResolvedValue(status('running'));
    vi.spyOn(core, 'getIDToken').mockRejectedValue(new Error('ACTIONS_ID_TOKEN_REQUEST_URL is not set'));

    const err = await runFor(300_000, inputs('10'));

    expect(String(err)).toMatch(/Could not mint a fresh OIDC token/);
    expect(String(err)).toMatch(/not cancelled/);
  });
});

// spec 188 Phase 3 (Q4: version row only): the summary says which build ran, as the log's first line does.
describe('the version row in the orchestration summary', () => {
  const saved = { repository: process.env.GITHUB_ACTION_REPOSITORY, ref: process.env.GITHUB_ACTION_REF };
  afterEach(() => {
    for (const [key, value] of [
      ['GITHUB_ACTION_REPOSITORY', saved.repository],
      ['GITHUB_ACTION_REF', saved.ref],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('names the version that ran and the ref the caller used, as its last overview row', async () => {
    process.env.GITHUB_ACTION_REPOSITORY = 'zekt-dev-org/zekt-action';
    process.env.GITHUB_ACTION_REF = 'v3';
    await runOrchestration(inputs(undefined, false), 'token');

    expect(overview()['zekt-action']).toBe(`zekt-action ${VERSION} (zekt-dev-org/zekt-action@v3)`);
    const rows = (core.__tables[0] as string[][]).slice(1);
    expect(rows[rows.length - 1][0]).toBe('zekt-action');
  });

  it('says local checkout without the runner variables, and escapes what it prints', async () => {
    delete process.env.GITHUB_ACTION_REPOSITORY;
    delete process.env.GITHUB_ACTION_REF;
    await runOrchestration(inputs(undefined, false), 'token');
    expect(overview()['zekt-action']).toBe(`zekt-action ${VERSION} (local checkout)`);

    core.__tables.length = 0;
    process.env.GITHUB_ACTION_REPOSITORY = 'zekt-dev-org/zekt-action';
    process.env.GITHUB_ACTION_REF = 'v3<img src=x>';
    await runOrchestration(inputs(undefined, false), 'token');
    expect(overview()['zekt-action']).toBe(`zekt-action ${VERSION} (zekt-dev-org/zekt-action@v3&lt;img src=x&gt;)`);
  });
});
