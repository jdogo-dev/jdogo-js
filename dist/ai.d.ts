/**
 * JDogo AI Prompt & Context Integration Module (TypeScript).
 * Provides zero-shot system prompts, tool call wrappers, and LLM context utilities.
 */
export declare const STANDARD_JDOGO_SYSTEM_PROMPT = "# FORMAT SPECIFICATION: JDOGO\nTo maximize bandwidth and token efficiency, structured data is communicated using the JDogo serialization format.\n- Tabular collections begin with an '@' header row naming column keys: @col1,col2,col3\n- Subsequent data rows provide values separated by pipe delimiters: val1|val2|val3\n- Complex nested objects or lists use bracketed sub-tuples [key:val,key2:val2] or standard delimiters.\n- Null values are represented as ~ or null.\n- Escapes: literal pipes \\| and newlines \\n.\nWhen responding with structured tabular datasets, emit strictly formatted JDogo without markdown fences unless specifically requested.";
export declare function getSystemPromptHeader(): string;
export declare function wrapToolOutput(data: unknown, maxTokens?: number, mode?: "compact" | "typed"): string;
export declare function compressContext(contextItems: unknown[], mode?: "compact" | "typed"): string;
