import assert from "node:assert/strict";
import test from "node:test";
import {
  generateImage,
  imageGeneratorReady,
  imageIntent,
  maxAssistantImageBytes,
} from "../shared/assistant-image.mjs";

const loopback = "http://127.0.0.1:8188";
const promptId = "6ccf5ac0-3952-404c-ae84-82737b80f42f";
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
  return t.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    assert.equal(target.origin, loopback);
    if (target.pathname === "/prompt") {
      assert.equal(options.method, "POST");
      const { prompt } = JSON.parse(options.body);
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
  const result = await generateImage({
    message: "Нарисуй глобус",
    prompt: "A diagram of a globe",
  });
  assert.ok(result instanceof Uint8Array);
  assert.deepEqual(Buffer.from(result), png);
  assert.equal(network.mock.callCount(), 4);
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
    code: "assistant_image_result",
  });
});
