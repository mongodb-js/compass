import React from 'react';
import { render, screen, fireEvent } from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import sinon from 'sinon';
import ConnectionStringUrl from 'mongodb-connection-string-url';

import AdvancedTab from './advanced-tab';
import { readPreferences } from './read-preference-form';

let updateConnectionFormFieldSpy: sinon.SinonSpy;

describe('AdvancedTab', function () {
  describe('no searchParam', function () {
    const connectionStringUrl = new ConnectionStringUrl(
      'mongodb+srv://0ranges:p!neapp1es@localhost/?readPreference=bananas'
    );
    beforeEach(function () {
      updateConnectionFormFieldSpy = sinon.spy();
      render(
        <AdvancedTab
          errors={[]}
          updateConnectionFormField={updateConnectionFormFieldSpy}
          connectionStringUrl={connectionStringUrl}
        />
      );
    });

    it('renders view correctly', function () {
      expect(screen.getByTestId('read-preferences')).to.exist;
      expect(screen.getByRole('textbox', { name: 'Replica Set Name' })).to
        .exist;
      expect(
        screen.getByRole('textbox', {
          name: 'Default Authentication Database',
        })
      ).to.exist;
      expect(screen.getByTestId('url-options')).to.exist;
    });

    // eslint-disable-next-line mocha/no-setup-in-describe
    readPreferences.forEach(({ id, title }) => {
      it(`handles changes on readPreference radio button - ${id}`, function () {
        fireEvent.click(screen.getByRole('radio', { name: title }));
        expect(updateConnectionFormFieldSpy.callCount).to.equal(1);
        expect(updateConnectionFormFieldSpy.args[0][0]).to.deep.equal({
          type: 'update-read-preference',
          mode: id,
          tagSets: [],
          maxStalenessSeconds: '',
        });
      });
    });

    it('handles a click on the default readPreference radio button', function () {
      fireEvent.click(screen.getByRole('radio', { name: 'Default' }));
      expect(updateConnectionFormFieldSpy.callCount).to.equal(1);
      expect(updateConnectionFormFieldSpy.args[0][0]).to.deep.equal({
        type: 'update-read-preference',
        mode: undefined,
        tagSets: [],
        maxStalenessSeconds: '',
      });
    });

    it(`handles changes on replicaSet field when user changes input`, function () {
      fireEvent.change(
        screen.getByRole('textbox', { name: 'Replica Set Name' }),
        {
          target: { value: 'hello' },
        }
      );
      expect(updateConnectionFormFieldSpy.callCount).to.equal(1);
      expect(updateConnectionFormFieldSpy.args[0][0]).to.deep.equal({
        type: 'update-search-param',
        currentKey: 'replicaSet',
        value: 'hello',
      });
    });
    it(`handles changes on defaultDatabase field when user changes input`, function () {
      fireEvent.change(
        screen.getByRole('textbox', {
          name: 'Default Authentication Database',
        }),
        {
          target: { value: 'hello' },
        }
      );
      expect(updateConnectionFormFieldSpy.callCount).to.equal(1);
      expect(updateConnectionFormFieldSpy.args[0][0]).to.deep.equal({
        type: 'update-connection-path',
        value: 'hello',
      });
    });
  });

  describe('when there is no readPreference in the connectionStringUrl', function () {
    const connectionStringUrl = new ConnectionStringUrl(
      'mongodb+srv://0ranges:p!neapp1es@localhost/admin'
    );
    beforeEach(function () {
      render(
        <AdvancedTab
          errors={[]}
          updateConnectionFormField={() => {}}
          connectionStringUrl={connectionStringUrl}
        />
      );
    });
    it('renders readPref default selected', function () {
      expect(
        screen
          .getByRole('radio', { name: 'Default' })
          .getAttribute('aria-checked')
      ).to.equal('true');
    });
  });

  describe('renders selected values from connectionStringUrl', function () {
    const connectionStringUrl = new ConnectionStringUrl(
      'mongodb+srv://0ranges:p!neapp1es@localhost/admin'
    );
    beforeEach(function () {
      updateConnectionFormFieldSpy = sinon.spy();
      connectionStringUrl.searchParams.set('readPreference', 'nearest');
      connectionStringUrl.searchParams.set('replicaSet', 'hello-rs');
      render(
        <AdvancedTab
          errors={[]}
          updateConnectionFormField={updateConnectionFormFieldSpy}
          connectionStringUrl={connectionStringUrl}
        />
      );
    });
    it('does not render readPref default selected', function () {
      expect(
        screen
          .getByRole('radio', { name: 'Default' })
          .getAttribute('aria-checked')
      ).to.equal('false');
    });
    it('renders selected values', function () {
      expect(
        screen
          .getByRole('radio', { name: 'Nearest' })
          .getAttribute('aria-checked')
      ).to.equal('true');
      expect(
        screen
          .getByRole('textbox', { name: 'Replica Set Name' })
          .getAttribute('value')
      ).to.equal('hello-rs');
      expect(
        screen
          .getByRole('textbox', {
            name: 'Default Authentication Database',
          })
          .getAttribute('value')
      ).to.equal('admin');
    });
  });

  describe('handles delete', function () {
    const connectionStringUrl = new ConnectionStringUrl(
      'mongodb+srv://0ranges:p!neapp1es@localhost/?authSource=1&replicaSet=2'
    );
    beforeEach(function () {
      updateConnectionFormFieldSpy = sinon.spy();
      render(
        <AdvancedTab
          errors={[]}
          updateConnectionFormField={updateConnectionFormFieldSpy}
          connectionStringUrl={connectionStringUrl}
        />
      );
    });

    it(`delete replicaSet field when user sets input to empty`, function () {
      fireEvent.change(
        screen.getByRole('textbox', { name: 'Replica Set Name' }),
        {
          target: { value: '' },
        }
      );
      expect(updateConnectionFormFieldSpy.callCount).to.equal(1);
      expect(updateConnectionFormFieldSpy.args[0][0]).to.deep.equal({
        type: 'delete-search-param',
        key: 'replicaSet',
      });
    });
  });
});
