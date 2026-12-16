import React from 'react';
import { render, screen, fireEvent } from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import sinon from 'sinon';
import type { SSHConnectionOptions } from '../../../utils/connection-ssh-handler';

import type { ConnectionFormError } from '../../../utils/validation';
import { errorMessageByFieldName } from '../../../utils/validation';
import SSHTunnelPassword from './ssh-tunnel-password';

const formFields = [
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
    key: 'password',
    name: 'SSH Password',
    value: 'password',
  },
] as const;

const sshTunnelOptions: SSHConnectionOptions = {
  host: 'old host',
  port: 22,
  username: 'old username',
  password: 'old password',
} as const;

describe('SSHTunnelPassword', function () {
  let updateConnectionFormFieldSpy: sinon.SinonSpy;

  beforeEach(function () {
    updateConnectionFormFieldSpy = sinon.spy();

    render(
      <SSHTunnelPassword
        errors={[]}
        sshTunnelOptions={sshTunnelOptions}
        updateConnectionFormField={updateConnectionFormFieldSpy}
      />
    );
  });

  it('renders form fields and their values', function () {
    formFields.forEach(function ({ key, name }) {
      const el = screen.getByLabelText(name, { selector: 'input' });
      expect(el, `renders ${key} field`).to.exist;
      expect(el.getAttribute('value'), `renders ${key} value`).to.equal(
        sshTunnelOptions[key]?.toString()
      );
    });
  });

  it('calls update handler when field on form changes', function () {
    formFields.forEach(function ({ key, name, value }, index: number) {
      fireEvent.change(screen.getByLabelText(name, { selector: 'input' }), {
        target: { value },
      });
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
        fieldTab: 'proxy',
        message: 'Invalid host',
      },
      {
        fieldName: 'sshUsername',
        fieldTab: 'proxy',
        message: 'Invalid username',
      },
      {
        fieldName: 'sshPassword',
        fieldTab: 'proxy',
        message: 'Invalid password',
      },
    ];

    render(
      <SSHTunnelPassword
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
        errorMessageByFieldName(errors, 'sshPassword') as string
      ),
      'renders sshPassword field error'
    ).to.exist;
  });
});
