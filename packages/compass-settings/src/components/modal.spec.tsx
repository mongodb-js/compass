import React from 'react';
import type { ComponentProps } from 'react';
import {
  render,
  screen,
  within,
  waitFor,
  cleanup,
  userEvent,
} from '@mongodb-js/testing-library-compass';
import { spy } from 'sinon';
import type { SinonSpy } from 'sinon';
import { expect } from 'chai';
import { Provider } from 'react-redux';

import configureStore from '../../test/configure-store';
import { SettingsModal } from './modal';

describe('SettingsModal', function () {
  let onCloseSpy: SinonSpy;
  let onSaveSpy: SinonSpy;
  let onSelectTabSpy: SinonSpy;
  let renderSettingsModal: (
    props?: Partial<ComponentProps<typeof SettingsModal>>
  ) => void;

  beforeEach(function () {
    onCloseSpy = spy();
    onSaveSpy = spy();
    onSelectTabSpy = spy();

    const store = configureStore();
    renderSettingsModal = (
      props: Partial<ComponentProps<typeof SettingsModal>> = {}
    ) => {
      render(
        <Provider store={store}>
          <SettingsModal
            isOpen={false}
            onClose={onCloseSpy}
            onSave={onSaveSpy}
            onSelectTab={onSelectTabSpy}
            selectedTab={undefined}
            hasChangedSettings={false}
            isSaving={false}
            userConfigurableSettings={{ autoUpdates: true }}
            {...props}
          />
        </Provider>
      );
    };
  });

  afterEach(function () {
    cleanup();
  });

  it('renders nothing until it is open and loaded', function () {
    renderSettingsModal({ isOpen: false });
    expect(screen.getByTestId('settings-modal')).to.be.closed;
  });

  it('modal footer actions', async function () {
    renderSettingsModal({ isOpen: true, hasChangedSettings: true });
    expect(onSaveSpy.callCount).to.equal(0);

    await waitFor(() => {
      const container = screen.getByTestId('settings-modal');
      const saveButton = within(container).getByRole('button', {
        name: 'Save',
      });
      expect(saveButton).to.exist;

      userEvent.click(saveButton);
      expect(onSaveSpy.calledOnce).to.be.true;
    });
  });

  it('shows a spinner and disables the save button while saving', function () {
    renderSettingsModal({
      isOpen: true,
      hasChangedSettings: true,
      isSaving: true,
    });

    const saveButton = within(screen.getByTestId('settings-modal')).getByRole(
      'button',
      { name: /save/i }
    );

    expect(within(saveButton).getByTitle('Saving settings')).to.exist;
    expect(saveButton.getAttribute('aria-disabled')).to.equal('true');
  });

  it('does not show empty categories', async function () {
    renderSettingsModal({ isOpen: true, userConfigurableSettings: {} });

    let sidebar!: HTMLElement;
    await waitFor(() => {
      const container = screen.getByTestId('settings-modal');
      sidebar = within(container).getByTestId('settings-modal-sidebar');
      expect(sidebar).to.exist;
    });

    for (const option of ['privacy', 'ai', 'preview']) {
      const button = within(sidebar).queryByTestId(`sidebar-${option}-item`);
      expect(button, `it renders ${option} button`).to.not.exist;
    }
  });

  it('navigates between settings', async function () {
    renderSettingsModal({ isOpen: true });

    let sidebar!: HTMLElement;
    await waitFor(() => {
      const container = screen.getByTestId('settings-modal');
      sidebar = within(container).getByTestId('settings-modal-sidebar');
      expect(sidebar).to.exist;
    });

    for (const option of ['privacy']) {
      const button = within(sidebar).getByTestId(`sidebar-${option}-item`);
      expect(button, `it renders ${option} button`).to.exist;
      userEvent.click(button);

      const selectedTab = onSelectTabSpy.lastCall.args[0];
      expect(selectedTab).to.equal(option);
      cleanup();
      renderSettingsModal({ isOpen: true, selectedTab });
      const tab = screen.getByTestId('settings-modal-content');
      expect(
        tab.getAttribute('aria-labelledby'),
        `it renders ${option} tab`
      ).to.equal(`${option}-tab`);
    }
  });
});
