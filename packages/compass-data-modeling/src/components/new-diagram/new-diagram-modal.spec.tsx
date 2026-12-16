import React from 'react';
import { expect } from 'chai';
import {
  screen,
  userEvent,
  waitFor,
  within,
} from '@mongodb-js/testing-library-compass';
import { createSandboxFromDefaultPreferences } from '@mongodb-js/compass-preferences-model';
import { createNewDiagram } from '../../store/generate-diagram-wizard';
import { renderWithStore } from '../../../test/setup-store';
import type { DataModelingStore } from '../../../test/setup-store';
import NewDiagramModal from './new-diagram-modal';

async function openNewDiagramModal(store: DataModelingStore) {
  store.dispatch(createNewDiagram());
  return await screen.findByTestId('new-diagram-modal');
}

async function setSetupDiagramStep(
  store: DataModelingStore,
  {
    connection,
    databaseName,
    diagramName,
  }: {
    connection?: {
      id: string;
      name: string;
    };
    databaseName?: string;
    diagramName?: string;
  }
) {
  await openNewDiagramModal(store);

  if (connection) {
    userEvent.click(screen.getByLabelText('Connection', { selector: 'input' }));
    userEvent.click(screen.getByText(connection.name));
    await waitFor(() => {
      expect(
        store.getState().generateDiagramWizard.formFields.selectedConnection
          .value
      ).to.equal(connection.id);
    });
  }

  if (databaseName) {
    userEvent.click(screen.getByLabelText('Database', { selector: 'input' }));
    userEvent.click(screen.getByText(databaseName));
    await waitFor(() => {
      expect(
        store.getState().generateDiagramWizard.formFields.selectedDatabase.value
      ).to.equal(databaseName);
    });
  }

  if (diagramName) {
    // Clear the name because we auto-generate it when selecting DB
    userEvent.clear(screen.getByRole('textbox', { name: 'Diagram name' }));
    await waitFor(() => {
      expect(
        store.getState().generateDiagramWizard.formFields.diagramName.value
      ).to.equal('');
    });
    userEvent.paste(
      screen.getByRole('textbox', { name: 'Diagram name' }),
      diagramName
    );
    await waitFor(() => {
      expect(
        store.getState().generateDiagramWizard.formFields.diagramName.value
      ).to.equal(diagramName);
    });
  }
}

describe('NewDiagramModal', function () {
  context('setup-diagram step', function () {
    context('enter-name', function () {
      let store: DataModelingStore;
      let modal: HTMLElement;
      beforeEach(async () => {
        const { store: setupStore } = renderWithStore(<NewDiagramModal />);
        store = setupStore;
        modal = await openNewDiagramModal(store);
        expect(modal).to.be.visible;
      });
      it('allows user to enter name for the model', async function () {
        userEvent.type(
          within(modal).getByRole('textbox', { name: 'Diagram name' }),
          'diagram-1'
        );
        await waitFor(() => {
          expect(
            store.getState().generateDiagramWizard.formFields.diagramName.value
          ).to.equal('diagram-1');
        });
      });

      it('keeps next button disabled if diagram name is empty', async function () {
        userEvent.clear(
          within(modal).getByRole('textbox', { name: 'Diagram name' })
        );
        await waitFor(() => {
          expect(
            store.getState().generateDiagramWizard.formFields.diagramName.value
          ).to.be.undefined;
        });
        const button = within(modal).getByRole('button', {
          name: /next/i,
        });
        expect(button.getAttribute('aria-disabled')).to.equal('true');
      });

      it('cancels process when cancel is clicked', function () {
        userEvent.click(
          within(modal).getByRole('button', {
            name: /cancel/i,
          })
        );
        expect(store.getState().generateDiagramWizard.inProgress).to.be.false;
      });
    });

    context('select-connection', function () {
      it('shows error if there are no connections', async function () {
        const { store } = renderWithStore(<NewDiagramModal />, {
          connections: [],
        });
        await openNewDiagramModal(store);
        expect(
          screen.queryByText(
            /You do not have any connections, create a new connection first./
          )
        ).to.exist;
      });

      it('shows list of connections and allows user to select one', async function () {
        const { store } = renderWithStore(<NewDiagramModal />);
        await openNewDiagramModal(store);

        userEvent.click(
          screen.getByLabelText('Connection', { selector: 'input' })
        );
        expect(screen.getByText('Conn1')).to.exist;
        expect(screen.getByText('Conn2')).to.exist;

        userEvent.click(screen.getByText('Conn2'));
        expect(
          store.getState().generateDiagramWizard.formFields.selectedConnection
            .value
        ).to.eq('two');
      });

      it('shows error if it fails to connect', async function () {
        const { store } = renderWithStore(<NewDiagramModal />, {
          services: {
            connections: {
              connect() {
                throw new Error('Can not connect');
              },
              getConnectionById(id: string) {
                return {
                  info: { id },
                };
              },
            } as any,
          },
        });

        await openNewDiagramModal(store);

        userEvent.click(
          screen.getByLabelText('Connection', { selector: 'input' })
        );
        userEvent.click(screen.getByText('Conn2'));

        expect(screen.queryByText(/Connection failed./)).to.exist;
      });
    });

    context('select-database', function () {
      it('shows list of databases and allows user to select one', async function () {
        const { store } = renderWithStore(<NewDiagramModal />);

        await openNewDiagramModal(store);

        userEvent.click(
          screen.getByLabelText('Connection', { selector: 'input' })
        );
        userEvent.click(screen.getByText('Conn2'));
        await waitFor(() => {
          expect(
            store.getState().generateDiagramWizard.formFields.selectedConnection
              .value
          ).to.equal('two');
        });

        userEvent.click(
          screen.getByLabelText('Database', { selector: 'input' })
        );

        expect(screen.getByText('berlin')).to.exist;
        expect(screen.getByText('sample_airbnb')).to.exist;

        userEvent.click(screen.getByText('sample_airbnb'));
        expect(
          store.getState().generateDiagramWizard.formFields.selectedDatabase
            .value
        ).to.eq('sample_airbnb');
      });

      it('auto generates the name of a diagram', async function () {
        const { store } = renderWithStore(<NewDiagramModal />);
        await setSetupDiagramStep(store, {
          connection: { id: 'two', name: 'Conn2' },
          databaseName: 'sample_airbnb',
        });
        await waitFor(() => {
          // Not testing for exact date, but format
          expect(
            store.getState().generateDiagramWizard.formFields.diagramName.value
          ).to.match(/^sample_airbnb_\d{2}_\d{2}_\d{4}$/);
        });
      });

      it('shows error if it fails to fetch list of databases', async function () {
        const { store } = renderWithStore(<NewDiagramModal />, {
          services: {
            connections: {
              connect() {
                return Promise.resolve();
              },
              getConnectionById(id: string) {
                return {
                  info: { id },
                };
              },
              getDataServiceForConnection() {
                return {
                  listDatabases() {
                    throw new Error('Can not list databases');
                  },
                };
              },
            } as any,
          },
        });

        await openNewDiagramModal(store);

        userEvent.click(
          screen.getByLabelText('Connection', { selector: 'input' })
        );
        userEvent.click(screen.getByText('Conn2'));

        await waitFor(() => {
          expect(
            store.getState().generateDiagramWizard.formFields.selectedDatabase
              .error?.message
          ).to.equal('Can not list databases');
        });
        expect(screen.getByText(/Can not list databases/)).to.exist;
      });
    });

    it('allows to proceed to the next step if all fields are valid and have no errors', async function () {
      const { store } = renderWithStore(<NewDiagramModal />);

      await setSetupDiagramStep(store, {
        connection: { id: 'two', name: 'Conn2' },
        databaseName: 'sample_airbnb',
        diagramName: 'diagram1',
      });

      userEvent.click(
        screen.getByRole('button', {
          name: /next/i,
        })
      );

      await waitFor(() => {
        expect(store.getState().generateDiagramWizard.step).to.equal(
          'SELECT_COLLECTIONS'
        );
      });
    });
  });

  context('select-collections step', function () {
    it('shows list of collections', async function () {
      const preferences = await createSandboxFromDefaultPreferences();
      const { store } = renderWithStore(<NewDiagramModal />, {
        services: {
          preferences,
        },
      });
      await setSetupDiagramStep(store, {
        connection: { id: 'two', name: 'Conn2' },
        databaseName: 'sample_airbnb',
        diagramName: 'diagram1',
      });

      userEvent.click(
        screen.getByRole('button', {
          name: /next/i,
        })
      );

      // Verify we're on SELECT_COLLECTIONS by checking the title
      await screen.findByText(/Select collections for/);

      // Verify collections are shown
      expect(screen.getByText('listings')).to.exist;
      expect(screen.getByText('listingsAndReviews')).to.exist;
      expect(screen.getByText('reviews')).to.exist;

      // Click Next to go to DIAGRAM_SETTINGS
      userEvent.click(
        screen.getByRole('button', {
          name: /next/i,
        })
      );

      // Verify we're on DIAGRAM_SETTINGS by checking the title and buttons
      await screen.findByText('Diagram settings');
      expect(screen.getByRole('button', { name: /generate/i })).to.exist;
    });

    it('shows error if it fails to fetch list of collections', async function () {
      const { store } = renderWithStore(<NewDiagramModal />, {
        services: {
          connections: {
            connect() {
              return Promise.resolve();
            },
            getConnectionById(id: string) {
              return {
                info: { id },
              };
            },
            getDataServiceForConnection() {
              return {
                listDatabases() {
                  return [
                    {
                      _id: 'sample_airbnb',
                      name: 'sample_airbnb',
                    },
                  ];
                },
                listCollections() {
                  throw new Error('Can not list collections');
                },
              };
            },
          } as any,
        },
      });

      await setSetupDiagramStep(store, {
        connection: { id: 'two', name: 'Conn2' },
        databaseName: 'sample_airbnb',
        diagramName: 'diagram1',
      });

      // Next to trigger loading collections
      userEvent.click(
        screen.getByRole('button', {
          name: /next/i,
        })
      );

      // Verify error is shown in the UI
      await screen.findByText(/Can not list collections/);
    });
  });

  context('diagram-settings step', function () {
    async function navigateToDiagramSettingsStep(
      store: ReturnType<typeof renderWithStore>['store']
    ) {
      await setSetupDiagramStep(store, {
        connection: { id: 'two', name: 'Conn2' },
        databaseName: 'sample_airbnb',
        diagramName: 'diagram1',
      });

      // Click Next to go to SELECT_COLLECTIONS
      userEvent.click(
        screen.getByRole('button', {
          name: /next/i,
        })
      );

      // Wait for SELECT_COLLECTIONS step
      await screen.findByText(/Select collections for/);

      // Click Next to go to DIAGRAM_SETTINGS
      userEvent.click(
        screen.getByRole('button', {
          name: /next/i,
        })
      );

      // Wait for DIAGRAM_SETTINGS step
      await screen.findByText('Diagram settings');
    }

    it('shows sample size input with default value of 100', async function () {
      const preferences = await createSandboxFromDefaultPreferences();
      const { store } = renderWithStore(<NewDiagramModal />, {
        services: {
          preferences,
        },
      });
      await navigateToDiagramSettingsStep(store);

      const sampleSizeInput = await screen.findByRole('spinbutton', {
        name: 'Sample size',
      });
      expect(sampleSizeInput).to.have.value('100');
    });

    it('allows user to change sample size', async function () {
      const preferences = await createSandboxFromDefaultPreferences();
      const { store } = renderWithStore(<NewDiagramModal />, {
        services: {
          preferences,
        },
      });
      await navigateToDiagramSettingsStep(store);

      const sampleSizeInput = await screen.findByRole('spinbutton', {
        name: 'Sample size',
      });

      // The TextInput is nested inside a Radio component's Label, which
      // intercepts click events from userEvent. We use type() with skipClick
      // and manually position the cursor to type over the existing value.
      sampleSizeInput.focus();
      // Move cursor to end and delete existing content
      userEvent.type(sampleSizeInput, '{backspace}{backspace}{backspace}50', {
        skipClick: true,
      });

      await waitFor(() => {
        expect(sampleSizeInput).to.have.value('50');
      });
    });

    it('allows user to select all documents option', async function () {
      const preferences = await createSandboxFromDefaultPreferences();
      const { store } = renderWithStore(<NewDiagramModal />, {
        services: {
          preferences,
        },
      });
      await navigateToDiagramSettingsStep(store);

      // Verify the sample size radio is selected by default (not All documents)
      const sampleSizeRadio = screen.getByRole('radio', {
        name: /Sample size/,
      });
      expect(sampleSizeRadio).to.have.property('checked', true);

      // Click the "All documents" radio
      userEvent.click(screen.getByText('All documents'));

      // Verify the All documents radio is now selected
      const allDocsRadio = await screen.findByRole('radio', {
        name: /All documents/,
      });
      expect(allDocsRadio).to.have.property('checked', true);

      // Shows a warning when all documents is selected
      expect(screen.getByTestId('sample-size-warning')).to.exist;
    });
  });
});
