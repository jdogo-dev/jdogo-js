// Safe one-command config wrapper & unwrapper for MCP clients:
//   npx -y @jdogo/mcp-proxy init [--client claude-desktop|cursor|codex] [--file <path>] [--server <name>] [--no-adaptive] [--dry-run]
//   npx -y @jdogo/mcp-proxy unwrap [--client claude-desktop|cursor|codex] [--file <path>] [--server <name>] [--dry-run]
// Always creates a timestamped backup before modifying any config file, is 100% idempotent,
// and never double-wraps an already-wrapped server or touches URL-only remote MCP entries.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

export type SupportedClient = "claude-desktop" | "cursor" | "codex";

export interface InitOptions {
  action: "init" | "unwrap";
  client?: SupportedClient;
  file?: string;
  servers?: Set<string>;
  adaptive: boolean;
  report: boolean;
  pkgSpec: string;
  dryRun: boolean;
}

export interface InitResult {
  file: string;
  backup?: string;
  changed: string[];
  skipped: string[];
  dryRun: boolean;
  preview?: string;
}

const INIT_HELP = `JDogo MCP Proxy Config Installer
Usage:
  npx -y @jdogo/mcp-proxy init [options]     Wrap MCP servers in a client config with JDogo
  npx -y @jdogo/mcp-proxy unwrap [options]   Restore original MCP server commands

Options:
  --client <claude-desktop|cursor|codex>  Target MCP client config (auto-resolves standard path)
  --file <path>                           Explicit JSON or TOML config file path
  --server <a,b>                          Only wrap/unwrap named server(s) (default: all stdio servers)
  --no-adaptive                           Wrap in 3.2.0 format-only mode (without --adaptive)
  --report                                Include --report in the wrapped proxy arguments
  --pkg <spec>                            Package spec for npx (default: @jdogo/mcp-proxy)
  --dry-run                               Show what would change without writing to disk
`;

export function defaultConfigPath(client: SupportedClient): string {
  const home = homedir();
  if (client === "claude-desktop") {
    if (process.platform === "darwin") {
      return join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
    }
    if (process.platform === "win32") {
      return join(process.env.APPDATA || join(home, "AppData", "Roaming"), "Claude", "claude_desktop_config.json");
    }
    return join(home, ".config", "Claude", "claude_desktop_config.json");
  }
  if (client === "cursor") {
    const projectCfg = join(process.cwd(), ".cursor", "mcp.json");
    return existsSync(projectCfg) ? projectCfg : join(home, ".cursor", "mcp.json");
  }
  return join(home, ".codex", "config.toml");
}

export function isWrappedEntry(command: string, args: string[]): boolean {
  if (command.includes("jdogo-mcp-proxy")) return true;
  if (args.some((a) => a.includes("@jdogo/mcp-proxy") || a.includes("jdogo-mcp-proxy"))) return true;
  return false;
}

export function wrapCommand(
  command: string,
  args: string[],
  opts: Pick<InitOptions, "adaptive" | "report" | "pkgSpec">,
): { command: string; args: string[] } {
  const proxyArgs: string[] = ["-y", opts.pkgSpec];
  if (opts.adaptive) proxyArgs.push("--adaptive");
  if (opts.report) proxyArgs.push("--report");
  proxyArgs.push("--", command, ...args);
  return { command: "npx", args: proxyArgs };
}

export function unwrapCommand(command: string, args: string[]): { command: string; args: string[] } | null {
  if (!isWrappedEntry(command, args)) return null;
  const sep = args.indexOf("--");
  if (sep < 0 || sep + 1 >= args.length) return null;
  return { command: args[sep + 1], args: args.slice(sep + 2) };
}

/** Transforms a JSON mcpServers config (Claude Desktop, Cursor, etc.). */
export function transformJsonConfig(
  rawText: string,
  opts: InitOptions,
): { text: string; changed: string[]; skipped: string[] } {
  const doc = JSON.parse(rawText) as { mcpServers?: Record<string, Record<string, unknown>> };
  if (!doc || typeof doc !== "object" || !doc.mcpServers || typeof doc.mcpServers !== "object") {
    throw new Error('JSON config has no "mcpServers" object.');
  }
  const changed: string[] = [];
  const skipped: string[] = [];
  for (const [name, entry] of Object.entries(doc.mcpServers)) {
    if (opts.servers && !opts.servers.has(name)) continue;
    if (!entry || typeof entry !== "object" || typeof entry.command !== "string") {
      skipped.push(`${name} (not a stdio command)`);
      continue;
    }
    const cmd = entry.command;
    const args = Array.isArray(entry.args) ? entry.args.filter((x): x is string => typeof x === "string") : [];
    if (opts.action === "init") {
      if (isWrappedEntry(cmd, args)) {
        skipped.push(`${name} (already wrapped)`);
        continue;
      }
      const wrapped = wrapCommand(cmd, args, opts);
      entry.command = wrapped.command;
      entry.args = wrapped.args;
      changed.push(name);
    } else {
      const unwrapped = unwrapCommand(cmd, args);
      if (!unwrapped) {
        skipped.push(`${name} (not wrapped)`);
        continue;
      }
      entry.command = unwrapped.command;
      entry.args = unwrapped.args;
      changed.push(name);
    }
  }
  return { text: JSON.stringify(doc, null, 2) + "\n", changed, skipped };
}

function parseTomlStringArray(raw: string): string[] | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) return parsed;
  } catch {
    // Handle single-quoted TOML strings
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return [];
    const items: string[] = [];
    const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(inner)) !== null) {
      items.push(m[1] !== undefined ? m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\") : m[2]);
    }
    if (items.length > 0) return items;
  }
  return null;
}

function parseTomlString(raw: string): string | null {
  const t = raw.trim();
  if (t.startsWith('"') && t.endsWith('"')) {
    try { return JSON.parse(t) as string; } catch { return null; }
  }
  if (t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1);
  return null;
}

/** Transforms Codex TOML `[mcp_servers.<name>]` sections while preserving comments and unrelated sections. */
export function transformCodexToml(
  rawText: string,
  opts: InitOptions,
): { text: string; changed: string[]; skipped: string[] } {
  const lines = rawText.split(/\r?\n/);
  const changed: string[] = [];
  const skipped: string[] = [];

  // Identify [mcp_servers.<name>] section boundaries
  const sections: Array<{ name: string; start: number; end: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*\[mcp_servers\.([^\]]+)\]\s*(?:#.*)?$/.exec(lines[i]);
    if (m) {
      const name = m[1].trim().replace(/^["']|["']$/g, "");
      if (name.includes(".")) continue; // skip subtables like [mcp_servers.foo.env]
      let end = lines.length;
      for (let j = i + 1; j < lines.length; j++) {
        if (/^\s*\[/.test(lines[j])) { end = j; break; }
      }
      sections.push({ name, start: i, end });
    }
  }

  for (const sec of sections) {
    if (opts.servers && !opts.servers.has(sec.name)) continue;
    let cmdIdx = -1;
    let argsIdx = -1;
    let cmdVal: string | null = null;
    let argsVal: string[] = [];

    for (let i = sec.start + 1; i < sec.end; i++) {
      const cm = /^\s*command\s*=\s*(.+?)\s*(?:#.*)?$/.exec(lines[i]);
      if (cm) { cmdIdx = i; cmdVal = parseTomlString(cm[1]); continue; }
      const am = /^\s*args\s*=\s*(.+?)\s*(?:#.*)?$/.exec(lines[i]);
      if (am) {
        const parsed = parseTomlStringArray(am[1]);
        if (parsed !== null) { argsIdx = i; argsVal = parsed; }
      }
    }

    if (cmdIdx < 0 || cmdVal === null) {
      skipped.push(`${sec.name} (not a stdio command)`);
      continue;
    }

    if (opts.action === "init") {
      if (isWrappedEntry(cmdVal, argsVal)) {
        skipped.push(`${sec.name} (already wrapped)`);
        continue;
      }
      const wrapped = wrapCommand(cmdVal, argsVal, opts);
      lines[cmdIdx] = `command = ${JSON.stringify(wrapped.command)}`;
      const argsLine = `args = [${wrapped.args.map((a) => JSON.stringify(a)).join(", ")}]`;
      if (argsIdx >= 0) {
        lines[argsIdx] = argsLine;
      } else {
        lines.splice(cmdIdx + 1, 0, argsLine);
        for (const s of sections) { if (s.start > cmdIdx) s.start++; if (s.end > cmdIdx) s.end++; }
      }
      changed.push(sec.name);
    } else {
      const unwrapped = unwrapCommand(cmdVal, argsVal);
      if (!unwrapped) {
        skipped.push(`${sec.name} (not wrapped)`);
        continue;
      }
      lines[cmdIdx] = `command = ${JSON.stringify(unwrapped.command)}`;
      if (argsIdx >= 0) {
        lines[argsIdx] = `args = [${unwrapped.args.map((a) => JSON.stringify(a)).join(", ")}]`;
      }
      changed.push(sec.name);
    }
  }

  return { text: lines.join("\n"), changed, skipped };
}

export function applyInit(opts: InitOptions): InitResult {
  const file = opts.file ?? (opts.client ? defaultConfigPath(opts.client) : "");
  if (!file) throw new Error("Specify --client <claude-desktop|cursor|codex> or --file <path>.");
  if (!existsSync(file)) throw new Error(`Config file not found: ${file}`);

  const raw = readFileSync(file, "utf8");
  const isToml = file.endsWith(".toml") || opts.client === "codex";
  const res = isToml ? transformCodexToml(raw, opts) : transformJsonConfig(raw, opts);

  if (opts.dryRun || res.changed.length === 0) {
    return { file, changed: res.changed, skipped: res.skipped, dryRun: opts.dryRun, preview: res.text };
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backup = `${file}.bak.${stamp}`;
  copyFileSync(file, backup);
  writeFileSync(file, res.text, "utf8");
  return { file, backup, changed: res.changed, skipped: res.skipped, dryRun: false };
}

export function runInitCli(
  action: "init" | "unwrap",
  args: string[],
  out: (s: string) => void = (s) => process.stdout.write(s),
  err: (s: string) => void = (s) => process.stderr.write(s),
): number {
  if (args.includes("-h") || args.includes("--help") || args.length === 0) {
    out(INIT_HELP);
    return args.length === 0 ? 1 : 0;
  }
  const opts: InitOptions = {
    action,
    adaptive: true,
    report: false,
    pkgSpec: "@jdogo/mcp-proxy",
    dryRun: false,
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--client" && i + 1 < args.length) {
      const c = args[++i];
      if (c !== "claude-desktop" && c !== "cursor" && c !== "codex") {
        err(`Error: Unsupported --client: ${c} (expected claude-desktop, cursor, or codex)\n`);
        return 1;
      }
      opts.client = c;
    } else if (a === "--file" && i + 1 < args.length) {
      opts.file = args[++i];
    } else if (a === "--server" && i + 1 < args.length) {
      opts.servers = new Set(args[++i].split(",").map((s) => s.trim()).filter(Boolean));
    } else if (a === "--pkg" && i + 1 < args.length) {
      opts.pkgSpec = args[++i];
    } else if (a === "--no-adaptive") {
      opts.adaptive = false;
    } else if (a === "--report") {
      opts.report = true;
    } else if (a === "--dry-run") {
      opts.dryRun = true;
    } else {
      err(`Error: Unknown option for ${action}: ${a}\n${INIT_HELP}`);
      return 1;
    }
  }
  try {
    const res = applyInit(opts);
    const verb = action === "init" ? "Wrapped" : "Restored";
    out(`${opts.dryRun ? "[dry-run] " : ""}${verb} ${res.changed.length} server(s) in ${res.file}: ${res.changed.join(", ") || "(none)"}\n`);
    if (res.skipped.length > 0) out(`Skipped: ${res.skipped.join(", ")}\n`);
    if (res.backup) out(`Backup saved: ${res.backup}\n`);
    return 0;
  } catch (e) {
    err(`Error: ${(e as Error).message}\n`);
    return 1;
  }
}
