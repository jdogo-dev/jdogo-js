<p align="center"><a href="https://jdogo.dev"><img src="https://jdogo.dev/assets/readme/hero.svg" alt="The same five records cost 121 tokens as JSON, 83 as TOON and 67 as JDogo" width="100%"></a></p>

# JDogo for TypeScript and JavaScript

[![npm](https://img.shields.io/npm/v/jdogo.svg)](https://www.npmjs.com/package/jdogo)
[![Types](https://img.shields.io/badge/types-included-blue.svg)](https://www.npmjs.com/package/jdogo)
[![License](https://img.shields.io/badge/license-Apache--2.0-green.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Docs](https://img.shields.io/badge/docs-jdogo.dev-orange.svg)](https://jdogo.dev/docs/)

JDogo is a compact, lossless text format for structured data, built for language models. It writes your rows as a table, each key once, so a model reads about **half the tokens of JSON**, and `decode()` gives you back **exactly** the value you sent: same types, same numbers, same keys.

```typescript
import { encode, decode } from "jdogo";

const text = encode(rows);   // send this to the model
decode(text);                // every value back, exactly
```

No runtime dependencies. Node 18 and newer, browsers and bundlers, type definitions included. **[Try it on your own data in the playground →](https://jdogo.dev/playground)**

## Why JDogo

| | Measured |
|---|---|
| **Fewer tokens** | −53% prompt tokens against JSON, −30% against TOON 4.4, on 60 production payloads (o200k) |
| **Smaller on the wire** | 66% fewer bytes than minified JSON on 200 test payloads, 31% fewer after gzip and 21% smaller than Avro after gzip, with no schema to share |
| **Lossless** | 200 of 200 round trips exact, including 50-digit decimals and 200-bit integers |
| **Same accuracy, lower cost** | Five current models answered 74 table questions about as well from JDogo as from JSON (364 vs 369 of 370, not a significant difference), with 40% fewer input tokens |
| **Exact answers** | 250 of 250 counting questions right with `ask()` on five current models, against 222 when the model reads the rows itself |
| **Safe to adopt** | Any JSON is valid JDogo, so `parse` and every other reader accept both and you can switch one service at a time |

<img src="https://jdogo.dev/assets/readme/tokens.svg" alt="Prompt tokens for 60 production payloads: JDogo 111,674, TOON 161,677, JSON 240,541" width="100%">

<img src="https://jdogo.dev/assets/readme/answers.svg" alt="Counting and totals questions answered right of 250: JDogo ask() 250, model reading JDogo 222, model reading TOON 222" width="100%">

| | JSON | TOON 4.4 | **JDogo** |
|---|:---:|:---:|:---:|
| Tokens, 60 production payloads (o200k) | 240,541 | 161,677 | **111,674** |
| Exact round trips, 200 cases | 200 | 192 | **200** |
| Keys written once per table | | ✓ | ✓ |
| Compresses step, prefix, constant and repeated-value columns | | | ✓ |
| Sends JSON when that is cheaper (`optimize()`) | | | ✓ |
| Computes answers locally and checks them (`ask()`) | | | ✓ |

Every case, model call and measurement: [jdogo.dev/benchmarks](https://jdogo.dev/benchmarks).

## Install

```bash
npm install jdogo
```

## Quick start

```typescript
import { encode, decode } from "jdogo";

const orders = Array.from({ length: 6 }, (_, i) => ({
  id: 1001 + i, customer: `Customer ${i % 3}`, status: ["shipped", "pending"][i % 2], total: 20 + 5 * i,
}));

const text = encode(orders);
console.log(text);
decode(text); // deep-equals orders
```

```text
@id+,customer,status,total
1001,Customer 0,shipped,20
1,Customer 1,pending,25
1,Customer 2,shipped,30
1,Customer 0,pending,35
1,Customer 1,shipped,40
1,Customer 2,pending,45
```

The header names each column once. `id+` stores the step between rows instead of every id. CommonJS works too: `const { encode, decode } = require("jdogo")`.

### Send whichever format is cheaper

```typescript
import { optimize } from "jdogo";

const { text, receipt } = optimize(rows);
receipt.chosen;        // "jdogo" (or "json" when that is cheaper)
receipt.savedPercent;  // 58.7
```

`optimize()` counts the short instruction a model needs to read JDogo, and sends plain JSON when that is cheaper (for a row or two). It never sends a format that does not decode back to your data, and the receipt shows every measurement. Token counts are estimated (within about 15% of o200k); pass `{ countTokens }` to use a real tokenizer.

### Exact answers with `ask()`

Models are good at understanding a question and bad at counting rows. `ask()` splits the work: the model writes a short expression, and JDogo computes the answer locally over every row.

```typescript
import { ask } from "jdogo";

const res = await ask("How many orders are pending?", orders, callModel);

res.answer;     // 3
res.expression; // count where status = "pending"
res.rowRefs;    // [1002, 1004, 1006]  the rows behind the answer
res.check;      // "passed": a second, independent evaluator agrees
```

`callModel` is any async function that takes a prompt and returns the model's text: OpenAI, Anthropic, the Vercel AI SDK, a local model.

## The API

The stable core is five calls, the same in every JDogo SDK:

| Call | Does |
|---|---|
| `encode(data, { mode })` | Data to JDogo text. `mode: "readable"` keeps full keys and values for logs; `"typed"` adds a marker line. |
| `decode(text, { maxDepth, maxCollection, maxExpansion })` | JDogo text, or any JSON, back to data. Invalid text throws `DecodeError`; a safety limit `LimitError` (defaults 64, 100,000 and 50,000,000, all raisable for large trusted data). |
| `optimize(data)` | The cheaper of JDogo and JSON for a prompt, with a `Receipt`. |
| `ask(question, rows, llm)` | An answer computed over your rows, with the expression, the rows used and an independent check. |
| `onReceipt(listener)` | Log or export every `optimize()` receipt. |

Plus `VERSION`, `MAX_DEPTH`, `MAX_COLLECTION`, `MAX_EXPANSION`, `jsonDefault`, the types `OptimizeResult`, `Receipt`, `AskResult`, `AskOptions`, `EncodeOptions`, and the errors `JDogoError`, `DecodeError`, `EncodeError` and `LimitError` (all subclasses of `Error`). `encode` takes JSON data and throws `EncodeError` for a `Date`, `Map`, `Set`, function or symbol instead of changing it; `BigInt` is written as an exact integer. For application values pass `default`, or the ready-made `jsonDefault` (`toJSON()`, `Map`, `Set`, typed arrays): `encode(rows, { default: jsonDefault })`.

Everything else is in a subpath that states how stable it is:

| Import from | Contents | Stability |
|---|---|---|
| `jdogo/stream` | `StreamReader`, `StreamWriter`, `iterDecode` for large tables | Stable |
| `jdogo/integrations` | `createJDogoStreamTransformer` (Vercel AI SDK), `createJDogoTool`, `compressDocuments`, `expressMiddleware`, `httpResponse` | Stable |
| `jdogo/compute` | The parts behind `ask()`: prompts, `runCompute`, `verifyResult`, `schemaCard` | Beta |
| `jdogo/prompt` | `instructionFor`, `formatPrompt`, `estimateTokens`, tool-output and context wrappers | Beta |
| `jdogo/experimental` | `context` (snapshots, deltas, signed envelopes), `providers` (OpenAI and Anthropic tool calls) | Experimental |

Stable: no breaking change before the next major version. Beta: may change in a minor release, always listed in the changelog. Experimental: may change or go in any release. Anything not listed here is internal and is not reachable through the package's `exports`.

Upgrading from 2.x: see the [changelog](CHANGELOG.md#300---2026-12-05) for every renamed or moved name.

### Command line

```bash
npx jdogo compact data.json      # JSON to JDogo
npx jdogo decode data.jdogo      # JDogo to JSON
npx jdogo stats data.json        # token savings against JSON
npx jdogo --help                 # also: schemacard, eval, diff, gbnf
```

## Between services

The same text that saves tokens is a compact wire format for APIs, queues and files: two thirds fewer bytes than minified JSON across 200 test payloads, a third fewer after gzip, smaller than Avro after gzip, and no schema for both sides to agree on. Every JDogo SDK, in eleven languages, reads what this one writes.

```ts
import { expressMiddleware } from "jdogo/integrations";
app.use(expressMiddleware());   // Accept: application/jdogo gets JDogo; every other client keeps JSON
```

In Next.js route handlers and other Fetch API servers, `httpResponse(rows)` returns a JDogo `Response`. `jdogo/stream` reads and writes tables too large for memory row by row. Measurements and the rollout: [Service-to-service transfer](https://jdogo.dev/docs/use-transfer).

## One format, ten languages

This package implements **JDogo spec 2.3.2**. It writes the same bytes as the nine other JDogo SDKs, which is checked on every change by shared conformance fixtures and cross-language fuzzing.

| Language | Package |
|---|---|
| Java 17+ and Kotlin | `dev.jdogo:jdogo-core` on [Maven Central](https://central.sonatype.com/artifact/dev.jdogo/jdogo-core) |
| Python | `pip install jdogo` |
| TypeScript / JavaScript | `npm install jdogo` |
| Go | `go get github.com/jdogo-dev/jdogo-go/v3` ([jdogo-go](https://github.com/jdogo-dev/jdogo-go)) |
| Dart and Flutter | `dart pub add jdogo` ([jdogo-dart](https://github.com/jdogo-dev/jdogo-dart)) |
| Swift | Swift Package Manager ([jdogo-swift](https://github.com/jdogo-dev/jdogo-swift)) |
| C# and .NET | `dotnet add package JDogo` ([jdogo-csharp](https://github.com/jdogo-dev/jdogo-csharp)) |
| Rust | `cargo add jdogo` ([jdogo-rust](https://github.com/jdogo-dev/jdogo-rust)) |
| PHP | `composer require jdogo/jdogo` ([jdogo-php](https://github.com/jdogo-dev/jdogo-php)) |
| Ruby | `gem install jdogo` ([jdogo-ruby](https://github.com/jdogo-dev/jdogo-ruby)) |

The Go, Dart, Swift, C#, Rust, PHP and Ruby SDKs are the codec, with the same `encode` and `decode`; the AI features (`ask()`, the prompt builder, the optimizer, MCP) are in Java, Python and TypeScript.

## Learn more

- [Documentation](https://jdogo.dev/docs/): the format, prompts, `ask()`, agents and MCP, streaming
- [Playground](https://jdogo.dev/playground): encode your own data and compare the tokens
- [Benchmarks](https://jdogo.dev/benchmarks): every case, format and measurement
- [Release notes](https://jdogo.dev/docs/release-notes)

## Development

```bash
git clone --recurse-submodules https://github.com/jdogo-dev/jdogo-js
cd jdogo-js
npm ci && npm run build && npm test
```

Contributions are welcome: see [CONTRIBUTING](https://github.com/jdogo-dev/.github/blob/main/CONTRIBUTING.md). Please report security issues privately, as described in [SECURITY](https://github.com/jdogo-dev/.github/blob/main/SECURITY.md).

## License

[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)
