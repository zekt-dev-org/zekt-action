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
import { ConsumerKey, ShieldEnvelope, ShieldKeysResponse } from '../src/types';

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
    expect(Object.keys(fromCore).sort()).toEqual(['consumerId', 'fingerprint', 'publicKey', 'uploadedAt']);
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

    const aesKey = crypto.privateDecrypt(
      {
        key: privateKey,
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      },
      Buffer.from(envelope.recipients[consumerId], 'base64')
    );
    const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, Buffer.from(envelope.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf-8');

    expect(JSON.parse(plaintext)).toEqual(payload);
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
