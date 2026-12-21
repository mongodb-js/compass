import React from 'react';
import { expect } from 'chai';
import sinon from 'sinon';

import {
  cleanup,
  render,
  screen,
  waitFor,
  fireEvent,
  within,
  userEvent,
} from '@mongodb-js/testing-library-compass';

import type { ConnectionOptions } from '@mongodb-js/mongodb-data-service';
import { setCodemirrorEditorValue } from '@mongodb-js/compass-editor';
import { Binary } from 'bson';

import {
  FileInputBackendProvider,
  createJSDomFileInputDummyBackend,
} from '@mongodb-js/compass-components';
import ConnectionForm from '../../../';
import { getNextKmsProviderName } from './kms-provider-content';

const openAdvancedTab = async (
  tabId: 'general' | 'authentication' | 'tls' | 'proxy' | 'advanced' | 'csfle'
) => {
  fireEvent.click(screen.getByTestId('advanced-connection-options'));
  const tabTestId = `connection-${tabId}-tab`;
  await waitFor(() => screen.getAllByTestId(tabTestId));
  // NOTE: for some reason data-testids gets duplicated both in the
  // tab button and in the tab panel
  fireEvent.click(screen.getAllByTestId(tabTestId)[0]);
};

// <details> fires `toggle` asynchronously, so wait for onOpenToggle to add
// the initial KMS provider before interacting with its fields.
const expandKMSProvider = async (type: string) => {
  const summary = screen.getByTestId(`csfle-kms-provider-${type}`);
  fireEvent.click(summary);
  const details = summary.closest('details') as HTMLElement;
  await waitFor(() => within(details).getAllByTestId(/-kms-card-item$/));
  return details;
};

const setInputValue = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), {
    target: { value },
  });

const setFileInputValue = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), {
    target: {
      files: [
        {
          path: value,
        },
      ],
    },
  });

describe('In-Use Encryption', function () {
  let expectToConnectWith: (
    expected: ConnectionOptions | ((opts: ConnectionOptions) => void)
  ) => Promise<void>;
  let expectConnectionError: (expectedErrorText: string) => Promise<void>;

  let connectSpy: sinon.SinonSpy;

  beforeEach(async function () {
    connectSpy = sinon.spy();

    expectToConnectWith = async (
      expected: ConnectionOptions | ((opts: ConnectionOptions) => void)
    ): Promise<void> => {
      connectSpy.resetHistory();
      userEvent.click(screen.getByRole('button', { name: 'Save & Connect' }));
      // Connecting parses the encryption settings first, which is async
      await waitFor(() => {
        expect(connectSpy).to.have.been.calledOnce;
      });
      const connectedWith = connectSpy.getCall(0).args[0];
      if (typeof expected === 'function') {
        expected(connectedWith);
      } else {
        expect(connectedWith).to.be.deep.equal(expected);
      }
    };

    expectConnectionError = async (expectedErrorText: string) => {
      userEvent.click(screen.getByRole('button', { name: 'Save & Connect' }));
      await waitFor(() => {
        expect(
          screen.getByTestId('connection-error-summary').textContent
        ).to.contain(expectedErrorText);
      });
    };

    render(
      <FileInputBackendProvider
        createFileInputBackend={createJSDomFileInputDummyBackend()}
      >
        <ConnectionForm
          initialConnectionInfo={{
            id: 'conn-1',
            connectionOptions: {
              connectionString: 'mongodb://localhost:27017',
            },
          }}
          onSaveAndConnectClicked={(connectionInfo) => {
            connectSpy(connectionInfo.connectionOptions);
          }}
          onSaveClicked={() => {
            return Promise.resolve();
          }}
        />
      </FileInputBackendProvider>
    );

    expect(connectSpy).not.to.have.been.called;

    await openAdvancedTab('csfle');
    setInputValue('csfle-keyvault', 'db.coll');
  });

  afterEach(cleanup);

  it('passes the FLE options if csfle-keyvault is set', async function () {
    await expectToConnectWith({
      connectionString: 'mongodb://localhost:27017',
      fleOptions: {
        storeCredentials: false,
        autoEncryption: { keyVaultNamespace: 'db.coll' },
      },
    });
  });

  it('sets storeCredentials', async function () {
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Store KMS provider secrets' })
    );

    await expectToConnectWith({
      connectionString: 'mongodb://localhost:27017',
      fleOptions: {
        storeCredentials: true,
        autoEncryption: { keyVaultNamespace: 'db.coll' },
      },
    });
  });

  it('reports an error if the key vault namespace is not set', async function () {
    setInputValue('csfle-keyvault', '');

    await setCodemirrorEditorValue(
      screen.getByTestId('encrypted-fields-map-editor'),
      '{ "db.coll": { fields: [] } }'
    );

    await expectConnectionError(
      'Key Vault namespace must be specified for In-Use-Encryption-enabled connections'
    );
  });

  it('allows to set encrypted fields map', async function () {
    await setCodemirrorEditorValue(
      screen.getByTestId('encrypted-fields-map-editor'),
      '{ "db.coll": { fields: [{path: "foo", bsonType: "string", keyId: UUID("11d58b8a-0c6c-4d69-a0bd-70c6d9befae9") }] } }'
    );

    await expectToConnectWith({
      connectionString: 'mongodb://localhost:27017',
      fleOptions: {
        storeCredentials: false,
        autoEncryption: {
          keyVaultNamespace: 'db.coll',
          encryptedFieldsMap: {
            '$compass.error': null,
            '$compass.rawText':
              '{ "db.coll": { fields: [{path: "foo", bsonType: "string", keyId: UUID("11d58b8a-0c6c-4d69-a0bd-70c6d9befae9") }] } }',
            'db.coll': {
              fields: [
                {
                  bsonType: 'string',
                  keyId: new Binary(
                    Buffer.from('11d58b8a0c6c4d69a0bd70c6d9befae9', 'hex'),
                    4
                  ),
                  path: 'foo',
                },
              ],
            },
          },
        },
      },
    });
  });

  it('reports an error if the encrypted fields map is not well formed', async function () {
    await setCodemirrorEditorValue(
      screen.getByTestId('encrypted-fields-map-editor'),
      '{'
    );

    await expectConnectionError('EncryptedFieldConfig is invalid');
  });

  // Clicks connect once, right after typing, with no retries: the encrypted
  // fields map must not be dropped or validated against a previous value
  it('connects with an encrypted fields map clicked right after typing it', async function () {
    await setCodemirrorEditorValue(
      screen.getByTestId('encrypted-fields-map-editor'),
      '{ "db.coll": { fields: [] } }'
    );
    userEvent.click(screen.getByRole('button', { name: 'Save & Connect' }));

    await waitFor(() => {
      expect(connectSpy).to.have.been.calledOnce;
    });
    expect(
      connectSpy.getCall(0).args[0].fleOptions.autoEncryption.encryptedFieldsMap
    ).to.deep.include({
      '$compass.error': null,
      'db.coll': { fields: [] },
    });
  });

  it('reports an invalid encrypted fields map clicked right after replacing a valid one', async function () {
    const editor = screen.getByTestId('encrypted-fields-map-editor');
    await setCodemirrorEditorValue(editor, '{ "db.coll": { fields: [] } }');
    await setCodemirrorEditorValue(editor, '{');
    userEvent.click(screen.getByRole('button', { name: 'Save & Connect' }));

    await waitFor(() => {
      expect(
        screen.getByTestId('connection-error-summary').textContent
      ).to.contain('EncryptedFieldConfig is invalid');
    });
    expect(connectSpy).not.to.have.been.called;
  });

  it('generates and uses a valid local random key', async function () {
    await expandKMSProvider('local');

    expect(
      screen.getByTestId('csfle-kms-local-key').closest('input')?.value
    ).to.equal('');

    fireEvent.click(
      screen.getByRole('button', { name: 'Generate Random Key' })
    );

    const generatedLocalKey = screen
      .getByTestId('csfle-kms-local-key')
      .closest('input')?.value;

    if (!generatedLocalKey) {
      throw new Error('expected generatedLocalKey');
    }

    expect(generatedLocalKey).to.match(/^[a-zA-Z0-9+/-_=]{128}$/);

    await expectToConnectWith({
      connectionString: 'mongodb://localhost:27017',
      fleOptions: {
        storeCredentials: false,
        autoEncryption: {
          keyVaultNamespace: 'db.coll',
          kmsProviders: {
            local: {
              key: generatedLocalKey,
            },
          },
        },
      },
    });
  });

  it('allows to setup an AWS key store', async function () {
    await expandKMSProvider('aws');

    setInputValue('csfle-kms-aws-accessKeyId', 'accessKeyId');
    setInputValue('csfle-kms-aws-secretAccessKey', 'secretAccessKey');
    setInputValue('csfle-kms-aws-sessionToken', 'sessionToken');
    setFileInputValue('tlsCAFile-input', 'my/ca/file.pem');
    setFileInputValue('tlsCertificateKeyFile-input', 'my/certkey/file.pem');
    setInputValue('tlsCertificateKeyFilePassword-input', 'password');

    await expectToConnectWith({
      connectionString: 'mongodb://localhost:27017',
      fleOptions: {
        storeCredentials: false,
        autoEncryption: {
          keyVaultNamespace: 'db.coll',
          kmsProviders: {
            aws: {
              accessKeyId: 'accessKeyId',
              secretAccessKey: 'secretAccessKey',
              sessionToken: 'sessionToken',
            },
          },
          tlsOptions: {
            aws: {
              tlsCAFile: 'my/ca/file.pem',
              tlsCertificateKeyFile: 'my/certkey/file.pem',
              tlsCertificateKeyFilePassword: 'password',
            },
          },
        },
      },
    });
  });

  it('allows to setup a GCP key store', async function () {
    await expandKMSProvider('gcp');

    setInputValue('csfle-kms-gcp-email', 'email');
    setInputValue('csfle-kms-gcp-privateKey', 'privateKey');
    setInputValue('csfle-kms-gcp-endpoint', 'endpoint');
    setFileInputValue('tlsCAFile-input', 'my/ca/file.pem');
    setFileInputValue('tlsCertificateKeyFile-input', 'my/certkey/file.pem');
    setInputValue('tlsCertificateKeyFilePassword-input', 'password');

    await expectToConnectWith({
      connectionString: 'mongodb://localhost:27017',
      fleOptions: {
        storeCredentials: false,
        autoEncryption: {
          keyVaultNamespace: 'db.coll',
          kmsProviders: {
            gcp: {
              email: 'email',
              privateKey: 'privateKey',
              endpoint: 'endpoint',
            },
          },
          tlsOptions: {
            gcp: {
              tlsCAFile: 'my/ca/file.pem',
              tlsCertificateKeyFile: 'my/certkey/file.pem',
              tlsCertificateKeyFilePassword: 'password',
            },
          },
        },
      },
    });
  });

  it('allows to setup an Azure key store', async function () {
    await expandKMSProvider('azure');

    setInputValue('csfle-kms-azure-tenantId', 'tenantId');
    setInputValue('csfle-kms-azure-clientId', 'clientId');
    setInputValue('csfle-kms-azure-clientSecret', 'clientSecret');
    setInputValue(
      'csfle-kms-azure-identityPlatformEndpoint',
      'identityPlatformEndpoint'
    );
    setFileInputValue('tlsCAFile-input', 'my/ca/file.pem');
    setFileInputValue('tlsCertificateKeyFile-input', 'my/certkey/file.pem');
    setInputValue('tlsCertificateKeyFilePassword-input', 'password');

    await expectToConnectWith({
      connectionString: 'mongodb://localhost:27017',
      fleOptions: {
        storeCredentials: false,
        autoEncryption: {
          keyVaultNamespace: 'db.coll',
          kmsProviders: {
            azure: {
              tenantId: 'tenantId',
              clientId: 'clientId',
              clientSecret: 'clientSecret',
              identityPlatformEndpoint: 'identityPlatformEndpoint',
            },
          },
          tlsOptions: {
            azure: {
              tlsCAFile: 'my/ca/file.pem',
              tlsCertificateKeyFile: 'my/certkey/file.pem',
              tlsCertificateKeyFilePassword: 'password',
            },
          },
        },
      },
    });
  });

  it('allows to setup a KMIP key store', async function () {
    await expandKMSProvider('kmip');

    setInputValue('csfle-kms-kmip-endpoint', 'endpoint:1000');
    setFileInputValue('tlsCAFile-input', 'my/ca/file.pem');
    setFileInputValue('tlsCertificateKeyFile-input', 'my/certkey/file.pem');
    setInputValue('tlsCertificateKeyFilePassword-input', 'password');

    await expectToConnectWith({
      connectionString: 'mongodb://localhost:27017',
      fleOptions: {
        storeCredentials: false,
        autoEncryption: {
          keyVaultNamespace: 'db.coll',
          kmsProviders: {
            kmip: {
              endpoint: 'endpoint:1000',
            },
          },
          tlsOptions: {
            kmip: {
              tlsCAFile: 'my/ca/file.pem',
              tlsCertificateKeyFile: 'my/certkey/file.pem',
              tlsCertificateKeyFilePassword: 'password',
            },
          },
        },
      },
    });
  });

  context('supports multiple kms providers from same type', function () {
    function renameKMSProvider(name: string, value: string) {
      const card = screen.getByTestId(`${name}-kms-card-item`);

      const editButton = within(card).queryByRole('button', {
        name: /edit kms provider name/i,
      });

      if (editButton) {
        userEvent.click(
          within(card).getByRole('button', {
            name: /edit kms provider name/i,
          })
        );
      }

      const selector = within(card).getByTestId<HTMLInputElement>(
        'csfle-kms-card-name'
      );
      userEvent.clear(selector);
      if (value !== '') {
        userEvent.type(selector, value);
      }
      userEvent.keyboard('{enter}');

      expect(selector.value).equals(
        value,
        'Expected the input to have the updated value'
      );
    }

    it('allows to have multiple KMS providers from same type', async function () {
      const details = await expandKMSProvider('local');
      fireEvent.click(within(details).getByText('Add item'));

      const kmsProviders: Record<string, any> = Object.create(null);

      for (const kmsProviderName of ['local', 'local:1'] as const) {
        const kmsCard = screen.getByTestId(`${kmsProviderName}-kms-card-item`);

        expect(
          within(kmsCard).getByTestId('csfle-kms-local-key').closest('input')
            ?.value
        ).to.equal('');

        fireEvent.click(
          within(kmsCard).getByRole('button', { name: 'Generate Random Key' })
        );

        const generatedLocalKey = within(kmsCard)
          .getByTestId('csfle-kms-local-key')
          .closest('input')?.value;

        if (!generatedLocalKey) {
          throw new Error('expected generatedLocalKey');
        }

        expect(generatedLocalKey).to.match(/^[a-zA-Z0-9+/-_=]{128}$/);

        kmsProviders[kmsProviderName] = {
          key: generatedLocalKey,
        };
      }

      await expectToConnectWith({
        connectionString: 'mongodb://localhost:27017',
        fleOptions: {
          storeCredentials: false,
          autoEncryption: {
            keyVaultNamespace: 'db.coll',
            kmsProviders,
          },
        },
      });
    });

    it('allows rename of KMS provider', async function () {
      const details = await expandKMSProvider('local');
      fireEvent.click(within(details).getByText('Add item'));

      renameKMSProvider('local', 'new_name_1');
      renameKMSProvider('local:1', 'new_name_2');
      // Pressing enter to confirm a rename also submits the form, let those
      // submissions settle so they are not counted as the connect below
      await waitFor(() => {
        expect(connectSpy).to.have.been.calledTwice;
      });

      const kmsProviders: Record<string, any> = Object.create(null);

      for (const kmsProviderName of [
        'local:new_name_1',
        'local:new_name_2',
      ] as const) {
        const kmsCard = screen.getByTestId(`${kmsProviderName}-kms-card-item`);

        expect(
          within(kmsCard).getByTestId('csfle-kms-local-key').closest('input')
            ?.value
        ).to.equal('');

        fireEvent.click(
          within(kmsCard).getByRole('button', { name: 'Generate Random Key' })
        );

        const generatedLocalKey = within(kmsCard)
          .getByTestId('csfle-kms-local-key')
          .closest('input')?.value;

        if (!generatedLocalKey) {
          throw new Error('expected generatedLocalKey');
        }

        expect(generatedLocalKey).to.match(/^[a-zA-Z0-9+/-_=]{128}$/);

        kmsProviders[kmsProviderName] = {
          key: generatedLocalKey,
        };
      }

      await expectToConnectWith({
        connectionString: 'mongodb://localhost:27017',
        fleOptions: {
          storeCredentials: false,
          autoEncryption: {
            keyVaultNamespace: 'db.coll',
            kmsProviders,
          },
        },
      });
    });

    it('shows name validation errors', async function () {
      const details = await expandKMSProvider('local');
      fireEvent.click(within(details).getByText('Add item'));

      // By default the first name is local

      // Check validation errors for the second name
      renameKMSProvider('local:1', '');
      expect(screen.getByText('Name cannot be empty')).to.exist;

      renameKMSProvider('local:1', 'local 1');
      expect(
        screen.getByText(
          'Name must be alphanumeric and may contain underscores'
        )
      ).to.exist;

      renameKMSProvider('local', 'name1');
      renameKMSProvider('local:1', 'name1');
      expect(screen.getByText('Name already exists')).to.exist;
    });

    it('allows user to remove a kms provider', async function () {
      const details = await expandKMSProvider('local');

      const card1 = screen.getByTestId('local-kms-card-item');
      userEvent.hover(card1);
      // When its only one card, we do not show the delete button
      expect(() =>
        within(card1).getByRole('button', {
          name: /Remove KMS provider/i,
        })
      ).to.throw();

      fireEvent.click(within(details).getByText('Add item'));

      expect(within(card1).findByTestId('kms-card-header')).to.exist;
      expect(
        within(screen.getByTestId('local:1-kms-card-item')).findByTestId(
          'kms-card-header'
        )
      ).to.exist;

      // we show remove button on hover
      userEvent.hover(card1);
      fireEvent.click(
        within(card1).getByRole('button', {
          name: /Remove KMS provider/i,
        })
      );

      expect(screen.queryByTestId('local-kms-card-item')).to.not.exist;
    });
  });

  it('getNextKmsProviderName', function () {
    const usecases = [
      {
        providerNames: [],
        expected: 'local',
      },
      {
        providerNames: ['local'],
        expected: 'local:1',
      },
      {
        providerNames: ['local:9'],
        expected: 'local:10',
      },
      {
        providerNames: ['local:what', 'local:this'],
        expected: 'local:1',
      },
    ];
    for (const { providerNames, expected } of usecases) {
      expect(getNextKmsProviderName('local', providerNames)).to.equal(expected);
    }
  });
});
