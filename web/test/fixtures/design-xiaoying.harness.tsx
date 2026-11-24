import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { AgentEvent, AgentRun } from "../../src/services/api/agent";

const dom = new Window({ url: "http://localhost/plugins/design" });
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const configStore = await import("../../src/stores/use-config-store");
const agentApi = await import("../../src/services/api/agent");

const config = {
    ...configStore.defaultConfig,
    model: "text::model",
    textModel: "text::model",
    channels: [
        {
            id: "text",
            name: "系统文本渠道",
            scope: "system" as const,
            enabled: true,
            baseUrl: "https://managed.invalid",
            apiKey: "configured",
            apiFormat: "openai" as const,
            models: ["model"],
            modelCosts: [{ model: "model", capability: "text" as const, billingMode: "fixed_request" as const, unitPriceMicrocredits: 0 }],
        },
    ],
};

type CreateInput = Parameters<typeof agentApi.createAgentRun>[0];
const createdInputs: CreateInput[] = [];
let nextRunStatus: AgentRun["status"] = "running";
let runCounter = 0;
const subscriptions: Array<{ id: string; event: (event: AgentEvent) => void; onError: (cause: unknown) => void }> = [];

mock.module("../../src/stores/use-config-store", () => ({
    ...configStore,
    useEffectiveConfig: () => config,
}));
mock.module("../../src/components/plugins/require-application-plugin", () => ({
    useApplicationPluginAdmission: () => async () => undefined,
}));
mock.module("../../src/services/api/agent", () => ({
    ...agentApi,
    createAgentRun: async (input: CreateInput) => {
        createdInputs.push(input);
        runCounter += 1;
        const id = `run-${runCounter}`;
        return {
            run: {
                id,
                sessionId: `session-${runCounter}`,
                canvasId: input.canvasId,
                status: nextRunStatus,
                userPrompt: input.prompt,
                permissionMode: "auto",
                createdAt: "2026-11-22T01:00:00Z",
                updatedAt: "2026-11-22T01:00:00Z",
                revision: 1,
            } as AgentRun,
        };
    },
    cancelDesignAgentRun: async () => undefined,
    subscribeAgentEvents: (id: string, onEvent: (event: AgentEvent) => void, options: { onError: (cause: unknown) => void }) => {
        subscriptions.push({ id, event: onEvent, onError: options.onError });
        return () => undefined;
    },
    decideAgentApproval: async () => ({ approval: undefined }),
}));

const { useDesignXiaoying } = await import("../../src/pages/design/shared/use-design-xiaoying");
type Adapter = ReturnType<typeof useDesignXiaoying>;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let adapter: Adapter;

function Harness() {
    adapter = useDesignXiaoying();
    return <output>{adapter.status}</output>;
}

function emit(event: AgentEvent) {
    subscriptions.at(-1)!.event(event);
}

beforeEach(async () => {
    createdInputs.length = 0;
    subscriptions.length = 0;
    runCounter = 0;
    nextRunStatus = "running";
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<Harness />));
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});

test("creation surface 请求带正积分预算且不生成生成任务额度", async () => {
    let job: Promise<unknown> | undefined;
    await act(async () => {
        job = adapter.run({ prompt: "生成一张海报", surface: "creation" }).catch((cause: unknown) => cause);
    });
    expect(createdInputs).toHaveLength(1);
    const budget = createdInputs[0]!.budget as { maxCredits?: number; maxGenerationTasks?: number };
    expect(budget.maxCredits).toBeGreaterThan(0);
    expect(budget.maxGenerationTasks).toBe(0);
    expect(createdInputs[0]!.surface).toBe("creation");
    expect(createdInputs[0]!.channelId).toBe("text");
    expect(createdInputs[0]!.channelModelKey).toBe("model");
    await act(async () => {
        emit({ eventId: "e1", runId: "run-1", seq: 1, type: "run_status", payload: { status: "completed" }, createdAt: "2026-11-22T01:00:01Z" });
        await job;
    });
    expect(host.textContent).toBe("completed");
});

test("assistant_message 空快照不覆盖已有流式内容", async () => {
    const texts: string[] = [];
    let job: Promise<unknown> | undefined;
    await act(async () => {
        job = adapter
            .run({
                prompt: "你好",
                surface: "creation",
                onEvent: (event) => {
                    if (event.kind === "assistant") texts.push(event.text);
                },
            })
            .catch((cause: unknown) => cause);
    });
    await act(async () => {
        emit({ eventId: "e1", runId: "run-1", seq: 1, type: "assistant_delta", payload: { text: "流式内容" }, createdAt: "2026-11-22T01:00:01Z" });
        emit({ eventId: "e2", runId: "run-1", seq: 2, type: "assistant_message", payload: { text: "" }, createdAt: "2026-11-22T01:00:02Z" });
        emit({ eventId: "e3", runId: "run-1", seq: 3, type: "run_status", payload: { status: "completed" }, createdAt: "2026-11-22T01:00:03Z" });
        await job;
    });
    expect(texts).toEqual(["流式内容"]);
});

test("reasoning_message 空快照不覆盖已有推理内容", async () => {
    const texts: string[] = [];
    let job: Promise<unknown> | undefined;
    await act(async () => {
        job = adapter
            .run({
                prompt: "你好",
                surface: "creation",
                onEvent: (event) => {
                    if (event.kind === "reasoning") texts.push(event.text);
                },
            })
            .catch((cause: unknown) => cause);
    });
    await act(async () => {
        emit({ eventId: "e1", runId: "run-1", seq: 1, type: "reasoning_delta", payload: { text: "推理中" }, createdAt: "2026-11-22T01:00:01Z" });
        emit({ eventId: "e2", runId: "run-1", seq: 2, type: "reasoning_message", payload: { text: "" }, createdAt: "2026-11-22T01:00:02Z" });
        emit({ eventId: "e3", runId: "run-1", seq: 3, type: "run_status", payload: { status: "completed" }, createdAt: "2026-11-22T01:00:03Z" });
        await job;
    });
    expect(texts).toEqual(["推理中"]);
});
