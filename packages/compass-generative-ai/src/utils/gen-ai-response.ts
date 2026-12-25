import type { LanguageModel } from 'ai';
import { streamText, toUIMessageStream } from 'ai';
import { getErrorMessage } from '@ai-sdk/provider';
import { AiChatbotInvalidResponseError } from '../chatbot-errors';
import { type AiQueryPrompt } from './gen-ai-prompt';

export async function getAiQueryResponse(
  model: LanguageModel,
  message: AiQueryPrompt,
  abortSignal: AbortSignal,
  threadId: string,
  tab: 'documents' | 'schema' | 'aggregation'
): Promise<string> {
  const { instructions, requestId, analyticsId, sensitiveStorage } =
    message.metadata;
  const result = streamText({
    model,
    messages: [{ role: 'user', content: message.prompt }],
    providerOptions: {
      openai: {
        instructions,
        metadata: {
          analytics_id: analyticsId,
          sensitive_storage: sensitiveStorage,
          tab,
        },
        store: false,
      },
    },
    headers: {
      'X-Client-Request-Id': requestId,
      'X-Assistant-Entrypoint': 'natural-language-to-mql',
      'X-Client-Thread-Id': threadId,
    },
    abortSignal,
  });
  const response = toUIMessageStream({
    stream: result.stream,
    onError: getErrorMessage,
  });
  const chunks: string[] = [];
  for await (const value of response) {
    if (value.type === 'text-delta') {
      chunks.push(value.delta);
    }
    if (value.type === 'error') {
      throw new AiChatbotInvalidResponseError(value.errorText);
    }
  }
  return chunks.join('');
}
