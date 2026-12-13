import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { ReactNode } from "react";
import type { ImageAsset } from "@/stores/use-asset-store";
import type { TryOnImage } from "@/pages/meiye-commerce/tryon/tryon-plan";

const dom = new Window({ url: "http://localhost/" });
// happy-dom 的原生动画取消会拒绝未消费的 finished；保留真实 motion，使用其 JS 动画路径。
Object.defineProperty(dom.Element.prototype, "animate", { configurable: true, value: undefined });
const globals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    HTMLAnchorElement: dom.HTMLAnchorElement,
    HTMLBodyElement: dom.HTMLBodyElement,
    HTMLHtmlElement: dom.HTMLHtmlElement,
    Element: dom.Element,
    Node: dom.Node,
    SVGElement: dom.SVGElement,
    ShadowRoot: dom.ShadowRoot,
    Event: dom.Event,
    MouseEvent: dom.MouseEvent,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const saved = new Map<string, unknown>();
const storageForScope = (scope = "global") => ({
    getItem: async (key: string) => saved.get(`${scope}:${key}`) ?? null,
    setItem: async (key: string, value: unknown) => {
        saved.set(`${scope}:${key}`, value);
        return value;
    },
    removeItem: async (key: string) => {
        saved.delete(`${scope}:${key}`);
    },
});
mock.module("@/lib/localforage-storage", () => ({ localForageStorage: storageForScope(), localForageStorageForScope: storageForScope }));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { MemoryRouter, Route, Routes, useLocation } = await import("react-router");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const antd = await import("antd");
const notices: Array<{ kind: string; text: string }> = [];
const app = {
    message: Object.fromEntries(["info", "success", "warning", "error"].map((kind) => [kind, (text: string) => notices.push({ kind, text })])),
    modal: {},
};
mock.module("antd", () => ({ ...antd, App: { useApp: () => app } }));
const { MotionConfig } = await import("motion/react");
const { apiClient } = await import("@/services/api/request");
const { setActiveUserScope } = await import("@/lib/user-scope");
const { useUserStore } = await import("@/stores/use-user-store");
const { defaultConfig, useConfigStore } = await import("@/stores/use-config-store");
const { MEIYE_COMMERCE_ROOT_PATH: ROOT } = await import("@/lib/meiye-commerce-routes");
const { SHOP_MARKET, setShopFunction, useShopFunction } = await import("@/pages/shop/shop-context");
const { addChatResources, CHAT_MAX_REFS, updateChatDraft, useChatDraft } = await import("@/pages/shop/shop-edits");
const { useShopImageActions } = await import("@/pages/shop/shop-image");
const { useTryOn } = await import("@/pages/meiye-commerce/tryon/use-tryon");
const { updateTryOnDraft } = await import("@/pages/meiye-commerce/tryon/tryon-runtime");
const { default: ShopWorks } = await import("@/pages/shop/shop-works");

const asset: ImageAsset = {
    id: "fixture-asset",
    kind: "image",
    title: "商品图",
    coverUrl: "",
    tags: [],
    status: "confirmed",
    createdAt: "2026-12-12T12:00:00.000Z",
    updatedAt: "2026-12-12T12:00:00.000Z",
    data: { dataUrl: "", storageKey: "resource:fixture-resource", width: 600, height: 800, bytes: 100, mimeType: "image/png" },
};
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let client: InstanceType<typeof QueryClient>;
let scope: string;
let serial = 0;
let draft: ReturnType<typeof useChatDraft>;
let state: ReturnType<typeof useTryOn>;
let actions: ReturnType<typeof useShopImageActions>;
let path = "";
const unexpectedRequests: string[] = [];
const originalAdapter = apiClient.defaults.adapter;

beforeEach(() => {
    saved.clear();
    dom.localStorage.clear();
    dom.sessionStorage.clear();
    dom.localStorage.setItem("shop-board-intro-v1", "1");
    notices.length = 0;
    unexpectedRequests.length = 0;
    path = "";
    scope = `shop-handoff-${++serial}`;
    setActiveUserScope(scope);
    useUserStore.setState({
        user: { id: scope, username: scope, displayName: scope, role: "user", status: "active" },
        features: { ...useUserStore.getState().features, ecommerceEnabled: true, imageWorkbenchEnabled: true, creditsEnabled: false },
    });
    useConfigStore.setState({ config: { ...defaultConfig, channels: [] } });
    setShopFunction("chat");
    apiClient.defaults.adapter = async (config) => {
        let payload: unknown;
        if (config.method !== "get") {
            unexpectedRequests.push(`${config.method} ${config.url}`);
            throw new Error(`Unexpected write in image handoff: ${config.method} ${config.url}`);
        }
        if (config.url === "/ecommerce/agent-setting") payload = { logicalModelId: "" };
        else if (config.url === "/ecommerce/projects") payload = { projects: [] };
        else if (config.url === "/assets") {
            const assets = config.params?.q ? [] : [asset];
            payload = { assets, page: 1, pageSize: 60, total: assets.length, hasMore: false, kindCounts: {}, categoryCounts: {}, folderCounts: {} };
        } else {
            unexpectedRequests.push(`${config.method} ${config.url}`);
            throw new Error(`Unexpected read in image handoff: ${config.url}`);
        }
        return { data: { code: 0, data: payload, msg: "ok" }, status: 200, statusText: "OK", headers: {}, config };
    };
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    client.clear();
    apiClient.defaults.adapter = originalAdapter;
    expect(unexpectedRequests).toEqual([]);
});

afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

function DraftProbe() {
    draft = useChatDraft();
    return null;
}

function ActionHarness() {
    const { fn, mode, pick, allowed } = useShopFunction();
    state = useTryOn({ scope, fn, market: SHOP_MARKET });
    actions = useShopImageActions(state, mode, pick, allowed);
    return <DraftProbe />;
}

function LocationProbe() {
    path = useLocation().pathname;
    return <DraftProbe />;
}

async function render(children: ReactNode) {
    await act(async () =>
        root.render(
            <MotionConfig reducedMotion="always">
                <QueryClientProvider client={client}>{children}</QueryClientProvider>
            </MotionConfig>,
        ),
    );
}

async function settleUntil(predicate: () => boolean) {
    for (let attempt = 0; attempt < 60 && !predicate(); attempt++) await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(predicate()).toBe(true);
}

async function renderWorks() {
    await render(
        <MemoryRouter initialEntries={[`${ROOT}/works`]}>
            <LocationProbe />
            <Routes>
                <Route path={`${ROOT}/works`} element={<ShopWorks />} />
                <Route path={`${ROOT}/image`} element={<div data-image-destination />} />
            </Routes>
        </MemoryRouter>,
    );
    await settleUntil(() => Boolean(document.querySelector("button.sw2-card")));
}

async function useWorkImage() {
    await act(async () => document.querySelector<HTMLButtonElement>("button.sw2-card")!.click());
    await settleUntil(() => Boolean(document.querySelector(".sb-node")));
    await act(async () => document.querySelector(".sb-node")!.dispatchEvent(new dom.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 100, clientY: 100 })));
    const useButton = [...document.querySelectorAll<HTMLButtonElement>(".sb-menu button")].find((button) => button.textContent?.includes("用这张图（放进输入框）"));
    expect(useButton).toBeDefined();
    await act(async () => useButton!.click());
}

test("参考图按实际接受数量回执，同批重复、已选重复与满额不会改写草稿", async () => {
    await render(<ActionHarness />);
    await act(async () => {
        expect(addChatResources([{ resourceId: "one" }, { resourceId: "one" }, { resourceId: "two" }, { resourceId: "" }])).toEqual({ accepted: 2, duplicates: 1 });
    });
    expect(draft.refs.map((ref) => ref.resourceId)).toEqual(["one", "two"]);
    const beforeDuplicate = JSON.stringify(draft);
    await act(async () => {
        expect(addChatResources([{ resourceId: "one" }])).toEqual({ accepted: 0, duplicates: 1 });
    });
    expect(JSON.stringify(draft)).toBe(beforeDuplicate);
    await act(async () => addChatResources(Array.from({ length: CHAT_MAX_REFS }, (_, index) => ({ resourceId: `extra-${index}` }))));
    expect(draft.refs).toHaveLength(CHAT_MAX_REFS);
    const beforeFull = JSON.stringify(draft);
    await act(async () => {
        expect(addChatResources([{ resourceId: "overflow" }])).toEqual({ accepted: 0, duplicates: 0 });
    });
    expect(JSON.stringify(draft)).toBe(beforeFull);
});

test("对话传图成功才提示成功，重复和满额分别说明原因", async () => {
    await render(<ActionHarness />);
    await act(async () => expect(actions.putImage("one")).toBe(true));
    expect(notices).toEqual([{ kind: "success", text: "已放进参考图" }]);
    notices.length = 0;
    await act(async () => expect(actions.putImage("one")).toBe(false));
    expect(notices).toEqual([{ kind: "info", text: "这张图已在参考图中" }]);
    await act(async () => addChatResources(Array.from({ length: CHAT_MAX_REFS - 1 }, (_, index) => ({ resourceId: `extra-${index}` }))));
    notices.length = 0;
    const before = JSON.stringify(draft);
    await act(async () => expect(actions.putImage("overflow")).toBe(false));
    expect(notices).toEqual([{ kind: "info", text: `参考图最多 ${CHAT_MAX_REFS} 张，请先移除再添加` }]);
    expect(JSON.stringify(draft)).toBe(before);
});

test("换装上传位满额返回零，不在容量警告后追加成功提示", async () => {
    setShopFunction("face-swap");
    await render(<ActionHarness />);
    const image = (slot: "face" | "model", index: number): TryOnImage => ({ id: `${slot}-${index}`, slot, resourceId: `${slot}-${index}`, name: slot, previewUrl: "" });
    await act(async () => updateTryOnDraft(scope, (current) => ({ ...current, images: { "face-swap": [...Array.from({ length: 3 }, (_, index) => image("face", index)), ...Array.from({ length: 8 }, (_, index) => image("model", index))] } })));
    const before = JSON.stringify(state.draft.images);
    await act(async () => expect(state.addResources("face", [{ resourceId: "overflow" }])).toBe(0));
    expect(JSON.stringify(state.draft.images)).toBe(before);
    notices.length = 0;
    await act(async () => expect(actions.putImage("overflow")).toBe(false));
    expect(notices).toHaveLength(1);
    expect(notices[0]!.kind).toBe("warning");
    expect(JSON.stringify(state.draft.images)).toBe(before);
    await act(async () => updateTryOnDraft(scope, (current) => ({ ...current, images: {} })));
    notices.length = 0;
    await act(async () => expect(actions.putImage("accepted")).toBe(true));
    expect(notices).toHaveLength(1);
    expect(notices[0]!.kind).toBe("success");
    expect(Object.values(state.draft.images).flat().map((item) => item.resourceId)).toEqual(["accepted"]);
});

test("真实作品页对照台的用图操作携带参考图进入真实生图路由", async () => {
    await renderWorks();
    await useWorkImage();
    expect(path).toBe(`${ROOT}/image`);
    expect(host.querySelector("[data-image-destination]")).not.toBeNull();
    expect(draft.refs.map((ref) => ref.resourceId)).toEqual(["fixture-resource"]);
    expect(notices.filter((notice) => notice.kind === "success")).toHaveLength(1);
});

test.each(["duplicate", "full"] as const)("真实作品页 %s 时保留对照台且不跳转、不误报成功", async (reason) => {
    updateChatDraft((current) => ({ ...current, text: "保留当前草稿", refs: [] }));
    addChatResources(reason === "duplicate" ? [{ resourceId: "fixture-resource" }] : Array.from({ length: CHAT_MAX_REFS }, (_, index) => ({ resourceId: `existing-${index}` })));
    await renderWorks();
    const before = JSON.stringify(draft);
    await useWorkImage();
    expect(path).toBe(`${ROOT}/works`);
    expect(document.querySelector(".sb-root")).not.toBeNull();
    expect(JSON.stringify(draft)).toBe(before);
    expect(notices.some((notice) => notice.kind === "success")).toBe(false);
    expect(notices).toEqual([{ kind: "info", text: reason === "duplicate" ? "这张图已在参考图中" : `参考图最多 ${CHAT_MAX_REFS} 张，请先移除再添加` }]);
});
