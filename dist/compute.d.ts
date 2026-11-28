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
    matched_rows?: number;
    row_refs?: any[];
    row_refs_capped?: boolean;
}
export type AggName = "count" | "count_distinct" | "sum" | "avg" | "min" | "max" | "median";
export declare class Agg {
    name: AggName;
    path?: string[] | undefined;
    constructor(name: AggName, path?: string[] | undefined);
}
/**
 * Group rows by a key and score each group with count / sum / avg.
 * limit undefined or 1: the single best group (a tie is an error); limit N > 1: the N best groups, best first
 * (a tie at the cut is an error); rankAll: every group, best first; having: groups whose score passes.
 */
export declare class GroupBy {
    groupPath: string[];
    agg: Agg;
    limit?: number | undefined;
    rankAll: boolean;
    having?: [string, number] | undefined;
    name: string;
    order: "top" | "bottom";
    constructor(groupPath: string[], agg: Agg, order?: string, limit?: number | undefined, rankAll?: boolean, having?: [string, number] | undefined);
}
/** ratio(A, B) = A / B; percent(A) = 100 * A / count; percent(A, B) = 100 * A / B. */
export declare class Ratio {
    num: Query;
    den: Query | undefined;
    percent: boolean;
    name: "ratio" | "percent";
    constructor(num: Query, den: Query | undefined, percent: boolean);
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
    agg: Agg | GroupBy | Ratio;
    cond?: Cond | undefined;
    constructor(agg: Agg | GroupBy | Ratio, cond?: Cond | undefined);
}
export interface Token {
    type: string;
    value: any;
    pos: number;
    /** NUMBER tokens written with a '.', so "2.0" is not a whole number of groups (as in Python and Java). */
    isFloat?: boolean;
}
export declare function tokenize(s: string): Token[];
export declare class Parser {
    private tokens;
    private pos;
    private depth;
    constructor(tokens: Token[]);
    private current;
    private peekType;
    private isWord;
    /** ratio(A, B) / percent(A[, B]): A and B are aggregates with their own optional 'where'. */
    private parseRatio;
    private parseSimpleQuery;
    private parseHaving;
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
export declare function evalCond(cond: Cond, row: any): boolean;
export declare function collectAggregateValues(row: any, aggPath: string[], cond?: Cond): any[];
export declare const MAX_DATASET_ROWS = 1000000;
export declare function findIdColumn(data: unknown, idColumn?: string): string | null;
export declare const ROW_REFS_CAP = 1000;
export interface ComputeOptions {
    /** Fill row_refs with the ID (or else index) of up to 1,000 matching rows. Off by default: finding the ID
     *  column costs a pass over the data. */
    withRefs?: boolean;
}
export declare function runCompute(expr: string, data: any, options?: ComputeOptions): ComputeResult;
export declare function generateSchemaCard(data: any): string;
export declare function formatComputePrompt(question: string, data: any, view?: "schema" | "full"): string;
export declare function formatRoutingPrompt(question: string, data: any): string;
export declare function parseComputeAnswer(text?: string | null): string | null;
/** Recomputes expr over data independently of runCompute: "passed", "mismatch: ..." or "not checked: <reason>". */
export declare function verifyResult(expr: string, data: unknown, value: unknown): string;
