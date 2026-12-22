import type { Mock } from 'vitest';
// The standard (orchestrate: false) path and the Shield key fetch had no tests of their own: they entered the
// coverage report only when the contract tests first loaded src/main.ts and src/shield.ts. These cover the branches
// those two files take — the event path's input and payload errors, the Shield round trip through
// POST /api/shield/keys, and every HTTP status that call turns into a message.

vi.mock('@actions/core', () => {
  const infos: string[] = [];
  const warnings: string[] = [];
  const outputs: Record<string, string> = {};
  const inputValues: Record<string, string> = {};
  const tables: unknown[][] = [];
  return {
    __infos: infos,
    __tables: tables,
    __warnings: warnings,
    __outputs: outputs,
    __inputValues: inputValues,
    info: (msg: string) => infos.push(msg),
    warning: (msg: string) => warnings.push(msg),
    error: () => undefined,
    debug: () => undefined,
    setOutput: (name: string, value: unknown) => {
      outputs[name] = String(value);
    },
    setSecret: () => undefined,
    getInput: (name: string) => inputValues[name] ?? '',
    getIDToken: async () => 'test-oidc-token',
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
process.env.GITHUB_ACTOR = 'test-actor';
process.env.GITHUB_SHA = 'deadbeef';
process.env.GITHUB_REF = 'refs/heads/main';
process.env.GITHUB_WORKFLOW = 'test-workflow';

vi.mock('@actions/http-client', () => {
  const post = vi.fn();
  return {
    __post: post,
    HttpClient: vi.fn().mockImplementation(function () {
      return { post };
    }),
  };
});

// Only sendEvent is replaced: the Shield key request runs on this module's own client and error handling.
vi.mock('../src/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api-client')>()),
  sendEvent: vi.fn(),
}));

vi.mock('../src/orchestrate', () => ({
  runOrchestration: vi.fn(),
}));

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { run } from '../src/main';
import { LOGO } from '../src/banner';
import { VERSION } from '../src/version';
import { getConsumerKeys } from '../src/shield';
import { EventRequest, ShieldEnvelope } from '../src/types';

import * as coreModule from '@actions/core';
const core = coreModule as unknown as {
  __infos: string[];
  __warnings: string[];
  __outputs: Record<string, string>;
  __inputValues: Record<string, string>;
  __tables: unknown[][];
};
import * as httpModule from '@actions/http-client';
const http = httpModule as unknown as { __post: Mock };
import * as apiClientModule from '../src/api-client';
const apiClient = apiClientModule as unknown as { sendEvent: Mock };
import * as orchestrateModule from '../src/orchestrate';
const orchestrate = orchestrateModule as unknown as { runOrchestration: Mock };

/** The one response shape @actions/http-client's post() gives shield.ts. */
function httpResponse(statusCode: number, body: string): unknown {
  return { message: { statusCode }, readBody: async () => body };
}

function spkiPublicKey(): string {
  return crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  }).publicKey;
}

beforeEach(() => {
  core.__infos.length = 0;
  core.__warnings.length = 0;
  for (const key of Object.keys(core.__outputs)) delete core.__outputs[key];
  for (const key of Object.keys(core.__inputValues)) delete core.__inputValues[key];
  core.__tables.length = 0;
  http.__post.mockReset();
  apiClient.sendEvent.mockReset();
  apiClient.sendEvent.mockResolvedValue({ success: true, eventId: 'corr-0001' });
  orchestrate.runOrchestration.mockReset();
  orchestrate.runOrchestration.mockResolvedValue(undefined);
  delete process.env.GITHUB_EVENT_NAME;
  delete process.env.GITHUB_EVENT_PATH;
});

describe('standard event path', () => {
  it('requires event-type outside an orchestration context', async () => {
    await expect(run()).rejects.toThrow(/"event-type" input is required/);
    expect(apiClient.sendEvent).not.toHaveBeenCalled();
  });

  it('fails on a payload that is not JSON, before anything is sent', async () => {
    core.__inputValues['event-type'] = 'deployment';
    core.__inputValues['payload'] = '{not json';

    await expect(run()).rejects.toThrow(/Invalid JSON payload/);
    expect(apiClient.sendEvent).not.toHaveBeenCalled();
  });

  it('hands an orchestration plan to runOrchestration and sends no event', async () => {
    core.__inputValues['orchestrate'] = 'true';
    core.__inputValues['payload'] = '{"services":[]}';

    await run();

    expect(orchestrate.runOrchestration).toHaveBeenCalledTimes(1);
    expect(apiClient.sendEvent).not.toHaveBeenCalled();
  });

  it('sends the payload as it stands when Shield is off', async () => {
    core.__inputValues['event-type'] = 'deployment';
    core.__inputValues['payload'] = '{"version":"1.2.3"}';

    await run();

    const sent = apiClient.sendEvent.mock.calls[0][2] as EventRequest;
    expect(sent.eventType).toBe('deployment');
    expect(sent.repository).toBe('test-org/test-repo');
    expect(sent.payload).toEqual({ version: '1.2.3' });
    expect(core.__outputs['event-id']).toBe('corr-0001');
  });

  it('sends a Shield envelope, not the payload, when Shield is on', async () => {
    core.__inputValues['event-type'] = 'deployment';
    core.__inputValues['payload'] = '{"version":"1.2.3"}';
    core.__inputValues['shield'] = 'true';
    http.__post.mockResolvedValue(
      httpResponse(200, JSON.stringify({ keys: [{ consumerId: 'cust-000003', publicKey: spkiPublicKey() }] }))
    );

    await run();

    const sent = apiClient.sendEvent.mock.calls[0][2] as EventRequest;
    const envelope = sent.payload as ShieldEnvelope;
    expect(envelope.type).toBe('zekt-shield-envelope');
    expect(Object.keys(envelope.recipients)).toEqual(['cust-000003']);
    expect(JSON.stringify(envelope)).not.toContain('1.2.3');
  });

  it('fails with Shield on and no consumer key uploaded, rather than sending plaintext', async () => {
    core.__inputValues['event-type'] = 'deployment';
    core.__inputValues['shield'] = 'true';
    http.__post.mockResolvedValue(httpResponse(200, JSON.stringify({ keys: [] })));

    await expect(run()).rejects.toThrow(/no consumers have uploaded a public key/);
    expect(apiClient.sendEvent).not.toHaveBeenCalled();
  });
});

describe('POST /api/shield/keys', () => {
  const call = (): Promise<unknown> =>
    getConsumerKeys('https://api.example.test', 'test-oidc-token', 'test-org/test-repo');

  it('asks for the repository with the OIDC token as a bearer', async () => {
    const publicKey = spkiPublicKey();
    http.__post.mockResolvedValue(
      httpResponse(200, JSON.stringify({ keys: [{ consumerId: 'cust-000003', publicKey }] }))
    );

    await expect(call()).resolves.toEqual([{ consumerId: 'cust-000003', publicKey }]);

    const [endpoint, body, headers] = http.__post.mock.calls[0];
    expect(endpoint).toBe('https://api.example.test/api/shield/keys');
    expect(JSON.parse(body as string)).toEqual({ repository: 'test-org/test-repo' });
    expect((headers as Record<string, string>)['authorization']).toBe('Bearer test-oidc-token');
  });

  it.each([
    [401, /Authentication failed \(HTTP 401\)/],
    [403, /Authentication failed \(HTTP 403\)/],
    [404, /not enabled for Shield/],
    [500, /Failed to fetch consumer keys \(HTTP 500\)/],
  ])('turns HTTP %i into a message that says what to do', async (statusCode, expected) => {
    http.__post.mockResolvedValue(httpResponse(statusCode as number, 'denied'));

    await expect(call()).rejects.toThrow(expected as RegExp);
  });

  it('tells the caller to grant id-token: write on a 401', async () => {
    http.__post.mockResolvedValue(httpResponse(401, 'denied'));

    await expect(call()).rejects.toThrow(/id-token: write/);
  });

  it('names the response as the problem when it is not JSON', async () => {
    http.__post.mockResolvedValue(httpResponse(200, '<html>gateway</html>'));

    await expect(call()).rejects.toThrow(/Invalid JSON response from Shield API/);
  });

  it('rejects a 200 body with no keys field', async () => {
    http.__post.mockResolvedValue(httpResponse(200, JSON.stringify({ ok: true })));

    await expect(call()).rejects.toThrow(/missing "keys" field/);
  });
});

describe('Shield on an orchestration step-output report', () => {
  function stepRefEvent(): string {
    const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zekt-event-')), 'event.json');
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        client_payload: { _zekt: { orchestration: { executionId: 'exec-abc123', stepId: 'create-sub' } } },
      }),
      'utf-8'
    );
    return filePath;
  }

  /** The warning this suite is about, picked out of anything else @actions/core was told. */
  const shieldWarnings = (): string[] =>
    core.__warnings.filter((w) => /Shield does not cover step outputs/.test(w));

  beforeEach(() => {
    process.env.GITHUB_EVENT_NAME = 'repository_dispatch';
    process.env.GITHUB_EVENT_PATH = stepRefEvent();
    core.__inputValues['shield'] = 'true';
    http.__post.mockResolvedValue(
      httpResponse(200, JSON.stringify({ keys: [{ consumerId: 'cust-000003', publicKey: spkiPublicKey() }] }))
    );
  });

  it('warns that the requester cannot decrypt it, and still reports the step output', async () => {
    delete core.__inputValues['event-type'];

    await run();

    expect(shieldWarnings()).toHaveLength(1);
    expect(shieldWarnings()[0]).toMatch(/reports orchestration step outputs/);
    expect(shieldWarnings()[0]).toMatch(/cannot decrypt/);
    const sent = apiClient.sendEvent.mock.calls[0][2] as EventRequest;
    expect(sent.eventType).toBe('orchestration-step-output');
    expect((sent.payload as ShieldEnvelope).type).toBe('zekt-shield-envelope');
    expect(sent.orchestration_step_ref).toEqual({ execution_id: 'exec-abc123', step_id: 'create-sub' });
  });

  it('does not warn when the step output goes in plaintext', async () => {
    delete core.__inputValues['event-type'];
    delete core.__inputValues['shield'];

    await run();

    expect(shieldWarnings()).toHaveLength(0);
    const sent = apiClient.sendEvent.mock.calls[0][2] as EventRequest;
    expect(sent.payload).toEqual({});
  });

  it('does not warn on a Shield broadcast, which names an event-type', async () => {
    core.__inputValues['event-type'] = 'deployment';

    await run();

    expect(shieldWarnings()).toHaveLength(0);
  });
});

// Spec 188: the logo and the version line are display only. Whether the logo is on must change nothing that is sent.
describe('banner (spec 188)', () => {
  const versionLine = (): string => `zekt-action ${VERSION} (local checkout)`;

  // In CI these tests run in a `run:` step; clear the action variables so the line is the same everywhere.
  beforeEach(() => {
    delete process.env.GITHUB_ACTION_REPOSITORY;
    delete process.env.GITHUB_ACTION_REF;
  });

  it('prints the version line first, on the event path', async () => {
    core.__inputValues['event-type'] = 'deployment';

    await run();

    expect(core.__infos[0]).toBe(versionLine());
  });

  // Phase 3 (Q4: version row only): the job summary says which build ran, as the log's first line does.
  it('names the version that ran as the last row of the event summary, escaped', async () => {
    core.__inputValues['event-type'] = 'deployment';

    await run();

    const rows = (core.__tables[0] as string[][]).slice(1);
    expect(rows[rows.length - 1]).toEqual(['zekt-action', versionLine()]);

    core.__tables.length = 0;
    process.env.GITHUB_ACTION_REPOSITORY = 'zekt-dev-org/zekt-action';
    process.env.GITHUB_ACTION_REF = 'v3<img src=x>';
    await run();
    const tagged = (core.__tables[0] as string[][]).slice(1);
    expect(tagged[tagged.length - 1]).toEqual([
      'zekt-action',
      `zekt-action ${VERSION} (zekt-dev-org/zekt-action@v3&lt;img src=x&gt;)`,
    ]);
  });

  it('prints the version line even when an input then fails the step', async () => {
    await expect(run()).rejects.toThrow(/"event-type" input is required/);

    expect(core.__infos[0]).toBe(versionLine());
  });

  it('prints the logo above the version line, on the orchestration path too', async () => {
    core.__inputValues['orchestrate'] = 'true';
    core.__inputValues['payload'] = '{"services":[]}';
    core.__inputValues['show-logo'] = 'true';

    await run();

    expect(core.__infos.slice(0, LOGO.length + 1)).toEqual([...LOGO, versionLine()]);
  });

  /** Runs the step once with show-logo off and once with it on, and returns what each run handed on. */
  async function bothWays(inputs: Record<string, string>, handedOn: () => unknown[][]): Promise<unknown[][][]> {
    const runs: unknown[][][] = [];
    // The event carries a timestamp; hold the clock still so the two runs can only differ by the logo.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T12:00:00.000Z'));
    try {
      for (const showLogo of ['false', 'true']) {
        for (const key of Object.keys(core.__inputValues)) delete core.__inputValues[key];
        Object.assign(core.__inputValues, inputs, { 'show-logo': showLogo });
        apiClient.sendEvent.mockClear();
        orchestrate.runOrchestration.mockClear();
        http.__post.mockClear();
        await run();
        runs.push(structuredClone(handedOn()));
      }
    } finally {
      vi.useRealTimers();
    }
    return runs;
  }

  it('sends the same event with the logo on and off', async () => {
    const [off, on] = await bothWays(
      { 'event-type': 'deployment', payload: '{"version":"1.2.3"}' },
      () => apiClient.sendEvent.mock.calls
    );
    expect(off).toHaveLength(1);
    expect(on).toEqual(off);
  });

  it('asks for the same Shield keys with the logo on and off', async () => {
    http.__post.mockResolvedValue(
      httpResponse(200, JSON.stringify({ keys: [{ consumerId: 'cust-000003', publicKey: spkiPublicKey() }] }))
    );
    const [off, on] = await bothWays(
      { 'event-type': 'deployment', payload: '{"version":"1.2.3"}', shield: 'true' },
      () => http.__post.mock.calls
    );
    expect(off).toHaveLength(1);
    expect(on).toEqual(off);
  });

  it('hands the same inputs to the orchestration with the logo on and off', async () => {
    const [off, on] = await bothWays(
      { orchestrate: 'true', payload: '{"services":[]}' },
      () => orchestrate.runOrchestration.mock.calls
    );
    expect(off).toHaveLength(1);
    expect(on).toEqual(off);
  });
});
