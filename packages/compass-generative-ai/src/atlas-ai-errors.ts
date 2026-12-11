/**
 * Occurs when the input to the AtlasAiService is understood but invalid.
 */
class AtlasAiServiceInvalidInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AtlasAiServiceInvalidInputError';
  }
}

/**
 * Thrown when the API response cannot be parsed into the expected shape..
 */
class AtlasAiServiceApiResponseParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AtlasAiServiceApiResponseParseError';
  }
}

/**
 * Thrown when the AI cannot fulfill the request because it asks for a write
 * operation, which the natural language query features do not support.
 */
class AtlasAiServiceUnableToFulfillError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AtlasAiServiceUnableToFulfillError';
  }
}

export {
  AtlasAiServiceInvalidInputError,
  AtlasAiServiceApiResponseParseError,
  AtlasAiServiceUnableToFulfillError,
};
