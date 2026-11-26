/**
 * Streaming decoder for the older 1.x compact format ('|'-separated rows).
 * For the JDogo document format (docEncode / DocStreamWriter output) use DocStreamReader.
 * Compatible with Vercel AI SDK, Node.js Readable streams, and Fetch ReadableStream.
 */
export declare class StreamingJDogoDecoder {
    private buffer;
    private headers;
    private onRowCallback?;
    constructor(options?: {
        onRow?: (row: Record<string, unknown>) => void;
    });
    /**
     * Feed a chunk of raw text from the streaming response.
     * Returns an array of zero or more fully parsed record objects that completed in this chunk.
     */
    feed(chunk: string): Record<string, unknown>[];
    /**
     * Signals the end of the input stream, processing any remaining buffered line.
     */
    end(): Record<string, unknown>[];
    /**
     * Async generator that consumes an async iterable of string chunks and yields parsed objects.
     */
    static decodeStream(source: AsyncIterable<string>): AsyncGenerator<Record<string, unknown>>;
    private processLine;
}
