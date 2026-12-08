import HadronDocument from '@mongodb-js/hadron-document';
import type {
  Column,
  ColDef,
  GridApi,
  ICellEditorParams,
  ICellRendererParams,
} from 'ag-grid-community';
import sinon from 'sinon';
import { expect } from 'chai';
import { ObjectId } from 'bson';
import type { DocumentTableRowNode } from '../src/components/table-view/cell-editor';
import type { GridContext } from '../src/components/table-view/document-table-view';

export const NUM_DOCS = 20;
export const expectedDocs: any[] = [];
for (let i = 0; i < 60; i++) {
  expectedDocs.push({ _id: new ObjectId(), x: i.toString() });
}

export const getApi = function (columns: Partial<Column>[] = []) {
  const api = {
    getColumns: sinon.spy(() => columns as Column[]),
    getColumn: sinon.spy((key: string) =>
      key in columns ? (columns[Number(key)] as Column) : null
    ),
    selectAll: sinon.spy(),
    startEditingCell: sinon.spy(),
    stopEditing: sinon.spy(),
    refreshHeader: sinon.spy(),
    refreshCells: sinon.spy(),
  };
  return api as typeof api & GridApi;
};

export const getActions = function () {
  return {
    addColumn: sinon.spy(),
    removeColumn: sinon.spy(),
    renameColumn: sinon.spy(),
    replaceDoc: sinon.spy(),
    cleanCols: sinon.spy(),
    resetColumns: sinon.spy(),
    elementAdded: sinon.spy(),
    elementRemoved: sinon.spy(),
    elementMarkRemoved: sinon.spy(),
    elementTypeChanged: sinon.spy(),
    removeDocument: sinon.spy(),
    replaceDocument: sinon.spy(),
    updateDocument: sinon.spy(),
    getPage: sinon.spy(),
    pathChanged: sinon.spy(),
    drillDown: sinon.spy(),
  };
};

export const getRowNode = function (
  doc: Record<string, unknown>,
  id: unknown = '1'
) {
  doc._id = id;
  const data: DocumentTableRowNode['data'] = {
    hadronDocument: new HadronDocument(doc),
    isFooter: false,
    hasFooter: false,
    state: undefined,
    rowNumber: 0,
  };
  const node = { data, childIndex: 2 };
  return node as typeof node & DocumentTableRowNode;
};
export const getNode = getRowNode;

export const getColumn = function (colId?: unknown, colDef?: ColDef) {
  return {
    getColId: () => {
      return colId;
    },
    getColDef: () => {
      return colDef;
    },
  } as unknown as Column;
};

type ProvidedParams = 'api' | 'column' | 'node' | 'value' | 'context';

// ag-grid params the components require but these tests don't exercise
export const cellRendererParams = {} as Omit<
  ICellRendererParams,
  ProvidedParams
>;
export const cellEditorParams = {} as Omit<ICellEditorParams, ProvidedParams>;

export const getContext = function (path: GridContext['path']) {
  const context = {
    path: path,
    removeFooter: sinon.spy(),
    handleUpdate: sinon.spy(),
    handleRemove: sinon.spy(),
    addFooter: sinon.spy(),
    handleClone: sinon.spy(),
    handleCopy: sinon.spy(),
  };
  return context as typeof context & GridContext;
};

export const checkPageRange = function (
  error: any,
  documents: any[],
  start: number,
  end: number,
  page: number,
  expectedPage: number,
  skip: number,
  limit: number
) {
  expect(error).to.equal(null);
  expect(page).to.equal(expectedPage);

  const startingDocument = NUM_DOCS * page + skip;

  let nextPageSize = NUM_DOCS;

  if (startingDocument + nextPageSize > expectedDocs.length) {
    nextPageSize = expectedDocs.length - startingDocument;
  }
  if (
    limit !== 0 &&
    limit < expectedDocs.length &&
    startingDocument + nextPageSize > limit
  ) {
    nextPageSize = limit - NUM_DOCS * page;
  }

  expect(documents.length).to.equal(nextPageSize);
  // expect(documents[0].generateObject()).to.deep.equal(expectedDocs[startingDocument]);
  // expect(documents[nextPageSize - 1].generateObject()).to.deep.equal(expectedDocs[endingDocument - 1]);

  /* 1-indexed */
  expect(start).to.equal(NUM_DOCS * page + 1);
  expect(end).to.equal(NUM_DOCS * page + nextPageSize);
};

export const notCalledExcept = function (spies: object, except: string[]) {
  for (const [action, spy] of Object.entries(spies)) {
    if (
      !except.includes(action) &&
      action !== 'selectAll' &&
      action !== 'path'
    ) {
      expect((spy as sinon.SinonSpy).called).to.equal(
        false,
        action + ' called but should not be'
      );
    }
  }
};

export default {
  getNode: getRowNode,
  getApi: getApi,
  getColumn: getColumn,
  getActions: getActions,
  getContext: getContext,
  notCalledExcept: notCalledExcept,
  NUM_DOCS: NUM_DOCS,
  expectedDocs: expectedDocs,
  checkPageRange: checkPageRange,
} as any;
