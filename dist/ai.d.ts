/**
 * JDogo AI Prompt & Context Integration Module (TypeScript).
 * Provides zero-shot system prompts, tool call wrappers, and LLM context utilities.
 */
export declare const STANDARD_JDOGO_SYSTEM_PROMPT = "# FORMAT SPECIFICATION: JDOGO 2.1\nTo maximize bandwidth and token efficiency, structured data is communicated using the JDogo serialization format.\n- Tabular collections begin with an '@' header row naming column keys: @col1,col2,col3\n- Subsequent data rows provide comma-separated values: val1,val2,val3\n- Affixes: col^prefix or col$suffix denote shared text prepended or appended to column values.\n- Constants: col=value denotes a constant column omitted from individual rows.\n- Complex nested objects or lists use bracketed sub-tuples (a,b) or [sub1;sub2].\n- Null values are represented as ~.\nWhen responding with structured tabular datasets, emit strictly formatted JDogo without markdown fences unless specifically requested.";
export declare function getSystemPromptHeader(): string;
export declare function wrapToolOutput(data: unknown, maxTokens?: number, mode?: "compact" | "auto" | "legible" | "doc" | "typed" | "v1", includeInstruction?: boolean): string;
export declare function compressContext(contextItems: unknown[], mode?: "compact" | "auto" | "legible" | "doc" | "typed" | "v1"): string;
export declare function isCountQuestion(q: string): boolean;
export declare function ground(q: string, idCol: string): string;
export declare function parseGroundedAnswer(text: string): {
    count: number | null;
    ids: string[];
    consistent: boolean;
};
export interface QueryPromptOptions {
    mode?: "compact" | "auto" | "legible" | "doc" | "typed" | "v1";
    grounded?: boolean;
    idColumn?: string;
    groundMaxRows?: number;
    plainCsv?: boolean;
}
export declare function formatQueryPrompt(question: string, data: unknown, optionsOrMode?: QueryPromptOptions | "compact" | "auto" | "legible" | "doc" | "typed" | "v1", legacyGrounded?: boolean): string;
import { formatComputePrompt, formatRoutingPrompt, parseComputeAnswer, runCompute, generateSchemaCard, ComputeResult, COMPUTE_INSTRUCTION, COMPUTE_ROUTING_INSTRUCTION, isNeedRows, isGroupByQuery } from "./compute";
export { formatComputePrompt, formatRoutingPrompt, parseComputeAnswer, runCompute, generateSchemaCard, ComputeResult, COMPUTE_INSTRUCTION, COMPUTE_ROUTING_INSTRUCTION, isNeedRows, isGroupByQuery };
export interface AskTokens {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    [key: string]: number | undefined;
}
export interface AskResult {
    answer: any;
    route: "compute" | "rows";
    expression: string | null;
    tokens: AskTokens | null;
    fallbackUsed: boolean;
    fallbackReason: "need_rows" | "unparseable" | "execution_error" | "group_by_disabled" | null;
    rawReply: string | null;
    rowRefs?: any[] | null;
    check?: string | null;
    matchedRows?: number | null;
}
export type AskLlmCallable = (prompt: string) => Promise<any> | any;
export declare function ask(question: string, data: unknown, llm: AskLlmCallable, options?: {
    fallbackEnabled?: boolean;
    mode?: "compact" | "auto" | "legible" | "doc" | "typed";
    grounded?: boolean;
    allowGroupBy?: boolean;
}): Promise<AskResult>;
