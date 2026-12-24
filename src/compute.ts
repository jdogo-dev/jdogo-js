/**
 * JDogo Compute Mode Module (TypeScript).
 * Implements safe recursive descent parsing and deterministic evaluation
 * of filter and aggregation expressions over structured tabular data.
 * Zero execution of model text (no eval/Function).
 */

import { formatQueryPrompt } from "./ai";

export const COMPUTE_INSTRUCTION =
  "Write a query expression to answer the question: count | count distinct(col) | sum(col) | avg(col) | min(col) | max(col) | [top|bottom] group by col with count|sum(col)|avg(col).\n" +
  "Operators: = != < <= > >= in [..] and or not. is null (null or missing) / is not null / is missing (no such field) / is present (field there, even if null)\n" +
  "min(col) and max(col) also work on text and timestamps. Nested fields: write customer.city.\n" +
  "For lists items[], write items.sku or items.length. Use double quotes for strings.\n" +
  "Examples:\n" +
  "  count where status = \"SHIPPED\"\n" +
  "  count distinct(city)\n" +
  "  group by team with sum(points)\n" +
  "  count where items.length >= 3\n" +
  "Always answer with an expression, even when the schema already shows the number.\n" +
  "Answer with one line: the expression only.";

export const COMPUTE_ROUTING_INSTRUCTION =
  "Write a query expression to answer the question: count | count distinct(col) | sum(col) | avg(col) | min(col) | max(col).\n" +
  "Operators: = != < <= > >= in [..] and or not. is null (null or missing) / is not null / is missing (no such field) / is present (field there, even if null)\n" +
  "min(col) and max(col) also work on text and timestamps. Nested fields: write customer.city.\n" +
  "For lists items[], write items.sku or items.length. Use double quotes for strings.\n" +
  "Examples:\n" +
  "  count where status = \"SHIPPED\"\n" +
  "  count distinct(city)\n" +
  "  count where items.length >= 3\n" +
  "If the question asks to list records, retrieve specific fields, look up an entity, or perform operations not supported by the grammar (such as group-by, percentage/ratios, or row arithmetic like price * qty), answer: NEED_ROWS.\n" +
  "Always answer with an expression when the grammar can express the question, even when the schema already shows the number.\n" +
  "Answer with one line: the expression only, or NEED_ROWS.";

const NEED_ROWS_RE = /\bNEED_ROWS\b/i;

export function isNeedRows(text?: string | null): boolean {
  if (!text || typeof text !== "string") {
    return false;
  }
  return NEED_ROWS_RE.test(text);
}


export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParseError";
  }
}

export class EvalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EvalError";
  }
}

export interface ComputeResult {
  ok: boolean;
  value: any;
  error: string | null;
  matched_rows?: number;
  row_refs?: any[];
  row_refs_capped?: boolean;
}

// ---------------------------------------------------------------------------
// AST
// ---------------------------------------------------------------------------

export type AggName = "count" | "count_distinct" | "sum" | "avg" | "min" | "max" | "median";

export class Agg {
  constructor(public name: AggName, public path?: string[]) {}
}

/**
 * Group rows by a key and score each group with count / sum / avg.
 * limit undefined or 1: the single best group (a tie is an error); limit N > 1: the N best groups, best first
 * (a tie at the cut is an error); rankAll: every group, best first; having: groups whose score passes.
 */
export class GroupBy {
  public name = "group_by";
  public order: "top" | "bottom";
  constructor(public groupPath: string[], public agg: Agg, order: string = "top", public limit?: number,
              public rankAll: boolean = false, public having?: [string, number]) {
    this.order = order.toLowerCase() === "bottom" ? "bottom" : "top";
  }
}

/** ratio(A, B) = A / B; percent(A) = 100 * A / count; percent(A, B) = 100 * A / B. */
export class Ratio {
  public name: "ratio" | "percent";
  constructor(public num: Query, public den: Query | undefined, public percent: boolean) {
    this.name = percent ? "percent" : "ratio";
  }
}

export type Cond = Or | And | Not | Compare | In | IsNull | IsNotNull | IsMissing | IsPresent;

export class Or {
  constructor(public left: Cond, public right: Cond) {}
}

export class And {
  constructor(public left: Cond, public right: Cond) {}
}

export class Not {
  constructor(public inner: Cond) {}
}

export class Compare {
  constructor(public path: string[], public op: string, public value: any) {}
}

export class In {
  constructor(public path: string[], public values: any[]) {}
}

export class IsNull {
  constructor(public path: string[]) {}
}

export class IsNotNull {
  constructor(public path: string[]) {}
}

/** The field is not there at all (a null value is not missing). */
export class IsMissing {
  constructor(public path: string[]) {}
}

/** The field is there, whatever its value (null included). */
export class IsPresent {
  constructor(public path: string[]) {}
}

export class Query {
  constructor(public agg: Agg | GroupBy | Ratio, public cond?: Cond) {}
}

// ---------------------------------------------------------------------------
// Lexer
// ---------------------------------------------------------------------------

export interface Token {
  type: string;
  value: any;
  pos: number;
  /** NUMBER tokens written with a '.', so "2.0" is not a whole number of groups (as in Python and Java). */
  isFloat?: boolean;
  /** NUMBER tokens: the literal as written. */
  text?: string;
}

const KEYWORDS = new Set([
  "count", "sum", "avg", "min", "max",
  "where", "or", "and", "not", "in", "is",
  "null", "true", "false",
  "distinct", "group", "by", "with", "top", "bottom"
]);

export function tokenize(s: string): Token[] {
  const tokens: Token[] = [];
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
    } else if (c === ")") {
      tokens.push({ type: "RPAREN", value: ")", pos: i });
      i++;
    } else if (c === "[") {
      tokens.push({ type: "LBRACKET", value: "[", pos: i });
      i++;
    } else if (c === "]") {
      tokens.push({ type: "RBRACKET", value: "]", pos: i });
      i++;
    } else if (c === ",") {
      tokens.push({ type: "COMMA", value: ",", pos: i });
      i++;
    } else if (c === ".") {
      tokens.push({ type: "DOT", value: ".", pos: i });
      i++;
    } else if (c === "=") {
      tokens.push({ type: "OP", value: "=", pos: i });
      i++;
    } else if (c === "!") {
      if (i + 1 < n && s[i + 1] === "=") {
        tokens.push({ type: "OP", value: "!=", pos: i });
        i += 2;
      } else {
        raiseParse(`Unexpected character '!' at pos ${i}`);
      }
    } else if (c === "<") {
      if (i + 1 < n && s[i + 1] === "=") {
        tokens.push({ type: "OP", value: "<=", pos: i });
        i += 2;
      } else {
        tokens.push({ type: "OP", value: "<", pos: i });
        i++;
      }
    } else if (c === ">") {
      if (i + 1 < n && s[i + 1] === "=") {
        tokens.push({ type: "OP", value: ">=", pos: i });
        i += 2;
      } else {
        tokens.push({ type: "OP", value: ">", pos: i });
        i++;
      }
    } else if (c === '"' || c === "'") {
      const quoteChar = c;
      const start = i;
      i++;
      const chars: string[] = [];
      while (i < n && s[i] !== quoteChar) {
        if (s[i] === "\\" && i + 1 < n) {
          i++;
          chars.push(s[i]);
        } else {
          chars.push(s[i]);
        }
        i++;
      }
      if (i >= n) {
        raiseParse(`Unterminated string literal at pos ${start}`);
      }
      i++;
      tokens.push({ type: "STRING", value: chars.join(""), pos: start });
    } else if (/\d/.test(c) || (c === "-" && i + 1 < n && /\d/.test(s[i + 1]))) {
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
      tokens.push({ type: "NUMBER", value: num, pos: start, isFloat: numStr.includes("."), text: numStr });
    } else if (/[a-zA-Z_]/.test(c)) {
      const start = i;
      while (i < n && /[a-zA-Z0-9_]/.test(s[i])) {
        i++;
      }
      const word = s.slice(start, i);
      const lower = word.toLowerCase();
      if (KEYWORDS.has(lower)) {
        tokens.push({ type: lower.toUpperCase(), value: lower, pos: start });
      } else {
        tokens.push({ type: "IDENT", value: word, pos: start });
      }
    } else {
      raiseParse(`Unexpected character '${c}' at pos ${i}`);
    }
  }

  tokens.push({ type: "EOF", value: "", pos: n });
  return tokens;
}

function raiseParse(msg: string): never {
  throw new ParseError(msg);
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

export class Parser {
  private pos = 0;
  private depth = 0;
  constructor(private tokens: Token[]) {}

  private current(): Token {
    return this.tokens[this.pos];
  }

  private peekType(offset: number = 0): string {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)].type;
  }

  private isWord(tok: Token, word: string): boolean {
    return tok.type === "IDENT" && String(tok.value).toLowerCase() === word;
  }

  /** ratio(A, B) / percent(A[, B]): A and B are aggregates with their own optional 'where'. */
  private parseRatio(): Query {
    const percent = String(this.consume().value).toLowerCase() === "percent";
    this.consume("LPAREN");
    const num = this.parseSimpleQuery();
    let den: Query | undefined;
    if (this.peekType() === "COMMA") {
      this.consume("COMMA");
      den = this.parseSimpleQuery();
    } else if (!percent) {
      raiseParse("ratio needs two aggregates: ratio(A, B)");
    }
    this.consume("RPAREN");
    if (this.peekType() !== "EOF") {
      const t = this.current();
      raiseParse(`Unexpected token ${t.type} after ${percent ? "percent" : "ratio"}(...) at pos ${t.pos}`);
    }
    return new Query(new Ratio(num, den, percent));
  }

  private parseSimpleQuery(): Query {
    const agg = this.parseAgg();
    let cond: Cond | undefined;
    if (this.peekType() === "WHERE") {
      this.consume("WHERE");
      cond = this.parseCond();
    }
    return new Query(agg, cond);
  }

  private parseHaving(): [string, number] | undefined {
    if (!this.isWord(this.current(), "having")) return undefined;
    this.consume();
    const op = this.current();
    if (op.type !== "OP") raiseParse(`having needs a comparison such as '> 10' at pos ${op.pos}`);
    this.consume();
    const num = this.current();
    if (num.type !== "NUMBER") raiseParse(`having compares the group score with a number, at pos ${num.pos}`);
    this.consume();
    return [op.value, num.value];
  }

  private consume(expected?: string): Token {
    const tok = this.current();
    if (expected && tok.type !== expected) {
      raiseParse(`Expected ${expected} but got ${tok.type} at pos ${tok.pos}`);
    }
    this.pos++;
    return tok;
  }

  private consumeIdent(): Token {
    const tok = this.current();
    if (tok.type === "IDENT" || ["GROUP", "BY", "TOP", "BOTTOM", "WITH", "DISTINCT"].includes(tok.type)) {
      this.pos++;
      return tok;
    }
    raiseParse(`Expected identifier but got ${tok.type} at pos ${tok.pos}`);
  }

  public parsePath(): string[] {
    const tok = this.consumeIdent();
    if (this.peekType() === "LBRACKET") {
      this.consume("LBRACKET");
      this.consume("RBRACKET");
    }
    const parts = [tok.value as string];
    while (this.peekType() === "DOT") {
      this.consume("DOT");
      const sub = this.consumeIdent();
      if (this.peekType() === "LBRACKET") {
        this.consume("LBRACKET");
        this.consume("RBRACKET");
      }
      parts.push(sub.value as string);
    }
    return parts;
  }

  public parseValue(): any {
    const tok = this.current();
    if (tok.type === "STRING") {
      this.consume("STRING");
      return tok.value;
    }
    if (tok.type === "NUMBER") {
      this.consume("NUMBER");
      // a whole number past 2^53 stays exact, as a BigInt, so it can match the BigInt values decode returns
      if (!tok.isFloat && !Number.isSafeInteger(tok.value) && /^-?\d+$/.test(tok.text ?? "")) return BigInt(tok.text!);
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

  public parseQuery(): Query {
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
    let limit: number | undefined;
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
    let cond: Cond | undefined;
    let agg: Agg | GroupBy;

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
      if (!having) having = this.parseHaving();
      agg = new GroupBy(groupPath, subAgg, order, limit, rankAll, having);
    } else {
      agg = this.parseAgg();
      if (this.peekType() === "WHERE") {
        this.consume("WHERE");
        cond = this.parseCond();
      }
      if (this.peekType() === "GROUP") {
        this.consume("GROUP");
        this.consume("BY");
        const groupPath = this.parsePath();
        let subAgg: Agg;
        if (this.peekType() === "WITH") {
          this.consume("WITH");
          subAgg = this.parseAgg();
        } else {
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
        if (!having) having = this.parseHaving();
        agg = new GroupBy(groupPath, subAgg, order, limit, rankAll, having);
      } else if (hasOrder || rankAll) {
        raiseParse(`${rankAll ? "rank" : order} only supported with group by`);
      }
    }

    if (this.peekType() !== "EOF") {
      const nextTok = this.current();
      raiseParse(`Unexpected token ${nextTok.type} after query at pos ${nextTok.pos}`);
    }
    return new Query(agg, cond);
  }

  public parseGroupBy(): GroupBy {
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

  public parseAgg(): Agg {
    const tok = this.current();
    if (tok.type === "COUNT") {
      this.consume("COUNT");
      if (this.peekType() === "DISTINCT") {
        this.consume("DISTINCT");
        this.consume("LPAREN");
        const path = this.parsePath();
        this.consume("RPAREN");
        return new Agg("count_distinct", path);
      } else if (this.peekType() === "LPAREN") {
        this.consume("LPAREN");
        if (this.peekType() === "DISTINCT") {
          this.consume("DISTINCT");
          const path = this.parsePath();
          this.consume("RPAREN");
          return new Agg("count_distinct", path);
        } else if (this.peekType() === "RPAREN") {
          this.consume("RPAREN");
          return new Agg("count");
        } else {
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
      const name = (this.consume().value as string).toLowerCase() as AggName;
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

  public parseCond(): Cond {
    let left = this.parseTerm();
    while (this.peekType() === "OR") {
      this.consume("OR");
      const right = this.parseTerm();
      left = new Or(left, right);
    }
    return left;
  }

  public parseTerm(): Cond {
    let left = this.parseFactor();
    while (this.peekType() === "AND") {
      this.consume("AND");
      const right = this.parseFactor();
      left = new And(left, right);
    }
    return left;
  }

  public parseFactor(): Cond {
    if (this.peekType() === "NOT") {
      this.consume("NOT");
      this.depth++;
      if (this.depth > 32) raiseParse("Expression nested too deeply");
      const inner = this.parseFactor();
      this.depth--;
      return new Not(inner);
    }
    if (this.peekType() === "LPAREN") {
      this.consume("LPAREN");
      this.depth++;
      if (this.depth > 32) raiseParse("Expression nested too deeply");
      const inner = this.parseCond();
      this.consume("RPAREN");
      this.depth--;
      return inner;
    }
    return this.parseCompare();
  }

  public parseCompare(): Cond {
    const path = this.parsePath();
    const tok = this.current();
    if (tok.type === "IS") {
      this.consume("IS");
      const nxt = this.current();
      if (nxt.type === "IDENT" && (String(nxt.value).toLowerCase() === "missing" || String(nxt.value).toLowerCase() === "present")) {
        // 'missing' and 'present' are not reserved words; they only mean this after 'is'
        this.consume();
        return String(nxt.value).toLowerCase() === "missing" ? new IsMissing(path) : new IsPresent(path);
      }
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
      const op = this.consume("OP").value as string;
      const val = this.parseValue();
      return new Compare(path, op, val);
    }
    raiseParse(`Expected comparison operator at pos ${tok.pos}`);
  }
}

export function parseExpression(expr: string): Query {
  if (expr.length > 2000) {
    raiseParse("Expression too long");
  }
  const tokens = tokenize(expr);
  const parser = new Parser(tokens);
  return parser.parseQuery();
}

export function isGroupByQuery(expr?: string | null): boolean {
  if (!expr || typeof expr !== "string") {
    return false;
  }
  try {
    const q = parseExpression(expr);
    // Group-by and the other forms not yet validated live (ranked or filtered groups, ratio, percent, median):
    // ask() rejects these unless allowGroupBy is set.
    return q.agg instanceof GroupBy || q.agg instanceof Ratio || q.agg.name === "median";
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Evaluator
// ---------------------------------------------------------------------------

function validatePath(path: string[], rows: any[]): void {
  if (path.length === 0 || rows.length === 0) return;
  let currentLevel: any[] = [...rows];
  for (const curr of path) {
    const nextLevel: any[] = [];
    let found = false;
    for (const obj of currentLevel) {
      if (obj === null || obj === undefined) continue;
      if (typeof obj === "object" && !Array.isArray(obj)) {
        if (curr in obj) {
          found = true;
          nextLevel.push(obj[curr]);
        }
      } else if (Array.isArray(obj)) {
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

function getPathValues(obj: any, path: string[]): any[] {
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
  } else if (Array.isArray(obj)) {
    if (path.length === 1 && (curr.toLowerCase() === "length" || curr.toLowerCase() === "size")) {
      if (obj.length === 0 || typeof obj[0] !== "object" || !(curr in obj[0])) {
        return [obj.length];
      }
    }
    const res: any[] = [];
    for (const item of obj) {
      res.push(...getPathValues(item, path));
    }
    return res;
  }
  throw new EvalError(`Cannot traverse path '${curr}' on non-object ${typeof obj}`);
}

function compareValues(a: any, op: string, b: any): boolean {
  if (a === null || a === undefined || b === null || b === undefined) {
    if (op === "=") return a === b;
    if (op === "!=") return a !== b;
    return false;
  }

  // a whole number past 2^53 arrives as a BigInt (from decode); it compares with numbers by value
  const aIsNum = typeof a === "number" || typeof a === "bigint";
  const bIsNum = typeof b === "number" || typeof b === "bigint";
  if (aIsNum !== bIsNum) {
    throw new EvalError(`Type mismatch: cannot compare ${typeof a} with ${typeof b}`);
  }

  if (typeof a === "boolean" || typeof b === "boolean") {
    if (typeof a !== "boolean" || typeof b !== "boolean") {
      throw new EvalError(`Type mismatch: cannot compare boolean with ${typeof b}`);
    }
    if (op === "=") return a === b;
    if (op === "!=") return a !== b;
    throw new EvalError(`Unsupported operator '${op}' for booleans`);
  }

  if (typeof a === "string" && typeof b === "string") {
    if (op === "=") return a === b;
    if (op === "!=") return a !== b;
    if (op === "<") return a < b;
    if (op === "<=") return a <= b;
    if (op === ">") return a > b;
    if (op === ">=") return a >= b;
  }

  if (aIsNum && bIsNum) {
    // loose equality compares a BigInt with a number by value
    if (op === "=") return typeof a === typeof b ? a === b : a == b;
    if (op === "!=") return typeof a === typeof b ? a !== b : a != b;
    if (op === "<") return a < b;
    if (op === "<=") return a <= b;
    if (op === ">") return a > b;
    if (op === ">=") return a >= b;
  }

  throw new EvalError(`Unsupported comparison between ${typeof a} and ${typeof b}`);
}

/** For each place the path leads to, whether its last field is there (null counts as there). */
export function fieldPresent(obj: any, path: string[]): boolean[] {
  if (path.length === 0) return [true];
  if (Array.isArray(obj)) return obj.flatMap((item) => fieldPresent(item, path));
  if (obj === null || typeof obj !== "object") return [false];
  if (!Object.prototype.hasOwnProperty.call(obj, path[0])) return [false];
  if (path.length === 1) return [true];
  const nxt = obj[path[0]];
  if (nxt === null || nxt === undefined) return [false];
  return fieldPresent(nxt, path.slice(1));
}

/** A leaf name that is not a top-level column but sits under exactly one nested object or list
 *  (`city` for `customer.city`) is completed in place. Anything else is left for validation. */
function resolvePath(path: string[] | undefined, rows: any[]): void {
  if (!path || path.length === 0 || rows.length === 0) return;
  const head = path[0];
  const sample = rows.slice(0, 200).filter((r) => r !== null && typeof r === "object" && !Array.isArray(r));
  if (sample.some((r) => Object.prototype.hasOwnProperty.call(r, head)) || ["length", "size"].includes(head.toLowerCase())) return;
  const parents = new Set<string>();
  for (const r of sample) {
    for (const [k, v] of Object.entries(r)) {
      if (v !== null && typeof v === "object" && !Array.isArray(v) && Object.prototype.hasOwnProperty.call(v, head)) parents.add(k);
      else if (Array.isArray(v) && v.some((i) => i !== null && typeof i === "object" && !Array.isArray(i) &&
          Object.prototype.hasOwnProperty.call(i, head))) parents.add(k);
    }
  }
  if (parents.size === 1) path.unshift([...parents][0]);
}

function resolveQuery(q: any, rows: any[]): void {
  if (q instanceof Query) {
    resolveQuery(q.agg, rows);
    if (q.cond) for (const p of getCondPaths(q.cond)) resolvePath(p, rows);
  } else if (q instanceof Ratio) {
    resolveQuery(q.num, rows);
    if (q.den) resolveQuery(q.den, rows);
  } else if (q instanceof GroupBy) {
    resolvePath(q.groupPath, rows);
    resolveQuery(q.agg, rows);
  } else if (q instanceof Agg) {
    resolvePath(q.path, rows);
  }
}

function getCondPaths(c: Cond): string[][] {
  if (c instanceof Compare || c instanceof In || c instanceof IsNull || c instanceof IsNotNull ||
      c instanceof IsMissing || c instanceof IsPresent) {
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

function flattenAnd(c: Cond): Cond[] {
  if (c instanceof And) {
    return [...flattenAnd(c.left), ...flattenAnd(c.right)];
  }
  return [c];
}

function isItemCond(c: Cond, listName: string): boolean {
  const paths = getCondPaths(c);
  if (paths.length === 0) return false;
  for (const p of paths) {
    if (p[0] !== listName) return false;
    if (p.length < 2) return false;
    if (p.length === 2 && (p[1].toLowerCase() === "length" || p[1].toLowerCase() === "size")) {
      return false;
    }
  }
  return true;
}

export function evalCond(cond: Cond, row: any): boolean {
  if (cond instanceof Or) {
    return evalCond(cond.left, row) || evalCond(cond.right, row);
  }
  if (cond instanceof And) {
    const conjuncts = flattenAnd(cond);
    const handled = new Set<Cond>();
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
            if (!matchedAny) return false;
            itemConds.forEach((ic) => handled.add(ic));
          }
        }
      }
    }
    for (const c of conjuncts) {
      if (!handled.has(c)) {
        if (!evalCond(c, row)) return false;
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
          if (compareValues(v, "=", target)) return true;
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
  if (cond instanceof IsMissing) return !fieldPresent(row, cond.path).some((x) => x);
  if (cond instanceof IsPresent) return fieldPresent(row, cond.path).some((x) => x);
  throw new EvalError("Unknown condition node");
}

export function collectAggregateValues(row: any, aggPath: string[], cond?: Cond): any[] {
  const topKey = aggPath[0];
  if (typeof row === "object" && row !== null && Array.isArray(row[topKey])) {
    const items = row[topKey] as any[];
    const subPath = aggPath.slice(1);
    const res: any[] = [];
    for (const item of items) {
      let itemMatches = true;
      if (cond) {
        try {
          itemMatches = evalCond(cond, { [topKey]: [item] });
        } catch {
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

export const MAX_DATASET_ROWS = 1000000;

export function findIdColumn(data: unknown, idColumn?: string): string | null {
  if (!Array.isArray(data) || data.length === 0 || typeof data[0] !== "object" || data[0] === null) {
    if (idColumn !== undefined && idColumn !== null) {
      throw new Error(`id_column '${idColumn}' not found in data`);
    }
    return null;
  }
  const row0 = data[0] as Record<string, unknown>;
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
      const seen = new Set<string>();
      for (const row of data as Record<string, unknown>[]) {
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

function successRes(value: any, matched_rows: number, row_refs: any[], row_refs_capped: boolean): ComputeResult {
  return { ok: true, value, matched_rows, row_refs, row_refs_capped, error: null };
}

function failRes(error: string): ComputeResult {
  return { ok: false, value: null, matched_rows: 0, row_refs: [], row_refs_capped: false, error };
}

export const ROW_REFS_CAP = 1000;

// A loop, not Math.min(...xs): spreading more than about 125,000 values overflows the call stack.
function minOf<T extends number | bigint>(xs: T[]): T { let m: any = Infinity; for (const x of xs) if (x < m) m = x; return m; }
function maxOf<T extends number | bigint>(xs: T[]): T { let m: any = -Infinity; for (const x of xs) if (x > m) m = x; return m; }

/** A number, or a BigInt: decode returns whole numbers past 2^53 as BigInt so no digit is lost. */
type Num = number | bigint;
const isNumeric = (v: unknown): v is Num => typeof v === "number" || typeof v === "bigint";
/** A BigInt result as a number when a number holds it exactly, otherwise its digits (as sums past 2^53 are). */
function nativeNum(v: Num): number | string {
  if (typeof v === "number") return v;
  const n = Number(v);
  return BigInt(n) === v ? n : v.toString();
}
const numOrder = (a: Num, b: Num) => (a < b ? -1 : a > b ? 1 : 0);
/** The same key for a value whether it came as a number or a BigInt (count distinct). */
const distinctKey = (v: unknown) => (typeof v === "bigint" ? `number:${nativeNum(v)}` : `${typeof v}:${v}`);

/** A finite number as an exact decimal: digits × 10^-scale, read from its shortest round-trip form. */
function scaledDecimal(x: Num): [bigint, number] | null {
  if (typeof x === "bigint") return [x, 0];
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(x));
  if (!m) return null;
  const frac = m[3] ?? "";
  let digits = m[2] + frac;
  let scale = frac.length - Number(m[4] ?? 0);
  if (scale < 0) { digits += "0".repeat(-scale); scale = 0; }
  if (scale > 40) return null; // tiny magnitudes: fall back to floating point
  return [BigInt(m[1] + digits), scale];
}

/** The exact decimal total of finite numbers as digits × 10^-scale, or null when a value is too small to scale. */
function scaledTotal(values: Num[]): [bigint, number] | null {
  const parts: [bigint, number][] = [];
  let scale = 0;
  for (const x of values) {
    const p = scaledDecimal(x);
    if (!p) return null;
    parts.push(p);
    if (p[1] > scale) scale = p[1];
  }
  let total = 0n;
  for (const [d, s] of parts) total += d * 10n ** BigInt(scale - s);
  return [total, scale];
}

function decimalText(total: bigint, scale: number): string {
  const neg = total < 0n;
  let digits = (neg ? -total : total).toString();
  if (scale > 0) {
    digits = digits.padStart(scale + 1, "0");
    digits = `${digits.slice(0, -scale)}.${digits.slice(-scale)}`.replace(/\.?0+$/, "");
  }
  return (neg && digits !== "0" ? "-" : "") + digits;
}

/**
 * Sum without floating-point drift: each value is added as the decimal it prints as, so 0.1 + 0.2 is 0.3 and integer
 * totals past 2^53 stay exact. The result is a number when a number holds it exactly, otherwise its decimal digits
 * as a string (for example "10999999999999989").
 */
export function exactSum(values: Num[]): number | string {
  const scaled = scaledTotal(values);
  if (!scaled) return values.reduce<number>((a, b) => a + Number(b), 0);
  const text = decimalText(scaled[0], scaled[1]);
  const n = Number(text);
  if (!Number.isFinite(n)) return text;
  if (!text.includes(".")) return BigInt(n) === BigInt(text) ? n : text;
  return String(n) === text ? n : text;
}

/** The mean from the exact total, rounded once to the nearest number. */
function exactAvg(values: Num[]): number {
  const scaled = scaledTotal(values);
  if (!scaled) return values.reduce<number>((a, b) => a + Number(b), 0) / values.length;
  const extra = 20;
  const q = (scaled[0] * 10n ** BigInt(extra)) / BigInt(values.length);
  return Number(decimalText(q, scaled[1] + extra));
}

export interface ComputeOptions {
  /** Fill row_refs with the ID (or else index) of up to 1,000 matching rows. Off by default: finding the ID
   *  column costs a pass over the data. */
  withRefs?: boolean;
}

export function runCompute(expr: string, data: any, options: ComputeOptions = {}): ComputeResult {
  const withRefs = !!options.withRefs;
  if (!Array.isArray(data)) {
    if (typeof data === "object" && data !== null) {
      data = [data];
    } else {
      return failRes("Data must be an array of records");
    }
  }

  if (data.length > MAX_DATASET_ROWS) {
    return failRes("Dataset exceeds maximum limit of 1,000,000 rows");
  }

  if (typeof expr !== "string" || expr.length > 2000) {
    return failRes("Expression too long");
  }

  let query: Query;
  try {
    query = parseExpression(expr);
  } catch (e: any) {
    const msg = e.message || String(e);
    if (msg === "Expression too long" || msg === "Expression nested too deeply") {
      return failRes(msg);
    }
    return failRes(`Parse error: ${msg}`);
  }

  resolveQuery(query, data);
  return evaluateQuery(query, data, withRefs);
}

function evaluateRatio(r: Ratio, data: any[], withRefs = false): ComputeResult {
  if (!r.den && !(r.num.agg instanceof Agg && r.num.agg.name === "count")) {
    // percent(A) divides by the row count, which only makes sense when A counts rows
    return failRes(`${r.name} of a ${(r.num.agg as Agg).name ?? "group"} needs a denominator, for example ${r.name}(sum(x) where ..., sum(x))`);
  }
  const num = evaluateQuery(r.num, data, withRefs);
  if (!num.ok) return num;
  let denValue: any = data.length;
  if (r.den) {
    const den = evaluateQuery(r.den, data);
    if (!den.ok) return den;
    denValue = den.value;
  }
  for (const v of [num.value, denValue]) {
    if (typeof v !== "number") return failRes(`${r.name} needs numeric parts, got ${JSON.stringify(v)}`);
  }
  if (denValue === 0) return failRes(`${r.name}: the denominator is 0`);
  const value = (num.value as number) / denValue;
  return successRes(
    r.percent ? value * 100 : value,
    num.matched_rows ?? 0,
    num.row_refs ?? [],
    num.row_refs_capped ?? false
  );
}

function evaluateQuery(query: Query, data: any[], withRefs = false): ComputeResult {
  if (query.agg instanceof Ratio) return evaluateRatio(query.agg, data, withRefs);
  try {
    const aggName = query.agg.name;

    if (data.length === 0) {
      if (aggName === "count" || aggName === "count_distinct" || aggName === "sum") return successRes(0, 0, [], false);
      if (["avg", "min", "max", "median"].includes(aggName)) return successRes(null, 0, [], false);
      if (query.agg instanceof GroupBy) {
        const g = query.agg;
        const many = g.rankAll || g.having !== undefined || (g.limit ?? 1) > 1;
        return successRes(many ? [] : null, 0, [], false);
      }
    }

    const pathsToValidate: string[][] = [];
    if (query.agg instanceof GroupBy) {
      pathsToValidate.push(query.agg.groupPath);
      if (query.agg.agg.path) pathsToValidate.push(query.agg.agg.path);
    } else {
      if (query.agg.path) pathsToValidate.push(query.agg.path);
    }
    if (query.cond) pathsToValidate.push(...getCondPaths(query.cond));
    for (const p of pathsToValidate) {
      validatePath(p, data);
    }

    const cond = query.cond;
    const matchingRows: any[] = cond ? data.filter((row) => evalCond(cond, row)) : data;
    const matchedRows = matchingRows.length;
    const rowRefs: any[] = [];
    if (withRefs) {
      const idCol = findIdColumn(data);
      for (let i = 0; i < data.length && rowRefs.length < ROW_REFS_CAP; i++) {
        const row = data[i];
        if (!cond || evalCond(cond, row)) {
          rowRefs.push(idCol && typeof row === "object" && row !== null && idCol in row ? (row as any)[idCol] : i);
        }
      }
    }
    const rowRefsCapped = withRefs && matchedRows > ROW_REFS_CAP;

    if (aggName === "count") {
      return successRes(matchedRows, matchedRows, rowRefs, rowRefsCapped);
    }

    if (aggName === "count_distinct") {
      const aggPath = (query.agg as Agg).path;
      if (!aggPath) {
        return failRes("count distinct requires column path");
      }
      const uniqueVals = new Set<string>();
      for (const r of matchingRows) {
        const vals = collectAggregateValues(r, aggPath, query.cond);
        for (const v of vals) {
          if (v !== null && v !== undefined) uniqueVals.add(distinctKey(v));
        }
      }
      return successRes(uniqueVals.size, matchedRows, rowRefs, rowRefsCapped);
    }

    if (query.agg instanceof GroupBy) {
      const groups = new Map<any, any[]>();
      for (const r of matchingRows) {
        const gVals = getPathValues(r, query.agg.groupPath);
        for (let gVal of gVals) {
          if (gVal !== null && gVal !== undefined) {
            if (typeof gVal === "bigint") gVal = nativeNum(gVal); // a result must serialize as JSON
            if (!groups.has(gVal)) {
              groups.set(gVal, []);
            }
            groups.get(gVal)!.push(r);
          }
        }
      }

      if (groups.size === 0) {
        return successRes(null, matchedRows, rowRefs, rowRefsCapped);
      }

      const subAggName = query.agg.agg.name;
      const subAggPath = query.agg.agg.path;
      interface GroupScore {
        score: number;
        idx: number;
        key: any;
      }
      const groupScores: GroupScore[] = [];
      let gIdx = 0;

      for (const [gKey, gRows] of groups.entries()) {
        const currIdx = gIdx++;
        let score: number | null = null;
        if (subAggName === "count") {
          score = gRows.length;
        } else {
          const vals: Num[] = [];
          for (const r of gRows) {
            const rowVals = collectAggregateValues(r, subAggPath!, query.cond);
            for (const v of rowVals) {
              if (v !== null && v !== undefined) {
                if (!isNumeric(v)) {
                  return failRes(`Non-numeric value in ${subAggName}: ${v}`);
                }
                vals.push(v);
              }
            }
          }
          if (vals.length === 0) {
            score = subAggName === "sum" ? 0 : null;
          } else if (subAggName === "sum") {
            score = Number(exactSum(vals)); // exact total, rounded once: groups rank by the totals they report
          } else if (subAggName === "avg") {
            score = exactAvg(vals);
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
        if (ordered.length > g.limit && ordered[g.limit - 1].score === ordered[g.limit].score) {
          const cut = ordered[g.limit - 1].score;
          const tied = ordered.filter((x) => x.score === cut).map((x) => String(x.key));
          return failRes(`Tie at position ${g.limit} between groups: ${tied.join(", ")}`);
        }
        return successRes(ordered.slice(0, g.limit).map((x) => x.key), matchedRows, rowRefs, rowRefsCapped);
      }

      if (groupScores.length === 0) {
        return successRes(null, matchedRows, rowRefs, rowRefsCapped);
      }

      if (query.agg.order === "top") {
        groupScores.sort((a, b) => b.score - a.score);
      } else {
        groupScores.sort((a, b) => a.score - b.score);
      }

      const winningScore = groupScores[0].score;
      const tied = groupScores.filter((g) => g.score === winningScore);
      if (tied.length > 1) {
        tied.sort((a, b) => a.idx - b.idx);
        const tiedKeysStr = tied.map((g) => String(g.key)).join(", ");
        return failRes(`Tie between groups: ${tiedKeysStr}`);
      }

      return successRes(groupScores[0].key, matchedRows, rowRefs, rowRefsCapped);
    }

    const aggPath = (query.agg as Agg).path;
    if (!aggPath) {
      return failRes(`Aggregate '${aggName}' requires path`);
    }

    const values: Num[] = [];
    const texts: string[] = [];
    for (const r of matchingRows) {
      const vals = collectAggregateValues(r, aggPath, query.cond);
      for (const v of vals) {
        if (v !== null && v !== undefined) {
          if (typeof v === "string" && (aggName === "min" || aggName === "max")) {
            texts.push(v);   // text and ISO timestamps compare as text
            continue;
          }
          if (!isNumeric(v)) {
            return failRes(`Non-numeric value in ${aggName}: ${v}`);
          }
          values.push(v);
        }
      }
    }
    if (texts.length > 0) {
      if (values.length > 0) return failRes(`Mixed text and numbers in ${aggName}`);
      const pick = texts.reduce((a, b) => (aggName === "min" ? (b < a ? b : a) : (b > a ? b : a)));
      return successRes(pick, matchedRows, rowRefs, rowRefsCapped);
    }

    if (values.some((x) => typeof x === "number" && !Number.isFinite(x))) {
      return failRes(`Value out of range in ${aggName}: a value is not a finite number`);
    }
    if (aggName === "sum") {
      return successRes(exactSum(values), matchedRows, rowRefs, rowRefsCapped);
    }
    if (aggName === "avg") {
      if (values.length === 0) return successRes(null, matchedRows, rowRefs, rowRefsCapped);
      const avgVal = exactAvg(values);
      if (!Number.isFinite(avgVal)) return failRes(`Value out of range in avg: the result is not a finite number`);
      return successRes(avgVal, matchedRows, rowRefs, rowRefsCapped);
    }
    if (aggName === "min") {
      if (values.length === 0) return successRes(null, matchedRows, rowRefs, rowRefsCapped);
      return successRes(nativeNum(minOf(values)), matchedRows, rowRefs, rowRefsCapped);
    }
    if (aggName === "max") {
      if (values.length === 0) return successRes(null, matchedRows, rowRefs, rowRefsCapped);
      return successRes(nativeNum(maxOf(values)), matchedRows, rowRefs, rowRefsCapped);
    }
    if (aggName === "median") {
      if (values.length === 0) return successRes(null, matchedRows, rowRefs, rowRefsCapped);
      const ordered = [...values].sort(numOrder);
      const mid = Math.floor(ordered.length / 2);
      const median = ordered.length % 2 ? nativeNum(ordered[mid]) : Number(ordered[mid - 1]) / 2 + Number(ordered[mid]) / 2;
      return successRes(median, matchedRows, rowRefs, rowRefsCapped);
    }

    return failRes(`Unknown aggregate ${aggName}`);
  } catch (e: any) {
    return failRes(e.message || String(e));
  }
}

// ---------------------------------------------------------------------------
// Schema Card
// ---------------------------------------------------------------------------

const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export function generateSchemaCard(data: any): string {
  if (!Array.isArray(data) || data.length === 0) {
    return "Table: 0 rows\nColumns:";
  }

  const nRows = data.length;
  const lines: string[] = [`Table: ${nRows} rows`, "Columns:"];

  function explore(obj: any, prefix = ""): string[] {
    const paths: string[] = [];
    if (typeof obj === "object" && obj !== null && !Array.isArray(obj)) {
      for (const [k, v] of Object.entries(obj)) {
        const p = prefix ? `${prefix}.${k}` : k;
        if (typeof v === "object" && v !== null && !Array.isArray(v)) {
          paths.push(...explore(v, p));
        } else if (Array.isArray(v)) {
          const listCol = `${p}[]`;
          paths.push(listCol);
          if (v.length > 0 && typeof v[0] === "object" && v[0] !== null) {
            paths.push(...explore(v[0], listCol));
          }
        } else {
          paths.push(p);
        }
      }
    }
    return paths;
  }

  const cols: string[] = [];
  const seen = new Set<string>();
  for (const r of data.slice(0, 50)) {
    for (const p of explore(r)) {
      if (!seen.has(p)) {
        seen.add(p);
        cols.push(p);
      }
    }
  }

  function getSingle(r: any, parts: string[]): any {
    if (r === null || r === undefined || parts.length === 0) return r;
    let curr = parts[0];
    if (curr.endsWith("[]")) curr = curr.slice(0, -2);
    if (typeof r === "object" && !Array.isArray(r)) {
      return getSingle(r[curr], parts.slice(1));
    }
    return null;
  }

  function getVals(r: any, parts: string[]): any[] {
    if (r === null || r === undefined || parts.length === 0) return [];
    const curr = parts[0];
    const rest = parts.slice(1);
    if (curr.endsWith("[]")) {
      const base = curr.slice(0, -2);
      if (typeof r === "object" && !Array.isArray(r)) {
        const v = r[base];
        if (Array.isArray(v)) {
          const res: any[] = [];
          for (const item of v) {
            res.push(...(rest.length > 0 ? getVals(item, rest) : [item]));
          }
          return res;
        }
      }
      return [];
    } else {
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
      const lens: number[] = [];
      let nullCount = 0;
      for (const r of data) {
        const v = getSingle(r, baseParts);
        if (v === null || v === undefined) {
          nullCount++;
        } else if (Array.isArray(v)) {
          lens.push(v.length);
        } else {
          nullCount++;
        }
      }
      const minL = lens.length > 0 ? minOf(lens) : 0;
      const maxL = lens.length > 0 ? maxOf(lens) : 0;
      let typeStr = `list of ${minL}..${maxL}`;
      if (nullCount > 0) {
        typeStr += `, nulls: ${nullCount}`;
      }
      lines.push(`- ${col} (${typeStr})`);
      continue;
    }

    const parts = col.split(".");
    const vals: any[] = [];
    for (const r of data) {
      vals.push(...getVals(r, parts));
    }

    let nullCount = 0;
    let missingCount = 0;
    if (col.includes("[]")) {
      const idx = col.indexOf("[]");
      const listParts = col.slice(0, idx).split(".");
      const subParts = idx + 3 < col.length ? col.slice(idx + 3).split(".") : [];

      for (const r of data) {
        let currObjs: any[] = [r];
        for (const p of listParts) {
          const nextObjs: any[] = [];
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
    } else {
      for (const r of data) {
        if (!fieldPresent(r, parts).some((x) => x)) {
          missingCount++;   // the field is not there at all
          continue;
        }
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
    } else if (nonNullVals.every((v) => typeof v === "boolean")) {
      colType = "boolean";
      const distinct = Array.from(new Set(nonNullVals)).sort();
      desc = `[${distinct.map((v) => (v ? "true" : "false")).join(", ")}]`;
    } else if (nonNullVals.every(isNumeric)) {
      colType = "number";
      const minV = minOf(nonNullVals as Num[]);
      const maxV = maxOf(nonNullVals as Num[]);
      const seenEx = new Set<Num>();
      const examples: string[] = [];
      for (const v of nonNullVals) {
        if (!seenEx.has(v)) {
          seenEx.add(v);
          examples.push(String(v));
          if (examples.length === 3) break;
        }
      }
      desc = `${minV}..${maxV} [e.g. ${examples.join(", ")}]`;
    } else {
      colType = "string";
      const seenEx = new Set<string>();
      const distinct: string[] = [];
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
      } else if (distinct.every((d) => ISO_TS.test(d))) {
        const sortedD = [...distinct].sort();
        desc = `${distinct.length} timestamps, ${sortedD[0]}..${sortedD[sortedD.length - 1]}`;
      } else {
        const examples = distinct.slice(0, 3).map((s) => JSON.stringify(s));
        desc = `${distinct.length} values [e.g. ${examples.join(", ")}]`;
      }
    }
    let typeDesc = colType;
    if (nullCount > 0) typeDesc += `, nulls: ${nullCount}`;
    if (missingCount > 0) typeDesc += `, missing: ${missingCount}`;
    lines.push(`- ${col} (${typeDesc}): ${desc}`);
  }

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Prompt Formatter & Answer Parser
// ---------------------------------------------------------------------------

const ANSWER_FORMAT = /\s*(?:Respond|Reply|Answer) (?:with )?only[^.?!]*[.?!]?\s*$/i;

/** The question without a trailing answer-format sentence ("Respond with only the number."):
 *  the compute prompt asks for an expression, and models obey the last instruction they read. */
export function questionForCompute(question?: string | null): string {
  const q = question ? question.trim() : "";
  const stripped = q.replace(ANSWER_FORMAT, "").trim();
  return stripped || q;
}

export function formatComputePrompt(
  question: string,
  data: any,
  view: "schema" | "full" = "schema"
): string {
  const qStr = questionForCompute(question);
  if (view === "schema") {
    const card = generateSchemaCard(data);
    return `${COMPUTE_INSTRUCTION}\n\nSchema:\n${card}\n\nQuestion: ${qStr}`;
  } else if (view === "full") {
    const fullDataPrompt = formatQueryPrompt("", data, "auto");
    const dataBlock = fullDataPrompt.split("\n\nQuestion:")[0].trim();
    return `${COMPUTE_INSTRUCTION}\n\n${dataBlock}\n\nQuestion: ${qStr}`;
  }
  throw new Error(`Unknown view: ${view}. Expected 'schema' or 'full'.`);
}

export function formatRoutingPrompt(question: string, data: any): string {
  const qStr = questionForCompute(question);
  const card = generateSchemaCard(data);
  return `${COMPUTE_ROUTING_INSTRUCTION}\n\n${card}\n\nQuestion: ${qStr}`;
}

export function parseComputeAnswer(text?: string | null): string | null {
  if (!text) return null;
  if (isNeedRows(text)) return null;

  let cleaned = text.trim();

  // 1. Strip markdown fences
  const fenceM = /```(?:[a-zA-Z0-9_]*\n)?([\s\S]*?)```/.exec(cleaned);
  if (fenceM) {
    cleaned = fenceM[1].trim();
  }

  // 2. Line by line
  for (let line of cleaned.split("\n")) {
    line = line.trim();
    if (!line) continue;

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

    if (!line) continue;

    try {
      parseExpression(line);
      return line;
    } catch {}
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

class NotCheckable extends Error {}

/** A whole number as the decimal it prints as (1e308 is 10^308, not the double's binary value). */
function wholeAsWritten(v: Num): bigint {
  if (typeof v === "bigint") return v;
  if (Number.isSafeInteger(v)) return BigInt(v);
  const [mantissa, exp = "0"] = String(v).split("e");
  const [int, frac = ""] = mantissa.split(".");
  const zeros = Number(exp) - frac.length;
  if (zeros < 0) return BigInt(v); // cannot happen for an integer; keep the binary value
  return BigInt(int + frac + "0".repeat(zeros));
}

const isNum = (v: unknown): v is number => typeof v === "number";
const kind = (v: unknown) => (typeof v === "bigint" ? "number" : typeof v);
// loose equality compares a BigInt with a number by value
const sameValue = (a: unknown, b: unknown) => (typeof a === typeof b ? a === b : isNumeric(a) && isNumeric(b) && a == b);

/** The decimal total of values as written, as digits (0.001 + 1e14 - 1e14 is "0.001"); null if one is too small. */
function decimalTotalAsWritten(nums: Num[]): string | null {
  let total = 0n, scale = 0;
  for (const v of nums) {
    const [mantissa, exp = "0"] = String(v).split("e");
    const [int, frac = ""] = mantissa.split(".");
    let digits = int + frac, s = frac.length - Number(exp);
    if (s < 0) { digits += "0".repeat(-s); s = 0; }
    if (s > 40) return null;
    if (s > scale) { total *= 10n ** BigInt(s - scale); scale = s; }
    total += BigInt(digits) * 10n ** BigInt(scale - s);
  }
  const neg = total < 0n;
  const abs = (neg ? -total : total).toString().padStart(scale + 1, "0");
  const text = scale ? `${abs.slice(0, -scale)}.${abs.slice(-scale)}`.replace(/0+$/, "").replace(/\.$/, "") : abs;
  return (neg && /[1-9]/.test(text) ? "-" : "") + text;
}

function flat(row: any, path: string[] | undefined): any {
  if (!path || path.length !== 1 || row === null || typeof row !== "object" || Array.isArray(row)) {
    throw new NotCheckable("nested path");
  }
  const v = Object.prototype.hasOwnProperty.call(row, path[0]) ? row[path[0]] : null;
  if (v !== null && typeof v === "object") throw new NotCheckable("list or object field");
  return v === undefined ? null : v;
}

const sameKind = (a: unknown, b: unknown) => kind(a) === kind(b);

function holds(c: Cond, row: any): boolean {
  if (c instanceof And) return holds(c.left, row) && holds(c.right, row);
  if (c instanceof Or) return holds(c.left, row) || holds(c.right, row);
  if (c instanceof Not) return !holds(c.inner, row);
  if (c instanceof IsNull) return flat(row, c.path) === null;
  if (c instanceof IsNotNull) return flat(row, c.path) !== null;
  if (c instanceof IsMissing || c instanceof IsPresent) {
    if (c.path.length !== 1 || row === null || typeof row !== "object" || Array.isArray(row)) throw new NotCheckable("nested path");
    const there = Object.prototype.hasOwnProperty.call(row, c.path[0]);
    return c instanceof IsMissing ? !there : there;
  }
  if (c instanceof In) {
    const v = flat(row, c.path);
    if (v === null) return false;
    for (const t of c.values) {
      if (t !== null && !sameKind(v, t)) throw new NotCheckable("mixed types");
      if (sameValue(v, t)) return true;
    }
    return false;
  }
  if (c instanceof Compare) {
    const v = flat(row, c.path), t = c.value;
    if (v === null || t === null || t === undefined) {
      if (c.op === "=") return v === null && (t === null || t === undefined);
      if (c.op === "!=") return !(v === null && (t === null || t === undefined));
      return false;
    }
    if (!sameKind(v, t) || (typeof v === "boolean" && c.op !== "=" && c.op !== "!=")) throw new NotCheckable("mixed types");
    switch (c.op) {
      case "=": return sameValue(v, t);
      case "!=": return !sameValue(v, t);
      case "<": return v < t;
      case "<=": return v <= t;
      case ">": return v > t;
      case ">=": return v >= t;
    }
  }
  throw new NotCheckable("condition");
}

function recompute(q: Query, data: any[]): number | string | null {
  const agg = q.agg;
  if (agg instanceof Ratio) {
    const num = recompute(agg.num, data) as number | null;
    const den = agg.den ? recompute(agg.den, data) as number | null : data.length;
    if (!isNum(num) || !isNum(den) || den === 0) throw new NotCheckable("ratio part is not a number");
    return (num / den) * (agg.percent ? 100 : 1);
  }
  if (!(agg instanceof Agg)) throw new NotCheckable("group-by");
  const cond = q.cond;
  const rows = cond ? data.filter((r) => holds(cond, r)) : data;
  if (agg.name === "count") return rows.length;
  const values = rows.map((r) => flat(r, agg.path)).filter((v) => v !== null);
  if (agg.name === "count_distinct") return new Set(values.map(distinctKey)).size;
  if ((agg.name === "min" || agg.name === "max") && values.length > 0 && values.every((v) => typeof v === "string")) {
    return values.reduce((a, b) => (agg.name === "min" ? (b < a ? b : a) : (b > a ? b : a)));
  }
  if (values.some((v) => !isNumeric(v))) throw new NotCheckable("non-numeric values");
  const nums = values as Num[];
  if (nums.some((v) => typeof v === "number" && !Number.isFinite(v))) throw new NotCheckable("value out of range");
  const total = () => nums.reduce<number>((a, b) => a + Number(b), 0);
  if (agg.name === "sum") {
    // Whole numbers are recounted exactly with BigInt, so a total past 2^53 cannot agree with a rounded one.
    if (nums.every((v) => typeof v === "bigint" || Number.isInteger(v))) {
      const t = nums.reduce<bigint>((a, b) => a + wholeAsWritten(b), 0n);
      const n = Number(t);
      return Number.isFinite(n) && BigInt(n) === t ? n : t.toString();
    }
    return decimalTotalAsWritten(nums) ?? total();
  }
  if (nums.length === 0) return null;
  if (agg.name === "avg") {
    const exact = decimalTotalAsWritten(nums);
    const n = exact === null ? NaN : Number(exact);
    if (Number.isFinite(n)) return n / nums.length;
    return nums.reduce<number>((a, b) => a + Number(b) / nums.length, 0); // divide first: no overflow
  }
  if (agg.name === "min") return nativeNum(nums.reduce((a, b) => (b < a ? b : a)));
  if (agg.name === "max") return nativeNum(nums.reduce((a, b) => (b > a ? b : a)));
  if (agg.name === "median") {
    const s = [...nums].sort(numOrder), m = Math.floor(s.length / 2);
    return s.length % 2 ? nativeNum(s[m]) : (Number(s[m - 1]) + Number(s[m])) / 2;
  }
  throw new NotCheckable(agg.name);
}

function close(a: number | string | null, b: number | string | null): boolean {
  if (a === null || b === null) return a === null && b === null;
  if (typeof a === "string" && typeof b === "string") return a === b;
  if (typeof a === "string" || typeof b === "string") {
    // An exact total given as digits against a number: whole numbers must match exactly, decimals within tolerance.
    const [str, num] = typeof a === "string" ? [a, b as number] : [b as string, a];
    if (/^-?\d+$/.test(str)) return Number.isInteger(num) && BigInt(num) === BigInt(str);
    if (!/^-?\d+(\.\d+)?$/.test(str)) return false;
    a = Number(str); b = num;
  }
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

/** Recomputes expr over data independently of runCompute: "passed", "mismatch: ..." or "not checked: <reason>". */
export function verifyResult(expr: string, data: unknown, value: unknown): string {
  let expected: number | string | null;
  try {
    const rows = Array.isArray(data) ? data : data !== null && typeof data === "object" ? [data] : null;
    if (!rows) return "not checked: data is not a list of records";
    const q = parseExpression(expr);
    resolveQuery(q, rows);
    expected = recompute(q, rows);
  } catch (e) {
    return `not checked: ${e instanceof NotCheckable ? e.message : (e as Error)?.name ?? "error"}`;
  }
  if (typeof value === "bigint") value = nativeNum(value);
  if (value !== null && !isNum(value) && typeof value !== "string") return "not checked: non-numeric result";
  return close(value as number | string | null, expected) ? "passed" : `mismatch: compute=${value}, recount=${expected}`;
}
