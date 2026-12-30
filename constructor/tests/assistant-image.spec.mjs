import assert from "node:assert/strict";
import test from "node:test";
import {
  generateImage,
  imageOptions,
  imageGeneratorReady,
  imageIntent,
  wantsPhoto,
  maxAssistantImageBytes,
} from "../shared/assistant-image.mjs";

import { explicitIntent } from "../shared/assistant-intent.mjs";
import { webImageRequest } from "../server/assistant-web-images.mjs";
import { historyWireBytes } from "../shared/assistant-history.mjs";

test("photo requests, internet searches, prior image edits and text remain distinct", () => {
  const previousPicture = { id: "prior" };
  for (const message of [
    "Сгенерируй качественную фотографию борща",
    "Сделай две реалистичные фотографии шарлотки на белом фоне",
    "Сгенерируй фотографи пекарни",
    "Можешь сделать вертикальный снимок кофейни?",
    "Create a realistic photo of a castle",
  ]) {
    assert.equal(imageIntent({message}), true, message);
    assert.equal(wantsPhoto(message), true, message);
    assert.equal(webImageRequest(message), null, message);
    const decision = explicitIntent({message, previousPicture});
    assert.equal(decision?.action, "image", message);
    assert.ok(!decision.reviseImage, message);
  }
  assert.ok(explicitIntent({message:"На этой фотографии замени фон на синий", previousPicture}).reviseImage);
  assert.equal(imageIntent({message:"Найди в интернете фото крема"}), false);
  assert.equal(imageIntent({message:"Как лучше сделать фото?"}), false);
  assert.equal(wantsPhoto("Нарисуй акварельный пейзаж"), false);
  assert.equal(imageOptions({message:"Сгенерируй фото трех яблок"}).width, 1024);
  assert.equal(imageOptions({message:"Сделай две реалистичные фотографии"}).count, 2);
  assert.equal(imageOptions({message:"Создай фото для презентации 16:9"}).height, 576);
  assert.ok(maxAssistantImageBytes > 3 * 1024 * 1024);
  assert.ok(Math.ceil(maxAssistantImageBytes / 3) * 4 + 4096 < historyWireBytes);
});

const loopback = "http://127.0.0.1:8188";
const image = {
  filename: "ComfyUI_temp_pic_00001_.png",
  subfolder: "",
  type: "temp",
};
const header = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000300000003000802000000",
  "hex",
);
const png = Buffer.concat([
  header,
  Buffer.alloc(4),
  Buffer.from("0000000049454e44ae426082", "hex"),
]);

function config(t, value) {
  const previous = process.env.GKTS_ASSISTANT_IMAGE_PROVIDER;
  t.after(() => {
    if (previous === undefined)
      delete process.env.GKTS_ASSISTANT_IMAGE_PROVIDER;
    else process.env.GKTS_ASSISTANT_IMAGE_PROVIDER = previous;
  });
  if (value === undefined) delete process.env.GKTS_ASSISTANT_IMAGE_PROVIDER;
  else process.env.GKTS_ASSISTANT_IMAGE_PROVIDER = value;
}

test("drawing commands are distinct from requests for tasks and documents", () => {
  assert.equal(
    imageIntent({ message: "Пожалуйста, нарисуй акварельный натюрморт." }),
    true,
  );
  assert.equal(
    imageIntent({ message: "Сгенерируй картинку школьной мастерской" }),
    true,
  );
  assert.equal(
    imageIntent({ message: "Create an illustration of a classroom" }),
    true,
  );
  assert.equal(imageIntent({ message: "Составь тест с изображением" }), false);
  assert.equal(imageIntent({ message: "Сделай файл с иллюстрациями" }), false);
  assert.equal(imageIntent({ message: "Что нарисовать к уроку?" }), false);
  assert.equal(imageIntent({ message: "Можешь нарисовать яблоко?" }), true);
  assert.equal(imageIntent({ message: "Сделайте красивую иллюстрацию" }), true);
  assert.equal(imageIntent({ message: "Мне нужна картинка яблока" }), true);
  assert.equal(
    imageIntent({ message: "Не рисуй картинку, а объясни процесс" }),
    false,
  );
});

test("image options keep explicit layout and count distinct from object count", () => {
  assert.deepEqual(
    imageOptions({ message: "Нарисуй три яблока в формате 16:9" }),
    {
      width: 1024,
      height: 576,
      count: 1,
      seed: undefined,
    },
  );
  assert.deepEqual(
    imageOptions({ message: "Сделай два варианта, 768×1024", seed: 123 }),
    {
      width: 768,
      height: 1024,
      count: 2,
      seed: 123,
    },
  );
  assert.deepEqual(
    imageOptions({ message: "Сделай портретную иллюстрацию для урока" }),
    { width: 768, height: 1024, count: 1, seed: undefined },
  );
  assert.throws(() => imageOptions({ message: "Нарисуй пять картинок" }), {
    code: "assistant_image_count",
  });
  assert.throws(() => imageOptions({ message: "Нарисуй яблоко в 2048x2048" }), {
    code: "assistant_image_dimensions",
  });
});

test("the image worker stays disabled unless its local provider is configured", async (t) => {
  config(t, undefined);
  const network = t.mock.method(globalThis, "fetch", () => {
    assert.fail("A disabled provider must not be contacted");
  });
  assert.equal(await imageGeneratorReady(), false);
  await assert.rejects(generateImage({ message: "Нарисуй глобус" }), {
    code: "assistant_image_unavailable",
  });
  assert.equal(network.mock.callCount(), 0);
});

test("readiness requires the pinned SDXL model", async (t) => {
  config(t, "sdxl");
  let models = ["other.safetensors"];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, loopback + "/object_info/CheckpointLoaderSimple");
    assert.equal(options.redirect, "error");
    return Response.json({
      CheckpointLoaderSimple: { input: { required: { ckpt_name: [models] } } },
    });
  });
  assert.equal(await imageGeneratorReady(), false);
  models = ["sd_xl_base_1.0.safetensors"];
  assert.equal(await imageGeneratorReady(), true);
});

function provider(t, output, readImage) {
  let promptId;
  return t.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    assert.equal(target.origin, loopback);
    if (target.pathname === "/prompt") {
      assert.equal(options.method, "POST");
      const submitted = JSON.parse(options.body);
      const { prompt } = submitted;
      promptId = submitted.prompt_id;
      assert.match(promptId, /^[a-f0-9-]{36}$/u);
      assert.equal(
        prompt.loader.inputs.ckpt_name,
        "sd_xl_base_1.0.safetensors",
      );
      assert.equal(prompt.positive.inputs.text, "A diagram of a globe");
      assert.equal(prompt.latent.inputs.batch_size, 1);
      assert.equal(prompt.latent.inputs.width, 768);
      assert.equal(prompt.output.class_type, "PreviewImage");
      return Response.json({ prompt_id: promptId });
    }
    if (target.pathname === "/history/" + promptId)
      return Response.json({
        [promptId]: { outputs: { output: { images: [output] } } },
      });
    if (target.pathname === "/free") {
      assert.equal(options.method, "POST");
      assert.deepEqual(JSON.parse(options.body), {
        unload_models: true,
        free_memory: true,
      });
      return new Response(null);
    }
    assert.equal(target.pathname, "/view");
    assert.equal(target.searchParams.get("filename"), image.filename);
    assert.equal(target.searchParams.get("type"), "temp");
    return readImage();
  });
}

test("a request queues a fixed workflow and reads a single bounded PNG", async (t) => {
  config(t, "sdxl");
  const network = provider(
    t,
    image,
    () => new Response(png, { headers: { "Content-Type": "image/png" } }),
  );
  const stages = [];
  const result = await generateImage({
    message: "Нарисуй глобус",
    prompt: "A diagram of a globe",
    seed: 17,
    onStage: (stage) => stages.push(stage),
  });
  assert.ok(result instanceof Uint8Array);
  assert.deepEqual(Buffer.from(result), png);
  assert.equal(network.mock.callCount(), 4);
  assert.deepEqual(
    stages.map((stage) => stage.stage),
    ["rendering", "saving"],
  );
  assert.equal(stages[0].promptId, stages[1].promptId);
  assert.equal(stages[0].seed, 17);
});

test("the provider rejects unexpected filenames and oversized responses", async (t) => {
  config(t, "sdxl");
  const escaped = provider(t, { ...image, filename: "../external.png" }, () => {
    assert.fail("An unsafe filename must never be fetched");
  });
  await assert.rejects(generateImage({ prompt: "A diagram of a globe" }), {
    code: "assistant_image_result",
  });
  assert.equal(escaped.mock.callCount(), 3);
  escaped.mock.restore();
  provider(
    t,
    image,
    () =>
      new Response(Buffer.alloc(maxAssistantImageBytes + 1), {
        headers: { "Content-Type": "image/png" },
      }),
  );
  await assert.rejects(generateImage({ prompt: "A diagram of a globe" }), {
    code: "assistant_image_size",
  });
});

test("a lost submit acknowledgment and a temporary history failure keep one provider job", async (t) => {
  config(t, "sdxl");
  let promptId;
  let submits = 0;
  let history = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === loopback + "/prompt") {
      submits += 1;
      promptId = JSON.parse(options.body).prompt_id;
      throw new TypeError("socket closed after submit");
    }
    if (url === loopback + "/history/" + promptId) {
      if (++history === 1) return new Response(null, { status: 503 });
      return Response.json({
        [promptId]: { outputs: { output: { images: [image] } } },
      });
    }
    if (url.startsWith(loopback + "/view?"))
      return new Response(png, { headers: { "Content-Type": "image/png" } });
    assert.equal(url, loopback + "/free");
    return new Response(null);
  });
  assert.deepEqual(await generateImage({ prompt: "A globe" }), png);
  assert.equal(submits, 1);
  assert.equal(history, 2);
});

test("owned prior images use a fixed edit graph and cancellation targets only their prompt", async (t) => {
  config(t, "sdxl");
  const aborter = new AbortController();
  const controls = [];
  let filename;
  let promptId;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === loopback + "/upload/image") {
      assert.equal(options.body.get("type"), "temp");
      const uploaded = options.body.get("image");
      filename = uploaded.name;
      assert.match(filename, /^[a-f0-9-]{36}\.png$/u);
      assert.deepEqual(Buffer.from(await uploaded.arrayBuffer()), png);
      return Response.json({ name: filename, subfolder: "", type: "temp" });
    }
    if (url === loopback + "/prompt") {
      const submitted = JSON.parse(options.body);
      const { prompt } = submitted;
      promptId = submitted.prompt_id;
      assert.equal(prompt.prior.inputs.image, filename + " [temp]");
      assert.equal(prompt.latent.class_type, "VAEEncode");
      assert.equal(prompt.size.inputs.width, 768);
      assert.equal(prompt.sample.inputs.denoise, 0.76);
      assert.equal(prompt.sample.inputs.cfg, 7.5);
      return Response.json({ prompt_id: promptId });
    }
    if (url === loopback + "/history/" + promptId) {
      aborter.abort();
      throw new DOMException("cancelled", "AbortError");
    }
    controls.push([new URL(url).pathname, JSON.parse(options.body)]);
    return new Response(null);
  });
  await assert.rejects(
    generateImage({
      prompt: "Keep the globe and use a blue background",
      priorImage: png,
      signal: aborter.signal,
    }),
    { code: "assistant_image_cancelled" },
  );
  assert.deepEqual(controls, [
    ["/queue", { delete: [promptId] }],
    ["/interrupt", { prompt_id: promptId }],
    ["/free", { unload_models: true, free_memory: true }],
  ]);
});
