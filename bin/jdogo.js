#!/usr/bin/env node

const { runCli } = require("../dist/cli");

const exitCode = runCli(process.argv.slice(2));
if (typeof exitCode === "number" && exitCode !== 0) {
  process.exit(exitCode);
}
