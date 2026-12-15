import { expect } from 'chai';

import { DateAccuracy, extractDateLiterals } from './date-scorers';

function score(expected: string, output: string) {
  return DateAccuracy({
    input: { messages: [], instructions: { content: '' } },
    expected: { messages: [{ content: expected }] },
    output: { messages: [{ content: output }] },
  });
}

describe('DateAccuracy', function () {
  const now = '2026-12-01T15:53:53.827Z';

  it('scores 1 when the date matches', async function () {
    const result = await score(
      `<filter>{date: {$gte: ISODate("${now}")}}</filter>`,
      `<filter>{ "date": { "$gte": ISODate("${now}") } }</filter>`
    );
    expect(result).to.have.property('score', 1);
  });

  it('accepts a small difference within the tolerance', async function () {
    const result = await score(
      `ISODate("${now}")`,
      `ISODate("2026-12-01T15:53:58.000Z")`
    );
    expect(result).to.have.property('score', 1);
  });

  it('scores 0 when the date is a different day', async function () {
    const result = await score(
      `ISODate("${now}")`,
      `ISODate("2026-11-30T15:53:53.827Z")`
    );
    expect(result).to.have.property('score', 0);
  });

  it('scores 0 when the date is a string instead of a date', async function () {
    const result = await score(`ISODate("${now}")`, `{date: {$gte: "${now}"}}`);
    expect(result).to.have.property('score', 0);
  });

  it('accepts new Date(...) as well as ISODate(...)', async function () {
    const result = await score(`ISODate("${now}")`, `new Date("${now}")`);
    expect(result).to.have.property('score', 1);
  });

  it('gives partial credit for a missing range bound', async function () {
    const result = await score(
      `{$gte: ISODate("2026-11-30T00:00:00.000Z"), $lt: ISODate("2026-12-01T00:00:00.000Z")}`,
      `{$gte: ISODate("2026-11-30T00:00:00.000Z")}`
    );
    expect(result).to.have.property('score', 0.5);
  });

  it('lowers the score for extra dates in the output', async function () {
    const result = await score(
      `{$gte: ISODate("2026-12-01T00:00:00.000Z")}`,
      `{$gte: ISODate("2026-12-01T00:00:00.000Z"), $lte: ISODate("${now}")}`
    );
    expect(result).to.have.property('score', 0.5);
  });

  it('does not reuse one output date for two expected dates', async function () {
    const result = await score(
      `ISODate("${now}") ISODate("${now}")`,
      `ISODate("${now}")`
    );
    expect(result).to.have.property('score', 0.5);
  });

  it('skips cases where the expected output has no dates', async function () {
    const result = await score(
      `<filter>{year: 1983}</filter>`,
      `<filter>{year: 1983}</filter>`
    );
    expect(result).to.equal(null);
  });

  describe('extractDateLiterals', function () {
    it('ignores values that are not valid dates', function () {
      expect(extractDateLiterals('ISODate("not a date")')).to.deep.equal([]);
    });
  });
});
