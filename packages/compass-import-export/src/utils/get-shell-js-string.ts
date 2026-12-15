import _ from 'lodash';
import { toJSString } from '@mongodb-js/shell-bson-parser';
import toNS from '@mongodb-js/mongodb-ns';
import { prettify } from '@mongodb-js/compass-editor';
import type { FormatOptions } from '@mongodb-js/compass-editor';

import type { ExportAggregation, ExportQuery } from '../export/export-types';

const codeFormatting: Partial<FormatOptions> = {
  singleQuote: true,
};

function compactStringify(obj: unknown) {
  return toJSString(obj, 0);
}

export function queryAsShellJSString({
  ns,
  query,
}: {
  ns: string;
  query: ExportQuery;
}) {
  const collection = JSON.stringify(toNS(ns).collection);
  let ret = `db.getCollection(${collection}).find(`;
  ret += `${compactStringify(query.filter ? query.filter : {}) || ''}`;
  if (query.projection) {
    ret += `,${compactStringify(query.projection) || ''}`;
  }
  ret += ')';
  if (query.collation) {
    ret += `.collation(${compactStringify(query.collation) || ''})`;
  }
  if (query.sort) {
    ret += `.sort(${
      _.isObject(query.sort) && !Array.isArray(query.sort)
        ? compactStringify(query.sort) || ''
        : JSON.stringify(query.sort)
    })`;
  }
  if (query.limit) {
    ret += `.limit(${query.limit})`;
  }
  if (query.skip) {
    ret += `.skip(${query.skip})`;
  }
  return prettify(ret, 'javascript', codeFormatting);
}

export function aggregationAsShellJSString({
  ns,
  aggregation,
}: {
  ns: string;
  aggregation: ExportAggregation;
}) {
  const { stages, options = {} } = aggregation;

  const collection = JSON.stringify(toNS(ns).collection);
  let ret = `db.getCollection(${collection}).aggregate([`;
  for (const [index, stage] of stages.entries()) {
    ret += `${compactStringify(stage) || ''}${
      index === stages.length - 1 ? '' : ','
    }`;
  }
  ret += ']';
  if (Object.keys(options).length > 0) {
    ret += ',';
    const filteredOptions = Object.fromEntries(
      Object.entries(options).filter((option) => option[1] !== undefined)
    );
    ret += compactStringify(filteredOptions);
  }
  ret += ');';
  return prettify(ret, 'javascript', codeFormatting);
}
