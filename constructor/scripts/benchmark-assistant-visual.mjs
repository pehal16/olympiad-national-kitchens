import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  diagramQualityCases,
  illustrationQualityCases,
} from "./assistant-visual-cases.mjs";
import {
  diagramMarkup,
  readDiagram,
  renderDiagram,
} from "../shared/assistant-diagram.mjs";
import {
  generateImage,
  imageGeneratorReady,
  imageOptions,
  maxAssistantImageBytes,
} from "../shared/assistant-image.mjs";

const signature = Buffer.from("89504e470d0a1a0a", "hex");
const defaultOutput = fileURLToPath(
  new URL("../../storage/assistant-visual-benchmark/", import.meta.url),
);
const expectedHost = "DESKTOP-SF3K6M4";

// Fixed English descriptions isolate SDXL from intent routing and translation.
// Keep both splits together, with the same seed rule for every comparison.
const scenes = [
  "Square watercolor still life, exactly one whole green apple next to one cut half of a green apple, on a light plain table, fine visible paper grain, no lettering or other fruit.",
  "Horizontal photorealistic still life, one plain white cup next to one blue plate on a wooden table, simple composition, soft natural light, no lettering.",
  "Portrait minimalist illustration, one yellow pear centered on a solid dark navy blue background, clean shapes, no people or lettering.",
  "Monochrome graphite pencil sketch on off-white paper, exactly one simple key on the left and one closed padlock on the right, separate objects, a simple classroom illustration.",
  "Minimalist still life, exactly one red ceramic mug centered against an empty light background, clean soft lighting and single subject.",
  "Clean pedagogical two-dimensional vector-style illustration on white: exactly two identical disks side by side, the left disk whole and the right disk divided into exactly two semicircles by a single straight line, no markings, no labels, no shadows.",
  "Wide horizontal realistic interior photo, an empty college teaching kitchen, clean white countertops, neutral floor and natural light, no people, no text, no signs or logos.",
  "Square clean product illustration, exactly two closed plain books side by side, one red book and one green book with blank covers, white background, no lettering.",
  "Educational landscape illustration, flat blue sea reaching the horizon, one small sailboat on the left and orange sun on the right, clear clean composition.",
  "Overhead still-life photograph, exactly one ripe red tomato and exactly one small herb sprig on a pale plain plate, light natural background, no text.",
  "Light watercolor illustration, one whole orange fruit on the left and one cut orange half on the right showing its interior, pure white background.",
  "Horizontal product photograph, exactly one plain green notebook and one yellow pencil next to it on a light background, soft natural lighting.",
  "Tall vertical portrait illustration, exactly one autumn maple leaf centered on a warm gray matte background, plain and uncluttered, no writing.",
  "Quiet illustrated cover scene, sunrise, a school silhouette on the left and exactly one bicycle near the front entrance, no people or words.",
  "Minimal flat vector-style educational image, exactly one solid red triangle centered on pure white background, no lines except its edges, no other shapes, no shadows, no labels.",
  "Realistic instructional specimen photograph, exactly three solid white cubes of equal size in one horizontal row against a dark tabletop, front three-quarter perspective, all cubes fully visible.",
  "Still-life illustration in natural light, one beige earthenware jug and one yellow lemon to the right of the jug, plain simple background, no people or text.",
  "Square soft autumn photograph, one sharp bright orange leaf in the center of the frame with a blurred tree-lined walkway behind it, no other foreground objects.",
  "Quiet watercolor still life, one empty vase in the center and one small blue saucer in front of it, light paper backdrop, no letters.",
  "Simple flat classroom figure on a pure white background: exactly one yellow circle vertically above exactly one green square, only these two separated shapes, no other geometry, no shadows, no letters.",
];

function requestArgs(args) {
  const [mode, out = defaultOutput, limit = "20", budget = "300000"] = args;
  const count = Number(limit);
  const milliseconds = Number(budget);
  if (
    !["diagram", "illustration"].includes(mode) ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > 20 ||
    !Number.isSafeInteger(milliseconds) ||
    milliseconds < 1000 ||
    milliseconds > 300000
  )
    throw Error(
      "Usage: node constructor/scripts/benchmark-assistant-visual.mjs diagram|illustration [report-folder] [cases 1–20] [budget-ms 1000–300000]",
    );
  return { mode, out: path.resolve(out), count, milliseconds };
}

function rubricSpec(fixture) {
  const { kind, expected } = fixture;
  const title =
    expected.title ||
    {
      flow: "Учебная схема",
      card: "Учебная карточка",
      chart: "Учебный график",
    }[kind];
  if (kind === "flow") {
    const nodes = expected.labels.map((label, index) => ({
      label,
      id: "p" + index,
    }));
    const edges = expected.edges.map(([from, to]) => ({
      from: nodes[from].id,
      to: nodes[to].id,
    }));
    return { kind, title, nodes, edges };
  }
  if (kind === "card")
    return { kind, title, items: expected.labels.map((label) => ({ label })) };
  return {
    kind,
    title,
    unit: expected.unit || "",
    values: expected.values.map((value, index) => ({
      label: expected.labels[index],
      value,
    })),
  };
}

function checkRubric(spec, fixture) {
  const { kind, expected } = fixture;
  if (spec.kind !== kind || (expected.title && spec.title !== expected.title))
    return false;
  const labels = (
    kind === "flow" ? spec.nodes : kind === "card" ? spec.items : spec.values
  ).map(({ label }) => label);
  if (JSON.stringify(labels) !== JSON.stringify(expected.labels)) return false;
  if (kind === "flow") {
    const ids = spec.nodes.map(({ id }) => id);
    const edges = spec.edges.map(({ from, to }) => [
      ids.indexOf(from),
      ids.indexOf(to),
    ]);
    return JSON.stringify(edges) === JSON.stringify(expected.edges);
  }
  if (kind === "chart") {
    return (
      (expected.unit === undefined || expected.unit === spec.unit) &&
      JSON.stringify(spec.values.map(({ value }) => value)) ===
        JSON.stringify(expected.values)
    );
  }
  return true;
}

async function savePng(directory, id, png, width, height) {
  if (
    png.length < 33 ||
    png.length > maxAssistantImageBytes ||
    !png.subarray(0, 8).equals(signature) ||
    png.readUInt32BE(16) !== width ||
    png.readUInt32BE(20) !== height
  )
    throw Error("PNG dimensions, size or signature failed");
  const filename = id + ".png";
  await writeFile(path.join(directory, filename), png, { flag: "wx" });
  return { filename, width, height, bytes: png.length };
}

async function diagramCase(fixture, directory, signal) {
  const raw = rubricSpec(fixture);
  const normalized = readDiagram(raw);
  if (!normalized || !checkRubric(normalized, fixture))
    throw Error("diagram_rubric");
  // Test the prompt-aware validator separately so a recognizer mistake cannot
  // be concealed by a successful renderer check on the reference fixture.
  const promptValidation = Boolean(
    readDiagram(raw, { message: fixture.prompt }),
  );
  const expected = diagramMarkup(normalized);
  const png = await renderDiagram(normalized, { signal });
  return {
    promptValidation,
    files: [
      await savePng(
        directory,
        fixture.id,
        png,
        expected.width,
        expected.height,
      ),
    ],
  };
}

async function illustrationCase(fixture, index, directory, signal) {
  if (scenes.length !== illustrationQualityCases.length)
    throw Error("scene_count");
  const [width, height] = fixture.expected.size || [768, 768];
  const count = fixture.expected.count || 1;
  const intended = imageOptions({ message: fixture.prompt });
  const optionsMatch =
    intended.width === width &&
    intended.height === height &&
    intended.count === count;
  const files = [];
  for (let variant = 0; variant < count; variant++) {
    const seed = 20261130 + 100 * index + variant;
    const start = performance.now();
    try {
      const png = await generateImage({
        message: fixture.prompt,
        prompt: scenes[index],
        width,
        height,
        count: 1,
        seed,
        signal,
        timeoutMs: 50_000,
      });
      files.push({
        seed,
        ...(await savePng(
          directory,
          fixture.id + "-" + (variant + 1),
          png,
          width,
          height,
        )),
        ms: Math.round(performance.now() - start),
      });
    } catch (error) {
      files.push({
        seed,
        error: error.code || error.message,
        ms: Math.round(performance.now() - start),
      });
      if (signal.aborted) break;
    }
  }
  return {
    optionsMatch,
    files,
    complete: files.length === count && files.every((file) => !file.error),
  };
}

function percentile(values, ratio) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * ratio) - 1];
}

async function main() {
  const { mode, out, count, milliseconds } = requestArgs(process.argv.slice(2));
  const images = mode === "illustration";
  if (
    images &&
    (process.env.COMPUTERNAME !== expectedHost ||
      !(await imageGeneratorReady()))
  )
    throw Error(
      "A real illustration check requires the configured iRU provider.",
    );
  const fixtures = (
    images ? illustrationQualityCases : diagramQualityCases
  ).slice(0, count);
  await mkdir(out, { recursive: true });
  const directory = await mkdtemp(path.join(out, mode + "-"));
  const signal = AbortSignal.timeout(milliseconds);
  const started = performance.now();
  const cases = [];
  for (const [index, fixture] of fixtures.entries()) {
    if (signal.aborted) break;
    const stamp = performance.now();
    let result;
    try {
      result = images
        ? await illustrationCase(fixture, index, directory, signal)
        : await diagramCase(fixture, directory, signal);
    } catch (error) {
      result = { error: error.code || error.message, files: [] };
    }
    const entry = {
      id: fixture.id,
      split: fixture.split,
      kind: fixture.kind,
      ...result,
      ms: Math.round(performance.now() - stamp),
    };
    cases.push(entry);
    console.log(JSON.stringify(entry));
  }
  const files = cases
    .flatMap((entry) => entry.files)
    .filter((file) => !file.error);
  const passing = cases.filter(
    (entry) => !entry.error && entry.complete !== false,
  );
  const imageTimes = files.map(({ ms }) => ms).filter(Number.isFinite);
  const result = {
    mode,
    directory,
    tried: cases.length,
    total: fixtures.length,
    passed: passing.length,
    files: files.length,
    promptValidation: images
      ? undefined
      : cases.filter((entry) => entry.promptValidation).length,
    optionsMatch: images
      ? cases.filter((entry) => entry.optionsMatch).length
      : undefined,
    imageP50Ms: images ? percentile(imageTimes, 0.5) : undefined,
    imageP95Ms: images ? percentile(imageTimes, 0.95) : undefined,
    durationMs: Math.round(performance.now() - started),
    sealed: {
      tried: cases.filter((entry) => entry.split === "sealed").length,
      passed: passing.filter((entry) => entry.split === "sealed").length,
    },
    cases,
  };
  await writeFile(
    path.join(directory, "result.json"),
    JSON.stringify(result, null, 2) + "\n",
    { flag: "wx" },
  );
  console.log(JSON.stringify({ ...result, cases: undefined }));
  if (passing.length < fixtures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
