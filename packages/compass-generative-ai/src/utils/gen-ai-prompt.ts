import { toJSString } from '@mongodb-js/shell-bson-parser';
import { AiChatbotPromptTooLargeError } from '../chatbot-errors';
import { flattenSchemaToObject } from './util';

// chatbot slim model support ~250k characters
const MAX_TOTAL_PROMPT_LENGTH = 250_000;
const MIN_SAMPLE_DOCUMENTS = 1;

// Shell syntax (not a localized string) so the model can reuse the value
// verbatim and reason about relative dates in any prompt language.
function getCurrentDateInstructions() {
  return [
    `- The current date and time is ISODate("${new Date().toISOString()}").`,
    '- Always represent dates as ISODate("...") values, never as strings. ' +
      'Resolve relative dates such as "since last week" against the current date. ' +
      'For example, "orders created since last week" becomes ' +
      '{ createdAt: { $gte: ISODate("<current date minus 7 days>") } }.',
  ];
}

// The sentinel tag is how the client detects write-operation requests:
// parsing ignores unknown tags, so the raw response is checked for it before
// the query fields are validated. In practice the backend guardrail answers
// write-operation prompts with a canned refusal before the model sees them,
// so the sentinel only fires once the backend starts returning the tag (or
// the guardrail is removed). The canned text is matched as a prose substring:
// if the backend ever changes its wording, detection silently degrades to the
// generic query-generation error.
const UNABLE_TO_FULFILL_TAG = 'unable_to_fulfill';
const CANNED_GUARDRAIL_RESPONSE = 'do not know how to respond';

function getReadOnlyInstructions() {
  return [
    '- This generator is read-only: it cannot run write operations. ' +
      'If the request asks to insert, update, delete or drop data, or to ' +
      'create or drop a collection or index (including SQL UPDATE, DELETE, ' +
      'INSERT or DROP statements), do not generate a query. Instead return ' +
      `<${UNABLE_TO_FULFILL_TAG}>write_operation</${UNABLE_TO_FULFILL_TAG}> and nothing else.`,
  ];
}

export function isUnableToFulfillResponse(response: string): boolean {
  return (
    response.includes(`<${UNABLE_TO_FULFILL_TAG}>`) ||
    response.includes(CANNED_GUARDRAIL_RESPONSE)
  );
}

// Users often paste a query (including SQL) into the request itself, with or
// without an instruction, rather than relying on the one set in the UI.
function getPastedQueryInstructions() {
  return [
    '- If the <user_prompt> includes a query (in any language or syntax, such as MongoDB shell, ' +
      'driver code, or SQL), use it as the starting point. Apply the requested change and keep ' +
      "the rest of the query's content as is, in the expected format. If no change is requested, " +
      'return it in the expected format, fixing only syntax errors or bugs. If the change cannot ' +
      'be applied, return the query unchanged rather than an empty result.',
  ];
}

function buildInstructionsForFindQuery(hasQueryContext: boolean) {
  return [
    'Reduce prose to the minimum, your output will be parsed by a machine. ' +
      'You generate MongoDB find query arguments. Provide filter, project, sort, skip, ' +
      'limit and aggregation in shell syntax, wrap each argument with XML delimiters as follows:',
    '<filter>{}</filter>',
    '<project>{}</project>',
    '<sort>{}</sort>',
    '<skip>0</skip>',
    '<limit>0</limit>',
    '<aggregation>[]</aggregation>',
    'Additional instructions:',
    '- Include only the arguments the query needs. Omit arguments that are irrelevant ' +
      'to the request instead of returning them empty.',
    '- Only use the aggregation field when the request cannot be represented with the other fields.',
    '- Do not use the aggregation field if a find query fulfills the objective.',
    '- If specifying latitude and longitude coordinates, list the longitude first, and then latitude.',
    ...getReadOnlyInstructions(),
    ...(hasQueryContext
      ? [
          '- If a <user_query_context> block is provided, it contains the query currently set in the query bar. ' +
            'It may or may not be relevant to the request: if the request is an iteration on it, build on it ' +
            'and preserve its structure and comments; otherwise ignore it.',
        ]
      : []),
    ...getPastedQueryInstructions(),
    ...getCurrentDateInstructions(),
  ].join('\n');
}

function buildInstructionsForAggregateQuery(hasAggregationContext: boolean) {
  return [
    'Reduce prose to the minimum, your output will be parsed by a machine. ' +
      'You generate MongoDB aggregation pipelines. Provide only the aggregation ' +
      'pipeline contents in an array in shell syntax, wrapped with XML delimiters as follows:',
    '<aggregation>[]</aggregation>',
    'Additional instructions:',
    ...(hasAggregationContext
      ? [
          '- If a <user_aggregation_context> block is provided, it contains the aggregation currently set in the pipeline editor. ' +
            'It may or may not be relevant to the request: if the request is an iteration on it, build on it ' +
            'and preserve its structure and comments; otherwise ignore it.',
        ]
      : []),
    '- If specifying latitude and longitude coordinates, list the longitude first, and then latitude.',
    '- Only pass the contents of the aggregation, no surrounding syntax.',
    '- Do not use database-level aggregation stages ' +
      'such as $documents, $changeStream, $changeStreamSplitLargeEvent, $currentOp, $listLocalSessions, or $queryStats. ' +
      'This aggregation runs against a collection, not a database.',
    ...getReadOnlyInstructions(),
    ...getPastedQueryInstructions(),
    ...getCurrentDateInstructions(),
  ].join('\n');
}

type BuildPromptOptions = {
  userInput: string;
  databaseName: string;
  collectionName: string;
  schema?: unknown;
  sampleDocuments?: unknown[];
  // The query/aggregation the user currently has set, in shell syntax.
  // Passed as context for iterative requests, e.g. "now change the year".
  currentQuery?: string;
  currentAggregation?: string;
  type: 'find' | 'aggregate';
};

type BuildMetadataOptions = {
  analyticsId: string;
  enableStorage: boolean;
  requestId: string;
  type: 'find' | 'aggregate';
};

export type PromptContextOptions = Omit<
  BuildPromptOptions & BuildMetadataOptions,
  'type'
>;

function withCodeFence(code: string): string {
  return [
    '', // Line break
    '```',
    code,
    '```',
  ].join('\n');
}

// Reserved XML tags mark prompt section boundaries, so they must be escaped
// in user-provided content to prevent prompt injection.
const RESERVED_XML_TAGS = [
  'user_prompt',
  'user_query_context',
  'user_aggregation_context',
] as const;

function escapeXmlTags(input: string, tags: readonly string[]): string {
  return tags.reduce(
    (escaped, tag) =>
      escaped
        .replaceAll(`<${tag}>`, `&lt;${tag}&gt;`)
        .replaceAll(`</${tag}>`, `&lt;/${tag}&gt;`),
    input
  );
}

export function escapeUserInput(input: string): string {
  return escapeXmlTags(input, RESERVED_XML_TAGS);
}

// An empty query (`{}`) or pipeline (`[]`) carries nothing to iterate on, so
// treat it as no context at all: the prompt then gets neither the context
// block nor the instructions that reference it.
function hasContext(context: string | undefined): context is string {
  const trimmed = context?.trim();
  return !!trimmed && trimmed !== '{}' && trimmed !== '[]';
}

function buildUserPromptForQuery({
  type,
  userInput,
  databaseName,
  collectionName,
  schema,
  sampleDocuments,
  currentQuery,
  currentAggregation,
}: BuildPromptOptions): string {
  const messages = [];

  const queryPrompt = [
    type === 'find' ? 'Write a query' : 'Generate an aggregation',
    'that does the following:',
    `<user_prompt>${escapeUserInput(userInput)}</user_prompt>`,
  ].join(' ');

  if (databaseName) {
    messages.push(`Database name: "${databaseName}"`);
  }
  if (collectionName) {
    messages.push(`Collection name: "${collectionName}"`);
  }
  if (schema) {
    const schemaStr = toJSString(flattenSchemaToObject(schema));
    messages.push(
      `Schema from a sample of documents from the collection:${withCodeFence(
        `<user_schema>${schemaStr}</user_schema>`
      )}`
    );
  }
  const currentContext = type === 'find' ? currentQuery : currentAggregation;
  if (hasContext(currentContext)) {
    // Pushed before the sample documents so that when the prompt is too
    // large, the sample documents are dropped before the current
    // query/aggregation context.
    const contextTag =
      type === 'find' ? 'user_query_context' : 'user_aggregation_context';
    messages.push(
      `The user's current ${
        type === 'find' ? 'query' : 'aggregation'
      }:${withCodeFence(
        `<${contextTag}>${escapeUserInput(currentContext)}</${contextTag}>`
      )}`
    );
  }
  if (sampleDocuments) {
    // When attaching the sample documents, we want to ensure that we do not
    // exceed the token limit. So we try following:
    // 1. If attaching all the sample documents exceeds then limit, we attach only 1 document.
    // 2. If attaching 1 document still exceeds the limit, we do not attach any sample documents.
    const sampleDocumentsStr = toJSString(sampleDocuments);
    const singleDocumentStr = toJSString(
      sampleDocuments.slice(0, MIN_SAMPLE_DOCUMENTS)
    );
    const promptLengthWithoutSampleDocs =
      messages.join('\n').length + queryPrompt.length;
    if (
      sampleDocumentsStr &&
      sampleDocumentsStr.length + promptLengthWithoutSampleDocs <=
        MAX_TOTAL_PROMPT_LENGTH
    ) {
      messages.push(
        `Sample documents from the collection:${withCodeFence(
          `<sample_documents>${sampleDocumentsStr}</sample_documents>`
        )}`
      );
    } else if (
      singleDocumentStr &&
      singleDocumentStr.length + promptLengthWithoutSampleDocs <=
        MAX_TOTAL_PROMPT_LENGTH
    ) {
      messages.push(
        `Sample document from the collection:${withCodeFence(
          `<sample_documents>${singleDocumentStr}</sample_documents>`
        )}`
      );
    }
  }

  messages.push(queryPrompt);

  const prompt = messages.join('\n');

  // If at this point we have exceeded the limit, throw an error.
  if (prompt.length > MAX_TOTAL_PROMPT_LENGTH) {
    throw new AiChatbotPromptTooLargeError(
      'Sorry, your request is too large. Please use a smaller prompt or try using this feature on a collection with smaller documents.'
    );
  }
  return prompt;
}

export type AiQueryPrompt = {
  prompt: string;
  metadata: {
    instructions: string;
    analyticsId: string;
    requestId: string;
    sensitiveStorage: 'true' | 'false';
  };
};

function buildMetadata(
  { type, analyticsId, requestId, enableStorage }: BuildMetadataOptions,
  currentContext?: string
): AiQueryPrompt['metadata'] {
  return {
    instructions:
      type === 'find'
        ? buildInstructionsForFindQuery(hasContext(currentContext))
        : buildInstructionsForAggregateQuery(hasContext(currentContext)),
    analyticsId,
    requestId,
    sensitiveStorage: enableStorage ? 'true' : 'false',
  };
}

export function buildFindQueryPrompt({
  analyticsId,
  enableStorage,
  requestId,
  ...restOfTheOptions
}: PromptContextOptions): AiQueryPrompt {
  const type = 'find';
  const prompt = buildUserPromptForQuery({
    type,
    ...restOfTheOptions,
  });
  return {
    prompt,
    metadata: buildMetadata(
      { type, analyticsId, requestId, enableStorage },
      restOfTheOptions.currentQuery
    ),
  };
}

export function buildAggregateQueryPrompt({
  analyticsId,
  enableStorage,
  requestId,
  ...restOfTheOptions
}: PromptContextOptions): AiQueryPrompt {
  const type = 'aggregate';
  const prompt = buildUserPromptForQuery({
    type,
    ...restOfTheOptions,
  });
  return {
    prompt,
    metadata: buildMetadata(
      { type, analyticsId, requestId, enableStorage },
      restOfTheOptions.currentAggregation
    ),
  };
}
