import React from 'react';
import {
  screen,
  userEvent,
  waitFor,
} from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';

import { renderWithStore } from '../../../../test/configure-store';
import type { AggregationsStore } from '../../../stores/store';
import PipelineCollation from './pipeline-collation';

describe('PipelineCollation', function () {
  let store: AggregationsStore;
  beforeEach(async function () {
    const result = await renderWithStore(<PipelineCollation />);
    store = result.plugin.store;
  });

  it('renders the collation toolbar', function () {
    expect(screen.getByTestId('collation-toolbar')).to.exist;
  });

  it('updates the store when a new collation value is typed', async function () {
    userEvent.tab();
    expect(screen.getByRole('textbox', { name: 'Collation' })).to.eq(
      document.activeElement
    );
    userEvent.keyboard('8');
    const storeState = store.getState();
    expect(storeState.collationString.value).to.equal(null);
    await waitFor(() => {
      expect(
        screen.getByRole('textbox', { name: 'Collation' })
      ).to.have.attribute('aria-invalid', 'true');
    });
  });

  it('keeps every typed character of the collation', async function () {
    // `{{` is user-event's escape for a literal `{`
    userEvent.type(
      screen.getByRole('textbox', { name: 'Collation' }),
      "{{locale: 'fr'}"
    );
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Collation' })).to.have.value(
        "{locale: 'fr'}"
      );
      expect(
        screen.getByRole('textbox', { name: 'Collation' })
      ).to.have.attribute('aria-invalid', 'false');
    });
  });

  it('updates the store when a new max time ms value is typed', function () {
    userEvent.tab();
    userEvent.tab();
    expect(screen.getByRole('spinbutton', { name: 'Max Time MS' })).to.eq(
      document.activeElement
    );
    userEvent.clear(screen.getByRole('spinbutton', { name: 'Max Time MS' }));
    userEvent.keyboard('5');
    const storeState = store.getState();
    expect(storeState.maxTimeMS).to.equal(5);
  });
});
