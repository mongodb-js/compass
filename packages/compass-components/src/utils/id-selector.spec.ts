import { expect } from 'chai';
import { getIdSelector } from './id-selector';

describe('getIdSelector', function () {
  afterEach(function () {
    document.body.innerHTML = '';
  });

  it('matches an element whose id contains ":"', function () {
    const button = document.createElement('button');
    button.id = 'react-aria-:r0:';
    document.body.appendChild(button);

    expect(document.querySelector(getIdSelector('react-aria-:r0:'))).to.equal(
      button
    );
  });
});
