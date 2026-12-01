#!/usr/bin/env node

const { runCli } = require("../dist/cli");

// `jdogo compact big.json | head` closes the pipe early: stop quietly, as other CLIs do.
process.stdout.on("error", (err) => {
  if (err && err.code === "EPIPE") process.exit(0);
  throw err;
});

const exitCode = runCli(process.argv.slice(2));
if (typeof exitCode === "number" && exitCode !== 0) {
  process.exit(exitCode);
}
