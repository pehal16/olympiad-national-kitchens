import { randomInt, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const origin = "http://127.0.0.1:8188";
const checkpoint = "sd_xl_base_1.0.safetensors";
const imageSize = 768;
const pngHeader = Buffer.from("89504e470d0a1a0a", "hex");
const pngEnd = Buffer.from("0000000049454e44ae426082", "hex");
const maxDescription = 2_000;

export const maxAssistantImageBytes = Math.floor(1.8 * 1024 * 1024);

const imageCommand =
  /^(?:(?:пожалуйста|можешь|можете|please)[,\s]+)*(?:(?:нарисуй(?:те)?|изобрази(?:те)?|проиллюстрируй(?:те)?|draw|illustrate)(?=$|[\s,:.!?—–-])|(?:создай(?:те)?|сгенерируй(?:те)?|сделай(?:те)?|подготовь(?:те)?|generate|create|make)[,\s]+(?:(?:мне|одну?|a|an|one)[,\s]+)*(?:картинк[ау]|изображение|иллюстраци[юя]|рисунок|фотографию|image|illustration|picture|photo)(?=$|[\s,:.!?—–-]))/iu;

export function imageIntent(input) {
  return (
    typeof input?.message === "string" &&
    imageCommand.test(input.message.trim())
  );
}

function imageError(code, message) {
  return Object.assign(new Error(message), { code });
}

const unavailable = () =>
  imageError(
    "assistant_image_unavailable",
    "На компьютере колледжа сейчас недоступен генератор изображений.",
  );
const badResult = () =>
  imageError(
    "assistant_image_result",
    "Генератор не вернул корректное изображение. Повторите запрос.",
  );
const providerEnabled = () =>
  process.env.GKTS_ASSISTANT_IMAGE_PROVIDER === "sdxl";

async function readLimited(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) throw badResult();
  const chunks = [];
  let length = 0;
  let complete = false;
  try {
    if (Number(response.headers.get("content-length")) > limit)
      throw badResult();
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        complete = true;
        return Buffer.concat(chunks, length);
      }
      length += value.byteLength;
      if (length > limit) throw badResult();
      chunks.push(value);
    }
  } finally {
    if (!complete) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function fetchLocal(path, signal, body) {
  const response = await fetch(origin + path, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal,
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw unavailable();
  }
  return response;
}

async function requestJson(path, signal, body) {
  const response = await fetchLocal(path, signal, body);
  try {
    return JSON.parse(
      (await readLimited(response, 256 * 1024)).toString("utf8"),
    );
  } catch (error) {
    if (signal.aborted || error?.code) throw error;
    throw badResult();
  }
}

export async function imageGeneratorReady() {
  if (!providerEnabled()) return false;
  try {
    const nodes = await requestJson(
      "/object_info/CheckpointLoaderSimple",
      AbortSignal.timeout(2_000),
    );
    const values =
      nodes.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0];
    return Array.isArray(values) && values.includes(checkpoint);
  } catch {
    return false;
  }
}

function workflow(prompt) {
  return {
    loader: {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: checkpoint },
    },
    positive: {
      class_type: "CLIPTextEncode",
      inputs: { clip: ["loader", 1], text: prompt },
    },
    negative: {
      class_type: "CLIPTextEncode",
      inputs: {
        clip: ["loader", 1],
        text: "blurry, low detail, unwanted watermark, distorted anatomy, duplicate objects",
      },
    },
    latent: {
      class_type: "EmptyLatentImage",
      inputs: { width: imageSize, height: imageSize, batch_size: 1 },
    },
    sample: {
      class_type: "KSampler",
      inputs: {
        model: ["loader", 0],
        positive: ["positive", 0],
        negative: ["negative", 0],
        latent_image: ["latent", 0],
        seed: randomInt(2 ** 32),
        steps: 24,
        cfg: 6,
        sampler_name: "dpmpp_2m",
        scheduler: "karras",
        denoise: 1,
      },
    },
    decode: {
      class_type: "VAEDecode",
      inputs: { samples: ["sample", 0], vae: ["loader", 2] },
    },
    output: {
      class_type: "PreviewImage",
      inputs: { images: ["decode", 0] },
    },
  };
}

async function readPicture({ filename, subfolder, type }, signal) {
  if (
    !/^[A-Za-z0-9_-]{1,120}\.png$/u.test(filename || "") ||
    subfolder ||
    type !== "temp"
  )
    throw badResult();
  const query = new URLSearchParams({ filename, type });
  const response = await fetchLocal("/view?" + query, signal);
  if (response.headers.get("content-type")?.split(";")[0] !== "image/png") {
    await response.body?.cancel().catch(() => {});
    throw badResult();
  }
  const png = await readLimited(response, maxAssistantImageBytes);
  if (
    png.length < 33 ||
    !png.subarray(0, 8).equals(pngHeader) ||
    png.readUInt32BE(8) !== 13 ||
    png.toString("ascii", 12, 16) !== "IHDR" ||
    png.readUInt32BE(16) !== imageSize ||
    png.readUInt32BE(20) !== imageSize ||
    !png.subarray(-12).equals(pngEnd)
  )
    throw badResult();
  return png;
}

export async function generateImage(input) {
  if (!providerEnabled()) throw unavailable();
  const description =
    typeof input?.prompt === "string"
      ? input.prompt.trim()
      : String(input?.message || "")
          .trim()
          .replace(imageCommand, "")
          .replace(/^[\s,:—–-]+/u, "");
  if (!description || description.length > maxDescription)
    throw imageError(
      "assistant_image_description",
      "Опишите, что должно быть на изображении, в пределах 2000 символов.",
    );
  const signal = AbortSignal.timeout(105_000);
  let queued = false;
  try {
    const submitted = await requestJson("/prompt", signal, {
      client_id: randomUUID(),
      prompt: workflow(description),
    });
    const id = submitted?.prompt_id;
    if (typeof id !== "string" || !/^[a-f\d-]{36}$/iu.test(id))
      throw badResult();
    queued = true;
    while (!signal.aborted) {
      const history = await requestJson("/history/" + id, signal);
      const completed = history[id];
      const images = completed?.outputs?.output?.images;
      if (images?.length === 1 && images[0] && typeof images[0] === "object")
        return await readPicture(images[0], signal);
      if (
        images ||
        completed?.status?.completed ||
        completed?.status?.status_str === "error"
      )
        throw badResult();
      await delay(750, undefined, { signal });
    }
  } catch (error) {
    if (!signal.aborted) {
      if (error?.code?.startsWith("assistant_image_")) throw error;
      throw unavailable();
    }
  } finally {
    if (queued) {
      try {
        const released = await fetchLocal("/free", AbortSignal.timeout(2_500), {
          unload_models: true,
          free_memory: true,
        });
        await released.body?.cancel();
      } catch {}
    }
  }
  throw imageError(
    "assistant_image_timeout",
    "Генерация изображения заняла слишком много времени. Повторите запрос.",
  );
}
