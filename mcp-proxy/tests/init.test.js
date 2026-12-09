// Tests for `jdogo-mcp-proxy init` / `unwrap` config installer (JSON + Codex TOML)
// and hardened ContextStore atomic disk persistence + disk quota eviction.
"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { applyInit, runInitCli } = require("../dist/init");
const { ContextStore } = require("../dist/context");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jdogo-init-test-"));
try {
  // 1. JSON config (Claude Desktop / Cursor): wrap, idempotency, dry-run, backup, unwrap
  const jsonFile = path.join(tmpDir, "claude_desktop_config.json");
  const initialJson = {
    mcpServers: {
      postgres: { command: "npx", args: ["-y", "@modelcontextprotocol/server-postgres", "postgres://localhost/db"] },
      remote_api: { url: "https://mcp.example.com/sse" },
    },
  };
  fs.writeFileSync(jsonFile, JSON.stringify(initialJson, null, 2) + "\n", "utf8");

  // Dry-run does not write
  const dry = applyInit({
    action: "init", file: jsonFile, adaptive: true, report: true, pkgSpec: "@jdogo/mcp-proxy@next", dryRun: true,
  });
  assert.deepStrictEqual(dry.changed, ["postgres"]);
  assert.strictEqual(dry.backup, undefined);
  assert.strictEqual(JSON.parse(fs.readFileSync(jsonFile, "utf8")).mcpServers.postgres.args[1], "@modelcontextprotocol/server-postgres");

  // Real wrap creates backup and wraps stdio server while skipping URL-only server
  const wrapped = applyInit({
    action: "init", file: jsonFile, adaptive: true, report: true, pkgSpec: "@jdogo/mcp-proxy@next", dryRun: false,
  });
  assert.deepStrictEqual(wrapped.changed, ["postgres"]);
  assert.ok(wrapped.backup && fs.existsSync(wrapped.backup), "backup file must be created");
  const afterWrap = JSON.parse(fs.readFileSync(jsonFile, "utf8"));
  assert.strictEqual(afterWrap.mcpServers.postgres.command, "npx");
  assert.deepStrictEqual(afterWrap.mcpServers.postgres.args, [
    "-y", "@jdogo/mcp-proxy@next", "--adaptive", "--report", "--",
    "npx", "-y", "@modelcontextprotocol/server-postgres", "postgres://localhost/db",
  ]);
  assert.deepStrictEqual(afterWrap.mcpServers.remote_api, { url: "https://mcp.example.com/sse" });

  // Second wrap is 100% idempotent (never double-wraps!)
  const second = applyInit({
    action: "init", file: jsonFile, adaptive: true, report: true, pkgSpec: "@jdogo/mcp-proxy@next", dryRun: false,
  });
  assert.deepStrictEqual(second.changed, []);
  assert.ok(second.skipped.some((s) => s.includes("already wrapped")));

  // Unwrap restores original command + args cleanly
  const restored = applyInit({
    action: "unwrap", file: jsonFile, adaptive: true, report: false, pkgSpec: "@jdogo/mcp-proxy@next", dryRun: false,
  });
  assert.deepStrictEqual(restored.changed, ["postgres"]);
  const afterUnwrap = JSON.parse(fs.readFileSync(jsonFile, "utf8"));
  assert.deepStrictEqual(afterUnwrap.mcpServers.postgres, initialJson.mcpServers.postgres);

  // 2. Codex TOML config: wrap + preserve comments/subtables + idempotency + unwrap
  const tomlFile = path.join(tmpDir, "config.toml");
  const initialToml = [
    "# Codex config",
    'model = "o3"',
    "",
    "[mcp_servers.orders]",
    'command = "node"',
    'args = ["server.js", "--readonly"]',
    "",
    "[mcp_servers.orders.env]",
    'DB = "prod"',
    "",
  ].join("\n");
  fs.writeFileSync(tomlFile, initialToml, "utf8");

  let stdout = "";
  const rc1 = runInitCli("init", ["--file", tomlFile, "--pkg", "@jdogo/mcp-proxy@next"], (s) => { stdout += s; });
  assert.strictEqual(rc1, 0);
  assert.ok(stdout.includes("Wrapped 1 server(s)"));
  const wrappedToml = fs.readFileSync(tomlFile, "utf8");
  assert.ok(wrappedToml.includes("# Codex config"));
  assert.ok(wrappedToml.includes("[mcp_servers.orders.env]"));
  assert.ok(wrappedToml.includes('command = "npx"'));
  assert.ok(wrappedToml.includes('"@jdogo/mcp-proxy@next", "--adaptive", "--", "node", "server.js", "--readonly"'));

  const rc2 = runInitCli("unwrap", ["--file", tomlFile], () => {});
  assert.strictEqual(rc2, 0);
  const unwrappedToml = fs.readFileSync(tomlFile, "utf8");
  assert.ok(unwrappedToml.includes('command = "node"'));
  assert.ok(unwrappedToml.includes('args = ["server.js", "--readonly"]'));

  // 3. Hardened ContextStore: atomic writes (no .tmp leftovers), stale .tmp cleanup, and maxDiskBytes quota eviction
  const ctxDir = path.join(tmpDir, "ctx");
  fs.mkdirSync(ctxDir, { recursive: true });
  fs.writeFileSync(path.join(ctxDir, "stale.tmp"), "partial", "utf8");

  const store = new ContextStore({ persistDir: ctxDir, maxDiskBytes: 3000 });
  assert.strictEqual(fs.existsSync(path.join(ctxDir, "stale.tmp")), false, "startup must prune stale .tmp files");

  const bigRow = (i) => ({ id: i, payload: "x".repeat(400) });
  for (let batch = 0; batch < 5; batch++) {
    const rows = [bigRow(batch * 2), bigRow(batch * 2 + 1)];
    store.put("tool", `args_${batch}`, rows, rows, undefined, JSON.stringify(rows), 200);
  }
  const files = fs.readdirSync(ctxDir);
  assert.ok(!files.some((f) => f.endsWith(".tmp")), "atomic rename must leave zero .tmp files");
  const totalDisk = files.reduce((acc, f) => acc + fs.statSync(path.join(ctxDir, f)).size, 0);
  assert.ok(totalDisk <= 3000, `disk usage (${totalDisk}) must stay within maxDiskBytes (3000)`);

  console.log("✓ init/unwrap CLI (JSON + Codex TOML) & atomic disk-quota ContextStore tests all passed");
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
