import React from 'react';
import { renderHook } from '@mongodb-js/testing-library-compass';
import { expect } from 'chai';
import { AssistantClientProvider, useAssistantClient } from './provider';

describe('AssistantClientProvider', function () {
  function renderWithSurface(surface: 'compass' | 'data-explorer') {
    return renderHook(() => useAssistantClient(), {
      wrapper: ({ children }) => (
        <AssistantClientProvider surface={surface}>
          {children}
        </AssistantClientProvider>
      ),
    });
  }

  it('throws when used outside a provider', function () {
    expect(() => renderHook(() => useAssistantClient())).to.throw(
      'No AssistantClient available in this context'
    );
  });

  it('returns the same client instance across re-renders', function () {
    const { result, rerender } = renderWithSurface('compass');
    const first = result.current;
    rerender();
    expect(result.current).to.equal(first);
  });

  it('constructs a different client when the surface changes', function () {
    const compass = renderWithSurface('compass').result.current;
    const dataExplorer = renderWithSurface('data-explorer').result.current;
    expect(compass).to.not.equal(dataExplorer);
  });
});
