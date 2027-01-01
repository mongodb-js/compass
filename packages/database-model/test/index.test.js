'use strict';
var assert = require('node:assert');
var Database = require('../');

describe('mongodb-database-model', function () {
  it('should work', function () {
    assert(Database);
  });

  describe('DatabaseCollection#fetch', function () {
    function createFakeInstance({ showHiddenNamespaces }) {
      return {
        modelType: 'Instance',
        shouldFetchNamespacesFromPrivileges() {
          return false;
        },
        shouldShowHiddenNamespaces() {
          return showHiddenNamespaces;
        },
        auth: { privileges: null, roles: null },
        emit: function () {},
      };
    }

    function createDataService() {
      return {
        listDatabases: async function () {
          return [
            { _id: 'admin' },
            { _id: 'test' },
            { _id: 'config' },
            { _id: 'local' },
            { _id: '__mdb_internal_search' },
            { _id: '__mdb_internal_atlas' },
          ];
        },
      };
    }

    it('hides admin, config, local, and internal (__mdb_internal_) databases by default', async function () {
      var databases = new Database.Collection([], {
        parent: createFakeInstance({ showHiddenNamespaces: false }),
      });

      await databases.fetch({ dataService: createDataService() });

      assert.deepStrictEqual(
        databases.map(({ _id }) => _id),
        ['test']
      );
    });

    it('keeps internal (__mdb_internal_) databases when showHiddenNamespaces is enabled', async function () {
      var databases = new Database.Collection([], {
        parent: createFakeInstance({ showHiddenNamespaces: true }),
      });

      await databases.fetch({ dataService: createDataService() });

      assert.deepStrictEqual(
        databases.map(({ _id }) => _id),
        [
          '__mdb_internal_atlas',
          '__mdb_internal_search',
          'admin',
          'config',
          'local',
          'test',
        ]
      );
    });
  });

  describe('Database#fetchShardedCollections', function () {
    function createDatabase(topologyType) {
      return new Database(
        {
          _id: 'db',
          name: 'db',
          collections: [{ _id: 'db.sharded' }, { _id: 'db.unsharded' }],
        },
        {
          parent: {
            modelType: 'Instance',
            topologyDescription: { type: topologyType },
            emit: function () {},
          },
        }
      );
    }

    it('marks each collection as sharded or not on a sharded cluster', async function () {
      var calls = [];
      var database = createDatabase('Sharded');

      await database.fetchShardedCollections({
        dataService: {
          listShardedCollectionNames: async function (dbName) {
            calls.push(dbName);
            return ['sharded'];
          },
        },
      });

      assert.deepStrictEqual(calls, ['db']);
      assert.deepStrictEqual(
        database.collections.map(({ name, is_sharded }) => [name, is_sharded]),
        [
          ['sharded', true],
          ['unsharded', false],
        ]
      );
    });

    it('does not query the server when not connected to a sharded cluster', async function () {
      var database = createDatabase('ReplicaSetWithPrimary');

      await database.fetchShardedCollections({
        dataService: {
          listShardedCollectionNames: function () {
            throw new Error('should not be called');
          },
        },
      });

      assert.deepStrictEqual(
        database.collections.map(({ is_sharded }) => is_sharded),
        [undefined, undefined]
      );
    });
  });
});
