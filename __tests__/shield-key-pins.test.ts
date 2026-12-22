// Spec 187 Phase 7b. `shield-key-pins` names the only key a provider accepts for a consumer. The keys come from Zekt, so
// a pin is compared with what the action computes from the key, and a wrong one fails the run before anything is sent.

import type { Mock } from 'vitest';

vi.mock('@actions/core', () => {
  const infos: string[] = [];
  const warnings: string[] = [];
  const inputValues: Record<string, string> = {};
  const summary = { addHeading: () => summary, addTable: () => summary, addRaw: () => summary, write: async () => summary };
  return {
    __infos: infos,
    __warnings: warnings,
    __inputValues: inputValues,
    info: (msg: string) => infos.push(msg),
    warning: (msg: string) => warnings.push(msg),
    error: () => undefined,
    debug: () => undefined,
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
import * as path from 'path';
import * as coreModule from '@actions/core';
import * as httpModule from '@actions/http-client';

import { run } from '../src/main';
import { encryptPayload } from '../src/shield';
import { parseShieldKeyPins } from '../src/shield-pins';
import { ConsumerKey } from '../src/types';

const core = coreModule as unknown as { __infos: string[]; __warnings: string[]; __inputValues: Record<string, string> };
const http = httpModule as unknown as { __post: Mock };

process.env.GITHUB_REPOSITORY = 'test-org/test-repo';
process.env.GITHUB_RUN_ID = '123456789';

const publicKey = (): string =>
  crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  }).publicKey;

/** Computed here by another route than src/shield.ts takes: from the PEM's own bytes. */
const fingerprintOf = (pem: string): string => {
  const der = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
  return `SHA256:${crypto.createHash('sha256').update(der).digest('hex').toUpperCase().match(/../g)!.join(':')}`;
};

const [one, two, substitute] = [publicKey(), publicKey(), publicKey()];
const key = (consumerId: string, pem: string, extra: Partial<ConsumerKey> = {}): ConsumerKey => ({ consumerId, publicKey: pem, ...extra });
const pin = (consumerId: string, pem: string): string => `${consumerId}=${fingerprintOf(pem)}`;

/** One run of the action with these keys served by Zekt; answers the events it sent. */
async function send(keys: ConsumerKey[], inputs: Record<string, string>): Promise<{ sent: number; error?: Error }> {
  Object.assign(core.__inputValues, { 'event-type': 'deployment', shield: 'true', payload: '{"a":1}' }, inputs);
  http.__post.mockImplementation(async (url: string) => ({
    message: { statusCode: 200 },
    readBody: async () => JSON.stringify(url.endsWith('/api/shield/keys') ? { keys } : { success: true, eventId: 'corr-1' }),
  }));
  const error = await run().then(
    () => undefined,
    (e: Error) => e
  );
  return { sent: http.__post.mock.calls.filter(([url]) => String(url).endsWith('/api/events/receive')).length, error };
}

const pinWarnings = (): string[] => core.__warnings.filter((w) => w.includes('shield-key-pins'));

beforeEach(() => {
  core.__infos.length = 0;
  core.__warnings.length = 0;
  for (const name of Object.keys(core.__inputValues)) delete core.__inputValues[name];
  http.__post.mockReset();
  delete process.env.GITHUB_EVENT_NAME;
});

describe('a run with shield-key-pins', () => {
  it('sends when every key is the pinned one, and says so in the log', async () => {
    const pins = `\n  ${pin('cust-000001', one)}\r\n\n${pin('cust-000002', two)}\n`;

    const { sent, error } = await send([key('cust-000001', one), key('cust-000002', two)], { 'shield-key-pins': pins });

    expect(error).toBeUndefined();
    expect(sent).toBe(1);
    expect(pinWarnings()).toEqual([]);
    expect(core.__infos.filter((l) => l.endsWith(' (pinned)'))).toHaveLength(2);
  });

  it('sends nothing to anyone when one key was substituted, and names the consumer and both fingerprints', async () => {
    const { sent, error } = await send([key('cust-000001', one), key('cust-000002', substitute)], {
      'shield-key-pins': `${pin('cust-000001', one)}\n${pin('cust-000002', two)}`,
    });

    expect(sent).toBe(0);
    expect(error?.message).toContain('The Shield key of cust-000002 is not the pinned one');
    expect(error?.message).toContain(`pinned ${fingerprintOf(two)}`);
    expect(error?.message).toContain(`received ${fingerprintOf(substitute)}`);
    expect(error?.message).not.toContain('The Shield key of cust-000001');
  });

  it("is not satisfied by Zekt stating the pinned fingerprint beside another key", async () => {
    const { sent, error } = await send([key('cust-000001', substitute, { fingerprint: fingerprintOf(one) })], {
      'shield-key-pins': pin('cust-000001', one),
    });

    expect(sent).toBe(0);
    expect(error).toBeDefined();
  });

  it.each([
    ['first', [substitute, one]],
    ['last', [one, substitute]],
  ])('checks every key when Zekt answers two for one consumer, the wrong one %s', async (_where, pems) => {
    const { sent, error } = await send(pems.map((pem) => key('cust-000001', pem)), { 'shield-key-pins': pin('cust-000001', one) });

    expect(sent).toBe(0);
    expect(error?.message).toContain('is not the pinned one');
  });

  it('warns about a consumer without a pin and a pin without a consumer, and still sends', async () => {
    const { sent } = await send([key('cust-000001', one), key('cust-000002', two)], {
      'shield-key-pins': `${pin('cust-000001', one)}\n${pin('cust-000009', substitute)}`,
    });

    expect(sent).toBe(1);
    expect(pinWarnings()).toEqual([expect.stringContaining('no pin for cust-000002'), expect.stringContaining('a pin for cust-000009')]);
  });

  it.each([
    ['without shield: true', { shield: 'false' }],
    ['with orchestrate: true', { orchestrate: 'true' }],
  ])('warns that the pins do nothing %s', async (words, inputs) => {
    await send([], { 'shield-key-pins': pin('cust-000001', one), ...inputs });

    expect(pinWarnings()).toEqual([expect.stringContaining(`ignored ${words}`)]);
  });

  it('fails on a line it cannot read before it contacts Zekt', async () => {
    const { error } = await send([key('cust-000001', one)], { 'shield-key-pins': `${pin('cust-000001', one)}\ncust-000002` });

    expect(error?.message).toMatch(/"shield-key-pins" line 2 is not a pin: "cust-000002"/);
    expect(http.__post).not.toHaveBeenCalled();
  });
});

describe('without shield-key-pins', () => {
  it.each([['unset', undefined], ['blank', ' \n\n ']])('%s: any key is accepted, with no warning and no mark', async (_name, value) => {
    const { sent } = await send([key('cust-000001', one)], value === undefined ? {} : { 'shield-key-pins': value });

    expect(sent).toBe(1);
    expect(pinWarnings()).toEqual([]);
    expect(core.__infos.filter((l) => l.includes('(pinned)'))).toEqual([]);
  });
});

describe("Zekt's own fingerprint of a key", () => {
  it('fails the run when it is not the one the action computes', async () => {
    const { sent, error } = await send([key('cust-000001', one, { fingerprint: fingerprintOf(two) })], {});

    expect(sent).toBe(0);
    expect(error?.message).toMatch(/^Failed to encrypt for cust-000001: Zekt says its key's fingerprint is SHA256:/);
  });

  it.each([['the same', fingerprintOf(one)], ['left out', undefined]])('%s: the run sends', async (_name, fingerprint) => {
    expect((await send([key('cust-000001', one, { fingerprint })], {})).sent).toBe(1);
  });
});

describe('parseShieldKeyPins', () => {
  const print = fingerprintOf(one);

  it('reads lower-case hex and spaces around the equals sign as the same pin', () => {
    expect(parseShieldKeyPins(`cust-000001 = ${print.toLowerCase()}`)).toEqual(new Map([['cust-000001', print]]));
  });

  it('accepts the same pin twice and refuses two different ones', () => {
    expect(parseShieldKeyPins(`${pin('cust-000001', one)}\n${pin('cust-000001', one)}`)?.size).toBe(1);
    expect(() => parseShieldKeyPins(`${pin('cust-000001', one)}\n${pin('cust-000001', two)}`)).toThrow(/two different pins for cust-000001/);
  });

  it.each([
    ['a shortened fingerprint', `cust-000001=${print.slice(0, 30)}`],
    ['a fingerprint with a byte too many', `cust-000001=${print}:AA`],
    ['no hash name', `cust-000001=${print.replace('SHA256:', '')}`],
    ['a GitHub login', `bob=${print}`],
    ['a comment', `# ${pin('cust-000001', one)}`],
    ['two pins on one line', `${pin('cust-000001', one)},${pin('cust-000002', two)}`],
  ])('refuses %s', (_name, line) => {
    expect(() => parseShieldKeyPins(line)).toThrow(/line 1 is not a pin/);
  });
});

describe('the shared fixture (KP-SHIELD-02)', () => {
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'shield-envelope.json'), 'utf-8')) as {
    recipientKeyPattern: string;
    subscriberKeys: { keys: ConsumerKey[] };
    fingerprints: Record<string, string>;
  };

  it("pins the fixture's key by the fingerprint and id Zekt answers, and passes its cross-check", async () => {
    const [served] = fixture.subscriberKeys.keys;
    expect(served.fingerprint).toBe(fixture.fingerprints[served.consumerId]);
    expect(Number.isNaN(Date.parse(served.uploadedAt!))).toBe(false);
    expect(served.consumerId).toMatch(new RegExp(fixture.recipientKeyPattern));

    const pins = parseShieldKeyPins(`${served.consumerId}=${served.fingerprint}`);
    const envelope = await encryptPayload({ a: 1 }, fixture.subscriberKeys.keys, pins);

    expect(Object.keys(envelope.recipients)).toEqual([served.consumerId]);
    expect(pinWarnings()).toEqual([]);
  });
});
