import type { GenAiUsecase } from '.';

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
    namespace: 'netflix.movies',
    currentQuery: 'filter: {year: 1983}',
    userInput: 'find movies with alien in the title',
    expectedOutput: `<filter>{title: {$regex: "alien", $options: "i"}}</filter>`,
    name: 'context find: ignore unrelated query context',
  },
  {
    namespace: 'netflix.movies',
    userInput: 'db.movies.find({year: 1983}, {title: 1}) but for 1984 instead',
    expectedOutput: `
      <filter>{year: 1984}</filter>
      <project>{title: 1}</project>
    `,
    name: 'pasted find: apply only the requested edit',
  },
  {
    namespace: 'netflix.movies',
    userInput: 'SELECT title FROM movies WHERE year = 1983 ORDER BY title',
    expectedOutput: `
      <filter>{year: 1983}</filter>
      <project>{title: 1, _id: 0}</project>
      <sort>{title: 1}</sort>
    `,
    name: 'pasted find: translate SQL',
  },
  {
    namespace: 'netflix.movies',
    userInput: 'db.movies.find({year: 1983, genres: "Drama"',
    expectedOutput: `<filter>{year: 1983, genres: "Drama"}</filter>`,
    name: 'pasted find: fix an invalid query with no instruction',
  },
  {
    namespace: 'netflix.movies',
    userInput: 'db.movies.find({year: 1983}, {title: 1})',
    expectedOutput: `
      <filter>{year: 1983}</filter>
      <project>{title: 1}</project>
    `,
    name: 'pasted find: valid query with no instruction',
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
  {
    namespace: 'netflix.comments',
    userInput: `[{$group: {_id: "$movie_id", count: {$sum: 1}}}] add a $limit 10 stage at the end`,
    expectedOutput: `<aggregation>[
      {$group: {_id: "$movie_id", count: {$sum: 1}}},
      {$limit: 10}
    ]</aggregation>`,
    name: 'pasted aggregate: apply only the requested edit',
  },
];
