import React, { useCallback, useEffect, useRef } from 'react';
import type { ObjectId } from 'bson';
import { partition } from 'lodash';
import toNS from '@mongodb-js/mongodb-ns';
import {
  closeToast,
  DocumentList,
  openToast,
} from '@mongodb-js/compass-components';
import { capMaxTimeMSAtPreferenceLimit } from '@mongodb-js/compass-preferences-model/provider';
import { useOpenWorkspace } from '@mongodb-js/compass-workspaces/provider';
import type { CrudStore } from '../stores/crud-store';

const TOAST_ID = 'referenced-document';
const PROGRESS_TOAST_DELAY_MS = 500;
const MAX_PARALLEL_LOOKUPS = 20;
const LOOKUP_MAX_TIME_MS = 5_000;

async function findReferencedDocument(
  { dataService, instance, preferences }: CrudStore,
  database: string,
  field: string,
  id: ObjectId,
  signal: AbortSignal
) {
  const collections =
    instance.databases
      .get(database)
      // Views and time series have no _id index
      ?.collections.filter(({ type }) => type === 'collection') ?? [];
  const options = {
    limit: 1,
    projection: { _id: 1 },
    maxTimeMS: capMaxTimeMSAtPreferenceLimit(preferences, LOOKUP_MAX_TIME_MS),
  };
  let searched = 0;

  // Resolves with the first match, without waiting for slower lookups
  const search = (batch: { ns: string }[]) => {
    const queue = batch.values();
    const searchQueue = async () => {
      for (const { ns } of queue) {
        if (signal.aborted) {
          break;
        }
        try {
          const docs = await dataService.find(ns, { _id: id }, options);
          if (docs.length) {
            return ns;
          }
          searched++;
        } catch {
          // Not counted as searched
        }
      }
      throw new Error('No match');
    };
    return Promise.any(
      Array.from({ length: MAX_PARALLEL_LOOKUPS }, searchQueue)
    ).catch(() => null);
  };

  // A `customerId` is most likely an _id from `customer` or `customers`
  const guess = field
    .slice(field.lastIndexOf('.') + 1)
    .replace(/_?ids?$/i, '')
    .toLowerCase();
  const [guesses, others] = partition(collections, ({ name }) =>
    [guess, `${guess}s`].includes(name.toLowerCase())
  );
  const namespace = (await search(guesses)) ?? (await search(others));
  return { namespace, searched, total: collections.length };
}

const ReferencedDocumentProvider: React.FunctionComponent<{
  store: CrudStore;
  children: React.ReactNode;
}> = ({ store, children }) => {
  const { openCollectionWorkspace } = useOpenWorkspace();
  const cancelRef = useRef<() => void>();

  useEffect(() => () => cancelRef.current?.(), []);

  const openReferencedDocument = useCallback(
    (field: string, id: ObjectId) => {
      cancelRef.current?.();
      const { database } = toNS(store.state.ns);
      const controller = new AbortController();
      const { signal } = controller;
      const cancel = (cancelRef.current = () => {
        controller.abort();
        clearTimeout(progressTimeout);
        closeToast(TOAST_ID);
      });
      const progressTimeout = setTimeout(() => {
        openToast(TOAST_ID, {
          title: 'Looking for referenced document',
          variant: 'progress',
          onClose: cancel,
        });
      }, PROGRESS_TOAST_DELAY_MS);

      void findReferencedDocument(store, database, field, id, signal).then(
        ({ namespace, searched, total }) => {
          if (signal.aborted) {
            return;
          }
          cancel();
          if (namespace) {
            const connectionId = store.connectionInfoRef.current.id;
            openCollectionWorkspace(connectionId, namespace, {
              newTab: true,
              initialQuery: { filter: { _id: id }, applyOnOpen: true },
            });
          } else {
            openToast(TOAST_ID, {
              title: `Could not find a document with _id ${id.toHexString()}`,
              description: `Searched ${searched} of ${total} listed collections in ${database}.`,
              variant: 'warning',
            });
          }
        }
      );
    },
    [store, openCollectionWorkspace]
  );

  return (
    <DocumentList.OpenReferenceContext.Provider
      // Data Federation bills each query for at least 10 MB of data
      value={store.state.isDataLake ? undefined : openReferencedDocument}
    >
      {children}
    </DocumentList.OpenReferenceContext.Provider>
  );
};

export default ReferencedDocumentProvider;
