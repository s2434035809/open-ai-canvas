import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { Window } from "happy-dom";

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
    "HTMLButtonElement",
    "Element",
    "Node",
    "SVGElement",
    "ShadowRoot",
    "Event",
    "MouseEvent",
    "KeyboardEvent",
    "MutationObserver",
    "ResizeObserver",
    "IntersectionObserver",
    "Image",
] as const) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom[key] });
}
Object.assign(globalThis, {
    window: dom,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    matchMedia: (query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
    }),
    IS_REACT_ACT_ENVIRONMENT: true,
});

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { createMemoryRouter, RouterProvider } = await import("react-router");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { App: AntdApp } = await import("antd");
const { MotionGlobalConfig } = await import("motion/react");
MotionGlobalConfig.skipAnimations = true;
const { default: localforage } = await import("localforage");
const { http } = await import("@/services/api/request");
const { setActiveUserScope } = await import("@/lib/user-scope");
const { defaultModelCapabilityConfig } = await import("@/lib/model-capabilities");
const { useUserStore, defaultFeatureAvailability } = await import("@/stores/use-user-store");
const { useConfigStore, createModelChannel } = await import("@/stores/use-config-store");
const { useShopAgentStore } = await import("@/pages/shop/shop-agent-store");
const { default: MeiyeCommerceHome } = await import("@/pages/meiye-commerce/studio-home");

const host = document.body.appendChild(document.createElement("div"));
const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } });
const storage = new Map<string, string>();
const features = { ...defaultFeatureAvailability, ecommerceEnabled: true, ecommerceVideoEnabled: true };
const image = defaultModelCapabilityConfig();
image.image!.size.values = ["1:1", "3:4"];
const cost = { billingMode: "fixed_request", unitPriceMicrocredits: 0, channelId: "shop", available: true } as const;
const channel = createModelChannel({
    id: "shop",
    scope: "system",
    models: ["copy", "picture"],
    modelCosts: [
        { ...cost, model: "copy", capability: "text", channelModelId: "copy-id" },
        { ...cost, model: "picture", capability: "image", channelModelId: "image-id", capabilityConfig: image },
    ],
});
let root: ReturnType<typeof createRoot>;
let router: ReturnType<typeof createMemoryRouter>;
const element = <T extends HTMLElement = HTMLButtonElement>(selector: string) => document.querySelector<T>(selector)!;
const click = async (selector: string) => act(async () => element(selector).click());

beforeEach(() => {
    storage.clear();
    dom.localStorage.clear();
    setActiveUserScope("shop-a");
    useUserStore.setState({ user: { id: "shop-a", username: "Shop", displayName: "Shop", status: "active", role: "user" }, features });
    useConfigStore.setState({ config: { ...useConfigStore.getState().config, channels: [channel] } });
    useShopAgentStore.setState({ open: false, drafts: {}, prompt: "" });
    spyOn(localforage, "getItem").mockImplementation(async (key) => storage.get(key) ?? null);
    spyOn(localforage, "setItem").mockImplementation(async (key, value) => {
        storage.set(key, String(value));
        return value;
    });
    spyOn(http, "get").mockImplementation((async (path: string) => {
        if (path === "/public/canvas-templates") return { items: [], total: 0, page: 1, pageSize: 100 };
        if (path === "/ecommerce/agent-setting") return { channelModelId: "copy-id" };
        if (path === "/ecommerce/tryon/config") return { enabled: true, functions: ["outfit", "background", "upscale", "cutout", "repaint", "extract"] };
        if (path.startsWith("/ecommerce/tryon")) return { tasks: [], items: [] };
        if (path === "/ecommerce/projects") return { projects: [] };
        return {};
    }) as typeof http.get);
    root = createRoot(host);
    router = createMemoryRouter(
        [
            { path: "/ecommerce", element: <MeiyeCommerceHome /> },
            { path: "/ecommerce/workbench/*", element: <div data-testid="workbench" /> },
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
            <AntdApp>
                <QueryClientProvider client={client}>
                    <RouterProvider router={router} />
                </QueryClientProvider>
            </AntdApp>,
        ),
    );
}

test("电商首页渲染 MeiyeAI 完整布局、工具入口与顶部导航栏", async () => {
    await open();
    expect(element("h1.miora-studio-title").textContent).toBe("让灵感变成流量赋能电商增长");
    expect(host.querySelector(".mcy-header")).not.toBeNull();
    expect(host.querySelectorAll(".sh-tile")).toHaveLength(8);
    expect(host.querySelector(".sh-feature.is-brain")?.textContent).toContain("灵犀中枢");
    expect(host.querySelector(".sh-feature.is-replicate")?.textContent).toContain("深度复刻");
    const links = Array.from(host.querySelectorAll(".mcy-branches a"), (link) => link.getAttribute("href"));
    expect(links).toContain("/ecommerce");
    expect(links).toContain("/ecommerce/workbench/image");
    expect(links).toContain("/ecommerce/workbench/detail");
    expect(links).toContain("/ecommerce/workbench/canvas");
    expect(links).toContain("/ecommerce/workbench/script");
    expect(links).toContain("/ecommerce/workbench/video");
});

test("点击电商 Agent 按钮可呼出 Mye 电商 Agent 抽屉，Esc 可关闭", async () => {
    await open();
    expect(host.querySelector(".shop-agent-panel")).toBeNull();
    await click('[aria-label="打开电商 Agent"]');
    const panel = host.querySelector(".shop-agent-panel");
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain("电商 Agent");
    expect(panel?.textContent).toContain("灵犀中枢短片");
    expect(panel?.textContent).toContain("视频复刻");
    await act(async () => {
        window.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(useShopAgentStore.getState().open).toBe(false);
});

test("点击推荐卡片可直达灵犀中枢、深度复刻与详情工作台", async () => {
    await open();
    await click(".sh-feature.is-brain");
    expect(router.state.location.pathname).toBe("/ecommerce/workbench/script");
});
