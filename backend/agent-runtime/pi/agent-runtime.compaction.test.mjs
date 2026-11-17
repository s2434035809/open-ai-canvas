import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";

test("native compaction receives continuing agreements and restores its summary for later turns", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agent-compaction-test-"));
  const agreement = "以后我发产品图时，按墨西哥站做 7 张 1:1 套图；我补充站点时只替换站点。";
  const override = "之后默认改成 5 张，其他约定继续；上一款产品已完成，新产品不要沿用它的图片。";
  const summary = "持续约定：收到新产品图时做电商套图；默认墨西哥站、5 张、1:1；单独指定站点只覆盖站点。上一款已完成，不续跑，不沿用旧产品事实或像素。约定只适用于套图，不约束其他话题。";
  const session = SessionManager.create(directory, directory);
  const appendUser = content => session.appendMessage({ role: "user", content, timestamp: Date.now() });
  const appendAssistant = text => session.appendMessage({
    role: "assistant", api: "openai-completions", provider: "yingce", model: "test-model",
    content: [{ type: "text", text }], stopReason: "stop", timestamp: Date.now(),
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  });
  appendUser(agreement);
  appendAssistant("已理解这些后续处理约定。");
  appendUser(override);
  appendAssistant("已将默认数量改为 5 张，旧产品任务已完成。");
  appendUser("核对上一款结果：" + "图片已交付。".repeat(160));
  appendAssistant("核对完成。");
  session.appendCustomEntry("canvas-model-step", { runId: "compacting", stepId: "compact-step", purpose: "compaction" });
  let snapshot = [session.getHeader(), ...session.getEntries()].map(entry => JSON.stringify(entry)).join("\n") + "\n";
  const modelRequests = [];
  const events = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    res.setHeader("content-type", "application/json");
    if (req.url === "/model") {
      modelRequests.push(body);
      // Fixed responses exercise transport and native history restoration,
      // not the model's ability to infer an agreement from natural language.
      res.end(JSON.stringify({ text: body.purpose === "compaction" ? summary : "本轮已收到。" }));
    } else if (req.url === "/event") {
      events.push(body);
      if (body.sessionJSONL) snapshot = body.sessionJSONL;
      res.end('{"ok":true}');
    } else {
      res.statusCode = 404;
      res.end("{}");
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));

  async function runRuntime(request) {
    const runDirectory = await mkdtemp(join(directory, "run-"));
    const child = spawn(process.execPath, [fileURLToPath(new URL("./agent-runtime.mjs", import.meta.url))], {
      cwd: directory, stdio: ["pipe", "pipe", "pipe"],
      env: { PATH: process.env.PATH, NODE_ENV: "production", PI_OFFLINE: "1", YINGCE_AGENT_RUN_DIR: runDirectory, HOME: runDirectory, TMPDIR: runDirectory },
    });
    let output = "";
    child.stdout.on("data", chunk => { output += chunk; });
    child.stderr.on("data", chunk => { output += chunk; });
    const exited = new Promise((resolve, reject) => { child.on("close", resolve); child.on("error", reject); });
    child.stdin.end(JSON.stringify({
      bridgeURL: `http://127.0.0.1:${server.address().port}`, bridgeToken: "test",
      systemPrompt: "你是首页创作 Agent。", sessionJSONL: snapshot,
      model: { id: "test-model", contextWindow: 128000, maxTokens: 8192 },
      compaction: { enabled: true, reserveTokens: 1024, keepRecentTokens: 128 },
      ...request,
    }));
    const timeout = setTimeout(() => child.kill(), 20_000);
    const code = await exited.finally(async () => {
      clearTimeout(timeout);
      await rm(runDirectory, { recursive: true, force: true });
    });
    assert.equal(code, 0, output);
    assert.ok(output.includes('"event":"settled"'), output);
    assert.ok(!output.includes('"event":"runtime_error"'), output);
  }

  try {
    await runRuntime({
      runId: "compacting", turnId: "turn-2", resumeFromCheckpoint: true,
      prompt: "美国站", turnContext: JSON.stringify({ attachments: [{ resourceId: "new-product", role: "product" }] }),
    });
    const compactions = modelRequests.filter(request => request.purpose === "compaction");
    assert.equal(compactions.length, 1);
    assert.equal(compactions[0].stepId, "compact-step", "resuming compaction must reuse the billed step identity");
    const compressedHistory = JSON.stringify(compactions[0].messages);
    assert.ok(compressedHistory.includes(agreement), "the summary request must receive the original continuing agreement");
    assert.ok(compressedHistory.includes(override), "the summary request must receive later partial overrides");
    for (const rule of ["适用条件", "单次要求", "持续约定", "局部覆盖", "撤销", "换题", "已完成任务", "换产品", "审批"]) {
      assert.ok(compactions[0].systemPrompt.includes(rule), `native compaction missed semantic preservation rule: ${rule}`);
    }
    const completed = events.find(event => event.type === "compaction_end" && event.result);
    assert.ok(completed?.sessionJSONL, "the compaction entry and snapshot must be persisted together");
    const entries = completed.sessionJSONL.split("\n").filter(Boolean).map(JSON.parse);
    assert.ok(entries.some(entry => entry.type === "compaction" && entry.summary.includes(summary)));
    let dialogues = modelRequests.filter(request => request.purpose === "dialogue");
    assert.equal(dialogues.length, 1);
    assert.ok(dialogues[0].messages.some(message => message.role === "user"
      && JSON.stringify(message.content).includes("<summary>")
      && JSON.stringify(message.content).includes(summary)));
    assert.ok(dialogues[0].messages.some(message => message.role === "user" && JSON.stringify(message.content).includes("美国站")));
    assert.ok(!dialogues[0].messages.some(message => message.role === "user" && JSON.stringify(message.content).includes(agreement)),
      "compacted raw history must not be appended again beside the native summary");

    await runRuntime({
      runId: "new-topic", turnId: "turn-3", prompt: "先暂停套图，帮我写一封邀请函",
      turnContext: JSON.stringify({ attachments: [] }),
    });
    dialogues = modelRequests.filter(request => request.purpose === "dialogue");
    assert.equal(dialogues.length, 2);
    assert.equal(modelRequests.filter(request => request.purpose === "compaction").length, 1);
    const restored = dialogues[1].messages;
    assert.ok(restored.some(message => message.role === "user"
      && JSON.stringify(message.content).includes("<summary>")
      && JSON.stringify(message.content).includes(summary)),
      "a later process must restore the persisted summary");
    assert.ok(restored.some(message => message.role === "user" && JSON.stringify(message.content).includes("美国站")));
    assert.ok(restored.some(message => message.role === "user" && JSON.stringify(message.content).includes("先暂停套图，帮我写一封邀请函")),
      "the newest topic change must reach the model alongside the continuing agreement");
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});

const runtime = fileURLToPath(new URL("./agent-runtime.mjs", import.meta.url));
const initialUsage = { input: 1000, output: 100, cacheRead: 5000, cacheWrite: 1000, totalTokens: 7100 };

async function runRuntime(request, onModel) {
  const directory = await mkdtemp(join(tmpdir(), "agent-compaction-test-"));
  const modelRequests = [];
  const bridgeEvents = [];
  const server = createServer(async (req, res) => {
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const payload = JSON.parse(raw);
      res.setHeader("content-type", "application/json");
      if (req.url === "/model") {
        modelRequests.push(payload);
        const result = onModel(payload, modelRequests);
        if (result.error) res.statusCode = 413;
        res.end(JSON.stringify(result));
      } else if (req.url === "/tool") {
        res.end(JSON.stringify({ content: JSON.stringify({ result: "READABLE_SOURCE ".repeat(500) }) }));
      } else {
        bridgeEvents.push(payload);
        res.end(JSON.stringify({ ok: true }));
      }
    } catch (error) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: error.message }));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const child = spawn(process.execPath, [runtime], { stdio: ["pipe", "pipe", "pipe"], env: { PATH: process.env.PATH, NODE_ENV: "production", PI_OFFLINE: "1", YINGCE_AGENT_RUN_DIR: directory, HOME: directory, TMPDIR: directory } });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const exited = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  child.stdin.end(JSON.stringify({
    bridgeURL: `http://127.0.0.1:${server.address().port}`, bridgeToken: "test",
    prompt: "Read the source and summarize the decisions.", systemPrompt: "Governed test agent.",
    model: { id: "test-model", contextWindow: 8192, maxTokens: 1024 },
    compaction: { enabled: true, reserveTokens: 2048, keepRecentTokens: 512 },
    tools: [{ name: "read_feedback", executionMode: "sequential", description: "Read feedback", parameters: { type: "object", properties: {} } }],
    ...request,
  }));
  let timer;
  try {
    const code = await Promise.race([
      exited,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`runtime timed out: ${stderr || stdout}`)), 30000); }),
    ]);
    assert.equal(code, 0, stderr || stdout);
    const output = stdout.split("\n").filter(Boolean).map(JSON.parse);
    assert.ok(output.some((event) => event.event === "settled"), stdout);
    assert.ok(!output.some((event) => event.event === "runtime_error"), stdout);
    const sessionJSONL = bridgeEvents.filter((event) => event.type === "session_snapshot").at(-1)?.sessionJSONL;
    assert.ok(sessionJSONL, "session must be saved through the governed bridge");
    return { modelRequests, bridgeEvents, sessionJSONL, entries: sessionJSONL.split("\n").filter(Boolean).map(JSON.parse) };
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await exited;
    }
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
}

test("Pi compacts using upstream token usage and resumes the saved summary", async () => {
  let conversations = 0;
  const first = await runRuntime({}, (payload) => {
    if (payload.purpose === "compaction") {
      assert.equal(payload.tools.length, 0);
      return { text: "The source was read. DECISION_TO_RETAIN: use the approved design.", usage: { input: 4000, output: 100, cacheRead: 0, cacheWrite: 0, totalTokens: 4100 } };
    }
    conversations++;
    if (conversations === 1) return { toolCalls: [{ id: "read-1", name: "read_feedback", arguments: {} }], usage: initialUsage };
    return { text: "Complete.", usage: { input: 800, output: 100, cacheRead: 500, cacheWrite: 0, totalTokens: 1400 } };
  });
  const start = first.bridgeEvents.find((event) => event.type === "compaction_start");
  assert.equal(start?.reason, "threshold", "real provider usage must trigger Pi compaction");
  assert.ok(first.entries.some((entry) => entry.type === "compaction" && entry.summary.includes("DECISION_TO_RETAIN")));
  const initialAssistant = first.entries.find((entry) => entry.message?.role === "assistant");
  assert.deepEqual(initialAssistant.message.usage, { ...initialUsage, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } });
  const resumed = await runRuntime({ sessionJSONL: first.sessionJSONL, prompt: "Continue with the retained decision." }, () => ({ text: "Continued.", usage: { input: 1400, output: 100, cacheRead: 500, cacheWrite: 0, totalTokens: 2000 } }));
  assert.equal(resumed.modelRequests.length, 1);
  const transcript = JSON.stringify(resumed.modelRequests[0].messages);
  assert.match(transcript, /DECISION_TO_RETAIN/);
  assert.match(transcript, /READABLE_SOURCE/, "Pi must preserve the recent tool receipt alongside the summary");
  assert.equal(resumed.entries.filter((entry) => entry.type === "compaction").length, first.entries.filter((entry) => entry.type === "compaction").length);
});

test("Pi context overflow recovery does not retain the recovered runtime error", async () => {
  let conversations = 0;
  const result = await runRuntime({ model: { id: "test-model", contextWindow: 32000, maxTokens: 1024 } }, (payload) => {
    if (payload.purpose === "compaction") return { text: "Source read; finish the answer using the verified decision.", usage: { input: 1500, output: 100, totalTokens: 1600 } };
    conversations++;
    if (conversations === 1) return { toolCalls: [{ id: "read-1", name: "read_feedback", arguments: {} }], usage: { input: 500, output: 100, totalTokens: 600 } };
    if (conversations === 2) return { error: "This request exceeds the context window." };
    return { text: "Recovered successfully.", usage: { input: 900, output: 100, totalTokens: 1000 } };
  });
  assert.equal(conversations, 3);
  assert.ok(result.bridgeEvents.some((event) => event.type === "compaction_start" && event.reason === "overflow"));
  assert.ok(result.entries.some((entry) => Array.isArray(entry.message?.content) && entry.message.content.some((part) => part.text === "Recovered successfully.")));
});
