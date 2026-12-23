// Spec 187 Phase 7c. One envelope goes to every recipient, so version 2 is sent only when all of them declared it: a
// consumer that gets a version it cannot read loses the event without anyone noticing. These run the whole action.

import type { Mock } from 'vitest';

vi.mock('@actions/core', () => {
  const lines: string[] = [];
  const inputValues: Record<string, string> = {};
  const summary = { addHeading: () => summary, addTable: () => summary, addRaw: () => summary, write: async () => summary };
  const log = (msg: string) => lines.push(msg);
  return {
    __lines: lines,
    __inputValues: inputValues,
    info: log,
    warning: log,
    error: log,
    debug: log,
    setOutput: () => undefined,
    setSecret: () => undefined,
    getInput: (name: string) => inputValues[name] ?? '',
    getIDToken: async () => 'test-oidc-token',
    summary,
  };
});

vi.mock('@actions/http-client', () => {
  const post = vi.fn();
  return {
    __post: post,
    HttpClient: vi.fn().mockImplementation(function () {
      return { post };
    }),
  };
});

vi.mock('../src/orchestrate', () => ({ runOrchestration: vi.fn() }));

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as coreModule from '@actions/core';
import * as httpModule from '@actions/http-client';

import { run } from '../src/main';
import { EventRequest, ShieldEnvelopeV2 } from '../src/types';

const core = coreModule as unknown as { __lines: string[]; __inputValues: Record<string, string> };
const http = httpModule as unknown as { __post: Mock };

process.env.GITHUB_REPOSITORY = 'test-org/test-repo';
process.env.GITHUB_RUN_ID = '47355724859';

const { publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

/** One consumer key as Zekt serves it; without `envelopeVersions` when none is given. */
const key = (consumerId: string, ...envelopeVersions: unknown[]) => ({
  consumerId,
  publicKey,
  ...(envelopeVersions.length > 0 && { envelopeVersions: envelopeVersions[0] }),
});
const V1 = key('cust-000001', [1]);
const V2 = key('cust-000002', [1, 2]);

/** One run of the action with these keys served by Zekt; answers the event it posted, if any. */
async function send(keys: unknown[], inputs: Record<string, string> = {}) {
  Object.assign(core.__inputValues, { 'event-type': 'Release-Published', shield: 'true', payload: '{"secret":"s3cr3t"}' }, inputs);
  http.__post.mockImplementation(async (url: string) => ({
    message: { statusCode: 200 },
    readBody: async () => JSON.stringify(url.endsWith('/api/shield/keys') ? { keys } : { success: true, eventId: 'corr-1' }),
  }));
  const error = await run().then(
    () => undefined,
    (e: Error) => e
  );
  const posted = http.__post.mock.calls.filter(([url]) => String(url).endsWith('/api/events/receive'));
  expect(posted.length).toBeLessThanOrEqual(1);
  const event = posted.length > 0 ? (JSON.parse(posted[0][1] as string) as EventRequest) : undefined;
  return { error, event, envelope: event?.payload as ShieldEnvelopeV2 | undefined };
}

const versionLines = (): string[] => core.__lines.filter((line) => line.includes('Shield envelope version:'));
const boundTo = (envelope: ShieldEnvelopeV2 | undefined): unknown =>
  JSON.parse(Buffer.from(envelope!.aad, 'base64').toString('utf-8'));

beforeEach(() => {
  core.__lines.length = 0;
  for (const name of Object.keys(core.__inputValues)) delete core.__inputValues[name];
  http.__post.mockReset();
  delete process.env.GITHUB_EVENT_NAME;
  delete process.env.GITHUB_EVENT_PATH;
});

describe('shield-envelope-version: auto', () => {
  it.each([['unset', {}], ['auto', { 'shield-envelope-version': 'auto' }]])(
    '%s: sends version 2 when every recipient declared it, and says so',
    async (_name, inputs) => {
      const { envelope } = await send([V2, key('cust-000003', [1, 2])], inputs);

      expect(envelope?.version).toBe(2);
      expect(Object.keys(envelope!.recipients)).toEqual(['cust-000002', 'cust-000003']);
      expect(versionLines()).toEqual([expect.stringMatching(/version: 2$/)]);
    }
  );

  it('sends version 1 to everyone when one recipient has not, and names only that one', async () => {
    const { envelope } = await send([V2, V1]);

    expect(Object.keys(envelope!)).toEqual(['type', 'iv', 'authTag', 'ciphertext', 'recipients']);
    expect(Object.keys(envelope!.recipients)).toEqual(['cust-000002', 'cust-000001']);
    expect(versionLines()).toEqual([expect.stringMatching(/version: 1, .*: cust-000001$/)]);
  });

  it.each([
    ['missing', key('cust-000009')],
    ['null', key('cust-000009', null)],
    ['empty', key('cust-000009', [])],
    ['a number', key('cust-000009', 2)],
    ['a string', key('cust-000009', '1,2')],
    ['a list of strings', key('cust-000009', ['1', '2'])],
    ['a list with something else in it', key('cust-000009', [1, 2, 'x'])],
  ])('reads envelopeVersions that is %s as version 1 only', async (_name, malformed) => {
    const { envelope } = await send([V2, malformed]);

    expect(envelope).toBeDefined();
    expect(envelope).not.toHaveProperty('version');
    expect(versionLines()[0]).toContain('cust-000009');
  });

  it('needs every key of a consumer Zekt answers twice, and names it once', async () => {
    const twice = [key('cust-000002', [1]), V2, key('cust-000002', [1])];

    expect((await send(twice)).envelope).not.toHaveProperty('version');
    expect(versionLines()).toEqual([expect.stringMatching(/: cust-000002$/)]);
  });
});

describe('shield-envelope-version set to a version', () => {
  it('1 sends version 1 also when every recipient declared 2', async () => {
    const { envelope } = await send([V2], { 'shield-envelope-version': '1' });

    expect(envelope).toBeDefined();
    expect(envelope).not.toHaveProperty('version');
    expect(versionLines()).toHaveLength(1);
  });

  it('2 sends version 2 when every recipient declared it', async () => {
    expect((await send([V2], { 'shield-envelope-version': '2' })).envelope?.version).toBe(2);
  });

  it('2 posts nothing when a recipient has not, and names each of those and no other', async () => {
    const { error, event } = await send([V1, V2, key('cust-000009')], { 'shield-envelope-version': '2' });

    expect(event).toBeUndefined();
    expect(error?.message).toContain('version 2: cust-000001, cust-000009.');
    expect(error?.message).not.toContain('cust-000002');
  });

  it.each(['3', '0', '2.0', 'v2', 'AUTO', '1,2'])('%s fails before Zekt is contacted', async (value) => {
    const { error } = await send([V2], { 'shield-envelope-version': value });

    expect(error?.message).toBe(`"shield-envelope-version" must be auto, 1 or 2 (got "${value}")`);
    expect(http.__post).not.toHaveBeenCalled();
  });
});

describe('what a version 2 envelope is bound to', () => {
  // Core's name for a step output, whatever event type the run posts (KP-SHIELD-02).
  const { stepOutputEventType } = (
    JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'shield-envelope.json'), 'utf-8')) as {
      v2: { stepOutputEventType: string };
    }
  ).v2;

  /** As a run that services an orchestration step. */
  function inStep(): void {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zekt-event-')), 'event.json');
    fs.writeFileSync(file, JSON.stringify({ client_payload: { _zekt: { orchestration: { executionId: 'exec-1', stepId: 'build' } } } }));
    process.env.GITHUB_EVENT_NAME = 'repository_dispatch';
    process.env.GITHUB_EVENT_PATH = file;
  }

  it('is the event type and run id the action posts, case included, and not the repository', async () => {
    const { event, envelope } = await send([V2]);

    expect(boundTo(envelope)).toEqual({ eventType: 'Release-Published', workflowRunId: '47355724859' });
    expect(boundTo(envelope)).toEqual({ eventType: event!.eventType, workflowRunId: event!.workflowRunId });
  });

  it.each([
    ['without an event-type', '', 'orchestration-step-output'],
    ['with an event-type of its own, which is still the one posted', 'deployment', 'deployment'],
  ])('is the step for a step output %s', async (_name, eventType, posted) => {
    inStep();

    const { event, envelope } = await send([V2], { 'event-type': eventType });

    expect(boundTo(envelope)).toEqual({ eventType: stepOutputEventType, workflowRunId: '47355724859', stepId: 'build' });
    expect(event!.eventType).toBe(posted);
  });

  it('is not in the log, and neither is the payload or a wrapped key', async () => {
    const { envelope } = await send([V2]);

    const log = core.__lines.join('\n');
    expect(log).not.toContain(envelope!.aad);
    expect(log).not.toContain('"workflowRunId"');
    expect(log).not.toContain('s3cr3t');
    expect(log).not.toContain(envelope!.recipients['cust-000002']);
  });
});
