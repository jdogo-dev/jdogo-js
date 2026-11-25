/**
 * JDogo Compute Mode Module (TypeScript).
 * Implements safe recursive descent parsing and deterministic evaluation
 * of filter and aggregation expressions over structured tabular data.
 * Zero execution of model text (no eval/Function).
 */
export declare const COMPUTE_INSTRUCTION: string;
export declare const COMPUTE_ROUTING_INSTRUCTION: string;
export declare function isNeedRows(text?: string | null): boolean;
export declare class ParseError extends Error {
    constructor(message: string);
}
export declare class EvalError extends Error {
    constructor(message: string);
}
export interface ComputeResult {
    ok: boolean;
    value: any;
    error: string | null;
}
export type AggName = "count" | "count_distinct" | "sum" | "avg" | "min" | "max";
export declare class Agg {
    name: AggName;
    path?: string[] | undefined;
    constructor(name: AggName, path?: string[] | undefined);
}
export declare class GroupBy {
    groupPath: string[];
    agg: Agg;
    name: string;
    order: "top" | "bottom";
    constructor(groupPath: string[], agg: Agg, order?: string);
}
export type Cond = Or | And | Not | Compare | In | IsNull | IsNotNull;
export declare class Or {
    left: Cond;
    right: Cond;
    constructor(left: Cond, right: Cond);
}
export declare class And {
    left: Cond;
    right: Cond;
    constructor(left: Cond, right: Cond);
}
export declare class Not {
    inner: Cond;
    constructor(inner: Cond);
}
export declare class Compare {
    path: string[];
    op: string;
    value: any;
    constructor(path: string[], op: string, value: any);
}
export declare class In {
    path: string[];
    values: any[];
    constructor(path: string[], values: any[]);
}
export declare class IsNull {
    path: string[];
    constructor(path: string[]);
}
export declare class IsNotNull {
    path: string[];
    constructor(path: string[]);
}
export declare class Query {
    agg: Agg | GroupBy;
    cond?: Cond | undefined;
    constructor(agg: Agg | GroupBy, cond?: Cond | undefined);
}
export interface Token {
    type: string;
    value: any;
    pos: number;
}
export declare function tokenize(s: string): Token[];
export declare class Parser {
    private tokens;
    private pos;
    private depth;
    constructor(tokens: Token[]);
    private current;
    private peekType;
    private consume;
    private consumeIdent;
    parsePath(): string[];
    parseValue(): any;
    parseQuery(): Query;
    parseGroupBy(): GroupBy;
    parseAgg(): Agg;
    parseCond(): Cond;
    parseTerm(): Cond;
    parseFactor(): Cond;
    parseCompare(): Cond;
}
export declare function parseExpression(expr: string): Query;
export declare function isGroupByQuery(expr?: string | null): boolean;
export declare function runCompute(expr: string, data: any): ComputeResult;
export declare function generateSchemaCard(data: any): string;
export declare function formatComputePrompt(question: string, data: any, view?: "schema" | "full"): string;
export declare function formatRoutingPrompt(question: string, data: any): string;
export declare function parseComputeAnswer(text?: string | null): string | null;
