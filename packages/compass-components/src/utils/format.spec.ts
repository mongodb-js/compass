import { expect } from 'chai';
import { compactNumber } from './format';

describe('compactNumber', function () {
  for (const [input, expected] of [
    [0, '0'],
    [999, '999'],
    [1500, '1.5K'],
    [-1500, '-1.5K'],
    [2_000_000, '2M'],
    [123_456_789_012, '123B'],
  ] as const) {
    it(`formats ${input} as ${expected}`, function () {
      expect(compactNumber(input)).to.equal(expected);
    });
  }
});
