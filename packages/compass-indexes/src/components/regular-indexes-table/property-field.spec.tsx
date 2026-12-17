import React from 'react';
import {
  cleanup,
  render,
  screen,
  within,
} from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';

import getIndexHelpLink from '../../utils/index-link-helper';
import type { HELP_URL_KEY } from '../../utils/index-link-helper';
import PropertyField, { getPropertyTooltip } from './property-field';

describe('PropertyField', function () {
  before(cleanup);
  afterEach(cleanup);
  describe('PropertyField Component', function () {
    it('renders index properties', function () {
      render(
        <PropertyField
          cardinality={'single'}
          extra={{
            expireAfterSeconds: 120,
            partialFilterExpression: { col: true },
          }}
          properties={['ttl', 'partial']}
        />
      );

      const helpFields = ['ttl', 'partial'];
      for (const type of helpFields) {
        const badge = screen.getByTestId(`${type}-badge`);
        expect(badge).to.exist;
        expect(badge.textContent).to.equal(type);
        const infoIcon = within(badge).getByRole('img', {
          name: /info with circle icon/i,
        });
        expect(infoIcon).to.exist;
        expect(infoIcon.closest('a')?.href).to.equal(
          getIndexHelpLink(type.toUpperCase() as HELP_URL_KEY)
        );
      }
    });

    it('does not render cardinality badge when its single', function () {
      render(
        <PropertyField cardinality={'single'} extra={{}} properties={[]} />
      );
      expect(() => {
        screen.getByTestId('compound-badge');
      }).to.throw();
    });

    it('renders cardinality badge when its compound', function () {
      render(
        <PropertyField cardinality={'compound'} extra={{}} properties={[]} />
      );
      const badge = screen.getByTestId('compound-badge');
      expect(badge).to.exist;
      expect(badge.textContent).to.equal('compound');
      const infoIcon = within(badge).getByRole('img', {
        name: /info with circle icon/i,
      });
      expect(infoIcon).to.exist;
      expect(infoIcon.closest('a')?.href).to.equal(
        getIndexHelpLink('COMPOUND')
      );
    });

    it('renders hidden badge when its hidden', function () {
      render(
        <PropertyField
          cardinality={'single'}
          extra={{ hidden: true }}
          properties={[]}
        />
      );
      const badge = screen.getByTestId('HIDDEN-badge');
      expect(badge).to.exist;
      expect(badge.textContent).to.equal('HIDDEN');
      const infoIcon = within(badge).getByRole('img', {
        name: /info with circle icon/i,
      });
      expect(infoIcon).to.exist;
      expect(infoIcon.closest('a')?.href).to.equal(getIndexHelpLink('HIDDEN'));
    });

    it('renders prepare unique badge', function () {
      render(
        <PropertyField
          cardinality={'single'}
          extra={{ prepareUnique: true }}
          properties={['prepareUnique']}
        />
      );
      const badge = screen.getByTestId('PREPARE UNIQUE-badge');
      expect(badge.textContent).to.equal('PREPARE UNIQUE');
      expect(
        within(badge)
          .getByRole('img', { name: /info with circle icon/i })
          .closest('a')?.href
      ).to.equal(getIndexHelpLink('prepareUnique'));
    });
  });

  describe('getPropertyTooltip', function () {
    it('returns ttl tooltip', function () {
      expect(
        getPropertyTooltip('ttl', {
          expireAfterSeconds: 200,
        })
      ).to.equal('expireAfterSeconds: 200');
    });

    it('returns partial tooltip', function () {
      expect(
        getPropertyTooltip('partial', {
          partialFilterExpression: { _id: true },
        })
      ).to.equal(`partialFilterExpression: ${JSON.stringify({ _id: true })}`);
    });

    it('returns collation tooltip', function () {
      expect(
        getPropertyTooltip('collation', {
          collation: { locale: 'en', strength: 2, caseLevel: false },
        })
      ).to.equal('locale: en\nstrength: 2\ncaseLevel: false');
    });

    it('returns prepareUnique tooltip', function () {
      expect(
        getPropertyTooltip('prepareUnique', { prepareUnique: true })
      ).to.match(/duplicate keys are rejected/);
    });

    it('returns null for unsupported properties', function () {
      ['unique', 'sparse'].forEach(
        (prop) => expect(getPropertyTooltip(prop, {})).to.be.null
      );
    });
  });
});
