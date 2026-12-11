import React from 'react';
import { render, screen, userEvent } from '@mongodb-js/testing-library-compass';
import HadronDocument from '@mongodb-js/hadron-document';
import { expect } from 'chai';
import sinon from 'sinon';

import ReadonlyDocument from './readonly-document';

describe('<ReadonlyDocument />', function () {
  describe('render', function () {
    // The document actions are only visible once the document is hovered.
    function hoverDocument() {
      userEvent.hover(
        screen.getByTestId('readonly-document').firstElementChild as Element
      );
    }

    it('renders the list div', function () {
      render(<ReadonlyDocument doc={new HadronDocument({ a: 1 })} />);
      expect(screen.getByTestId('readonly-document')).to.exist;
    });

    it('renders the expand/collapse button for a non-empty document', function () {
      render(<ReadonlyDocument doc={new HadronDocument({ a: 1 })} />);
      hoverDocument();
      expect(screen.getByRole('button', { name: 'Expand all' })).to.exist;
    });

    it('does not render the expand/collapse button for an empty document', function () {
      render(<ReadonlyDocument doc={new HadronDocument({})} />);
      hoverDocument();
      expect(screen.queryByTestId('readonly-document-empty')).to.exist;
      expect(screen.queryByRole('button', { name: 'Expand all' })).to.not.exist;
    });

    it('still renders the other actions for an empty document', function () {
      render(
        <ReadonlyDocument
          doc={new HadronDocument({})}
          copyToClipboard={sinon.spy()}
          openInsertDocumentDialog={sinon.spy()}
        />
      );
      hoverDocument();
      expect(screen.getByRole('button', { name: 'Copy document to clipboard' }))
        .to.exist;
      expect(screen.getByRole('button', { name: 'Clone document' })).to.exist;
      expect(screen.queryByRole('button', { name: 'Expand all' })).to.not.exist;
    });
  });
});
