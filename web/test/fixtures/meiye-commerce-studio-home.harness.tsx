import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { Window } from "happy-dom";
import type { CreateAgentRunInput } from "@/services/api/agent";

const dom = new Window({ url: "http://localhost/ecommerce", settings: { device: { prefersReducedMotion: "reduce" } } });
for (const key of [
    "document",
    "navigator",
    "localStorage",
    "sessionStorage",
    "HTMLElement",
    "HTMLAnchorElement",
    "HTMLBodyElement",
    "HTMLHtmlElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLSelectElement",
    "Element",
    "Node",
    "SVGElement",
    "ShadowRoot",
    "Event",
    "MouseEvent",
    "MutationObserver",
    "ResizeObserver",
    "Image",
] as const) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom[key] });
}
Object.assign(globalThis, { window: dom, getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true });

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { createMemoryRouter, RouterProvider } = await import("react-router");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { default: localforage } = await import("localforage");
const { http, ApiError } = await import("@/services/api/request");
const { setActiveUserScope, scopedStorageKey } = await import("@/lib/user-scope");
const { defaultModelCapabilityConfig } = await import("@/lib/model-capabilities");
const { useUserStore, defaultFeatureAvailability } = await import("@/stores/use-user-store");
const { useConfigStore, createModelChannel } = await import("@/stores/use-config-store");
const { useShopAgentStore } = await import("@/pages/shop/shop-agent-store");
const { takeShopDetailHandoff } = await import("@/pages/shop/detail-handoff");
const { COMMERCE_IMAGE_RESOURCE_DND_TYPE } = await import("@/pages/meiye-commerce/image-transfer");
const { default: MeiyeCommerceHome } = await import("@/pages/meiye-commerce/studio-home");

const host = document.body.appendChild(document.createElement("div"));
const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } });
const storage = new Map<string, string>();
const calls: { path: string; body: CreateAgentRunInput }[] = [];
const features = { ...defaultFeatureAvailability, ecommerceEnabled: true, ecommerceVideoEnabled: true };
const vision = defaultModelCapabilityConfig();
vision.text!.references.maxImages = 3;
const image = defaultModelCapabilityConfig();
image.image!.size.values = ["1:1", "3:4"];
const cost = { billingMode: "fixed_request", unitPriceMicrocredits: 0, channelId: "shop", available: true } as const;
const channel = createModelChannel({
    id: "shop",
    scope: "system",
    models: ["copy", "vision", "picture"],
    modelCosts: [
        { ...cost, model: "copy", capability: "text", channelModelId: "copy-id" },
        { ...cost, model: "vision", capability: "text", channelModelId: "vision-id", capabilityConfig: vision },
        { ...cost, model: "picture", capability: "image", channelModelId: "image-id", capabilityConfig: image },
    ],
});
let root: ReturnType<typeof createRoot>;
let router: ReturnType<typeof createMemoryRouter>;
let editor: HTMLTextAreaElement;
const element = <T extends HTMLElement = HTMLButtonElement>(selector: string) => document.querySelector<T>(selector)!;
const click = async (selector: string) => act(async () => element(selector).click());

beforeEach(() => {
    storage.clear();
    calls.length = 0;
    setActiveUserScope("shop-a");
    useUserStore.setState({ user: { id: "shop-a", username: "Shop", displayName: "Shop", status: "active", role: "user" }, features });
    useConfigStore.setState({ config: { ...useConfigStore.getState().config, channels: [channel] } });
    useShopAgentStore.setState({ drafts: {}, prompt: "" });
    spyOn(localforage, "getItem").mockImplementation(async (key) => storage.get(key) ?? null);
    spyOn(localforage, "setItem").mockImplementation(async (key, value) => {
        storage.set(key, String(value));
        return value;
    });
    spyOn(http, "get").mockImplementation((async (path: string) => {
        if (path === "/ecommerce/projects") return { projects: [] };
        if (path === "/ecommerce/agent-setting") return { channelModelId: "copy-id", vision: { channelModelId: "vision-id" } };
        if (path === "/resources/sku-1") return { resource: { id: "sku-1", kind: "image", status: "ready", mimeType: "image/png", size: 123 } };
        throw new Error(`unexpected GET ${path}`);
    }) as typeof http.get);
    spyOn(http, "post").mockImplementation((async (path: string, body: CreateAgentRunInput) => {
        calls.push({ path, body });
        return { run: { id: `turn-${calls.length}`, surface: "creation", status: "running" } };
    }) as typeof http.post);
    spyOn(globalThis, "fetch").mockImplementation((async (url: string) => {
        const runId = url.match(/\/agent\/runs\/([^/]+)\/events\?after=\d+$/)?.[1];
        if (!runId) throw new Error(`unexpected stream ${url}`);
        const event = (type: string, data: unknown) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
        const delta = (seq: number, text: string) => event("agent_event", { runId, eventId: `${runId}:${seq}`, seq, type: "assistant_delta", payload: { messageId: `${runId}-answer`, text } });
        const stream = delta(1, "建议先做") + delta(2, "详情页。") + event("run_snapshot", { id: runId, status: "completed", cleanupPending: false, eventCount: 2 });
        return new Response(stream, { headers: { "content-type": "text/event-stream" } });
    }) as typeof fetch);
    root = createRoot(host);
    router = createMemoryRouter(
        [
            { path: "/ecommerce", element: <MeiyeCommerceHome /> },
            { path: "/ecommerce/workbench/*", element: <div /> },
        ],
        { initialEntries: ["/ecommerce"] },
    );
});
afterEach(async () => {
    await act(async () => root.unmount());
    router.dispose();
    client.clear();
    mock.restore();
});
afterAll(() => dom.happyDOM.abort());

async function open() {
    await act(async () =>
        root.render(
            <QueryClientProvider client={client}>
                <RouterProvider router={router} />
            </QueryClientProvider>,
        ),
    );
    editor = element<HTMLTextAreaElement>('[aria-label="电商助手输入"]');
    expect(editor.disabled, host.textContent ?? "").toBe(false);
}

async function type(text: string) {
    await act(async () => {
        Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, "value")!.set!.call(editor, text);
        editor.dispatchEvent(new dom.Event("input", { bubbles: true }));
    });
}

async function enter(options: KeyboardEventInit = {}) {
    const event = new dom.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...options });
    await act(async () => {
        editor.dispatchEvent(event);
    });
    return event.defaultPrevented;
}

async function addProduct(kind: "drop" | "paste") {
    const data = new dom.DataTransfer();
    data.setData(COMMERCE_IMAGE_RESOURCE_DND_TYPE, JSON.stringify({ resourceId: "sku-1", name: "商品.png" }));
    const event = new dom.Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(event, kind === "drop" ? "dataTransfer" : "clipboardData", { value: data });
    await act(async () => {
        editor.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(host.querySelectorAll(".commerce-studio-thumbs img")).toHaveLength(1);
}

test("首页保留两套视频与五个独立工具，仅双权限时显示商品视频", async () => {
    await open();
    expect(element("h1").textContent).toBe("让灵感变成流量赋能电商增长");
    expect(Array.from(host.querySelectorAll(".miora-studio-page-backdrop video"), (video) => video.getAttribute("src"))).toEqual(["/studio/aklio-hero-ecommerce.mp4", "/studio/aklio-hero-ecommerce-dark.mp4"]);
    const links = () => Array.from(host.querySelectorAll(".miora-studio-quick-card"), (link) => link.getAttribute("href"));
    const manual = ["image", "detail", "batch", "canvas", "hot"].map((slug) => `/ecommerce/workbench/${slug}`);
    const videoOnly = ["video", "clip", "script", "image?media=video"].map((slug) => `/ecommerce/workbench/${slug}`);
    expect(links()).toEqual([...manual, ...videoOnly]);
    expect(host.querySelector(".mcy-header, a[href*='templates']")).toBeNull();
    for (const flag of ["ecommerceVideoEnabled", "ecommerceEnabled"]) {
        await act(async () => useUserStore.setState({ features: { ...features, [flag]: false } }));
        expect(links()).toEqual(manual);
    }
});

test("直接 Enter 首发自然语言，分片合并，点击继续同一会话，输入法和换行不提交", async () => {
    await open();
    expect(element('[aria-label="发送给电商助手"]').disabled).toBe(true);
    await type("  帮我提炼香薰卖点  ");
    expect(await enter({ isComposing: true })).toBe(false);
    expect(await enter({ shiftKey: true })).toBe(false);
    expect(calls).toHaveLength(0);
    expect(await enter()).toBe(true);
    expect(calls[0]).toMatchObject({ path: "/agent/runs", body: { surface: "creation", channelModelKey: "copy", permissionMode: "read_only", budget: { maxGenerationTasks: 0, maxVideoSeconds: 0 }, attachments: [] } });
    expect(calls[0].body.prompt).toContain("用户需求：帮我提炼香薰卖点");
    expect(calls[0].body.budget!.maxCredits).toBeGreaterThan(0);
    expect(editor.value).toBe("");
    expect(element('[data-role="assistant"]').textContent).toBe("建议先做详情页。");
    expect(element(".commerce-studio-actions a").getAttribute("href")).toBe("/ecommerce/workbench/detail");
    await type("想做批量换装");
    await click('[aria-label="发送给电商助手"]');
    expect(calls[1].path).toBe("/agent/runs/turn-1/messages");
    expect(element(".commerce-studio-actions a").getAttribute("href")).toBe("/ecommerce/workbench/batch");
});

test("灵感模板回填并聚焦，设置与商品图随对话进入高级策划草稿，不自动生成", async () => {
    await open();
    await click('[role="tab"]:last-child');
    await click('[aria-label="使用极简白底主图模板"]');
    expect(document.activeElement).toBe(editor);
    expect(editor.value).toContain("纯白背景主图");
    await addProduct("paste");
    await click('[aria-label="创作设置"]');
    const setting = async (label: string, value: string) => {
        const select = Array.from(document.querySelectorAll(".commerce-studio-settings label"))
            .find((item) => item.querySelector("span")?.textContent === label)!
            .querySelector("select")!;
        await act(async () => {
            select.value = value;
            select.dispatchEvent(new dom.Event("change", { bubbles: true }));
        });
        expect(select.value).toBe(value);
    };
    await setting("投放平台", "jd");
    await setting("生图模型", "shop::picture");
    await setting("画面比例", "3:4");
    await click('[aria-label="创作设置"]');
    await enter();
    expect(calls[0].body).toMatchObject({ channelModelKey: "vision", attachmentMode: "replace", attachments: [{ resourceId: "sku-1", storageKey: "resource:sku-1", kind: "image", role: "product" }] });
    for (const fragment of ["创作场景：白底图", "投放平台：京东", "画面比例：3:4"]) expect(calls[0].body.prompt).toContain(fragment);
    await click(".commerce-studio-actions button");
    expect(router.state.location.pathname).toBe("/ecommerce/workbench/agent");
    const draftId = new URLSearchParams(router.state.location.search).get("new");
    const handoff = takeShopDetailHandoff(draftId);
    expect(handoff).toMatchObject({ autoStart: false, draft: { imageType: "white", ratio: "3:4", imageModel: "shop::picture", platform: "jd", references: [{ resourceId: "sku-1" }] } });
    expect(handoff?.draft.instruction).toContain("建议先做详情页。");
    expect(takeShopDetailHandoff(draftId)).toBeNull();
    expect(calls).toHaveLength(1);
});

test("拖入商品图可推荐视频并传首帧，移除后续轮显式清空附件", async () => {
    await open();
    await addProduct("drop");
    await type("给这款香薰设计商品视频");
    await enter();
    expect(element(".commerce-studio-actions a").getAttribute("href")).toBe("/ecommerce/workbench/image?media=video&ref=sku-1");
    await click('[aria-label="移除商品图 1"]');
    await type("下一步怎么做");
    await enter();
    expect(calls[1].body).toMatchObject({ channelModelKey: "copy", attachments: [], attachmentMode: "replace" });
});

test("旧画布场景恢复历史，首发从独立 creation 会话开始", async () => {
    storage.set(scopedStorageKey("shop-canvas-assistant-v1"), JSON.stringify({ messages: [{ id: "old", role: "user", text: "上次需求" }], run: { id: "canvas-run", status: "completed", surface: "canvas" } }));
    await open();
    expect(host.textContent).toContain("上次需求");
    await type("接下来做主图");
    await enter();
    expect(calls[0].path).toBe("/agent/runs");
});

test("单独发图可启动分析，保留在输入框的上轮商品图不会因空回车重复提交", async () => {
    await open();
    await addProduct("paste");
    await enter();
    expect(calls[0].body.attachments?.[0].resourceId).toBe("sku-1");
    expect(element('[aria-label="发送给电商助手"]').disabled).toBe(true);
    await enter();
    expect(calls).toHaveLength(1);
});

for (const rejection of [new ApiError("会话已有更新", { status: 409, reason: "agent_session_stale_parent" }), new ApiError("对话已有更新", { status: 409, reason: "agent_conversation_stale_parent" }), new ApiError("Agent 会话不存在", { status: 404 })]) {
    test(`${rejection.message}时保留历史、草稿和图片，等用户重发后才开启新会话`, async () => {
        await open();
        await type("帮我想想商品卖点");
        await enter();
        const post = spyOn(http, "post");
        post.mockRejectedValueOnce(rejection);
        await addProduct("drop");
        await type("用这张图做详情页");
        await enter();
        expect(editor.disabled).toBe(false);
        expect(editor.value).toBe("用这张图做详情页");
        expect(element('[role="alert"]').textContent).toContain(rejection.message);
        expect(element('[role="alert"]').textContent).toContain("新会话");
        expect(host.querySelectorAll('[data-role="user"]')).toHaveLength(1);
        expect(host.querySelectorAll(".commerce-studio-thumbs img")).toHaveLength(1);
        expect(JSON.parse(storage.get(scopedStorageKey("shop-canvas-assistant-v1"))!)).toMatchObject({ run: null, cursor: 0, pending: null });
        expect(calls).toHaveLength(1);
        await enter();
        expect(calls[1]).toMatchObject({ path: "/agent/runs", body: { attachments: [{ resourceId: "sku-1" }] } });
    });
}

test("业务码明确拒绝时保留有效父轮", async () => {
    await open();
    await type("想做主图");
    await enter();
    spyOn(http, "post").mockRejectedValueOnce(new ApiError("积分不足", { status: 200, code: 402 }));
    await type("给我两套方案");
    await enter();
    expect(editor.value).toBe("给我两套方案");
    expect(element('[role="alert"]').textContent).toBe("积分不足");
    await enter();
    expect(calls[1].path).toBe("/agent/runs/turn-1/messages");
});

test("服务端明确拒绝后恢复草稿，状态未确认时仅重试同一个请求", async () => {
    await open();
    const post = spyOn(http, "post");
    post.mockRejectedValueOnce(new ApiError("模型不可用", { status: 400 }));
    await type("策划一组产品图");
    await enter();
    expect(editor.value).toBe("策划一组产品图");
    expect(element('[role="alert"]').textContent).toBe("模型不可用");
    post.mockRejectedValueOnce(new Error("传输超时"));
    await enter();
    expect(editor.disabled).toBe(true);
    const retry = () =>
        Array.from(host.querySelectorAll("button"))
            .find((button) => button.textContent === "重试未确认的请求")!
            .click();
    post.mockRejectedValueOnce(new ApiError("会话已有更新", { status: 409, reason: "agent_session_stale_parent" }));
    await act(async () => retry());
    expect(editor.disabled).toBe(true);
    expect(post.mock.calls[2][1]).toEqual(post.mock.calls[1][1]);
    await act(async () => retry());
    expect(post.mock.calls[3][1]).toEqual(post.mock.calls[1][1]);
    expect(host.querySelectorAll('[data-role="user"]')).toHaveLength(1);
    expect(editor.disabled).toBe(false);
});
