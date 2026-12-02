"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createOlympiadServer } = require("../olympiad-server");
const storyRuns = require('../src/story-runs');
const clusterEdition = require('../src/cluster-edition');

async function main() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "olympiad-timeweb-rehearsal-"));
  const cluster = process.argv.includes('--cluster');
  const { server, db } = createOlympiadServer({
    dbPath: path.join(directory, "olympiad.sqlite"),
    adminPassword: "synthetic-test-admin-password",
    attemptIdSecret: "synthetic-test-attempt-id-secret-2026",
    ...(cluster ? { storyEnabled: 'true' } : {})
  });

  try {
    if (cluster) {
      // Move the admission window only in this new temporary database.
      const run = await storyRuns.createRun(clusterEdition.date);
      const start = new Date(Date.now() - 60_000).toISOString();
      const end = new Date(Date.now() + 600_000).toISOString();
      db.prepare('UPDATE olympiad_story_runs SET entry_starts_at=?,entry_ends_at=?,payload_json=? WHERE id=?')
        .bind(start, end, JSON.stringify({...run,entryStartsAt:start,entryEndsAt:end}), run.id).run();
      await storyRuns.selectRun(run.id);
    }
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const participants = process.argv[2] || "40";
    const answers = process.argv[3] || "3";
    const finish = process.argv[4] === "finish";
    const args = [
      path.join(__dirname, "load-test-olympiad.js"),
      `--base-url=${baseUrl}`,
      `--participants=${participants}`,
      `--answers=${answers}`,
      "--duplicate-every=10",
      `--finish=${finish}`
    ];
    const exitCode = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, args, { stdio: "inherit" });
      child.once("error", reject);
      child.once("exit", (code) => resolve(code));
    });
    if (exitCode !== 0) {
      process.exitCode = exitCode || 1;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
