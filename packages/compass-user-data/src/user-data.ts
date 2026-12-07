import { createLogger } from '@mongodb-js/compass-logging';
import type { z } from 'zod';

const { log, mongoLogId } = createLogger('COMPASS-USER-STORAGE');

export const validUserDataTypes = [
  'RecentQueries',
  'FavoriteQueries',
  'SavedPipelines',
  'DataModelDescriptions',
  'WorkspacesState',
  'AppPreferences',
  'Users',
  'Connections',
  'Folders',
  'AtlasState',
  'ShellHistory',
] as const;

export type UserDataType = (typeof validUserDataTypes)[number];

export type UserScopedUserDataType = 'AppPreferences';

// A user-scoped type is a single document, so its methods take no id
type ScopedArgs<
  Type extends UserDataType,
  Rest extends unknown[],
> = Type extends UserScopedUserDataType ? Rest : [id: string, ...Rest];

/**
 * The id user-scoped documents are stored under: the file name Compass has
 * always kept AppPreferences in. The Atlas backend ignores it.
 */
export const USER_SCOPED_ID = 'General';

export function isUserScopedUserDataType(
  type: UserDataType
): type is UserScopedUserDataType {
  return type === 'AppPreferences';
}

export function assertsUserDataType(
  value: unknown
): asserts value is UserDataType {
  if (!validUserDataTypes.includes(value as UserDataType)) {
    throw new Error(`Invalid UserDataType: ${String(value)}`);
  }
}

/**
 * Where a `UserData` keeps its documents. A backend only moves serialized
 * documents; validation, (de)serialization and error handling stay in
 * `UserData`. Documents cross the backend as strings so EJSON values survive
 * the IPC boundary between the renderer and main.
 */
export interface UserDataBackend {
  /** Every document of a collection type; unreadable ones may be skipped */
  list(type: UserDataType): Promise<string[]>;
  /** `undefined` when the document does not exist, which is not an error */
  get(type: UserDataType, id: string): Promise<string | undefined>;
  update(type: UserDataType, id: string, data: string): Promise<void>;
  delete(type: UserDataType, id: string): Promise<void>;
}

type SerializeContent<I> = (content: I) => string;
type DeserializeContent = (content: string) => unknown;

type ReadOptions = {
  ignoreErrors: boolean;
};

export interface ReadAllResult<T extends z.ZodType> {
  data: z.output<T>[];
  errors: Error[];
}

export class UserData<
  T extends z.ZodType,
  Type extends UserDataType = Exclude<UserDataType, UserScopedUserDataType>,
> {
  private readonly validator: T;
  private readonly dataType: Type;
  private readonly backend: UserDataBackend;
  private readonly serialize: SerializeContent<z.input<T>>;
  private readonly deserialize: DeserializeContent;
  constructor(
    validator: T,
    dataType: Type,
    backend: UserDataBackend,
    {
      serialize = (content: z.input<T>) => JSON.stringify(content, null, 2),
      deserialize = JSON.parse,
    }: {
      serialize?: SerializeContent<z.input<T>>;
      deserialize?: DeserializeContent;
    } = {}
  ) {
    assertsUserDataType(dataType);
    this.validator = validator;
    this.dataType = dataType;
    this.backend = backend;
    this.serialize = serialize;
    this.deserialize = deserialize;
  }

  private withId<Rest extends unknown[]>(
    args: ScopedArgs<Type, Rest>
  ): [string, ...Rest] {
    return (
      isUserScopedUserDataType(this.dataType) ? [USER_SCOPED_ID, ...args] : args
    ) as [string, ...Rest];
  }

  private parse(data: string): z.output<T> {
    return this.validator.parse(this.deserialize(data));
  }

  async write(
    ...args: ScopedArgs<Type, [content: z.input<T>]>
  ): Promise<boolean> {
    const [id, content] = this.withId(args);
    // Invalid content is a caller bug, so it throws rather than reading as a
    // failed write
    this.validator.parse(content);
    try {
      await this.backend.update(this.dataType, id, this.serialize(content));
      return true;
    } catch (error) {
      log.error(mongoLogId(1_001_000_373), 'User Data', 'Error writing data', {
        type: this.dataType,
        id,
        error: (error as Error).message,
      });
      return false;
    }
  }

  async delete(...args: ScopedArgs<Type, []>): Promise<boolean> {
    const [id] = this.withId(args);
    try {
      await this.backend.delete(this.dataType, id);
      return true;
    } catch (error) {
      log.error(mongoLogId(1_001_000_374), 'User Data', 'Error deleting data', {
        type: this.dataType,
        id,
        error: (error as Error).message,
      });
      return false;
    }
  }

  async readAll(
    options: ReadOptions = { ignoreErrors: true }
  ): Promise<ReadAllResult<T>> {
    const result: ReadAllResult<T> = {
      data: [],
      errors: [],
    };
    let docs: string[];
    try {
      if (isUserScopedUserDataType(this.dataType)) {
        const doc = await this.backend.get(this.dataType, USER_SCOPED_ID);
        docs = doc === undefined ? [] : [doc];
      } else {
        docs = await this.backend.list(this.dataType);
      }
    } catch (error) {
      if (!options.ignoreErrors) {
        throw error;
      }
      result.errors.push(error as Error);
      return result;
    }
    for (const doc of docs) {
      try {
        result.data.push(this.parse(doc));
      } catch (error) {
        result.errors.push(error as Error);
      }
    }
    return result;
  }

  async updateAttributes(
    ...args: ScopedArgs<Type, [data: Partial<z.input<T>>]>
  ): Promise<boolean> {
    const [id, data] = this.withId(args);
    try {
      const prevData = (await this.readOneById(id, { ignoreErrors: true })) as
        Record<string, unknown> | undefined;
      await this.backend.update(
        this.dataType,
        id,
        this.serialize({ ...prevData, ...data } as z.input<T>)
      );
      return true;
    } catch (error) {
      log.error(mongoLogId(1_001_000_375), 'User Data', 'Error updating data', {
        type: this.dataType,
        id,
        error: (error as Error).message,
      });
      return false;
    }
  }

  // A missing document is not an error: it reads as undefined even when
  // errors are not ignored, so callers can tell "never written" from "broken"
  private async readOneById(
    id: string,
    options: ReadOptions
  ): Promise<z.output<T> | undefined> {
    try {
      const doc = await this.backend.get(this.dataType, id);
      return doc === undefined ? undefined : this.parse(doc);
    } catch (error) {
      log.error(mongoLogId(1_001_000_376), 'User Data', 'Error reading data', {
        type: this.dataType,
        id,
        error: (error as Error).message,
      });
      if (!options.ignoreErrors) {
        throw error;
      }
      return undefined;
    }
  }

  async readOne(
    ...args: ScopedArgs<Type, [options?: ReadOptions]>
  ): Promise<z.output<T> | undefined> {
    const [id, options = { ignoreErrors: true }] = this.withId(args);
    return this.readOneById(id, options);
  }
}
