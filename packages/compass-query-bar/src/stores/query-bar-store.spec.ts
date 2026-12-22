import sinon from 'sinon';
import { createNoopLogger } from '@mongodb-js/compass-logging/provider';
import { createNoopTrack } from '@mongodb-js/compass-telemetry/provider';
import { AppRegistry } from '@mongodb-js/compass-app-registry';
import type { PreferencesAccess } from '@mongodb-js/compass-preferences-model';
import { createSandboxFromDefaultPreferences } from '@mongodb-js/compass-preferences-model';
import { expect } from 'chai';
import { waitFor } from '@mongodb-js/testing-library-compass';
import { activatePlugin } from './query-bar-store';

describe('createQueryWithHistoryAutocompleter', function () {
  let preferences: PreferencesAccess;
  let loadAllStub: sinon.SinonStub;
  beforeEach(async function () {
    loadAllStub = sinon.stub();
    preferences = await createSandboxFromDefaultPreferences();
  });
  afterEach(function () {
    sinon.restore();
  });
  function activate(query: Record<string, unknown>) {
    const mockService = {
      getQueryFromUserInput: sinon
        .stub()
        .resolves({ content: { query: { filter: '{_id: 1}' } } }),
    };
    const mockDataService = {
      sample: sinon.stub().resolves([{ _id: 42 }]),
      getConnectionString: sinon.stub().returns({
        hosts: ['localhost:27017'],
      }),
    };
    return activatePlugin(
      {
        namespace: 'test.coll',
        query,
        isReadonly: true,
        serverVersion: '6.0.0',
        isSearchIndexesSupported: true,
        isTimeSeries: false,
        isClustered: false,
        isFLE: false,
        isDataLake: false,
        isAtlas: false,
      },
      {
        localAppRegistry: new AppRegistry(),
        globalAppRegistry: new AppRegistry(),
        dataService: mockDataService,
        recentQueryStorageAccess: {
          getStorage: () => ({
            loadAll: loadAllStub,
          }),
        },
        favoriteQueryStorageAccess: {
          getStorage: () => ({
            loadAll: loadAllStub,
          }),
        },
        atlasAiService: mockService,
        preferences,
        logger: createNoopLogger(),
        track: createNoopTrack(),
        instance: { isWritable: true, on: sinon.stub() },
      } as any,
      {
        on: () => {},
        cleanup: () => {},
      } as any
    );
  }

  it('initializes query text before validation and fetches saved queries on activation', async function () {
    const { store } = activate({ filter: { _id: 42 } });
    expect(store.getState().queryBar.fields.filter.string).to.equal(
      '{ _id: 42 }'
    );
    await waitFor(() => {
      expect(loadAllStub).to.have.been.calledTwice;
      expect(store.getState().queryBar.fields.filter.value).to.deep.equal({
        _id: 42,
      });
    });
  });

  it('applies the filter of a saved update from the start', function () {
    const { store } = activate({
      filter: { _id: 42 },
      update: { $set: { a: 1 } },
    });
    const { source, query } = store.getState().queryBar.lastAppliedQuery;
    expect(source).to.equal('crud');
    expect(query.crud).to.have.deep.property('filter', { _id: 42 });
    expect(query.crud).to.not.have.property('update');
  });

  it('does not apply a saved query without an update', function () {
    const { store } = activate({ filter: { _id: 42 } });
    expect(store.getState().queryBar.lastAppliedQuery).to.deep.equal({
      source: null,
      query: {},
    });
  });
});
