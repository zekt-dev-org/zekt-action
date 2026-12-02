// wait: true has two bounds besides the terminal set (KP-ACTION-10): a status the action does not know fails the step
// by name, and the wait stops after wait-timeout-minutes. Without them the poll ran until GitHub's 6-hour job limit,
// on the customer's Actions minutes and on metered status calls.

jest.mock('@actions/core', () => {
  const infos: string[] = [];
  const errors: string[] = [];
  const outputs: Record<string, string> = {};
  const tables: unknown[][] = [];
  const inputValues: Record<string, string> = {};
  return {
    __infos: infos,
    __errors: errors,
    __outputs: outputs,
    __tables: tables,
    __inputValues: inputValues,
    info: (msg: string) => infos.push(msg),
    warning: () => undefined,
    error: (msg: string) => errors.push(msg),
    setOutput: (name: string, value: unknown) => {
      outputs[name] = String(value);
    },
    setSecret: () => undefined,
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

jest.mock('@actions/github', () => ({
  context: {
    runId: 123456789,
    repo: { owner: 'test-org', repo: 'test-repo' },
  },
}));

jest.mock('../src/api-client', () => ({
  submitOrchestration: jest.fn(),
  getOrchestrationStatus: jest.fn(),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('@actions/core') as {
  __infos: string[];
  __errors: string[];
  __outputs: Record<string, string>;
  __tables: unknown[][];
  __inputValues: Record<string, string>;
};
// eslint-disable-next-line @typescript-eslint/no-var-requires
const apiClient = require('../src/api-client') as {
  submitOrchestration: jest.Mock;
  getOrchestrationStatus: jest.Mock;
};

import {
  DEFAULT_WAIT_TIMEOUT_MINUTES,
  parseWaitTimeoutMinutes,
  runOrchestration,
} from '../src/orchestrate';
import { ActionInputs } from '../src/types';
import { getActionInputs } from '../src/utils';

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
  await jest.advanceTimersByTimeAsync(ms);
  return outcome;
}

beforeEach(() => {
  core.__infos.length = 0;
  core.__errors.length = 0;
  core.__tables.length = 0;
  for (const k of Object.keys(core.__outputs)) delete core.__outputs[k];
  for (const k of Object.keys(core.__inputValues)) delete core.__inputValues[k];
  apiClient.submitOrchestration.mockReset();
  apiClient.getOrchestrationStatus.mockReset();
  apiClient.submitOrchestration.mockResolvedValue({ execution_id: 'exec-1' });
});

afterEach(() => {
  jest.useRealTimers();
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
    jest.useFakeTimers();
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
    jest.useFakeTimers();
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
    jest.useFakeTimers();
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
    jest.useFakeTimers();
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
    jest.useFakeTimers();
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
