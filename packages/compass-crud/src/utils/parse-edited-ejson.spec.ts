import { expect } from 'chai';
import {
  Binary,
  Code,
  BSON,
  Decimal128,
  Double,
  Int32,
  Long,
  ObjectId,
  Timestamp,
  UUID,
} from 'bson';
import { objectToIdiomaticEJSON } from '@mongodb-js/hadron-document';
import { parseEditedEJSON } from './parse-edited-ejson';

describe('parseEditedEJSON', function () {
  const literal = { $numberLong: '42' };
  const scalar = Long.fromNumber(42);
  const item = { cost: literal, name: 'product' };

  function edit(original: Record<string, unknown>, text: string) {
    return parseEditedEJSON(
      { original, text: objectToIdiomaticEJSON(original) },
      text
    );
  }

  it('applies additions, deletions and field order changes independently of whitespace', function () {
    const result = edit(
      { obj: { cost: literal, remove: true, keep: true } },
      `{
        "obj": { "keep": true, "cost": {"$numberLong":"42"}, "extra": {"$numberLong":"42"} }
      }`
    );
    expect(BSON.serialize(result)).to.deep.equal(
      BSON.serialize({ obj: { keep: true, cost: literal, extra: scalar } })
    );
  });

  it('decodes a modified wrapper and edits to real BSON values', function () {
    const edited = {
      cost: Long.fromNumber(43),
      id: new ObjectId(),
      date: new Date(123),
      count: Long.fromNumber(12),
    };
    const result = edit(
      { cost: literal, id: new ObjectId(), date: new Date(0), count: scalar },
      objectToIdiomaticEJSON(edited)
    );
    expect(BSON.serialize(result)).to.deep.equal(BSON.serialize(edited));
  });

  it('preserves the existing numeric rules for edited integers', function () {
    const result = edit(
      {
        i: new Int32(1),
        obj: { d: new Double(1), l: scalar },
        arr: [new Double(1)],
      },
      '{"i":2,"obj":{"d":2,"l":2},"arr":[2]}'
    );
    expect(BSON.serialize(result)).to.deep.equal(
      BSON.serialize({
        i: new Int32(2),
        obj: { d: new Double(2), l: Long.fromNumber(2) },
        arr: [new Int32(2)],
      })
    );
  });

  it('preserves binary subtypes, numeric types, timestamps and special doubles', function () {
    const original = {
      note: 'old',
      binary: new Binary(Uint8Array.of(1, 2, 3)),
      uuid: new UUID(),
      stamp: new Timestamp({ t: 1, i: 2 }),
      decimal: Decimal128.fromString('123.4500'),
      doubles: [1, -0, Infinity, -Infinity, NaN].map((n) => new Double(n)),
      literalInt: { $numberInt: '1' },
      literalDouble: { $numberDouble: '1.5' },
      literalDecimal: { $numberDecimal: '123.4500' },
    };
    const result = edit(
      original,
      objectToIdiomaticEJSON(original).replace('old', 'new')
    );
    expect(BSON.serialize(result)).to.deep.equal(
      BSON.serialize({ ...original, note: 'new' })
    );
  });

  describe('arrays', function () {
    function check(before: unknown[], after: unknown[]) {
      const result = edit(
        { items: before },
        objectToIdiomaticEJSON({ items: after })
      );
      expect(BSON.serialize(result)).to.deep.equal(
        BSON.serialize({ items: after })
      );
    }

    const before = [literal, 'middle', item];
    for (const [operation, after] of Object.entries({
      'appending a value': [...before, 'tail'],
      'deleting the last item': [literal, 'middle'],
      'inserting at the start': ['first', ...before],
      'inserting in the middle': [literal, 'new', 'middle', item],
      'deleting the first item': ['middle', item],
      'deleting the middle item': [literal, item],
      'moving distinct items': [item, 'middle', literal],
      'editing a sibling field': [
        literal,
        'middle',
        { ...item, name: 'edited' },
      ],
      'appending a string and changing a sibling field': [
        literal,
        'middle',
        { ...item, name: 'edited' },
        'tail',
      ],
    })) {
      it(`preserves matching items when ${operation}`, function () {
        check(before, after);
      });
    }

    for (const [kind, extra] of Object.entries({ array: [], object: {} })) {
      it(`preserves a sibling when also appending an empty ${kind}`, function () {
        check([item], [{ ...item, name: 'edited' }, extra]);
      });
    }

    it('decodes explicit changes to every wrapper in an array', function () {
      check(
        [{ cost: literal }, { cost: literal }],
        [{ cost: Long.fromNumber(43) }, { cost: Long.fromNumber(44) }]
      );
    });

    it('does not inherit fields from unrelated deleted items', function () {
      check([item], [{ x: 1 }, { y: 1 }]);
    });

    it('does not validate a removed literal as Extended JSON', function () {
      check([{ $oid: 'user-code' }], [{ x: 1 }, { y: 1 }]);
    });

    it('rejects a possible deletion and insertion across an unchanged item', function () {
      expect(() =>
        check([item, 'anchor'], ['anchor', { ...item, name: 'new' }])
      ).to.throw(/array items/);
    });

    it('rejects multiple possible destinations for an unchanged field', function () {
      expect(() =>
        check(
          [item],
          [
            { ...item, name: 'x' },
            { ...item, name: 'y' },
          ]
        )
      ).to.throw(/array items/);
    });

    it('rejects overlapping renames even when the exact match is the literal', function () {
      const first = { cost: scalar, name: 'a' };
      expect(() =>
        check([first, item], [item, { ...first, name: 'b' }])
      ).to.throw(/array items/);
    });

    it('does not guess which of two renamed lookalikes was deleted', function () {
      const other = { cost: scalar, name: 'other' };
      for (const rows of [
        [item, other],
        [other, item],
      ]) {
        expect(() => check(rows, [{ ...item, name: 'edited' }])).to.throw(
          /array items/
        );
      }
    });

    it('matches distinct unchanged values across multiple edits', function () {
      const other = { cost: { $numberLong: '43' }, name: 'other' };
      check(
        [item, other],
        [
          { ...item, name: 'x' },
          { ...other, name: 'y' },
        ]
      );
    });

    it('checks moved rows even when another wrapper was explicitly edited', function () {
      const a = { cost: literal, name: 'a' };
      const b = { cost: scalar, name: 'b' };
      const changed = { cost: Long.fromNumber(43), name: 'c' };
      for (const rows of [
        [a, b],
        [b, a],
      ]) {
        expect(() => check(rows, [rows[1], changed])).to.throw(/array items/);
      }
    });

    it('keeps nested literals when an inserted wrapper differs by a negative zero', function () {
      const code = { $code: 'return v', $scope: { v: 0 } };
      const result = edit(
        { items: [{ a: [code] }] },
        '{"items":[{"a":[{"$code":"return v","$scope":{"v":-0}},{"$code":"return v","$scope":{"v":0}}]}]}'
      );
      expect(BSON.serialize(result)).to.deep.equal(
        BSON.serialize({
          items: [{ a: [new Code('return v', { v: new Double(-0) }), code] }],
        })
      );
    });

    it('checks for overlapping renames when another item becomes a string', function () {
      const other = { cost: scalar, name: 'other' };
      expect(() => check([item, other], [other, 'new'])).to.throw(
        /array items/
      );
    });

    it('checks for overlapping renames when a string becomes an object', function () {
      expect(() =>
        check(['old', item], [item, { ...item, name: 'new' }])
      ).to.throw(/array items/);
    });

    it('allows multiple ordinary edits but blocks ambiguous changes to nested literals', function () {
      check([{ a: 'x' }, { b: 'y' }], [{ a: 'y' }, { b: 'x' }]);
      expect(() =>
        check(
          [item, { ...item, cost: scalar, name: 'other' }],
          [
            { ...item, name: 'x' },
            { ...item, name: 'y' },
          ]
        )
      ).to.throw(/array items/);
    });

    it('preserves nested items across multiple array levels', function () {
      check([[before]], [[['new', ...before]]]);
    });

    it('keeps identical-looking values in an unchanged array or prefix', function () {
      check([literal, scalar], [literal, scalar]);
      check([literal, scalar], [literal, scalar, 'tail']);
    });

    it('allows duplicate values with the same underlying BSON', function () {
      check([literal, literal], [literal]);
      check([scalar], [scalar, scalar]);
      check([item, item], [item, { ...item, name: 'edited' }]);
    });

    it('compares the sign of zero when matching items', function () {
      const result = edit(
        { items: [{ cost: literal, n: new Int32(0) }] },
        '{"items":[{"cost":{"$numberLong":"42"},"n":-0}]}'
      );
      expect(BSON.serialize(result)).to.deep.equal(
        BSON.serialize({ items: [{ cost: literal, n: new Double(-0) }] })
      );
    });

    it('distinguishes an inserted negative zero from a literal displayed as zero', function () {
      const zero = { $numberInt: '0' };
      const result = edit({ items: [zero] }, '{"items":[-0,0]}');
      expect(BSON.serialize(result)).to.deep.equal(
        BSON.serialize({ items: [new Double(-0), zero] })
      );
    });

    it('rejects an ambiguous insertion, move or nested deletion', function () {
      expect(() => check([literal], [literal, scalar])).to.throw(/array items/);
      expect(() =>
        check([literal, scalar, 'x'], ['x', literal, scalar])
      ).to.throw(/array items/);
      expect(() => check([[literal, scalar]], [[scalar]])).to.throw(
        /array items/
      );
      const other = { ...item, cost: scalar };
      expect(() =>
        check([other, { ...item, name: 'edited' }], [other, item])
      ).to.throw(/array items/);
    });
  });
});
