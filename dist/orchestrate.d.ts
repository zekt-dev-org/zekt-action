import { ActionInputs } from './types';
/**
 * How long `wait: true` polls when `wait-timeout-minutes` is not set. It must stay below the 360-minute job limit of
 * GitHub-hosted runners: past it the runner kills the job, so the step never fails with a message and no job summary
 * is written. The 60 minutes left over are for the job's other steps (checkout, build, the steps that use the
 * outputs). A plan that needs longer raises the input, and on a self-hosted runner the job's `timeout-minutes` too.
 */
export declare const DEFAULT_WAIT_TIMEOUT_MINUTES = 300;
/**
 * Reads `wait-timeout-minutes`: empty means the default, anything else must be a whole number of minutes, 1 or
 * more. Any other value refuses the run by name: reading "30m" or "1.5" as something would set a bound the caller
 * never chose.
 */
export declare function parseWaitTimeoutMinutes(raw: string | undefined): number;
export declare function runOrchestration(inputs: ActionInputs, oidcToken: string): Promise<void>;
