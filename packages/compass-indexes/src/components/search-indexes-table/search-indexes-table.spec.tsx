import React from 'react';
import { Provider } from 'react-redux';
import {
  cleanup,
  render,
  screen,
  fireEvent,
  within,
  userEvent,
} from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import sinon from 'sinon';
import type { SinonSpy } from 'sinon';
import type { Document } from 'mongodb';
import type { AllPreferences } from '@mongodb-js/compass-preferences-model';
import type { WorkspacesService } from '@mongodb-js/compass-workspaces/provider';
import { WorkspacesServiceProvider } from '@mongodb-js/compass-workspaces/provider';
import { FetchStatuses } from '../../utils/fetch-status';
import { mockSearchIndex } from '../../../test/helpers';
import { setupStore } from '../../../test/setup-store';
import type { RootState } from '../../modules';
import {
  searchIndexes as indexes,
  vectorSearchIndexes,
} from './../../../test/fixtures/search-indexes';
import { SearchIndexesTable } from './search-indexes-table';

function createTestWorkspacesService(
  openCollectionWorkspace: SinonSpy
): WorkspacesService {
  const noop = () => {};
  return {
    getActiveWorkspace: () => null,
    openMyQueriesWorkspace: noop,
    openDataModelingWorkspace: noop,
    openShellWorkspace: noop,
    openDatabasesWorkspace: noop,
    openPerformanceWorkspace: noop,
    openCollectionsWorkspace: noop,
    openCollectionWorkspace,
    openCollectionWorkspaceSubtab: noop,
    openEditViewWorkspace: noop,
  };
}

const renderIndexList = (
  props: Partial<React.ComponentProps<typeof SearchIndexesTable>> = {},
  state?: Partial<RootState>,
  options: { preferences?: Partial<AllPreferences> } = {}
) => {
  const noop = () => {};
  const store = setupStore({
    ...props,
  });

  if (state) {
    const newState = { ...store.getState(), ...state };
    Object.assign(store.getState(), newState);
  }

  const openCollectionWorkspace = sinon.spy();
  const workspaces = createTestWorkspacesService(openCollectionWorkspace);

  render(
    <Provider store={store}>
      <WorkspacesServiceProvider value={workspaces}>
        <SearchIndexesTable
          namespace="foo.bar"
          indexes={indexes}
          status="READY"
          isReadonlyView={false}
          onDropIndexClick={noop}
          onEditIndexClick={noop}
          onOpenCreateModalClick={noop}
          onSearchIndexesOpened={noop}
          onSearchIndexesClosed={noop}
          {...props}
        />
      </WorkspacesServiceProvider>
    </Provider>,
    {
      preferences: {
        enableAtlasSearchIndexes: true,
        readOnly: false,
        readWrite: false,
        ...options.preferences,
      },
    }
  );

  return { store, openCollectionWorkspace };
};

describe('SearchIndexesTable Component', function () {
  before(cleanup);
  afterEach(cleanup);

  for (const status of [FetchStatuses.READY, FetchStatuses.REFRESHING]) {
    it(`renders indexes list if the status is ${status}`, function () {
      renderIndexList({ status });

      const indexesList = screen.getByTestId('search-indexes-list');
      expect(indexesList).to.exist;

      // Renders indexes list (table rows)
      for (const index of indexes) {
        const indexRow = screen
          .getByText(index.name)
          .closest('tr') as HTMLTableRowElement;
        expect(indexRow, 'it renders each index in a row').to.exist;

        // Renders index fields (table cells)
        for (const indexCell of [
          'search-indexes-name-field',
          'search-indexes-status-field',
        ]) {
          expect(within(indexRow).getByTestId(indexCell)).to.exist;
        }

        // Renders status badges
        const badge = within(indexRow).getByTestId(
          `search-indexes-status-${index.name}`
        );
        expect(badge).to.exist;
        expect(badge).to.have.text(index.status);

        // Renders details

        const expandButton = within(indexRow).getByLabelText('Expand row');
        expect(expandButton).to.exist;
        fireEvent.click(expandButton);

        const details = screen.getByTestId(
          `search-indexes-details-${index.name}`
        );
        expect(details).to.exist;

        if (index.latestDefinition.mappings?.dynamic) {
          expect(within(details).getAllByText('Dynamic Mappings')).to.exist;
        }
        if (index.latestDefinition.mappings?.fields) {
          for (const field of Object.keys(
            index.latestDefinition.mappings.fields as Document
          )) {
            expect(within(details).getAllByText(field)).to.exist;
          }
        }
      }
    });
  }

  for (const status of [FetchStatuses.FETCHING, FetchStatuses.NOT_READY]) {
    it(`does not render the list if the status is ${status}`, function () {
      renderIndexList({
        status,
      });

      expect(() => {
        screen.getByTestId('search-indexes-list');
      }).to.throw();
    });
  }

  it('renders the zero state rather than the table if there are no indexes', function () {
    const openCreateSpy = sinon.spy();
    renderIndexList({
      indexes: [],
      onOpenCreateModalClick: openCreateSpy,
    });

    expect(() => {
      screen.getByTestId('search-indexes-list');
    }).to.throw();

    const button = screen.getByRole('button', {
      name: 'Create Atlas Search Index',
    });
    expect(button).to.exist;

    expect(openCreateSpy.callCount).to.equal(0);
    fireEvent.click(button);
    expect(openCreateSpy.callCount).to.equal(1);
  });

  it('renders the standard indexes incompatible empty state if there are no indexes and isReadOnlyView with non searchable pipeline', function () {
    const pipelineMock: Document[] = [{ $project: { newField: 'testValue' } }];
    const mockCollectionStats = {
      index_count: 0,
      index_size: 0,
      pipeline: pipelineMock,
    };
    renderIndexList(
      {
        indexes: [],
        isReadonlyView: true,
      },
      { collectionStats: mockCollectionStats }
    );

    expect(screen.queryByTestId('search-indexes-list')).to.not.exist;
    expect(screen.queryByRole('button', { name: 'Create Atlas Search Index' }))
      .to.not.exist;
    expect(screen.getByText('No standard indexes')).to.exist;
  });

  context('renders list with action', function () {
    it('renders drop action and shows modal when clicked', function () {
      const onDropIndexSpy = sinon.spy();

      renderIndexList({ onDropIndexClick: onDropIndexSpy });
      const dropIndexActions = screen.getAllByTestId(
        'search-index-actions-drop-action'
      );

      expect(dropIndexActions.length).to.equal(indexes.length);
      dropIndexActions[0].click();
      expect(onDropIndexSpy.callCount).to.equal(1);
    });

    it('renders edit action and shows modal when clicked', function () {
      const onEditIndexSpy = sinon.spy();

      renderIndexList({ onEditIndexClick: onEditIndexSpy });
      const editIndexActions = screen.getAllByTestId(
        'search-index-actions-edit-action'
      );

      expect(editIndexActions.length).to.equal(indexes.length);
      editIndexActions[0].click();
      expect(onEditIndexSpy.callCount).to.equal(1);
    });
  });

  context('vector search index', function () {
    it('renders the vector search index details when expanded', function () {
      renderIndexList({
        indexes: vectorSearchIndexes,
      });

      const indexRow = screen
        .getByText('vectorSearching123')
        .closest('tr') as HTMLTableRowElement;

      const expandButton = within(indexRow).getByLabelText('Expand row');
      expect(expandButton).to.exist;
      fireEvent.click(expandButton);

      const details = screen.getByTestId(
        `search-indexes-details-vectorSearching123`
      );
      expect(details).to.exist;

      for (const path of ['plot_embedding', 'genres']) {
        expect(within(details).getAllByText(path)).to.exist;
      }
    });

    it('passes auto-embed pipeline text when opening aggregate on an autoEmbed index and enableAutoEmbeddingPublicPreview is on', function () {
      const autoEmbedIndex = mockSearchIndex({
        name: 'autoEmbedding123',
        type: 'vectorSearch',
        latestDefinition: {
          fields: [{ type: 'autoEmbed', path: 'plot', model: 'voyage-3' }],
        },
      });
      const { openCollectionWorkspace } = renderIndexList(
        { indexes: [autoEmbedIndex] },
        undefined,
        { preferences: { enableAutoEmbeddingPublicPreview: true } }
      );

      const indexRow = screen
        .getByText('autoEmbedding123')
        .closest('tr') as HTMLElement;
      userEvent.click(
        within(indexRow).getByTestId('search-index-actions-aggregate-action')
      );

      expect(openCollectionWorkspace.callCount).to.equal(1);
      const workspaceOpts = openCollectionWorkspace.firstCall.args[2] as {
        initialPipelineText?: string;
      };
      expect(workspaceOpts?.initialPipelineText).to.include('model:');
      expect(workspaceOpts?.initialPipelineText).to.include(
        'index: "autoEmbedding123"'
      );
    });

    it('passes standard vector pipeline text for a non-autoEmbed index even when enableAutoEmbeddingPublicPreview is on', function () {
      const { openCollectionWorkspace } = renderIndexList(
        { indexes: vectorSearchIndexes },
        undefined,
        { preferences: { enableAutoEmbeddingPublicPreview: true } }
      );

      const indexRow = screen
        .getByText('vectorSearching123')
        .closest('tr') as HTMLElement;
      userEvent.click(
        within(indexRow).getByTestId('search-index-actions-aggregate-action')
      );

      expect(openCollectionWorkspace.callCount).to.equal(1);
      const workspaceOpts = openCollectionWorkspace.firstCall.args[2] as {
        initialPipelineText?: string;
      };
      expect(workspaceOpts?.initialPipelineText).to.include(
        '"queryVector": []'
      );
    });

    it('passes standard vector pipeline text when opening aggregate and enableAutoEmbeddingPublicPreview is off', function () {
      const { openCollectionWorkspace } = renderIndexList(
        { indexes: vectorSearchIndexes },
        undefined,
        { preferences: { enableAutoEmbeddingPublicPreview: false } }
      );

      const indexRow = screen
        .getByText('vectorSearching123')
        .closest('tr') as HTMLElement;
      userEvent.click(
        within(indexRow).getByTestId('search-index-actions-aggregate-action')
      );

      expect(openCollectionWorkspace.callCount).to.equal(1);
      const workspaceOpts = openCollectionWorkspace.firstCall.args[2] as {
        initialPipelineText?: string;
      };
      expect(workspaceOpts?.initialPipelineText).to.include(
        '"queryVector": []'
      );
      expect(workspaceOpts?.initialPipelineText).to.include(
        'index: "vectorSearching123"'
      );
    });
  });

  describe('sorting', function () {
    function getIndexNames() {
      return screen.getAllByTestId('search-indexes-name-field').map((el) => {
        return el.textContent.trim();
      });
    }

    function clickSort(label: string) {
      userEvent.click(screen.getByRole('button', { name: `Sort by ${label}` }));
    }

    it('sorts table by name', function () {
      renderIndexList({
        indexes: [
          mockSearchIndex({ name: 'b' }),
          mockSearchIndex({ name: 'a' }),
          mockSearchIndex({ name: 'c' }),
        ],
      });

      expect(getIndexNames()).to.deep.eq(['b', 'a', 'c']);

      clickSort('Name and Fields');
      expect(getIndexNames()).to.deep.eq(['a', 'b', 'c']);

      clickSort('Name and Fields');
      expect(getIndexNames()).to.deep.eq(['c', 'b', 'a']);
    });

    it('sorts table by type', function () {
      renderIndexList({
        indexes: [
          mockSearchIndex({ name: 'b', type: 'vector search' }),
          mockSearchIndex({ name: 'a', type: 'search' }),
          mockSearchIndex({ name: 'c', type: 'vector search' }),
        ],
      });

      expect(getIndexNames()).to.deep.eq(['b', 'a', 'c']);

      clickSort('Name and Fields');
      expect(getIndexNames()).to.deep.eq(['a', 'b', 'c']);

      clickSort('Name and Fields');
      expect(getIndexNames()).to.deep.eq(['c', 'b', 'a']);
    });

    it('sorts table by status', function () {
      renderIndexList({
        indexes: [
          mockSearchIndex({ name: 'b', status: 'FAILED' }),
          mockSearchIndex({ name: 'a', status: 'BUILDING' }),
          mockSearchIndex({ name: 'c', status: 'READY' }),
        ],
      });

      expect(getIndexNames()).to.deep.eq(['b', 'a', 'c']);

      clickSort('Name and Fields');
      expect(getIndexNames()).to.deep.eq(['a', 'b', 'c']);

      clickSort('Name and Fields');
      expect(getIndexNames()).to.deep.eq(['c', 'b', 'a']);
    });
  });
});
