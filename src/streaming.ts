/**
 * Streaming decoder for the older 1.x compact format ('|'-separated rows).
 * For the JDogo document format (docEncode / DocStreamWriter output) use DocStreamReader.
 * Compatible with Vercel AI SDK, Node.js Readable streams, and Fetch ReadableStream.
 */

import { splitRespectingEscapes, unescapeValue } from "./compact";

export class StreamingJDogoDecoder {
  private buffer: string = "";
  private headers: string[] | null = null;
  private onRowCallback?: (row: Record<string, unknown>) => void;

  constructor(options?: { onRow?: (row: Record<string, unknown>) => void }) {
    if (options?.onRow) {
      this.onRowCallback = options.onRow;
    }
  }

  /**
   * Feed a chunk of raw text from the streaming response.
   * Returns an array of zero or more fully parsed record objects that completed in this chunk.
   */
  public feed(chunk: string): Record<string, unknown>[] {
    this.buffer += chunk;
    const completedRows: Record<string, unknown>[] = [];

    let newlineIdx: number;
    while ((newlineIdx = this.buffer.indexOf("\n")) !== -1) {
      const line = this.buffer.substring(0, newlineIdx).replace(/\r$/, "").trim();
      this.buffer = this.buffer.substring(newlineIdx + 1);

      if (!line) {
        continue;
      }

      const parsed = this.processLine(line);
      if (parsed) {
        completedRows.push(parsed);
        if (this.onRowCallback) {
          this.onRowCallback(parsed);
        }
      }
    }

    return completedRows;
  }

  /**
   * Signals the end of the input stream, processing any remaining buffered line.
   */
  public end(): Record<string, unknown>[] {
    const completedRows: Record<string, unknown>[] = [];
    const remaining = this.buffer.replace(/\r$/, "").trim();
    this.buffer = "";

    if (remaining) {
      const parsed = this.processLine(remaining);
      if (parsed) {
        completedRows.push(parsed);
        if (this.onRowCallback) {
          this.onRowCallback(parsed);
        }
      }
    }

    return completedRows;
  }

  /**
   * Async generator that consumes an async iterable of string chunks and yields parsed objects.
   */
  public static async *decodeStream(
    source: AsyncIterable<string>
  ): AsyncGenerator<Record<string, unknown>> {
    const decoder = new StreamingJDogoDecoder();
    for await (const chunk of source) {
      const rows = decoder.feed(chunk);
      for (const row of rows) {
        yield row;
      }
    }
    const finalRows = decoder.end();
    for (const row of finalRows) {
      yield row;
    }
  }

  private processLine(line: string): Record<string, unknown> | null {
    if (line.startsWith("@")) {
      // Header row
      this.headers = line
        .substring(1)
        .split(",")
        .map((h) => h.trim());
      return null;
    }

    if (!this.headers) {
      // Line arrived before header or non-tabular line
      return null;
    }

    const tokens = splitRespectingEscapes(line, "|");
    const record: Record<string, unknown> = {};

    for (let i = 0; i < this.headers.length; i++) {
      const key = this.headers[i];
      if (i < tokens.length) {
        record[key] = unescapeValue(tokens[i]);
      } else {
        record[key] = null;
      }
    }

    return record;
  }
}
