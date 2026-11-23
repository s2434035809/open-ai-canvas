import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { DesignDocumentView, SaveDesignDocumentInput } from "../../src/services/api/design";
import type { AudioWorkspace } from "../../src/pages/design/modules/audio/audio-workspace";
import type { BackendGenerationResult, BackendGenerationTaskOptions } from "../../src/services/api/generation-task";

const dom = new Window({ url: "http://localhost/plugins/design/audio/studio" });
for (const key of [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLAudioElement",
    "SVGElement",
    "Element",
    "Node",
    "Event",
    "MouseEvent",
    "KeyboardEvent",
    "DOMException",
    "localStorage",
    "sessionStorage",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
] as const) {
    if (key in dom) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom[key] });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, writable: true, value: true });
const matchMedia = (media: string) => ({ matches: false, media, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false });
Object.defineProperty(globalThis, "matchMedia", { configurable: true, writable: true, value: matchMedia });
Object.defineProperty(dom, "matchMedia", { configurable: true, writable: true, value: matchMedia });
class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
}
for (const name of ["ResizeObserver", "IntersectionObserver"]) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: NoopObserver });
Object.defineProperty(dom.Element.prototype, "animate", { configurable: true, writable: true, value: undefined });

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { createMemoryRouter, RouterProvider } = await import("react-router");
const { ConfigProvider } = await import("antd");
const { apiClient } = await import("../../src/services/api/request");
const { RequireApplicationPlugin } = await import("../../src/components/plugins/require-application-plugin");
const { defaultConfig, createModelChannel, encodeChannelModel, useConfigStore } = await import("../../src/stores/use-config-store");
const generationTasks = await import("../../src/services/api/generation-task");
type Generation = { signal: AbortSignal; resolve: (result: BackendGenerationResult) => void };
const generations: Generation[] = [];
mock.module("../../src/services/api/generation-task", () => ({
    ...generationTasks,
    runBackendGenerationTask: (options: BackendGenerationTaskOptions) => new Promise<BackendGenerationResult>((resolve) => generations.push({ signal: options.signal!, resolve })),
}));
const { AudioStudio } = await import("../../src/pages/design/modules/audio/studio");
const { readAudioProject } = await import("../../src/pages/design/modules/audio/audio-model");

type Write = { method: string; id: string; input: SaveDesignDocumentInput; complete: () => void };
const documents = new Map<string, DesignDocumentView>();
const calls: { method: string; path: string }[] = [];
const writes: Write[] = [];
let sequence = 0;
let holdWrites = false;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | undefined;
let router: ReturnType<typeof createMemoryRouter> | undefined;

apiClient.defaults.adapter = async (config) => {
    const path = config.url || "";
    const method = config.method || "get";
    calls.push({ method, path });
    let data: unknown;
    if (path.includes("/plugins/status")) data = { states: { "design-studio": { effectiveEnabled: true } } };
    else if (path === "/resources/access") {
        const resources = JSON.parse(String(config.data)) as { resourceId: string; variant: string }[];
        data = {
            items: resources.map(({ resourceId, variant }) => ({
                resourceId,
                access: {
                    resourceId,
                    requestedVariant: variant,
                    actualVariant: variant,
                    url: "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==",
                    delivery: "platform-local",
                    issuedAt: "2026-01-01T00:00:00Z",
                    refreshAt: "2099-01-01T00:00:00Z",
                    revision: "1",
                },
            })),
        };
    } else if (path === "/design/documents" && method === "get") data = { items: [...documents.values()] };
    else if (path.startsWith("/design/documents") && (method === "post" || method === "put")) {
        const input = JSON.parse(String(config.data)) as SaveDesignDocumentInput;
        const id = method === "post" ? `audio-${++sequence}` : path.split("/").at(-1)!;
        data = await new Promise<DesignDocumentView>((resolve) => {
            const complete = () => {
                const document: DesignDocumentView = { ...input, id, subModule: "audio", revision: (documents.get(id)?.revision || 0) + 1, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };
                documents.set(id, document);
                resolve(document);
            };
            writes.push({ method, id, input, complete });
            if (!holdWrites) complete();
        });
    } else if (path.startsWith("/design/documents/")) data = documents.get(path.split("/").at(-1)!);
    else throw new Error(`Unexpected request: ${method} ${path}`);
    return { data: { code: 0, data, msg: "ok" }, status: 200, statusText: "OK", headers: {}, config };
};

const audioChannel = createModelChannel({
    id: "managed-audio",
    name: "系统音频",
    scope: "system",
    apiKey: "",
    baseUrl: "https://managed.invalid",
    interfaceType: "openai-audio",
    models: ["speech-model"],
    modelCosts: [{ model: "speech-model", capability: "audio", protocol: "openai-audio", billingMode: "fixed_request", unitPriceMicrocredits: 0 }],
});
const config = { ...defaultConfig, channels: [audioChannel], audioModel: encodeChannelModel(audioChannel.id, "speech-model") };
const workspace: AudioWorkspace = {
    config,
    voices: [],
    library: { favorites: [], presets: [], history: [] },
    projects: [],
    loaded: true,
    saving: false,
    error: "",
    update: async () => undefined,
    refreshProjects: async () => undefined,
    favorite: () => undefined,
};
const location = () => router!.state.location.search;
const script = () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="第1段台词"]')!;
const button = (label: string) => {
    const element = [...document.querySelectorAll<HTMLButtonElement>("button")].find((entry) => entry.textContent?.trim() === label || entry.getAttribute("aria-label") === label);
    if (!element) throw new Error(`Missing button: ${label}`);
    return element;
};
async function click(label: string) {
    await act(async () => button(label).click());
}
async function edit(text: string) {
    await act(async () => {
        Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, "value")!.set!.call(script(), text);
        script().dispatchEvent(new dom.Event("input", { bubbles: true }));
    });
}
async function settle() {
    await act(async () => {
        await Promise.resolve();
    });
}

beforeEach(async () => {
    documents.clear();
    calls.length = 0;
    writes.length = 0;
    sequence = 0;
    holdWrites = false;
    generations.length = 0;
    useConfigStore.getState().replaceConfig(config);
    router = createMemoryRouter(
        [
            {
                path: "/plugins/design/audio/studio",
                element: (
                    <RequireApplicationPlugin pluginId="design-studio">
                        <AudioStudio workspace={workspace} />
                    </RequireApplicationPlugin>
                ),
            },
        ],
        { initialEntries: ["/plugins/design/audio/studio"] },
    );
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
        root!.render(
            <ConfigProvider>
                <RouterProvider router={router!} />
            </ConfigProvider>,
        ),
    );
    await settle();
});
afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    router?.dispose();
    host?.remove();
    root = undefined;
    router = undefined;
});

test("打开即有可编辑草稿、配乐与设置，首次保存提升 URL 并保留撤销历史", async () => {
    expect(script().value).toBe("");
    expect(host.textContent).toContain("章节 1");
    expect(host.textContent).toContain("背景配乐轨");
    expect(host.textContent).toContain("段落设置");
    expect(host.querySelectorAll('input[type="radio"]')).toHaveLength(0);
    expect(writes).toHaveLength(0);
    await edit("草稿第一句。");
    expect(host.textContent).toContain("尚未保存");
    await click("保存");
    await settle();
    expect(location()).toBe("?project=audio-1");
    expect(script().value).toBe("草稿第一句。");
    expect(writes.map((entry) => entry.method)).toEqual(["post"]);
    expect(calls.some((entry) => entry.method === "get" && entry.path === "/design/documents/audio-1")).toBe(false);
    await click("撤销编辑");
    expect(script().value).toBe("");
    await click("重做编辑");
    expect(script().value).toBe("草稿第一句。");
    await click("保存");
    expect(writes.map((entry) => entry.method)).toEqual(["post", "put"]);
});

test("模板切换通过真实未保存拦截，继续编辑保留草稿、舍弃后创建新模板", async () => {
    await edit("不能静默丢失的句子。");
    await click("播客主持人与嘉宾对谈");
    expect(location()).toBe("");
    expect(document.body.textContent).toContain("工程还有未保存的编辑");
    await click("继续编辑");
    expect(script().value).toBe("不能静默丢失的句子。");
    await click("播客主持人与嘉宾对谈");
    await click("舍弃并离开");
    expect(location()).toContain("template=podcast");
    expect(script().value).not.toBe("不能静默丢失的句子。");
    expect(writes).toHaveLength(0);
});

test("保存并离开把旧草稿持久化后进入新模板，不被首次保存路由提升抢回", async () => {
    await edit("保存后再换模板。");
    await click("有声书多角色、多章节叙事");
    await click("保存并离开");
    await settle();
    expect(location()).toContain("template=audiobook");
    expect(location()).not.toContain("project=");
    expect(readAudioProject(documents.get("audio-1")!.doc)?.chapters[0].segments[0].text).toBe("保存后再换模板。");
    expect(script().value).not.toBe("保存后再换模板。");
});

test("首次写入期间继续编辑，后续保存复用同一文档且最后快照落库", async () => {
    holdWrites = true;
    await edit("写入中的旧句子。");
    await click("保存");
    expect(writes).toHaveLength(1);
    await edit("写入时继续修改的新句子。");
    await act(async () => writes[0].complete());
    expect(script().value).toBe("写入时继续修改的新句子。");
    expect(location()).toBe("");
    expect(host.textContent).toContain("尚未保存");
    await click("保存");
    expect(writes).toHaveLength(2);
    expect(writes[1].method).toBe("put");
    expect(writes[1].id).toBe("audio-1");
    await act(async () => writes[1].complete());
    await settle();
    expect(location()).toBe("?project=audio-1");
    expect(script().value).toBe("写入时继续修改的新句子。");
    expect(readAudioProject(documents.get("audio-1")!.doc)?.chapters[0].segments[0].text).toBe("写入时继续修改的新句子。");
});

test("草稿批量生成期间首存不会提升路由并取消余下段落", async () => {
    await edit("批量生成时仍应完成的台词。");
    await click("复制第1段");
    await click("生成本章");
    expect(generations).toHaveLength(1);
    await act(async () => {
        generations[0].resolve({ mode: "audio", audio: { dataUrl: "", storageKey: "resource:batch-audio-1", durationMs: 1000, mimeType: "audio/wav" } } as BackendGenerationResult);
        await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(generations).toHaveLength(2);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 1300)));
    expect(writes.map((entry) => entry.method)).toEqual(["post"]);
    expect(location()).toBe("");
    expect(generations[1].signal.aborted).toBe(false);
    expect(host.querySelectorAll("audio")).toHaveLength(1);
    await act(async () => {
        generations[1].resolve({ mode: "audio", audio: { dataUrl: "", storageKey: "resource:batch-audio-2", durationMs: 1000, mimeType: "audio/wav" } } as BackendGenerationResult);
        await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(host.querySelectorAll("audio")).toHaveLength(2);
    expect(button("生成本章").disabled).toBe(false);
    await click("保存");
    await settle();
    expect(location()).toBe("?project=audio-1");
    expect(writes.map((entry) => entry.method)).toEqual(["post", "put"]);
    expect(readAudioProject(documents.get("audio-1")!.doc)?.chapters[0].segments.every((segment) => segment.audio)).toBe(true);
});
