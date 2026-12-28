import React from 'react';
import { ObjectId } from 'bson';
import { expect } from 'chai';
import sinon from 'sinon';
import { WorkspacesServiceProvider } from '@mongodb-js/compass-workspaces/provider';
import {
  render,
  screen,
  userEvent,
  waitFor,
} from '@mongodb-js/testing-library-compass';
import { MockQueryBarPlugin } from '../../test/render-with-query-bar';
import { CompassDocumentsPlugin } from '../index';

describe('DocumentList', function () {
  const id = new ObjectId();
  const otherId = new ObjectId();
  const order = {
    _id: new ObjectId(),
    status: 'new',
    customer_id: id,
    order: { productIds: [new ObjectId(), otherId] },
    ssn: new ObjectId(),
    secret: { nested: { ref: new ObjectId() } },
    [Symbol.for('@@mdb.decryptedKeys')]: ['ssn', 'secret'],
  };
  const manyNames = Array.from({ length: 50 }, (_, i) => `coll${i}`);
  const toCollections = (names: string[]) =>
    names.map((name) => ({ name, ns: `shop.${name}`, type: 'collection' }));

  let find: sinon.SinonStub;
  let collections: { name: string; ns: string; type: string }[];
  let openCollectionWorkspace: sinon.SinonSpy;
  let lookups: Record<string, (docs: unknown) => void>;

  beforeEach(function () {
    lookups = {};
    // Lookups wait for an answer, so that no test depends on their timing
    find = sinon
      .stub()
      .callsFake((ns) => new Promise((resolve) => (lookups[ns] = resolve)));
    find.withArgs('shop.orders').resolves([order]);
    collections = toCollections(['people', 'customers', 'product']);
    openCollectionWorkspace = sinon.spy();
  });

  async function renderTab(metadata: Record<string, unknown> = {}) {
    const DocumentsProvider = CompassDocumentsPlugin.provider.withMockServices({
      dataService: {
        find,
        isConnected: () => true,
        aggregate: () => Promise.resolve([]),
        explainFind: () => Promise.resolve({}),
        fetchShardKey: () => Promise.resolve(null),
      },
      instance: {
        build: { version: '8.0.0' },
        databases: { get: () => ({ collections }) },
        dataLake: { isDataLake: metadata.isDataLake },
        topologyDescription: {},
        on() {},
        removeListener() {},
      },
      collection: { toJSON: () => ({}), on() {}, removeListener() {} },
      connectionInfoRef: { current: { id: 'connection' } },
      fieldStoreService: { updateFieldsFromDocuments() {} },
    } as any);
    const { rerender } = render(
      <WorkspacesServiceProvider value={{ openCollectionWorkspace } as any}>
        <MockQueryBarPlugin {...(metadata as any)}>
          <DocumentsProvider {...(metadata as any)} namespace="shop.orders">
            <CompassDocumentsPlugin.content />
          </DocumentsProvider>
        </MockQueryBarPlugin>
      </WorkspacesServiceProvider>,
      { preferences: { maxTimeMS: metadata.maxTimeMS as number } }
    );
    userEvent.click(await screen.findByLabelText('Expand all'));
    return { leaveTab: () => rerender(<></>) };
  }

  const goTo = (field: string) =>
    userEvent.click(
      screen.getByRole('button', {
        name: `Go to referenced document: ${field}`,
      })
    );

  async function answer(name: string, docs: unknown) {
    await waitFor(() => expect(lookups).to.have.property(`shop.${name}`));
    lookups[`shop.${name}`](docs);
  }

  // The first query fetches the documents of the tab
  const searched = () =>
    find.args.slice(1).map(([ns]) => ns.replace('shop.', ''));

  const expectOpened = (name: string, _id: ObjectId) =>
    waitFor(() =>
      expect(openCollectionWorkspace).to.have.been.calledOnceWithExactly(
        'connection',
        `shop.${name}`,
        {
          newTab: true,
          initialQuery: { filter: { _id }, applyOnOpen: true },
        }
      )
    );

  it('fetches with the initial query right away when it should be applied', async function () {
    const filter = { status: 'new' };
    await renderTab({ query: { filter, applyOnOpen: true } });
    expect(find).to.have.been.calledOnceWith('shop.orders', filter);
  });

  it('only fills the query bar with the initial query otherwise', async function () {
    await renderTab({ query: { filter: { status: 'new' } } });
    expect(find).to.have.been.calledOnceWith('shop.orders', {});
  });

  describe('going to a referenced document', function () {
    it('opens it in a new tab, asking only the collection named like the field', async function () {
      await renderTab();
      goTo('order.productIds.1');
      await answer('product', [{ _id: otherId }]);
      await expectOpened('product', otherId);
      expect(searched()).to.deep.equal(['product']);
      expect(find).to.have.been.calledWith(
        'shop.product',
        { _id: otherId },
        sinon.match({ limit: 1, maxTimeMS: 5000 })
      );
    });

    it('otherwise searches 20 collections at once until one has it', async function () {
      collections = [
        { name: 'summary', ns: 'shop.summary', type: 'view' },
        { name: 'events', ns: 'shop.events', type: 'timeseries' },
        ...toCollections([...manyNames, 'customers']),
      ];
      await renderTab({ maxTimeMS: 100 });
      goTo('customer_id');
      await answer('customers', []);
      await answer('coll0', []);
      // Does not wait for the ones that did not answer yet
      await answer('coll20', [{ _id: id }]);
      await expectOpened('coll20', id);
      Object.values(lookups).forEach((resolve) => resolve([]));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(searched()).to.deep.equal([
        'customers',
        ...manyNames.slice(0, 21),
      ]);
      expect(find.lastCall.args[2]).to.have.property('maxTimeMS', 100);
    });

    for (const stop of ['leaving the tab', 'closing the message']) {
      it(`shows progress and stops searching when ${stop}`, async function () {
        collections = toCollections(manyNames);
        const { leaveTab } = await renderTab();
        goTo('customer_id');
        const progress = await screen.findByText(
          'Looking for referenced document',
          undefined,
          { timeout: 10_000 }
        );
        if (stop === 'leaving the tab') {
          leaveTab();
        } else {
          userEvent.click(screen.getByLabelText('Close Message'));
        }
        await waitFor(() => expect(progress.isConnected).to.equal(false));
        Object.values(lookups).forEach((resolve) => resolve([]));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(searched()).to.deep.equal(manyNames.slice(0, 20));
      });
    }

    it('only opens the one that was asked for last', async function () {
      await renderTab();
      goTo('customer_id');
      await waitFor(() => expect(searched()).to.deep.equal(['customers']));
      goTo('order.productIds.1');
      await answer('customers', [{ _id: id }]);
      await answer('product', [{ _id: otherId }]);
      await expectOpened('product', otherId);
    });

    it('says that it could not find it when no collection has it or some cannot be searched', async function () {
      find.resolves([]);
      find.withArgs('shop.people').rejects(new Error('Denied'));
      await renderTab();
      goTo('customer_id');
      expect(await screen.findByText(/^Could not find a document/)).to.exist;
      expect(screen.getByText('Searched 2 of 3 listed collections in shop.')).to
        .exist;
    });

    it('is offered for every ObjectId but the own _id and decrypted values', async function () {
      await renderTab({ isReadonly: true });
      expect(
        screen
          .getAllByLabelText(/^Go to referenced document/)
          .map((button) => button.getAttribute('aria-label'))
      ).to.deep.equal([
        'Go to referenced document: customer_id',
        'Go to referenced document: order.productIds.0',
        'Go to referenced document: order.productIds.1',
      ]);
    });

    it('is not offered for Data Federation', async function () {
      await renderTab({ isDataLake: true });
      expect(screen.queryByLabelText(/^Go to referenced document/)).to.not
        .exist;
    });

    it('uses the edited value from the context menu, but only when it is valid', async function () {
      await renderTab();
      userEvent.dblClick(screen.getByTitle(id.toHexString()));
      const key = screen.getByDisplayValue('customer_id');
      expect(screen.queryByLabelText(/^Go to referenced document/)).to.not
        .exist;
      const value = screen.getByDisplayValue(id.toHexString());
      userEvent.clear(value);
      userEvent.type(value, otherId.toHexString());
      userEvent.click(key, { button: 2 });
      userEvent.click(screen.getByText('Go to referenced document'));
      await answer('customers', [{ _id: otherId }]);
      await expectOpened('customers', otherId);

      userEvent.type(value, 'x');
      userEvent.click(key, { button: 2 });
      expect(screen.getByText('Copy value')).to.exist;
      expect(screen.queryByText('Go to referenced document')).to.not.exist;
    });
  });
});
