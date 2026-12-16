import React from 'react';
import { render, screen, fireEvent } from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import sinon from 'sinon';
import {
  FileInputBackendProvider,
  createJSDomFileInputDummyBackend,
} from '@mongodb-js/compass-components';
import type { SSHConnectionOptions } from '../../../utils/connection-ssh-handler';

import type { ConnectionFormError } from '../../../utils/validation';
import { errorMessageByFieldName } from '../../../utils/validation';
import SSHTunnelIdentity from './ssh-tunnel-identity';

const formFields: {
  key: keyof SSHConnectionOptions;
  name: string;
  value: string;
}[] = [
  {
    key: 'host',
    name: 'SSH Hostname',
    value: 'host',
  },
  {
    key: 'port',
    name: 'SSH Port',
    value: '2222',
  },
  {
    key: 'username',
    name: 'SSH Username',
    value: 'username',
  },
  {
    key: 'identityKeyFile',
    name: 'SSH Identity File',
    value: 'file',
  },
  {
    key: 'identityKeyPassphrase',
    name: 'SSH Passphrase',
    value: 'passphrase',
  },
];

const sshTunnelOptions: SSHConnectionOptions = {
  host: 'old host',
  port: 22,
  username: 'old username',
  identityKeyFile: 'passphrase file',
  identityKeyPassphrase: 'old passphrase',
};

describe('SSHTunnelIdentity', function () {
  let updateConnectionFormFieldSpy: sinon.SinonSpy;

  beforeEach(function () {
    updateConnectionFormFieldSpy = sinon.spy();

    render(
      <FileInputBackendProvider
        createFileInputBackend={createJSDomFileInputDummyBackend()}
      >
        <SSHTunnelIdentity
          errors={[]}
          sshTunnelOptions={sshTunnelOptions}
          updateConnectionFormField={updateConnectionFormFieldSpy}
        />
      </FileInputBackendProvider>
    );
  });

  it('renders form fields and their values', function () {
    formFields.forEach(function ({ key, name }) {
      const el =
        key === 'identityKeyFile'
          ? screen.getByTestId(key)
          : screen.getByLabelText(name, { selector: 'input' });
      expect(el, `renders ${key} field`).to.exist;

      if (key !== 'identityKeyFile') {
        expect(el.getAttribute('value'), `renders ${key} value`).to.equal(
          sshTunnelOptions[key]?.toString()
        );
      }
    });
  });

  it('calls update handler when field on form changes', function () {
    formFields.forEach(function ({ key, name, value }, index: number) {
      const target =
        key === 'identityKeyFile'
          ? {
              files: [
                {
                  path: value,
                },
              ],
            }
          : { value };
      fireEvent.change(
        key === 'identityKeyFile'
          ? screen.getByTestId(key)
          : screen.getByLabelText(name, { selector: 'input' }),
        { target }
      );
      expect(
        updateConnectionFormFieldSpy.args[index][0],
        `calls updateConnectionFormField when ${key} field changes`
      ).to.deep.equal({ key, value, type: 'update-ssh-options' });
    });
  });

  it('renders form field error on form when passed', function () {
    const errors: ConnectionFormError[] = [
      {
        fieldName: 'sshHostname',
        message: 'Invalid host',
        fieldTab: 'authentication',
      },
      {
        fieldName: 'sshUsername',
        message: 'Invalid username',
        fieldTab: 'authentication',
      },
      {
        fieldName: 'sshIdentityKeyFile',
        message: 'Invalid file',
        fieldTab: 'authentication',
      },
    ];

    render(
      <SSHTunnelIdentity
        errors={errors}
        sshTunnelOptions={{} as SSHConnectionOptions}
        updateConnectionFormField={updateConnectionFormFieldSpy}
      />
    );

    expect(
      screen.getByText(
        errorMessageByFieldName(errors, 'sshHostname') as string
      ),
      'renders sshHostname field error'
    ).to.exist;

    expect(
      screen.getByText(
        errorMessageByFieldName(errors, 'sshUsername') as string
      ),
      'renders sshUsername field error'
    ).to.exist;

    expect(
      screen.getByText(
        errorMessageByFieldName(errors, 'sshIdentityKeyFile') as string
      ),
      'renders sshIdentityKeyFile field error'
    ).to.exist;
  });
});
