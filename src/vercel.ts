import { DocStreamReader } from './doc';

declare const require: any;

// Use global TransformStream if available (browsers, Bun, Deno, modern Node, Edge), fallback to stream/web
const StreamImpl: typeof TransformStream = typeof TransformStream !== 'undefined'
  ? TransformStream
  : (typeof require === 'function' ? require('stream/web').TransformStream : undefined);

/**
 * A TransformStream for the Vercel AI SDK and the Web Streams API: feed it a model's streamed JDogo table
 * (an '@' header, then one row per line) and it emits each row as an object as soon as the row is complete.
 * Rows are read with the same rules as decode(), so decode(wholeText) gives the same rows.
 */
export function createJDogoStreamTransformer<T = Record<string, any>>(): TransformStream<string, T> {
  if (!StreamImpl) {
    throw new Error('TransformStream is not available in the current environment.');
  }
  const reader = new DocStreamReader();

  return new StreamImpl<string, T>({
    transform(chunk, controller) {
      for (const row of reader.feed(chunk)) controller.enqueue(row as T);
    },
    flush(controller) {
      for (const row of reader.end()) controller.enqueue(row as T);
    }
  });
}
