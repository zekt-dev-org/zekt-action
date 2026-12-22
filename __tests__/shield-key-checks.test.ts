// Spec 187 Phase 7a. The consumers' public keys come from Zekt, so the action checks each one before it encrypts for
// it, names it in the log, and never logs anything derived from the OIDC token or a long error body.

import type { Mock } from 'vitest';

vi.mock('@actions/core', () => {
  const lines: string[] = [];
  const log = (msg: unknown): number => lines.push(String(msg));
  const inputValues: Record<string, string> = {};
  const summary = { addHeading: () => summary, addTable: () => summary, addRaw: () => summary, write: async () => summary };
  return {
    __lines: lines,
    __inputValues: inputValues,
    info: log,
    warning: log,
    error: log,
    debug: log,
    notice: log,
    setOutput: (name: string, value: unknown) => log(`${name}=${String(value)}`),
    setSecret: () => undefined,
    getInput: (name: string) => inputValues[name] ?? '',
    getIDToken: vi.fn(),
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

import * as crypto from 'crypto';
import * as coreModule from '@actions/core';
import * as httpModule from '@actions/http-client';

import { run } from '../src/main';
import { encryptPayload, getConsumerKeys } from '../src/shield';

const core = coreModule as unknown as { __lines: string[]; __inputValues: Record<string, string>; getIDToken: Mock };
const http = httpModule as unknown as { __post: Mock };

process.env.GITHUB_REPOSITORY = 'test-org/test-repo';
process.env.GITHUB_RUN_ID = '123456789';

const response = (statusCode: number, body: unknown): unknown => ({
  message: { statusCode },
  readBody: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

const pkcs8 = { type: 'pkcs8', format: 'pem' } as const;
const rsa = (modulusLength: number, type: 'spki' | 'pkcs1' = 'spki'): { publicKey: string; privateKey: string } =>
  crypto.generateKeyPairSync('rsa', {
    modulusLength,
    publicKeyEncoding: { type, format: 'pem' } as { type: 'spki'; format: 'pem' },
    privateKeyEncoding: pkcs8,
  });

const good = rsa(2048);

beforeEach(() => {
  core.__lines.length = 0;
  for (const key of Object.keys(core.__inputValues)) delete core.__inputValues[key];
  http.__post.mockReset();
  delete process.env.GITHUB_EVENT_NAME;
});

describe('a consumer key the action will not encrypt for', () => {
  const pkcs1 = rsa(2048, 'pkcs1').publicKey;
  const ec = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: pkcs8,
  }).publicKey;

  it('is one createPublicKey may accept, so parsing alone is not the check', () => {
    // Node ignores `type` for PEM input.
    for (const key of [pkcs1, good.privateKey]) {
      expect(crypto.createPublicKey({ key, format: 'pem', type: 'spki' }).asymmetricKeyType).toBe('rsa');
    }
  });

  it.each([
    ['a 1024-bit RSA key', rsa(1024).publicKey, /the RSA key has 1024 bits/],
    ['an EC key', ec, /the key type is ec, not rsa/],
    ['a PKCS#1 key', pkcs1, /invalid PEM format/],
    ['a PKCS#1 key beside the words the old check looked for', `BEGIN PUBLIC KEY END PUBLIC KEY\n${pkcs1}`, /invalid PEM format/],
    ['a private key', good.privateKey, /invalid PEM format/],
    ['a block that holds no key', '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----\n', /the key cannot be read/],
    ['no key at all', undefined as unknown as string, /invalid PEM format/],
  ])('%s is refused by the consumer id, and fails the step for every consumer', async (_name, publicKey, reason) => {
    const attempt = encryptPayload({ hello: 'world' }, [
      { consumerId: 'cust-000001', publicKey: good.publicKey },
      { consumerId: 'cust-000002', publicKey },
    ]);

    await expect(attempt).rejects.toThrow(/^Failed to encrypt for cust-000002: /);
    await expect(attempt).rejects.toThrow(reason);
    await expect(attempt).rejects.toThrow(/must upload an SPKI RSA public key of at least 2048 bits/);
  });

  it('still encrypts for a key with text before its block, as before 3.9.2', async () => {
    const publicKey = `Public-Key: (2048 bit)\n${good.publicKey}`;

    const envelope = await encryptPayload({ hello: 'world' }, [{ consumerId: 'cust-000001', publicKey }]);

    expect(Object.keys(envelope.recipients)).toEqual(['cust-000001']);
  });
});

describe('an error answer from POST /api/shield/keys', () => {
  const fetchKeys = (): Promise<unknown> => getConsumerKeys('https://api.example.test', 'token', 'test-org/test-repo');
  const long = 'x'.repeat(5000);

  it.each([
    ['a JSON error message', { error: long }],
    ['JSON with no message', { other: long }],
    ['an HTML page', `<html><body>${long}</body></html>`],
  ])('puts at most 200 characters of %s in the log and in the error', async (_name, body) => {
    http.__post.mockResolvedValue(response(500, body));

    const error = (await fetchKeys().catch((e: unknown) => e)) as Error;

    const longestRun = (text: string): number => Math.max(0, ...[...text.matchAll(/x+/g)].map((m) => m[0].length));
    for (const text of [error.message, ...core.__lines]) expect(longestRun(text)).toBeLessThanOrEqual(200);
    // Some of it is there, or the test would pass on an empty log.
    expect(longestRun(error.message)).toBeGreaterThan(100);
    expect(Math.max(...core.__lines.map(longestRun))).toBeGreaterThan(100);
  });

  it("gives Zekt's own message rather than the raw JSON", async () => {
    http.__post.mockResolvedValue(response(500, { error: 'Key directory unavailable', traceId: 'abc' }));

    await expect(fetchKeys()).rejects.toThrow(/^Failed to fetch consumer keys \(HTTP 500\): Key directory unavailable$/);
  });

  it('is asked for with the token and content type only, as before 3.9.2', async () => {
    http.__post.mockResolvedValue(response(200, { keys: [] }));

    await fetchKeys();

    // Zekt ignores x-github-repository on this call, and SECURITY.md says it is not sent.
    expect(http.__post.mock.calls[0][2]).toEqual({ authorization: 'Bearer token', 'content-type': 'application/json' });
  });
});

describe('the OIDC token', () => {
  // An unusual length, so that finding it in the log can only mean the token's length was logged.
  const token = `${crypto.randomBytes(3000).toString('base64url')}`.slice(0, 3719);

  it.each([
    ['a run that sends the event', 200],
    ['a refused Shield key request', 401],
    ['a failed Shield key request', 500],
  ])('leaves nothing in the log of %s: no part of it and not its length', async (_name, keysStatus) => {
    core.getIDToken.mockResolvedValue(token);
    Object.assign(core.__inputValues, { 'event-type': 'deployment', shield: 'true' });
    http.__post.mockImplementation(async (url: string) =>
      url.endsWith('/api/shield/keys')
        ? response(keysStatus, { error: 'denied', keys: [{ consumerId: 'cust-000001', publicKey: good.publicKey }] })
        : response(200, { success: true, eventId: 'corr-0001' })
    );

    await run().catch(() => undefined);

    expect(http.__post.mock.calls[0][2].authorization).toBe(`Bearer ${token}`);
    const log = core.__lines.join('\n');
    expect(log).toContain(`Shield Keys Response: HTTP ${keysStatus}`);
    const leaked = Array.from({ length: token.length - 7 }, (_, i) => token.slice(i, i + 8)).filter((part) => log.includes(part));
    expect(leaked).toEqual([]);
    expect(log).not.toContain(String(token.length));
  });
});
