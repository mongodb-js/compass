import Sinon from 'sinon';
import { expect } from 'chai';
import type { PreferencesAccess } from '@mongodb-js/compass-preferences-model';
import { createSandboxFromDefaultPreferences } from '@mongodb-js/compass-preferences-model';
import { createNoopLogger } from '@mongodb-js/compass-logging/provider';
import { ObjectId } from 'mongodb';
import type { AtlasService } from '@mongodb-js/atlas-service/provider';
import { AtlasAiServiceApiResponseParseError } from './atlas-ai-errors';
import {
  AtlasAiService,
  THREAD_INACTIVITY_TIMEOUT_MS,
  type GenerativeAiInput,
} from './atlas-ai-service';

const ATLAS_USER = {
  firstName: 'John',
  lastName: 'Doe',
  login: 'johndoe',
  primaryEmail: 'johndoe@mongodb.com',
  sub: '123',
};

const BASE_URL = 'http://example.com';
const ASSISTANT_BASE_URL = 'http://assistant.example.com';

class MockAtlasService {
  getCurrentUser = () => Promise.resolve(ATLAS_USER);
  cloudEndpoint = (url: string) => `${['/cloud', url].join('/')}`;
  privateApiEndpoint = (url: string) => `${[BASE_URL, url].join('/')}`;
  assistantApiEndpoint = () => ASSISTANT_BASE_URL;
  fetch = (url: string, init: RequestInit) => {
    return fetch(url, init);
  };
}

function makeResponse(content: unknown) {
  return {
    ok: true,
    json: () => Promise.resolve(content),
    text: () => Promise.resolve(JSON.stringify(content)),
  };
}

describe('AtlasAiService', function () {
  let sandbox: Sinon.SinonSandbox;
  let preferences: PreferencesAccess;
  const initialFetch = global.fetch;

  beforeEach(async function () {
    sandbox = Sinon.createSandbox();
    preferences = await createSandboxFromDefaultPreferences();
    await preferences.savePreferences({
      telemetryAtlasUserId: '1234',
    });
  });

  afterEach(function () {
    sandbox.restore();
    global.fetch = initialFetch;
  });

  const endpointBasepathTests = ['private-api', 'cloud'] as const;

  for (const apiURLPreset of endpointBasepathTests) {
    describe(`apiURLPreset: ${apiURLPreset}`, function () {
      let atlasAiService: AtlasAiService;

      beforeEach(function () {
        const mockAtlasService = new MockAtlasService();
        atlasAiService = new AtlasAiService({
          apiURLPreset,
          atlasService: mockAtlasService as unknown as AtlasService,
          preferences,
          logger: createNoopLogger(),
        });
      });

      describe('optIntoGenAIFeatures', function () {
        beforeEach(async function () {
          // Reset preferences
          await preferences.savePreferences({
            optInGenAIFeatures: false,
          });
        });

        it('should save preference when cloud preset', async function () {
          const fetchStub = sandbox.stub().resolves(makeResponse({}));
          global.fetch = fetchStub;

          await atlasAiService.optIntoGenAIFeatures();

          // In Data Explorer, make a POST request to cloud endpoint and save preference
          if (apiURLPreset === 'cloud') {
            // Verify fetch was called with correct parameters
            expect(fetchStub).to.have.been.calledOnce;

            expect(fetchStub).to.have.been.calledWith(
              '/cloud/settings/optInDataExplorerGenAIFeatures',
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/x-www-form-urlencoded',
                  Accept: 'application/json',
                },
                body: new URLSearchParams([['value', 'true']]),
              }
            );
          } else {
            // In Compass, no fetch is made, only stored locally
            expect(fetchStub).to.not.have.been.called;
          }

          // Verify preference was saved
          const currentPreferences = preferences.getPreferences();
          expect(currentPreferences.optInGenAIFeatures).to.equal(true);
        });
      });

      describe('getMockDataSchema', function () {
        beforeEach(function () {
          global.fetch = initialFetch;
        });

        const mockSchemaInput = {
          collectionName: 'test-collection',
          databaseName: 'test-db',
          schema: {
            name: {
              type: 'string',
              sampleValues: ['John', 'Jane', 'Bob'],
            },
            age: {
              type: 'number',
              sampleValues: [25, 30, 35],
            },
          },
          validationRules: null,
          includeSampleValues: false,
          requestId: 'test-request-id',
          signal: new AbortController().signal,
        };

        /**
         * Mocks an OpenAI Responses API stream containing a completed tool call.
         */
        function createToolCallStreamResponse(
          toolName: string,
          toolArgs: Record<string, unknown>
        ): Response {
          const responseId = `resp_${Date.now()}`;
          const itemId = `item_${Date.now()}`;
          const callId = `call_${Date.now()}`;
          let sequenceNumber = 0;
          const encoder = new TextEncoder();

          const chunks: Uint8Array[] = [];

          // response.created event
          chunks.push(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'response.created',
                response: {
                  id: responseId,
                  created_at: 0,
                  model: 'gpt-test',
                  object: 'realtime.response',
                  status: 'in_progress',
                  output: [],
                  usage: {
                    input_tokens: 0,
                    output_tokens: 0,
                    total_tokens: 0,
                  },
                },
                sequence_number: sequenceNumber++,
              })}\n\n`
            )
          );

          // response.output_item.added event for function_call
          chunks.push(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'response.output_item.added',
                output_index: 0,
                item: {
                  type: 'function_call',
                  id: itemId,
                  call_id: callId,
                  name: toolName,
                  arguments: '',
                },
                sequence_number: sequenceNumber++,
              })}\n\n`
            )
          );

          // Send function call arguments
          const argsString = JSON.stringify(toolArgs);
          chunks.push(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'response.function_call_arguments.delta',
                item_id: itemId,
                output_index: 0,
                delta: argsString,
                sequence_number: sequenceNumber++,
              })}\n\n`
            )
          );

          // response.output_item.done event
          chunks.push(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'response.output_item.done',
                output_index: 0,
                item: {
                  type: 'function_call',
                  id: itemId,
                  call_id: callId,
                  name: toolName,
                  arguments: argsString,
                  status: 'completed',
                },
                sequence_number: sequenceNumber++,
              })}\n\n`
            )
          );

          // response.completed event
          chunks.push(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'response.completed',
                response: {
                  id: responseId,
                  object: 'realtime.response',
                  status: 'completed',
                  output: [
                    {
                      type: 'function_call',
                      id: itemId,
                      call_id: callId,
                      name: toolName,
                      arguments: argsString,
                    },
                  ],
                  usage: {
                    input_tokens: 10,
                    output_tokens: 20,
                    total_tokens: 30,
                  },
                },
                sequence_number: sequenceNumber++,
              })}\n\n`
            )
          );

          const stream = new ReadableStream({
            start(controller) {
              for (const chunk of chunks) {
                controller.enqueue(chunk);
              }
              controller.close();
            },
          });

          return new Response(stream, {
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }

        it('returns mock data schema from AI tool call', async function () {
          const mockToolOutput = {
            fields: [
              {
                fieldPath: 'name',
                fakerMethod: 'person.fullName',
                fakerArgs: [],
              },
              {
                fieldPath: 'age',
                fakerMethod: 'number.int',
                fakerArgs: [{ json: '{"min": 18, "max": 65}' }],
              },
            ],
          };
          const fetchStub = sandbox
            .stub()
            .resolves(
              createToolCallStreamResponse('mockDataSchema', mockToolOutput)
            );
          global.fetch = fetchStub;

          const result =
            await atlasAiService.getMockDataSchema(mockSchemaInput);

          expect(fetchStub).to.have.been.calledOnce;
          expect(result).to.deep.equal(mockToolOutput);
        });

        it('calls the assistant endpoint and not the Atlas cloud endpoint', async function () {
          const mockToolOutput = {
            fields: [
              {
                fieldPath: 'name',
                fakerMethod: 'person.fullName',
                fakerArgs: [],
              },
            ],
          };
          const fetchStub = sandbox
            .stub()
            .resolves(
              createToolCallStreamResponse('mockDataSchema', mockToolOutput)
            );
          global.fetch = fetchStub;

          await atlasAiService.getMockDataSchema(mockSchemaInput);

          const { args } = fetchStub.firstCall;
          expect(args[0]).to.equal(`${ASSISTANT_BASE_URL}/responses`);
        });

        it('strips sample values when includeSampleValues=false', async function () {
          const mockToolOutput = {
            fields: [
              {
                fieldPath: 'name',
                fakerMethod: 'person.fullName',
                fakerArgs: [],
              },
            ],
          };
          const fetchStub = sandbox
            .stub()
            .resolves(
              createToolCallStreamResponse('mockDataSchema', mockToolOutput)
            );
          global.fetch = fetchStub;

          const schemaWithSamples = {
            ...mockSchemaInput,
            schema: {
              name: {
                type: 'string',
                sampleValues: ['SAMPLE_JOHN', 'SAMPLE_JANE'],
              },
              age: {
                type: 'number',
                sampleValues: [99999, 88888],
              },
            },
            includeSampleValues: false,
          };

          await atlasAiService.getMockDataSchema(schemaWithSamples);

          expect(fetchStub).to.have.been.calledOnce;

          const { args } = fetchStub.firstCall;
          const requestBody = args[1].body as string;

          // Verify sample values are not in the request
          expect(requestBody).to.not.include('SAMPLE_JOHN');
          expect(requestBody).to.not.include('SAMPLE_JANE');
          expect(requestBody).to.not.include('99999');
          expect(requestBody).to.not.include('88888');

          // Verify the schema fields are still present (type info)
          expect(requestBody).to.include('name');
          expect(requestBody).to.include('age');
          expect(requestBody).to.include("type: 'string'");
          expect(requestBody).to.include("type: 'number'");
        });

        it('includes sample values when includeSampleValues=true', async function () {
          const mockToolOutput = {
            fields: [
              {
                fieldPath: 'name',
                fakerMethod: 'person.fullName',
                fakerArgs: [],
              },
            ],
          };
          const fetchStub = sandbox
            .stub()
            .resolves(
              createToolCallStreamResponse('mockDataSchema', mockToolOutput)
            );
          global.fetch = fetchStub;

          const schemaWithSamples = {
            ...mockSchemaInput,
            schema: {
              name: {
                type: 'string',
                sampleValues: ['SAMPLE_JOHN', 'SAMPLE_JANE'],
              },
              age: {
                type: 'number',
                sampleValues: [99999, 88888],
              },
            },
            includeSampleValues: true,
          };

          await atlasAiService.getMockDataSchema(schemaWithSamples);

          expect(fetchStub).to.have.been.calledOnce;

          // Inspect the request body to verify sample values are present
          const { args } = fetchStub.firstCall;
          const requestBody = args[1].body as string;

          // Verify sample values are in the request
          expect(requestBody).to.include('SAMPLE_JOHN');
          expect(requestBody).to.include('SAMPLE_JANE');
          expect(requestBody).to.include('99999');
          expect(requestBody).to.include('88888');
        });

        it('includes validation rules in the generated prompt', async function () {
          const VALIDATION_RULE = 'AGE_MUST_BE_21_OR_OLDER';
          let capturedRequestBody = '';

          const fetchStub = sandbox.stub().callsFake((...args: unknown[]) => {
            capturedRequestBody = String(
              (args[1] as { body?: string })?.body ?? ''
            );
            // Return a valid response so test doesn't error out
            return createToolCallStreamResponse('mockDataSchema', {
              fields: [
                {
                  fieldPath: 'age',
                  fakerMethod: 'number.int',
                  fakerArgs: [],
                },
              ],
            });
          }) as typeof fetch;
          global.fetch = fetchStub;

          await atlasAiService.getMockDataSchema({
            ...mockSchemaInput,
            validationRules: {
              $jsonSchema: {
                bsonType: 'object',
                properties: {
                  age: {
                    description: VALIDATION_RULE,
                    minimum: 21,
                  },
                },
              },
            },
          });

          expect(capturedRequestBody).to.include(VALIDATION_RULE);
        });

        it('forwards X-Assistant-Entrypoint and X-Client-Request-Id headers to the knowledge server', async function () {
          const mockToolOutput = {
            fields: [
              {
                fieldPath: 'name',
                fakerMethod: 'person.fullName',
                fakerArgs: [],
              },
            ],
          };
          const fetchStub = sandbox
            .stub()
            .resolves(
              createToolCallStreamResponse('mockDataSchema', mockToolOutput)
            );
          global.fetch = fetchStub;

          await atlasAiService.getMockDataSchema(mockSchemaInput);

          expect(fetchStub).to.have.been.calledOnce;
          const { args } = fetchStub.firstCall;
          // Header keys may be normalised to lowercase by the SDK; compare
          // case-insensitively via a Headers wrapper.
          const headers = new Headers((args[1] as RequestInit).headers);
          expect(headers.get('X-Assistant-Entrypoint')).to.equal(
            'mock-data-generator'
          );
          expect(headers.get('X-Client-Request-Id')).to.equal(
            mockSchemaInput.requestId
          );
        });

        it('throws AtlasAiServiceApiResponseParseError when no tool call returned', async function () {
          // Create a response with no tool calls (just text output)
          const responseId = `resp_${Date.now()}`;
          const itemId = `item_${Date.now()}`;
          let sequenceNumber = 0;
          const encoder = new TextEncoder();

          const chunks: Uint8Array[] = [];
          chunks.push(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'response.created',
                response: {
                  id: responseId,
                  created_at: 0,
                  model: 'gpt-test',
                  object: 'realtime.response',
                  status: 'in_progress',
                  output: [],
                  usage: {
                    input_tokens: 0,
                    output_tokens: 0,
                    total_tokens: 0,
                  },
                },
                sequence_number: sequenceNumber++,
              })}\n\n`
            )
          );
          chunks.push(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'response.output_item.added',
                output_index: 0,
                item: {
                  id: itemId,
                  type: 'message',
                  role: 'assistant',
                  content: [],
                },
                sequence_number: sequenceNumber++,
              })}\n\n`
            )
          );
          chunks.push(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'response.completed',
                response: {
                  id: responseId,
                  object: 'realtime.response',
                  status: 'completed',
                  output: [
                    {
                      id: itemId,
                      type: 'message',
                      role: 'assistant',
                      content: [],
                    },
                  ],
                  usage: {
                    input_tokens: 10,
                    output_tokens: 5,
                    total_tokens: 15,
                  },
                },
                sequence_number: sequenceNumber++,
              })}\n\n`
            )
          );

          const stream = new ReadableStream({
            start(controller) {
              for (const chunk of chunks) {
                controller.enqueue(chunk);
              }
              controller.close();
            },
          });

          const fetchStub = sandbox.stub().resolves(
            new Response(stream, {
              headers: { 'Content-Type': 'text/event-stream' },
            })
          );
          global.fetch = fetchStub;

          try {
            await atlasAiService.getMockDataSchema(mockSchemaInput);
            expect.fail(
              'Expected getMockDataSchema to throw AtlasAiServiceApiResponseParseError'
            );
          } catch (err) {
            expect(err).to.be.instanceOf(AtlasAiServiceApiResponseParseError);
            expect((err as Error).message).to.equal(
              'AI did not return expected mock data schema tool call'
            );
          }
        });
      });
    });
  }
  describe('getQueryFromUserInput and getAggregationFromUserInput', function () {
    type Chunk = { type: 'text' | 'error'; content: string };
    let atlasAiService: AtlasAiService;

    function streamChunkResponse(
      readableStreamController: ReadableStreamController<Uint8Array>,
      chunks: Chunk[]
    ) {
      const responseId = `resp_${Date.now()}`;
      const itemId = `item_${Date.now()}`;
      let sequenceNumber = 0;

      const encoder = new TextEncoder();

      // openai response format:
      // https://github.com/vercel/ai/blob/811119c1808d7b62a4857bcad42353808cdba17c/packages/openai/src/responses/openai-responses-api.ts#L322

      // Send response.created event
      readableStreamController.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({
            type: 'response.created',
            response: {
              id: responseId,
              created_at: 0,
              model: 'gpt-test',
              object: 'realtime.response',
              status: 'in_progress',
              output: [],
              usage: {
                input_tokens: 0,
                output_tokens: 0,
                total_tokens: 0,
              },
            },
            sequence_number: sequenceNumber++,
          })}\n\n`
        )
      );

      // Send output_item.added event
      readableStreamController.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({
            type: 'response.output_item.added',
            response_id: responseId,
            output_index: 0,
            item: {
              id: itemId,
              object: 'realtime.item',
              type: 'message',
              role: 'assistant',
              content: [],
            },
            sequence_number: sequenceNumber++,
          })}\n\n`
        )
      );

      for (const chunk of chunks) {
        if (chunk.type === 'error') {
          readableStreamController.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: `error`,
                response_id: responseId,
                item_id: itemId,
                output_index: 0,
                error: {
                  type: 'model_error',
                  code: 'model_error',
                  message: chunk.content,
                },
                sequence_number: sequenceNumber++,
              })}\n\n`
            )
          );
        } else {
          readableStreamController.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'response.output_text.delta',
                response_id: responseId,
                item_id: itemId,
                output_index: 0,
                delta: chunk.content,
                sequence_number: sequenceNumber++,
              })}\n\n`
            )
          );
        }
      }

      const content = chunks
        .filter((c) => c.type === 'text')
        .map((c) => c.content)
        .join('');

      // Send output_item.done event
      readableStreamController.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({
            type: 'response.output_item.done',
            response_id: responseId,
            output_index: 0,
            item: {
              id: itemId,
              object: 'realtime.item',
              type: 'message',
              role: 'assistant',
              content: [
                {
                  type: 'text',
                  text: content,
                },
              ],
            },
            sequence_number: sequenceNumber++,
          })}\n\n`
        )
      );

      // Send response.completed event
      const tokenCount = Math.ceil(content.length / 4); // assume 4 chars per token
      readableStreamController.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({
            type: 'response.completed',
            response: {
              id: responseId,
              object: 'realtime.response',
              status: 'completed',
              output: [
                {
                  id: itemId,
                  object: 'realtime.item',
                  type: 'message',
                  role: 'assistant',
                  content: [
                    {
                      type: 'text',
                      text: content,
                    },
                  ],
                },
              ],
              usage: {
                input_tokens: 10,
                output_tokens: tokenCount,
                total_tokens: 10 + tokenCount,
              },
            },
            sequence_number: sequenceNumber++,
          })}\n\n`
        )
      );
    }

    function streamableFetchMock(chunks: Chunk[]) {
      const readableStream = new ReadableStream({
        start(controller) {
          streamChunkResponse(controller, chunks);
          controller.close();
        },
      });
      return new Response(readableStream, {
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }

    beforeEach(function () {
      const mockAtlasService = new MockAtlasService();
      atlasAiService = new AtlasAiService({
        apiURLPreset: 'cloud',
        atlasService: mockAtlasService as unknown as AtlasService,
        preferences,
        logger: createNoopLogger(),
      });
    });

    const testCases = [
      {
        functionName: 'getQueryFromUserInput',
        successResponse: {
          request: [
            { type: 'text', content: 'Hello' },
            { type: 'text', content: ' world' },
            {
              type: 'text',
              content: '. This is some non relevant text in the output',
            },
            { type: 'text', content: '<filter>{test: ' },
            { type: 'text', content: '"pineapple"' },
            { type: 'text', content: '}</filter>' },
          ] as Chunk[],
          response: {
            content: {
              aggregation: {
                pipeline: '',
              },
              query: {
                filter: "{test:'pineapple'}",
                project: null,
                sort: null,
                skip: null,
                limit: null,
              },
            },
          },
        },
        invalidModelResponse: {
          request: [
            { type: 'text', content: 'Hello' },
            { type: 'text', content: ' world.' },
            { type: 'text', content: '<filter>{test: ' },
            { type: 'text', content: '"pineapple"' },
            { type: 'text', content: '}</filter>' },
            { type: 'error', content: 'Model crashed!' },
          ] as Chunk[],
          errorMessage: 'Model crashed!',
        },
      },
      {
        functionName: 'getAggregationFromUserInput',
        successResponse: {
          request: [
            { type: 'text', content: 'Hello' },
            { type: 'text', content: ' world' },
            {
              type: 'text',
              content: '. This is some non relevant text in the output',
            },
            { type: 'text', content: '<aggregation>[{$count: ' },
            { type: 'text', content: '"pineapple"' },
            { type: 'text', content: '}]</aggregation>' },
          ] as Chunk[],
          response: {
            content: {
              aggregation: {
                pipeline: "[{$count:'pineapple'}]",
              },
            },
          },
        },
        invalidModelResponse: {
          request: [
            { type: 'text', content: 'Hello' },
            { type: 'text', content: ' world.' },
            { type: 'text', content: '<aggregation>[{test: ' },
            { type: 'text', content: '"pineapple"' },
            { type: 'text', content: '}]</aggregation>' },
            { type: 'error', content: 'Model crashed!' },
          ] as Chunk[],
          errorMessage: 'Model crashed!',
        },
      },
    ] as const;

    for (const {
      functionName,
      successResponse,
      invalidModelResponse,
    } of testCases) {
      describe(functionName, function () {
        it('makes a post request with the user input to the endpoint in the environment', async function () {
          const fetchStub = sandbox
            .stub()
            .resolves(streamableFetchMock(successResponse.request));
          global.fetch = fetchStub;

          const input: GenerativeAiInput = {
            userInput: 'test',
            signal: new AbortController().signal,
            connectionId: 'connection-1',
            collectionName: 'jam',
            databaseName: 'peanut',
            schema: { _id: { types: [{ bsonType: 'ObjectId' }] } },
            sampleDocuments: [
              { _id: new ObjectId('642d766b7300158b1f22e972') },
            ],
            requestId: 'abc',
            enableStorage: true,
          };

          const res = await atlasAiService[functionName](input);

          expect(fetchStub).to.have.been.calledOnce;

          const { args } = fetchStub.firstCall;
          const requestHeaders = args[1].headers as Record<string, string>;
          expect(requestHeaders['x-client-request-id']).to.equal(
            input.requestId
          );
          expect(requestHeaders['x-assistant-entrypoint']).to.equal(
            'natural-language-to-mql'
          );
          expect(requestHeaders['x-client-thread-id']).to.be.a('string').that.is
            .not.empty;
          const requestBody = JSON.parse(args[1].body as string);
          const { analytics_id, ...restOfMetadata } = requestBody.metadata;
          expect(restOfMetadata).to.deep.equal({
            sensitive_storage: 'true',
          });
          expect(analytics_id).to.be.a('string').that.is.not.empty;
          expect(requestBody.store, 'store is always false').to.be.false;
          expect(requestBody.instructions).to.be.a('string');
          expect(requestBody.input).to.be.an('array');

          const { role, content } = requestBody.input[0];
          expect(role).to.equal('user');
          expect(content[0].text).to.include(
            `Database name: "${input.databaseName}"`
          );
          expect(content[0].text).to.include(
            `Collection name: "${input.collectionName}"`
          );
          expect(content[0].text).to.include(
            `_id: 'ObjectId`,
            'includes schema information in the prompt'
          );
          expect(res).to.deep.eq(successResponse.response);
        });

        describe('with enableAiAssistantSdk enabled', function () {
          beforeEach(async function () {
            await preferences.savePreferences({
              enableAiAssistantSdk: true,
            });
          });

          it('makes a post request through the assistant-sdk client', async function () {
            const fetchStub = sandbox
              .stub()
              .resolves(streamableFetchMock(successResponse.request));
            global.fetch = fetchStub;

            const input: GenerativeAiInput = {
              userInput: 'test',
              signal: new AbortController().signal,
              connectionId: 'connection-1',
              collectionName: 'jam',
              databaseName: 'peanut',
              schema: { _id: { types: [{ bsonType: 'ObjectId' }] } },
              sampleDocuments: [
                { _id: new ObjectId('642d766b7300158b1f22e972') },
              ],
              requestId: 'abc',
              enableStorage: true,
            };

            const res = await atlasAiService[functionName](input);

            expect(fetchStub).to.have.been.calledOnce;

            const { args } = fetchStub.firstCall;
            const requestHeaders = args[1].headers as Record<string, string>;
            // Generated by createAssistant itself; Compass's own requestId
            // metadata can no longer be forwarded as this header's value.
            expect(requestHeaders['x-client-request-id']).to.be.a('string').that
              .is.not.empty;
            expect(requestHeaders['x-assistant-entrypoint']).to.equal(
              'natural-language-to-mql'
            );
            expect(requestHeaders['x-client-thread-id']).to.be.a('string').that
              .is.not.empty;
            const requestBody = JSON.parse(args[1].body as string);
            // `surface`/`trace` are added by createAssistantClient/createAssistant
            // themselves, alongside the sensitive_storage/analytics_id Compass sets.
            expect(requestBody.metadata.sensitive_storage).to.equal('true');
            expect(requestBody.metadata.analytics_id).to.be.a('string').that.is
              .not.empty;
            expect(requestBody.store, 'store is always false').to.be.false;
            expect(requestBody.instructions).to.be.a('string');
            expect(requestBody.input).to.be.an('array');

            const { role, content } = requestBody.input[0];
            expect(role).to.equal('user');
            const text =
              typeof content === 'string' ? content : content[0].text;
            expect(text).to.include(`Database name: "${input.databaseName}"`);
            expect(text).to.include(
              `Collection name: "${input.collectionName}"`
            );
            expect(text).to.include(
              `_id: 'ObjectId`,
              'includes schema information in the prompt'
            );
            expect(res).to.deep.eq(successResponse.response);
          });

          it('caches one Assistant per namespace', async function () {
            const fetchStub = sandbox
              .stub()
              .callsFake(() =>
                Promise.resolve(streamableFetchMock(successResponse.request))
              );
            global.fetch = fetchStub;

            const input: GenerativeAiInput = {
              userInput: 'test',
              signal: new AbortController().signal,
              connectionId: 'connection-1',
              collectionName: 'jam',
              databaseName: 'peanut',
              requestId: 'abc',
              enableStorage: true,
            };

            await atlasAiService[functionName](input);
            await atlasAiService[functionName]({
              ...input,
              collectionName: 'other',
            });

            expect(atlasAiService['nlqAssistants'].size).to.equal(2);
          });
        });

        describe('thread id', function () {
          const input: GenerativeAiInput = {
            userInput: 'test',
            connectionId: 'connection-1',
            collectionName: 'jam',
            databaseName: 'peanut',
            requestId: 'abc',
            signal: new AbortController().signal,
            enableStorage: true,
          };

          let clock: Sinon.SinonFakeTimers;
          let fetchStub: Sinon.SinonStub;

          beforeEach(function () {
            clock = sandbox.useFakeTimers({ toFake: ['Date'] });
            fetchStub = sandbox.stub().callsFake(() => {
              return Promise.resolve(
                streamableFetchMock(successResponse.request)
              );
            });
            global.fetch = fetchStub;
          });

          async function sendAndGetThreadId(
            override: Partial<GenerativeAiInput> = {}
          ) {
            fetchStub.resetHistory();
            await atlasAiService[functionName]({ ...input, ...override });
            return fetchStub.firstCall.args[1].headers['x-client-thread-id'];
          }

          it('continues the thread for the same collection', async function () {
            const first = await sendAndGetThreadId();
            const second = await sendAndGetThreadId();
            expect(second).to.equal(first);
          });

          it('uses a different thread for another collection or connection', async function () {
            const first = await sendAndGetThreadId();
            const otherCollection = await sendAndGetThreadId({
              collectionName: 'other',
            });
            const otherConnection = await sendAndGetThreadId({
              connectionId: 'connection-2',
            });
            expect(otherCollection).to.not.equal(first);
            expect(otherConnection).to.not.equal(first);
            expect(otherConnection).to.not.equal(otherCollection);
          });

          it('keeps the thread while prompts are sent within the inactivity timeout', async function () {
            const first = await sendAndGetThreadId();
            clock.tick(THREAD_INACTIVITY_TIMEOUT_MS - 1);
            expect(await sendAndGetThreadId()).to.equal(first);
            // The timeout is measured from the last prompt, not the first.
            clock.tick(THREAD_INACTIVITY_TIMEOUT_MS - 1);
            expect(await sendAndGetThreadId()).to.equal(first);
          });

          // Expired threads are not observable through the request headers (an
          // expired thread is replaced when used again), so these look at the
          // size of the cache to make sure it doesn't grow with unused collections.
          const getCachedThreadCount = () => atlasAiService['nlqThreads'].size;

          it('drops expired threads of collections that are not used again', async function () {
            await sendAndGetThreadId({ collectionName: 'a' });
            await sendAndGetThreadId({ collectionName: 'b' });
            expect(getCachedThreadCount()).to.equal(2);

            clock.tick(THREAD_INACTIVITY_TIMEOUT_MS + 1);
            await sendAndGetThreadId({ collectionName: 'c' });

            expect(getCachedThreadCount()).to.equal(1);
          });

          it('keeps threads that are still active when dropping expired ones', async function () {
            const timeout = THREAD_INACTIVITY_TIMEOUT_MS;
            const threadA = await sendAndGetThreadId({ collectionName: 'a' });
            clock.tick(timeout / 3);
            await sendAndGetThreadId({ collectionName: 'b' });
            clock.tick(timeout / 3);
            await sendAndGetThreadId({ collectionName: 'a' });
            // 'b' has expired by now, 'a' was used again and hasn't
            clock.tick((timeout * 5) / 6);
            await sendAndGetThreadId({ collectionName: 'c' });

            expect(getCachedThreadCount()).to.equal(2);
            expect(await sendAndGetThreadId({ collectionName: 'a' })).to.equal(
              threadA
            );
          });

          it('starts a new thread after the inactivity timeout', async function () {
            const first = await sendAndGetThreadId();
            clock.tick(THREAD_INACTIVITY_TIMEOUT_MS + 1);
            expect(await sendAndGetThreadId()).to.not.equal(first);
          });
        });

        it('should throw an error when the stream contains an error chunk', async function () {
          const fetchStub = sandbox
            .stub()
            .resolves(streamableFetchMock(invalidModelResponse.request));
          global.fetch = fetchStub;

          try {
            await atlasAiService[functionName]({
              userInput: 'test',
              connectionId: 'connection-1',
              collectionName: 'test',
              databaseName: 'peanut',
              requestId: 'abc',
              signal: new AbortController().signal,
              enableStorage: true,
            });
            expect.fail(`Expected ${functionName} to throw`);
          } catch (err) {
            expect((err as Error).message).to.match(
              new RegExp(invalidModelResponse.errorMessage, 'i')
            );
          }
        });
      });
    }
  });
});
