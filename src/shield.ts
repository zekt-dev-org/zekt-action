import * as crypto from 'crypto';
import * as core from '@actions/core';
import { checkShieldKeyPins, ShieldKeyPins } from './shield-pins.js';
import { bearerHeaders, extractErrorMessage, makeClient } from './api-client.js';
import {
  ConsumerKey,
  ShieldKeysRequest,
  ShieldKeysResponse,
  ShieldEnvelope,
  ShieldEnvelopeV2,
  ShieldEventBinding,
} from './types.js';

/** At most this much of an error body is logged or thrown: enough to diagnose, never a whole page (spec 187, L8). */
const MAX_ERROR_BODY_CHARS = 200;

/** The floor Core enforces on upload (KP-SHIELD-01). */
const MIN_RSA_BITS = 2048;

/** One SPKI PEM block. "BEGIN RSA PUBLIC KEY" (PKCS#1) and "BEGIN PRIVATE KEY" do not match it. */
const SPKI_PEM_BLOCK = /-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----/;

/**
 * Get consumer public keys from Zekt backend
 */
export async function getConsumerKeys(
  apiUrl: string,
  oidcToken: string,
  repository: string
): Promise<ConsumerKey[]> {
  const client = makeClient();
  const endpoint = `${apiUrl}/api/shield/keys`;

  const requestBody: ShieldKeysRequest = {
    repository,
  };

  core.info(`🔍 Shield Keys Request:`);
  core.info(`  Endpoint: ${endpoint}`);
  core.info(`  Repository: ${repository}`);
  core.debug(`Request body: ${JSON.stringify(requestBody)}`);

  // Use post() instead of postJson() to get raw response
  const rawResponse = await client.post(endpoint, JSON.stringify(requestBody), bearerHeaders(oidcToken));

  const statusCode = rawResponse.message.statusCode || 0;
  core.info(`📥 Shield Keys Response: HTTP ${statusCode}`);

  const responseBody = await rawResponse.readBody();

  if (statusCode < 200 || statusCode >= 300) {
    // Cut here, not in extractErrorMessage: it returns a JSON body's own message at full length.
    const errorMessage = extractErrorMessage(responseBody).slice(0, MAX_ERROR_BODY_CHARS);
    core.error(`Error response (at most ${MAX_ERROR_BODY_CHARS} characters): ${errorMessage}`);

    if (statusCode === 401 || statusCode === 403) {
      throw new Error(
        `Authentication failed (HTTP ${statusCode}). ` +
        `Ensure the workflow has 'permissions: id-token: write'.`
      );
    } else if (statusCode === 404) {
      throw new Error(
        `Repository not enabled for Shield (HTTP 404). ` +
        `Contact Zekt support to enable Shield for this repository.`
      );
    } else {
      throw new Error(`Failed to fetch consumer keys (HTTP ${statusCode}): ${errorMessage}`);
    }
  }

  core.debug(`Response body: ${responseBody.substring(0, 500)}`);

  let response: ShieldKeysResponse;
  try {
    response = JSON.parse(responseBody);
  } catch (error: any) {
    throw new Error(`Invalid JSON response from Shield API: ${error.message}`, { cause: error });
  }

  if (!response.keys) {
    throw new Error('Invalid response from Shield keys API: missing "keys" field');
  }

  return response.keys;
}

/**
 * Parses one consumer's key, or throws with the consumer's id: an SPKI PEM holding an RSA key of at least 2048 bits.
 *
 * Only the SPKI block is handed to createPublicKey. Node ignores `type: 'spki'` for PEM input, so on the whole text it
 * would also accept a PKCS#1 key, and derive a public key from a private one.
 */
function loadConsumerKey({ consumerId, publicKey }: ConsumerKey): crypto.KeyObject {
  const refuse = (reason: string, cause?: unknown): Error =>
    new Error(
      `Failed to encrypt for ${consumerId}: ${reason}. ` +
        `The consumer must upload an SPKI RSA public key of at least ${MIN_RSA_BITS} bits to Zekt.`,
      { cause }
    );

  const block = SPKI_PEM_BLOCK.exec(publicKey)?.[0];
  if (!block) {
    throw refuse('invalid PEM format (no "-----BEGIN PUBLIC KEY-----" block)');
  }

  let key: crypto.KeyObject;
  try {
    key = crypto.createPublicKey({ key: block, format: 'pem', type: 'spki' });
  } catch (error) {
    throw refuse(`the key cannot be read (${error instanceof Error ? error.message : 'unknown error'})`, error);
  }

  if (key.asymmetricKeyType !== 'rsa') {
    throw refuse(`the key type is ${key.asymmetricKeyType}, not rsa`);
  }
  const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
  if (bits < MIN_RSA_BITS) {
    throw refuse(`the RSA key has ${bits} bits`);
  }
  return key;
}

/**
 * The key's name, as Core shows it to the consumer: SHA-256 over the parsed key's SPKI DER, as "SHA256:" and upper-case
 * hex, two digits per byte, separated by colons. The shared fixture's `fingerprints` pins both sides (KP-SHIELD-02).
 */
function keyFingerprint(key: crypto.KeyObject): string {
  const digest = crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest();
  return `SHA256:${Array.from(digest, (byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join(':')}`;
}

/** The authenticated bytes: this key order, no whitespace, UTF-8. The consumer reads them back from the envelope. */
function bindingBytes({ eventType, workflowRunId, stepId }: ShieldEventBinding): Buffer {
  // JSON.stringify leaves an undefined stepId out.
  return Buffer.from(JSON.stringify({ eventType, workflowRunId, stepId }), 'utf-8');
}

/**
 * Encrypt payload using hybrid encryption:
 *   1. AES-256-GCM encrypts the payload once (no size ceiling).
 *   2. RSA-OAEP-SHA256 wraps the 32-byte AES key for each consumer.
 * Every key is checked first: its format and size, Zekt's fingerprint against the action's own, and the caller's pins.
 * Fails fast on any key it refuses and any per-consumer wrap failure — partial encryption would
 * leave some consumers unable to decrypt.
 *
 * With `boundTo` the envelope is version 2: those values are authenticated with the payload, so the envelope cannot be
 * passed off as another event's. Without it, version 1. The shared fixture pins both (KP-SHIELD-02).
 */
export async function encryptPayload(
  payload: unknown,
  consumerKeys: ConsumerKey[],
  pins?: ShieldKeyPins,
  boundTo?: ShieldEventBinding
): Promise<ShieldEnvelope | ShieldEnvelopeV2> {
  if (!consumerKeys || consumerKeys.length === 0) {
    throw new Error('No consumer keys provided for encryption');
  }

  const keys = consumerKeys.map((consumerKey) => {
    const key = loadConsumerKey(consumerKey);
    const fingerprint = keyFingerprint(key);
    const { consumerId, fingerprint: stated } = consumerKey;
    if (stated && stated !== fingerprint) {
      throw new Error(
        `Failed to encrypt for ${consumerId}: Zekt says its key's fingerprint is ${stated}, but the key it sent has ${fingerprint}.`
      );
    }
    return { consumerId, key, fingerprint };
  });
  if (pins) {
    checkShieldKeyPins(keys, pins);
  }

  const payloadJson = JSON.stringify(payload);
  const payloadBuffer = Buffer.from(payloadJson, 'utf-8');

  core.info(`🔐 Encrypting payload (${payloadBuffer.length} bytes) for ${consumerKeys.length} consumer(s)`);

  // 1. Ephemeral AES-256 key + 12-byte IV
  const aesKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);

  // 2. AES-256-GCM encrypt the payload once
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const aad = boundTo && bindingBytes(boundTo);
  if (aad) {
    cipher.setAAD(aad);
  }
  const ciphertext = Buffer.concat([cipher.update(payloadBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // 3. RSA-OAEP-SHA256 wrap the AES key per consumer
  const recipients: Record<string, string> = {};
  for (const { consumerId, key, fingerprint } of keys) {
    try {
      const wrapped = crypto.publicEncrypt(
        {
          key,
          padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256',
        },
        aesKey
      );
      recipients[consumerId] = wrapped.toString('base64');
      core.info(`   ✅ Wrapped AES key for consumer: ${consumerId}`);
      core.info(`   🔑 Key fingerprint for ${consumerId}: ${fingerprint}${pins?.has(consumerId) ? ' (pinned)' : ''}`);
    } catch (error: any) {
      throw new Error(`Failed to encrypt for ${consumerId}: ${error.message}`, { cause: error });
    }
  }

  // The key order of both versions is the fixture's.
  const envelope: ShieldEnvelope | ShieldEnvelopeV2 = {
    type: 'zekt-shield-envelope',
    ...(aad && { version: 2 as const }),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ...(aad && { aad: aad.toString('base64') }),
    ciphertext: ciphertext.toString('base64'),
    recipients,
  };

  core.info(`✅ Shield envelope created with ${Object.keys(recipients).length} recipient(s)`);

  return envelope;
}
