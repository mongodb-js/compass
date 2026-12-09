/**
 * Returns a selector that matches the element with the given id. Uses an
 * attribute selector instead of `#id`, because generated ids (for example
 * React 18 `useId` values like ":r0:") can contain characters that are invalid
 * in an `#id` selector.
 */
export function getIdSelector(id: string): string {
  return `[id="${id}"]`;
}
