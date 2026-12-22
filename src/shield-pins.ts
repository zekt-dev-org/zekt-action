import * as core from '@actions/core';

/** consumerId -> the only key fingerprint the caller lets the action encrypt for (`shield-key-pins`). */
export type ShieldKeyPins = ReadonlyMap<string, string>;

/** One pin: the consumer's Zekt customer id, and a fingerprint as Zekt shows it and the log prints it. */
const PIN = /^(cust-\d{6,})\s*=\s*SHA256:((?:[0-9A-F]{2}:){31}[0-9A-F]{2})$/i;

/**
 * Reads `shield-key-pins`: one `cust-<id>=SHA256:AB:CD:…` per line, blank lines ignored. Undefined when it holds none.
 *
 * A line it cannot read fails the step. Skipping it would leave that consumer unpinned while the caller believes
 * otherwise.
 */
export function parseShieldKeyPins(input: string): ShieldKeyPins | undefined {
  const pins = new Map<string, string>();

  input.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;

    const match = PIN.exec(line);
    if (!match) {
      throw new Error(
        `"shield-key-pins" line ${index + 1} is not a pin: "${line.slice(0, 120)}". ` +
          'Write one per line as cust-<id>=SHA256:AB:CD:… with all 32 bytes of the fingerprint.'
      );
    }

    const consumerId = match[1].toLowerCase();
    const fingerprint = `SHA256:${match[2].toUpperCase()}`;
    const earlier = pins.get(consumerId);
    if (earlier && earlier !== fingerprint) {
      throw new Error(`"shield-key-pins" has two different pins for ${consumerId}. Keep one.`);
    }
    pins.set(consumerId, fingerprint);
  });

  return pins.size > 0 ? pins : undefined;
}

/**
 * Fails when any key is not the one pinned for its consumer. `keys` is every key received, with the fingerprint the
 * action computed from it, never the one Zekt stated: a pin guards against the party that serves the keys.
 *
 * Only warned about, because the caller's list of subscribers may be older than Zekt's: a consumer without a pin, and a
 * pin whose consumer got no key.
 */
export function checkShieldKeyPins(keys: readonly { consumerId: string; fingerprint: string }[], pins: ShieldKeyPins): void {
  const wrong = keys.filter(({ consumerId, fingerprint }) => pins.has(consumerId) && pins.get(consumerId) !== fingerprint);
  if (wrong.length > 0) {
    throw new Error(
      wrong
        .map(({ consumerId, fingerprint }) => `The Shield key of ${consumerId} is not the pinned one: pinned ${pins.get(consumerId)}, received ${fingerprint}.`)
        .join(' ') +
        ' Nothing was sent. If the consumer replaced its key, confirm the new fingerprint with them, then update shield-key-pins.'
    );
  }

  const received = new Set(keys.map(({ consumerId }) => consumerId));
  for (const consumerId of received) {
    if (!pins.has(consumerId)) {
      core.warning(`shield-key-pins has no pin for ${consumerId}: the payload is encrypted for it with a key nobody checked.`);
    }
  }
  for (const consumerId of pins.keys()) {
    if (!received.has(consumerId)) {
      core.warning(
        `shield-key-pins has a pin for ${consumerId}, but Zekt returned no key for it: it is not subscribed to this ` +
          'workflow, or has no Shield key. Remove the pin if it is out of date.'
      );
    }
  }
}
