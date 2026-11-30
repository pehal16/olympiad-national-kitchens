import assert from "node:assert/strict";
import test from "node:test";
import {
  diagramMarkup,
  diagramRendererReady,
  diagramRequest,
  readDiagram,
  renderDiagram,
} from "../shared/assistant-diagram.mjs";

const water = {
  kind: "flow",
  title: "Круговорот воды",
  subtitle: "Последовательность процессов",
  nodes: [
    { id: "a", label: "Испарение" },
    { id: "b", label: "Конденсация" },
    { id: "c", label: "Осадки" },
  ],
  edges: [
    { from: "a", to: "b", label: "Подъём пара" },
    { from: "b", to: "c" },
    { from: "c", to: "a" },
  ],
};
const chart = {
  kind: "chart",
  title: "Изменение температуры",
  subtitle: "Показания учебного датчика",
  unit: "°C",
  values: [
    { label: "Январь", value: -6 },
    { label: "Февраль", value: 2.5 },
  ],
};
const card = {
  kind: "card",
  title: "Элементы сигнала",
  items: [
    {
      label: "Амплитуда",
      details: "Максимальное отклонение от среднего значения.",
    },
  ],
};

test("diagram schema preserves valid cycles and rejects missing arrow targets or duplicate node IDs", () => {
  const input = { message: "Блоки: «Испарение», «Конденсация», «Осадки»." };
  const actual = readDiagram(water, input);
  assert.equal(actual.edges.length, 3);
  assert.equal(actual.edges[0].label, "Подъём пара");
  assert.equal(
    readDiagram(water, { message: "Узлы: «Подземный сток»." }),
    null,
  );
  assert.equal(
    readDiagram({
      ...water,
      nodes: [water.nodes[0], water.nodes[0]],
      edges: water.edges,
    }),
    null,
  );
  assert.equal(
    readDiagram({ ...water, edges: [{ from: "a", to: "missing" }] }),
    null,
  );
  const request = diagramRequest({ message: input.message }, "qwen");
  assert.equal(request.model, "qwen");
  assert.deepEqual(request.format.properties.kind.enum, [
    "flow",
    "card",
    "chart",
  ]);
  assert.equal(JSON.parse(request.prompt).message, input.message);
});

test("chart values remain exact and preserve negative values as negative bars", () => {
  const input = { message: "Сделай диаграмму.\nЯнварь — -6; Февраль: 2,5" };
  const result = readDiagram(chart, input);
  assert.deepEqual(result.values, chart.values);
  const inline = {
    message:
      "Сделай диаграмму температур. Единица — °C. Январь: -6; Февраль: 2,5.",
  };
  assert.deepEqual(readDiagram(chart, inline).values, chart.values);
  assert.equal(
    readDiagram({ ...chart, values: chart.values.slice(1) }, inline),
    null,
  );
  assert.equal(
    readDiagram(
      { ...chart, values: [{ label: "Январь", value: 6 }, chart.values[1]] },
      input,
    ),
    null,
  );
  assert.equal(
    readDiagram({ ...chart, values: [{ label: "Январь", value: Infinity }] }),
    null,
  );
  const html = diagramMarkup(result).html;
  assert.match(html, /bar negative/u);
  assert.match(html, /-6 °C/u);
  assert.match(html, /2,5 °C/u);
});

test("diagram renderer treats all model text as inert", () => {
  const source = {
    ...card,
    title: '<script src="https://example.com"></script>',
    items: [{ label: "<img onerror='bad()'>", details: "Текст & детали" }],
  };
  const { html } = diagramMarkup(source);
  assert.doesNotMatch(html, /<script|<img/u);
  assert.match(html, /&lt;script/u);
  assert.match(html, /Текст &amp; детали/u);
  assert.match(html, /default-src 'none'/u);
});

test(
  "real Chromium draws every supported layout as a bounded PNG",
  {
    skip: !diagramRendererReady(),
  },
  async () => {
    for (const spec of [water, chart, card]) {
      const expected = diagramMarkup(spec);
      const png = await renderDiagram(spec);
      assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert.equal(png.readUInt32BE(16), expected.width);
      assert.equal(png.readUInt32BE(20), expected.height);
      assert.ok(png.length > 6000);
    }
  },
);
