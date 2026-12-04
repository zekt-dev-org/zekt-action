// The `event-id` output is read out of Core's 200 body by name, and JSON.parse is case-sensitive: a rename on either
// side silently empties the output rather than failing. __tests__/fixtures/events-receive-response.json is a
// byte-identical copy of zektMainWeb's backend/api/CustomerApi.Tests/Contracts/events-receive-response.json, where a
// Core test checks the same names against EventReceiverFunction's response. Update both copies together.
// KP-ACTION-04.

jest.mock('@actions/core', () => {
  const outputs: Record<string, string> = {};
  const inputValues: Record<string, string> = {};
  return {
    __outputs: outputs,
    __inputValues: inputValues,
    info: () => undefined,
    warning: () => undefined,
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
      addTable: function () {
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

jest.mock('../src/api-client', () => ({
  sendEvent: jest.fn(),
}));

import * as fs from 'fs';
import * as path from 'path';

import { run } from '../src/main';
import { EventResponse } from '../src/types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('@actions/core') as {
  __outputs: Record<string, string>;
  __inputValues: Record<string, string>;
};
// eslint-disable-next-line @typescript-eslint/no-var-requires
const apiClient = require('../src/api-client') as {
  sendEvent: jest.Mock;
};

const fixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'events-receive-response.json'), 'utf-8')
) as {
  description: string;
  fields: Record<string, string>;
  eventIdIs: string;
  absent: string[];
};

/** A 200 body carrying every field Core answers, built from the fixture's own names. */
function coreResponse(eventId: string): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [name, type] of Object.entries(fixture.fields)) {
    body[name] = type === 'boolean' ? true : `value-of-${name}`;
  }
  body.eventId = eventId;
  return body;
}

async function runStandardPath(responseBody: Record<string, unknown>): Promise<void> {
  apiClient.sendEvent.mockResolvedValue(responseBody);
  await run();
}

beforeEach(() => {
  for (const key of Object.keys(core.__outputs)) delete core.__outputs[key];
  for (const key of Object.keys(core.__inputValues)) delete core.__inputValues[key];
  core.__inputValues['event-type'] = 'deployment';
  apiClient.sendEvent.mockReset();
  // readOrchestrationStepRef must stay on the standard path.
  delete process.env.GITHUB_EVENT_NAME;
  delete process.env.GITHUB_EVENT_PATH;
});

describe('POST /api/events/receive response contract', () => {
  it('answers eventId as a string, and it is the correlation id', () => {
    expect(fixture.fields.eventId).toBe('string');
    expect(fixture.eventIdIs).toBe('correlationId');
  });

  it('declares eventId under exactly the name EventResponse reads', () => {
    // 'eventId' must stay assignable to keyof EventResponse: renaming the property fails this file's compile.
    const readByTheAction: keyof EventResponse = 'eventId';
    expect(Object.keys(fixture.fields)).toContain(readByTheAction);

    const parsed: EventResponse = JSON.parse(JSON.stringify(coreResponse('corr-0001')));
    expect(parsed.eventId).toBe('corr-0001');
  });

  it('sets the event-id output from eventId', async () => {
    await runStandardPath(coreResponse('corr-0002'));

    expect(core.__outputs['event-id']).toBe('corr-0002');
    expect(core.__outputs['status']).toBe('success');
  });

  it('reads eventId case-sensitively — a differently cased name is not the event id', async () => {
    await runStandardPath({ success: true, eventid: 'corr-0003', event_id: 'corr-0003' });

    expect(core.__outputs['event-id']).toBe('');
  });

  it('leaves consumers-notified at 0, because Core does not answer consumersNotified', async () => {
    expect(fixture.absent).toContain('consumersNotified');

    const body = coreResponse('corr-0004');
    expect(Object.keys(body)).not.toContain('consumersNotified');
    await runStandardPath(body);

    expect(core.__outputs['consumers-notified']).toBe('0');
  });
});
