import type { UserDataBackend, UserDataType } from './user-data';
import { isUserScopedUserDataType } from './user-data';

export type AuthenticatedFetch = (
  url: RequestInfo | URL,
  options?: RequestInit
) => Promise<Response>;

// This type exists to avoid a circular dependency between user-data and atlas-service.
export type AtlasServiceLike = {
  userDataEndpoint: (
    orgId: string,
    projectId: string,
    dataType: UserDataType,
    id?: string
  ) => string;
  userScopedUserDataEndpoint: (dataType: UserDataType) => string;
  authenticatedFetch: AuthenticatedFetch;
};

type AtlasProject = { orgId: string; projectId: string };

function isNotFound(error: unknown): boolean {
  return (error as { statusCode?: unknown } | null)?.statusCode === 404;
}

/**
 * Keeps user data in the Atlas user-data service. Project-scoped types need
 * the org and project; user-scoped ones (AppPreferences) do not.
 */
export class AtlasUserDataBackend implements UserDataBackend {
  private readonly atlasService: AtlasServiceLike;
  private readonly project?: AtlasProject;

  constructor(atlasService: AtlasServiceLike, project?: AtlasProject) {
    this.atlasService = atlasService;
    this.project = project;
  }

  private endpoint(type: UserDataType, id?: string): string {
    // TODO: update endpoints to reflect the merged api endpoints https://jira.mongodb.org/browse/CLOUDP-329716
    if (isUserScopedUserDataType(type)) {
      return this.atlasService.userScopedUserDataEndpoint(type);
    }
    if (!this.project) {
      throw new Error(`${type} user data needs an Atlas org and project`);
    }
    return this.atlasService.userDataEndpoint(
      this.project.orgId,
      this.project.projectId,
      type,
      id
    );
  }

  async list(type: UserDataType): Promise<string[]> {
    const response = await this.atlasService.authenticatedFetch(
      this.endpoint(type),
      { method: 'GET' }
    );
    const docs: unknown = await response.json();
    if (!Array.isArray(docs)) {
      throw new Error(`Expected a list of ${type} user data documents`);
    }
    return (docs as { data: string }[]).map(({ data }) => data);
  }

  async get(type: UserDataType, id: string): Promise<string | undefined> {
    try {
      const response = await this.atlasService.authenticatedFetch(
        this.endpoint(type, id),
        { method: 'GET' }
      );
      return ((await response.json()) as { data: string }).data;
    } catch (error) {
      if (isNotFound(error)) {
        return undefined;
      }
      throw error;
    }
  }

  async update(type: UserDataType, id: string, data: string): Promise<void> {
    await this.atlasService.authenticatedFetch(this.endpoint(type, id), {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ data, createdAt: new Date() }),
    });
  }

  async delete(type: UserDataType, id: string): Promise<void> {
    await this.atlasService.authenticatedFetch(this.endpoint(type, id), {
      method: 'DELETE',
    });
  }
}
