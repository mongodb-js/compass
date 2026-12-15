import { spawn, spawnSync, type SpawnOptions } from 'node:child_process';
import createDebug from 'debug';

const debug = createDebug('compass:smoketests:execute');

export class ExecuteFailure extends Error {
  command: string;
  args: string[];
  status: number | null;
  signal: NodeJS.Signals | null;
  constructor(
    command: string,
    args: string[],
    status: number | null,
    signal: NodeJS.Signals | null,
    options?: { cause?: unknown }
  ) {
    const commandDetails = `${command} ${args.join(' ')}`;
    const statusDetails = `status = ${status || 'null'}`;
    const signalDetails = `signal = ${signal || 'null'})`;
    super(
      `${commandDetails} exited with ${statusDetails} ${signalDetails}`,
      options
    );
    this.command = command;
    this.args = args;
    this.status = status;
    this.signal = signal;
  }
}

export function execute(
  command: string,
  args: string[],
  options?: SpawnOptions
) {
  const { status, signal, error } = spawnSync(command, args, {
    stdio: 'inherit',
    ...options,
  });
  // status and signal are both null when the process failed to spawn
  if (error || status !== 0 || signal !== null) {
    throw new ExecuteFailure(command, args, status, signal, { cause: error });
  }
}

export function executeAsync(
  command: string,
  args: string[],
  options?: SpawnOptions
): Promise<void> {
  return new Promise((resolve, reject) => {
    debug(command, ...args);
    const child = spawn(command, args, {
      stdio: 'inherit',
      ...options,
    });
    const killChild = () => child.kill();
    const interruptChild = () => child.kill('SIGINT');
    process.once('exit', killChild);
    process.once('SIGINT', interruptChild);
    child.once('error', (error) => {
      reject(new ExecuteFailure(command, args, null, null, { cause: error }));
    });
    child.once('exit', (code, signal) => {
      process.off('exit', killChild);
      process.off('SIGINT', interruptChild);
      if (code !== null) {
        if (code === 0) {
          resolve();
        } else {
          reject(new ExecuteFailure(command, args, code, null));
        }
      } else {
        if (signal !== null) {
          reject(new ExecuteFailure(command, args, null, signal));
        } else {
          // shouldn't happen
          reject(new ExecuteFailure(command, args, null, null));
        }
      }
    });
  });
}
