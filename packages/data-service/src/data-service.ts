import type {
  ExplainVerbosity,
  AggregateOptions,
  AnyBulkWriteOperation,
  BulkWriteOptions,
  BulkWriteOperationError,
  BulkWriteResult,
  CountDocumentsOptions,
  CreateCollectionOptions,
  CreateIndexesOptions,
  DeleteOptions,
  DeleteResult,
  Document,
  EstimatedDocumentCountOptions,
  Filter,
  FindOneAndReplaceOptions,
  FindOneAndUpdateOptions,
  FindOptions,
  IndexSpecification,
  InsertManyResult,
  InsertOneOptions,
  InsertOneResult,
  ServerHeartbeatFailedEvent,
  ServerDescription,
  TopologyType,
  IndexInformationOptions,
  UpdateFilter,
  UpdateOptions,
  UpdateResult,
  SearchIndexDescription,
  ReadPreferenceMode,
  WithId,
  Abortable,
} from 'mongodb';
import type ConnectionStringUrl from 'mongodb-connection-string-url';
import type { DevtoolsConnectOptions } from '@mongodb-js/devtools-connect';
import type { ConnectionOptions } from './connection-options';
import type {
  CollectionDetails,
  InstanceDetails,
  DatabaseDetails,
  adaptCollectionInfo,
  adaptDatabaseInfo,
} from './instance-detail-helper';
import type { ReauthenticationHandler } from './connect-mongo-client';
import type { ConnectionStatusWithPrivileges } from './run-command';
import type { CSFLECollectionTracker } from './csfle-collection-tracker';
import type { IndexDefinition } from './index-detail-helper';
import type { SearchIndex } from './search-index-detail-helper';

export type ExecutionOptions = {
  abortSignal?: AbortSignal;
};

export type ExplainExecuteOptions = ExecutionOptions & {
  explainVerbosity?: keyof typeof ExplainVerbosity;
  maxTimeMS?: number;
};

export type SampleOptions = {
  size?: number;
  query?: Filter<Document>;
  fields?: Document;
};

export type TopologySummary = {
  type: TopologyType;
  setName: string | null;
  servers: Pick<ServerDescription, 'address' | 'type' | 'tags'>[];
};

export type TopologySummaryChangedEvent = {
  previousDescription: TopologySummary;
  newDescription: TopologySummary;
};

export type ServerHeartbeatFailure = Pick<
  ServerHeartbeatFailedEvent,
  'connectionId' | 'duration' | 'failure'
>;

export interface DataServiceEventMap {
  topologyDescriptionChanged: (evt: TopologySummaryChangedEvent) => void;
  serverHeartbeatFailed: (evt: ServerHeartbeatFailure) => void;
  connectionInfoSecretsChanged: () => void;
  close: () => void;
  oidcAuthFailed: (error: string) => void;
}

export type BulkWriteSummary = Pick<
  BulkWriteResult,
  | 'insertedCount'
  | 'matchedCount'
  | 'modifiedCount'
  | 'deletedCount'
  | 'upsertedCount'
  | 'insertedIds'
  | 'upsertedIds'
> & {
  writeErrors: BulkWriteOperationError[];
};

export type UpdatePreviewChange = {
  before: Document;
  after: Document;
};

export type UpdatePreviewExecutionOptions = ExecutionOptions & {
  sample?: number;
  timeout?: number;
};

export type UpdatePreview = {
  changes: UpdatePreviewChange[];
};

export type StreamProcessor = {
  id: string;
  name: string;
  state:
    | 'CREATING'
    | 'CREATED'
    | 'VALIDATING'
    | 'PROVISIONING'
    | 'RECEIVED_ON_DISPATCHER'
    | 'STARTING'
    | 'STARTED'
    | 'STOPPING'
    | 'STOPPED'
    | 'RELEASING'
    | 'DROPPING'
    | 'DROPPED'
    | 'FAILED';
  pipeline: Document[];
  lastStateChange: Date;
  lastModified: Date;
};

export type ConnectOptions = {
  signal?: AbortSignal;
  productName?: string;
  productDocsLink?: string;
};

/** Options passed to the driver when connecting, as reported by getMongoClientConnectionOptions */
export type MongoClientConnectionOptions = {
  url: string;
  options: DevtoolsConnectOptions;
};

/** The type of a collection as reported by collection metadata */
export type CollectionType = 'collection' | 'view' | 'timeseries';

/** Current CSFLE status for the connection */
export type CSFLEMode = 'enabled' | 'disabled' | 'unavailable';

export type AuthenticatedUserPrivileges =
  ConnectionStatusWithPrivileges['authInfo']['authenticatedUserPrivileges'];

export type AuthenticatedUserRoles =
  ConnectionStatusWithPrivileges['authInfo']['authenticatedUserRoles'];

export type ListCollectionsOptions = {
  nameOnly?: true;
  fetchNamespacesFromPrivileges?: boolean;
  privileges?: AuthenticatedUserPrivileges | null;
};

export type ListDatabasesOptions = ListCollectionsOptions & {
  roles?: AuthenticatedUserRoles | null;
};

/** A database as returned by listDatabases, which does not include collections */
export type ListedDatabase = Omit<DatabaseDetails, 'collections'>;

/** Normalized collection info provided by the listCollections command */
export type CollectionInfoDetails = ReturnType<
  typeof adaptCollectionInfo
> | null;

/** Normalized database stats as returned by databaseStats */
export type DatabaseStats = ReturnType<typeof adaptDatabaseInfo> & {
  name: string;
};

/**
 * Collection name to update that will be passed to the collMod command will
 * be derived from the provided namespace, this is why we are explicitly
 * prohibiting to pass collMod flag here
 */
export type UpdateCollectionFlags = Document & { collMod?: never };

export type ExecutionOptionsWithFallbackReadPreference = ExecutionOptions & {
  fallbackReadPreference?: ReadPreferenceMode;
};

export type FetchShardKeyOptions = Omit<FindOptions, 'projection'>;

/** The shard key for a collection, or null when the collection is not sharded */
export type ShardKey = Record<string, unknown>;

/** An update document or aggregation pipeline used to preview an update */
export type UpdateExpression = Document | Document[];

export type IsUpdateAllowedMethod = CSFLECollectionTracker['isUpdateAllowed'];

export type KnownSchemaForCollectionMethod =
  CSFLECollectionTracker['knownSchemaForCollection'];

/** The current state of ConnectionOptions secrets, which may have changed since connecting */
export type UpdatedSecrets = Partial<ConnectionOptions>;

export interface CollectionStats {
  ns: string;
  name: string;
  database: string;
  is_capped?: boolean;
  document_count: number;
  document_size?: number;
  avg_document_size: number;
  // Undefined when the server did not report the field.
  // DSC filter both out of $collStats for non-internal users.
  storage_size: number | undefined;
  free_storage_size: number | undefined;
  index_count: number;
  index_size: number;
  bucket_count?: number;
  avg_bucket_size?: number;
}

export interface DataService {
  // TypeScript uses something like this itself for its EventTarget definitions.
  on<K extends keyof DataServiceEventMap>(
    event: K,
    listener: DataServiceEventMap[K]
  ): this;
  off<K extends keyof DataServiceEventMap>(
    event: K,
    listener: DataServiceEventMap[K]
  ): this;
  removeListener<K extends keyof DataServiceEventMap>(
    event: K,
    listener: DataServiceEventMap[K]
  ): this;
  once<K extends keyof DataServiceEventMap>(
    event: K,
    listener: DataServiceEventMap[K]
  ): this;

  readonly id: number;

  /*** Connection ***/

  /**
   * Connect the service
   */
  connect(options?: ConnectOptions): Promise<void>;

  /**
   * Disconnect the service
   */
  disconnect(): Promise<void>;

  /**
   * Returns whether or not current instance is connected
   */
  isConnected(): boolean;

  /**
   * Returns connection options passed to the driver on connection
   */
  getMongoClientConnectionOptions(): MongoClientConnectionOptions | undefined;

  /**
   * Returns connection options DataService was initialized with
   */
  getConnectionOptions(): Readonly<ConnectionOptions>;

  /**
   * Returns connection string for the connection options DataService was
   * initialized with
   */
  getConnectionString(): ConnectionStringUrl;

  /**
   * Return the current topology type, as reported by the driver's topology
   * update events.
   *
   * @returns The current topology type.
   */
  getCurrentTopologyType(): TopologyType;

  /**
   * Returns the most recent topology description from the server's SDAM events.
   * https://github.com/mongodb/specifications/blob/master/source/server-discovery-and-monitoring/server-discovery-and-monitoring-monitoring.rst#events
   */
  getLastSeenTopology(): TopologySummary | null;

  /**
   * Is the data service allowed to perform write operations.
   * @returns If the data service is writable.
   */
  isWritable(): boolean;

  /**
   * Is the data service connected to a mongos.
   * @returns If the data service is connected to a mongos.
   */
  isMongos(): boolean;

  /*** Server Stats and Info ***/

  /**
   * Get the current instance details.
   *
   * @deprecated avoid using `instance` directly and use `InstanceModel` instead
   */
  instance(): Promise<InstanceDetails>;

  /**
   * Returns the results of currentOp.
   */
  currentOp(): Promise<{ inprog: Document }>;

  /**
   * Returns the result of serverStatus.
   */
  serverStatus(): Promise<Document>;

  /**
   * Returns the result of top.
   *
   * @param callback - the callback.
   */
  top(): Promise<{ totals: Record<string, unknown> }>;

  /**
   * Kills operation by operation id
   * @see {@link https://www.mongodb.com/docs/manual/reference/command/killOp/#mongodb-dbcommand-dbcmd.killOp}
   */
  killOp(id: number | string, comment?: string): Promise<Document>;

  /*** Collections ***/

  /**
   * List all collections for a database.
   *
   * @deprecated avoid using `listCollections` directly and use
   * `CollectionModel` instead
   */
  listCollections(
    databaseName: string,
    filter?: Document,
    options?: ListCollectionsOptions
  ): Promise<CollectionDetails[]>;

  /**
   * Returns normalized collection info provided by listCollection command for a
   * specific collection
   *
   * @param dbName database name
   * @param collName collection name
   */
  collectionInfo(
    dbName: string,
    collName: string
  ): Promise<CollectionInfoDetails>;

  /**
   * Get the stats for a collection.
   *
   * @param databaseName - The database name.
   * @param collectionName - The collection name.
   * @param collectionType - The collection type ('collection', 'view', or 'timeseries').
   */
  collectionStats(
    databaseName: string,
    collectionName: string,
    collectionType: CollectionType
  ): Promise<CollectionStats>;

  /**
   * Creates a collection
   *
   * @param ns - The namespace.
   * @param options - The options.
   */
  createCollection(ns: string, options: CreateCollectionOptions): Promise<void>;

  /**
   * Create a new view.
   *
   * @param name - The collectionName for the view.
   * @param sourceNs - The source `<db>.<collectionOrViewName>` for the view.
   * @param pipeline - The aggregation pipeline for the view.
   * @param options - Options e.g. collation.
   */
  createView(
    name: string,
    sourceNs: string,
    pipeline: Document[],
    options: CreateCollectionOptions
  ): Promise<void>;

  /**
   * Update a collection.
   *
   * @param ns - The namespace.
   * @param flags - The flags.
   */
  updateCollection(ns: string, flags: UpdateCollectionFlags): Promise<Document>;

  /**
   * Drops a collection from a database
   *
   * @param ns - The namespace.
   * @param callback - The callback.
   */
  dropCollection(ns: string): Promise<boolean>;

  /**
   *
   */
  renameCollection(ns: string, newCollectionName: string): Promise<void>;

  /**
   * Count the number of documents in the collection.
   *
   * @param ns - The namespace to search on.
   * @param options - The query options.
   * @param executionOptions - The execution options.
   */
  estimatedCount(
    ns: string,
    options?: EstimatedDocumentCountOptions,
    executionOptions?: ExecutionOptions
  ): Promise<number>;

  /*** Databases ***/

  /**
   * List all databases on the currently connected instance.
   *
   * @deprecated avoid using `listDatabases` directly and use `DatabaseModel`
   * instead
   */
  listDatabases(options?: ListDatabasesOptions): Promise<ListedDatabase[]>;

  /**
   * Get the stats for a database.
   *
   * @param name - The database name.
   * @param callback - The callback.
   */
  databaseStats(name: string): Promise<DatabaseStats>;

  /**
   * Drops a database
   *
   * @param name - The database name
   */
  dropDatabase(name: string): Promise<boolean>;

  /*** Indexes ***/

  /**
   * Get the indexes for the collection.
   *
   * @param ns - The collection namespace.
   * @param options - Index information options
   */
  indexes(
    ns: string,
    options?: IndexInformationOptions,
    executionOptions?: ExecutionOptions
  ): Promise<IndexDefinition[]>;

  /**
   * Creates an index
   *
   * @param ns - The namespace.
   * @param spec - The index specification.
   * @param options - The options.
   */
  createIndex(
    ns: string,
    spec: IndexSpecification,
    options: CreateIndexesOptions
  ): Promise<string>;

  /**
   * Drops an index from a collection
   *
   * @param ns - The namespace.
   * @param name - The index name.
   */
  dropIndex(ns: string, name: string): Promise<Document>;

  /*** SearchIndexes ***/

  isListSearchIndexesSupported(ns: string): Promise<boolean>;

  getSearchIndexes(ns: string): Promise<SearchIndex[]>;

  createSearchIndex(
    ns: string,
    description: SearchIndexDescription
  ): Promise<string>;

  updateSearchIndex(
    ns: string,
    name: string,
    definition: Document
  ): Promise<void>;

  dropSearchIndex(ns: string, name: string): Promise<void>;

  /*** Aggregation ***/

  /**
   * Execute an aggregation framework pipeline with the provided options on the
   * collection.
   *
   * @param ns - The namespace to search on.
   * @param pipeline - The aggregation pipeline.
   * @param options - The aggregation options.
   * @param executionOptions - The execution options.
   */
  aggregate(
    ns: string,
    pipeline: Document[],
    options?: AggregateOptions,
    executionOptions?: ExecutionOptions
  ): Promise<Document[]>;

  /**
   * Returns an async iterator of the aggregation results. The underlying
   * cursor is closed when the iteration ends or is stopped early (ie. when
   * the consumer calls `return()` or breaks out of a `for await` loop).
   *
   * @param ns - The namespace to search on.
   * @param pipeline - The aggregation pipeline.
   * @param options - The aggregation options.
   */
  aggregateCursor(
    ns: string,
    pipeline: Document[],
    options?: AggregateOptions & Abortable
  ): AsyncGenerator<Document>;

  explainAggregate(
    ns: string,
    pipeline: Document[],
    options: AggregateOptions,
    executionOptions?: ExplainExecuteOptions
  ): Promise<Document>;

  /*** Find ***/

  /**
   * Find documents for the provided filter and options on the collection.
   *
   * @param ns - The namespace to search on.
   * @param filter - The query filter.
   * @param options - The query options.
   * @param executionOptions - The execution options.
   */
  find(
    ns: string,
    filter: Filter<Document>,
    options?: FindOptions,
    executionOptions?: ExecutionOptionsWithFallbackReadPreference
  ): Promise<Document[]>;

  /**
   * Returns an async iterator of the matching documents. The underlying
   * cursor is closed when the iteration ends or is stopped early (ie. when
   * the consumer calls `return()` or breaks out of a `for await` loop).
   *
   * @param ns - The namespace to search on.
   * @param filter - The query filter.
   * @param options - The query options.
   */
  findCursor(
    ns: string,
    filter: Filter<Document>,
    options?: FindOptions
  ): AsyncGenerator<Document>;

  /**
   * Returns explain plan for the provided filter and options on the collection.
   *
   * @param ns - The namespace to search on.
   * @param filter - The query filter.
   * @param options - The query options.
   * @param executionOptions - The execution options.
   */
  explainFind(
    ns: string,
    filter: Filter<Document>,
    options?: FindOptions,
    executionOptions?: ExplainExecuteOptions
  ): Promise<Document>;

  /**
   * Find one document and replace it with the replacement.
   *
   * @param ns - The namespace to search on.
   * @param filter - The filter.
   * @param replacement - The replacement doc.
   * @param options - The query options.
   */
  findOneAndReplace(
    ns: string,
    filter: Filter<Document>,
    replacement: Document,
    options?: FindOneAndReplaceOptions
  ): Promise<WithId<Document> | null>;

  /**
   * Find one document and update it with the update operations.
   *
   * @param ns - The namespace to search on.
   * @param filter - The filter.
   * @param update - The update operations doc.
   * @param options - The query options.
   */
  findOneAndUpdate(
    ns: string,
    filter: Filter<Document>,
    update: Document,
    options?: FindOneAndUpdateOptions
  ): Promise<WithId<Document> | null>;

  /**
   * Update one document.
   *
   * @param ns - The namespace to search on.
   * @param filter - The filter used to select the document to update.
   * @param update - The update operations to be applied to the document.
   * @param options - Optional settings for the command.
   */
  updateOne(
    ns: string,
    filter: Filter<Document>,
    update: Document,
    options?: UpdateOptions
  ): Promise<void>;

  /**
   * Replace one document.
   *
   * @param ns - The namespace to search on.
   * @param filter - The filter.
   * @param replacement - The Document that replaces the matching document.
   * @param options - Optional settings for the command.
   */
  replaceOne(
    ns: string,
    filter: Filter<Document>,
    replacement: Document,
    options?: UpdateOptions
  ): Promise<void>;

  /**
   * Count the number of documents in the collection for the provided filter
   * and options.
   *
   * @param ns - The namespace to search on.
   * @param filter - The filter query.
   * @param options - The query options.
   * @param executionOptions - The execution options.
   */
  count(
    ns: string,
    filter: Filter<Document>,
    options?: CountDocumentsOptions,
    executionOptions?: ExecutionOptionsWithFallbackReadPreference
  ): Promise<number>;

  /**
   * Returns an async iterator of documents sampled from the collection. The
   * underlying cursor is closed when the iteration ends or is stopped early
   * (ie. when the consumer calls `return()` or breaks out of a `for await`
   * loop).
   *
   * @param ns  - The namespace to sample.
   * @param args - The sampling options.
   * @param options - Driver options (ie. maxTimeMs, session, batchSize ...)
   */
  sampleCursor(
    ns: string,
    args?: SampleOptions,
    options?: AggregateOptions & Abortable,
    executionOptions?: ExecutionOptionsWithFallbackReadPreference
  ): AsyncGenerator<Document>;

  /**
   * Sample documents from the collection.
   *
   * @param ns  - The namespace to sample.
   * @param args - The sampling options.
   * @param options - Driver options (ie. maxTimeMs, session, batchSize ...)
   */
  sample(
    ns: string,
    args?: SampleOptions,
    options?: AggregateOptions,
    executionOptions?: ExecutionOptionsWithFallbackReadPreference
  ): Promise<Document[]>;

  /**
   * Fetch shard keys for the collection from the collections config.
   *
   * @param ns - The namespace to try to find shard key for.
   * @param options - The query options.
   * @param executionOptions - The execution options.
   */
  fetchShardKey(
    ns: string,
    options?: FetchShardKeyOptions,
    executionOptions?: ExecutionOptions
  ): Promise<ShardKey | null>;

  /**
   * Names of the sharded collections in a database, read from the
   * collections config with a single query for the whole database.
   *
   * @param databaseName - The database to list sharded collections for.
   * @param executionOptions - The execution options.
   */
  listShardedCollectionNames(
    databaseName: string,
    executionOptions?: ExecutionOptions
  ): Promise<string[]>;

  /*** Insert ***/

  /**
   * Insert a single document into the database.
   *
   * @param ns - The namespace.
   * @param doc - The document to insert.
   * @param options - The options.
   */
  insertOne(
    ns: string,
    doc: Document,
    options?: InsertOneOptions
  ): Promise<InsertOneResult<Document>>;

  /**
   * Inserts multiple documents into the collection.
   *
   * @param ns - The namespace.
   * @param docs - The documents to insert.
   * @param options - The options.
   * @param callback - The callback.
   */
  insertMany(
    ns: string,
    docs: Document[],
    options?: BulkWriteOptions
  ): Promise<InsertManyResult<Document>>;

  /**
   * Performs multiple write operations with controls for order of execution.
   *
   * @param ns Namespace
   * @param operations An array of `bulkWrite()` write operations.
   * @param options `bulkWrite()` options
   *
   * @see {@link https://www.mongodb.com/docs/manual/reference/method/db.collection.bulkWrite/}
   *
   * On failure it rejects with the driver's `MongoBulkWriteError`, with its
   * `result` replaced by a `BulkWriteSummary`.
   */
  bulkWrite(
    ns: string,
    operations: AnyBulkWriteOperation[],
    options: BulkWriteOptions
  ): Promise<BulkWriteSummary>;

  /*** Delete ***/

  /**
   * Delete a single document from the collection.
   *
   * @param ns - The namespace.
   * @param filter - The filter.
   * @param options - The options.
   */
  deleteOne(
    ns: string,
    filter: Filter<Document>,
    options?: DeleteOptions
  ): Promise<DeleteResult>;

  /**
   * Deletes multiple documents from a collection.
   *
   * @param ns - The namespace.
   * @param filter - The filter.
   * @param options - The options.
   */
  deleteMany(
    ns: string,
    filter: Filter<Document>,
    options?: DeleteOptions
  ): Promise<DeleteResult>;

  /**
   * Helper method to check whether or not error is caused by dataService
   * operation being aborted
   *
   * @param error The error to check.
   */
  isCancelError(error: unknown): error is Error;

  /**
   * Create a new data encryption key (DEK) using the ClientEncryption
   * helper class.
   */
  createDataKey(provider: string, options?: unknown): Promise<Document>;

  /**
   * Returns current CSFLE status (`enabled` or `disabled`) or `unavailable`
   * when no CSFLE configuration was provided to the dataService.
   *
   * Should default to `unavailable` on unsupported platforms
   */
  getCSFLEMode(): CSFLEMode;

  /**
   * Change current CSFLE status
   */
  setCSFLEEnabled(enabled: boolean): void;

  /**
   * @see CSFLECollectionTracker.isUpdateAllowed
   */
  isUpdateAllowed: IsUpdateAllowedMethod;

  /**
   * @see CSFLECollectionTracker.knownSchemaForCollection
   */
  knownSchemaForCollection: KnownSchemaForCollectionMethod;

  /**
   * Returns a list of configured KMS providers for the current connection
   */
  configuredKMSProviders(): string[];

  /**
   * Register reauthentication handlers with this DataService instance.
   */
  addReauthenticationHandler(handler: ReauthenticationHandler): void;

  /**
   * Return the current state of ConnectionOptions secrets, which may have changed
   * since connecting (e.g. OIDC tokens). The `connectionInfoSecretsChanged` event
   * is being emitted when this value changes.
   */
  getUpdatedSecrets(): Promise<UpdatedSecrets>;

  /**
   * Runs the update within a transactions, only
   * modifying a subset of the documents matched by the filter.
   * It returns a list of the changed documents, or a serverError.
   */
  previewUpdate(
    ns: string,
    filter: Document,
    update: UpdateExpression,
    executionOptions?: UpdatePreviewExecutionOptions
  ): Promise<UpdatePreview>;

  /**
   * Updates multiple documents from a collection.
   *
   * @param ns - The namespace.
   * @param filter - The filter.
   * @param update - The update.
   * @param options - The options.
   */
  updateMany(
    ns: string,
    filter: Filter<Document>,
    update: UpdateFilter<Document>,
    options?: UpdateOptions
  ): Promise<UpdateResult>;

  /*** Streams ***/

  /**
   * List all the named stream processors.
   */
  listStreamProcessors(filter?: Document): Promise<StreamProcessor[]>;

  /**
   * Start the specified stream processor
   *
   * @param name processor name
   */
  startStreamProcessor(name: string): Promise<void>;

  /**
   * Stop the specified stream processor
   *
   * @param name processor name
   */
  stopStreamProcessor(name: string): Promise<void>;

  /**
   * Drop the specified stream processor
   *
   * @param name processor name
   */
  dropStreamProcessor(name: string): Promise<void>;
}

export default DataService;
