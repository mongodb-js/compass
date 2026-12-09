import {
  BSONReplacer,
  messagify,
  reviveBSON,
  serializeError,
} from '@mongodb-js/structured-transfer';
import type {
  BSONValues,
  SerializedError,
  SignalParents,
} from '@mongodb-js/structured-transfer';
import type { listen } from '../events';

/** The port an RPC runs over: a DOM `MessagePort` or Electron's `MessagePortMain` */
export type RpcPort = Pick<MessagePort, 'postMessage' | 'close'> &
  Parameters<typeof listen>[0];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFunction = (...args: any[]) => unknown;
export type RpcMethods = Record<string, AnyFunction>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RpcEvents = Record<string, (...args: any[]) => void>;

/** What a method served for `iterate` yields: one batch per round trip */
export type BatchItem<R> =
  R extends AsyncGenerator<readonly (infer T)[]> ? T : never;

// The driver marks the fields it decrypted (CSFLE / QE) with this symbol on
// the document holding them. Structured clone drops symbol keys, so the
// markers travel beside the value, keyed by the objects that carry them.
const DECRYPTED_KEYS = Symbol.for('@@mdb.decryptedKeys');
type DecryptedKeys = Map<object, unknown>;

export class DecryptedKeysReplacer {
  readonly decryptedKeys: DecryptedKeys = new Map();

  replace(_parent: unknown, _key: unknown, value: object) {
    if (DECRYPTED_KEYS in value) {
      this.decryptedKeys.set(value, value[DECRYPTED_KEYS]);
    }
  }
}

type Transferred = { bsonValues: BSONValues; decryptedKeys: DecryptedKeys };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

/** Restores what structured clone could not carry on a received value */
export function reviveTransferred({ bsonValues, decryptedKeys }: Transferred) {
  reviveBSON(bsonValues);
  for (const [value, keys] of decryptedKeys) {
    // As the driver defines it
    Object.defineProperty(value, DECRYPTED_KEYS, {
      value: keys,
      configurable: true,
      enumerable: false,
      writable: false,
    });
  }
}
export type Prepared = Transferred & {
  args: unknown[];
  signalParents: SignalParents;
};

export type RpcMessage =
  | ({ kind: 'request'; id: number; method: string } & Prepared)
  /** The first `next` carries `method`, and starts the generator */
  | ({
      kind: 'next';
      id: number;
      generatorId: number;
      method?: string;
    } & Prepared)
  | ({ kind: 'return'; id: number; generatorId: number } & Prepared)
  | ({ kind: 'response'; id: number; ok: true; result: unknown } & Transferred)
  | ({ kind: 'response'; id: number; ok: false } & SerializedError &
      Transferred)
  | ({
      kind: 'abort';
      abortSignalId: number;
      reason: SerializedError;
    } & Transferred)
  | ({ kind: 'event'; event: string; args: unknown[] } & Transferred);

const MESSAGE_KINDS = new Set<unknown>([
  'request',
  'next',
  'return',
  'response',
  'abort',
  'event',
]);

export function isRpcMessage(value: unknown): value is RpcMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    MESSAGE_KINDS.has(value.kind)
  );
}

export function isAsyncGenerator(
  value: unknown
): value is AsyncGenerator<unknown[]> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Symbol.asyncIterator in value &&
    'next' in value &&
    typeof value.next === 'function'
  );
}

export function withBSON<T extends object>(
  message: T,
  value: unknown
): T & Transferred {
  const bsonReplacer = new BSONReplacer();
  const decryptedKeysReplacer = new DecryptedKeysReplacer();
  messagify(value, [bsonReplacer, decryptedKeysReplacer]);
  return {
    ...message,
    bsonValues: bsonReplacer.bsonValues,
    decryptedKeys: decryptedKeysReplacer.decryptedKeys,
  };
}

/** An Error with only the message and name of `error` */
function plainError(error: unknown): Error {
  const { message, name } = (error ?? {}) as {
    message?: unknown;
    name?: unknown;
  };
  const errorName = typeof name === 'string' ? name : 'Error';
  // Named after the original, so both `name` and the constructor match it
  const named = {
    [errorName]: class extends Error {
      name = errorName;
    },
  };
  return new named[errorName](String(message ?? error));
}

/**
 * Posts `serializeError(error)` under `message`. If something on the error
 * cannot be cloned (a function, a socket), posts an Error with only its
 * message and name instead, so the other side still learns what went wrong.
 */
export function postError<T extends object>(
  port: RpcPort,
  message: T,
  toMessage: (
    message: T,
    error: SerializedError
  ) => DistributiveOmit<RpcMessage, keyof Transferred>,
  error: unknown
) {
  // A renderer clones a DOMException (the reason of a bare `abort()` or of
  // `AbortSignal.timeout`, also passed on by `AbortSignal.any`) without
  // complaint, but Electron's utility process receives the whole message as
  // `null`, so the abort or response never arrives
  const sendable = error instanceof DOMException ? plainError(error) : error;
  // Server errors carry BSON values (`code` is an Int32 when the reply was
  // read with `promoteValues: false`), so they travel like any result
  const post = (serialized: SerializedError) =>
    port.postMessage(withBSON(toMessage(message, serialized), serialized));
  try {
    post(serializeError(sendable));
  } catch {
    post(serializeError(plainError(error)));
  }
}
