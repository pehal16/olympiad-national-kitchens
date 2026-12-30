import { createHash } from "node:crypto";
import { readKey } from "./openai-chat.mjs";
import { openAIModel } from "../../shared/assistant-chat.mjs";
import {
  maxAssistantImageBytes,
  pngSize,
} from "../../shared/assistant-image.mjs";

const imageModel = "gpt-image-2.5-flare";
const endpoint = "https://api.openai.com/v1/responses";
const maxPayload = Math.ceil(maxAssistantImageBytes / 3) * 4 + 512 * 1024;

// Flare requires at least 655,360 pixels and sides divisible by 16.
// Keep the original aspect ratio, including when editing older cabinet PNGs.
function providerSize(width, height) {
  if (width === 768 && height === 768) return [1024, 1024];
  if (width === 1024 && height === 576) return [1280, 720];
  if (width === 576 && height === 1024) return [720, 1280];
  return [width, height];
}

async function readResult(response) {
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxPayload) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks, total).toString("utf8"));
}

function rejected(status, code, message) {
  if (status === 400 && code === "invalid_value" && /invalid size|pixel budget/i.test(message))
    return "dimensions";
  if (status === 401 || status === 403 || status === 404) return "photo_access";
  if (code === "moderation_blocked" || code === "content_policy_violation")
    return "image_restricted";
  if (status === 429) return "photo_busy";
  return "photo_unavailable";
}

export function openAIImages({
  keyFile = new URL("./.env.openai.local", import.meta.url),
  request = fetch,
} = {}) {
  const key = readKey(keyFile);
  async function generate({
    message,
    width,
    height,
    owner,
    priorImage,
    index,
    count,
    signal,
    timeout,
  }) {
    if (!key || !message || signal.aborted || timeout < 1000)
      return { reason: "photo_unavailable", charged: false };
    [width, height] = providerSize(width, height);
    const prompt = [
      "Create exactly one classroom-safe image following the teacher's description. Use realistic photography for photo requests. Preserve the requested color, quantity, camera angle, scene and layout. No extra props, captions or logos unless explicitly requested. Never depict nudity or sexual content.",
      count > 1
        ? "Produce just variant " +
          (index + 1) +
          " of " +
          count +
          ". No grid or collage."
        : "",
      priorImage
        ? "Edit the supplied image. Keep everything except the requested change."
        : "",
      message,
    ]
      .filter(Boolean)
      .join("\n");
    const input = priorImage
      ? [
          {
            role: "user",
            content: [
              { type: "input_text", text: prompt },
              {
                type: "input_image",
                image_url:
                  "data:image/png;base64," +
                  Buffer.from(priorImage).toString("base64"),
              },
            ],
          },
        ]
      : prompt;
    try {
      const response = await request(endpoint, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(Math.min(timeout, 180000)),
        ]),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + key,
        },
        body: JSON.stringify({
          model: openAIModel.id,
          input,
          store: false,
          safety_identifier: createHash("sha256")
            .update("cabinet-image:" + owner)
            .digest("hex"),
          max_output_tokens: 5500,
          parallel_tool_calls: false,
          max_tool_calls: 1,
          tools: [
            {
              type: "image_generation",
              model: imageModel,
              action: priorImage ? "edit" : "generate",
              size: width + "x" + height,
              quality: "medium",
              output_format: "png",
            },
          ],
          tool_choice: { type: "image_generation" },
        }),
      });
      if (!response.ok) {
        const data = await readResult(response).catch(() => null);
        return {
          reason: rejected(response.status, data?.error?.code, data?.error?.message),
          charged: response.status >= 500 || response.status === 408,
        };
      }
      const data = await readResult(response);
      const results =
        data?.output?.filter((v) => v.type === "image_generation_call") || [];
      const encoded = results[0]?.result;
      if (
        !data ||
        results.length !== 1 ||
        typeof encoded !== "string" ||
        !encoded
      ) {
        const refusal = data?.output?.some((v) =>
          v.content?.some((part) => part.type === "refusal"),
        );
        return {
          reason: refusal ? "image_restricted" : "invalid_image",
          charged: !refusal,
        };
      }
      const png = Buffer.from(encoded, "base64");
      const actual = pngSize(png);
      if (png.length > maxAssistantImageBytes)
        return { reason: "image_size", charged: true };
      if (!actual || actual.width !== width || actual.height !== height)
        return { reason: "invalid_image", charged: true };
      return { png, width, height, charged: true };
    } catch (error) {
      // No automatic retry. An interrupted request may already have generated a photo.
      return {
        reason: error.name === "TimeoutError" ? "timeout" : "image_connection",
        charged: true,
      };
    }
  }
  return { ready: Boolean(key), generate };
}
