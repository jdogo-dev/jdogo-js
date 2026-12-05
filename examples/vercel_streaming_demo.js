#!/usr/bin/env node
/**
 * Streaming demo: rows of a model's JDogo answer, read as they arrive.
 *
 * Demonstrates:
 * 1. Simulating an incoming streaming LLM token response (e.g. from OpenAI streaming or Vercel AI SDK).
 * 2. Row-by-row reading with StreamReader from "jdogo/stream", without waiting for the stream to end.
 * 3. Immediate client-side rendering / event dispatching.
 */

const { StreamReader } = require("jdogo/stream");

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Simulates network chunk stream from an LLM API
async function* simulateLLMTokenStream() {
  const tokenChunks = [
    "@flightNumber,carrier,dep",
    "arture,arrival,price,status\n",
    "AA-101,American,JFK,LAX,350,ON_TIME\n",
    "DL-202,Delta,BOS,SFO,420",
    ".5,BOARDING\nUA-303,United,ORD,MIA,195,SCHEDULED\n",
    "LH-404,Lufthansa,FRA,JFK,890,DELAYED\n",
  ];

  for (const chunk of tokenChunks) {
    await sleep(25); // Simulate network latency per token chunk
    yield chunk;
  }
}

async function main() {
  console.log("======================================================================");
  console.log("  JDOGO: READING A STREAMED MODEL ANSWER ROW BY ROW");
  console.log("======================================================================");
  console.log("\n📡 Connecting to streaming LLM endpoint...");

  let rowCounter = 0;
  const receivedRecords = [];

  const reader = new StreamReader();
  const onRow = (row) => {
    rowCounter++;
    console.log(`  ⚡ [Row #${rowCounter}]:`, JSON.stringify(row));
    receivedRecords.push(row);
  };

  // Feed stream chunks as they arrive over the wire
  for await (const chunk of simulateLLMTokenStream()) {
    process.stdout.write(`[Chunk ${chunk.length} bytes] `);
    reader.feed(chunk).forEach(onRow);
  }

  // Flush any final buffered characters
  reader.end().forEach(onRow);

  console.log("\n\n--- COMPLETED STREAM SUMMARY ---");
  console.log(`Total Rows Streamed & Decoded : ${receivedRecords.length}`);
  console.log("First Flight Record           :", receivedRecords[0]);
  console.log("Last Flight Record            :", receivedRecords[receivedRecords.length - 1]);

  if (receivedRecords.length === 4 && receivedRecords[0].flightNumber === "AA-101") {
    console.log("\n✅ Every row was read as soon as its line was complete.");
  } else {
    console.error("❌ Streaming verification failed.");
    process.exit(1);
  }
}

main().catch(console.error);
