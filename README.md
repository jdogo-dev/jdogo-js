# JDogo TypeScript / JavaScript SDK

Ultra-compact, LLM-optimized serialization format and context management SDK for TypeScript and JavaScript.

Designed for Node.js, browsers, and edge environments (Next.js, Vercel AI SDK, LangChain.js) to reduce LLM token usage and prompt latency by up to 60–75%.

## Installation

```bash
npm install jdogo
```

---

## Universal CLI (`npx jdogo`)

Run the CLI instantly via `npx` or global install:

```bash
# Analyze token savings and projected annual cost reduction:
npx jdogo stats payload.json

# Compress JSON to JDogo tabular wire format:
cat payload.json | npx jdogo compact - > payload.jdogo

# Decode JDogo format back to JSON:
cat payload.jdogo | npx jdogo decode - > payload.json

# Diff two documents:
npx jdogo diff doc1.json doc2.jdogo

# Generate llama.cpp GBNF grammar for constrained decoding:
npx jdogo gbnf payload.json -o grammar.gbnf
```

---

## Quick Start

```typescript
import { stringify, parse, wrapToolOutput, getSystemPromptHeader } from "jdogo";

// 1. Compact Serialization
const users = [
  { id: 1, name: "Alice", role: "admin" },
  { id: 2, name: "Bob", role: "developer" }
];

const compactStr = stringify(users);
console.log(compactStr);
// Output:
// @id+,name,role
// 1,Alice,admin
// 1,Bob,developer

// 2. Deserialization
const restored = parse(compactStr);

// 3. AI Agent Tool Output Compression (with token guard):
const compressedToolOutput = wrapToolOutput(users, 1500);
```

---

## Web Framework Middleware

### Express.js Middleware
```typescript
import express from "express";
import { jdogoExpressMiddleware } from "jdogo";

const app = express();
// Automatically parses incoming application/jdogo and negotiates Accept: application/jdogo
app.use(jdogoExpressMiddleware());
```

### Next.js App Router (Route Handlers)
```typescript
import { jdogoResponse } from "jdogo";

export async function GET() {
  const data = await fetchUsers();
  return jdogoResponse(data);
}
```

---

## Streaming Decoders (Vercel AI SDK)

```typescript
import { createJDogoStreamTransformer } from "jdogo";

const response = await fetch('/api/chat');
const stream = response.body
  .pipeThrough(new TextDecoderStream())
  .pipeThrough(createJDogoStreamTransformer());

for await (const record of stream) {
  console.log("Streamed record:", record);
}
```

---

## Zero Runtime Dependencies

The JDogo TypeScript SDK has zero external runtime dependencies and is fully compatible with Node.js 18+, modern browsers, and Cloudflare Workers.
