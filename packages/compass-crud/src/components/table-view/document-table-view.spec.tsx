import React from 'react';
import HadronDocument from '@mongodb-js/hadron-document';
import { expect } from 'chai';
import sinon from 'sinon';
import {
  render,
  cleanup,
  screen,
  waitFor,
} from '@mongodb-js/testing-library-compass';

import { getActions } from '../../../test/aggrid-helper';
import type { CrudStore } from '../../stores/crud-store';
import DocumentTableView from './document-table-view';

describe('<DocumentTableView />', function () {
  afterEach(cleanup);

  describe('#render', function () {
    context('when the documents have objects for ids', function () {
      it('renders the document table view with AG-Grid', async function () {
        const docs = [{ _id: '6909a21e9e548506e786c1e5', name: 'test-1' }];
        const hadronDocs = docs.map((doc) => new HadronDocument(doc));

        render(
          <DocumentTableView
            {...getActions()}
            copyToClipboard={sinon.spy()}
            error={null}
            isEditable={false}
            version="8.0.0"
            docs={hadronDocs}
            ns={'database.collection'}
            pathChanged={sinon.spy()}
            table={{
              doc: null,
              editParams: null,
              path: [],
              types: [],
            }}
            store={
              {
                gridStore: {
                  listen: sinon.spy(),
                },
              } as unknown as CrudStore
            }
            resetColumns={sinon.spy()}
            columnWidths={{
              name: 1337,
            }}
            onColumnWidthChange={sinon.spy()}
            start={1}
          />
        );

        // The AG-Grid wrapper should be rendered
        expect(document.querySelector('.ag-root-wrapper')).to.exist;

        // Wait for AG-Grid to fully render and display the data
        await waitFor(() => {
          // Check that the grid body is present
          expect(document.querySelector('.ag-grid-viewport')).to.exist;
        });

        // Validate that the columnWidths prop was applied:
        // - the 'name' column should have the configured width
        // - the '_id' column should not share that explicit width (keeps default)
        await waitFor(() => {
          const nameHeader = document.querySelector(
            '.ag-header-cell[col-id="name"]'
          ) as HTMLElement | null;
          const idHeader = document.querySelector(
            '.ag-header-cell[col-id="_id"]'
          ) as HTMLElement | null;
          expect(nameHeader, 'name column header should exist').to.exist;
          expect(idHeader, '_id column header should exist').to.exist;
          expect(nameHeader?.style.width).to.equal('1337px');
          expect(idHeader?.style.width).to.not.equal('1337px');
        });
      });

      it('renders the breadcrumb component', function () {
        const docs = [{ _id: '6909a21e9e548506e786c1e5', name: 'test-1' }];
        const hadronDocs = docs.map((doc) => new HadronDocument(doc));

        render(
          <DocumentTableView
            {...getActions()}
            copyToClipboard={sinon.spy()}
            error={null}
            isEditable={false}
            version="8.0.0"
            docs={hadronDocs}
            ns={'database.collection'}
            pathChanged={sinon.spy()}
            table={{
              doc: null,
              editParams: null,
              path: [],
              types: [],
            }}
            store={
              {
                gridStore: {
                  listen: sinon.spy(),
                },
              } as unknown as CrudStore
            }
            resetColumns={sinon.spy()}
            columnWidths={{}}
            onColumnWidthChange={sinon.spy()}
            start={1}
          />
        );

        // The breadcrumb should show the collection name
        expect(screen.getByText('collection')).to.exist;
      });
    });
  });
});
