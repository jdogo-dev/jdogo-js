# JDogo TypeScript / JavaScript SDK

Ultra-compact, LLM-optimized serialization format and context management SDK for TypeScript and JavaScript.

Designed for Node.js, browsers, and edge environments (Next.js, Vercel AI SDK, LangChain.js) to reduce LLM token usage and latency.

## Installation

```bash
npm install jdogo
```

## Quick Start

```typescript
import { stringify, parse, calculateSavings, optimizePrompt } from "jdogo";

// 1. Compact Serialization
const users = [
  { id: 1, name: "Alice", role: "admin" },
  { id: 2, name: "Bob", role: "developer" }
];

const compactStr = stringify(users);
console.log(compactStr);
// Output:
// @id,name,role
// 1|Alice|admin
// 2|Bob|developer

// 2. Deserialization
const restored = parse(compactStr);

// 3. AI Token & Prompt Optimization
const savings = calculateSavings(users);
console.log(`Tokens saved: ${savings.tokenReductionPct}%`);

const optimizedPrompt = optimizePrompt("Analyze users: {{data}}", users);
```

## Zero Runtime Dependencies

The JDogo TypeScript SDK has zero external runtime dependencies and is fully compatible with Node.js 16+, modern browsers, and Cloudflare Workers.
