import { expect } from 'chai';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';
import { getAiQueryResponse } from './gen-ai-response';
import type { AiQueryPrompt } from './gen-ai-prompt';

const prompt: AiQueryPrompt = {
  prompt: 'find all documents',
  metadata: {
    instructions: 'instructions',
    analyticsId: 'analytics-id',
    requestId: 'request-id',
    sensitiveStorage: 'true',
  },
};

describe('getAiQueryResponse', function () {
  it('sends the tab and thread id with the request', async function () {
    let captured: any;
    const chunks: LanguageModelV3StreamPart[] = [
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: 'ok' },
      { type: 'text-end', id: '1' },
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
      },
    ];
    const model = new MockLanguageModelV3({
      doStream: (options) => {
        captured = options;
        return Promise.resolve({
          stream: simulateReadableStream({
            chunks,
          }),
        });
      },
    });

    const response = await getAiQueryResponse(
      model,
      prompt,
      new AbortController().signal,
      'thread-id',
      'documents'
    );

    expect(response).to.equal('ok');
    expect(captured.providerOptions).to.deep.equal({
      openai: {
        instructions: 'instructions',
        metadata: {
          analytics_id: 'analytics-id',
          sensitive_storage: 'true',
          tab: 'documents',
        },
        store: false,
      },
    });
    expect(captured.headers['X-Client-Thread-Id']).to.equal('thread-id');
  });
});
