import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../server/store.mjs";
import { createPhotoQuota } from "../server/assistant-photo-quota.mjs";
import { openAIImages } from "../ops/windows-assistant/openai-image.mjs";
import { generateIntentChat } from "../ops/windows-assistant/worker.mjs";

function folder(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "cabinet-photo-quota-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function from(peer, header) {
  return {
    socket: { remoteAddress: peer },
    get: (key) => (key === "x-real-ip" ? header : null),
  };
}

test("five photos per external IP in seven rolling days, shared across accounts, restart and connection forms", (t) => {
  let store;
  t.after(() => store?.close());
  const dir = folder(t);
  let now = 1770000000000;
  store = new Store(dir);
  let ledger = createPhotoQuota(store, () => now);
  const address = "192.0.2.4";
  const a = ledger.bucket(from("127.0.0.1", address));
  assert.equal(a, ledger.bucket(from("::ffff:192.0.2.4", "192.0.2.5")));
  assert.equal(a, ledger.bucket(from("::1", "::ffff:c000:204")));
  assert.notEqual(a, ledger.bucket(from("::1", "192.0.2.5")));
  assert.equal(
    ledger.bucket(from("2001:db8::1")),
    ledger.bucket(from("2001:0db8:0:0::1")),
  );
  const one = { id: "one", actor: "teacher", photoBucket: a };
  assert.ok(ledger.reserve(one, 3));
  assert.throws(() => ledger.reserve(one, 1));
  ledger.settle(one, 2);
  assert.throws(() => ledger.settle(one, 0));
  assert.equal(ledger.status(a).remaining, 3);
  now += 1000;
  store.close();
  store = new Store(dir);
  ledger = createPhotoQuota(store, () => now);
  assert.equal(ledger.bucket(from("127.0.0.1", address)), a);
  assert.ok(ledger.reserve({ id: "two", actor: "owner", photoBucket: a }, 3));
  const next = { id: "three", actor: "other", photoBucket: a };
  assert.equal(ledger.status(a).remaining, 0);
  assert.equal(ledger.reserve(next, 1), false);
  const different = ledger.bucket(from("127.0.0.1", "198.51.100.9"));
  assert.equal(ledger.status(different).remaining, 5);
  const refund = { id: "refund", photoBucket: different };
  assert.ok(ledger.reserve(refund, 1));
  ledger.settle(refund, 0);
  assert.equal(ledger.status(different).remaining, 5);
  assert.ok(
    !JSON.stringify(
      store.db.prepare("SELECT * FROM assistant_photo_quota").all(),
    ).includes(address),
  );
  now = ledger.status(a).nextAt - 1;
  assert.equal(ledger.reserve(next, 1), false);
  now++;
  assert.equal(ledger.status(a).remaining, 2);
  assert.equal(ledger.reserve(next, 3), false);
  assert.equal(ledger.reserve(next, 2), true);
  now += 1000;
  assert.equal(ledger.status(a).remaining, 3);
});

test("the photo adapter pins a single OpenAI tool, strips context, and never retries a denial", async (t) => {
  let calls = 0;
  const keyFile = path.join(folder(t), "fixture.env");
  const request = async (endpoint, options) => {
    calls++;
    assert.equal(endpoint, "https://api.openai.com/v1/responses");
    assert.equal(options.redirect, "error");
    const body = JSON.parse(options.body);
    assert.equal(body.max_tool_calls, 1);
    assert.equal(body.parallel_tool_calls, false);
    assert.equal(body.tools.length, 1);
    assert.equal(body.tools[0].type, "image_generation");
    assert.equal(body.tools[0].model, "gpt-image-2.5-flare");
    assert.equal(body.tool_choice.type, "image_generation");
    assert.equal(body.store, false);
    assert.ok(!options.body.includes("private_marker"));
    if (calls === 1) {
      assert.equal(body.tools[0].action, "generate");
      assert.match(body.input, /фото/u);
      return Response.json({ error: { code: "denied" } }, { status: 403 });
    }
    assert.equal(body.tools[0].action, "edit");
    assert.match(
      body.input[0].content[1].image_url,
      /^data:image\/png;base64,/,
    );
    return Response.json({
      output: [{ type: "image_generation_call", result: "not_a_png" }],
    });
  };
  assert.equal(openAIImages({ keyFile, request }).ready, false);
  writeFileSync(keyFile, "OPENAI_API_KEY=sk-" + "x".repeat(40));
  const provider = openAIImages({ keyFile, request });
  const input = {
    message: "Сделай фото яблока",
    owner: "private_marker",
    history: ["private_marker"],
    width: 1024,
    height: 1024,
    timeout: 10000,
    signal: AbortSignal.timeout(10000),
  };
  assert.deepEqual(await provider.generate(input), {
    reason: "photo_access",
    charged: false,
  });
  assert.deepEqual(
    await provider.generate({ ...input, priorImage: Buffer.from("fixture") }),
    { reason: "invalid_image", charged: true },
  );
  assert.equal(calls, 2);
});

test("a quota refusal makes no paid call and a partial batch releases unused slots", async () => {
  const operations = [];
  let calls = 0,
    grant = false;
  const input = {
    kind: "chat",
    intentV2: true,
    scope: { owner: "teacher", thread: "demo" },
    message: "Сделай три фото круассана",
    history: [],
  };
  const runtime = {
    job: { id: "photo" },
    signal: AbortSignal.timeout(15000),
    deadline: Date.now() + 15000,
    setStage() {},
    history: {
      storePicture() {
        return "pic";
      },
    },
    async photoQuota(op) {
      operations.push(op);
      return grant
        ? { approved: true, message: input.message }
        : { reason: "photo_limit" };
    },
    images: {
      ready: true,
      async generate() {
        calls++;
        return calls === 1
          ? { png: Buffer.from("fixture"), charged: true }
          : { reason: "photo_busy", charged: false };
      },
    },
  };
  assert.equal(
    (await generateIntentChat(input, runtime)).reason,
    "photo_limit",
  );
  assert.equal(calls, 0);
  assert.deepEqual(operations[0], { operation: "reserve", count: 3 });
  grant = true;
  const result = await generateIntentChat(input, runtime);
  assert.equal(calls, 2);
  assert.equal(result.pictures.length, 1);
  assert.deepEqual(operations.at(-1), { operation: "settle", used: 1 });
});
