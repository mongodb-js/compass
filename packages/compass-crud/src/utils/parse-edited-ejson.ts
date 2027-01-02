import { BSON, EJSON } from 'bson';
import { isPlainObject } from 'lodash';
import TypeChecker, { getBsonType } from '@mongodb-js/hadron-type-checker';

type BSONDocument = Record<string, unknown>;

function isDocument(value: unknown): value is BSONDocument {
  return isPlainObject(value);
}

function isContainer(value: unknown): boolean {
  return Array.isArray(value) || isDocument(value);
}

// Compare the JSON the user saw, including key order and the sign of zero.
// Neither a BSON scalar nor its literal lookalike can be identified from
// that text alone.
function sameJSON(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameJSON(v, b[i]));
  }
  if (!isDocument(a) || !isDocument(b)) return false;
  const keys = Object.keys(a);
  const other = Object.keys(b);
  return (
    keys.length === other.length &&
    keys.every((key, i) => key === other[i] && sameJSON(a[key], b[key]))
  );
}

function sameBSON(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  const left = BSON.serialize({ value: a });
  const right = BSON.serialize({ value: b });
  return (
    left.length === right.length && left.every((byte, i) => byte === right[i])
  );
}

type ArrayEdit = {
  original: unknown[];
  before: unknown[];
  after: unknown[];
  parsed: unknown[];
};

function matchItems({ original, before, after }: ArrayEdit) {
  // Only index raw JSON. The initial text was produced by JSON.stringify,
  // but a user can type e.g. -0, which would share a key with 0.
  const groups = new Map<string, { from: number[]; to: number[] }>();
  before.forEach((item, i) => {
    const key = JSON.stringify(item);
    const group = groups.get(key);
    if (group) group.from.push(i);
    else groups.set(key, { from: [i], to: [] });
  });
  const added: number[] = [];
  after.forEach((item, i) => {
    const group = groups.get(JSON.stringify(item));
    if (group && sameJSON(before[group.from[0]], item)) {
      group.to.push(i);
    } else {
      added.push(i);
    }
  });
  const removed: number[] = [];
  const duplicates: number[][] = [];
  const matches = new Map<number, number>();
  for (const { from, to } of groups.values()) {
    const stationary =
      from.length === to.length && from.every((i, j) => i === to[j]);
    if (
      to.length &&
      !stationary &&
      from.some((i) => !sameBSON(original[i], original[from[0]]))
    ) {
      ambiguousArray();
    }
    if (to.length > from.length) duplicates.push(to);
    from.forEach((i, n) => {
      if (n < to.length) matches.set(to[n], i);
      else removed.push(i);
    });
    for (let n = from.length; n < to.length; n++) added.push(to[n]);
  }

  return { matches, duplicates, removed, added };
}

function ambiguousArray(): never {
  throw new Error(
    'Compass cannot tell which array items should keep their BSON types. Undo the array changes or edit the array in List View.'
  );
}

// Match by visible value and field path, ignoring nested array offsets.
function visitValues(
  json: unknown,
  bson: unknown,
  visit: (key: string, json: unknown, bson: unknown) => void,
  path: (string | null)[] = []
) {
  if (Array.isArray(json) && Array.isArray(bson)) {
    json.forEach((v, i) => visitValues(v, bson[i], visit, [...path, null]));
    return;
  }
  // Whole items have already been compared. Only nested values can
  // contribute to a partial match.
  const object = isDocument(json);
  if (path.length && (object || typeof json === 'number')) {
    visit(JSON.stringify([path, json]), json, bson);
  }
  if (object && isDocument(bson)) {
    for (const key of Object.keys(json)) {
      visitValues(json[key], bson[key], visit, [...path, key]);
    }
  }
}

type FieldSource = {
  row: number | 'multiple' | 'moved';
  json: unknown;
  value: unknown;
  mixed: boolean;
};

// Index only the original text. Its JSON has no negative zero tokens, so
// the draft can always be checked against the index with sameJSON.
function matchEdits(
  { original, before, after, parsed }: ArrayEdit,
  removed: number[],
  added: number[],
  matches: Map<number, number>
) {
  const fields = new Map<string, FieldSource>();
  function index(i: number, row: FieldSource['row']) {
    visitValues(before[i], original[i], (key, json, value) => {
      const field = fields.get(key);
      if (!field) {
        fields.set(key, { row, json, value, mixed: false });
        return;
      }
      field.mixed ||= !sameBSON(value, field.value);
      // An exact match that moved could also be a renamed item.
      if (row === 'moved' && field.row !== 'moved' && field.mixed) {
        ambiguousArray();
      }
      if (field.row !== row) field.row = 'multiple';
    });
  }
  for (const i of removed) index(i, i);
  for (const [j, i] of matches) {
    if (i !== j && isContainer(original[i])) index(i, 'moved');
  }

  // Only unchanged fields that lose BSON information need a source.
  // All such fields in an edited item must point to the same original.
  const edits = new Map<number, number>();
  const used = new Set<number>();
  for (const j of added) {
    visitValues(after[j], parsed[j], (key, json, value) => {
      if (isContainer(value)) return;
      const field = fields.get(key);
      if (!field || !sameJSON(field.json, json)) return;
      if (
        !field.mixed &&
        !isDocument(field.value) &&
        sameBSON(field.value, value)
      ) {
        return;
      }
      const i = field.row;
      if (edits.get(j) === i) return;
      if (typeof i !== 'number' || edits.has(j) || used.has(i)) {
        ambiguousArray();
      }
      edits.set(j, i);
      used.add(i);
    });
  }
  return edits;
}

function restoreArray(edit: ArrayEdit): unknown[] {
  const { original, before, after, parsed } = edit;
  if (sameJSON(before, after)) return original;

  const { matches, duplicates, removed, added } = matchItems(edit);
  if (removed.length && added.length) {
    const edits = matchEdits(edit, removed, added, matches);
    // Crossing another item can mean delete + insert instead of an edit.
    // Complete permutations need no inferred matches and are always allowed.
    let lastEdit = -1;
    let maxSource = -1;
    for (let j = 0; j < parsed.length; j++) {
      const i = edits.get(j) ?? matches.get(j);
      if (i === undefined) continue;
      if (i < lastEdit) ambiguousArray();
      if (edits.has(j)) {
        if (i < maxSource) ambiguousArray();
        lastEdit = i;
        parsed[j] = restore(original[i], before[i], after[j], parsed[j], true);
      }
      maxSource = Math.max(maxSource, i);
    }
  }

  for (const [j, i] of matches) parsed[j] = original[i];
  for (const indices of duplicates) {
    if (indices.some((i) => !sameBSON(parsed[i], parsed[indices[0]]))) {
      ambiguousArray();
    }
  }
  return parsed;
}

function restore(
  original: unknown,
  before: unknown,
  after: unknown,
  parsed: unknown,
  inArray = false
): unknown {
  if (
    Array.isArray(original) &&
    Array.isArray(before) &&
    Array.isArray(after) &&
    Array.isArray(parsed)
  ) {
    return restoreArray({ original, before, after, parsed });
  }
  if (
    isDocument(original) &&
    isDocument(before) &&
    isDocument(after) &&
    isDocument(parsed)
  ) {
    for (const key of Object.keys(after)) {
      if (Object.hasOwn(before, key) && Object.hasOwn(original, key)) {
        parsed[key] = restore(
          original[key],
          before[key],
          after[key],
          parsed[key],
          inArray
        );
      }
    }
    return parsed;
  }
  // Retyping a wrapper without changing its JSON cannot express a type change.
  if (sameJSON(before, after)) return original;

  // Match Element.preserveType for changed numbers outside arrays.
  if (!inArray && getBsonType(parsed) === 'Int32') {
    const type = TypeChecker.type(original);
    if (type === 'Double' || type === 'Int64') {
      return TypeChecker.cast(parsed, type);
    }
  }
  return parsed;
}

export function parseDocument(text: string): BSONDocument {
  const parsed: unknown = EJSON.parse(text, { relaxed: false });
  if (!isDocument(parsed)) {
    throw new Error('Enter a document to replace the existing document.');
  }
  return parsed;
}

export function parseEditedEJSON(
  initial: Readonly<{ original: BSONDocument; text: string }>,
  text: string
): BSONDocument {
  const before: unknown = JSON.parse(initial.text);
  const after: unknown = JSON.parse(text);
  const parsed = parseDocument(text);
  return restore(initial.original, before, after, parsed) as BSONDocument;
}
