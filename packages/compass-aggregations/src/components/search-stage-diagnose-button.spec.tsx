import React from 'react';
import {
  screen,
  renderWithActiveConnection,
  userEvent,
} from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import sinon from 'sinon';
import type { ConnectionInfo } from '@mongodb-js/compass-connections/provider';
import { SearchStageDiagnoseButton } from './search-stage-diagnose-button';

const CONNECTION: ConnectionInfo = {
  id: 'test',
  connectionOptions: { connectionString: 'mongodb://localhost:27017' },
};

function renderButton(
  props: Partial<React.ComponentProps<typeof SearchStageDiagnoseButton>> = {}
) {
  return renderWithActiveConnection(
    <SearchStageDiagnoseButton
      onClick={() => {}}
      data-testid="diagnose-button"
      {...props}
    />,
    CONNECTION
  );
}

describe('SearchStageDiagnoseButton', function () {
  it('renders the button', async function () {
    await renderButton();
    expect(screen.getByRole('button', { name: 'Investigate no results' })).to
      .exist;
  });

  it('calls onClick when clicked', async function () {
    const onClick = sinon.stub();
    await renderButton({ onClick });
    userEvent.click(
      screen.getByRole('button', { name: 'Investigate no results' })
    );
    expect(onClick).to.have.been.calledOnce;
  });
});
