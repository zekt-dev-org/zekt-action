// The Shield envelope is a wire contract: zekt-action builds it, Core detects it by its `type` and forwards it
// unchanged as client_payload.zekt.payload, and the consumer decrypts it. An extra, missing or renamed field is not a
// compile error on either side. __tests__/fixtures/shield-envelope.json is a byte-identical copy of zektMainWeb's
// backend/api/CustomerApi.Tests/Contracts/shield-envelope.json, where a Core test checks the same shape against the
// forwarding path. Update both copies together. KP-SHIELD-02.

const infos = vi.hoisted(() => [] as string[]);

vi.mock('@actions/core', () => ({
  info: (msg: string) => infos.push(msg),
  warning: () => undefined,
  error: () => undefined,
  debug: () => undefined,
}));

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

import { encryptPayload } from '../src/shield';
import { ConsumerKey, ShieldEnvelope, ShieldEnvelopeV2, ShieldKeysResponse } from '../src/types';

const fixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'shield-envelope.json'), 'utf-8')
) as {
  description: string;
  type: string;
  fields: string[];
  recipientKeyPattern: string;
  envelope: ShieldEnvelope;
  subscriberKeys: ShieldKeysResponse;
  fingerprints: Record<string, string>;
  v2: {
    fields: string[];
    aadFields: string[];
    stepOutputAadFields: string[];
    stepOutputEventType: string;
    envelope: ShieldEnvelopeV2;
    contentKey: string;
    plaintext: string;
  };
};

const consumerId = Object.keys(fixture.envelope.recipients)[0];
const bytes = (base64: string): number => Buffer.from(base64, 'base64').length;

/** SPKI ("BEGIN PUBLIC KEY"), which is what Core answers and what encryptPayload requires. */
function spkiKeyPair(): { consumerKey: ConsumerKey; privateKey: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { consumerKey: { consumerId, publicKey }, privateKey };
}

/** Decrypts as a consumer does: version 2 with the aad bytes the envelope carries. */
function decrypt(envelope: ShieldEnvelope | ShieldEnvelopeV2, contentKey: Buffer): string {
  const decipher = crypto.createDecipheriv('aes-256-gcm', contentKey, Buffer.from(envelope.iv, 'base64'));
  if ('aad' in envelope) decipher.setAAD(Buffer.from(envelope.aad, 'base64'));
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]).toString('utf-8');
}

const unwrap = (envelope: ShieldEnvelope, privateKey: string): Buffer =>
  crypto.privateDecrypt(
    { key: privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    Buffer.from(envelope.recipients[consumerId], 'base64')
  );

const aadText = (envelope: ShieldEnvelope): string =>
  Buffer.from((envelope as ShieldEnvelopeV2).aad, 'base64').toString('utf-8');

describe('Shield envelope contract, version 2', () => {
  const event = { eventType: 'release-published', workflowRunId: '47355724859' };
  const { v2 } = fixture;

  it("has the fixture's fields in the fixture's order, and version 1 keeps its own", async () => {
    const { consumerKey } = spkiKeyPair();

    const second = await encryptPayload({ a: 1 }, [consumerKey], undefined, event);
    const first = await encryptPayload({ a: 1 }, [consumerKey]);

    expect(Object.keys(second)).toEqual(v2.fields);
    expect((second as ShieldEnvelopeV2).version).toBe(v2.envelope.version);
    expect(Object.keys(first)).toEqual(fixture.fields);
  });

  it("writes the fixture's authenticated bytes for the fixture's event", async () => {
    const { consumerKey } = spkiKeyPair();

    const envelope = await encryptPayload({ a: 1 }, [consumerKey], undefined, event);

    expect((envelope as ShieldEnvelopeV2).aad).toBe(v2.envelope.aad);
    expect(Object.keys(JSON.parse(aadText(envelope)))).toEqual(v2.aadFields);
  });

  it('adds stepId last for a step output, whatever order the caller gives', async () => {
    const { consumerKey } = spkiKeyPair();

    const envelope = await encryptPayload({ a: 1 }, [consumerKey], undefined, {
      stepId: 'build',
      workflowRunId: '47355724860',
      eventType: v2.stepOutputEventType,
    });

    expect(Object.keys(JSON.parse(aadText(envelope)))).toEqual(v2.stepOutputAadFields);
    expect(aadText(envelope)).toBe('{"eventType":"orchestration-step-output","workflowRunId":"47355724860","stepId":"build"}');
  });

  it("decrypts the fixture's envelope, and not when its aad was altered or left out", () => {
    const contentKey = Buffer.from(v2.contentKey, 'base64');
    const altered = Buffer.from(JSON.stringify({ ...event, workflowRunId: '1' })).toString('base64');
    const { aad: _aad, ...without } = v2.envelope;

    expect(decrypt(v2.envelope, contentKey)).toBe(v2.plaintext);
    expect(() => decrypt({ ...v2.envelope, aad: altered }, contentKey)).toThrow();
    expect(() => decrypt(without, contentKey)).toThrow();
  });

  it('builds an envelope the recipient can decrypt, and not when its aad was altered', async () => {
    const { consumerKey, privateKey } = spkiKeyPair();
    const payload = JSON.parse(v2.plaintext) as unknown;

    const envelope = (await encryptPayload(payload, [consumerKey], undefined, event)) as ShieldEnvelopeV2;
    const contentKey = unwrap(envelope, privateKey);

    expect(decrypt(envelope, contentKey)).toBe(v2.plaintext);
    const altered = Buffer.from(JSON.stringify({ ...event, eventType: 'other' })).toString('base64');
    expect(() => decrypt({ ...envelope, aad: altered }, contentKey)).toThrow();
  });
});

describe('Shield envelope contract', () => {
  it('builds an envelope with exactly the fields Core forwards', async () => {
    const { consumerKey } = spkiKeyPair();

    const envelope = await encryptPayload({ hello: 'world' }, [consumerKey]);

    expect(Object.keys(envelope).sort()).toEqual([...fixture.fields].sort());
    expect(envelope.type).toBe(fixture.type);
  });

  it('is the shape the fixture itself records', () => {
    expect(Object.keys(fixture.envelope).sort()).toEqual([...fixture.fields].sort());
    expect(fixture.envelope.type).toBe(fixture.type);
    for (const recipient of Object.keys(fixture.envelope.recipients)) {
      expect(recipient).toMatch(new RegExp(fixture.recipientKeyPattern));
    }
  });

  it('keys recipients by the consumerId Core answers', async () => {
    const { consumerKey } = spkiKeyPair();

    const envelope = await encryptPayload({ hello: 'world' }, [consumerKey]);

    expect(Object.keys(envelope.recipients)).toEqual([consumerId]);
    expect(consumerId).toMatch(new RegExp(fixture.recipientKeyPattern));
    // The fixture's subscriberKeys is the POST /api/shield/keys body getConsumerKeys parses.
    const fromCore: ConsumerKey = fixture.subscriberKeys.keys[0];
    expect(Object.keys(fromCore).sort()).toEqual(['consumerId', 'envelopeVersions', 'fingerprint', 'publicKey', 'uploadedAt']);
    expect(fromCore.consumerId).toBe(consumerId);
  });

  it('matches the fixture envelope byte lengths: a 12-byte IV and a 16-byte auth tag', async () => {
    const { consumerKey } = spkiKeyPair();

    const envelope = await encryptPayload({ hello: 'world' }, [consumerKey]);

    expect(bytes(fixture.envelope.iv)).toBe(12);
    expect(bytes(fixture.envelope.authTag)).toBe(16);
    expect(bytes(envelope.iv)).toBe(bytes(fixture.envelope.iv));
    expect(bytes(envelope.authTag)).toBe(bytes(fixture.envelope.authTag));
  });

  it('produces an envelope the recipient can decrypt with its private half', async () => {
    const { consumerKey, privateKey } = spkiKeyPair();
    const payload = { version: '3.3.2', environment: 'production' };

    const envelope = await encryptPayload(payload, [consumerKey]);

    expect(JSON.parse(decrypt(envelope, unwrap(envelope, privateKey)))).toEqual(payload);
  });

  // Core shows a consumer its key's fingerprint and a Core test computes the same ones (ShieldEnvelopeContractTests,
  // EveryFixtureKey_HasTheFingerprintCoreComputes), so a provider's log and the consumer's page can be compared.
  it("logs each key's fingerprint exactly as the fixture records it", async () => {
    infos.length = 0;

    await encryptPayload({ hello: 'world' }, fixture.subscriberKeys.keys);

    const logged = infos
      .map((line) => /Key fingerprint for (\S+): (.*)$/.exec(line))
      .filter((match) => match !== null)
      .map((match) => [match[1], match[2]]);
    expect(Object.keys(fixture.fingerprints)).not.toHaveLength(0);
    expect(Object.fromEntries(logged)).toEqual(fixture.fingerprints);
    expect(logged).toHaveLength(fixture.subscriberKeys.keys.length);
  });

  it('wants SPKI public keys, as Core does — a PKCS#1 key is refused', async () => {
    expect(fixture.subscriberKeys.keys[0].publicKey).toContain('BEGIN PUBLIC KEY');

    const { publicKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    expect(publicKey).toContain('BEGIN RSA PUBLIC KEY');

    await expect(encryptPayload({ hello: 'world' }, [{ consumerId, publicKey }])).rejects.toThrow(
      /invalid PEM format/
    );
  });
});
