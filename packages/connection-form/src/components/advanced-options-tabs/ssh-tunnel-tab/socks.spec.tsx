import React from 'react';
import { render, screen, fireEvent } from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import sinon from 'sinon';
import ConnectionStringUrl from 'mongodb-connection-string-url';
import SSHTunnelSocks from './socks';

const formFields = [
  {
    key: 'proxyHost',
    name: 'Proxy Hostname',
    value: 'host',
  },
  {
    key: 'proxyPort',
    name: 'Proxy Tunnel Port',
    value: '2222',
  },
  {
    key: 'proxyUsername',
    name: 'Proxy Username',
    value: 'username',
  },
  {
    key: 'proxyPassword',
    name: 'Proxy Password',
    value: 'password',
  },
] as const;

const proxyParams = {
  proxyHost: 'hello-world.com',
  proxyPort: '1080',
  proxyUsername: 'cosmo',
  proxyPassword: 'kramer',
} as const;
const connectionStringUrl = new ConnectionStringUrl(
  'mongodb+srv://0ranges:p!neapp1es@localhost/'
);

for (const key in proxyParams) {
  connectionStringUrl.searchParams.set(
    key,
    proxyParams[key as keyof typeof proxyParams]
  );
}

describe('TunnelSocks', function () {
  let updateConnectionFormFieldSpy: sinon.SinonSpy;

  beforeEach(function () {
    updateConnectionFormFieldSpy = sinon.spy();

    render(
      <SSHTunnelSocks
        errors={[]}
        updateConnectionFormField={updateConnectionFormFieldSpy}
        connectionStringUrl={connectionStringUrl}
      />
    );
  });

  it('renders form fields and their values', function () {
    formFields.forEach(function ({ key, name }) {
      const el = screen.getByLabelText(name, { selector: 'input' });
      expect(el, `renders ${key} field`).to.exist;
      expect(el.getAttribute('value'), `renders ${key} value`).to.equal(
        proxyParams[key]
      );
    });
  });

  it('calls update handler when field on form changes - update', function () {
    formFields.forEach(function ({ key, name, value }, index: number) {
      fireEvent.change(screen.getByLabelText(name, { selector: 'input' }), {
        target: { value },
      });
      expect(
        updateConnectionFormFieldSpy.args[index][0],
        `calls updateConnectionFormField when ${key} field changes`
      ).to.deep.equal({ currentKey: key, value, type: 'update-search-param' });
    });
  });

  it('calls update handler when field on form changes - delete', function () {
    formFields.forEach(function ({ key, name }, index: number) {
      fireEvent.change(screen.getByLabelText(name, { selector: 'input' }), {
        target: { value: '' },
      });
      expect(
        updateConnectionFormFieldSpy.args[index][0],
        `calls updateConnectionFormField when ${key} field changes`
      ).to.deep.equal({ key, type: 'delete-search-param' });
    });
  });
});
