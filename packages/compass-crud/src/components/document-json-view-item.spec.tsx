import React from 'react';
import {
  act,
  render,
  screen,
  userEvent,
  waitFor,
} from '@mongodb-js/testing-library-compass';
import { BSON } from 'bson';
import {
  getCodemirrorEditorValue,
  setCodemirrorEditorValue,
} from '@mongodb-js/compass-editor';
import { expect } from 'chai';
import sinon from 'sinon';
import HadronDocument from '@mongodb-js/hadron-document';
import { DocumentJsonViewItem } from './document-json-view-item';

describe('DocumentJsonViewItem', function () {
  let doc: HadronDocument;
  let copyToClipboardStub: sinon.SinonStub;
  let openInsertDocumentDialogStub: sinon.SinonStub;

  beforeEach(function () {
    doc = new HadronDocument({
      _id: 1,
      name: 'test',
      url: 'https://mongodb.com',
      nested: { field: 'value' },
    });

    copyToClipboardStub = sinon.stub();
    openInsertDocumentDialogStub = sinon.stub();
  });

  afterEach(function () {
    sinon.restore();
  });

  it('renders the JSON editor component', function () {
    render(
      <DocumentJsonViewItem
        doc={doc}
        docRef={null}
        docIndex={0}
        namespace="test.test"
        isEditable={true}
        copyToClipboard={copyToClipboardStub}
        openInsertDocumentDialog={openInsertDocumentDialogStub}
      />
    );

    // Should render without error
    expect(document.querySelector('[data-testid="editable-json"]')).to.exist;
  });

  it('renders context menu when right-clicked', function () {
    const { container } = render(
      <DocumentJsonViewItem
        doc={doc}
        docRef={null}
        docIndex={0}
        namespace="test.test"
        isEditable={true}
        copyToClipboard={copyToClipboardStub}
        openInsertDocumentDialog={openInsertDocumentDialogStub}
      />
    );

    const element = container.firstChild as HTMLElement;

    // Right-click to open context menu
    userEvent.click(element, { button: 2 });

    // Should show context menu with expected items
    expect(screen.getByText('Copy document as Shell Syntax')).to.exist;
    expect(screen.getByText('Copy document as EJSON')).to.exist;
    expect(screen.getByText('Clone document...')).to.exist;
    expect(screen.getByText('Delete document')).to.exist;
  });

  it('discards a failed replacement when cancelling from the context menu', async function () {
    const original = { note: 'v1', cost: { $numberLong: '42' } };
    doc = new HadronDocument(original);
    const replaceDocument = sinon.stub().resolves();
    const item = (
      <DocumentJsonViewItem
        doc={doc}
        docRef={null}
        docIndex={0}
        namespace="test.test"
        isEditable
        replaceDocument={replaceDocument}
      />
    );
    const view = render(item);
    userEvent.click(screen.getByLabelText('Edit'));
    const initial = doc.toEJSON();
    const draft = initial.replace('42', '43');
    await setCodemirrorEditorValue('json-editor', draft);
    userEvent.click(screen.getByText('Replace'));
    view.unmount();
    act(() => doc.onUpdateError(new Error('Write failed')));

    expect(doc.generateObject()).to.deep.equal(original);
    const { container } = render(item);
    expect(getCodemirrorEditorValue('json-editor')).to.equal(draft);
    userEvent.click(container.firstChild as HTMLElement, { button: 2 });
    userEvent.click(screen.getByText('Cancel editing'));
    await waitFor(() => {
      expect(getCodemirrorEditorValue('json-editor')).to.equal(initial);
    });
    userEvent.click(screen.getByLabelText('Edit'));
    await setCodemirrorEditorValue(
      'json-editor',
      getCodemirrorEditorValue('json-editor').replace('v1', 'v2')
    );
    userEvent.click(screen.getByText('Replace'));

    expect(replaceDocument).to.have.been.calledTwice;
    expect(BSON.serialize(doc.generateObject())).to.deep.equal(
      BSON.serialize({ ...original, note: 'v2' })
    );
  });

  it('renders scroll trigger when docIndex is 0', function () {
    const scrollTriggerRef = React.createRef<HTMLDivElement>();

    render(
      <DocumentJsonViewItem
        doc={doc}
        docRef={null}
        docIndex={0}
        namespace="test.test"
        isEditable={true}
        scrollTriggerRef={scrollTriggerRef}
        copyToClipboard={copyToClipboardStub}
        openInsertDocumentDialog={openInsertDocumentDialogStub}
      />
    );

    expect(scrollTriggerRef.current).to.exist;
  });

  it('does not render scroll trigger when docIndex is not 0', function () {
    const scrollTriggerRef = React.createRef<HTMLDivElement>();

    render(
      <DocumentJsonViewItem
        doc={doc}
        docRef={null}
        docIndex={1}
        namespace="test.test"
        isEditable={true}
        scrollTriggerRef={scrollTriggerRef}
        copyToClipboard={copyToClipboardStub}
        openInsertDocumentDialog={openInsertDocumentDialogStub}
      />
    );

    expect(scrollTriggerRef.current).to.be.null;
  });
});
