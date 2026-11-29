"use strict";
/**
 * JDogo Compute Mode Module (TypeScript).
 * Implements safe recursive descent parsing and deterministic evaluation
 * of filter and aggregation expressions over structured tabular data.
 * Zero execution of model text (no eval/Function).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ROW_REFS_CAP = exports.MAX_DATASET_ROWS = exports.Parser = exports.Query = exports.IsNotNull = exports.IsNull = exports.In = exports.Compare = exports.Not = exports.And = exports.Or = exports.Ratio = exports.GroupBy = exports.Agg = exports.EvalError = exports.ParseError = exports.COMPUTE_ROUTING_INSTRUCTION = exports.COMPUTE_INSTRUCTION = void 0;
exports.isNeedRows = isNeedRows;
exports.tokenize = tokenize;
exports.parseExpression = parseExpression;
exports.isGroupByQuery = isGroupByQuery;
exports.evalCond = evalCond;
exports.collectAggregateValues = collectAggregateValues;
exports.findIdColumn = findIdColumn;
exports.runCompute = runCompute;
exports.generateSchemaCard = generateSchemaCard;
exports.formatComputePrompt = formatComputePrompt;
exports.formatRoutingPrompt = formatRoutingPrompt;
exports.parseComputeAnswer = parseComputeAnswer;
exports.verifyResult = verifyResult;
const ai_1 = require("./ai");
exports.COMPUTE_INSTRUCTION = "Write a query expression to answer the question: count | count distinct(col) | sum(col) | avg(col) | min(col) | max(col) | [top|bottom] group by col with count|sum(col)|avg(col).\n" +
    "Operators: = != < <= > >= in [..] is null / is not null and or not\n" +
    "For lists items[], write items.sku or items.length. Use double quotes for strings.\n" +
    "Examples:\n" +
    '  count where status = "SHIPPED"\n' +
    '  count distinct(city)\n' +
    '  group by team with sum(points)\n' +
    '  count where items.length >= 3\n' +
    "Answer with one line: the expression only.";
exports.COMPUTE_ROUTING_INSTRUCTION = "Write a query expression to answer the question: count | count distinct(col) | sum(col) | avg(col) | min(col) | max(col).\n" +
    "Operators: = != < <= > >= in [..] is null / is not null and or not\n" +
    "For lists items[], write items.sku or items.length. Use double quotes for strings.\n" +
    "Examples:\n" +
    '  count where status = "SHIPPED"\n' +
    '  count distinct(city)\n' +
    '  count where items.length >= 3\n' +
    "If the question asks to list records, retrieve specific fields, look up an entity, or perform operations not supported by the grammar (such as group-by, percentage/ratios, or row arithmetic like price * qty), answer: NEED_ROWS.\n" +
    "Answer with one line: the expression only, or NEED_ROWS.";
const NEED_ROWS_RE = /\bNEED_ROWS\b/i;
function isNeedRows(text) {
    if (!text || typeof text !== "string") {
        return false;
    }
    return NEED_ROWS_RE.test(text);
}
class ParseError extends Error {
    constructor(message) {
        super(message);
        this.name = "ParseError";
    }
}
exports.ParseError = ParseError;
class EvalError extends Error {
    constructor(message) {
        super(message);
        this.name = "EvalError";
    }
}
exports.EvalError = EvalError;
class Agg {
    constructor(name, path) {
        this.name = name;
        this.path = path;
    }
}
exports.Agg = Agg;
/**
 * Group rows by a key and score each group with count / sum / avg.
 * limit undefined or 1: the single best group (a tie is an error); limit N > 1: the N best groups, best first
 * (a tie at the cut is an error); rankAll: every group, best first; having: groups whose score passes.
 */
class GroupBy {
    constructor(groupPath, agg, order = "top", limit, rankAll = false, having) {
        this.groupPath = groupPath;
        this.agg = agg;
        this.limit = limit;
        this.rankAll = rankAll;
        this.having = having;
        this.name = "group_by";
        this.order = order.toLowerCase() === "bottom" ? "bottom" : "top";
    }
}
exports.GroupBy = GroupBy;
/** ratio(A, B) = A / B; percent(A) = 100 * A / count; percent(A, B) = 100 * A / B. */
class Ratio {
    constructor(num, den, percent) {
        this.num = num;
        this.den = den;
        this.percent = percent;
        this.name = percent ? "percent" : "ratio";
    }
}
exports.Ratio = Ratio;
class Or {
    constructor(left, right) {
        this.left = left;
        this.right = right;
    }
}
exports.Or = Or;
class And {
    constructor(left, right) {
        this.left = left;
        this.right = right;
    }
}
exports.And = And;
class Not {
    constructor(inner) {
        this.inner = inner;
    }
}
exports.Not = Not;
class Compare {
    constructor(path, op, value) {
        this.path = path;
        this.op = op;
        this.value = value;
    }
}
exports.Compare = Compare;
class In {
    constructor(path, values) {
        this.path = path;
        this.values = values;
    }
}
exports.In = In;
class IsNull {
    constructor(path) {
        this.path = path;
    }
}
exports.IsNull = IsNull;
class IsNotNull {
    constructor(path) {
        this.path = path;
    }
}
exports.IsNotNull = IsNotNull;
class Query {
    constructor(agg, cond) {
        this.agg = agg;
        this.cond = cond;
    }
}
exports.Query = Query;
const KEYWORDS = new Set([
    "count", "sum", "avg", "min", "max",
    "where", "or", "and", "not", "in", "is",
    "null", "true", "false",
    "distinct", "group", "by", "with", "top", "bottom"
]);
function tokenize(s) {
    const tokens = [];
    let i = 0;
    const n = s.length;
    while (i < n) {
        const c = s[i];
        if (/\s/.test(c)) {
            i++;
            continue;
        }
        if (c === "(") {
            tokens.push({ type: "LPAREN", value: "(", pos: i });
            i++;
        }
        else if (c === ")") {
            tokens.push({ type: "RPAREN", value: ")", pos: i });
            i++;
        }
        else if (c === "[") {
            tokens.push({ type: "LBRACKET", value: "[", pos: i });
            i++;
        }
        else if (c === "]") {
            tokens.push({ type: "RBRACKET", value: "]", pos: i });
            i++;
        }
        else if (c === ",") {
            tokens.push({ type: "COMMA", value: ",", pos: i });
            i++;
        }
        else if (c === ".") {
            tokens.push({ type: "DOT", value: ".", pos: i });
            i++;
        }
        else if (c === "=") {
            tokens.push({ type: "OP", value: "=", pos: i });
            i++;
        }
        else if (c === "!") {
            if (i + 1 < n && s[i + 1] === "=") {
                tokens.push({ type: "OP", value: "!=", pos: i });
                i += 2;
            }
            else {
                raiseParse(`Unexpected character '!' at pos ${i}`);
            }
        }
        else if (c === "<") {
            if (i + 1 < n && s[i + 1] === "=") {
                tokens.push({ type: "OP", value: "<=", pos: i });
                i += 2;
            }
            else {
                tokens.push({ type: "OP", value: "<", pos: i });
                i++;
            }
        }
        else if (c === ">") {
            if (i + 1 < n && s[i + 1] === "=") {
                tokens.push({ type: "OP", value: ">=", pos: i });
                i += 2;
            }
            else {
                tokens.push({ type: "OP", value: ">", pos: i });
                i++;
            }
        }
        else if (c === '"' || c === "'") {
            const quoteChar = c;
            const start = i;
            i++;
            const chars = [];
            while (i < n && s[i] !== quoteChar) {
                if (s[i] === "\\" && i + 1 < n) {
                    i++;
                    chars.push(s[i]);
                }
                else {
                    chars.push(s[i]);
                }
                i++;
            }
            if (i >= n) {
                raiseParse(`Unterminated string literal at pos ${start}`);
            }
            i++;
            tokens.push({ type: "STRING", value: chars.join(""), pos: start });
        }
        else if (/\d/.test(c) || (c === "-" && i + 1 < n && /\d/.test(s[i + 1]))) {
            const start = i;
            i++;
            while (i < n && (/[\d.]/.test(s[i]))) {
                i++;
            }
            const numStr = s.slice(start, i);
            const num = Number(numStr);
            if (isNaN(num)) {
                raiseParse(`Invalid number literal '${numStr}' at pos ${start}`);
            }
            tokens.push({ type: "NUMBER", value: num, pos: start, isFloat: numStr.includes(".") });
        }
        else if (/[a-zA-Z_]/.test(c)) {
            const start = i;
            while (i < n && /[a-zA-Z0-9_]/.test(s[i])) {
                i++;
            }
            const word = s.slice(start, i);
            const lower = word.toLowerCase();
            if (KEYWORDS.has(lower)) {
                tokens.push({ type: lower.toUpperCase(), value: lower, pos: start });
            }
            else {
                tokens.push({ type: "IDENT", value: word, pos: start });
            }
        }
        else {
            raiseParse(`Unexpected character '${c}' at pos ${i}`);
        }
    }
    tokens.push({ type: "EOF", value: "", pos: n });
    return tokens;
}
function raiseParse(msg) {
    throw new ParseError(msg);
}
// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------
class Parser {
    constructor(tokens) {
        this.tokens = tokens;
        this.pos = 0;
        this.depth = 0;
    }
    current() {
        return this.tokens[this.pos];
    }
    peekType(offset = 0) {
        return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)].type;
    }
    isWord(tok, word) {
        return tok.type === "IDENT" && String(tok.value).toLowerCase() === word;
    }
    /** ratio(A, B) / percent(A[, B]): A and B are aggregates with their own optional 'where'. */
    parseRatio() {
        const percent = String(this.consume().value).toLowerCase() === "percent";
        this.consume("LPAREN");
        const num = this.parseSimpleQuery();
        let den;
        if (this.peekType() === "COMMA") {
            this.consume("COMMA");
            den = this.parseSimpleQuery();
        }
        else if (!percent) {
            raiseParse("ratio needs two aggregates: ratio(A, B)");
        }
        this.consume("RPAREN");
        if (this.peekType() !== "EOF") {
            const t = this.current();
            raiseParse(`Unexpected token ${t.type} after ${percent ? "percent" : "ratio"}(...) at pos ${t.pos}`);
        }
        return new Query(new Ratio(num, den, percent));
    }
    parseSimpleQuery() {
        const agg = this.parseAgg();
        let cond;
        if (this.peekType() === "WHERE") {
            this.consume("WHERE");
            cond = this.parseCond();
        }
        return new Query(agg, cond);
    }
    parseHaving() {
        if (!this.isWord(this.current(), "having"))
            return undefined;
        this.consume();
        const op = this.current();
        if (op.type !== "OP")
            raiseParse(`having needs a comparison such as '> 10' at pos ${op.pos}`);
        this.consume();
        const num = this.current();
        if (num.type !== "NUMBER")
            raiseParse(`having compares the group score with a number, at pos ${num.pos}`);
        this.consume();
        return [op.value, num.value];
    }
    consume(expected) {
        const tok = this.current();
        if (expected && tok.type !== expected) {
            raiseParse(`Expected ${expected} but got ${tok.type} at pos ${tok.pos}`);
        }
        this.pos++;
        return tok;
    }
    consumeIdent() {
        const tok = this.current();
        if (tok.type === "IDENT" || ["GROUP", "BY", "TOP", "BOTTOM", "WITH", "DISTINCT"].includes(tok.type)) {
            this.pos++;
            return tok;
        }
        raiseParse(`Expected identifier but got ${tok.type} at pos ${tok.pos}`);
    }
    parsePath() {
        const tok = this.consumeIdent();
        if (this.peekType() === "LBRACKET") {
            this.consume("LBRACKET");
            this.consume("RBRACKET");
        }
        const parts = [tok.value];
        while (this.peekType() === "DOT") {
            this.consume("DOT");
            const sub = this.consumeIdent();
            if (this.peekType() === "LBRACKET") {
                this.consume("LBRACKET");
                this.consume("RBRACKET");
            }
            parts.push(sub.value);
        }
        return parts;
    }
    parseValue() {
        const tok = this.current();
        if (tok.type === "STRING") {
            this.consume("STRING");
            return tok.value;
        }
        if (tok.type === "NUMBER") {
            this.consume("NUMBER");
            return tok.value;
        }
        if (tok.type === "TRUE") {
            this.consume("TRUE");
            return true;
        }
        if (tok.type === "FALSE") {
            this.consume("FALSE");
            return false;
        }
        raiseParse(`Expected value literal but got ${tok.type} at pos ${tok.pos}`);
    }
    parseQuery() {
        let tok = this.current();
        // 'ratio', 'percent' and 'rank' are not reserved: they only start a query in these positions.
        if ((this.isWord(tok, "ratio") || this.isWord(tok, "percent")) && this.peekType(1) === "LPAREN") {
            return this.parseRatio();
        }
        let rankAll = false;
        if (this.isWord(tok, "rank") && this.peekType(1) === "GROUP") {
            this.consume();
            rankAll = true;
            tok = this.current();
        }
        let order = "top";
        let hasOrder = false;
        let limit;
        if ((tok.type === "TOP" || tok.type === "BOTTOM") && !rankAll) {
            const orderTok = this.consume();
            order = orderTok.value.toLowerCase();
            hasOrder = true;
            if (this.peekType() === "NUMBER") {
                const numTok = this.consume();
                if (!Number.isInteger(numTok.value) || numTok.value < 1 || numTok.isFloat) {
                    raiseParse(`${order} needs a whole number of groups, got ${numTok.value}`);
                }
                limit = numTok.value;
            }
        }
        const t = this.current();
        let cond;
        let agg;
        if (t.type === "GROUP") {
            this.consume("GROUP");
            this.consume("BY");
            const groupPath = this.parsePath();
            this.consume("WITH");
            const subAgg = this.parseAgg();
            if (!["count", "sum", "avg"].includes(subAgg.name)) {
                raiseParse(`group by only supports count, sum, avg; got ${subAgg.name}`);
            }
            let having = this.parseHaving();
            if (this.peekType() === "WHERE") {
                this.consume("WHERE");
                cond = this.parseCond();
            }
            if (!having)
                having = this.parseHaving();
            agg = new GroupBy(groupPath, subAgg, order, limit, rankAll, having);
        }
        else {
            agg = this.parseAgg();
            if (this.peekType() === "WHERE") {
                this.consume("WHERE");
                cond = this.parseCond();
            }
            if (this.peekType() === "GROUP") {
                this.consume("GROUP");
                this.consume("BY");
                const groupPath = this.parsePath();
                let subAgg;
                if (this.peekType() === "WITH") {
                    this.consume("WITH");
                    subAgg = this.parseAgg();
                }
                else {
                    subAgg = agg;
                }
                if (!["count", "sum", "avg"].includes(subAgg.name)) {
                    raiseParse(`group by only supports count, sum, avg; got ${subAgg.name}`);
                }
                let having = this.parseHaving();
                if (this.peekType() === "WHERE") {
                    this.consume("WHERE");
                    const c2 = this.parseCond();
                    cond = cond ? new And(cond, c2) : c2;
                }
                if (!having)
                    having = this.parseHaving();
                agg = new GroupBy(groupPath, subAgg, order, limit, rankAll, having);
            }
            else if (hasOrder || rankAll) {
                raiseParse(`${rankAll ? "rank" : order} only supported with group by`);
            }
        }
        if (this.peekType() !== "EOF") {
            const nextTok = this.current();
            raiseParse(`Unexpected token ${nextTok.type} after query at pos ${nextTok.pos}`);
        }
        return new Query(agg, cond);
    }
    parseGroupBy() {
        let order = "top";
        if (this.peekType() === "TOP" || this.peekType() === "BOTTOM") {
            order = this.consume().value.toLowerCase();
            if (this.peekType() === "NUMBER") {
                const numTok = this.consume();
                if (numTok.value !== 1) {
                    raiseParse(`group by only supports top/bottom 1; got ${numTok.value}`);
                }
            }
        }
        this.consume("GROUP");
        this.consume("BY");
        const groupPath = this.parsePath();
        this.consume("WITH");
        const subAgg = this.parseAgg();
        if (!["count", "sum", "avg"].includes(subAgg.name)) {
            raiseParse(`group by only supports count, sum, avg; got ${subAgg.name}`);
        }
        return new GroupBy(groupPath, subAgg, order);
    }
    parseAgg() {
        const tok = this.current();
        if (tok.type === "COUNT") {
            this.consume("COUNT");
            if (this.peekType() === "DISTINCT") {
                this.consume("DISTINCT");
                this.consume("LPAREN");
                const path = this.parsePath();
                this.consume("RPAREN");
                return new Agg("count_distinct", path);
            }
            else if (this.peekType() === "LPAREN") {
                this.consume("LPAREN");
                if (this.peekType() === "DISTINCT") {
                    this.consume("DISTINCT");
                    const path = this.parsePath();
                    this.consume("RPAREN");
                    return new Agg("count_distinct", path);
                }
                else if (this.peekType() === "RPAREN") {
                    this.consume("RPAREN");
                    return new Agg("count");
                }
                else {
                    const path = this.parsePath();
                    this.consume("RPAREN");
                    return new Agg("count", path);
                }
            }
            return new Agg("count");
        }
        if (this.isWord(tok, "median") && this.peekType(1) === "LPAREN") {
            // 'median' is not a reserved word: it is an aggregate only when followed by '('.
            this.consume();
            this.consume("LPAREN");
            const path = this.parsePath();
            this.consume("RPAREN");
            return new Agg("median", path);
        }
        if (["SUM", "AVG", "MIN", "MAX"].includes(tok.type)) {
            const name = this.consume().value.toLowerCase();
            this.consume("LPAREN");
            if (this.peekType() === "DISTINCT") {
                raiseParse("distinct is only supported with count");
            }
            const path = this.parsePath();
            this.consume("RPAREN");
            return new Agg(name, path);
        }
        raiseParse(`Expected aggregate function at pos ${tok.pos}`);
    }
    parseCond() {
        let left = this.parseTerm();
        while (this.peekType() === "OR") {
            this.consume("OR");
            const right = this.parseTerm();
            left = new Or(left, right);
        }
        return left;
    }
    parseTerm() {
        let left = this.parseFactor();
        while (this.peekType() === "AND") {
            this.consume("AND");
            const right = this.parseFactor();
            left = new And(left, right);
        }
        return left;
    }
    parseFactor() {
        if (this.peekType() === "NOT") {
            this.consume("NOT");
            this.depth++;
            if (this.depth > 32)
                raiseParse("Expression nested too deeply");
            const inner = this.parseFactor();
            this.depth--;
            return new Not(inner);
        }
        if (this.peekType() === "LPAREN") {
            this.consume("LPAREN");
            this.depth++;
            if (this.depth > 32)
                raiseParse("Expression nested too deeply");
            const inner = this.parseCond();
            this.consume("RPAREN");
            this.depth--;
            return inner;
        }
        return this.parseCompare();
    }
    parseCompare() {
        const path = this.parsePath();
        const tok = this.current();
        if (tok.type === "IS") {
            this.consume("IS");
            if (this.peekType() === "NOT") {
                this.consume("NOT");
                this.consume("NULL");
                return new IsNotNull(path);
            }
            this.consume("NULL");
            return new IsNull(path);
        }
        if (tok.type === "IN") {
            this.consume("IN");
            this.consume("LBRACKET");
            const values = [this.parseValue()];
            while (this.peekType() === "COMMA") {
                this.consume("COMMA");
                values.push(this.parseValue());
            }
            this.consume("RBRACKET");
            return new In(path, values);
        }
        if (tok.type === "OP") {
            const op = this.consume("OP").value;
            const val = this.parseValue();
            return new Compare(path, op, val);
        }
        raiseParse(`Expected comparison operator at pos ${tok.pos}`);
    }
}
exports.Parser = Parser;
function parseExpression(expr) {
    if (expr.length > 2000) {
        raiseParse("Expression too long");
    }
    const tokens = tokenize(expr);
    const parser = new Parser(tokens);
    return parser.parseQuery();
}
function isGroupByQuery(expr) {
    if (!expr || typeof expr !== "string") {
        return false;
    }
    try {
        const q = parseExpression(expr);
        // Group-by and the other forms not yet validated live (ranked or filtered groups, ratio, percent, median):
        // ask() rejects these unless allowGroupBy is set.
        return q.agg instanceof GroupBy || q.agg instanceof Ratio || q.agg.name === "median";
    }
    catch {
        return false;
    }
}
// ---------------------------------------------------------------------------
// Evaluator
// ---------------------------------------------------------------------------
function validatePath(path, rows) {
    if (path.length === 0 || rows.length === 0)
        return;
    let currentLevel = [...rows];
    for (const curr of path) {
        const nextLevel = [];
        let found = false;
        for (const obj of currentLevel) {
            if (obj === null || obj === undefined)
                continue;
            if (typeof obj === "object" && !Array.isArray(obj)) {
                if (curr in obj) {
                    found = true;
                    nextLevel.push(obj[curr]);
                }
            }
            else if (Array.isArray(obj)) {
                if (curr.toLowerCase() === "length" || curr.toLowerCase() === "size") {
                    found = true;
                }
                for (const item of obj) {
                    if (typeof item === "object" && item !== null && !Array.isArray(item) && curr in item) {
                        found = true;
                        nextLevel.push(item[curr]);
                    }
                }
            }
        }
        if (!found) {
            throw new EvalError(`Unknown column '${curr}'`);
        }
        currentLevel = nextLevel;
    }
}
function getPathValues(obj, path) {
    if (obj === null || obj === undefined) {
        return [null];
    }
    if (path.length === 0) {
        return [obj];
    }
    const curr = path[0];
    const rest = path.slice(1);
    if (typeof obj === "object" && !Array.isArray(obj)) {
        if (!(curr in obj)) {
            return [null];
        }
        const val = obj[curr];
        if (rest.length === 0) {
            return [val === undefined ? null : val];
        }
        return getPathValues(val, rest);
    }
    else if (Array.isArray(obj)) {
        if (path.length === 1 && (curr.toLowerCase() === "length" || curr.toLowerCase() === "size")) {
            if (obj.length === 0 || typeof obj[0] !== "object" || !(curr in obj[0])) {
                return [obj.length];
            }
        }
        const res = [];
        for (const item of obj) {
            res.push(...getPathValues(item, path));
        }
        return res;
    }
    throw new EvalError(`Cannot traverse path '${curr}' on non-object ${typeof obj}`);
}
function compareValues(a, op, b) {
    if (a === null || a === undefined || b === null || b === undefined) {
        if (op === "=")
            return a === b;
        if (op === "!=")
            return a !== b;
        return false;
    }
    const aIsNum = typeof a === "number";
    const bIsNum = typeof b === "number";
    if (aIsNum !== bIsNum) {
        throw new EvalError(`Type mismatch: cannot compare ${typeof a} with ${typeof b}`);
    }
    if (typeof a === "boolean" || typeof b === "boolean") {
        if (typeof a !== "boolean" || typeof b !== "boolean") {
            throw new EvalError(`Type mismatch: cannot compare boolean with ${typeof b}`);
        }
        if (op === "=")
            return a === b;
        if (op === "!=")
            return a !== b;
        throw new EvalError(`Unsupported operator '${op}' for booleans`);
    }
    if (typeof a === "string" && typeof b === "string") {
        if (op === "=")
            return a === b;
        if (op === "!=")
            return a !== b;
        if (op === "<")
            return a < b;
        if (op === "<=")
            return a <= b;
        if (op === ">")
            return a > b;
        if (op === ">=")
            return a >= b;
    }
    if (aIsNum && bIsNum) {
        if (op === "=")
            return a === b;
        if (op === "!=")
            return a !== b;
        if (op === "<")
            return a < b;
        if (op === "<=")
            return a <= b;
        if (op === ">")
            return a > b;
        if (op === ">=")
            return a >= b;
    }
    throw new EvalError(`Unsupported comparison between ${typeof a} and ${typeof b}`);
}
function getCondPaths(c) {
    if (c instanceof Compare || c instanceof In || c instanceof IsNull || c instanceof IsNotNull) {
        return [c.path];
    }
    if (c instanceof And || c instanceof Or) {
        return [...getCondPaths(c.left), ...getCondPaths(c.right)];
    }
    if (c instanceof Not) {
        return getCondPaths(c.inner);
    }
    return [];
}
function flattenAnd(c) {
    if (c instanceof And) {
        return [...flattenAnd(c.left), ...flattenAnd(c.right)];
    }
    return [c];
}
function isItemCond(c, listName) {
    const paths = getCondPaths(c);
    if (paths.length === 0)
        return false;
    for (const p of paths) {
        if (p[0] !== listName)
            return false;
        if (p.length < 2)
            return false;
        if (p.length === 2 && (p[1].toLowerCase() === "length" || p[1].toLowerCase() === "size")) {
            return false;
        }
    }
    return true;
}
function evalCond(cond, row) {
    if (cond instanceof Or) {
        return evalCond(cond.left, row) || evalCond(cond.right, row);
    }
    if (cond instanceof And) {
        const conjuncts = flattenAnd(cond);
        const handled = new Set();
        if (typeof row === "object" && row !== null && !Array.isArray(row)) {
            for (const [key, val] of Object.entries(row)) {
                if (Array.isArray(val) && val.length > 0) {
                    const itemConds = conjuncts.filter((c) => isItemCond(c, key));
                    if (itemConds.length > 1) {
                        let matchedAny = false;
                        for (const item of val) {
                            const subEnv = { [key]: [item] };
                            if (itemConds.every((ic) => evalCond(ic, subEnv))) {
                                matchedAny = true;
                                break;
                            }
                        }
                        if (!matchedAny)
                            return false;
                        itemConds.forEach((ic) => handled.add(ic));
                    }
                }
            }
        }
        for (const c of conjuncts) {
            if (!handled.has(c)) {
                if (!evalCond(c, row))
                    return false;
            }
        }
        return true;
    }
    if (cond instanceof Not) {
        return !evalCond(cond.inner, row);
    }
    if (cond instanceof Compare) {
        const vals = getPathValues(row, cond.path);
        return vals.some((v) => compareValues(v, cond.op, cond.value));
    }
    if (cond instanceof In) {
        const vals = getPathValues(row, cond.path);
        for (const v of vals) {
            if (v !== null && v !== undefined) {
                for (const target of cond.values) {
                    if (compareValues(v, "=", target))
                        return true;
                }
            }
        }
        return false;
    }
    if (cond instanceof IsNull) {
        const vals = getPathValues(row, cond.path);
        return vals.some((v) => v === null || v === undefined);
    }
    if (cond instanceof IsNotNull) {
        const vals = getPathValues(row, cond.path);
        return vals.some((v) => v !== null && v !== undefined);
    }
    throw new EvalError("Unknown condition node");
}
function collectAggregateValues(row, aggPath, cond) {
    const topKey = aggPath[0];
    if (typeof row === "object" && row !== null && Array.isArray(row[topKey])) {
        const items = row[topKey];
        const subPath = aggPath.slice(1);
        const res = [];
        for (const item of items) {
            let itemMatches = true;
            if (cond) {
                try {
                    itemMatches = evalCond(cond, { [topKey]: [item] });
                }
                catch {
                    itemMatches = true;
                }
            }
            if (itemMatches) {
                res.push(...getPathValues(item, subPath));
            }
        }
        return res;
    }
    return getPathValues(row, aggPath);
}
exports.MAX_DATASET_ROWS = 1000000;
function findIdColumn(data, idColumn) {
    if (!Array.isArray(data) || data.length === 0 || typeof data[0] !== "object" || data[0] === null) {
        if (idColumn !== undefined && idColumn !== null) {
            throw new Error(`id_column '${idColumn}' not found in data`);
        }
        return null;
    }
    const row0 = data[0];
    const cols = Object.keys(row0);
    if (idColumn !== undefined && idColumn !== null) {
        if (!cols.includes(idColumn)) {
            throw new Error(`id_column '${idColumn}' not found in data`);
        }
        return idColumn;
    }
    for (const c of cols) {
        const cLower = c.toLowerCase();
        if (cLower === "id" || cLower.endsWith("_id") || c.endsWith("Id")) {
            let valid = true;
            const seen = new Set();
            for (const row of data) {
                const v = row[c];
                if (v === null || v === undefined || v === "" || (typeof v === "number" && isNaN(v))) {
                    valid = false;
                    break;
                }
                const s = String(v);
                if (seen.has(s)) {
                    valid = false;
                    break;
                }
                seen.add(s);
            }
            if (valid && seen.size === data.length) {
                return c;
            }
        }
    }
    return null;
}
function successRes(value, matched_rows, row_refs, row_refs_capped) {
    return { ok: true, value, matched_rows, row_refs, row_refs_capped, error: null };
}
function failRes(error) {
    return { ok: false, value: null, matched_rows: 0, row_refs: [], row_refs_capped: false, error };
}
exports.ROW_REFS_CAP = 1000;
function runCompute(expr, data, options = {}) {
    const withRefs = !!options.withRefs;
    if (!Array.isArray(data)) {
        if (typeof data === "object" && data !== null) {
            data = [data];
        }
        else {
            return failRes("Data must be an array of records");
        }
    }
    if (data.length > exports.MAX_DATASET_ROWS) {
        return failRes("Dataset exceeds maximum limit of 1,000,000 rows");
    }
    if (typeof expr !== "string" || expr.length > 2000) {
        return failRes("Expression too long");
    }
    let query;
    try {
        query = parseExpression(expr);
    }
    catch (e) {
        const msg = e.message || String(e);
        if (msg === "Expression too long" || msg === "Expression nested too deeply") {
            return failRes(msg);
        }
        return failRes(`Parse error: ${msg}`);
    }
    return evaluateQuery(query, data, withRefs);
}
function evaluateRatio(r, data, withRefs = false) {
    if (!r.den && !(r.num.agg instanceof Agg && r.num.agg.name === "count")) {
        // percent(A) divides by the row count, which only makes sense when A counts rows
        return failRes(`${r.name} of a ${r.num.agg.name ?? "group"} needs a denominator, for example ${r.name}(sum(x) where ..., sum(x))`);
    }
    const num = evaluateQuery(r.num, data, withRefs);
    if (!num.ok)
        return num;
    let denValue = data.length;
    if (r.den) {
        const den = evaluateQuery(r.den, data);
        if (!den.ok)
            return den;
        denValue = den.value;
    }
    for (const v of [num.value, denValue]) {
        if (typeof v !== "number")
            return failRes(`${r.name} needs numeric parts, got ${JSON.stringify(v)}`);
    }
    if (denValue === 0)
        return failRes(`${r.name}: the denominator is 0`);
    const value = num.value / denValue;
    return successRes(r.percent ? value * 100 : value, num.matched_rows ?? 0, num.row_refs ?? [], num.row_refs_capped ?? false);
}
function evaluateQuery(query, data, withRefs = false) {
    if (query.agg instanceof Ratio)
        return evaluateRatio(query.agg, data, withRefs);
    try {
        const aggName = query.agg.name;
        if (data.length === 0) {
            if (aggName === "count" || aggName === "count_distinct" || aggName === "sum")
                return successRes(0, 0, [], false);
            if (["avg", "min", "max", "median"].includes(aggName))
                return successRes(null, 0, [], false);
            if (query.agg instanceof GroupBy) {
                const g = query.agg;
                const many = g.rankAll || g.having !== undefined || (g.limit ?? 1) > 1;
                return successRes(many ? [] : null, 0, [], false);
            }
        }
        const pathsToValidate = [];
        if (query.agg instanceof GroupBy) {
            pathsToValidate.push(query.agg.groupPath);
            if (query.agg.agg.path)
                pathsToValidate.push(query.agg.agg.path);
        }
        else {
            if (query.agg.path)
                pathsToValidate.push(query.agg.path);
        }
        if (query.cond)
            pathsToValidate.push(...getCondPaths(query.cond));
        for (const p of pathsToValidate) {
            validatePath(p, data);
        }
        const cond = query.cond;
        const matchingRows = cond ? data.filter((row) => evalCond(cond, row)) : data;
        const matchedRows = matchingRows.length;
        const rowRefs = [];
        if (withRefs) {
            const idCol = findIdColumn(data);
            for (let i = 0; i < data.length && rowRefs.length < exports.ROW_REFS_CAP; i++) {
                const row = data[i];
                if (!cond || evalCond(cond, row)) {
                    rowRefs.push(idCol && typeof row === "object" && row !== null && idCol in row ? row[idCol] : i);
                }
            }
        }
        const rowRefsCapped = withRefs && matchedRows > exports.ROW_REFS_CAP;
        if (aggName === "count") {
            return successRes(matchedRows, matchedRows, rowRefs, rowRefsCapped);
        }
        if (aggName === "count_distinct") {
            const aggPath = query.agg.path;
            if (!aggPath) {
                return failRes("count distinct requires column path");
            }
            const uniqueVals = new Set();
            for (const r of matchingRows) {
                const vals = collectAggregateValues(r, aggPath, query.cond);
                for (let v of vals) {
                    if (v !== null && v !== undefined) {
                        const typeStr = typeof v;
                        let normVal = v;
                        if (typeof v === "number" && Number.isInteger(v)) {
                            normVal = Math.trunc(v);
                        }
                        uniqueVals.add(`${typeStr}:${normVal}`);
                    }
                }
            }
            return successRes(uniqueVals.size, matchedRows, rowRefs, rowRefsCapped);
        }
        if (query.agg instanceof GroupBy) {
            const groups = new Map();
            for (const r of matchingRows) {
                const gVals = getPathValues(r, query.agg.groupPath);
                for (const gVal of gVals) {
                    if (gVal !== null && gVal !== undefined) {
                        if (!groups.has(gVal)) {
                            groups.set(gVal, []);
                        }
                        groups.get(gVal).push(r);
                    }
                }
            }
            if (groups.size === 0) {
                return successRes(null, matchedRows, rowRefs, rowRefsCapped);
            }
            const subAggName = query.agg.agg.name;
            const subAggPath = query.agg.agg.path;
            const groupScores = [];
            let gIdx = 0;
            for (const [gKey, gRows] of groups.entries()) {
                const currIdx = gIdx++;
                let score = null;
                if (subAggName === "count") {
                    score = gRows.length;
                }
                else {
                    const vals = [];
                    for (const r of gRows) {
                        const rowVals = collectAggregateValues(r, subAggPath, query.cond);
                        for (const v of rowVals) {
                            if (v !== null && v !== undefined) {
                                if (typeof v !== "number") {
                                    return failRes(`Non-numeric value in ${subAggName}: ${v}`);
                                }
                                vals.push(v);
                            }
                        }
                    }
                    if (vals.length === 0) {
                        score = subAggName === "sum" ? 0 : null;
                    }
                    else if (subAggName === "sum") {
                        score = vals.reduce((acc, x) => acc + x, 0);
                    }
                    else if (subAggName === "avg") {
                        score = vals.reduce((acc, x) => acc + x, 0) / vals.length;
                    }
                }
                if (score !== null) {
                    groupScores.push({ score, idx: currIdx, key: gKey });
                }
            }
            const g = query.agg;
            if (g.having) {
                const [op, bound] = g.having;
                return successRes(groupScores.filter((x) => compareValues(x.score, op, bound)).map((x) => x.key), matchedRows, rowRefs, rowRefsCapped);
            }
            if (g.rankAll) {
                const ordered = [...groupScores].sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
                return successRes(ordered.map((x) => x.key), matchedRows, rowRefs, rowRefsCapped);
            }
            if (g.limit !== undefined && g.limit > 1) {
                const sign = g.order === "top" ? -1 : 1;
                const ordered = [...groupScores].sort((a, b) => (sign * a.score - sign * b.score) || (a.idx - b.idx));
                if (ordered.length > g.limit && Math.abs(ordered[g.limit - 1].score - ordered[g.limit].score) < 1e-9) {
                    const cut = ordered[g.limit - 1].score;
                    const tied = ordered.filter((x) => Math.abs(x.score - cut) < 1e-9).map((x) => String(x.key));
                    return failRes(`Tie at position ${g.limit} between groups: ${tied.join(", ")}`);
                }
                return successRes(ordered.slice(0, g.limit).map((x) => x.key), matchedRows, rowRefs, rowRefsCapped);
            }
            if (groupScores.length === 0) {
                return successRes(null, matchedRows, rowRefs, rowRefsCapped);
            }
            if (query.agg.order === "top") {
                groupScores.sort((a, b) => b.score - a.score);
            }
            else {
                groupScores.sort((a, b) => a.score - b.score);
            }
            const winningScore = groupScores[0].score;
            const tied = groupScores.filter((g) => Math.abs(g.score - winningScore) < 1e-9);
            if (tied.length > 1) {
                tied.sort((a, b) => a.idx - b.idx);
                const tiedKeysStr = tied.map((g) => String(g.key)).join(", ");
                return failRes(`Tie between groups: ${tiedKeysStr}`);
            }
            return successRes(groupScores[0].key, matchedRows, rowRefs, rowRefsCapped);
        }
        const aggPath = query.agg.path;
        if (!aggPath) {
            return failRes(`Aggregate '${aggName}' requires path`);
        }
        const values = [];
        for (const r of matchingRows) {
            const vals = collectAggregateValues(r, aggPath, query.cond);
            for (const v of vals) {
                if (v !== null && v !== undefined) {
                    if (typeof v !== "number") {
                        return failRes(`Non-numeric value in ${aggName}: ${v}`);
                    }
                    values.push(v);
                }
            }
        }
        if (aggName === "sum") {
            const sumVal = values.length > 0 ? values.reduce((acc, x) => acc + x, 0) : 0;
            return successRes(sumVal, matchedRows, rowRefs, rowRefsCapped);
        }
        if (aggName === "avg") {
            if (values.length === 0)
                return successRes(null, matchedRows, rowRefs, rowRefsCapped);
            const avgVal = values.reduce((acc, x) => acc + x, 0) / values.length;
            return successRes(avgVal, matchedRows, rowRefs, rowRefsCapped);
        }
        if (aggName === "min") {
            if (values.length === 0)
                return successRes(null, matchedRows, rowRefs, rowRefsCapped);
            return successRes(Math.min(...values), matchedRows, rowRefs, rowRefsCapped);
        }
        if (aggName === "max") {
            if (values.length === 0)
                return successRes(null, matchedRows, rowRefs, rowRefsCapped);
            return successRes(Math.max(...values), matchedRows, rowRefs, rowRefsCapped);
        }
        if (aggName === "median") {
            if (values.length === 0)
                return successRes(null, matchedRows, rowRefs, rowRefsCapped);
            const ordered = [...values].sort((a, b) => a - b);
            const mid = Math.floor(ordered.length / 2);
            return successRes(ordered.length % 2 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2, matchedRows, rowRefs, rowRefsCapped);
        }
        return failRes(`Unknown aggregate ${aggName}`);
    }
    catch (e) {
        return failRes(e.message || String(e));
    }
}
// ---------------------------------------------------------------------------
// Schema Card
// ---------------------------------------------------------------------------
function generateSchemaCard(data) {
    if (!Array.isArray(data) || data.length === 0) {
        return "Table: 0 rows\nColumns:";
    }
    const nRows = data.length;
    const lines = [`Table: ${nRows} rows`, "Columns:"];
    function explore(obj, prefix = "") {
        const paths = [];
        if (typeof obj === "object" && obj !== null && !Array.isArray(obj)) {
            for (const [k, v] of Object.entries(obj)) {
                const p = prefix ? `${prefix}.${k}` : k;
                if (typeof v === "object" && v !== null && !Array.isArray(v)) {
                    paths.push(...explore(v, p));
                }
                else if (Array.isArray(v)) {
                    const listCol = `${p}[]`;
                    paths.push(listCol);
                    if (v.length > 0 && typeof v[0] === "object" && v[0] !== null) {
                        paths.push(...explore(v[0], listCol));
                    }
                }
                else {
                    paths.push(p);
                }
            }
        }
        return paths;
    }
    const cols = [];
    const seen = new Set();
    for (const r of data.slice(0, 50)) {
        for (const p of explore(r)) {
            if (!seen.has(p)) {
                seen.add(p);
                cols.push(p);
            }
        }
    }
    function getSingle(r, parts) {
        if (r === null || r === undefined || parts.length === 0)
            return r;
        let curr = parts[0];
        if (curr.endsWith("[]"))
            curr = curr.slice(0, -2);
        if (typeof r === "object" && !Array.isArray(r)) {
            return getSingle(r[curr], parts.slice(1));
        }
        return null;
    }
    function getVals(r, parts) {
        if (r === null || r === undefined || parts.length === 0)
            return [];
        const curr = parts[0];
        const rest = parts.slice(1);
        if (curr.endsWith("[]")) {
            const base = curr.slice(0, -2);
            if (typeof r === "object" && !Array.isArray(r)) {
                const v = r[base];
                if (Array.isArray(v)) {
                    const res = [];
                    for (const item of v) {
                        res.push(...(rest.length > 0 ? getVals(item, rest) : [item]));
                    }
                    return res;
                }
            }
            return [];
        }
        else {
            if (typeof r === "object" && !Array.isArray(r)) {
                const val = r[curr];
                if (rest.length === 0) {
                    return val !== null && val !== undefined ? [val] : [];
                }
                return getVals(val, rest);
            }
            return [];
        }
    }
    for (const col of cols) {
        if (col.endsWith("[]")) {
            const baseParts = col.slice(0, -2).split(".");
            const lens = [];
            let nullCount = 0;
            for (const r of data) {
                const v = getSingle(r, baseParts);
                if (v === null || v === undefined) {
                    nullCount++;
                }
                else if (Array.isArray(v)) {
                    lens.push(v.length);
                }
                else {
                    nullCount++;
                }
            }
            const minL = lens.length > 0 ? Math.min(...lens) : 0;
            const maxL = lens.length > 0 ? Math.max(...lens) : 0;
            let typeStr = `list of ${minL}..${maxL}`;
            if (nullCount > 0) {
                typeStr += `, nulls: ${nullCount}`;
            }
            lines.push(`- ${col} (${typeStr})`);
            continue;
        }
        const parts = col.split(".");
        const vals = [];
        for (const r of data) {
            vals.push(...getVals(r, parts));
        }
        let nullCount = 0;
        if (col.includes("[]")) {
            const idx = col.indexOf("[]");
            const listParts = col.slice(0, idx).split(".");
            const subParts = idx + 3 < col.length ? col.slice(idx + 3).split(".") : [];
            for (const r of data) {
                let currObjs = [r];
                for (const p of listParts) {
                    const nextObjs = [];
                    for (const obj of currObjs) {
                        if (typeof obj === "object" && obj !== null && !Array.isArray(obj) && p in obj) {
                            nextObjs.push(obj[p]);
                        }
                    }
                    currObjs = nextObjs;
                }
                for (const obj of currObjs) {
                    if (Array.isArray(obj)) {
                        for (const item of obj) {
                            const itemVals = getVals(item, subParts);
                            if (itemVals.length === 0 || itemVals.some((v) => v === null || v === undefined)) {
                                nullCount++;
                            }
                        }
                    }
                }
            }
        }
        else {
            for (const r of data) {
                const rowVals = getVals(r, parts);
                if (rowVals.length === 0 || rowVals.some((v) => v === null || v === undefined)) {
                    nullCount++;
                }
            }
        }
        const nonNullVals = vals.filter((v) => v !== null && v !== undefined);
        let colType = "string";
        let desc = "";
        if (nonNullVals.length === 0) {
            colType = "null";
            desc = "null [all null]";
        }
        else if (nonNullVals.every((v) => typeof v === "boolean")) {
            colType = "boolean";
            const distinct = Array.from(new Set(nonNullVals)).sort();
            desc = `[${distinct.map((v) => (v ? "true" : "false")).join(", ")}]`;
        }
        else if (nonNullVals.every((v) => typeof v === "number")) {
            colType = "number";
            const minV = Math.min(...nonNullVals);
            const maxV = Math.max(...nonNullVals);
            const seenEx = new Set();
            const examples = [];
            for (const v of nonNullVals) {
                if (!seenEx.has(v)) {
                    seenEx.add(v);
                    examples.push(String(v));
                    if (examples.length === 3)
                        break;
                }
            }
            desc = `${minV}..${maxV} [e.g. ${examples.join(", ")}]`;
        }
        else {
            colType = "string";
            const seenEx = new Set();
            const distinct = [];
            for (const v of nonNullVals) {
                const s = String(v);
                if (!seenEx.has(s)) {
                    seenEx.add(s);
                    distinct.push(s);
                }
            }
            if (distinct.length <= 30) {
                const sortedD = [...distinct].sort();
                desc = `[${sortedD.map((s) => JSON.stringify(s)).join(", ")}]`;
            }
            else {
                const examples = distinct.slice(0, 3).map((s) => JSON.stringify(s));
                desc = `${distinct.length} values [e.g. ${examples.join(", ")}]`;
            }
        }
        const typeDesc = nullCount > 0 ? `${colType}, nulls: ${nullCount}` : colType;
        lines.push(`- ${col} (${typeDesc}): ${desc}`);
    }
    return lines.join("\n");
}
// ---------------------------------------------------------------------------
// Prompt Formatter & Answer Parser
// ---------------------------------------------------------------------------
function formatComputePrompt(question, data, view = "schema") {
    const qStr = question ? question.trim() : "";
    if (view === "schema") {
        const card = generateSchemaCard(data);
        return `${exports.COMPUTE_INSTRUCTION}\n\nSchema:\n${card}\n\nQuestion: ${qStr}`;
    }
    else if (view === "full") {
        const fullDataPrompt = (0, ai_1.formatQueryPrompt)("", data, "auto");
        const dataBlock = fullDataPrompt.split("\n\nQuestion:")[0].trim();
        return `${exports.COMPUTE_INSTRUCTION}\n\n${dataBlock}\n\nQuestion: ${qStr}`;
    }
    throw new Error(`Unknown view: ${view}. Expected 'schema' or 'full'.`);
}
function formatRoutingPrompt(question, data) {
    const qStr = question ? question.trim() : "";
    const card = generateSchemaCard(data);
    return `${exports.COMPUTE_ROUTING_INSTRUCTION}\n\n${card}\n\nQuestion: ${qStr}`;
}
function parseComputeAnswer(text) {
    if (!text)
        return null;
    if (isNeedRows(text))
        return null;
    let cleaned = text.trim();
    // 1. Strip markdown fences
    const fenceM = /```(?:[a-zA-Z0-9_]*\n)?([\s\S]*?)```/.exec(cleaned);
    if (fenceM) {
        cleaned = fenceM[1].trim();
    }
    // 2. Line by line
    for (let line of cleaned.split("\n")) {
        line = line.trim();
        if (!line)
            continue;
        // Strip leading labels
        line = line.replace(/^(?:expression|query|answer|compute)\s*:\s*/i, "").trim();
        // Strip surrounding backticks if present
        if (line.startsWith("`") && line.endsWith("`") && line.length >= 2) {
            line = line.slice(1, -1).trim();
        }
        // Strip trailing period if present
        if (line.endsWith(".")) {
            line = line.slice(0, -1).trim();
        }
        if (line.startsWith("`") && line.endsWith("`") && line.length >= 2) {
            line = line.slice(1, -1).trim();
        }
        if (!line)
            continue;
        try {
            parseExpression(line);
            return line;
        }
        catch { }
    }
    return null;
}
// ---------------------------------------------------------------------------
// Independent check
//
// A second, deliberately simple evaluator. It shares only the parser with runCompute: conditions and
// aggregates are recomputed with plain loops over plain top-level fields. Anything it cannot recompute
// exactly (nested paths, list fields, group-by, values of mixed types) is "not checked", never "passed".
// ---------------------------------------------------------------------------
class NotCheckable extends Error {
}
const isNum = (v) => typeof v === "number";
function flat(row, path) {
    if (!path || path.length !== 1 || row === null || typeof row !== "object" || Array.isArray(row)) {
        throw new NotCheckable("nested path");
    }
    const v = Object.prototype.hasOwnProperty.call(row, path[0]) ? row[path[0]] : null;
    if (v !== null && typeof v === "object")
        throw new NotCheckable("list or object field");
    return v === undefined ? null : v;
}
const sameKind = (a, b) => typeof a === typeof b;
function holds(c, row) {
    if (c instanceof And)
        return holds(c.left, row) && holds(c.right, row);
    if (c instanceof Or)
        return holds(c.left, row) || holds(c.right, row);
    if (c instanceof Not)
        return !holds(c.inner, row);
    if (c instanceof IsNull)
        return flat(row, c.path) === null;
    if (c instanceof IsNotNull)
        return flat(row, c.path) !== null;
    if (c instanceof In) {
        const v = flat(row, c.path);
        if (v === null)
            return false;
        for (const t of c.values) {
            if (t !== null && !sameKind(v, t))
                throw new NotCheckable("mixed types");
            if (v === t)
                return true;
        }
        return false;
    }
    if (c instanceof Compare) {
        const v = flat(row, c.path), t = c.value;
        if (v === null || t === null || t === undefined) {
            if (c.op === "=")
                return v === null && (t === null || t === undefined);
            if (c.op === "!=")
                return !(v === null && (t === null || t === undefined));
            return false;
        }
        if (!sameKind(v, t) || (typeof v === "boolean" && c.op !== "=" && c.op !== "!="))
            throw new NotCheckable("mixed types");
        switch (c.op) {
            case "=": return v === t;
            case "!=": return v !== t;
            case "<": return v < t;
            case "<=": return v <= t;
            case ">": return v > t;
            case ">=": return v >= t;
        }
    }
    throw new NotCheckable("condition");
}
function recompute(q, data) {
    const agg = q.agg;
    if (agg instanceof Ratio) {
        const num = recompute(agg.num, data);
        const den = agg.den ? recompute(agg.den, data) : data.length;
        if (!isNum(num) || !isNum(den) || den === 0)
            throw new NotCheckable("ratio part is not a number");
        return (num / den) * (agg.percent ? 100 : 1);
    }
    if (!(agg instanceof Agg))
        throw new NotCheckable("group-by");
    const cond = q.cond;
    const rows = cond ? data.filter((r) => holds(cond, r)) : data;
    if (agg.name === "count")
        return rows.length;
    const values = rows.map((r) => flat(r, agg.path)).filter((v) => v !== null);
    if (agg.name === "count_distinct")
        return new Set(values.map((v) => `${typeof v}:${v}`)).size;
    if (values.some((v) => !isNum(v)))
        throw new NotCheckable("non-numeric values");
    const nums = values;
    const total = () => nums.reduce((a, b) => a + b, 0);
    if (agg.name === "sum")
        return total();
    if (nums.length === 0)
        return null;
    if (agg.name === "avg")
        return total() / nums.length;
    if (agg.name === "min")
        return nums.reduce((a, b) => (b < a ? b : a));
    if (agg.name === "max")
        return nums.reduce((a, b) => (b > a ? b : a));
    if (agg.name === "median") {
        const s = [...nums].sort((a, b) => a - b), m = Math.floor(s.length / 2);
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }
    throw new NotCheckable(agg.name);
}
function close(a, b) {
    if (a === null || b === null)
        return a === null && b === null;
    return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}
/** Recomputes expr over data independently of runCompute: "passed", "mismatch: ..." or "not checked: <reason>". */
function verifyResult(expr, data, value) {
    let expected;
    try {
        const rows = Array.isArray(data) ? data : data !== null && typeof data === "object" ? [data] : null;
        if (!rows)
            return "not checked: data is not a list of records";
        expected = recompute(parseExpression(expr), rows);
    }
    catch (e) {
        return `not checked: ${e instanceof NotCheckable ? e.message : e?.name ?? "error"}`;
    }
    if (value !== null && !isNum(value))
        return "not checked: non-numeric result";
    return close(value, expected) ? "passed" : `mismatch: compute=${value}, recount=${expected}`;
}
