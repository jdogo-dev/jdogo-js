/**
 * JDogo key-preserving Legible encoder (what JDogo AUTO ships), ported from
 * com.jdogo.core.doc.DocCodec.encodeLegibleKeys so JavaScript callers send the same payload the
 * benchmarks measured.
 *
 * Output is byte-identical to Java for the same data, checked against conformance_encode_vectors.json.
 * JavaScript has one number type, so a whole number is always treated as an integer (Java writes
 * a parsed 5.0 as "5.0" in a few places, e.g. constant columns); the decoded value is the same.
 */
export declare const SPARSE_MIN_COLUMNS = 8;
export declare const SPARSE_MAX_FILL = 0.5;
type Obj = Record<string, unknown>;
/** True for a list of objects whose union of keys is wide (>= 8) and mostly (> 50%) absent per row. */
export declare function isWideSparse(rows: unknown[]): boolean;
/** '@:' + leading columns every row has, then one row per line: those as CSV, the rest as name=value. */
export declare function encodeHybrid(rows: Obj[]): string | null;
/** Key-preserving Legible JDogo (Java DocCodec.encodeLegibleKeys). Columns the question quotes stay verbatim. */
export declare function encodeLegibleKeys(v: unknown, question?: string | null): string;
/** Like encodeLegibleKeys, but wide sparse rows stay one CSV table instead of '@:' hybrid rows. */
export declare function encodeLegibleKeysDense(v: unknown, question?: string | null): string;
/** Plain-language instruction naming only the header features the payload uses (Java JDogoAI.instructionFor). */
export declare function instructionFor(payload: string): string;
/** Canonical prompt layout: [instruction\n\n]Data:\n<payload>\n\nQuestion: <question>. */
export declare function layout(instruction: string, data: string, question: string): string;
/** Data rows of a JDogo table payload (lines after the '@' header), or -1 when it is not a row table. */
export declare function tableRows(data: string): number;
/**
 * Layout AUTO uses for JDogo tables: the data label carries the row count ("Data (60 rows):").
 * On Gemini 2.5 Flash this raised exact counting answers from 20/66 to 29/66 (p = 0.004).
 */
export declare function layoutCounted(instruction: string, data: string, question: string): string;
/** True when payload is a simple CSV table without JDogo features. */
export declare function isPlainTable(payload: string): boolean;
/** Full prompt for one question over data, in the layout JDogo AUTO sends. */
export declare function formatPrompt(data: unknown, question: string, plainCsv?: boolean): string;
export {};
