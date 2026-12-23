import { expect } from 'chai';
import sinon from 'sinon';
import React from 'react';
import {
  screen,
  renderWithActiveConnection,
  waitFor,
  userEvent,
  fireEvent,
  within,
} from '@mongodb-js/testing-library-compass';
import { Provider } from 'react-redux';
import { createStore, applyMiddleware } from 'redux';
import thunk from 'redux-thunk';
import AppRegistry from '@mongodb-js/compass-app-registry';
import type { ConnectionInfo } from '@mongodb-js/connection-info';
import { type MockDataSchemaToolOutput } from '@mongodb-js/mock-data-generator';
import * as scriptGenerationUtils from '@mongodb-js/mock-data-generator';
import type { CollectionState } from '../../modules/collection-tab';
import { default as collectionTabReducer } from '../../modules/collection-tab';
import type { SchemaAnalysisState } from '../../schema-analysis-types';
import MockDataGeneratorModal from './mock-data-generator-modal';
import type { FakerSchema, MockDataGeneratorStep } from './types';
import { DataGenerationSteps, MockDataGeneratorSteps } from './types';
import {
  StepButtonLabelMap,
  DEFAULT_DOCUMENT_COUNT,
  MOCK_DATA_GENERATOR_STEP_TO_NEXT_STEP_MAP,
} from './constants';

// Helper to create fakerSchemaGeneration in completed state
const createCompletedFakerSchema = (schema: FakerSchema) => ({
  status: 'completed' as const,
  fakerSchema: schema,
  requestId: 'test-request-id',
});

const defaultSchemaAnalysisState: SchemaAnalysisState = {
  status: 'complete',
  processedSchema: {
    name: {
      type: 'String',
      probability: 1.0,
      sampleValues: ['John', 'Jane'],
    },
  },
  arrayLengthMap: {},
  sampleDocument: { name: 'John' },
  schemaMetadata: {
    maxNestingDepth: 1,
    validationRules: null,
    avgDocumentSize: undefined,
  },
};
const mockUserConnectionString = 'mongodb+srv://cluster.example.com/';

describe('MockDataGeneratorModal', () => {
  async function renderModal({
    isOpen = true,
    currentStep = MockDataGeneratorSteps.SCHEMA_CONFIRMATION,
    enableGenAISampleDocumentPassing = false,
    mockServices = createMockServices(),
    schemaAnalysis = defaultSchemaAnalysisState,
    fakerSchemaGeneration = { status: 'idle' },
    connectionInfo,
    documentCount = DEFAULT_DOCUMENT_COUNT.toString(),
  }: {
    isOpen?: boolean;
    enableGenAISampleDocumentPassing?: boolean;
    currentStep?: MockDataGeneratorStep;
    mockServices?: any;
    connectionInfo?: ConnectionInfo;
    schemaAnalysis?: SchemaAnalysisState;
    fakerSchemaGeneration?: CollectionState['fakerSchemaGeneration'];
    documentCount?: string;
  } = {}) {
    const initialState: CollectionState = {
      workspaceTabId: 'test-workspace-tab-id',
      namespace: 'test.collection',
      metadata: null,
      schemaAnalysis,
      fakerSchemaGeneration,
      mockDataGenerator: {
        isModalOpen: isOpen,
        currentStep: currentStep,
        documentCount: documentCount,
      },
    };

    const store = createStore(
      collectionTabReducer,
      initialState as any,
      applyMiddleware(thunk.withExtraArgument(mockServices))
    );

    return await renderWithActiveConnection(
      <Provider store={store}>
        <MockDataGeneratorModal />
      </Provider>,
      connectionInfo,
      {
        preferences: {
          enableGenAISampleDocumentPassing,
          enableGenAIFeatures: true,
          enableGenAIFeaturesAtlasOrg: true,
        },
      }
    );
  }

  function createMockServices() {
    return {
      dataService: {},
      atlasAiService: {
        getMockDataSchema: () => {
          return Promise.resolve({
            fields: [
              {
                fieldPath: 'name',
                fakerMethod: 'person.firstName',
                fakerArgs: [],
              },
            ],
          } as MockDataSchemaToolOutput);
        },
      },
      workspaces: {},
      localAppRegistry: {},
      globalAppRegistry: new AppRegistry(),
      experimentationServices: {},
      connectionInfoRef: { current: {} },
      logger: {
        log: {
          warn: () => {},
          error: () => {},
        },
        debug: () => {},
        mongoLogId: () => 'mock-id',
      },
      preferences: { getPreferences: () => ({}) },
      fakerSchemaGenerationAbortControllerRef: { current: undefined },
      schemaAnalysisAbortControllerRef: { current: undefined },
    };
  }

  describe('generally', () => {
    it('renders the modal when isOpen is true', async () => {
      await renderModal();

      expect(screen.getByTestId('generate-mock-data-modal')).to.be.open;
    });

    it('does not render the modal when isOpen is false', async () => {
      await renderModal({ isOpen: false });

      expect(screen.getByTestId('generate-mock-data-modal')).to.be.closed;
    });

    it('closes the modal when the close button is clicked', async () => {
      await renderModal();

      expect(screen.getByTestId('generate-mock-data-modal')).to.be.open;
      userEvent.click(screen.getByLabelText('Close modal'));
      await waitFor(
        () =>
          expect(screen.getByTestId('generate-mock-data-modal')).to.be.closed
      );
    });

    it('fires a track event when the close button is clicked', async () => {
      const result = await renderModal();
      userEvent.click(screen.getByLabelText('Close modal'));
      await waitFor(() => {
        expect(result.track).to.have.been.calledWith(
          'Mock Data Generator Dismissed',
          {
            screen: MockDataGeneratorSteps.SCHEMA_CONFIRMATION,
            gen_ai_features_enabled: true,
            send_sample_values_enabled: false,
          }
        );
      });
    });

    it('closes the modal when the cancel button is clicked', async () => {
      await renderModal();

      expect(screen.getByTestId('generate-mock-data-modal')).to.be.open;
      userEvent.click(screen.getByText('Cancel'));
      await waitFor(
        () =>
          expect(screen.getByTestId('generate-mock-data-modal')).to.be.closed
      );
    });

    it('fires a track event when the cancel button is clicked', async () => {
      const result = await renderModal();
      userEvent.click(screen.getByText('Cancel'));
      await waitFor(() => {
        expect(result.track).to.have.been.calledWith(
          'Mock Data Generator Dismissed',
          {
            screen: MockDataGeneratorSteps.SCHEMA_CONFIRMATION,
            gen_ai_features_enabled: true,
            send_sample_values_enabled: false,
          }
        );
      });
    });

    it('fires a Screen Proceeded track event when advancing from SCHEMA_CONFIRMATION', async () => {
      const result = await renderModal();
      userEvent.click(screen.getByText('Confirm'));
      await waitFor(() => {
        expect(result.track).to.have.been.calledWith(
          'Mock Data Generator Screen Proceeded',
          {
            from_screen: MockDataGeneratorSteps.SCHEMA_CONFIRMATION,
            to_screen:
              MOCK_DATA_GENERATOR_STEP_TO_NEXT_STEP_MAP[
                MockDataGeneratorSteps.SCHEMA_CONFIRMATION
              ],
          }
        );
      });
    });

    it('fires a Screen Proceeded track event when advancing from PREVIEW_AND_DOC_COUNT', async () => {
      const result = await renderModal({
        currentStep: MockDataGeneratorSteps.PREVIEW_AND_DOC_COUNT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });
      userEvent.click(screen.getByText('Generate Script'));
      await waitFor(() => {
        expect(result.track).to.have.been.calledWith(
          'Mock Data Generator Screen Proceeded',
          {
            from_screen: MockDataGeneratorSteps.PREVIEW_AND_DOC_COUNT,
            to_screen:
              MOCK_DATA_GENERATOR_STEP_TO_NEXT_STEP_MAP[
                MockDataGeneratorSteps.PREVIEW_AND_DOC_COUNT
              ],
          }
        );
      });
    });

    it('fires a Screen Proceeded track event with finish when clicking Done on SCRIPT_RESULT', async () => {
      const result = await renderModal({
        currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });
      userEvent.click(screen.getByText('Done'));
      await waitFor(() => {
        expect(result.track).to.have.been.calledWith(
          'Mock Data Generator Screen Proceeded',
          {
            from_screen: MockDataGeneratorSteps.SCRIPT_RESULT,
            to_screen: 'finish',
          }
        );
      });
    });

    it('shows loading spinner when faker schema generation is in progress', async () => {
      await renderModal({
        fakerSchemaGeneration: {
          status: 'in-progress',
          requestId: 'test-request-id',
        },
      });

      expect(screen.getByTestId('raw-schema-confirmation-loader')).to.exist;
      expect(screen.getByText('Generating mock data mappings...')).to.exist;
    });

    it('disables the Confirm button when faker schema generation is in progress', async () => {
      await renderModal({
        fakerSchemaGeneration: {
          status: 'in-progress',
          requestId: 'test-request-id',
        },
      });

      expect(
        screen
          .getByRole('button', { name: 'Confirm' })
          .getAttribute('aria-disabled')
      ).to.equal('true');
    });

    it('shows sample values banner when sample document passing is disabled and projectId is available', async () => {
      await renderModal({
        enableGenAISampleDocumentPassing: false,
        connectionInfo: {
          id: 'test-connection-id',
          connectionOptions: { connectionString: 'mongodb://localhost:27017' },
          atlasMetadata: {
            orgId: 'test-org-id',
            projectId: 'test-project-id',
            clusterName: 'test-cluster',
            clusterType: 'REPLICASET' as const,
            clusterState: 'IDLE' as const,
            clusterUniqueId: 'test-cluster-unique-id',
            metricsId: 'test-metrics-id',
            metricsType: 'replicaSet' as const,
            regionalBaseUrl: null,
            instanceSize: 'M10',
            supports: {
              globalWrites: false,
              rollingIndexes: true,
            },
            userConnectionString: 'mongodb+srv://localhost:27017',
          },
        },
      });

      expect(screen.getByTestId('sample-values-banner')).to.exist;
      expect(screen.getByText('Enable Sending Sample Field Values')).to.exist;
      expect(screen.getByRole('button', { name: 'Project Settings' })).to.exist;
    });

    it('hides sample values banner when sample document passing is enabled', async () => {
      await renderModal({
        enableGenAISampleDocumentPassing: true,
        connectionInfo: {
          id: 'test-connection-id',
          connectionOptions: { connectionString: 'mongodb://localhost:27017' },
          atlasMetadata: {
            orgId: 'test-org-id',
            projectId: 'test-project-id',
            clusterName: 'test-cluster',
            clusterType: 'REPLICASET' as const,
            clusterState: 'IDLE' as const,
            clusterUniqueId: 'test-cluster-unique-id',
            metricsId: 'test-metrics-id',
            metricsType: 'replicaSet' as const,
            regionalBaseUrl: null,
            instanceSize: 'M10',
            supports: {
              globalWrites: false,
              rollingIndexes: true,
            },
            userConnectionString: 'mongodb+srv://localhost:27017',
          },
        },
      });

      expect(screen.queryByTestId('sample-values-banner')).to.not.exist;
    });

    it('hides sample values banner when sample document passing is enabled while the modal is open', async () => {
      const result = await renderModal({
        enableGenAISampleDocumentPassing: false,
      });

      expect(screen.getByTestId('sample-values-banner')).to.exist;

      await result.preferences.savePreferences({
        enableGenAISampleDocumentPassing: true,
      });

      await waitFor(() => {
        expect(screen.queryByTestId('sample-values-banner')).to.not.exist;
      });
    });

    it('dismisses sample values banner when close button is clicked', async () => {
      await renderModal({
        enableGenAISampleDocumentPassing: false,
        connectionInfo: {
          id: 'test-connection-id',
          connectionOptions: { connectionString: 'mongodb://localhost:27017' },
          atlasMetadata: {
            orgId: 'test-org-id',
            projectId: 'test-project-id',
            clusterName: 'test-cluster',
            clusterType: 'REPLICASET' as const,
            clusterState: 'IDLE' as const,
            clusterUniqueId: 'test-cluster-unique-id',
            metricsId: 'test-metrics-id',
            metricsType: 'replicaSet' as const,
            regionalBaseUrl: null,
            instanceSize: 'M10',
            supports: {
              globalWrites: false,
              rollingIndexes: true,
            },
            userConnectionString: 'mongodb+srv://localhost:27017',
          },
        },
      });

      expect(screen.getByTestId('sample-values-banner')).to.exist;

      // Click the dismiss button
      const banner = screen.getByTestId('sample-values-banner');
      const closeButton = banner
        .querySelector('[aria-label="X Icon"]')
        ?.closest('button') as HTMLElement;
      userEvent.click(closeButton);

      await waitFor(() => {
        expect(screen.queryByTestId('sample-values-banner')).to.not.exist;
      });
    });

    it('opens project settings URL when settings button is clicked', async () => {
      const windowOpenStub = sinon.stub(window, 'open');

      try {
        await renderModal({
          enableGenAISampleDocumentPassing: false,
          connectionInfo: {
            id: 'test-connection-id',
            connectionOptions: {
              connectionString: 'mongodb://localhost:27017',
            },
            atlasMetadata: {
              orgId: 'test-org-id',
              projectId: 'test-project-id',
              clusterName: 'test-cluster',
              clusterType: 'REPLICASET' as const,
              clusterState: 'IDLE' as const,
              clusterUniqueId: 'test-cluster-unique-id',
              metricsId: 'test-metrics-id',
              metricsType: 'replicaSet' as const,
              regionalBaseUrl: null,
              instanceSize: 'M10',
              supports: {
                globalWrites: false,
                rollingIndexes: true,
              },
              userConnectionString: 'mongodb+srv://localhost:27017',
            },
          },
        });

        // Click the settings button
        const settingsButton = screen.getByRole('button', {
          name: 'Project Settings',
        });
        userEvent.click(settingsButton);

        expect(windowOpenStub).to.have.been.calledWith(
          `${window.location.origin}/v2/test-project-id#/settings/groupSettings`,
          '_blank',
          'noopener noreferrer'
        );
      } finally {
        windowOpenStub.restore();
      }
    });

    it('shows desktop notice and opens settings through the store action when clicked', async () => {
      const mockServices = createMockServices();
      const emitSpy = sinon.spy(mockServices.globalAppRegistry, 'emit');

      try {
        await renderModal({
          mockServices,
          enableGenAISampleDocumentPassing: false,
          connectionInfo: {
            id: 'test-desktop-connection-id',
            connectionOptions: {
              connectionString: 'mongodb://localhost:27017',
            },
          },
        });

        expect(screen.getByTestId('sample-values-banner')).to.exist;
        expect(
          screen.getByText(
            /enable sending sample field values in Settings → Artificial Intelligence/
          )
        ).to.exist;
        expect(screen.queryByText(/Project Owners/)).to.not.exist;

        userEvent.click(screen.getByRole('button', { name: 'Open Settings' }));

        expect(emitSpy).to.have.been.calledOnceWith(
          'open-compass-settings',
          'ai'
        );
        await waitFor(() => {
          expect(
            screen.getByTestId('generate-mock-data-modal').getAttribute('open')
          ).to.not.exist;
        });
      } finally {
        emitSpy.restore();
      }
    });
  });

  describe('on the schema confirmation step', () => {
    it('disables the Back button', async () => {
      await renderModal();

      expect(
        screen
          .getByRole('button', { name: 'Back' })
          .getAttribute('aria-disabled')
      ).to.equal('true');
    });

    it('displays the namespace', async () => {
      await renderModal();
      expect(screen.getByText('test.collection')).to.exist;
    });

    it('displays the description copy with Faker functions link', async () => {
      await renderModal();
      expect(screen.getByText(/We'll use the identified schema and AI/)).to
        .exist;
      expect(screen.getByRole('link', { name: 'Faker functions' })).to.exist;
    });

    it('shows the AI icon on the Confirm button', async () => {
      await renderModal();
      expect(screen.getByTestId('confirm-button-ai-icon')).to.exist;
    });

    it('displays sample document when sample document passing is enabled', async () => {
      await renderModal({ enableGenAISampleDocumentPassing: true });
      // fragment from { "name": "John" }
      expect(screen.getByText('John')).to.exist;
      expect(screen.queryByText('String')).to.not.exist;
    });

    it('displays schema when sample document passing is disabled', async () => {
      await renderModal();
      // fragment from { "name": "String" }
      expect(screen.getByText('String')).to.exist;
      expect(screen.queryByText('John')).to.not.exist;
    });

    it('advances to Preview and Doc Count step when the confirm button is clicked and LLM succeeds', async () => {
      await renderModal();

      expect(screen.getByTestId('raw-schema-confirmation')).to.exist;
      expect(screen.queryByTestId('preview-and-doc-count-screen')).to.not.exist;
      userEvent.click(screen.getByText('Confirm'));
      await waitFor(() => {
        expect(screen.queryByTestId('raw-schema-confirmation')).to.not.exist;
        expect(screen.getByTestId('preview-and-doc-count-screen')).to.exist;
      });
    });

    it('stays on the current step when an error is encountered during faker schema generation', async () => {
      const mockServices = createMockServices();
      mockServices.atlasAiService.getMockDataSchema = () =>
        Promise.reject('faker schema generation failed');
      await renderModal({ mockServices });

      expect(screen.getByTestId('raw-schema-confirmation')).to.exist;
      expect(screen.queryByTestId('preview-and-doc-count-screen')).to.not.exist;
      userEvent.click(screen.getByText('Confirm'));
      await waitFor(() => {
        expect(screen.getByTestId('raw-schema-confirmation')).to.exist;
        expect(screen.queryByTestId('preview-and-doc-count-screen')).to.not
          .exist;
      });

      expect(screen.getByText('LLM Request failed. Please confirm again.')).to
        .exist;
    });

    it('shows the analyzing state while schema analysis is running', async () => {
      await renderModal({
        schemaAnalysis: { status: 'analyzing' } as any,
      });

      expect(screen.getByTestId('raw-schema-confirmation-loader')).to.exist;
      expect(screen.getByText('Analyzing collection...')).to.exist;
      expect(
        screen
          .getByRole('button', { name: 'Confirm' })
          .getAttribute('aria-disabled')
      ).to.equal('true');
    });

    it('shows an error with retry when schema analysis fails', async () => {
      const mockServices = createMockServices();
      const sampleCursorStub = sinon.stub().returns({
        [Symbol.asyncIterator]: async function* () {},
      });
      mockServices.dataService = { sampleCursor: sampleCursorStub };
      await renderModal({
        mockServices,
        schemaAnalysis: {
          status: 'error',
          error: {
            errorType: 'general',
            errorMessage: 'Sampling failed',
          },
        } as any,
      });

      const banner = screen.getByTestId('schema-analysis-error-banner');
      expect(banner.textContent).to.include('Sampling failed');
      userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => {
        expect(sampleCursorStub).to.have.been.calledOnce;
        expect(screen.getByTestId('raw-schema-confirmation-loader')).to.exist;
      });
    });

    it('shows an empty-collection error with retry when schema analysis finds no documents', async () => {
      await renderModal({
        schemaAnalysis: {
          status: 'error',
          error: {
            errorType: 'empty',
            errorMessage: 'No documents found in the collection to analyze.',
          },
        } as any,
      });

      const banner = screen.getByTestId('schema-analysis-error-banner');
      expect(banner.textContent).to.include('No documents found');
      expect(screen.getByRole('button', { name: 'Retry' })).to.exist;
      expect(screen.getByText(/Insert or import some documents/)).to.exist;
    });
  });

  describe('on the preview and doc count step', () => {
    it('renders the document count input with default value', async () => {
      await renderModal({
        currentStep: MockDataGeneratorSteps.PREVIEW_AND_DOC_COUNT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });

      const input = screen.getByRole('spinbutton', {
        name: 'Documents to generate in current collection',
      });
      expect(input).to.exist;
      expect(input).to.have.value(DEFAULT_DOCUMENT_COUNT.toString());
    });

    it('renders the preview section with sample documents', async () => {
      await renderModal({
        currentStep: MockDataGeneratorSteps.PREVIEW_AND_DOC_COUNT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });

      expect(screen.getByText('Preview Mock Data')).to.exist;
      expect(
        screen.getByText(
          /Below are examples of documents that will be generated/
        )
      ).to.exist;
    });

    it('enables the Back button', async () => {
      await renderModal({
        currentStep: MockDataGeneratorSteps.PREVIEW_AND_DOC_COUNT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });

      expect(
        screen
          .getByRole('button', { name: 'Back' })
          .getAttribute('aria-disabled')
      ).to.not.equal('true');
    });

    it('displays estimated disk size when avgDocumentSize is available', async () => {
      await renderModal({
        currentStep: MockDataGeneratorSteps.PREVIEW_AND_DOC_COUNT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
        schemaAnalysis: {
          ...defaultSchemaAnalysisState,
          schemaMetadata: {
            ...defaultSchemaAnalysisState.schemaMetadata,
            avgDocumentSize: 500,
          },
        },
      });

      expect(screen.getByTestId('estimated-disk-size')).to.exist;
      expect(screen.getByText('Estimated Disk Size')).to.exist;
      // Default 1000 docs * 500 bytes = 500,000 bytes = 500.0 kB (SI units)
      expect(screen.getByText(/500.*kB/)).to.exist;
    });

    it('disables Generate Script button when document count is invalid', async () => {
      await renderModal({
        currentStep: MockDataGeneratorSteps.PREVIEW_AND_DOC_COUNT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
        documentCount: '0', // Invalid: below minimum
      });

      expect(
        screen
          .getByRole('button', { name: 'Generate Script' })
          .getAttribute('aria-disabled')
      ).to.equal('true');
    });

    it('enables Generate Script button when document count is valid', async () => {
      await renderModal({
        currentStep: MockDataGeneratorSteps.PREVIEW_AND_DOC_COUNT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
        documentCount: '1000', // Valid
      });

      expect(
        screen
          .getByRole('button', { name: 'Generate Script' })
          .getAttribute('aria-disabled')
      ).to.not.equal('true');
    });

    it('fires a Document Count Changed track event on blur when the value changed to a valid value', async () => {
      const result = await renderModal({
        currentStep: MockDataGeneratorSteps.PREVIEW_AND_DOC_COUNT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
        documentCount: '500',
      });

      const input = screen.getByRole('spinbutton', {
        name: 'Documents to generate in current collection',
      });
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '600' } });
      fireEvent.blur(input);

      await waitFor(() => {
        expect(result.track).to.have.been.calledWith(
          'Mock Data Document Count Changed',
          {
            document_count: 600,
          }
        );
      });
    });

    it('does not fire a Document Count Changed track event on blur when the value did not change', async () => {
      const result = await renderModal({
        currentStep: MockDataGeneratorSteps.PREVIEW_AND_DOC_COUNT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
        documentCount: '500',
      });

      const input = screen.getByRole('spinbutton', {
        name: 'Documents to generate in current collection',
      });
      fireEvent.focus(input);
      fireEvent.blur(input);

      expect(result.track).to.not.have.been.calledWith(
        'Mock Data Document Count Changed',
        sinon.match.any
      );
    });
  });

  describe('on the script result step', () => {
    it('enables the Back button', async () => {
      await renderModal({
        currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });

      expect(
        screen
          .getByRole('button', { name: 'Back' })
          .getAttribute('aria-disabled')
      ).to.not.equal('true');
    });

    it('renders the title and description', async () => {
      await renderModal({
        currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });

      expect(screen.getByText('Generate Mock Data Script With AI')).to.exist;
      expect(
        screen.getByText(/We've created the following script for your use\./)
      ).to.exist;
    });

    it('renders the main sections: Prerequisites, steps, and Resources', async () => {
      await renderModal({
        currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });

      expect(screen.getByText('Prerequisites')).to.exist;
      expect(screen.getByText('1. Create a .js file with the following script'))
        .to.exist;
      expect(screen.getByText('2. Run the script with')).to.exist;
      expect(screen.getByText('Resources')).to.exist;
    });

    it('closes the modal when the Done button is clicked', async () => {
      await renderModal({
        currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });

      expect(screen.getByTestId('generate-mock-data-modal')).to.be.open;
      userEvent.click(screen.getByText('Done'));
      await waitFor(
        () =>
          expect(screen.getByTestId('generate-mock-data-modal')).to.be.closed
      );
    });

    it('renders the Database Users link with correct URL when projectId is available', async () => {
      const atlasConnectionInfo: ConnectionInfo = {
        id: 'test-atlas-connection',
        connectionOptions: { connectionString: 'mongodb://localhost:27017' },
        atlasMetadata: {
          orgId: 'test-org',
          projectId: 'test-project-123',
          clusterName: 'test-cluster',
          clusterUniqueId: 'test-cluster-unique-id',
          clusterType: 'REPLICASET' as const,
          clusterState: 'IDLE' as const,
          metricsId: 'test-metrics-id',
          metricsType: 'replicaSet' as const,
          regionalBaseUrl: null,
          instanceSize: 'M10',
          supports: {
            globalWrites: false,
            rollingIndexes: true,
          },
          userConnectionString: mockUserConnectionString,
        },
      };

      await renderModal({
        currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
        connectionInfo: atlasConnectionInfo,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });

      const databaseUsersLink = screen.getByRole('link', {
        name: 'Access your Database Users',
      });
      expect(databaseUsersLink.getAttribute('href')).to.equal(
        `${window.location.origin}/v2/test-project-123#/security/database/users`
      );
    });

    it('does not render the Database Users link when projectId is not available', async () => {
      const nonAtlasConnectionInfo: ConnectionInfo = {
        id: 'test-local-connection',
        connectionOptions: { connectionString: 'mongodb://localhost:27017' },
        // No atlasMetadata means no projectId
      };

      await renderModal({
        currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
        connectionInfo: nonAtlasConnectionInfo,
      });

      expect(screen.queryByRole('link', { name: 'Access your Database Users' }))
        .to.not.exist;
    });

    it('shows error banner when script generation fails', async () => {
      // Mock the generateScript function to return an error
      const generateScriptStub = sinon.stub(
        scriptGenerationUtils,
        'generateScript'
      );
      generateScriptStub.returns({
        success: false,
        error: 'Test error: Invalid faker schema format',
      });

      try {
        await renderModal({
          currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
          fakerSchemaGeneration: createCompletedFakerSchema({
            name: {
              fakerMethod: 'person.firstName',
              fakerArgs: [],
              probability: 1.0,
              mongoType: 'String',
            },
          }),
        });

        expect(screen.getByRole('alert')).to.exist;
        expect(screen.getByText(/Script Generation Failed:/)).to.exist;
        expect(screen.getByText(/Test error: Invalid faker schema format/)).to
          .exist;
        expect(screen.getByText(/Please go back to the start screen/)).to.exist;

        const codeBlock = screen.getByText('// Script generation failed.');
        expect(codeBlock).to.exist;
      } finally {
        generateScriptStub.restore();
      }
    });

    it('displays the script when generation succeeds', async () => {
      await renderModal({
        currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
          email: {
            fakerMethod: 'internet.email',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });

      // Check that no error banner is displayed
      expect(screen.queryByRole('alert')).to.not.exist;
      expect(screen.queryByText('Script generation failed')).to.not.exist;
      expect(screen.getByText('firstName')).to.exist; // faker method
      expect(screen.getByText('insertMany')).to.exist;
    });

    it('fires a track event when the script is generated', async () => {
      const result = await renderModal({
        currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
        documentCount: '100',
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
          email: {
            fakerMethod: 'internet.email',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });

      await waitFor(() => {
        expect(result.track).to.have.been.calledWith(
          'Mock Data Script Generated',
          {
            field_count: 2,
            output_docs_count: 100,
          }
        );
      });
    });

    it('fires a track event when the mongosh script is copied', async () => {
      const result = await renderModal({
        currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
        fakerSchemaGeneration: createCompletedFakerSchema({
          name: {
            fakerMethod: 'person.firstName',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
          email: {
            fakerMethod: 'internet.email',
            fakerArgs: [],
            probability: 1.0,
            mongoType: 'String',
          },
        }),
      });

      const codeCopyButtons = screen.getAllByRole('button', { name: 'Copy' });
      const mongoshCopyButton = codeCopyButtons[1];

      expect(codeCopyButtons).to.have.length(2);
      userEvent.click(mongoshCopyButton);
      await waitFor(() => {
        expect(result.track).to.have.been.calledWith(
          'Mock Data Script Copied',
          {
            step: DataGenerationSteps.RUN_SCRIPT,
          }
        );
      });
    });

    for (const mechanism of [
      undefined,
      'MONGODB-OIDC',
      'MONGODB-X509',
      'MONGODB-AWS',
    ]) {
      it(`uses the Atlas user URI with ${
        mechanism ?? 'default'
      } authentication`, async () => {
        const userConnectionString = mechanism
          ? `${mockUserConnectionString}?authMechanism=${mechanism}`
          : mockUserConnectionString;
        const atlasConnectionInfo: ConnectionInfo = {
          id: 'test-atlas-connection',
          connectionOptions: { connectionString: 'mongodb://localhost:27017' },
          atlasMetadata: {
            orgId: 'test-org',
            projectId: 'test-project-123',
            clusterName: 'test-cluster',
            clusterUniqueId: 'test-cluster-unique-id',
            clusterType: 'REPLICASET' as const,
            clusterState: 'IDLE' as const,
            metricsId: 'test-metrics-id',
            metricsType: 'replicaSet' as const,
            regionalBaseUrl: null,
            instanceSize: 'M10',
            supports: {
              globalWrites: false,
              rollingIndexes: true,
            },
            userConnectionString,
          },
        };

        await renderModal({
          currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
          connectionInfo: atlasConnectionInfo,
          fakerSchemaGeneration: createCompletedFakerSchema({
            name: {
              fakerMethod: 'person.firstName',
              fakerArgs: [],
              probability: 1.0,
              mongoType: 'String',
            },
          }),
        });

        expect(screen.getByText(userConnectionString, { exact: false })).to
          .exist;
        expect(
          screen.getByTestId('mock-data-run-command').textContent
        ).to.include(
          mechanism
            ? `mongosh "${userConnectionString}" --file mockdatascript.js`
            : `mongosh "${userConnectionString}" --username "<your-username>" --file mockdatascript.js --password`
        );
        expect(
          screen.getByTestId('mock-data-run-command').textContent
        ).not.to.include('localhost');
        if (mechanism) {
          expect(
            screen.getByTestId('mock-data-run-command').textContent
          ).not.to.include('--username');
          expect(
            screen.getByTestId('mock-data-run-command').textContent
          ).not.to.include('--password');
        }
      });
    }

    const commandCases = [
      {
        name: 'uses the active unauthenticated desktop connection',
        uri: 'mongodb://localhost:27017',
        expected:
          'mongosh "mongodb://localhost:27017/" --file mockdatascript.js',
        promptsForPassword: false,
      },
      {
        name: 'removes credentials and prompts for a password',
        uri: 'mongodb://secret-user:secret-password@localhost:27017/?authSource=admin',
        expected:
          'mongosh "mongodb://localhost:27017/?authSource=admin" --username "<your-username>" --file mockdatascript.js --password',
        promptsForPassword: true,
      },
      {
        name: 'prompts for SCRAM authentication without embedded credentials',
        uri: 'mongodb://localhost/?authMechanism=SCRAM-SHA-256',
        expected:
          'mongosh "mongodb://localhost/?authMechanism=SCRAM-SHA-256" --username "<your-username>" --file mockdatascript.js --password',
        promptsForPassword: true,
      },
      {
        name: 'preserves OIDC without adding a password prompt',
        uri: 'mongodb://secret-user@localhost/?authMechanism=MONGODB-OIDC&authSource=%24external',
        expected:
          'mongosh "mongodb://localhost/?authMechanism=MONGODB-OIDC&authSource=%24external" --username "<your-username>" --file mockdatascript.js',
        promptsForPassword: false,
      },
      {
        name: 'preserves certificate authentication without requesting a password',
        uri: 'mongodb://localhost/?authMechanism=MONGODB-X509&tls=true',
        expected:
          'mongosh "mongodb://localhost/?authMechanism=MONGODB-X509&tls=true" --file mockdatascript.js',
        promptsForPassword: false,
      },
      {
        name: 'redacts AWS credentials and session tokens',
        uri: 'mongodb://secret-user:secret-password@localhost/?authMechanism=MONGODB-AWS&authMechanismProperties=AWS_SESSION_TOKEN:secret-token',
        expected:
          'mongosh "mongodb://localhost/?authMechanism=MONGODB-AWS&authMechanismProperties=AWS_SESSION_TOKEN%3A<credentials>" --username "<your-username>" --file mockdatascript.js --password',
        promptsForPassword: true,
      },
      {
        name: 'redacts sensitive options',
        uri: 'mongodb://localhost/?tlsCertificateKeyFilePassword=secret-password&proxyPassword=secret-password&proxyUsername=secret-user',
        expected:
          'mongosh "mongodb://localhost/?tlsCertificateKeyFilePassword=<credentials>&proxyPassword=<credentials>&proxyUsername=<credentials>" --file mockdatascript.js',
        promptsForPassword: false,
      },
      {
        name: 'preserves single quotes in URI values',
        uri: "mongodb://localhost/?appName=it's-compass",
        expected:
          'mongosh "mongodb://localhost/?appName=it\'s-compass" --file mockdatascript.js',
        promptsForPassword: false,
      },
    ];

    for (const { name, uri, expected, promptsForPassword } of commandCases) {
      it(name, async () => {
        const originalExecCommand = Object.getOwnPropertyDescriptor(
          document,
          'execCommand'
        );
        const copiedText = sinon.spy();
        let selectedText = '';
        // jsdom does not expose textarea selections through window.getSelection().
        const select = sinon
          .stub(HTMLTextAreaElement.prototype, 'select')
          .callsFake(function (this: HTMLTextAreaElement) {
            selectedText = this.value;
          });
        Object.defineProperty(document, 'execCommand', {
          configurable: true,
          value: () => {
            copiedText(selectedText);
            return true;
          },
        });
        try {
          await renderModal({
            currentStep: MockDataGeneratorSteps.SCRIPT_RESULT,
            connectionInfo: {
              id: 'desktop-connection',
              connectionOptions: { connectionString: uri },
            },
            fakerSchemaGeneration: createCompletedFakerSchema({
              name: {
                fakerMethod: 'person.firstName',
                fakerArgs: [],
                probability: 1.0,
                mongoType: 'String',
              },
            }),
          });
          const section = screen.getByTestId('mock-data-run-command');
          expect(section.textContent).to.include(expected);
          expect(section.textContent).not.to.include('secret-user');
          expect(section.textContent).not.to.include('secret-password');
          expect(section.textContent).not.to.include('secret-token');
          expect(
            section.textContent?.includes(
              'mongosh will prompt for your password.'
            )
          ).to.equal(promptsForPassword);
          expect(section.textContent).to.include(
            'If you have trouble connecting, see the mongosh connection guide.'
          );
          userEvent.click(
            within(section).getByRole('button', { name: 'Copy' })
          );
          await waitFor(() =>
            expect(copiedText).to.have.been.calledWith(expected)
          );
        } finally {
          select.restore();
          if (originalExecCommand) {
            Object.defineProperty(document, 'execCommand', originalExecCommand);
          } else {
            Reflect.deleteProperty(document, 'execCommand');
          }
        }
      });
    }
  });

  describe('when rendering the modal in a specific step', () => {
    const steps = Object.keys(
      StepButtonLabelMap
    ) as unknown as MockDataGeneratorStep[];

    steps.forEach((currentStep) => {
      it(`renders the button with the correct label when the user is in step "${currentStep}"`, async () => {
        await renderModal({ currentStep });
        expect(
          screen.getByRole('button', { name: StepButtonLabelMap[currentStep] })
        ).to.have.text(StepButtonLabelMap[currentStep]);
      });

      it('fires a track event when the user is viewing a mock data generator step', async () => {
        const result = await renderModal({ currentStep });
        expect(result.track).to.have.been.calledWith(
          'Mock Data Generator Screen Viewed',
          {
            screen: currentStep,
          }
        );
      });

      it('does not fire a track event when the modal is closed', async () => {
        const result = await renderModal({ currentStep, isOpen: false });
        expect(result.track).to.not.have.been.calledWith(
          'Mock Data Generator Screen Viewed',
          {
            screen: currentStep,
          }
        );
      });
    });
  });
});
