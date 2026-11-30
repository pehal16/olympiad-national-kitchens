import { performance } from "node:perf_hooks";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  developmentIntents,
  holdoutIntents,
} from "./assistant-intent-cases.mjs";
import {
  explicitIntent,
  intentRequest,
  readIntent,
} from "../shared/assistant-intent.mjs";
import { defaultModel } from "../shared/assistant.mjs";

const split = process.argv[2] || "holdout";
const sets = {
  development: developmentIntents,
  holdout: holdoutIntents,
  all: [...developmentIntents, ...holdoutIntents],
};
if (!Object.hasOwn(sets, split))
  throw new Error("Допустимые наборы — development, holdout, all.");

const model = process.env.GKTS_ASSISTANT_MODEL || defaultModel;
const endpoint = "http://127.0.0.1:11435/api/generate";
const baselineRevision = "3b644bf2e6fed93aea53af2b77bf650fe61f7a26";
const repository = fileURLToPath(new URL("../../", import.meta.url));
const shared = new URL("../shared/", import.meta.url);
const git = process.platform === "win32" ? "git.exe" : "git";

async function baselineModule(file) {
  const source = execFileSync(
    git,
    ["show", baselineRevision + ":constructor/shared/" + file],
    { cwd: repository, encoding: "utf8" },
  ).replaceAll(
    /from "(\.\/[^"]+)"/gu,
    (_match, dependency) =>
      "from " + JSON.stringify(new URL(dependency, shared).href),
  );
  return import(
    "data:text/javascript;base64," + Buffer.from(source).toString("base64")
  );
}

const [{ artifactIntent }, { imageIntent }, { isNewWorkRequest }] =
  await Promise.all(
    ["assistant-artifact.mjs", "assistant-image.mjs", "assistant-work.mjs"].map(
      baselineModule,
    ),
  );

function legacyRoute(input) {
  const format = artifactIntent(input);
  if (format) return { action: "artifact", format };
  if (imageIntent(input)) return { action: "image", format: "" };
  if (isNewWorkRequest(input.message, Boolean(input.history?.length)))
    return { action: "create", format: "" };
  return { action: "chat", format: "" };
}

async function modelRoute(input) {
  const result = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(intentRequest(input, model)),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!result.ok) {
    await result.body?.cancel().catch(() => {});
    throw new Error("ollama_http_" + result.status);
  }
  const response = await result.json();
  if (!response.done || response.done_reason === "length")
    throw new Error("ollama_incomplete");
  const route = readIntent(JSON.parse(response.response), input);
  if (!route) throw new Error("invalid_route");
  return route;
}

const rollup = {
  split,
  scope:
    "synthetic routing only; previous fast predicates vs new fast predicates and real Ollama fallback",
  baselineRevision,
  model,
  total: 0,
  baselineCorrect: 0,
  candidateCorrect: 0,
  modelCalls: 0,
  modelElapsedMs: 0,
  errors: 0,
  categories: {},
  mismatches: [],
};
for (const sample of sets[split]) {
  const { category, input, expected } = sample;
  const summary = (rollup.categories[category] ??= {
    count: 0,
    baselineCorrect: 0,
    candidateCorrect: 0,
  });
  rollup.total++;
  summary.count++;
  const previous = legacyRoute(input);
  if (isDeepStrictEqual(previous, expected)) {
    rollup.baselineCorrect++;
    summary.baselineCorrect++;
  }
  let candidate = explicitIntent(input);
  if (!candidate) {
    rollup.modelCalls++;
    const start = performance.now();
    try {
      candidate = await modelRoute(input);
    } catch {
      rollup.errors++;
    } finally {
      rollup.modelElapsedMs += Math.round(performance.now() - start);
    }
  }
  if (isDeepStrictEqual(candidate, expected)) {
    rollup.candidateCorrect++;
    summary.candidateCorrect++;
  } else {
    rollup.mismatches.push({ message: input.message, expected, candidate });
  }
}
console.log(JSON.stringify(rollup, null, 2));
if (rollup.errors) process.exitCode = 1;
