import React from 'react';
import {
  render,
  screen,
  within,
  userEvent,
} from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import sinon from 'sinon';

import { IndexesToolbar } from './indexes-toolbar';

describe('IndexesToolbar Component', function () {
  const renderIndexesToolbar = (
    props: Partial<React.ComponentProps<typeof IndexesToolbar>> = {},
    preferences = {}
  ) => {
    render(
      <IndexesToolbar
        indexView="regular-indexes"
        hasTooManyIndexes={false}
        errorMessage={null}
        isReadonlyView={false}
        isWritable={true}
        writeStateDescription={undefined}
        onRefreshIndexes={() => {}}
        isSearchIndexesSupported={false}
        isRefreshing={false}
        onIndexViewChanged={() => {}}
        onCreateRegularIndexClick={() => {}}
        onCreateSearchIndexClick={() => {}}
        namespace=""
        showAtlasSearchLink={false}
        serverVersion={'8.0.11'}
        {...props}
      />,
      { preferences }
    );
  };

  describe('when rendered', function () {
    describe('with atlas search index management is disabled', function () {
      beforeEach(function () {
        renderIndexesToolbar({});
      });

      it('should render the create index button enabled', function () {
        expect(
          screen
            .getByText('Create Index')
            .closest('button')
            ?.getAttribute('aria-disabled')
        ).to.equal('false');
      });
    });

    describe('with atlas search index management is enabled', function () {
      describe('when cluster has Atlas Search available', function () {
        beforeEach(function () {
          renderIndexesToolbar({ isSearchIndexesSupported: true });
        });

        it('should render the create index dropdown button enabled', async function () {
          const createSplitDropdown = screen.getByTestId(
            'multiple-index-types-creation-dropdown-show-actions'
          );
          expect(createSplitDropdown).to.exist;
          expect(createSplitDropdown).to.not.have.attr('disabled');

          userEvent.click(createSplitDropdown);

          expect((await screen.findByText('Index')).closest('button')).to.be
            .visible;
          expect((await screen.findByText('Search Index')).closest('button')).to
            .be.visible;
        });
      });

      describe('when cluster does not support Atlas Search', function () {
        beforeEach(function () {
          renderIndexesToolbar({ isSearchIndexesSupported: false });
        });

        it('should render the create index button only', function () {
          expect(
            screen.getByText('Create Index').closest('button')
          ).to.not.have.attr('disabled');
        });
      });
    });
  });

  describe('when it is a readonly view', function () {
    describe('and server version is < 8.1+', function () {
      beforeEach(function () {
        renderIndexesToolbar({
          isReadonlyView: true,
          indexView: 'search-indexes',
        });
      });

      it('should not render the create index button', function () {
        expect(screen.queryByText('Create Index')).to.not.exist;
      });

      it('should not render the create search index button', function () {
        expect(screen.queryByText('Create Search Index')).to.not.exist;
      });

      it('should not render the refresh button', function () {
        expect(screen.queryByText('Refresh')).to.not.exist;
      });
    });
    describe('and server version is > 8.1+', function () {
      beforeEach(function () {
        renderIndexesToolbar({
          isReadonlyView: true,
          serverVersion: '8.1.0',
          indexView: 'search-indexes',
        });
      });

      it('should not render the create index button', function () {
        expect(screen.queryByText('Create Index')).to.not.exist;
      });

      it('should render the create search index button', function () {
        expect(screen.getByText('Create Search Index')).to.be.visible;
      });

      it('should render the refresh button', function () {
        expect(screen.queryByText('Refresh')).to.be.visible;
      });
    });

    describe('and pipeline is not queryable', function () {
      it('should hide the toolbar when there are no search indexes', function () {
        renderIndexesToolbar({
          isReadonlyView: true,
          serverVersion: '8.1.0',
          indexView: 'search-indexes',
          isViewPipelineSearchQueryable: false,
          hasSearchIndexes: false,
        });

        expect(screen.queryByTestId('indexes-toolbar')).to.not.exist;
        expect(screen.queryByText('Create Search Index')).to.not.exist;
      });

      it('should render the create search index button disabled when there are existing search indexes', function () {
        renderIndexesToolbar({
          isReadonlyView: true,
          serverVersion: '8.1.0',
          indexView: 'search-indexes',
          isViewPipelineSearchQueryable: false,
          hasSearchIndexes: true,
        });

        expect(screen.getByText('Create Search Index')).to.be.visible;
        expect(
          screen
            .getByText('Create Search Index')
            .closest('button')
            ?.getAttribute('aria-disabled')
        ).to.equal('true');
      });
    });
  });

  describe('when it is preferences ReadWrite', function () {
    beforeEach(function () {
      renderIndexesToolbar(undefined, {
        readWrite: true,
        enableIndexesManagement: false,
      });
    });

    it('should not render the create index button', function () {
      expect(screen.queryByText('Create Index')).to.not.exist;
    });
  });

  describe('when it is preferences ReadWrite but the user can manage indexes', function () {
    beforeEach(function () {
      renderIndexesToolbar(undefined, {
        readWrite: true,
        enableIndexesManagement: true,
      });
    });

    it('should render the create index button', function () {
      expect(screen.getByText('Create Index')).to.be.visible;
    });
  });

  describe('when there is an error', function () {
    beforeEach(function () {
      renderIndexesToolbar({
        errorMessage: 'Pineapple',
      });
    });

    it('should not render the create index button', function () {
      expect(screen.queryByText('Create Index')).to.not.exist;
    });

    it('should render the error', function () {
      expect(screen.getByText('Pineapple')).to.be.visible;
    });
  });

  describe('when the write state is not writable', function () {
    beforeEach(function () {
      renderIndexesToolbar({
        isWritable: false,
      });
    });

    it('should render the create index button disabled', function () {
      expect(
        screen
          .getByText('Create Index')
          .closest('button')
          ?.getAttribute('aria-disabled')
      ).to.equal('true');
    });
  });

  describe('allows creating of indexes', function () {
    context('when search indexes is not supported', function () {
      it('calls onCreateRegularIndexClick when index button is clicked', function () {
        const onCreateRegularIndexClickSpy = sinon.spy();
        renderIndexesToolbar({
          onCreateRegularIndexClick: onCreateRegularIndexClickSpy,
        });
        expect(onCreateRegularIndexClickSpy).to.not.have.been.called;

        screen.getByRole('button', { name: 'Create Index' }).click();

        expect(onCreateRegularIndexClickSpy).to.have.been.calledOnce;
      });
    });

    context('when search indexes is supported', function () {
      it('calls onCreateRegularIndexClick when index button is clicked', async function () {
        const onCreateRegularIndexClickSpy = sinon.spy();
        renderIndexesToolbar({
          isSearchIndexesSupported: true,
          onCreateRegularIndexClick: onCreateRegularIndexClickSpy,
        });

        // open the dropdown
        userEvent.click(
          screen.getByTestId(
            'multiple-index-types-creation-dropdown-show-actions'
          )
        );

        expect(onCreateRegularIndexClickSpy).to.not.have.been.called;

        // click the button, waiting for the menu to be rendered first
        userEvent.click(
          await screen.findByTestId(
            'multiple-index-types-creation-dropdown-createRegularIndex-action'
          )
        );

        expect(onCreateRegularIndexClickSpy).to.have.been.calledOnce;
      });
      it('calls onCreateSearchIndexClick when index button is clicked', async function () {
        const onCreateSearchIndexClickSpy = sinon.spy();
        renderIndexesToolbar({
          isSearchIndexesSupported: true,
          onCreateSearchIndexClick: onCreateSearchIndexClickSpy,
        });

        // open the dropdown
        userEvent.click(
          screen.getByTestId(
            'multiple-index-types-creation-dropdown-show-actions'
          )
        );

        expect(onCreateSearchIndexClickSpy).to.not.have.been.called;

        // click the button, waiting for the menu to be rendered first
        userEvent.click(
          await screen.findByTestId(
            'multiple-index-types-creation-dropdown-createSearchIndex-action'
          )
        );

        expect(onCreateSearchIndexClickSpy).to.have.been.calledOnce;
      });
    });
  });

  describe('when the refresh button is clicked', function () {
    it('renders refresh button - enabled state', function () {
      renderIndexesToolbar({
        isRefreshing: false,
      });
      const refreshButton = screen.getByRole('button', { name: /refresh/i });
      expect(refreshButton).to.exist;
      expect(refreshButton.getAttribute('aria-disabled')).to.equal('false');
    });

    it('renders refresh button - disabled state', function () {
      renderIndexesToolbar({
        isRefreshing: true,
      });
      const refreshButton = screen.getByRole('button', { name: /refresh/i });
      expect(refreshButton).to.exist;
      expect(refreshButton.getAttribute('aria-disabled')).to.not.be.null;
      expect(within(refreshButton).getByTitle(/refreshing indexes/i)).to.exist;
    });

    it('should call onRefreshIndexes', function () {
      const onRefreshIndexesSpy = sinon.spy();
      renderIndexesToolbar({
        onRefreshIndexes: onRefreshIndexesSpy,
      });
      const refreshButton = screen.getByRole('button', { name: /refresh/i });
      expect(onRefreshIndexesSpy.callCount).to.equal(0);
      userEvent.click(refreshButton);
      expect(onRefreshIndexesSpy).to.have.been.calledOnce;
    });
  });

  describe('when there are too many indexes', function () {
    it('should render insights for too many indexes', function () {
      renderIndexesToolbar({
        hasTooManyIndexes: true,
      });
      expect(() =>
        screen.getByRole('button', { name: /insight/i })
      ).to.not.throw();
    });

    context('and when there is an error', function () {
      it('should not render insights', function () {
        renderIndexesToolbar({
          hasTooManyIndexes: true,
          errorMessage: 'Something bad happened',
        });
        expect(() =>
          screen.getByRole('button', { name: /insight/i })
        ).to.throw();
      });
    });
  });

  describe('segment control', function () {
    let onChangeViewCallback: sinon.SinonSpy;

    beforeEach(function () {
      onChangeViewCallback = sinon.spy();
    });

    it('when it supports search management, it changes tab view', function () {
      renderIndexesToolbar({
        isSearchIndexesSupported: true,
        onIndexViewChanged: onChangeViewCallback,
      });
      const segmentControl = screen.getByText('Search Indexes');
      userEvent.click(segmentControl);

      expect(onChangeViewCallback).to.have.been.calledOnce;
      expect(onChangeViewCallback.firstCall.args[0]).to.equal('search-indexes');
    });

    it('when it does not support search management, it renders tab as disabled', function () {
      renderIndexesToolbar({
        isSearchIndexesSupported: false,
        onIndexViewChanged: onChangeViewCallback,
      });
      const segmentControl = screen.getByText('Search Indexes');
      userEvent.click(segmentControl);

      expect(segmentControl.closest('button')).to.have.attr('disabled');
      expect(onChangeViewCallback).to.not.have.been.calledOnce;
    });

    describe('and readonly view >8.1', function () {
      beforeEach(function () {
        renderIndexesToolbar({
          isReadonlyView: true,
          serverVersion: '8.1.0',
        });
      });

      it('it renders tabs with Indexes disabled', function () {
        const indexesTab = screen.getByText('Indexes');
        expect(indexesTab).to.be.visible;
        expect(indexesTab.closest('button')).to.have.attr('disabled');
        expect(screen.getByText('Search Indexes')).to.be.visible;
      });
    });
  });
});
