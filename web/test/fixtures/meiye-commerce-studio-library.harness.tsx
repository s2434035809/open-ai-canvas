import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { Window } from "happy-dom";
import type { HttpRequestConfig } from "@/services/api/request";
import type { Asset } from "@/stores/use-asset-store";

const dom = new Window({ url: "http://localhost/ecommerce", settings: { device: { prefersReducedMotion: "reduce" } } });
const globals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    sessionStorage: dom.sessionStorage,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    SVGElement: dom.SVGElement,
    ShadowRoot: dom.ShadowRoot,
    Event: dom.Event,
    KeyboardEvent: dom.KeyboardEvent,
    Image: dom.Image,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { MemoryRouter } = await import("react-router");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { http } = await import("@/services/api/request");
const { CommerceStudioLibrary } = await import("@/pages/meiye-commerce/studio-library");

const projects = [
    { id: "sku/1&2", name: "新品香薰", draftJson: "{}" },
    { id: "blank", name: "", draftJson: JSON.stringify({ productName: "旅行水杯" }) },
    ...["tryon", "shop-edit"].map((kind) => ({ id: kind, name: kind, draftJson: JSON.stringify({ execution: { kind } }) })),
];
const coverUrl = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
const base = { coverUrl, tags: [], createdAt: "2026-12-01", updatedAt: "2026-12-02" };
const assets: Asset[] = [
    { ...base, id: "photo", title: "商品主图", kind: "image", data: { dataUrl: coverUrl, width: 1, height: 1, bytes: 26, mimeType: "image/gif" } },
    { ...base, id: "clip", title: "商品短片", kind: "video", data: { url: "/clip.mp4", width: 1280, height: 720, bytes: 2048, mimeType: "video/mp4" } },
    { ...base, id: "copy", title: "商品文案", kind: "text", data: { content: "描述" } },
];
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let client: InstanceType<typeof QueryClient>;
const onScene = mock();
const onTemplate = mock();

beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } });
    spyOn(http, "get").mockImplementation((async (path: string, options?: HttpRequestConfig) => {
        if (path === "/ecommerce/projects") return { projects };
        if (path === "/assets") return { assets, ...options?.params, total: assets.length, hasMore: false };
        throw new Error(`unexpected GET ${path}`);
    }) as typeof http.get);
});
afterEach(async () => {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    mock.restore();
    onScene.mockClear();
    onTemplate.mockClear();
});
afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

async function open(scope = "shop-a", disabled = false) {
    await act(async () =>
        root.render(
            <MemoryRouter initialEntries={["/ecommerce"]}>
                <QueryClientProvider client={client}>
                    <CommerceStudioLibrary scope={scope} disabled={disabled} onScene={onScene} onTemplate={onTemplate} />
                </QueryClientProvider>
            </MemoryRouter>,
        ),
    );
    return Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
}
async function waitFor(selector: string) {
    const end = Date.now() + 2500;
    while (!document.querySelector(selector) && Date.now() < end)
        await act(async () => {
            await Bun.sleep(10);
        });
    expect(document.querySelector(selector), host.textContent ?? selector).not.toBeNull();
}

test("项目只列策划草稿，链接编码 ID，并直接露出高级策划与全部作品", async () => {
    const tabs = await open();
    expect(tabs.map((button) => button.textContent)).toEqual(["我的电商项目", "我的电商作品", "灵感模板"]);
    await waitFor('[aria-label="打开项目：新品香薰"]');
    expect(http.get).toHaveBeenCalledTimes(1);
    expect(http.get).toHaveBeenCalledWith("/ecommerce/projects");
    expect(Array.from(host.querySelectorAll('a[aria-label^="打开项目"]'), (item) => item.textContent)).toEqual(["新品香薰", "旅行水杯"]);
    expect(host.querySelector('[aria-label="打开项目：新品香薰"]')?.getAttribute("href")).toBe("/ecommerce/workbench/agent?project=sku%2F1%262");
    expect(host.querySelector('a[href="/ecommerce/workbench/works"]')?.textContent?.trim()).toBe("查看全部作品");
    expect(host.querySelector('a[href="/ecommerce/workbench/agent"]')?.textContent?.trim()).toBe("高级策划");
});

test("切换至作品才请求电商素材，过滤文本并打开真实视频预览", async () => {
    const [, works] = await open();
    await act(async () => works.click());
    await waitFor('[aria-label="预览作品：商品短片"]');
    expect(http.get).toHaveBeenCalledWith("/assets", expect.objectContaining({ params: { page: 1, pageSize: 12, status: "active", scope: "ecommerce" } }));
    const cards = host.querySelectorAll<HTMLButtonElement>('button[aria-label^="预览作品"]');
    expect(Array.from(cards, (card) => card.textContent)).toEqual(["商品主图", "商品短片"]);
    await act(async () => cards[1].click());
    const video = '[role="dialog"] video[aria-label="商品短片"]';
    await waitFor(video);
    expect(document.querySelector(video)?.getAttribute("src")).toBe("/clip.mp4");
});

test("灵感模板回传完整指令与场景，发送中禁用两个入口", async () => {
    const [, , ideas] = await open();
    await act(async () => ideas.click());
    const template = host.querySelector<HTMLButtonElement>('[aria-label="使用极简白底主图模板"]')!;
    const scene = host.querySelector<HTMLButtonElement>(".ecs-landing-application")!;
    await act(async () => {
        template.click();
        scene.click();
    });
    expect(onTemplate).toHaveBeenCalledWith(expect.objectContaining({ id: "clean-white", instruction: expect.stringContaining("纯白背景主图"), scene: expect.objectContaining({ label: "白底图" }) }));
    expect(onScene).toHaveBeenCalledWith(expect.objectContaining({ label: "白底图", imageType: "white" }));
    await open("shop-a", true);
    expect(template.disabled).toBe(true);
    expect(scene.disabled).toBe(true);
});

test("方向键循环、Home 与 End 同步焦点、选中态和面板标签", async () => {
    const tabs = await open();
    tabs[0].focus();
    for (const [key, index] of [
        ["ArrowLeft", 2],
        ["ArrowRight", 0],
        ["ArrowRight", 1],
        ["End", 2],
        ["Home", 0],
    ] as const) {
        await act(async () => {
            document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
        });
        expect(document.activeElement).toBe(tabs[index]);
        expect(tabs.map((tab) => tab.tabIndex)).toEqual(tabs.map((_, i) => (i === index ? 0 : -1)));
        expect(host.querySelector('[role="tab"][aria-selected="true"]')).toBe(tabs[index]);
        expect(host.querySelector('[role="tabpanel"]')?.getAttribute("aria-labelledby")).toBe(tabs[index].id);
    }
});

test("切换账号后不再展示原账号的作品与策划草稿", async () => {
    const [drafts, works] = await open();
    await waitFor('[aria-label="打开项目：新品香薰"]');
    await act(async () => works.click());
    await waitFor('[aria-label="预览作品：商品主图"]');
    spyOn(http, "get").mockResolvedValueOnce({ assets: [] }).mockResolvedValueOnce({ projects: [] });
    await open("shop-b");
    await waitFor('[data-kind="first-use"]');
    expect(host.textContent).toContain("还没有电商作品");
    expect(host.textContent).not.toContain("商品主图");
    await act(async () => drafts.click());
    await waitFor('[data-kind="first-use"]');
    expect(host.textContent).toContain("还没有电商项目");
    expect(host.textContent).not.toContain("新品香薰");
});

test("项目加载失败时保留原因，点击重试重新查询", async () => {
    spyOn(http, "get").mockRejectedValueOnce(new Error("项目请求超时"));
    await open();
    await waitFor('[role="alert"] button');
    expect(host.textContent).toContain("项目请求超时");
    await act(async () => host.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
    await waitFor('[aria-label="打开项目：新品香薰"]');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(http.get).toHaveBeenCalledTimes(2);
});
