// The CLI exits quietly when the reader closes the pipe early (`jdogo compact big.json | head`).
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jdogo-epipe-"));
const file = path.join(dir, "rows.json");
fs.writeFileSync(file, JSON.stringify(Array.from({ length: 50000 }, (_, i) => ({ id: i, name: "row " + i, note: "x".repeat(40) }))));

const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "jdogo.js"), "compact", file], { stdio: ["ignore", "pipe", "pipe"] });
let stderr = "";
child.stderr.on("data", (d) => (stderr += d));
child.stdout.once("data", () => child.stdout.destroy());
child.on("close", (code) => {
  fs.rmSync(dir, { recursive: true, force: true });
  if (code !== 0 || /EPIPE/.test(stderr)) {
    console.error("✗ CLI did not exit cleanly on a closed pipe (exit " + code + ")\n" + stderr);
    process.exit(1);
  }
  console.log("✓ CLI exits cleanly when the pipe closes early");
});
