import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { Window } from "happy-dom";
import type { PinterestPinItem } from "@/services/api/design-integrations";
import type { DesignElement } from "@/lib/design/contracts";

const dom = new Window({ url: "http://localhost/" });
const globals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { apiClient } = await import("@/services/api/request");
const { usePinterestFeed } = await import("@/pages/art/use-pinterest-feed");
const { ArtSelectedElementFloatingBar } = await import("@/pages/design/modules/art/design-art-selection-bar");
const { DesignArtDrawer } = await import("@/pages/design/modules/art/design-art-drawer");
const { createDesignStore } = await import("@/lib/design/store");
const { scopedLocalStorage, setActiveUserScope } = await import("@/lib/user-scope");
const { useArtXiaoyingStore } = await import("@/pages/art/art-xiaoying-memory-store");
import type { ArtDrawerProps } from "@/pages/design/modules/art/design-art-drawer";

type PendingRequest = {
    url: string;
    params: Record<string, string>;
    resolve: (data: unknown) => void;
    reject: (error: Error) => void;
};
let requests: PendingRequest[];
let request: ReturnType<typeof spyOn<typeof apiClient, "request">>;
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
let feed: ReturnType<typeof usePinterestFeed>;

function Harness({ active, storageKey }: { active: boolean; storageKey?: string }) {
    feed = usePinterestFeed(active, storageKey);
    return <input aria-label="查询草稿" value={feed.query} onChange={(event) => feed.setQuery(event.target.value)} />;
}

const pin = (id: string): PinterestPinItem => ({
    id,
    title: id,
    description: "",
    dominantColor: "",
    width: 600,
    height: 800,
    imageUrl: `https://images.example/${id}.jpg`,
    thumbUrl: `https://images.example/${id}-thumb.jpg`,
    proxyImageUrl: "",
    proxyThumbUrl: "",
    pinUrl: "",
    author: "",
});

beforeEach(() => {
    localStorage.clear();
    setActiveUserScope("pinterest-user-a");
    requests = [];
    request = spyOn(apiClient, "request").mockImplementation(
        (config) =>
            new Promise((resolve, reject) => {
                requests.push({
                    url: config.url || "",
                    params: config.params as Record<string, string>,
                    resolve: (data) => resolve({ data: { code: 0, data, msg: "ok" }, status: 200, headers: {} }),
                    reject,
                });
            }),
    );
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    request.mockRestore();
});

afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

const render = async (active = true, storageKey?: string) => act(async () => root.render(<Harness active={active} storageKey={storageKey} />));
const complete = async (index: number, items: PinterestPinItem[] = [], bookmark = "") => act(async () => requests[index]!.resolve({ items, bookmark, query: requests[index]!.params.q }));
const completeBoard = async (index: number, items: PinterestPinItem[] = []) => act(async () => requests[index]!.resolve({ items, sourceType: "board", title: "测试画板", handle: "user" }));
const search = async (query: string, bookmark?: string) =>
    act(async () => {
        void feed.search(query, bookmark);
    });

test("首次默认加载只执行一次，咖啡节海报空结果和切换面板均不回到预设", async () => {
    await render(false);
    expect(requests).toHaveLength(0);
    await render();
    expect(requests.map((request) => request.params.q)).toEqual(["极简海报"]);
    await complete(0);
    expect(feed.loading).toBe(false);
    await search("咖啡节海报");
    await complete(1);
    await render(false);
    await render();
    expect(requests.map((request) => request.params.q)).toEqual(["极简海报", "咖啡节海报"]);
    expect(feed.query).toBe("咖啡节海报");
    expect(feed.resultQuery).toBe("咖啡节海报");
    expect(feed.pins).toEqual([]);
    expect(host.querySelector<HTMLInputElement>("input")!.value).toBe("咖啡节海报");
});

test("慢请求完成后不覆盖输入中的新文案，分页仍使用已提交查询", async () => {
    await render();
    await complete(0);
    await search("咖啡节海报");
    await act(async () => feed.setQuery("新年海报"));
    await complete(1, [pin("coffee")], "coffee-page-2");
    expect(feed.query).toBe("新年海报");
    await search(feed.resultQuery, feed.bookmark);
    expect(requests[2]!.params).toEqual({ q: "咖啡节海报", bookmark: "coffee-page-2" });
    await complete(2, [pin("coffee-2")]);
    expect(feed.pins.map((item) => item.id)).toEqual(["coffee", "coffee-2"]);
    expect(feed.query).toBe("新年海报");
});

test("后发搜索胜出，旧响应和旧错误均不覆盖新结果或加载状态", async () => {
    await render();
    await search("咖啡节海报");
    await complete(0, [pin("old-default")]);
    expect(feed.loading).toBe(true);
    expect(feed.pins).toEqual([]);
    await search("新年海报");
    await complete(2, [pin("new-year")]);
    await act(async () => requests[1]!.reject(new Error("旧搜索失败")));
    expect(feed.pins.map((item) => item.id)).toEqual(["new-year"]);
    expect(feed.query).toBe("新年海报");
    expect(feed.error).toBe("");
    expect(feed.loading).toBe(false);
});

test("画板连接和关键词搜索共享请求顺序，空画板不触发预设搜索", async () => {
    await render();
    await complete(0);
    let staleBoard: Awaited<ReturnType<typeof feed.connectBoard>>;
    await act(async () => {
        void feed.connectBoard("user/board").then((result) => {
            staleBoard = result;
        });
    });
    expect(requests[1]!.url).toBe("/design/pinterest/board");
    await search("咖啡节海报");
    await complete(2, [pin("coffee")]);
    await act(async () => requests[1]!.resolve({ items: [pin("old-board")], sourceType: "board", title: "旧画板", handle: "user" }));
    expect(staleBoard).toBeUndefined();
    expect(feed.pins.map((item) => item.id)).toEqual(["coffee"]);
    await act(async () => {
        void feed.connectBoard("user/empty");
    });
    await act(async () => requests[3]!.resolve({ items: [], sourceType: "board", title: "空画板", handle: "user" }));
    expect(feed.pins).toEqual([]);
    expect(feed.bookmark).toBe("");
    expect(requests).toHaveLength(4);
    expect(feed.query).toBe("咖啡节海报");
});

test("最新搜索失败明确暴露错误，手动重试后恢复，不改写关键词", async () => {
    await render();
    await complete(0);
    await search("咖啡节海报");
    await act(async () => requests[1]!.reject(new Error("Pinterest 暂时无法访问")));
    expect(feed.error).toBe("Pinterest 暂时无法访问");
    expect(feed.query).toBe("咖啡节海报");
    expect(requests).toHaveLength(2);
    await search(feed.query);
    await complete(2, [pin("retry")]);
    expect(feed.error).toBe("");
    expect(feed.pins.map((item) => item.id)).toEqual(["retry"]);
});

test("按当前搜索源刷新，实际卸载重挂载保留已提交查询和未提交草稿，账号间隔离", async () => {
    const storageKey = "pinterest-feed-test";
    await render(true, storageKey);
    await complete(0);
    await search("咖啡节海报");
    await complete(1, [pin("coffee")]);
    await act(async () => feed.setQuery("稍后搜索新年海报"));
    await act(async () => void feed.refresh());
    expect(requests[2]!.params.q).toBe("咖啡节海报");
    await complete(2);
    expect(feed.query).toBe("稍后搜索新年海报");

    await act(async () => root.render(null));
    await render(true, storageKey);
    expect(requests[3]!.params.q).toBe("咖啡节海报");
    expect(feed.query).toBe("稍后搜索新年海报");
    await complete(3, [pin("coffee-reopened")]);
    expect(JSON.parse(scopedLocalStorage.getItem(storageKey)!)).toEqual({ query: "稍后搜索新年海报", source: { kind: "search", query: "咖啡节海报" } });

    setActiveUserScope("pinterest-user-b");
    await act(async () => feed.setQuery("旧组件不应写到新账号"));
    expect(scopedLocalStorage.getItem(storageKey)).toBeNull();
    await act(async () => root.render(null));
    await render(true, storageKey);
    expect(requests[4]!.params.q).toBe("极简海报");
    await complete(4);
    await act(async () => root.render(null));
    setActiveUserScope("pinterest-user-a");
    await render(true, storageKey);
    expect(requests[5]!.params.q).toBe("咖啡节海报");
    expect(feed.query).toBe("稍后搜索新年海报");
    await complete(5);
});

function pinterestDrawerProps(): ArtDrawerProps {
    return {
        tab: "pinterest",
        propSubTab: "props",
        moreToolsSubTab: "more",
        store: createDesignStore(),
        page: null,
        allPages: [],
        references: [],
        selected: [],
        assets: [],
        tasks: [],
        onClose: () => {},
        onClipImage: () => {},
    } as ArtDrawerProps;
}

const renderDrawer = async () => act(async () => root.render(<DesignArtDrawer {...pinterestDrawerProps()} />));
const click = async (button: HTMLButtonElement | null | undefined) => {
    expect(button).toBeTruthy();
    await act(async () => button!.click());
};
const input = async (label: string, value: string) => {
    const element = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    expect(element).toBeTruthy();
    await act(async () => {
        Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, "value")!.set!.call(element, value);
        element.dispatchEvent(new Event("input", { bubbles: true }));
    });
};
const boardButton = () => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((button) => button.textContent === "Boards");
const connectButton = () => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((button) => button.textContent === "连接并拉取");

test("真实 Drawer 顶部刷新继续拉当前账号，关闭重开恢复账号、查询草稿和 Boards", async () => {
    const board = "https://www.pinterest.com/akai0095/";
    await renderDrawer();
    await complete(0);
    await click(boardButton());
    await input("Pinterest 账号或画板", board);
    await click(connectButton());
    expect(requests[1]!.url).toBe("/design/pinterest/board");
    expect(requests[1]!.params.input).toBe(board);
    await completeBoard(1, [pin("board-pin")]);
    expect(host.querySelector('[aria-label="已连接的 Pinterest 画板"]')?.textContent).toContain("测试画板 · 1");
    await input("Pinterest 搜索词", "咖啡节海报");
    await click(host.querySelector('button[aria-label="刷新灵感"]'));
    expect(requests[2]!.url).toBe("/design/pinterest/board");
    expect(requests[2]!.params.input).toBe(board);
    await completeBoard(2, [pin("board-refresh")]);
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Pinterest 搜索词"]')!.value).toBe("咖啡节海报");

    await act(async () => root.render(null));
    await renderDrawer();
    expect(requests[3]!.url).toBe("/design/pinterest/board");
    expect(requests[3]!.params.input).toBe(board);
    expect(boardButton()?.className).toBe("is-active");
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Pinterest 账号或画板"]')!.value).toBe(board);
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Pinterest 搜索词"]')!.value).toBe("咖啡节海报");
    await completeBoard(3, [pin("board-reopened")]);
    expect(host.querySelectorAll(".lovart-masonry-pin")).toHaveLength(1);
    expect(JSON.parse(scopedLocalStorage.getItem("yingce:design:pinterest-feed")!)).toEqual({ query: "咖啡节海报", source: { kind: "board", input: board } });

    await act(async () => root.render(null));
    setActiveUserScope("pinterest-user-b");
    await renderDrawer();
    expect(requests[4]!.params.q).toBe("极简海报");
    expect(host.querySelector('[aria-label="已连接的 Pinterest 画板"]')).toBeNull();
    await complete(4);
});

test("真实 Drawer 的空账号不会显示已连接，网络失败保留输入，重开和刷新仍重试同源", async () => {
    const board = "user/empty";
    await renderDrawer();
    await complete(0);
    await click(boardButton());
    await input("Pinterest 账号或画板", board);
    await click(connectButton());
    await completeBoard(1);
    expect(host.textContent).toContain("未读取到这个账号或画板的公开图片");
    expect(host.querySelector('[aria-label="已连接的 Pinterest 画板"]')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Pinterest 账号或画板"]')!.value).toBe(board);

    await click(connectButton());
    await act(async () => requests[2]!.reject(new Error("Pinterest 暂时无法访问")));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Pinterest 暂时无法访问");
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Pinterest 账号或画板"]')!.value).toBe(board);
    expect(host.querySelector('[aria-label="已连接的 Pinterest 画板"]')).toBeNull();

    await act(async () => root.render(null));
    await renderDrawer();
    expect(requests[3]!.url).toBe("/design/pinterest/board");
    expect(requests[3]!.params.input).toBe(board);
    await completeBoard(3);
    await click(host.querySelector('button[aria-label="刷新灵感"]'));
    expect(requests[4]!.url).toBe("/design/pinterest/board");
    expect(requests[4]!.params.input).toBe(board);
    await completeBoard(4);
    expect(requests.filter((request) => request.url === "/design/pinterest/search")).toHaveLength(1);
});

test("图片和 SVG 的放大预览始终可用，预览不发起 AI 图片处理", async () => {
    useArtXiaoyingStore.setState({ pinnedToolbarTools: [] });
    let previews = 0;
    let imageActions = 0;
    const image: Extract<DesignElement, { kind: "image" }> = {
        id: "image",
        kind: "image",
        name: "图片",
        x: 0,
        y: 0,
        width: 400,
        height: 600,
        rotation: 0,
        opacity: 1,
        zIndex: 1,
        locked: false,
        fill: "",
        stroke: "",
        strokeWidth: 0,
        cornerRadius: 0,
        src: "https://images.example/photo.jpg",
        assetId: "",
        naturalWidth: 400,
        naturalHeight: 600,
        fit: "contain",
    };
    for (const src of [image.src, "data:image/svg+xml,<svg/>"]) {
        await act(async () =>
            root.render(
                <ArtSelectedElementFloatingBar
                    element={{ ...image, src }}
                    left={0}
                    top={0}
                    touchEditActive={false}
                    onToggleTouchEdit={() => {}}
                    onPreviewImage={() => {
                        previews++;
                    }}
                    onDownloadImage={() => {}}
                    onRunImageAction={() => {
                        imageActions++;
                    }}
                    onUpdateText={() => {}}
                    onDuplicate={() => {}}
                    onDelete={() => {}}
                />,
            ),
        );
        const button = host.querySelector<HTMLButtonElement>('button[aria-label="放大预览图片"]');
        expect(button?.textContent).toBe("放大预览");
        await act(async () => button!.click());
    }
    expect(previews).toBe(2);
    expect(imageActions).toBe(0);
    expect(requests).toHaveLength(0);
});
