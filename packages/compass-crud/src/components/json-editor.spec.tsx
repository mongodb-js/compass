import React, { type ComponentProps } from 'react';
import { expect } from 'chai';
import { BSON, Long, ObjectId } from 'bson';
import sinon from 'sinon';
import {
  act,
  render,
  screen,
  userEvent,
  waitFor,
} from '@mongodb-js/testing-library-compass';
import HadronDocument from '@mongodb-js/hadron-document';
import {
  getCodemirrorEditorValue,
  setCodemirrorEditorValue,
} from '@mongodb-js/compass-editor';
import JSONEditor from './json-editor';

function renderJSONEditor(
  props: Partial<ComponentProps<typeof JSONEditor>> = {}
) {
  const doc = new HadronDocument({});
  doc.editing = true;
  return render(
    <JSONEditor doc={doc} editable namespace="airbnb.listings" {...props} />
  );
}

describe('JSONEditor', function () {
  const oid = '65fa1234567890abcdef1234';
  const cost = { $numberLong: '99' };

  async function replace(text: string) {
    await setCodemirrorEditorValue(screen.getByTestId('json-editor'), text);
    userEvent.click(screen.getByText('Replace'));
  }

  it('preserves literal documents and BSON scalars with identical Extended JSON', async function () {
    const original = {
      _id: 'literal',
      note: 'v1',
      sku: { $oid: oid },
      units: { $numberLong: '9007199254740993' },
      calendar: { $date: { $numberLong: '1709210096789' } },
      literalDate: { $date: Long.fromNumber(1709210096789) },
      id: new ObjectId(oid),
      amount: Long.fromString('9007199254740993'),
      date: new Date(1709210096789),
    };
    const doc = new HadronDocument(original);
    const replaceDocument = sinon.stub().resolves();
    renderJSONEditor({ doc, replaceDocument });
    userEvent.click(screen.getByLabelText('Edit'));
    const text = getCodemirrorEditorValue(screen.getByTestId('json-editor'));
    await replace(text.replace('v1', 'v2'));

    expect(replaceDocument).to.have.been.calledOnceWithExactly(doc);
    expect(doc.get('sku')?.currentType).to.equal('Object');
    expect(BSON.serialize(doc.generateObject())).to.deep.equal(
      BSON.serialize({ ...original, note: 'v2' })
    );
  });

  it('keeps unchanged siblings when editing a nested field and appending to an array', async function () {
    const original = {
      outer: { inner: { cost, note: 'x' } },
      items: [{ cost, name: 'x' }, 'tail'],
    };
    const doc = new HadronDocument(original);
    doc.startEditing();
    const replaceDocument = sinon.stub().resolves();
    renderJSONEditor({ doc, replaceDocument });
    const edited = {
      outer: { inner: { cost, note: 'z' } },
      items: [...original.items, 'new'],
    };
    await replace(JSON.stringify(edited));

    expect(replaceDocument).to.have.been.calledOnceWithExactly(doc);
    expect(BSON.serialize(doc.generateObject())).to.deep.equal(
      BSON.serialize(edited)
    );
  });

  it('keeps the draft and blocks ambiguous deletions before changing the document', async function () {
    const original = { items: [cost, Long.fromNumber(99)] };
    const doc = new HadronDocument(original);
    doc.startEditing();
    const replaceDocument = sinon.stub().resolves();
    const view = renderJSONEditor({ doc, replaceDocument });
    const draft = JSON.stringify({ items: [cost] });
    await replace(draft);

    expect(replaceDocument).not.to.have.been.called;
    expect(screen.getByText(/array.*List View/i)).to.be.visible;
    view.unmount();
    renderJSONEditor({ doc, replaceDocument });
    expect(screen.getByText(/array.*List View/i)).to.be.visible;
    expect(
      getCodemirrorEditorValue(screen.getByTestId('json-editor'))
    ).to.equal(draft);
    expect(BSON.serialize(doc.generateObject())).to.deep.equal(
      BSON.serialize(original)
    );
    await replace(JSON.stringify({ items: [cost, cost, 'added'] }));
    expect(replaceDocument).to.have.been.calledOnce;
    expect(BSON.serialize(doc.generateObject())).to.deep.equal(
      BSON.serialize({ items: [...original.items, 'added'] })
    );
  });

  it('keeps the draft when renaming two items could exchange BSON types', async function () {
    const original = {
      items: [
        { name: 'A', cost },
        { name: 'B', cost: Long.fromNumber(99) },
      ],
    };
    const doc = new HadronDocument(original);
    const replaceDocument = sinon.stub().resolves();
    const view = renderJSONEditor({ doc, replaceDocument });
    userEvent.click(screen.getByLabelText('Edit'));
    const draft = getCodemirrorEditorValue('json-editor')
      .replace('"B"', '"C"')
      .replace('"A"', '"B"');
    await replace(draft);

    expect(replaceDocument).not.to.have.been.called;
    expect(BSON.serialize(doc.generateObject())).to.deep.equal(
      BSON.serialize(original)
    );
    view.unmount();
    renderJSONEditor({ doc, replaceDocument });
    expect(getCodemirrorEditorValue('json-editor')).to.equal(draft);
    expect(screen.getByText(/array.*List View/i)).to.be.visible;
  });

  it('keeps the existing top-level ordering and starts a new snapshot after saving', async function () {
    const doc = new HadronDocument({
      _id: 'a',
      cost,
      remove: true,
      note: 'old',
    });
    const replaceDocument = sinon.stub().callsFake(() => {
      doc.onUpdateSuccess(doc.generateObject());
    });
    renderJSONEditor({ doc, replaceDocument });
    userEvent.click(screen.getByLabelText('Edit'));
    await replace(
      '{"_id":"a","note":"new","cost":{"$numberLong":"100"},"added":true}'
    );
    expect(Object.keys(doc.generateObject())).to.deep.equal([
      '_id',
      'cost',
      'added',
      'note',
    ]);
    await waitFor(() => {
      expect(getCodemirrorEditorValue('json-editor')).to.equal(doc.toEJSON());
    });
    userEvent.click(screen.getByLabelText('Edit'));
    await replace(doc.toEJSON().replace('new', 'last'));
    expect(replaceDocument).to.have.been.calledTwice;
    expect(doc.get('cost')?.currentType).to.equal('Int64');
  });

  it('uses the initial BSON after a failed replacement and a remount', async function () {
    const original = {
      _id: 'original',
      cost,
      note: 'before',
      sku: { $oid: oid },
    };
    const doc = new HadronDocument(original);
    const replaceDocument = sinon.stub().resolves();
    replaceDocument.onFirstCall().callsFake(() => {
      doc.onUpdateError(new Error('Write failed'));
    });
    const view = renderJSONEditor({ doc, replaceDocument });
    userEvent.click(screen.getByLabelText('Edit'));
    const failed = '{"_id":"changed","cost":{"$numberLong":"100"}}';
    await replace(failed);
    expect(screen.getByText('Write failed')).to.be.visible;
    expect(
      doc.getQueryForOriginalKeysAndValuesForSpecifiedKeys({
        alwaysIncludeKeys: [['_id']],
      })
    ).to.deep.equal({ _id: 'original' });
    view.unmount();
    renderJSONEditor({ doc, replaceDocument });
    expect(
      getCodemirrorEditorValue(screen.getByTestId('json-editor'))
    ).to.equal(failed);
    const corrected = { ...original, note: 'after' };
    await replace(JSON.stringify(corrected));
    expect(replaceDocument).to.have.been.calledTwice;
    expect(BSON.serialize(doc.generateObject())).to.deep.equal(
      BSON.serialize(corrected)
    );
  });

  it('places a new field according to the corrected draft on retry', async function () {
    const doc = new HadronDocument({ _id: 'a', note: 'old' });
    const replaceDocument = sinon.stub().resolves();
    renderJSONEditor({ doc, replaceDocument });
    userEvent.click(screen.getByLabelText('Edit'));
    await replace('{"_id":"a","extra":true,"note":"first"}');
    act(() => doc.onUpdateError(new Error('Write failed')));

    const corrected = { _id: 'a', note: 'next', extra: true };
    await replace(JSON.stringify(corrected));
    expect(replaceDocument).to.have.been.calledTwice;
    expect(BSON.serialize(doc.generateObject())).to.deep.equal(
      BSON.serialize(corrected)
    );
  });

  it('restores an invalid draft and starts a fresh edit after cancellation', async function () {
    const doc = new HadronDocument({ cost, note: 'first' });
    const replaceDocument = sinon.stub().resolves();
    const view = renderJSONEditor({ doc, replaceDocument });
    userEvent.click(screen.getByLabelText('Edit'));
    const invalid = '{"cost":{"$oid":"invalid"}}';
    await setCodemirrorEditorValue(screen.getByTestId('json-editor'), invalid);
    view.unmount();
    renderJSONEditor({ doc, replaceDocument });
    expect(
      getCodemirrorEditorValue(screen.getByTestId('json-editor'))
    ).to.equal(invalid);
    expect(screen.getByTestId('update-button')).to.have.attribute(
      'aria-disabled',
      'true'
    );
    expect(doc.get('cost')?.currentType).to.equal('Object');
    userEvent.click(screen.getByText('Cancel'));
    await waitFor(() => {
      expect(getCodemirrorEditorValue('json-editor')).to.equal(doc.toEJSON());
    });
    expect(doc.modifiedEJSONString).to.equal(null);
    act(() => {
      doc.get('cost')?.edit(Long.fromNumber(99));
      doc.startEditing();
    });
    await replace(JSON.stringify({ cost, note: 'second' }));
    expect(replaceDocument).to.have.been.calledOnce;
    expect(doc.get('cost')?.currentType).to.equal('Int64');
  });

  context('shows error messages', function () {
    it('rejects a non-document replacement without applying it', async function () {
      const doc = new HadronDocument({ cost });
      const replaceDocument = sinon.stub().resolves();
      renderJSONEditor({ doc, replaceDocument });
      userEvent.click(screen.getByLabelText('Edit'));
      await replace('null');
      expect(screen.getByText(/enter a document/i)).to.be.visible;
      expect(replaceDocument).not.to.have.been.called;
      expect(doc.get('cost')?.currentType).to.equal('Object');
    });
    it('shows error message for invalid JSON', async function () {
      renderJSONEditor();
      await setCodemirrorEditorValue(
        screen.getByTestId('json-editor'),
        '{ "name": } '
      );
      const errorMessage = await screen.findByText(/unexpected token/i);
      expect(errorMessage).to.exist;
    });
    it('show error message for valid EJSON', async function () {
      renderJSONEditor();
      await setCodemirrorEditorValue(
        screen.getByTestId('json-editor'),
        '{ "invalid_long": { "$numberLong": "1234567234324812317654321" } } '
      );
      const errorMessage = await screen.findByText(
        /numberLong string is too long/i
      );
      expect(errorMessage).to.exist;
    });
  });
});
