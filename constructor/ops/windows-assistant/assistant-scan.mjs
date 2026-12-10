import { execFile } from "node:child_process";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);
const runner = fileURLToPath(new URL("./Read-AssistantScan.ps1", import.meta.url));
const suffixes = { "application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg" };

export async function scanSource(file, indices, { signal, timeout = 80_000 } = {}) {
  const suffix = suffixes[file.mime];
  if (process.platform !== "win32" || !suffix || !indices.length)
    throw new Error("OCR unavailable");
  const directory = await mkdtemp(join(tmpdir(), "gkts-chat-scan-"));
  const name = join(directory, "source" + suffix);
  try {
    await writeFile(name, file.bytes);
    const powershell = join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
    const { stdout } = await execute(powershell, [
      "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
      "-File", runner, "-File", name, "-Pages", indices.join(","),
    ], { windowsHide: true, signal, timeout, maxBuffer: 256 * 1024 });
    const result = JSON.parse(stdout);
    if (!Array.isArray(result)) throw new Error("Invalid OCR result");
    return result
      .filter(({ page, text }) => indices.includes(page) && typeof text === "string")
      .map(({ page, text }) => ({ page, text: text.trim().slice(0, 7000) }));
  } finally {
    await unlink(name).catch(() => {});
    await rmdir(directory).catch(() => {});
  }
}
