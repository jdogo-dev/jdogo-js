#!/usr/bin/env node
/**
 * End-to-End Vercel AI SDK & Streaming Token Consumption Demo with JDogo 2.0.
 *
 * Demonstrates:
 * 1. Simulating an incoming streaming LLM token response (e.g. from OpenAI streaming or Vercel AI SDK).
 * 2. Real-time row-by-row parsing with StreamingJDogoDecoder without waiting for stream completion.
 * 3. Immediate client-side rendering / event dispatching.
 */

const { StreamingJDogoDecoder } = require("../dist/index");

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Simulates network chunk stream from an LLM API
async function* simulateLLMTokenStream() {
  const tokenChunks = [
    "@flightNumber,carrier,dep",
    "arture,arrival,price,status\n",
    "AA-101|American|JFK|LAX|350.00|ON_TIME\n",
    "DL-202|Delta|BOS|SFO|420",
    ".50|BOARDING\nUA-303|United|ORD|MIA|195.00|SCHEDULED\n",
    "LH-404|Lufthansa|FRA|JFK|890.00|DELAYED\n",
  ];

  for (const chunk of tokenChunks) {
    await sleep(25); // Simulate network latency per token chunk
    yield chunk;
  }
}

async function main() {
  console.log("======================================================================");
  console.log("  JDOGO 2.0: STREAMING LLM TOKEN DECODER DEMO (VERCEL AI SDK STYLE)");
  console.log("======================================================================");
  console.log("\n📡 Connecting to streaming LLM endpoint...");

  let rowCounter = 0;
  const receivedRecords = [];

  // Initialize Streaming Decoder with live row callback
  const decoder = new StreamingJDogoDecoder({
    onRow: (row) => {
      rowCounter++;
      console.log(`  ⚡ [Event Stream Received Row #${rowCounter}]:`, JSON.stringify(row));
      receivedRecords.push(row);
    },
  });

  // Feed stream chunks as they arrive over the wire
  for await (const chunk of simulateLLMTokenStream()) {
    process.stdout.write(`[Chunk ${chunk.length} bytes] `);
    decoder.feed(chunk);
  }

  // Flush any final buffered characters
  decoder.end();

  console.log("\n\n--- COMPLETED STREAM SUMMARY ---");
  console.log(`Total Rows Streamed & Decoded : ${receivedRecords.length}`);
  console.log("First Flight Record           :", receivedRecords[0]);
  console.log("Last Flight Record            :", receivedRecords[receivedRecords.length - 1]);

  if (receivedRecords.length === 4 && receivedRecords[0].flightNumber === "AA-101") {
    console.log("\n✅ Streaming JDogo decoder successfully consumed LLM chunks in real-time!");
  } else {
    console.error("❌ Streaming verification failed.");
    process.exit(1);
  }
}

main().catch(console.error);
