// spec 187 Phase 4 (SEC-2): step outputs come from another repository. Their *names* are checked (charset,
// collisions, reserved names), their values are encoded honestly (objects and arrays as JSON), step_outputs carries
// all of them collision-free, and mask-step-outputs registers every value as a secret.

vi.mock('@actions/core', () => {
  const outputs: Record<string, string> = {};
  const warnings: string[] = [];
  const secrets: string[] = [];
  return {
    __outputs: outputs,
    __warnings: warnings,
    __secrets: secrets,
    setOutput: (name: string, value: string) => {
      outputs[name] = value;
    },
    warning: (msg: string) => warnings.push(msg),
    setSecret: (value: string) => secrets.push(value),
  };
});

import * as coreModule from '@actions/core';
import {
  OUTPUT_FIELD_RE,
  RESERVED_OUTPUT_NAMES,
  STEP_OUTPUTS_MAX_BYTES,
  TEMPLATE_FIELD_RE,
  encodeOutputValue,
  writeStepOutputs,
} from '../src/step-outputs';
import { OrchestrationStepStatus } from '../src/types';

const core = coreModule as unknown as {
  __outputs: Record<string, string>;
  __warnings: string[];
  __secrets: string[];
};

function step(step_id: string, outputs: unknown): OrchestrationStepStatus {
  return { step_id, status: 'completed', outputs } as unknown as OrchestrationStepStatus;
}

beforeEach(() => {
  for (const key of Object.keys(core.__outputs)) delete core.__outputs[key];
  core.__warnings.length = 0;
  core.__secrets.length = 0;
});

describe('charsets', () => {
  it('a template can address only fields without a dot; an output can also carry dotted ones', () => {
    expect(TEMPLATE_FIELD_RE.test('subscription_id')).toBe(true);
    expect(TEMPLATE_FIELD_RE.test('x.y')).toBe(false);
    expect(OUTPUT_FIELD_RE.test('x.y')).toBe(true);
    expect(OUTPUT_FIELD_RE.test('a'.repeat(128))).toBe(true);
    expect(OUTPUT_FIELD_RE.test('a'.repeat(129))).toBe(false);
    expect(OUTPUT_FIELD_RE.test('has space')).toBe(false);
  });

  it('reserves spec 184\'s names next to the ones the action writes today', () => {
    expect(RESERVED_OUTPUT_NAMES).toEqual(
      expect.arrayContaining(['execution_status', 'excluded_steps', 'step_outputs', 'resumed_from', 'attempt'])
    );
  });
});

describe('encodeOutputValue (Q4: JSON)', () => {
  it.each([
    ['text', 'text'],
    [42, '42'],
    [true, 'true'],
    [null, 'null'],
    [{ a: 1 }, '{"a":1}'],
    [[1, 2], '[1,2]'],
  ])('encodes %j as %s', (value, encoded) => {
    expect(encodeOutputValue(value)).toBe(encoded);
  });
});

describe('writeStepOutputs', () => {
  it('writes each field as before, and step_outputs as one JSON object', () => {
    writeStepOutputs([step('create-sub', { subscription_id: 'sub-1', count: 3 })], { mask: false });
    expect(core.__outputs['step_create-sub_outputs_subscription_id']).toBe('sub-1');
    expect(core.__outputs['step_create-sub_outputs_count']).toBe('3');
    expect(JSON.parse(core.__outputs.step_outputs)).toEqual({ 'create-sub': { subscription_id: 'sub-1', count: 3 } });
    expect(core.__warnings).toEqual([]);
  });

  it('writes step_outputs as {} when no step reported anything', () => {
    writeStepOutputs([step('a', undefined)], { mask: false });
    expect(core.__outputs.step_outputs).toBe('{}');
  });

  it('writes a nested object as JSON, not "[object Object]"', () => {
    writeStepOutputs([step('a', { obj: { k: 'v' }, list: [1, 2] })], { mask: false });
    expect(core.__outputs.step_a_outputs_obj).toBe('{"k":"v"}');
    expect(core.__outputs.step_a_outputs_list).toBe('[1,2]');
  });

  it('writes a dotted field (bracket syntax can read it), but no field outside the charset', () => {
    writeStepOutputs([step('a', { 'x.y': '1', 'bad name': '2', 'ok-1': '3' })], { mask: false });
    expect(core.__outputs['step_a_outputs_x.y']).toBe('1');
    expect(core.__outputs['step_a_outputs_ok-1']).toBe('3');
    expect(Object.keys(core.__outputs)).not.toContain('step_a_outputs_bad name');
    expect(core.__warnings).toHaveLength(1);
    expect(core.__warnings[0]).toMatch(/Step 'a' reported the output field "bad name"/);
    // The skipped field is still in step_outputs.
    expect(JSON.parse(core.__outputs.step_outputs).a['bad name']).toBe('2');
  });

  it('never logs a field\'s value, and cuts a long field name short', () => {
    writeStepOutputs([step('a', { ['x'.repeat(200) + ' ']: 'secret-value' })], { mask: false });
    expect(core.__warnings[0]).not.toContain('secret-value');
    expect(core.__warnings[0]).toContain('…');
  });

  it('writes neither of two pairs that would share a name (Q5), and names both', () => {
    writeStepOutputs([step('a', { b_outputs_c: 'from-a' }), step('a_outputs_b', { c: 'from-a_outputs_b' })], {
      mask: false,
    });
    expect(Object.keys(core.__outputs)).not.toContain('step_a_outputs_b_outputs_c');
    expect(core.__warnings).toHaveLength(1);
    expect(core.__warnings[0]).toMatch(/step 'a' field "b_outputs_c" and step 'a_outputs_b' field "c"/);
    expect(core.__warnings[0]).toMatch(/written for none of them/);
    // Both values survive in step_outputs.
    const all = JSON.parse(core.__outputs.step_outputs);
    expect(all.a.b_outputs_c).toBe('from-a');
    expect(all.a_outputs_b.c).toBe('from-a_outputs_b');
  });

  it('does not write a field over a step status name the action writes itself', () => {
    // step 'a_outputs_b' has the status output step_a_outputs_b_status; step 'a' field 'b_status' would take it.
    writeStepOutputs([step('a', { b_status: 'spoofed' }), step('a_outputs_b', {})], { mask: false });
    expect(Object.keys(core.__outputs)).not.toContain('step_a_outputs_b_status');
    expect(core.__warnings[0]).toMatch(/a name this action writes itself/);
  });

  it('skips a non-object outputs value with a warning, and keeps it in step_outputs', () => {
    writeStepOutputs([step('arr', [1, 2]), step('num', 7), step('ok', { v: 'x' })], { mask: false });
    expect(core.__warnings).toHaveLength(2);
    expect(core.__warnings[0]).toMatch(/Step 'arr' reported outputs that are not a JSON object/);
    expect(core.__outputs.step_ok_outputs_v).toBe('x');
    expect(JSON.parse(core.__outputs.step_outputs)).toEqual({ arr: [1, 2], num: 7, ok: { v: 'x' } });
  });

  it('leaves step_outputs out, with a warning, above the size limit', () => {
    writeStepOutputs([step('big', { blob: 'x'.repeat(STEP_OUTPUTS_MAX_BYTES) })], { mask: false });
    expect(core.__outputs.step_outputs).toBeUndefined();
    expect(core.__outputs.step_big_outputs_blob).toHaveLength(STEP_OUTPUTS_MAX_BYTES);
    expect(core.__warnings[0]).toMatch(/step_outputs output would be \d+ bytes/);
  });

  it('masks nothing by default', () => {
    writeStepOutputs([step('a', { v: 'value' })], { mask: false });
    expect(core.__secrets).toEqual([]);
  });

  it('with mask-step-outputs, registers every value as a secret before writing it', () => {
    writeStepOutputs([step('a', { s: 'token-1', n: 5, nested: { deep: 'token-2' }, empty: '' })], { mask: true });
    expect(core.__secrets).toEqual(expect.arrayContaining(['token-1', '5', 'token-2', '{"deep":"token-2"}']));
    expect(core.__secrets).not.toContain('');
    expect(core.__outputs.step_a_outputs_s).toBe('token-1');
  });
});
