import type { ConversationEvalScorer } from './types';
import { allText } from './utils';

// The prompt gives the model the current time and the expected dates are
// computed when the dataset is built, so the two are only seconds apart.
const DATE_TOLERANCE_MS = 60 * 1000;

const DATE_LITERAL = /(?:ISODate|new Date)\(\s*["']([^"']+)["']\s*\)/g;

export function extractDateLiterals(text: string): number[] {
  return [...text.matchAll(DATE_LITERAL)]
    .map(([, value]) => Date.parse(value))
    .filter((time) => !Number.isNaN(time));
}

/**
 * Checks the dates in the generated query rather than its text: every
 * ISODate in the expected output must have a counterpart within the tolerance
 * in the output, and extra dates in the output lower the score.
 *
 * Skipped when the expected output has no dates, since the rest of the cases
 * express dates in other ways (e.g. a bare year).
 */
export const DateAccuracy: ConversationEvalScorer = ({ output, expected }) => {
  const expectedDates = extractDateLiterals(allText(expected.messages));
  if (expectedDates.length === 0) {
    return null;
  }

  const unmatchedOutputDates = extractDateLiterals(allText(output.messages));
  const outputDateCount = unmatchedOutputDates.length;

  let matched = 0;
  for (const expectedDate of expectedDates) {
    const index = unmatchedOutputDates.findIndex(
      (date) => Math.abs(date - expectedDate) <= DATE_TOLERANCE_MS
    );
    if (index !== -1) {
      unmatchedOutputDates.splice(index, 1);
      matched++;
    }
  }

  return {
    name: 'DateAccuracy',
    score: matched / Math.max(expectedDates.length, outputDateCount),
    metadata: {
      expectedDateCount: expectedDates.length,
      outputDateCount,
      matched,
    },
  };
};
