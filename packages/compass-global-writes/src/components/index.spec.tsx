import React from 'react';
import { expect } from 'chai';
import { screen } from '@mongodb-js/testing-library-compass';
import { renderWithStore } from './../../tests/create-store';
import { GlobalWrites } from './index';

describe('Compass GlobalWrites Plugin', function () {
  it('renders plugin in NOT_READY state', async function () {
    await renderWithStore(<GlobalWrites shardingStatus={'NOT_READY'} />);
    expect(screen.getByText(/loading/i)).to.exist;
  });

  it('renders plugin in UNSHARDED state', async function () {
    await renderWithStore(<GlobalWrites shardingStatus={'UNSHARDED'} />);
    expect(screen.getByRole('button', { name: 'Shard Collection' })).to.exist;
  });

  it('renders plugin in SHARDING state', async function () {
    await renderWithStore(<GlobalWrites shardingStatus={'SHARDING'} />);
    expect(screen.getByText(/sharding your collection/i)).to.exist;
  });
});
