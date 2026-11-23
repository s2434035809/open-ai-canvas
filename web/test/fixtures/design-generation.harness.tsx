import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import * as configStore from "../../src/stores/use-config-store";
import type { BackendGenerationResult } from "../../src/services/api/generation-task";
import type { GenerationTask } from "../../src/services/api/task-center";

const dom = new Window({ url: "http://localhost/plugins/design/ecommerce" });
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
type Request = {
    signal: AbortSignal;
    projectId?: string;
    metadata: Record<string, unknown>;
    onTaskUpdate: (task: GenerationTask) => void;
    resolve: (result: BackendGenerationResult) => void;
    reject: (error: Error) => void;
};
const requests: Request[] = [];
const cancellations: string[] = [];
let admissions = 0;
const config = {
    ...configStore.defaultConfig,
    model: "images::model",
    imageModel: "images::model",
    audioModel: "audio::voice-model",
    channels: [
        {
            id: "images",
            name: "系统图片渠道",
            scope: "system" as const,
            enabled: true,
            baseUrl: "https://managed.invalid",
            apiKey: "",
            apiFormat: "openai" as const,
            models: ["model"],
            modelCosts: [{ model: "model", capability: "image" as const, billingMode: "fixed_request" as const, unitPriceMicrocredits: 0 }],
        },
        {
            id: "audio",
            name: "系统音频渠道",
            scope: "system" as const,
            enabled: true,
            baseUrl: "https://managed.invalid",
            apiKey: "",
            apiFormat: "openai" as const,
            interfaceType: "openai-audio",
            models: ["voice-model"],
            modelCosts: [{ model: "voice-model", capability: "audio" as const, protocol: "openai-audio", billingMode: "fixed_request" as const, unitPriceMicrocredits: 0 }],
        },
    ],
};
mock.module("../../src/stores/use-config-store", () => ({
    ...configStore,
    useEffectiveConfig: () => config,
}));
mock.module("../../src/components/plugins/require-application-plugin", () => ({
    useApplicationPluginAdmission: () => async () => {
        admissions += 1;
    },
}));
mock.module("../../src/services/api/generation-task", () => ({
    runBackendGenerationTask: (input: Omit<Request, "resolve" | "reject">) => new Promise<BackendGenerationResult>((resolve, reject) => requests.push({ ...input, resolve, reject })),
    submitBackendGenerationTask: () => Promise.reject(new Error("unexpected submit")),
}));
mock.module("../../src/services/api/task-center", () => ({
    cancelGenerationTask: async (id: string) => {
        cancellations.push(id);
    },
}));
const { useDesignGeneration } = await import("../../src/pages/design/shared/use-design-generation");
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let adapter: ReturnType<typeof useDesignGeneration>;
function Harness({ subModule = "ecommerce" }: { subModule?: "audio" | "ecommerce" }) {
    adapter = useDesignGeneration(subModule, { maxConcurrent: 3 });
    return <output>{adapter.status}</output>;
}
const input = { mode: "image" as const, prompt: "商品主图", toolId: "product-set", projectId: "doc-1" };
const result = { mode: "image", images: [] } as unknown as BackendGenerationResult;
beforeEach(async () => {
    requests.length = 0;
    cancellations.length = 0;
    admissions = 0;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<Harness />));
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});

test("批量任务逐项复查准入并保留元数据，最后一项结束前保持运行状态", async () => {
    let jobs: Promise<BackendGenerationResult>[] = [];
    await act(async () => {
        jobs = [adapter.run(input), adapter.run(input), adapter.run(input)];
    });
    expect(admissions).toBe(3);
    expect(requests).toHaveLength(3);
    for (const request of requests) expect(request.metadata).toMatchObject({ pluginId: "design-studio", subModule: "ecommerce", toolId: "product-set", projectId: "doc-1" });
    await expect(adapter.run(input)).rejects.toThrow("并发任务已满");
    await act(async () => {
        requests[0]!.resolve(result);
        await jobs[0];
    });
    expect(host.textContent).toBe("running");
    await act(async () => {
        requests[1]!.resolve(result);
        requests[2]!.resolve(result);
        await Promise.all(jobs);
    });
    expect(host.textContent).toBe("completed");
});

test("音频设计稿仅通过元数据关联，不成为业务项目或画布标识", async () => {
    let job: Promise<BackendGenerationResult>;
    await act(async () => root.render(<Harness subModule="audio" />));
    await act(async () => {
        job = adapter.run({ mode: "audio", model: "audio::voice-model", prompt: "欢迎收听今天的播客", toolId: "studio", metadata: { designDocumentId: "audio-design-document" } });
    });
    expect(admissions).toBe(1);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.projectId).toBeUndefined();
    expect(requests[0]!.metadata).toEqual({ pluginId: "design-studio", subModule: "audio", toolId: "studio", designDocumentId: "audio-design-document" });
    await act(async () => {
        requests[0]!.resolve({ mode: "audio", audio: { storageKey: "resource:generated-voice" } } as BackendGenerationResult);
        await job;
    });
    expect(host.textContent).toBe("completed");
});

test("单项失败不结束其他任务，批次完成后保留真实失败", async () => {
    let failed: Promise<unknown>;
    let sibling: Promise<BackendGenerationResult>;
    await act(async () => {
        failed = adapter.run(input).catch((cause: unknown) => cause);
        sibling = adapter.run(input);
    });
    await act(async () => {
        requests[0]!.reject(new Error("渠道返回失败"));
        await failed;
    });
    expect(host.textContent).toBe("running");
    await act(async () => {
        requests[1]!.resolve(result);
        await sibling;
    });
    expect(host.textContent).toBe("error");
    expect(adapter.error).toBe("渠道返回失败");
});

test("停止批次会取消所有后端任务，包括稍后才返回任务标识的请求", async () => {
    let jobs: Promise<unknown>[] = [];
    await act(async () => {
        jobs = [adapter.run(input), adapter.run(input)].map((job) => job.catch((cause: unknown) => cause));
    });
    requests[0]!.onTaskUpdate({ id: "task-a" } as GenerationTask);
    await act(async () => adapter.cancel());
    expect(requests.every((request) => request.signal.aborted)).toBe(true);
    requests[1]!.onTaskUpdate({ id: "task-b" } as GenerationTask);
    await act(async () => {
        for (const request of requests) request.reject(new DOMException("Aborted", "AbortError"));
        await Promise.all(jobs);
    });
    expect(cancellations).toEqual(["task-a", "task-b"]);
    expect(host.textContent).toBe("cancelled");
});
