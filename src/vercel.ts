import { StreamingJDogoDecoder } from './streaming';

declare const require: any;

/**
 * Creates a TransformStream compatible with the Vercel AI SDK and Web Streams API.
 * Converts chunked incoming JDogo LLM text tokens into parsed structured JavaScript objects in real-time.
 */
// Use global TransformStream if available (browsers, Bun, Deno, modern Node, Edge), fallback to stream/web for Node 16/18
const StreamImpl: typeof TransformStream = typeof TransformStream !== 'undefined'
  ? TransformStream
  : (typeof require === 'function' ? require('stream/web').TransformStream : undefined);

export function createJDogoStreamTransformer<T = Record<string, any>>(): TransformStream<string, T> {
  if (!StreamImpl) {
    throw new Error('TransformStream is not available in the current environment.');
  }
  const decoder = new StreamingJDogoDecoder();

  return new StreamImpl<string, T>({
    transform(chunk, controller) {
      const rows = decoder.feed(chunk);
      for (const row of rows) {
        controller.enqueue(row as T);
      }
    },
    flush(controller) {
      const remaining = decoder.end();
      for (const row of remaining) {
        controller.enqueue(row as T);
      }
    }
  });
}
