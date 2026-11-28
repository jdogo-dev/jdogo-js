export declare const TOOL_FORMAT_NOTE: string;
type ToolFn = (args: any) => unknown | Promise<unknown>;
export type ToolMap = Record<string, ToolFn>;
/** The tool result as text: strings pass through; other values become JDogo, or JSON when that is shorter. */
export declare function compactResult(result: unknown): string;
export declare function openAIToolMessage(toolCallId: string, result: unknown): {
    role: "tool";
    tool_call_id: string;
    content: string;
};
export declare function anthropicToolResult(toolUseId: string, result: unknown, isError?: boolean): {
    type: "tool_result";
    tool_use_id: string;
    content: string;
    is_error?: boolean;
};
/** Runs every tool call in an assistant message; one role "tool" message per call. Errors become content. */
export declare function runOpenAIToolCalls(message: any, tools: ToolMap): Promise<{
    role: "tool";
    tool_call_id: string;
    content: string;
}[]>;
/** Runs every tool_use block; returns the user message that carries the tool_result blocks. */
export declare function runAnthropicToolUses(content: any[], tools: ToolMap): Promise<{
    role: "user";
    content: {
        type: "tool_result";
        tool_use_id: string;
        content: string;
        is_error?: boolean;
    }[];
}>;
export {};
