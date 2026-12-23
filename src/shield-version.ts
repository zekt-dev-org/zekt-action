import * as core from '@actions/core';
import type { ConsumerKey } from './types.js';

/** What `shield-envelope-version` may hold. */
export type ShieldEnvelopeVersionInput = 'auto' | '1' | '2';

/** Reads `shield-envelope-version`. Empty means auto; any other value than auto, 1 or 2 fails the step. */
export function parseShieldEnvelopeVersion(input: string): ShieldEnvelopeVersionInput {
  const value = input.trim() || 'auto';
  if (value !== 'auto' && value !== '1' && value !== '2') {
    throw new Error(`"shield-envelope-version" must be auto, 1 or 2 (got "${value.slice(0, 120)}")`);
  }
  return value;
}

/** Only a well-formed list that holds 2 counts. A consumer that gets a version it cannot read loses the event. */
function acceptsVersion2({ envelopeVersions }: ConsumerKey): boolean {
  return Array.isArray(envelopeVersions) && envelopeVersions.every(Number.isInteger) && envelopeVersions.includes(2);
}

/**
 * The envelope version for these recipients, said in the log. One envelope goes to all of them, so version 2 needs
 * every one to have declared it: otherwise `auto` takes version 1, and `2` fails before the event is sent.
 */
export function chooseEnvelopeVersion(consumerKeys: ConsumerKey[], requested: ShieldEnvelopeVersionInput = 'auto'): 1 | 2 {
  if (requested === '1') {
    core.info('📦 Shield envelope version: 1 (set by shield-envelope-version)');
    return 1;
  }

  const without = [...new Set(consumerKeys.filter((key) => !acceptsVersion2(key)).map(({ consumerId }) => consumerId))];
  if (without.length === 0) {
    core.info('📦 Shield envelope version: 2');
    return 2;
  }
  if (requested === '2') {
    throw new Error(
      `shield-envelope-version is 2, but these consumers have not declared that they can decrypt version 2: ${without.join(', ')}. ` +
        'Nothing was sent. Each of them turns it on on its Shield page in Zekt; until then use auto or 1.'
    );
  }
  core.info(`📦 Shield envelope version: 1, because these consumers have not declared version 2: ${without.join(', ')}`);
  return 1;
}
