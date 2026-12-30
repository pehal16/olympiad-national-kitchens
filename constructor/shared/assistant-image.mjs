import { randomInt, randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const origin = "http://127.0.0.1:8188";
const checkpoint = "sd_xl_base_1.0.safetensors";
const supportedSizes = new Set([
  "768x768",
  "1024x1024",
  "1024x768",
  "768x1024",
  "1024x576",
  "576x1024",
  "1280x720",
  "720x1280",
]);
const pngHeader = Buffer.from("89504e470d0a1a0a", "hex");
const pngEnd = Buffer.from("0000000049454e44ae426082", "hex");
const maxDescription = 2_000;
const promptIdentifier = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;

// Full-size 1024² RGB PNGs can exceed 3 MiB with lossless compression.
export const maxAssistantImageBytes = 3.25 * 1024 * 1024;

const photoStyle = /(?<!\p{L})(?:фото(?:графи\p{L}*|реал\p{L}*|сним\p{L}*|карточ\p{L}*)?|фотк\p{L}*|сним(?:ок|к\p{L}*)|photographs?|photos?|photorealistic)(?!\p{L})/iu;
const photoCommand = /^(?:(?:а|давай|пожалуйста|можешь(?: ли)?|можете(?: ли)?|теперь|мне|хочу|please)[,\s]+)*(?:сгенерир(?:уй(?:те)?|овать)|сгенирируй|созда(?:й(?:те)?|ть)|сдела(?:й(?:те)?|ть)|подготовь(?:те)?|generate|create|make|нужн[аоы]|хочется|хочу)[,\s]+(?:(?:мне|для урока|пожалуйста|одн[аоу]|дв[ае]|три|четыре|пять|\d+|a|an|one|two|three|(?:разн|качественн|красив|горизонтальн|вертикальн|реалистичн|профессиональн|цветн|портретн|предметн|фотореалистичн|учебн)\p{L}*|realistic|different|landscape|portrait)[,\s]+)*(?:фото(?:графи[ияюй]?|сним(?:ок|к[аи]))?|фотк[уаи]|сним(?:ок|к[аи])|photographs?|photos?)(?![\p{L}\d])/iu;

export function wantsPhoto(message) {
  return photoStyle.test(message) &&
    !/(?:в стиле|как|под|имитаци\p{L}*)\s+(?:акварел|рисунк|мультфильм)|(?<!\p{L})(?:без фото|не фото)|watercolou?r painting/iu.test(message);
}

const imageCommand =
  /^(?:(?:пожалуйста|можешь(?: ли)?|можете(?: ли)?|please)[,\s]+)*(?:(?:нарисуй(?:те)?|нарисовать|изобрази(?:те)?|изобразить|проиллюстрируй(?:те)?|draw|illustrate)(?=$|[\s,:.!?—–-])|(?:создай(?:те)?|сгенерируй(?:те)?|сделай(?:те)?|подготовь(?:те)?|давай сгенерируем|можно|мне нужн[аоы]|хочу|generate|create|make)[,\s]+(?:(?:мне|пожалуйста|одну?|две?|два|три|четыре|пять|\d+|a|an|one|two|three|красив(?:ую|ое|ый|ые)|учебн(?:ую|ое|ый|ые)|ч[её]тк(?:ую|ое|ий|ие)|реалистичн(?:ую|ое|ый|ые))[,\s]+)*(?:картинк[ауи]|изображени[еяй]|иллюстраци[юяиюй]|рисун(?:ок|ка|ки|ков)|фотографи[юияй]|фото|image|illustration|picture|photo)s?(?=$|[\s,:.!?—–-]))/iu;

export function imageIntent(input) {
  return (
    typeof input?.message === "string" &&
    (imageCommand.test(input.message.trim()) || photoCommand.test(input.message.trim()))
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
const transportFailure = () =>
  imageError(
    "assistant_image_transport",
    "Связь с генератором изображений прервалась.",
  );
const providerFailure = () =>
  imageError(
    "assistant_image_provider",
    "Генератор не принял задание. Повторите запрос.",
  );
const aborted = () =>
  imageError("assistant_image_cancelled", "Генерация изображения отменена.");
const resourceFailure = () =>
  imageError(
    "assistant_image_resource",
    "Генератору не хватило памяти для изображения.",
  );
const oversized = () =>
  imageError(
    "assistant_image_size",
    "Изображение превышает допустимый размер файла.",
  );
const providerEnabled = () =>
  process.env.GKTS_ASSISTANT_IMAGE_PROVIDER === "sdxl";

const imageCounts = {
  один: 1,
  одна: 1,
  одну: 1,
  одно: 1,
  два: 2,
  две: 2,
  три: 3,
  четыре: 4,
  пять: 5,
  шесть: 6,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};

export function imageOptions(input) {
  const message = String(input?.message || "");
  const dimensions = message.match(
    /(?<![\p{L}\p{N}])(\d{3,4})\s*[x×х]\s*(\d{3,4})(?!\d)/iu,
  );
  const previous = ArrayBuffer.isView(input?.priorImage)
    ? pngSize(Buffer.from(input.priorImage))
    : null;
  const previousSize = previous && previous.width + "x" + previous.height;
  let size = supportedSizes.has(previousSize) ? previousSize : wantsPhoto(message) ? "1024x1024" : "768x768";
  if (dimensions) size = dimensions[1] + "x" + dimensions[2];
  else if (/(?<!\d)16\s*:\s*9(?!\d)/u.test(message)) size = "1024x576";
  else if (/(?<!\d)9\s*:\s*16(?!\d)/u.test(message)) size = "576x1024";
  else if (/горизонтальн|альбомн|landscape|widescreen/iu.test(message))
    size = "1024x768";
  else if (
    /вертикальн|книжн\p{L}*\s+формат|портретн\p{L}*\s+(?:формат|ориентац|иллюстрац|изображен|картин|кадр)|portrait (?:orientation|format|illustration|image)/iu.test(
      message,
    )
  )
    size = "768x1024";
  if (input?.width !== undefined || input?.height !== undefined)
    size = String(input.width) + "x" + String(input.height);
  if (!supportedSizes.has(size)) {
    throw imageError(
      "assistant_image_dimensions",
      "Выберите квадратный, альбомный или портретный формат, например 1024×1024, 1280×720 или 720×1280.",
    );
  }
  const requested = message
    .match(
      /(?<![\p{L}\p{N}])(\d{1,3}|один|одна|одну|одно|два|две|три|четыре|пять|шесть|one|two|three|four|five|six)\s+(?:(?:(?:разн|учебн|качественн|красив|горизонтальн|вертикальн|реалистичн|профессиональн|цветн|портретн|предметн|фотореалистичн)\p{L}*|different|realistic)\s+)*(?:вариант\p{L}*|картин\p{L}*|изображени\p{L}*|иллюстраци\p{L}*|рисунк\p{L}*|рисунок|фотографи\p{L}*|фото|фотк\p{L}*|сним(?:ок|к\p{L}*)|photographs?|variants?|images?|illustrations?|pictures?|photos?)(?![\p{L}\p{N}])/iu,
    )?.[1]
    ?.toLowerCase();
  const count =
    input?.count ??
    (requested ? (imageCounts[requested] ?? Number(requested)) : 1);
  if (!Number.isInteger(count) || count < 1 || count > 3)
    throw imageError(
      "assistant_image_count",
      "За один запрос доступно от одного до трёх вариантов.",
    );
  const seed = input?.seed;
  if (
    seed !== undefined &&
    (!Number.isInteger(seed) || seed < 0 || seed >= 2 ** 32)
  )
    throw imageError(
      "assistant_image_description",
      "Не удалось прочитать номер варианта изображения.",
    );
  const [width, height] = size.split("x").map(Number);
  return { width, height, count, seed };
}

async function readLimited(response, limit, failure = badResult) {
  const reader = response.body?.getReader();
  if (!reader) throw badResult();
  const chunks = [];
  let length = 0;
  let complete = false;
  try {
    if (Number(response.headers.get("content-length")) > limit) throw failure();
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        complete = true;
        return Buffer.concat(chunks, length);
      }
      length += value.byteLength;
      if (length > limit) throw failure();
      chunks.push(value);
    }
  } catch (error) {
    if (error.code?.startsWith("assistant_image_")) throw error;
    throw transportFailure();
  } finally {
    if (!complete) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function fetchLocal(route, signal, body) {
  const multipart = body instanceof FormData;
  let response;
  try {
    response = await fetch(origin + route, {
      method: body ? "POST" : "GET",
      headers:
        body && !multipart ? { "Content-Type": "application/json" } : undefined,
      body: multipart ? body : body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw transportFailure();
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 429 || response.status >= 500)
      throw transportFailure();
    if (response.status === 404 && route.startsWith("/view?"))
      throw badResult();
    throw providerFailure();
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

function workflow(prompt, { width, height, seed }, priorName, input) {
  const { message, focus, avoid, photo = wantsPhoto(message) } = input;
  const overhead = photo && /вид(?: строго)? сверху|строго сверху|с высоты птичьего пол[её]та|сверху вниз|flat lay|top.down|overhead/iu.test(message);
  const style = overhead ? "(flat lay, overhead view, camera directly above:1.35), " : "";
  const emphasis = focus ? "(" + focus + (priorName ? ":1.35), " : ":1.15), ") : "";
  const graph = {
    loader: {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: checkpoint },
    },
    positive: {
      class_type: "CLIPTextEncode",
      inputs: {
        clip: ["loader", 1],
        text: photo
          ? style + "Photograph, " + emphasis + prompt + ", true-to-life textures, realistic lighting and shadows, natural color, sharp focus on the subject"
          : prompt,
      },
    },
    negative: {
      class_type: "CLIPTextEncode",
      inputs: {
        clip: ["loader", 1],
        text: (overhead ? "side view, perspective, oblique angle, " : "") +
          (avoid ? avoid + ", " : "") +
          (photo ? "drawing, painting, cartoon, CGI, plastic texture, oversaturated, collage, fake lettering, " : "") +
          "blurry, low detail, unwanted watermark, distorted anatomy, duplicate objects, nudity, explicit content",
      },
    },
    latent: {
      class_type: "EmptyLatentImage",
      inputs: { width, height, batch_size: 1 },
    },
    sample: {
      class_type: "KSampler",
      inputs: {
        model: ["loader", 0],
        positive: ["positive", 0],
        negative: ["negative", 0],
        latent_image: ["latent", 0],
        seed,
        steps: photo ? 32 : 24,
        cfg: photo ? 5.5 : priorName ? 7.5 : 6,
        sampler_name: "dpmpp_2m",
        scheduler: "karras",
        denoise: priorName ? (photo ? 0.69 : 0.76) : 1,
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
  if (priorName) {
    graph.prior = {
      class_type: "LoadImage",
      inputs: { image: priorName + " [temp]" },
    };
    graph.size = {
      class_type: "ImageScale",
      inputs: {
        image: ["prior", 0],
        upscale_method: "lanczos",
        width,
        height,
        crop: "disabled",
      },
    };
    graph.latent = {
      class_type: "VAEEncode",
      inputs: { pixels: ["size", 0], vae: ["loader", 2] },
    };
  }
  return graph;
}

export function pngSize(png) {
  if (
    png.length < 45 ||
    !png.subarray(0, 8).equals(pngHeader) ||
    png.readUInt32BE(8) !== 13 ||
    png.toString("ascii", 12, 16) !== "IHDR" ||
    !png.subarray(-12).equals(pngEnd)
  )
    return null;
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

async function readPicture({ filename, subfolder, type }, signal, options) {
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
  const png = await readLimited(response, maxAssistantImageBytes, oversized);
  const actual = pngSize(png);
  if (actual?.width !== options.width || actual.height !== options.height)
    throw badResult();
  return png;
}

async function uploadPriorImage(bytes, signal, name) {
  const data = ArrayBuffer.isView(bytes) ? Buffer.from(bytes) : null;
  const size = data && pngSize(data);
  if (
    !size ||
    data.length > maxAssistantImageBytes ||
    size.width < 1 ||
    size.height < 1 ||
    size.width * size.height > 4_000_000
  )
    throw imageError(
      "assistant_image_prior",
      "Откройте сохранённое PNG ещё раз.",
    );
  const form = new FormData();
  form.set("image", new Blob([data], { type: "image/png" }), name);
  form.set("type", "temp");
  const uploaded = await requestJson("/upload/image", signal, form);
  if (
    uploaded?.name !== name ||
    uploaded?.subfolder ||
    uploaded?.type !== "temp"
  )
    throw badResult();
}

async function cleanupPriorImage(name) {
  if (!/^[a-f0-9-]+\.png$/u.test(name) || !process.env.LOCALAPPDATA) return;
  const directory = path.join(
    process.env.LOCALAPPDATA,
    "GKTSImageAssistant-v046",
    "runtime-data",
    "temp",
  );
  await unlink(path.join(directory, name)).catch(() => {});
}

async function postControl(route, body) {
  try {
    const response = await fetchLocal(route, AbortSignal.timeout(1_500), body);
    await response.body?.cancel();
  } catch {}
}

export async function cancelImage(id) {
  if (!promptIdentifier.test(id || "")) return;
  await postControl("/queue", { delete: [id] });
  await postControl("/interrupt", { prompt_id: id });
}

async function retryConnection(operation, signal) {
  try {
    return await operation();
  } catch (error) {
    if (error.code !== "assistant_image_transport") throw error;
    await delay(500, undefined, { signal });
    return operation();
  }
}

export async function generateImage(input) {
  if (!providerEnabled()) throw unavailable();
  const translation =
    typeof input?.prompt === "string" ? input.prompt.trim() : "";
  const description =
    translation ||
    String(input?.message || "")
      .trim()
      .replace(photoCommand, "")
      .replace(imageCommand, "")
      .replace(/^[\s,:—–-]+/u, "");
  if (!description || description.length > maxDescription)
    throw imageError(
      "assistant_image_description",
      "Опишите, что должно быть на изображении, в пределах 2000 символов.",
    );
  const options = imageOptions(input);
  options.seed ??= randomInt(2 ** 32);
  const deadline = AbortSignal.timeout(input.timeoutMs ?? 105_000);
  const signal = input.signal
    ? AbortSignal.any([deadline, input.signal])
    : deadline;
  const id = randomUUID();
  const priorName = input.priorImage ? id + ".png" : null;
  let queued = false;
  let submissionStarted = false;
  let acceptUnknown = false;
  try {
    if (priorName) await uploadPriorImage(input.priorImage, signal, priorName);
    try {
      submissionStarted = true;
      const submitted = await requestJson("/prompt", signal, {
        client_id: randomUUID(),
        prompt_id: id,
        prompt: workflow(description, options, priorName, input),
      });
      if (submitted?.prompt_id !== id) throw badResult();
    } catch (error) {
      if (error.code !== "assistant_image_transport") throw error;
      // The provider may already have accepted the caller's prompt ID.
      // Poll that ID after a lost response so the same image is generated once.
      acceptUnknown = true;
    }
    queued = true;
    input.onStage?.({ stage: "rendering", promptId: id, ...options });
    let emptyPolls = 0;
    while (!signal.aborted) {
      const history = await retryConnection(
        () => requestJson("/history/" + id, signal),
        signal,
      );
      const completed = history[id];
      const images = completed?.outputs?.output?.images;
      if (images?.length === 1 && images[0] && typeof images[0] === "object") {
        input.onStage?.({ stage: "saving", promptId: id, ...options });
        return await retryConnection(
          () => readPicture(images[0], signal, options),
          signal,
        );
      }
      if (completed?.status?.status_str === "error") {
        const details = JSON.stringify(completed.status.messages || []);
        if (
          /out of memory|outofmemory|cudamalloc|allocation failed/iu.test(
            details,
          )
        )
          throw resourceFailure();
        throw providerFailure();
      }
      if (
        images ||
        completed?.status?.completed ||
        completed?.status?.status_str === "error"
      )
        throw badResult();
      if (!completed && acceptUnknown && ++emptyPolls === 3) {
        const queue = await retryConnection(
          () => requestJson("/queue", signal),
          signal,
        );
        if (
          Array.isArray(queue?.queue_pending) &&
          Array.isArray(queue?.queue_running) &&
          ![...queue.queue_pending, ...queue.queue_running].some(
            (item) => item?.[1] === id,
          )
        ) {
          const recovered = await retryConnection(
            () => requestJson("/history/" + id, signal),
            signal,
          );
          if (!recovered[id]) throw transportFailure();
        }
        acceptUnknown = false;
      }
      await delay(750, undefined, { signal });
    }
  } catch (error) {
    if (!signal.aborted) {
      if (error?.code?.startsWith("assistant_image_")) throw error;
      throw badResult();
    }
  } finally {
    if (signal.aborted && submissionStarted) await cancelImage(id);
    if (queued)
      await postControl("/free", { unload_models: true, free_memory: true });
    if (priorName) await cleanupPriorImage(priorName);
  }
  if (input.signal?.aborted) throw aborted();
  throw imageError(
    "assistant_image_timeout",
    "Генерация изображения заняла слишком много времени. Повторите запрос.",
  );
}
