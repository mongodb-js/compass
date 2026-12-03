import type { GenAiUsecase } from '.';

// Cases where the user already has a query/aggregation set. The context may
// or may not be relevant: the model should build on it for iterative
// requests and ignore it otherwise.

export const findContextQueries: GenAiUsecase[] = [
  {
    namespace: 'netflix.movies',
    currentQuery: 'filter: {year: 1983}',
    userInput: 'change it to 1984',
    expectedOutput: `<filter>{year: 1984}</filter>`,
    name: 'context find: iterate on existing query',
  },
  {
    namespace: 'netflix.movies',
    currentQuery: 'filter: {year: 1983}\nproject: {title: 1, year: 1}',
    userInput: 'keep the filter, but only return the title',
    expectedOutput: `
      <filter>{year: 1983}</filter>
      <project>{title: 1}</project>
    `,
    name: 'context find: iterate on projection',
  },
  {
    // The context filter must not leak into an unrelated request.
    namespace: 'netflix.movies',
    currentQuery: 'filter: {year: 1983}',
    userInput: 'find movies with alien in the title',
    expectedOutput: `<filter>{title: {$regex: "alien", $options: "i"}}</filter>`,
    name: 'context find: ignore unrelated query context',
  },
];

export const aggregateContextQueries: GenAiUsecase[] = [
  {
    namespace: 'netflix.comments',
    currentAggregation: `[
      // keep only the english comments
      {$match: {name: "The_Novice"}},
      {$group: {_id: "$movie_id", count: {$sum: 1}}}
    ]`,
    userInput: 'add a $limit 10 stage at the end',
    expectedOutput: `<aggregation>[
      // keep only the english comments
      {$match: {name: "The_Novice"}},
      {$group: {_id: "$movie_id", count: {$sum: 1}}},
      {$limit: 10}
    ]</aggregation>`,
    name: 'context aggregate: iterate and preserve comments',
  },
  {
    // The context pipeline must not leak into an unrelated request.
    namespace: 'netflix.comments',
    currentAggregation: `[
      {$group: {_id: "$name", count: {$sum: 1}}}
    ]`,
    userInput:
      'count the comments per movie_id, highest first. use fields movie_id and count',
    expectedOutput: `<aggregation>[
      {$group: {_id: "$movie_id", count: {$sum: 1}}},
      {$sort: {count: -1}}
    ]</aggregation>`,
    name: 'context aggregate: ignore unrelated aggregation context',
  },
];
