/**
 * AI Framework Adapters & Tool Calling Helpers for TypeScript / JavaScript.
 * Compatible with Vercel AI SDK, LangChain.js, LlamaIndex.TS, and generic agentic toolsets.
 */
/** Describes the 2.x document for models that read it (JDOGO_LLM_INSTRUCTION describes the old pipe format). */
export declare const DOC_INSTRUCTION: string;
export interface JDogoToolOptions<TArgs = any, TResult = any> {
    name: string;
    description: string;
    parameters?: any;
    mode?: "doc" | "compact" | "typed" | "schema_card" | "auto" | "v1";
    includeInstruction?: boolean;
    execute: (args: TArgs) => Promise<TResult> | TResult;
}
export interface JDogoTool<TArgs = any> {
    name: string;
    description: string;
    parameters?: any;
    execute: (args: TArgs) => Promise<string>;
}
/**
 * Serializes any row array into a hoisted JDogo Schema Card.
 */
export declare function toSchemaCard(rows: Record<string, any>[]): string;
/**
 * Creates an agent-compatible tool definition where the result of execute() is
 * automatically encoded into ultra-compact JDogo format, reducing prompt context overhead.
 */
export declare function createJDogoTool<TArgs = any, TResult = any>(opts: JDogoToolOptions<TArgs, TResult>): JDogoTool<TArgs>;
/**
 * Compresses an array of retrieved documents or structured records into a compact JDogo string.
 */
export declare function compressDocuments(documents: Array<Record<string, any>>, options?: {
    mode?: "doc" | "compact" | "typed" | "schema_card" | "auto" | "v1";
    includeInstruction?: boolean;
}): string;
