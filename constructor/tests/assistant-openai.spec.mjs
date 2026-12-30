import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAIChat } from "../ops/windows-assistant/openai-chat.mjs";

const input = { kind: "chat", intentV2: true, provider: "openai", message: "  Что такое инерция?  " };
const output = (text) => ({
  status: "completed",
  output: [
    { type: "reasoning", summary: [] },
    { type: "message", role: "assistant", content: [{ type: "output_text", text }] },
  ],
});

function scenario(t) {
  const dir = mkdtempSync(join(tmpdir(), "gkts-chat-synthetic-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const keyFile = join(dir, "private.env");
  const historyFile = join(dir, "unused.sqlite");
  const options = {
    historyFile, keyFile,
    request: () => { throw new Error("Unexpected request"); },
  };
  let counter = 0;
  const runtime = () => ({
    signal: new AbortController().signal, deadline: Date.now() + 10_000,
    job: { id: "test-" + (++counter), actor: "private_id", lease: "private_lease" },
    setStage(stage) { assert.equal(stage, "generate"); },
  });
  function provisionFixture() {
    writeFileSync(keyFile, "OPENAI_API_KEY=sk-" + "x".repeat(40));
  }
  return { dir, options, runtime, provisionFixture };
}

test("OpenAI is opt-in, needs history and rejects extra context or credentials before reserving", async (t) => {
  const { dir, options, runtime, provisionFixture } = scenario(t);
  let calls = 0;
  options.request = () => { ++calls; };
  const disabled = openAIChat(options);
  assert.equal(disabled.ready, false);
  assert.equal(disabled.model, null);
  assert.equal((await disabled.answer(input, runtime())).reason, "offline");
  writeFileSync(options.keyFile, "OPENAI_API_KEY=replace-me");
  assert.equal(openAIChat(options).ready, false);
  provisionFixture();
  assert.equal(openAIChat({ ...options, historyFile: null }).ready, false);
  const ai = openAIChat(options);
  for (const fields of [
    { history: [] }, { attachments: [] }, { scope: {} }, { provider: "local" },
    { message: "" }, { message: "я".repeat(12001) }, { message: 1 },
  ]) assert.equal((await ai.answer({ ...input, ...fields }, runtime())).reason, "invalid");
  assert.equal((await ai.answer({ ...input, message: "sk-" + "q".repeat(30) }, runtime())).reason, "blocked");
  assert.equal(await ai.answer(input, { ...runtime(), signal: AbortSignal.abort() }), null);
  assert.equal((await ai.answer(input, { ...runtime(), deadline: 0 })).reason, "timeout");
  assert.equal(calls, 0);
  assert.deepEqual(readdirSync(dir), ["private.env"]);
});

test("each explicit job sends only its text, with no storage, redirect, tools or implicit retries", async (t) => {
  const { options, runtime, provisionFixture } = scenario(t);
  provisionFixture();
  const requests = [];
  options.request = async (url, params) => {
    requests.push([url, params]);
    return Response.json(output("Проверочный ответ."));
  };
  const job = runtime();
  assert.deepEqual(await openAIChat(options).answer(input, job),
    { action: "answer", text: "Проверочный ответ.", backend: "openai" });
  assert.equal((await openAIChat(options).answer(input, job)).reason, "busy");
  assert.equal(requests.length, 1);
  const [[url, params]] = requests;
  assert.equal(url, "https://api.openai.com/v1/responses");
  assert.equal(params.method, "POST");
  assert.equal(params.redirect, "error");
  assert.ok(params.headers.Authorization.startsWith("Bearer "));
  const data = JSON.parse(params.body);
  assert.deepEqual(Object.keys(data).sort(),
    ["input", "instructions", "max_output_tokens", "model", "reasoning", "store"]);
  assert.equal(data.input, input.message.trim());
  assert.equal(data.store, false);
  assert.equal(data.max_output_tokens, 4000);
  assert.equal(data.model, "gpt-6-luna");
  assert.equal(data.reasoning.effort, "medium");
  assert.equal(openAIChat(options).model, data.model);
  assert.ok(!params.body.includes("private_"));
});

test("enhanced requests keep a strict response schema and context allowlist", async t=>{
  const {options, runtime, provisionFixture}=scenario(t);
  provisionFixture();
  const calls=[];
  const result={kind:"reply",title:"",text:"Ньютон.",rounds:[],sections:[]};
  options.request=async (_,params)=>{
    calls.push(JSON.parse(params.body));
    return Response.json(output(JSON.stringify(result)));
  };
  const ai=openAIChat(options);
  const cabinet={memory:[{role:"user",text:"О физике"}],documents:["Текст лекции"]};
  for (const extra of [{scope:{}},{memory:[{role:"user",text:"Урок",private:true}]}])
    assert.equal((await ai.answer({...input,cabinet:{...cabinet,...extra}},runtime())).reason,"invalid");
  assert.equal((await ai.answer({...input,cabinet:{...cabinet,documents:["Bearer "+"q".repeat(25)]}},runtime())).reason,"blocked");
  const job=runtime();
  assert.deepEqual(await ai.answer({...input,cabinet},job),{backend:"openai",action:"cabinet",result});
  assert.equal((await ai.answer({...input,cabinet},job)).reason,"busy");
  assert.equal(calls.length,1);
  assert.equal(calls[0].text.format.strict,true);
  assert.equal(calls[0].store,false);
  assert.equal(calls[0].tools,undefined);
  assert.deepEqual(JSON.parse(calls[0].input),{...cabinet,request:input.message.trim()});
});

test("billing, connectivity, incomplete answers, and cancellation never replay or copy provider errors", async (t) => {
  const { options, runtime, provisionFixture } = scenario(t);
  provisionFixture();
  const responseError = (status, code) => () => Response.json(
    { error: { code, message: "never return raw errors" } }, { status });
  const cases = [
    [responseError(401), "auth"], [responseError(429, "insufficient_quota"), "quota"],
    [responseError(404, "model_not_found"), "model"],
    [responseError(429), "busy"], [responseError(502), "busy"],
    [() => { throw Error("private detail"); }, "offline"],
    [() => Response.json({ ...output("Часть"), status: "incomplete" }), "invalid"],
    [() => Response.json(output("Готовлю ответ")), "invalid"],
    [() => Response.json(output("я".repeat(17000))), "invalid"],
  ];
  for (const [request, reason] of cases) {
    const ai = openAIChat({ ...options, request });
    const job = runtime();
    assert.deepEqual(await ai.answer(input, job), { action: "unavailable", backend: "openai", reason });
    assert.equal((await ai.answer(input, job)).reason, "busy");
  }
  const ctrl = new AbortController();
  const ai = openAIChat({ ...options, request: () => {
    ctrl.abort();
    return Response.json(output("Опоздавший ответ."));
  } });
  assert.equal(await ai.answer(input, { ...runtime(), signal: ctrl.signal }), null);
});

test("reservations survive restarts and cap attempts across UTC days and months", async (t) => {
  const { options, runtime, provisionFixture } = scenario(t);
  provisionFixture();
  let calls = 0, day = 1, month = 0;
  options.clock = () => new Date(Date.UTC(2026, month, day));
  options.request = () => { ++calls; return Response.json(output("Инерция.")); };
  const send = () => openAIChat(options).answer(input, runtime());
  for (; day <= 10; day++) {
    for (let i = 0; i < 10; i++) assert.equal((await send()).action, "answer");
    assert.equal((await send()).reason, "budget");
  }
  assert.equal((await send()).reason, "budget");
  assert.equal(calls, 100);
  month++;
  assert.equal((await send()).action, "answer");
  assert.equal(calls, 101);
});

test("standby limits direct text to the owner and shares a reservation ledger with the worker", async (t) => {
  const { createStandby } = await import("../server/assistant-standby.mjs");
  const { dir } = scenario(t);
  const owner = {role:"owner", active:true};
  const teacher = {role:"teacher", active:true};
  const signal = AbortSignal.timeout(10000);
  let calls = 0;
  const ask = { mode:"openai", message:"Почему вода испаряется?", id:"a".repeat(36) };
  const request = async (url, options) => {
    ++calls;
    const data = JSON.parse(options.body);
    assert.equal(data.input, ask.message);
    assert.equal(data.store, false);
    return Response.json(output("Молекулы покидают поверхность воды."));
  };
  assert.equal(createStandby(dir, request).mode(owner), "help");
  writeFileSync(join(dir, ".env.openai.local"), "OPENAI_API_KEY=sk-" + "x".repeat(40));
  const service = createStandby(dir, request);
  assert.equal(service.mode(owner), "openai");
  assert.equal(service.mode(teacher), "help");
  await assert.rejects(service.reply(teacher, ask, signal));
  await assert.rejects(service.reply(owner, {...ask, history:[]}, signal));
  await assert.rejects(service.reply(owner, {...ask, message:"Bearer " + "a".repeat(32)}, signal));
  await service.reply(owner, {...ask, mode:"help"}, signal);
  await service.reply(owner, {...ask, message:"Создай фото булочки"}, signal);
  assert.equal(calls, 0);
  assert.match((await service.reply(owner, ask, signal)).text, /Молекулы/u);
  await service.reply(owner, ask, signal);
  assert.equal(calls, 1);
  for (let i=0;i<9;i++) service.countWorkerRequest("worker-"+i);
  assert.match((await service.reply(owner,{...ask,id:"b".repeat(36)},signal)).text, /Лимит/u);
  assert.equal(calls, 1);
});

test("standby stops attempting direct requests after a provider refusal", async (t) => {
  const { createStandby } = await import("../server/assistant-standby.mjs");
  const { dir } = scenario(t);
  const owner = { role:"owner", active:true };
  writeFileSync(join(dir, ".env.openai.local"), "OPENAI_API_KEY=sk-" + "x".repeat(40));
  const service = createStandby(dir, async () => new Response(null, {status:403}));
  const ask = { mode:"openai", message:"Почему вода испаряется?", id:"c".repeat(36) };
  await service.reply(owner, ask, AbortSignal.timeout(10000));
  assert.equal(service.mode(owner), "help");
  await assert.rejects(service.reply(owner, ask, AbortSignal.timeout(10000)));
});
