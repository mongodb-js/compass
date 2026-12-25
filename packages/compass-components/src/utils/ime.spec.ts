import { expect } from 'chai';
import { isIMECompositionEvent } from './ime';

describe('isIMECompositionEvent', function () {
  it('is true when the event reports composition', function () {
    expect(isIMECompositionEvent({ isComposing: true, keyCode: 13 })).to.equal(
      true
    );
  });

  it('is true for the IME composition key code', function () {
    expect(isIMECompositionEvent({ keyCode: 229 })).to.equal(true);
  });

  it('is false for regular key events', function () {
    expect(isIMECompositionEvent({ isComposing: false, keyCode: 13 })).to.equal(
      false
    );
    expect(isIMECompositionEvent({})).to.equal(false);
  });
});
