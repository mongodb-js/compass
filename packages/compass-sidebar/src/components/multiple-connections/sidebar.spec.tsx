import React from 'react';
import { expect } from 'chai';
import sinon from 'sinon';
import type {
  RenderConnectionsOptions,
  RenderWithConnectionsHookResult,
} from '@mongodb-js/testing-library-compass';
import {
  createPluginTestHelpers,
  screen,
  waitFor,
  within,
  userEvent,
} from '@mongodb-js/testing-library-compass';
import type { WorkspaceTab } from '@mongodb-js/workspace-info';
import { WorkspacesProvider } from '@mongodb-js/compass-workspaces';
import type { WorkspacesService } from '@mongodb-js/compass-workspaces/provider';
import { WorkspacesServiceProvider } from '@mongodb-js/compass-workspaces/provider';
import { TestMongoDBInstanceManager } from '@mongodb-js/compass-app-stores/provider';
import { ConnectionImportExportProvider } from '@mongodb-js/compass-connection-import-export';
import type { ConnectionInfo } from '@mongodb-js/compass-connections/provider';
import { palette } from '@mongodb-js/compass-components';
import {
  InMemoryConnectionStorage,
  InMemoryFolderStorage,
  type Folder,
} from '@mongodb-js/connection-storage/provider';
import type AppRegistry from '@mongodb-js/compass-app-registry';
import {
  AtlasClusterConnectionsOnlyProvider,
  CompassSidebarPlugin,
} from '../../index';
import MultipleConnectionSidebar from './sidebar';

// `getComputedStyle` reports colors as rgb(), never as the hex they were set as.
const toRgb = (hex: string) => {
  const value = parseInt(hex.replace('#', ''), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
};

const savedFavoriteConnection: ConnectionInfo = {
  id: '12345',
  connectionOptions: {
    connectionString: 'mongodb://localhost:12345/',
  },
  favorite: {
    name: 'localhost',
    color: 'color2',
  },
  savedConnectionType: 'favorite',
};

const savedRecentConnection: ConnectionInfo = {
  id: '54321',
  connectionOptions: {
    connectionString: 'mongodb://localhost:27020/',
  },
};

describe('Multiple Connections Sidebar Component', function () {
  let appRegistry: sinon.SinonSpiedInstance<AppRegistry>;
  let track: sinon.SinonStub;
  let connectionsStoreActions: sinon.SinonSpiedInstance<
    RenderWithConnectionsHookResult['connectionsStore']['actions']
  >;
  let workspace: sinon.SinonSpiedInstance<WorkspacesService>;

  const instancesManager = new TestMongoDBInstanceManager({
    _id: '1',
    status: 'ready',
    genuineMongoDB: {
      serverName: 'mongodb',
      isGenuine: true,
    },
    build: {
      isEnterprise: true,
      version: '7.0.1',
    },
    dataLake: {
      isDataLake: false,
      version: '',
    },
    topologyDescription: {
      servers: [],
      setName: '',
      type: 'LoadBalanced',
    },
    databasesStatus: 'ready',
    databases: [
      {
        _id: 'db_ready',
        name: 'db_ready',
        collectionsStatus: 'ready',
        collections: [
          {
            _id: 'coll_ready',
            name: 'coll_ready',
            type: 'collection',
          },
        ],
      },
    ] as any,
  });

  const { renderWithConnections } = createPluginTestHelpers(
    CompassSidebarPlugin.withMockServices({ instancesManager })
  );

  function doRender(
    activeWorkspace: WorkspaceTab | null = null,
    connections: ConnectionInfo[] | 'no-preload' = [savedFavoriteConnection],
    atlasClusterConnectionsOnly: boolean | undefined = undefined,
    renderOptions: Partial<RenderConnectionsOptions> = {}
  ) {
    workspace = sinon.spy({
      openMyQueriesWorkspace: () => undefined,
      openShellWorkspace: () => undefined,
      openPerformanceWorkspace: () => undefined,
    }) as any;

    let component = (
      <ConnectionImportExportProvider>
        <WorkspacesProvider
          value={[
            {
              name: 'My Queries',
              content: () => null,
              header: () => null as any,
              provider: (() => null) as any,
            },
            {
              name: 'Performance',
              content: () => null,
              header: () => null as any,
              provider: (() => null) as any,
            },
          ]}
        >
          <WorkspacesServiceProvider value={workspace}>
            <MultipleConnectionSidebar
              activeWorkspace={activeWorkspace}
            ></MultipleConnectionSidebar>
          </WorkspacesServiceProvider>
        </WorkspacesProvider>
      </ConnectionImportExportProvider>
    );

    if (atlasClusterConnectionsOnly !== undefined) {
      component = (
        <AtlasClusterConnectionsOnlyProvider
          value={atlasClusterConnectionsOnly}
        >
          {component}
        </AtlasClusterConnectionsOnlyProvider>
      );
    }

    const result = renderWithConnections(component, {
      ...renderOptions,
      connections,
      connectFn() {
        return {
          currentOp() {
            return {};
          },
          top() {
            return {};
          },
          getConnectionOptions() {
            return {};
          },
        } as any;
      },
    });
    track = result.track;
    appRegistry = sinon.spy(result.globalAppRegistry);
    connectionsStoreActions = sinon.spy(result.connectionsStore.actions);
    return result;
  }

  afterEach(function () {
    sinon.restore();
  });

  describe('top level general navigation', function () {
    beforeEach(function () {
      // These tests expect only one connection on the screen
      doRender(undefined, [savedFavoriteConnection]);
    });

    it('should have settings button and it emits open-compass-settings on click', () => {
      const settingsBtn = screen.getByTitle('Settings');
      expect(settingsBtn).to.be.visible;

      userEvent.click(settingsBtn);

      expect(appRegistry.emit).to.have.been.calledWith('open-compass-settings');
    });

    it('should have "My Queries" navigation item and it should the workspace on click', () => {
      const navItem = screen.getByText('My Queries');
      expect(navItem).to.be.visible;

      userEvent.click(navItem);

      expect(workspace.openMyQueriesWorkspace).to.have.been.called;
    });

    it('should have a connections list with connection related actions', function () {
      const listHeader = screen.getByText('Connections');
      expect(listHeader).to.be.visible;

      const collapseAllConnectionsBtn = screen.getByLabelText(
        'Collapse all connections'
      );
      expect(collapseAllConnectionsBtn).to.be.visible;

      const addNewConnectionsBtn = screen.getByLabelText('Add new connection');
      expect(addNewConnectionsBtn).to.be.visible;
    });

    it('should show connection import export action in connection list header', function () {
      expect(screen.getByLabelText('Show actions')).to.be.visible;

      userEvent.click(screen.getByLabelText('Show actions'));
      expect(screen.getByText('Import connections')).to.be.visible;
      expect(screen.getByText('Export connections')).to.be.visible;
    });
  });

  describe("'Connections ' header", function () {
    context('by default', () => {
      it("shows 'Connections' in header and search bar", () => {
        doRender(undefined, [savedFavoriteConnection, savedRecentConnection]);
        expect(screen.getByTestId('connections-header').textContent).to.equal(
          'Connections(2)'
        );
        expect(
          screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search' })
            .placeholder
        ).to.equal('Search connections');
      });
    });
    context('when is atlas clusters only', () => {
      it("shows 'Clusters' in header and search bar", () => {
        doRender(
          undefined,
          [savedFavoriteConnection, savedRecentConnection],
          true
        );
        expect(screen.getByTestId('connections-header').textContent).to.equal(
          'Clusters(2)'
        );
        expect(
          screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search' })
            .placeholder
        ).to.equal('Search clusters');
      });
    });

    it('should have context-menu with expected actions', function () {
      doRender(undefined, []);
      const header = screen.getByTestId('connections-header');
      userEvent.click(header, { button: 2 });
      const menu = screen.getByTestId('context-menu');
      expect(within(menu).getByTestId('menu-group-0-item-0')).to.have.text(
        'Collapse all connections'
      );
      expect(within(menu).getByTestId('menu-group-0-item-1')).to.have.text(
        'Create folder'
      );
      expect(within(menu).getByTestId('menu-group-0-item-2')).to.have.text(
        'Add new connection'
      );
      expect(within(menu).getByTestId('menu-group-0-item-3')).to.have.text(
        'Import connections'
      );
      expect(within(menu).getByTestId('menu-group-0-item-4')).to.have.text(
        'Export connections'
      );
    });
  });

  describe('connections list', function () {
    it('should display a loading state while connections are not loaded yet', function () {
      doRender(null, 'no-preload');
      expect(screen.getByTestId('connections-placeholder')).to.be.visible;
      expect(screen.getByRole('searchbox', { name: 'Search' })).to.have.attr(
        'aria-disabled',
        'true'
      );
      expect(
        screen.getByRole('button', { name: 'Filter connections' })
      ).to.have.attr('aria-disabled', 'true');
    });

    context('when there are no connections', function () {
      it('should display an empty state with a CTA to add new connection', function () {
        doRender(undefined, []);

        expect(() => screen.getByRole('tree')).to.throw();

        const ctaText = screen.getByText(
          'You have not connected to any deployments.'
        );
        expect(ctaText).to.be.visible;

        const addNewConnectionBtn = screen.getByTestId(
          'add-new-connection-button'
        );
        expect(addNewConnectionBtn).to.be.visible;

        userEvent.click(addNewConnectionBtn);
        // Connect button in the form modal
        expect(screen.getByRole('button', { name: 'Save & Connect' })).to.be
          .visible;
      });
    });

    context('when there are some connections', function () {
      const renderAndWaitForNavigationTree = async (
        ...[activeTab, connections]: Parameters<typeof doRender>
      ) => {
        const result = doRender(
          activeTab,
          connections ?? [savedFavoriteConnection, savedRecentConnection]
        );
        await waitFor(() => screen.getByRole('tree'));
        return result;
      };

      const connectAndNotifyInstanceManager = async (
        connectionInfo: ConnectionInfo
      ) => {
        await connectionsStoreActions.connect(connectionInfo);
        instancesManager.emit(
          'instance-started',
          connectionInfo.id,
          instancesManager.getMongoDBInstanceForConnection()
        );
      };

      it('should not render the empty CTA and instead render the connections tree', async function () {
        await renderAndWaitForNavigationTree(undefined);
        const connectionNavigationItems = screen.getAllByRole('treeitem');
        expect(connectionNavigationItems).to.have.lengthOf(2);
        expect(connectionNavigationItems[0]).to.have.attribute(
          'data-id',
          savedFavoriteConnection.id
        );
        expect(connectionNavigationItems[1]).to.have.attribute(
          'data-id',
          savedRecentConnection.id
        );
      });

      context('on hover of connection navigation item', function () {
        it('should display actions for favorite item', async function () {
          await renderAndWaitForNavigationTree();
          const favoriteItem = screen.getByTestId(savedFavoriteConnection.id);
          expect(favoriteItem).to.be.visible;

          userEvent.hover(
            within(favoriteItem).getByTestId('base-navigation-item')
          );

          const moreActions =
            within(favoriteItem).getByLabelText('Show actions');
          expect(moreActions).to.be.visible;

          userEvent.click(moreActions);
          const editAction = screen.getByText('Edit connection');
          expect(editAction).to.be.visible;

          const copyAction = screen.getByText('Copy connection string');
          expect(copyAction).to.be.visible;

          // Unfavorite because the connection is already a favorite
          const favAction = screen.getByText('Unfavorite connection');
          expect(favAction).to.be.visible;

          const duplicateAction = screen.getByText('Duplicate connection');
          expect(duplicateAction).to.be.visible;

          const removeAction = screen.getByText('Remove connection');
          expect(removeAction).to.be.visible;
        });

        it('should display actions for non-favorite item', async function () {
          await renderAndWaitForNavigationTree();
          const nonFavoriteItem = screen.getByTestId(savedRecentConnection.id);
          expect(nonFavoriteItem).to.be.visible;

          userEvent.hover(
            within(nonFavoriteItem).getByTestId('base-navigation-item')
          );

          const moreActions =
            within(nonFavoriteItem).getByLabelText('Show actions');
          expect(moreActions).to.be.visible;

          userEvent.click(moreActions);
          const editAction = screen.getByText('Edit connection');
          expect(editAction).to.be.visible;

          const copyAction = screen.getByText('Copy connection string');
          expect(copyAction).to.be.visible;

          // Favorite because the connection is not yet a favorite
          const favAction = screen.getByText('Favorite connection');
          expect(favAction).to.be.visible;

          const duplicateAction = screen.getByText('Duplicate connection');
          expect(duplicateAction).to.be.visible;

          const removeAction = screen.getByText('Remove connection');
          expect(removeAction).to.be.visible;
        });
      });

      context('when connected', function () {
        it('should render the connected connections expanded', async () => {
          await renderAndWaitForNavigationTree({
            id: '123',
            type: 'Databases',
            connectionId: savedFavoriteConnection.id,
          });

          await connectAndNotifyInstanceManager(savedFavoriteConnection);

          const connectedItem = screen.getByTestId(savedFavoriteConnection.id);
          expect(connectedItem).to.exist;

          expect(connectedItem).to.have.attribute('aria-expanded', 'true');
        });

        it('should display actions for connected item', async () => {
          await renderAndWaitForNavigationTree();

          await connectAndNotifyInstanceManager(savedFavoriteConnection);

          const connectedItem = screen.getByTestId(savedFavoriteConnection.id);

          userEvent.hover(
            within(connectedItem).getByTestId('base-navigation-item')
          );

          expect(within(connectedItem).getByLabelText('Open MongoDB shell')).to
            .be.visible;
          expect(within(connectedItem).getByLabelText('Create database')).to.be
            .visible;

          userEvent.click(within(connectedItem).getByLabelText('Show actions'));

          expect(screen.getByText('View performance metrics')).to.be.visible;
          expect(screen.getByText('Show connection info')).to.be.visible;
          expect(screen.getByText('Disconnect')).to.be.visible;

          expect(screen.getByText('Copy connection string')).to.be.visible;
          // because it is already a favorite
          expect(screen.getByText('Unfavorite connection')).to.be.visible;
          expect(screen.getByText('Duplicate connection')).to.be.visible;
          expect(screen.getByText('Remove connection')).to.be.visible;
        });

        it('should render the only connected connections when toggled', async () => {
          await renderAndWaitForNavigationTree();

          const favoriteConnectionId = savedFavoriteConnection.id;
          const recentConnectionId = savedRecentConnection.id;

          expect(screen.queryByTestId(favoriteConnectionId)).to.be.visible;
          expect(screen.queryByTestId(recentConnectionId)).to.be.visible;

          userEvent.click(screen.getByLabelText('Filter connections'));

          userEvent.click(
            screen.getByLabelText('Show only active connections'),
            undefined,
            { skipPointerEventsCheck: true }
          );

          expect(screen.queryByTestId(favoriteConnectionId)).to.be.null;
          expect(screen.queryByTestId(recentConnectionId)).to.be.null;

          await connectAndNotifyInstanceManager(savedFavoriteConnection);
          await waitFor(() => {
            expect(screen.getByTestId(favoriteConnectionId)).to.be.visible;
          });
          expect(screen.queryByTestId(recentConnectionId)).to.be.null;

          await connectAndNotifyInstanceManager(savedRecentConnection);
          await waitFor(() => {
            expect(screen.getByTestId(recentConnectionId)).to.be.visible;
          });
          expect(screen.getByTestId(favoriteConnectionId)).to.be.visible;
        });

        it('should say nothing matched when search matches nothing, and restore the list when cleared', async function () {
          await renderAndWaitForNavigationTree();

          expect(screen.getByRole('tree')).to.be.visible;

          const searchInput = screen.getByRole('searchbox', { name: 'Search' });
          userEvent.type(searchInput, 'zzz_no_match_zzz');

          await waitFor(() => {
            expect(screen.getByText('No results found')).to.be.visible;
          });
          expect(screen.queryByTestId(savedFavoriteConnection.id)).to.be.null;

          userEvent.clear(searchInput);

          await waitFor(() => {
            expect(screen.getByTestId(savedFavoriteConnection.id)).to.be
              .visible;
          });
        });

        context('and performing actions', function () {
          beforeEach(async function () {
            await renderAndWaitForNavigationTree({
              id: '1234',
              type: 'Databases',
              connectionId: savedFavoriteConnection.id,
            });
            await connectAndNotifyInstanceManager(savedFavoriteConnection);
          });

          it('should open create database modal when clicked on create database action', function () {
            const connectionItem = screen.getByTestId(
              savedFavoriteConnection.id
            );
            userEvent.hover(
              within(connectionItem).getByTestId('base-navigation-item')
            );

            userEvent.click(
              within(connectionItem).getByLabelText('Create database')
            );

            expect(appRegistry.emit).to.have.been.calledWith(
              'open-create-database',
              {
                connectionId: savedFavoriteConnection.id,
              }
            );
          });

          it('should open shell workspace when clicked on open shell action', async function () {
            const connectionItem = screen.getByTestId(
              savedFavoriteConnection.id
            );
            userEvent.hover(
              within(connectionItem).getByTestId('base-navigation-item')
            );

            userEvent.click(screen.getByLabelText('Open MongoDB shell'));

            expect(workspace.openShellWorkspace).to.have.been.calledWith(
              savedFavoriteConnection.id,
              {
                newTab: true,
                initialEvaluate: undefined,
                initialInput: undefined,
              }
            );

            await waitFor(() => {
              expect(track).to.have.been.calledWith('Open Shell');
            });
          });

          it('should open performance workspace when clicked on view performance action', function () {
            const connectionItem = screen.getByTestId(
              savedFavoriteConnection.id
            );
            userEvent.hover(
              within(connectionItem).getByTestId('base-navigation-item')
            );

            userEvent.click(
              within(connectionItem).getByLabelText('Show actions')
            );

            userEvent.click(screen.getByText('View performance metrics'));

            expect(workspace.openPerformanceWorkspace).to.have.been.calledWith(
              savedFavoriteConnection.id
            );
          });

          it('should open connection info modal when clicked on show connection info action', function () {
            const connectionItem = screen.getByTestId(
              savedFavoriteConnection.id
            );
            userEvent.hover(
              within(connectionItem).getByTestId('base-navigation-item')
            );

            userEvent.click(
              within(connectionItem).getByLabelText('Show actions')
            );

            userEvent.click(screen.getByText('Show connection info'));

            expect(screen.getByTestId('connection-info-modal')).to.be.visible;
          });

          it('should disconnect when clicked on disconnect action', function () {
            const connectionItem = screen.getByTestId(
              savedFavoriteConnection.id
            );
            userEvent.hover(
              within(connectionItem).getByTestId('base-navigation-item')
            );

            userEvent.click(
              within(connectionItem).getByLabelText('Show actions')
            );

            userEvent.click(screen.getByText('Disconnect'));

            expect(connectionsStoreActions.disconnect).to.have.been.called;
          });

          it('should not connect when the user tries to expand an inactive connection', function () {
            const connectionItem = screen.getByTestId(savedRecentConnection.id);

            userEvent.click(
              within(connectionItem).getByLabelText('Caret Right Icon')
            );
            expect(connectionsStoreActions.connect).to.not.be.calledWith(
              savedRecentConnection
            );
          });

          it('should open edit connection modal when clicked on edit connection action', function () {
            // note that we only click on non-connected item because for
            // connected item we cannot edit connection
            const connectionItem = screen.getByTestId(savedRecentConnection.id);
            userEvent.hover(
              within(connectionItem).getByTestId('base-navigation-item')
            );

            userEvent.click(
              within(connectionItem).getByLabelText('Show actions')
            );

            userEvent.click(screen.getByText('Edit connection'));

            expect(screen.getByText('Edit Connection String')).to.be.visible;
          });

          it('should copy connection string onto clipboard when clicked on copy connection string action', async function () {
            const connectionItem = screen.getByTestId(
              savedFavoriteConnection.id
            );
            userEvent.hover(
              within(connectionItem).getByTestId('base-navigation-item')
            );

            userEvent.click(
              within(connectionItem).getByLabelText('Show actions')
            );

            userEvent.click(screen.getByText('Copy connection string'));

            await waitFor(() => {
              expect(screen.getByText('Copied to clipboard.')).to.be.visible;
            });
          });

          it('should unfavorite/favorite connection when clicked on favorite/unfavorite action', async function () {
            const connectionItem = screen.getByTestId(
              savedFavoriteConnection.id
            );
            userEvent.hover(
              within(connectionItem).getByTestId('base-navigation-item')
            );

            userEvent.click(
              within(connectionItem).getByLabelText('Show actions')
            );

            userEvent.click(screen.getByText('Unfavorite connection'));

            await waitFor(() => {
              expect(
                connectionsStoreActions.toggleFavoritedConnectionStatus
              ).to.have.been.calledWithExactly(savedFavoriteConnection.id);
            });
          });

          it('should open a connection form when clicked on duplicate action', function () {
            const connectionItem = screen.getByTestId(
              savedFavoriteConnection.id
            );
            userEvent.hover(
              within(connectionItem).getByTestId('base-navigation-item')
            );

            userEvent.click(
              within(connectionItem).getByLabelText('Show actions')
            );

            userEvent.click(screen.getByText('Duplicate connection'));

            // We see the connect button in the form modal
            expect(screen.getByRole('button', { name: 'Save & Connect' })).to.be
              .visible;

            // Connection string is pre-filled with a duplicate
            expect(screen.getByRole('textbox', { name: 'URI' })).to.have.value(
              savedFavoriteConnection.connectionOptions.connectionString
            );
          });

          it('should disconnect and remove the connection when clicked on remove action', async function () {
            const connectionItem = screen.getByTestId(
              savedFavoriteConnection.id
            );
            userEvent.hover(
              within(connectionItem).getByTestId('base-navigation-item')
            );

            userEvent.click(
              within(connectionItem).getByLabelText('Show actions')
            );

            userEvent.click(screen.getByText('Remove connection'));

            await waitFor(() => {
              expect(
                connectionsStoreActions.removeConnection
              ).to.have.been.calledWithExactly(savedFavoriteConnection.id);
            });

            await waitFor(() => {
              return expect(screen.getAllByRole('treeitem')).to.have.lengthOf(
                1
              );
            });
          });
        });
      });

      context('folders', function () {
        let folderStorage: InMemoryFolderStorage;

        beforeEach(async function () {
          folderStorage = new InMemoryFolderStorage();
          doRender(undefined, [savedFavoriteConnection], undefined, {
            folderStorage,
            preferences: { enableFoldersForConnections: true },
          });
          await waitFor(() => screen.getByRole('tree'));
        });

        const addConnectionToNewFolder = async (name: string) => {
          const item = screen.getByTestId(savedFavoriteConnection.id);
          userEvent.hover(within(item).getByTestId('base-navigation-item'));
          userEvent.click(within(item).getByLabelText('Show actions'));
          userEvent.click(screen.getByText('Move to folder'));
          userEvent.click(screen.getByText('Create new folder'));

          const input = await screen.findByLabelText('Folder name');
          userEvent.type(input, name);
          userEvent.click(screen.getByRole('button', { name: 'Create' }));
        };

        it('creates a folder and moves the connection into it', async function () {
          await addConnectionToNewFolder('Work');

          const folderItem = await screen.findByText('Work');
          expect(folderItem).to.be.visible;

          const { folders, assignments } = await folderStorage.load();
          expect(folders).to.have.lengthOf(1);
          expect(folders[0].name).to.equal('Work');
          expect(assignments).to.deep.equal({
            [savedFavoriteConnection.id]: folders[0].id,
          });
        });

        it('expands the new folder after moving the connection into it', async function () {
          await addConnectionToNewFolder('Work');

          const { folders } = await folderStorage.load();
          await waitFor(() => {
            expect(screen.getByTestId(folders[0].id)).to.have.attribute(
              'aria-expanded',
              'true'
            );
          });
        });

        it('shows an error and keeps the tree unchanged when the folder can not be saved', async function () {
          sinon.stub(folderStorage, 'save').rejects(new Error('disk full'));

          await addConnectionToNewFolder('Work');

          expect(await screen.findByText('Failed to create folder')).to.be
            .visible;
          expect(screen.getByText('disk full')).to.be.visible;
          expect(screen.getAllByRole('treeitem')).to.have.lengthOf(1);
          expect((await folderStorage.load()).folders).to.be.empty;
        });

        it('keeps the new folder and shows an error when the connection can not be moved', async function () {
          // First save creates the folder, second one moves the connection
          sinon
            .stub(folderStorage, 'save')
            .callThrough()
            .onSecondCall()
            .rejects(new Error('disk full'));

          await addConnectionToNewFolder('Work');

          expect(
            await screen.findByText('Failed to move connection(s) to folder')
          ).to.be.visible;
          expect(screen.getByText('disk full')).to.be.visible;

          const { folders, assignments } = await folderStorage.load();
          expect(folders.map(({ name }) => name)).to.deep.equal(['Work']);
          expect(assignments).to.deep.equal({});
          expect(screen.getByTestId(folders[0].id)).to.have.text('Work');
        });
      });

      context('create folder modal', function () {
        let folderStorage: InMemoryFolderStorage;

        const typeInSearch = (text: string) =>
          userEvent.type(
            within(screen.getByTestId('folder-modal')).getByPlaceholderText(
              'Filter by name…'
            ),
            text
          );

        beforeEach(async function () {
          folderStorage = new InMemoryFolderStorage({
            folders: [{ id: 'personal', name: 'Personal' }],
            assignments: { [savedFavoriteConnection.id]: 'personal' },
          });
          doRender(
            undefined,
            [savedFavoriteConnection, savedRecentConnection],
            undefined,
            {
              folderStorage,
              preferences: { enableFoldersForConnections: true },
            }
          );
          await waitFor(() => screen.getByRole('tree'));

          userEvent.click(screen.getByLabelText('Create folder'));
          userEvent.type(await screen.findByLabelText('Folder name'), 'Work');
          userEvent.click(screen.getByText('Create and add connections'));
          await screen.findByText('Manage Connections');
        });

        it('creates the folder before connections are picked', async function () {
          const { folders, assignments } = await folderStorage.load();
          expect(folders.map(({ name }) => name)).to.deep.equal([
            'Personal',
            'Work',
          ]);
          expect(assignments).to.deep.equal({
            [savedFavoriteConnection.id]: 'personal',
          });
        });

        it("shows the connection's current folder", function () {
          expect(
            screen.getByTestId(`select-list-item-${savedFavoriteConnection.id}`)
          ).to.contain.text('Personal');
          expect(
            screen.getByTestId(`select-list-item-${savedRecentConnection.id}`)
          ).not.to.contain.text('Personal');
        });

        it('lists connections with a favorite icon', function () {
          expect(
            within(
              screen.getByTestId(
                `select-list-item-${savedFavoriteConnection.id}`
              )
            ).getByLabelText('Favorite Icon')
          ).to.exist;
          expect(
            within(
              screen.getByTestId(`select-list-item-${savedRecentConnection.id}`)
            ).getByLabelText('Outline Favorite Icon')
          ).to.exist;
        });

        it('moves the selected connections into the folder', async function () {
          const addButton = screen
            .getByText('Add connections')
            .closest('button');
          expect(addButton).to.have.attribute('aria-disabled', 'true');

          userEvent.click(
            screen.getByTestId(`select-${savedRecentConnection.id}`),
            undefined,
            { skipPointerEventsCheck: true }
          );
          userEvent.click(screen.getByText('Add connections'));

          await waitFor(() => {
            expect(screen.getByTestId('folder-modal')).to.not.have.attribute(
              'open'
            );
          });
          const { folders, assignments } = await folderStorage.load();
          const workId = folders.find(({ name }) => name === 'Work')?.id;
          expect(assignments).to.deep.equal({
            [savedFavoriteConnection.id]: 'personal',
            [savedRecentConnection.id]: workId,
          });
          await waitFor(() => {
            expect(screen.getByTestId(workId!)).to.have.attribute(
              'aria-expanded',
              'true'
            );
          });
        });

        it('closes without moving connections on skip', async function () {
          userEvent.click(screen.getByText('Skip'));

          await waitFor(() => {
            expect(screen.getByTestId('folder-modal')).to.not.have.attribute(
              'open'
            );
          });
          expect((await folderStorage.load()).assignments).to.deep.equal({
            [savedFavoriteConnection.id]: 'personal',
          });
        });

        it('filters connections by name', function () {
          typeInSearch('27020');
          expect(
            screen.queryByTestId(
              `select-list-item-${savedFavoriteConnection.id}`
            )
          ).to.not.exist;
          expect(
            screen.getByTestId(`select-list-item-${savedRecentConnection.id}`)
          ).to.exist;

          typeInSearch('nope');
          expect(screen.getByTestId('no-search-results')).to.have.text(
            'No results found'
          );
        });

        it('keeps selections hidden by the search', async function () {
          userEvent.click(
            screen.getByTestId(`select-${savedFavoriteConnection.id}`),
            undefined,
            { skipPointerEventsCheck: true }
          );
          typeInSearch('27020');
          userEvent.click(
            screen.getByTestId(`select-${savedRecentConnection.id}`),
            undefined,
            { skipPointerEventsCheck: true }
          );
          userEvent.click(screen.getByText('Add connections'));

          await waitFor(() => {
            expect(screen.getByTestId('folder-modal')).to.not.have.attribute(
              'open'
            );
          });
          const { folders, assignments } = await folderStorage.load();
          const workId = folders.find(({ name }) => name === 'Work')?.id;
          expect(assignments).to.deep.equal({
            [savedFavoriteConnection.id]: workId,
            [savedRecentConnection.id]: workId,
          });
        });
      });
    });
  });

  describe('connection folders', function () {
    const folders: Folder[] = [{ id: 'folder_1', name: 'Work' }];
    const assignments = { [savedFavoriteConnection.id]: 'folder_1' };

    let folderStorage: InMemoryFolderStorage;
    let connectionStorage: InMemoryConnectionStorage;

    const renderWithFolders = async (
      enableFoldersForConnections: boolean,
      organization = { folders, assignments }
    ) => {
      folderStorage = new InMemoryFolderStorage(organization);
      connectionStorage = new InMemoryConnectionStorage([
        savedFavoriteConnection,
        savedRecentConnection,
      ]);
      const result = doRender(
        null,
        [savedFavoriteConnection, savedRecentConnection],
        undefined,
        {
          folderStorage,
          connectionStorage,
          preferences: { enableFoldersForConnections },
        }
      );
      await waitFor(() => screen.getByRole('tree'));
      return result;
    };

    const openFolderAction = async (action: string) => {
      await waitFor(() => screen.getByText('Work'));
      userEvent.hover(screen.getByText('Work'));
      userEvent.click(
        within(screen.getByTestId('folder_1')).getByTitle('Show actions')
      );
      userEvent.click(screen.getByText(action));
    };

    it('should group connections under folders when the feature flag is enabled', async function () {
      await renderWithFolders(true);

      await waitFor(() => {
        expect(screen.getByTestId('folder_1')).to.have.attribute(
          'aria-level',
          '1'
        );
      });
      expect(screen.getByText('Work')).to.be.visible;
      // The filed connection appears only once expanded; the other stays at the
      // top level.
      expect(screen.queryByTestId(savedFavoriteConnection.id)).not.to.exist;
      expect(screen.getByTestId(savedRecentConnection.id)).to.be.visible;
    });

    it('should show the folder contents when the folder is expanded', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByText('Work'));

      await waitFor(() => {
        expect(screen.getByTestId(savedFavoriteConnection.id)).to.be.visible;
      });
    });

    it('should leave the tree unchanged when the feature flag is disabled', async function () {
      await renderWithFolders(false);

      expect(screen.getByTestId(savedFavoriteConnection.id)).to.be.visible;
      expect(screen.getByTestId(savedRecentConnection.id)).to.be.visible;
      expect(screen.queryByTestId('folder_1')).not.to.exist;
      expect(screen.queryByText('Work')).not.to.exist;
    });

    it('should expand the folder a connection is moved into', async function () {
      await renderWithFolders(true);
      const item = await screen.findByTestId(savedRecentConnection.id);
      expect(screen.getByTestId('folder_1')).to.have.attribute(
        'aria-expanded',
        'false'
      );

      userEvent.hover(within(item).getByTestId('base-navigation-item'));
      userEvent.click(within(item).getByLabelText('Show actions'));
      userEvent.click(screen.getByText('Move to folder'));
      userEvent.click(screen.getByRole('menuitem', { name: 'Work' }));

      await waitFor(() => {
        expect(screen.getByTestId('folder_1')).to.have.attribute(
          'aria-expanded',
          'true'
        );
      });
    });

    it('should collapse a folder when collapse all is triggered', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByText('Work'));
      await waitFor(() => {
        expect(screen.getByTestId('folder_1')).to.have.attribute(
          'aria-expanded',
          'true'
        );
      });

      userEvent.click(screen.getByLabelText('Collapse all connections'));

      await waitFor(() => {
        expect(screen.getByTestId('folder_1')).to.have.attribute(
          'aria-expanded',
          'false'
        );
      });
    });

    it('should not offer the create folder action when the feature flag is disabled', async function () {
      await renderWithFolders(false);

      expect(screen.queryByLabelText('Create folder')).not.to.exist;
    });

    it('should create a folder from the "Create folder" action', async function () {
      await renderWithFolders(true);

      userEvent.click(screen.getByLabelText('Create folder'));

      const input = await screen.findByLabelText('Folder name');
      userEvent.type(input, 'Production');
      userEvent.click(
        screen.getByRole('button', { name: 'Create and add connections' })
      );

      expect(
        await screen.findByText('New folder Production created in sidebar.')
      ).to.be.visible;
      expect(within(screen.getByRole('tree')).getByText('Production')).to.be
        .visible;
    });

    it('should not close the folder modal while the folder is saving', async function () {
      await renderWithFolders(true);
      sinon.stub(folderStorage, 'save').returns(new Promise(() => {}));

      userEvent.click(screen.getByLabelText('Create folder'));
      userEvent.type(await screen.findByLabelText('Folder name'), 'Production');
      userEvent.click(
        screen.getByRole('button', { name: 'Create and add connections' })
      );

      const cancelButton = screen.getByText('Cancel').closest('button');
      expect(cancelButton).to.have.attribute('aria-disabled', 'true');
      userEvent.keyboard('{Escape}');
      expect(screen.getByTestId('folder-modal')).to.have.attribute('open');
    });

    it('should not create a folder whose name duplicates an existing one', async function () {
      await renderWithFolders(true);

      userEvent.click(screen.getByLabelText('Create folder'));

      const input = await screen.findByLabelText('Folder name');
      // Folder names are compared case-insensitively.
      userEvent.type(input, 'work');

      expect(screen.getByText('A folder with this name already exists')).to.be
        .visible;
      expect(
        screen.getByRole('button', { name: 'Create and add connections' })
      ).to.have.attribute('aria-disabled', 'true');

      userEvent.click(
        screen.getByRole('button', { name: 'Create and add connections' })
      );

      expect(screen.queryByText(/folder .* created in sidebar/)).not.to.exist;
    });

    it('should name the whole restricted set when one character is used', async function () {
      await renderWithFolders(true);

      userEvent.click(screen.getByLabelText('Create folder'));
      userEvent.type(await screen.findByLabelText('Folder name'), 'a?b');

      expect(screen.getByText('Folder name can\'t contain / \\ < > : " | ? *.'))
        .to.be.visible;
    });

    it('should rename a folder from its actions menu', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.hover(screen.getByText('Work'));
      userEvent.click(
        within(screen.getByTestId('folder_1')).getByTitle('Show actions')
      );
      userEvent.click(screen.getByText('Rename folder'));

      const input = (await screen.findByLabelText(
        'Folder name'
      )) as HTMLInputElement;
      expect(input.value).to.equal('Work');

      userEvent.clear(input);
      userEvent.type(input, 'Personal');
      userEvent.click(screen.getByRole('button', { name: 'Rename' }));

      expect(await screen.findByText('Folder renamed Work to Personal')).to.be
        .visible;
      expect(screen.getByText('Personal')).to.be.visible;
      expect(screen.queryByText('Work')).not.to.exist;
    });

    it('should move connections into a folder from "Manage connections"', async function () {
      await renderWithFolders(true);
      await openFolderAction('Manage connections');

      expect(await screen.findByText('Manage Connections')).to.be.visible;
      expect(screen.queryByLabelText('Folder name')).not.to.exist;
      expect(screen.getByText('Save').closest('button')).to.have.attribute(
        'aria-disabled',
        'true'
      );

      userEvent.click(
        screen.getByTestId(`select-${savedRecentConnection.id}`),
        undefined,
        { skipPointerEventsCheck: true }
      );
      userEvent.click(screen.getByText('Save'));

      await waitFor(() => {
        expect(screen.getByTestId('folder-modal')).to.not.have.attribute(
          'open'
        );
      });
      expect((await folderStorage.load()).assignments).to.deep.equal({
        [savedFavoriteConnection.id]: 'folder_1',
        [savedRecentConnection.id]: 'folder_1',
      });
    });

    it('should pre-select folder connections in "Manage connections" and remove deselected ones', async function () {
      await renderWithFolders(true);
      await openFolderAction('Manage connections');
      await screen.findByText('Manage Connections');

      const favoriteCheckbox = screen.getByTestId(
        `select-${savedFavoriteConnection.id}`
      );
      expect(favoriteCheckbox).to.have.property('checked', true);
      expect(
        screen.getByTestId(`select-${savedRecentConnection.id}`)
      ).to.have.property('checked', false);

      userEvent.click(favoriteCheckbox, undefined, {
        skipPointerEventsCheck: true,
      });
      userEvent.click(
        screen.getByTestId(`select-${savedRecentConnection.id}`),
        undefined,
        { skipPointerEventsCheck: true }
      );
      userEvent.click(screen.getByText('Save'));

      await waitFor(async () => {
        expect((await folderStorage.load()).assignments).to.deep.equal({
          [savedRecentConnection.id]: 'folder_1',
        });
      });
    });

    it('should not move connections when "Manage connections" is cancelled', async function () {
      await renderWithFolders(true);
      await openFolderAction('Manage connections');
      await screen.findByText('Manage Connections');

      userEvent.click(
        screen.getByTestId(`select-${savedRecentConnection.id}`),
        undefined,
        { skipPointerEventsCheck: true }
      );
      userEvent.click(screen.getByText('Cancel'));

      await waitFor(() => {
        expect(screen.getByTestId('folder-modal')).to.not.have.attribute(
          'open'
        );
      });
      expect((await folderStorage.load()).assignments).to.deep.equal(
        assignments
      );
    });

    it('should delete a folder after the user confirms', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.hover(screen.getByText('Work'));
      userEvent.click(
        within(screen.getByTestId('folder_1')).getByTitle('Show actions')
      );
      userEvent.click(screen.getByText('Delete folder'));

      const confirmationModal = await screen.findByTestId('confirmation-modal');
      expect(within(confirmationModal).getByText('Delete "Work"?')).to.be
        .visible;
      // The count is called out so the user knows the connection survives.
      expect(
        within(confirmationModal).getByText(
          '1 connection in this folder will not be deleted. It will move back to Uncategorized.'
        )
      ).to.be.visible;

      userEvent.click(
        within(confirmationModal).getByRole('button', {
          name: 'Delete folder',
        })
      );

      expect(await screen.findByText('Work folder deleted')).to.be.visible;
      // The folder is gone but its connection isn't: it returns to the top
      // level.
      expect(screen.queryByText('Work')).not.to.exist;
      expect(screen.getByTestId(savedFavoriteConnection.id)).to.be.visible;
    });

    it('should report a failed rename and leave the folder alone', async function () {
      await renderWithFolders(true);
      sinon.stub(folderStorage, 'save').rejects(new Error('disk full'));

      await openFolderAction('Rename folder');
      const input = await screen.findByLabelText('Folder name');
      userEvent.clear(input);
      userEvent.type(input, 'Personal');
      userEvent.click(screen.getByRole('button', { name: 'Rename' }));

      expect(await screen.findByText('Failed to rename folder')).to.be.visible;
      expect(screen.getByText('disk full')).to.be.visible;
      expect(screen.getByText('Work')).to.be.visible;
    });

    it('should report a failed delete and keep the folder', async function () {
      await renderWithFolders(true);
      sinon.stub(folderStorage, 'save').rejects(new Error('disk full'));

      await openFolderAction('Delete folder');
      const confirmationModal = await screen.findByTestId('confirmation-modal');
      userEvent.click(
        within(confirmationModal).getByRole('button', { name: 'Delete folder' })
      );

      expect(await screen.findByText('Failed to delete folder')).to.be.visible;
      expect(screen.getByText('disk full')).to.be.visible;
      expect(screen.getByText('Work')).to.be.visible;
    });

    it('should not delete a folder when the user cancels the confirmation', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.hover(screen.getByText('Work'));
      userEvent.click(
        within(screen.getByTestId('folder_1')).getByTitle('Show actions')
      );
      userEvent.click(screen.getByText('Delete folder'));

      const confirmationModal = await screen.findByTestId('confirmation-modal');
      userEvent.click(
        within(confirmationModal).getByRole('button', { name: 'Cancel' })
      );

      expect(screen.getByText('Work')).to.be.visible;
      expect(screen.queryByText('Work folder deleted')).not.to.exist;
    });

    it('should assign a color to a folder and its connections', async function () {
      await renderWithFolders(true);

      await openFolderAction('Assign color');
      const modal = await screen.findByTestId('folder-color-modal');
      expect(within(modal).getByText('Choose a color for “Work”.')).to.be
        .visible;
      userEvent.click(within(modal).getByLabelText('Green'));
      userEvent.click(
        within(modal).getByLabelText(
          'Apply this color to the connection in the folder'
        ),
        undefined,
        { skipPointerEventsCheck: true }
      );
      userEvent.click(within(modal).getByRole('button', { name: 'Apply' }));

      await waitFor(() => {
        expect(track).to.have.been.calledWith('Folder Color Assigned', {
          applied_to_connections: true,
        });
      });
      expect((await folderStorage.load()).folders[0].color).to.equal('color1');
      expect(
        (await connectionStorage.load({ id: savedFavoriteConnection.id }))
          ?.favorite?.color
      ).to.equal('color1');
      expect(
        (await connectionStorage.load({ id: savedRecentConnection.id }))
          ?.favorite
      ).to.be.undefined;
    });

    it('should clear a folder color without touching its connections', async function () {
      await renderWithFolders(true, {
        folders: [{ id: 'folder_1', name: 'Work', color: 'color1' }],
        assignments,
      });

      await openFolderAction('Assign color');
      const modal = await screen.findByTestId('folder-color-modal');
      expect(within(modal).getByLabelText('Green')).to.have.property(
        'checked',
        true
      );
      userEvent.click(within(modal).getByLabelText('No color'));
      userEvent.click(within(modal).getByRole('button', { name: 'Apply' }));

      await waitFor(() => {
        expect(track).to.have.been.calledWith('Folder Color Assigned', {
          applied_to_connections: false,
        });
      });
      expect((await folderStorage.load()).folders[0].color).to.be.undefined;
      expect(
        (await connectionStorage.load({ id: savedFavoriteConnection.id }))
          ?.favorite?.color
      ).to.equal('color2');
    });

    it('should discard an unapplied color when the modal is reopened', async function () {
      await renderWithFolders(true, {
        folders: [{ id: 'folder_1', name: 'Work', color: 'color1' }],
        assignments,
      });

      await openFolderAction('Assign color');
      const modal = await screen.findByTestId('folder-color-modal');
      userEvent.click(within(modal).getByLabelText('Red'));
      userEvent.click(within(modal).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => {
        expect(modal).to.not.have.attribute('open');
      });

      await openFolderAction('Assign color');
      expect(within(modal).getByLabelText('Green')).to.have.property(
        'checked',
        true
      );
    });

    it('should not offer to color the connections of an empty folder', async function () {
      await renderWithFolders(true, { folders, assignments: {} });

      await openFolderAction('Assign color');
      const modal = await screen.findByTestId('folder-color-modal');
      expect(within(modal).queryByText(/Apply this color to all/)).not.to.exist;
    });

    it('should drop a deleted folder from the filter so the caption does not linger', async function () {
      const { connectionsStore } = await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByLabelText('Filter connections'));
      userEvent.click(
        screen.getByRole('checkbox', { name: 'Work' }),
        undefined,
        {
          skipPointerEventsCheck: true,
        }
      );
      await waitFor(() => {
        expect(screen.getByText('Filter applied')).to.be.visible;
        expect(screen.queryByTestId('folder_1')).not.to.exist;
      });

      // The row is hidden, so delete it the way another surface would instead of via the UI.
      await connectionsStore.actions.deleteFolder('folder_1');

      await waitFor(() => {
        expect(screen.queryByText('Filter applied')).not.to.exist;
      });
    });

    it('should keep a folder collapsed when the search matches only the folder name', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      const searchInput = screen.getByRole('searchbox', { name: 'Search' });
      userEvent.type(searchInput, 'Work');

      // As with connections and databases, only a child match opens the parent.
      await waitFor(() => {
        expect(screen.getByTestId('folder_1')).to.have.attribute(
          'aria-expanded',
          'false'
        );
      });
    });

    it('should keep a folder hidden by search available as a move destination', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      const searchInput = screen.getByRole('searchbox', { name: 'Search' });
      // Matches only the uncategorized connection, so "Work" drops out entirely.
      userEvent.type(searchInput, '27020');

      await waitFor(() => {
        expect(screen.queryByTestId('folder_1')).not.to.exist;
      });

      const connectionItem = screen.getByTestId(savedRecentConnection.id);
      userEvent.hover(
        within(connectionItem).getByTestId('base-navigation-item')
      );
      userEvent.click(within(connectionItem).getByLabelText('Show actions'));
      userEvent.click(screen.getByText('Move to folder'));

      expect(await screen.findByText('Work')).to.be.visible;
    });

    it('should expand the parent folder of a matching connection and collapse it again when the search is cleared', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      expect(screen.getByTestId('folder_1')).to.have.attribute(
        'aria-expanded',
        'false'
      );

      const searchInput = screen.getByRole('searchbox', { name: 'Search' });
      userEvent.type(searchInput, 'localhost');

      await waitFor(() => {
        expect(screen.getByTestId('folder_1')).to.have.attribute(
          'aria-expanded',
          'true'
        );
      });
      expect(screen.getByTestId(savedFavoriteConnection.id)).to.be.visible;

      userEvent.clear(searchInput);

      await waitFor(() => {
        expect(screen.getByTestId('folder_1')).to.have.attribute(
          'aria-expanded',
          'false'
        );
      });
      expect(screen.queryByTestId(savedFavoriteConnection.id)).not.to.exist;
    });

    it('should hide a folder and its connections when it is unchecked in the filter popover', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByLabelText('Filter connections'));
      // The checkboxes are visually hidden inputs, so skip the pointer events check.
      userEvent.click(
        screen.getByRole('checkbox', { name: 'Work' }),
        undefined,
        {
          skipPointerEventsCheck: true,
        }
      );

      await waitFor(() => {
        expect(screen.queryByTestId('folder_1')).not.to.exist;
      });
      expect(within(screen.getByRole('tree')).queryByText('Work')).not.to.exist;
      // The filter only changes what's shown, never which folder a connection belongs to.
      expect(screen.getByTestId(savedRecentConnection.id)).to.be.visible;
    });

    it('should hide uncategorized connections when they are unchecked in the filter popover', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByLabelText('Filter connections'));
      userEvent.click(
        screen.getByRole('checkbox', { name: 'Uncategorized' }),
        undefined,
        { skipPointerEventsCheck: true }
      );

      await waitFor(() => {
        expect(screen.queryByTestId(savedRecentConnection.id)).not.to.exist;
      });
      // The folder and its connection are untouched.
      expect(screen.getByTestId('folder_1')).to.be.visible;
    });

    it('should say the connection is hidden when it is removed from a folder while uncategorized connections are filtered out', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByLabelText('Filter connections'));
      userEvent.click(
        screen.getByRole('checkbox', { name: 'Uncategorized' }),
        undefined,
        { skipPointerEventsCheck: true }
      );
      await waitFor(() => {
        expect(screen.queryByTestId(savedRecentConnection.id)).not.to.exist;
      });
      userEvent.keyboard('{Escape}');

      userEvent.click(within(screen.getByRole('tree')).getByText('Work'));
      const connectionItem = await screen.findByTestId(
        savedFavoriteConnection.id
      );
      userEvent.hover(
        within(connectionItem).getByTestId('base-navigation-item')
      );
      userEvent.click(within(connectionItem).getByLabelText('Show actions'));
      userEvent.click(screen.getByText('Remove from folder'));

      expect(await screen.findByText('Removed from folder')).to.be.visible;
      expect(
        screen.getByText('The connection is hidden by the current filter.')
      ).to.be.visible;
      expect(screen.queryByTestId(savedFavoriteConnection.id)).not.to.exist;
    });

    it('should say the connection is hidden when it is moved into a folder that is filtered out', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByLabelText('Filter connections'));
      userEvent.click(
        screen.getByRole('checkbox', { name: 'Work' }),
        undefined,
        {
          skipPointerEventsCheck: true,
        }
      );
      await waitFor(() => {
        expect(screen.queryByTestId('folder_1')).not.to.exist;
      });
      userEvent.keyboard('{Escape}');

      const connectionItem = screen.getByTestId(savedRecentConnection.id);
      userEvent.hover(
        within(connectionItem).getByTestId('base-navigation-item')
      );
      userEvent.click(within(connectionItem).getByLabelText('Show actions'));
      userEvent.click(screen.getByText('Move to folder'));
      userEvent.click(await screen.findByText('Work'));

      expect(await screen.findByText('Moved to Work')).to.be.visible;
      expect(
        screen.getByText('The connection is hidden by the current filter.')
      ).to.be.visible;
      expect(screen.queryByTestId(savedRecentConnection.id)).not.to.exist;
    });

    it('should hide every folder and uncategorized connection when "All connections" is cleared', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByLabelText('Filter connections'));
      userEvent.click(
        screen.getByRole('checkbox', { name: 'All connections' }),
        undefined,
        {
          skipPointerEventsCheck: true,
        }
      );

      await waitFor(() => {
        expect(screen.queryByTestId('folder_1')).not.to.exist;
      });
      expect(screen.queryByTestId(savedRecentConnection.id)).not.to.exist;
      expect(screen.getByText('No results found')).to.be.visible;
    });

    it('should hide a folder when the active connections filter leaves it empty', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByLabelText('Filter connections'));
      userEvent.click(
        screen.getByLabelText('Show only active connections'),
        undefined,
        { skipPointerEventsCheck: true }
      );

      await waitFor(() => {
        expect(screen.queryByTestId('folder_1')).not.to.exist;
      });
      expect(screen.getByText('No results found')).to.be.visible;
    });

    it('should leave "All connections" unchecked rather than mixed while only some folders are shown', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByLabelText('Filter connections'));
      expect(
        screen.getByRole('checkbox', { name: 'All connections' })
      ).to.have.attribute('aria-checked', 'true');

      userEvent.click(
        screen.getByRole('checkbox', { name: 'Work' }),
        undefined,
        {
          skipPointerEventsCheck: true,
        }
      );

      await waitFor(() => {
        expect(
          screen.getByRole('checkbox', { name: 'All connections' })
        ).to.have.attribute('aria-checked', 'false');
      });
    });

    it('should say a filter is applied only while a popover filter is active', async function () {
      await renderWithFolders(true);
      expect(screen.queryByText('Filter applied')).not.to.exist;

      const searchInput = screen.getByRole('searchbox', { name: 'Search' });
      userEvent.type(searchInput, 'localhost');
      expect(screen.queryByText('Filter applied')).not.to.exist;

      userEvent.click(screen.getByLabelText('Filter connections'));
      userEvent.click(
        screen.getByLabelText('Show only active connections'),
        undefined,
        { skipPointerEventsCheck: true }
      );

      await waitFor(() => {
        expect(screen.getByText('Filter applied')).to.be.visible;
      });

      userEvent.click(screen.getByRole('button', { name: 'Reset' }));

      await waitFor(() => {
        expect(screen.queryByText('Filter applied')).not.to.exist;
      });
    });

    it('should render the filter caption in the secondary text color', async function () {
      await renderWithFolders(true);

      userEvent.click(screen.getByLabelText('Filter connections'));
      userEvent.click(
        screen.getByLabelText('Show only active connections'),
        undefined,
        { skipPointerEventsCheck: true }
      );

      const caption = await screen.findByText('Filter applied');
      const styles = getComputedStyle(caption);

      // LeafyGreen's Disclaimer sets its own color; a wrapper's color would be ignored.
      expect(styles.color).to.equal(toRgb(palette.gray.dark1));
      expect(styles.fontSize).to.equal('11px');
    });

    it('should say a filter is applied while the folder filter hides a folder', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByLabelText('Filter connections'));
      userEvent.click(
        screen.getByRole('checkbox', { name: 'Work' }),
        undefined,
        {
          skipPointerEventsCheck: true,
        }
      );

      await waitFor(() => {
        expect(screen.getByText('Filter applied')).to.be.visible;
      });
    });

    it('should clear the folder filter when Reset is clicked', async function () {
      await renderWithFolders(true);
      await waitFor(() => screen.getByText('Work'));

      userEvent.click(screen.getByLabelText('Filter connections'));
      userEvent.click(
        screen.getByRole('checkbox', { name: 'Work' }),
        undefined,
        {
          skipPointerEventsCheck: true,
        }
      );
      await waitFor(() => {
        expect(screen.queryByTestId('folder_1')).not.to.exist;
      });

      userEvent.click(screen.getByRole('button', { name: 'Reset' }));

      await waitFor(() => {
        expect(screen.getByTestId('folder_1')).to.be.visible;
      });
      expect(screen.queryByText('Filter applied')).not.to.exist;
    });

    it('should clear the search box along with the filters when Reset is clicked', async function () {
      await renderWithFolders(true);
      const searchInput = screen.getByRole('searchbox', { name: 'Search' });
      userEvent.type(searchInput, 'localhost');

      userEvent.click(screen.getByLabelText('Filter connections'));
      userEvent.click(
        screen.getByLabelText('Show only active connections'),
        undefined,
        { skipPointerEventsCheck: true }
      );

      await waitFor(() => {
        expect(screen.getByText('Filter applied')).to.be.visible;
      });

      userEvent.click(screen.getByRole('button', { name: 'Reset' }));

      await waitFor(() => {
        expect(searchInput).to.have.value('');
      });
      expect(screen.queryByText('Filter applied')).not.to.exist;
      expect(screen.getByTestId('folder_1')).to.be.visible;
    });

    it('should say nothing matched when the search is not a valid regular expression', async function () {
      await renderWithFolders(true);
      const searchInput = screen.getByRole('searchbox', { name: 'Search' });

      userEvent.type(searchInput, 'enron(');

      expect(await screen.findByText('No results found')).to.be.visible;
      expect(screen.queryByTestId(savedFavoriteConnection.id)).to.be.null;

      userEvent.clear(searchInput);

      await waitFor(() => {
        expect(screen.getByTestId('folder_1')).to.be.visible;
      });
    });
  });
});
