import { EJSON } from 'bson';
import {
  AtlasUserDataBackend,
  UserData,
  ipcUserDataBackend,
  type UserDataBackend,
} from '@mongodb-js/compass-user-data';
import type { AtlasService } from '@mongodb-js/atlas-service/provider';
import { RecentQuerySchema, FavoriteQuerySchema } from './query-storage-schema';
import { PipelineSchema } from './pipeline-storage-schema';
import {
  BaseCompassRecentQueryStorage,
  BaseCompassFavoriteQueryStorage,
} from './base-query-storage';
import { BaseCompassPipelineStorage } from './base-pipeline-storage';

export type WebStorageOptions = {
  orgId: string;
  projectId: string;
  atlasService: AtlasService;
};

export type ElectronStorageOptions = {
  backend?: UserDataBackend;
};

const atlasBackend = ({ orgId, projectId, atlasService }: WebStorageOptions) =>
  new AtlasUserDataBackend(atlasService, { orgId, projectId });

// Local files are indented so they stay readable on disk
const ejson = (space?: number) => ({
  serialize: (content: unknown) => EJSON.stringify(content, undefined, space),
  deserialize: (content: string) => EJSON.parse(content),
});

export function createWebRecentQueryStorage(options: WebStorageOptions) {
  return new BaseCompassRecentQueryStorage(
    new UserData(
      RecentQuerySchema,
      'RecentQueries',
      atlasBackend(options),
      ejson()
    )
  );
}

export function createWebFavoriteQueryStorage(options: WebStorageOptions) {
  return new BaseCompassFavoriteQueryStorage(
    new UserData(
      FavoriteQuerySchema,
      'FavoriteQueries',
      atlasBackend(options),
      ejson()
    )
  );
}

export function createWebPipelineStorage(options: WebStorageOptions) {
  return new BaseCompassPipelineStorage(
    new UserData(
      PipelineSchema,
      'SavedPipelines',
      atlasBackend(options),
      ejson()
    )
  );
}

export function createElectronRecentQueryStorage({
  backend = ipcUserDataBackend,
}: ElectronStorageOptions = {}) {
  return new BaseCompassRecentQueryStorage(
    new UserData(RecentQuerySchema, 'RecentQueries', backend, ejson(2))
  );
}

export function createElectronFavoriteQueryStorage({
  backend = ipcUserDataBackend,
}: ElectronStorageOptions = {}) {
  return new BaseCompassFavoriteQueryStorage(
    new UserData(FavoriteQuerySchema, 'FavoriteQueries', backend, ejson(2))
  );
}

export function createElectronPipelineStorage({
  backend = ipcUserDataBackend,
}: ElectronStorageOptions = {}) {
  return new BaseCompassPipelineStorage(
    new UserData(PipelineSchema, 'SavedPipelines', backend)
  );
}
