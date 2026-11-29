# JDogo for TypeScript and JavaScript

[![CI](https://github.com/jdogo-dev/jdogo-js/actions/workflows/ci.yml/badge.svg)](https://github.com/jdogo-dev/jdogo-js/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/jdogo.svg)](https://www.npmjs.com/package/jdogo)
[![Spec](https://img.shields.io/badge/spec-2.1-blue.svg)](https://github.com/jdogo-dev/jdogo-spec)
[![License](https://img.shields.io/badge/license-Apache--2.0-green.svg)](LICENSE)

**JDogo** is a compact, lossless text format for structured data. Sent to a language model, it costs about half the tokens of JSON (−53% on 60 production payloads, measured with o200k), and every value comes back exactly. This is the TypeScript implementation: no runtime dependencies, Node 18+ and browsers, types included.

Website, docs and playground: **[jdogo.dev](https://jdogo.dev)**

## Install

```bash
npm install jdogo
```

## Use

```typescript
import { stringify, parse } from "jdogo";

const orders = Array.from({ length: 6 }, (_, i) => ({
  id: 1001 + i, customer: `Customer ${i % 3}`, status: ["shipped", "pending"][i % 2], total: 20 + 5 * i,
}));

const text = stringify(orders);
parse(text); // exactly the same value back
```

```text
@id+,customer,status,total
1001,Customer 0,shipped,20
1,Customer 1,pending,25
1,Customer 2,shipped,30
...
```

The header names each column once; `id+` stores the step between rows instead of each id. Any JSON is also valid JDogo, so `parse` accepts both.

### Send the cheaper format

```typescript
import { optimize } from "jdogo";

const { text, receipt } = optimize(rows);
// receipt.chosen: "jdogo" or "json", receipt.reason, receipt.savedTokens (after the instruction)
```

`optimize()` counts the instruction a model needs to read JDogo and sends JSON when that is cheaper. Token counts are estimated (within about 15% of o200k); pass `{ countTokens }` to use a real tokenizer.

### Exact answers with `ask()`

```typescript
import { ask } from "jdogo";

const res = await ask("How many orders are pending?", orders, callModel);
res.answer;     // 3
res.expression; // count where status = "pending"
res.rowRefs;    // [1002, 1004, 1006]
res.check;      // "passed": a second, independent evaluator agrees
```

### More

| | |
|---|---|
| Prompts | `formatQueryPrompt`, `instructionFor` |
| Agents | `createJDogoTool`, `providers` (OpenAI and Anthropic tool calls) |
| Web | `jdogoExpressMiddleware`, `jdogoResponse` for Next.js route handlers (`Accept: application/jdogo`) |
| Streaming | `DocStreamReader`, `DocStreamWriter`, `createJDogoStreamTransformer` (Vercel AI SDK) |
| Context sync (experimental) | `context`: snapshots, deltas, signed envelopes |
| CLI | `npx jdogo compact`, `decode`, `cost`, `diff`, `gbnf` |

Full guide: [jdogo.dev/docs](https://jdogo.dev/docs/).

## Compatibility

This package implements **JDogo spec 2.1** ([jdogo-spec](https://github.com/jdogo-dev/jdogo-spec), pinned as the `spec/` submodule). It writes the same bytes as the [Java](https://github.com/jdogo-dev/jdogo-java) and [Python](https://github.com/jdogo-dev/jdogo-python) implementations, checked by the shared fixtures and by the cross-language fuzzing in [jdogo](https://github.com/jdogo-dev/jdogo).

## Development

```bash
git clone --recurse-submodules https://github.com/jdogo-dev/jdogo-js
cd jdogo-js
npm ci && npm run build && npm test
```

Contributions are welcome: see [CONTRIBUTING](https://github.com/jdogo-dev/.github/blob/main/CONTRIBUTING.md). Report security issues privately: see [SECURITY](https://github.com/jdogo-dev/.github/blob/main/SECURITY.md).

## License

[Apache-2.0](LICENSE)
