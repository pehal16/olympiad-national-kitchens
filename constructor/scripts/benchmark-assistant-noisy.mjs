import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { development } from "./assistant-noisy-cases.mjs";
import * as intent from "../shared/assistant-intent.mjs";
import * as work from "../shared/assistant-work.mjs";
import { defaultModel } from "../shared/assistant.mjs";

const split = process.argv[2] || "development";
const modelEnabled = process.argv.includes("--model");
if (!["development", "holdout", "challenge", "all"].includes(split))
  throw new Error("Выберите development, holdout, challenge или all.");
const holdout = ["holdout", "all"].includes(split)
  ? (await import("./assistant-noisy-holdout.mjs")).holdout
  : [];
const challenge = ["challenge", "all"].includes(split)
  ? (await import("./assistant-noisy-challenge.mjs")).challenge
  : [];
const samples = {
  development,
  holdout,
  challenge,
  all: [...development, ...holdout, ...challenge],
}[split];
const model = process.env.GKTS_ASSISTANT_MODEL || defaultModel;
const baselineRevision = "242ee347266c53e573e8d83daf274dd9fc79f06d";
const repository = fileURLToPath(new URL("../../", import.meta.url));
const urls = new Map();
function baselineUrl(file) {
  if (urls.has(file)) return urls.get(file);
  const source = execFileSync(
    "git",
    ["show", baselineRevision + ":constructor/shared/" + file],
    { cwd: repository, encoding: "utf8" },
  );
  const patched = source.replaceAll(
    /from "(\.\/[a-z0-9-]+\.mjs)"/giu,
    (_whole, relative) =>
      "from " + JSON.stringify(baselineUrl(relative.slice(2))),
  );
  const url =
    "data:text/javascript;base64," + Buffer.from(patched).toString("base64");
  urls.set(file, url);
  return url;
}
const [oldIntent, oldWork] = await Promise.all(
  ["assistant-intent.mjs", "assistant-work.mjs"].map(
    (file) => import(baselineUrl(file)),
  ),
);

const telemetry = { calls: 0, milliseconds: 0, errors: 0 };
async function infer(body) {
  const start = performance.now();
  telemetry.calls++;
  try {
    const request = await fetch("http://127.0.0.1:11435/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify(body),
    });
    if (!request.ok) {
      await request.body?.cancel().catch(() => {});
      throw new Error("ollama_http_" + request.status);
    }
    const response = await request.json();
    if (!response.done || response.done_reason === "length")
      throw new Error("ollama_incomplete");
    return JSON.parse(response.response);
  } catch {
    telemetry.errors++;
    return null;
  } finally {
    telemetry.milliseconds += Math.round(performance.now() - start);
  }
}

async function choose(modules, input, allowModel) {
  const direct = modules.intent.explicitIntent(input);
  const continuation =
    !direct || ["chat", "create", "artifact"].includes(direct.action)
      ? modules.work.continueWork(input)
      : null;
  if (continuation)
    return {
      action: continuation.action,
      format: "",
      exportFormat:
        continuation.action === "create" && direct?.action === "artifact"
          ? direct.format
          : direct?.exportFormat,
      continuation,
      path: "work-continuation",
    };
  if (input.clarification?.kind === "work") {
    const originalRoute = modules.intent.explicitIntent({
      message: input.clarification.instruction,
    });
    if (originalRoute?.action === "create")
      return { ...originalRoute, path: "work-clarification" };
  }
  if (direct) return { ...direct, path: "direct" };
  if (!allowModel) return null;
  const raw = await infer(modules.intent.intentRequest(input, model));
  const parsed = modules.intent.readIntent(raw, input);
  return parsed && { ...parsed, raw, path: "model-classifier" };
}

async function observe(modules, input, allowModel = false) {
  const decision = await choose(modules, input, allowModel);
  if (!decision) return { action: "unresolved" };
  const { action, continuation, raw } = decision;
  const route = {
    action,
    path: decision.path,
    format: decision.format || "",
    exportFormat: decision.exportFormat || "",
  };
  if (!["create", "add"].includes(action)) return route;
  const clarification =
    input.clarification?.kind === "work" ? input.clarification : null;
  const instruction = clarification?.instruction || input.message;
  let brief = raw && modules.intent.readWorkBrief?.(raw.work, input);
  const job = {
    instruction,
    profile:
      continuation?.workContinuation.profile ||
      modules.work.workProfile(input.message) ||
      modules.work.workProfile(instruction) ||
      brief?.profile ||
      "",
    ...(clarification
      ? { replies: [...(clarification.replies || []), input.message] }
      : { replies: [] }),
    ...(continuation
      ? {
          contextInstruction: input.previousWork?.instruction,
          workContinuation: continuation.workContinuation,
          previousWork: input.previousWork,
        }
      : {}),
    inProject: action === "add",
    lectures: [],
  };
  let plan = modules.work.resolveWorkPlan(brief?.plan || null, job);
  if (
    !plan &&
    !raw &&
    allowModel &&
    !clarification &&
    modules.intent.readWorkBrief
  ) {
    const classified = await infer(modules.intent.intentRequest(input, model));
    if (classified?.action === "create") {
      brief = modules.intent.readWorkBrief(classified.work, input);
      if (brief) {
        job.profile ||= brief.profile;
        plan = modules.work.resolveWorkPlan(brief.plan, job);
      }
    }
  }
  if (!plan && allowModel)
    plan = modules.work.resolveWorkPlan(
      await infer(modules.work.workPlanRequest(job, model)),
      job,
    );
  return {
    ...route,
    ...(continuation ? { mode: continuation.workContinuation.mode } : {}),
    state: plan?.state || "unresolved",
    ...(plan?.state === "plan"
      ? {
          profile: plan.profile || "test",
          groups: plan.groups.map(({ topic, count, format }) => ({
            topic,
            count,
            format,
          })),
          works: new Set(plan.groups.map(({ workTitle }) => workTitle || ""))
            .size,
        }
      : {}),
  };
}

const normalize = (value) =>
  String(value || "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("ru");
function dimensions(expected, actual) {
  const fields = Object.keys(expected).filter((field) => field !== "groups");
  const result = Object.fromEntries(
    fields.map((field) => [field, expected[field] === actual[field]]),
  );
  if (expected.groups) {
    const values = (parts, key) =>
      parts?.map((group) =>
        key === "topic" ? normalize(group[key]) : group[key],
      );
    for (const [label, key] of [
      ["topic", "topic"],
      ["count", "count"],
      ["groupFormat", "format"],
    ])
      result[label] = isDeepStrictEqual(
        values(expected.groups, key),
        values(actual.groups, key),
      );
  }
  return result;
}

const totals = {
  baselineFast: {},
  currentFast: {},
  ...(modelEnabled ? { currentWithModel: {} } : {}),
};
const categories = {};
const mismatches = [];
function add(tally, label, result) {
  const score = (tally[label] ??= { correct: 0, total: 0 });
  score.total++;
  if (result) score.correct++;
}
for (const sample of samples) {
  const baseline = await observe(
    { intent: oldIntent, work: oldWork },
    sample.input,
  );
  const candidate = await observe({ intent, work }, sample.input);
  const results = { baselineFast: baseline, currentFast: candidate };
  if (modelEnabled)
    results.currentWithModel = await observe(
      { intent, work },
      sample.input,
      true,
    );
  let finalPass = false;
  for (const [mode, observed] of Object.entries(results)) {
    const parts = dimensions(sample.expected, observed);
    const correct = Object.values(parts).every(Boolean);
    for (const [name, match] of Object.entries(parts))
      add(totals[mode], name, match);
    add(totals[mode], "all", correct);
    add((categories[sample.category] ??= {}), mode, correct);
    if (mode === (modelEnabled ? "currentWithModel" : "currentFast"))
      finalPass = correct;
  }
  if (!finalPass)
    mismatches.push({
      category: sample.category,
      input: sample.input.message,
      expected: sample.expected,
      observed: results[modelEnabled ? "currentWithModel" : "currentFast"],
    });
}
console.log(
  JSON.stringify(
    {
      split,
      scope:
        "synthetic route and plan checks; validated fast plans skip model enrichment; no question generation",
      baselineRevision,
      ...(modelEnabled ? { model, telemetry } : {}),
      cases: samples.length,
      totals,
      categories,
      mismatches,
    },
    null,
    2,
  ),
);
if (telemetry.errors) process.exitCode = 1;
