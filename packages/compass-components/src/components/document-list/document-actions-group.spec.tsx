import React from 'react';
import { expect } from 'chai';
import {
  cleanup,
  render,
  screen,
  userEvent,
} from '@mongodb-js/testing-library-compass';
import Sinon from 'sinon';
import DocumentActionsGroup from './document-actions-group';

describe('DocumentActionsGroup', function () {
  afterEach(cleanup);

  it('should render Edit action', function () {
    const spy = Sinon.spy();
    const { container } = render(
      <DocumentActionsGroup onEdit={spy}></DocumentActionsGroup>
    );
    userEvent.hover(container);
    expect(screen.getByRole('button', { name: 'Edit document' })).to.exist;
    userEvent.click(
      screen.getByRole('button', { name: 'Edit document' }),
      undefined,
      {
        // Leafygreen applies pointer-event: none to the element that renders
        // label inside the button, so even though click does work (the listener
        // is not attached to the button label), we have to enable this option
        // when selecting element for the click
        skipPointerEventsCheck: true,
      }
    );
    expect(spy).to.be.calledOnce;
  });

  it('should render Copy action', function () {
    const spy = Sinon.spy();
    const { container } = render(
      <DocumentActionsGroup onCopy={spy}></DocumentActionsGroup>
    );
    userEvent.hover(container);
    expect(screen.getByRole('button', { name: 'Copy document to clipboard' }))
      .to.exist;
    userEvent.click(
      screen.getByRole('button', { name: 'Copy document to clipboard' }),
      undefined,
      {
        // See above
        skipPointerEventsCheck: true,
      }
    );
    expect(spy).to.be.calledOnce;
  });

  it('should render Clone action', function () {
    const spy = Sinon.spy();
    const { container } = render(
      <DocumentActionsGroup onClone={spy}></DocumentActionsGroup>
    );
    userEvent.hover(container);
    expect(screen.getByRole('button', { name: 'Clone document' })).to.exist;
    userEvent.click(
      screen.getByRole('button', { name: 'Clone document' }),
      undefined,
      {
        // See above
        skipPointerEventsCheck: true,
      }
    );
    expect(spy).to.be.calledOnce;
  });

  it('should render Remove action', function () {
    const spy = Sinon.spy();
    const { container } = render(
      <DocumentActionsGroup onRemove={spy}></DocumentActionsGroup>
    );
    userEvent.hover(container);
    expect(screen.getByRole('button', { name: 'Remove document' })).to.exist;
    userEvent.click(
      screen.getByRole('button', { name: 'Remove document' }),
      undefined,
      {
        // See above
        skipPointerEventsCheck: true,
      }
    );
    expect(spy).to.be.calledOnce;
  });

  it('should render Expand action', function () {
    const spy = Sinon.spy();
    const { container } = render(
      <DocumentActionsGroup
        onExpand={spy}
        expanded={false}
      ></DocumentActionsGroup>
    );
    userEvent.hover(container);
    expect(screen.getByRole('button', { name: 'Expand all' })).to.exist;
    userEvent.click(
      screen.getByRole('button', { name: 'Expand all' }),
      undefined,
      {
        // See above
        skipPointerEventsCheck: true,
      }
    );
    expect(spy).to.be.calledOnce;
  });
});
