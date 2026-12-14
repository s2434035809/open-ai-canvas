import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { Window } from "happy-dom";

const dom = new Window({ url: "http://localhost/projects" });
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    HTMLBodyElement: dom.HTMLBodyElement,
    HTMLHtmlElement: dom.HTMLHtmlElement,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    Element: dom.Element,
    Node: dom.Node,
    SVGElement: dom.SVGElement,
    ShadowRoot: dom.ShadowRoot,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { createMemoryRouter, RouterProvider } = await import("react-router");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { App } = await import("antd");
const { default: DramaListPage } = await import("@/pages/projects");
const { useGlobalAgentStore } = await import("@/stores/use-global-agent-store");

const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
const host = document.body.appendChild(document.createElement("div"));
let root: ReturnType<typeof createRoot>;
let router: ReturnType<typeof createMemoryRouter>;
let editor: HTMLTextAreaElement;
let send: HTMLButtonElement;

beforeEach(async () => {
    useGlobalAgentStore.getState().reset();
    client.setQueryData(["dramas", { page: 1, pageSize: 24, search: "", status: "all" }], { items: [], total: 0 });
    router = createMemoryRouter(
        [
            { path: "/projects", element: <DramaListPage /> },
            { path: "/projects/new", element: <div /> },
            { path: "/canvas", element: <div /> },
        ],
        { initialEntries: ["/projects"] },
    );
    root = createRoot(host);
    await act(async () => {
        root.render(
            <QueryClientProvider client={client}>
                <App>
                    <RouterProvider router={router} />
                </App>
            </QueryClientProvider>,
        );
    });
    editor = host.querySelector<HTMLTextAreaElement>('[aria-label="短剧故事灵感"]')!;
    send = host.querySelector<HTMLButtonElement>('[aria-label="发送给短剧 Agent"]')!;
});

afterEach(async () => {
    await act(async () => root.unmount());
    router.dispose();
    client.clear();
});
afterAll(() => dom.happyDOM.abort());

async function typeStory(text: string) {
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

for (const method of ["Enter", "点击"]) {
    test(`${method}发送故事到短剧工作区 Agent，清空输入框并留在首页`, async () => {
        await typeStory("  主角醒来时，所有人都忘记了她。\n请拆成三集。  ");
        expect(send.disabled).toBe(false);
        if (method === "Enter") expect(await enter()).toBe(true);
        else await act(async () => send.click());
        expect(useGlobalAgentStore.getState()).toMatchObject({
            open: true,
            prefillRequest: {
                text: "主角醒来时，所有人都忘记了她。\n请拆成三集。",
                autoSubmit: true,
                target: { canvasId: "", pageContext: { kind: "workspace", pageId: "projects" } },
            },
        });
        expect(router.state.location.pathname).toBe("/projects");
        expect(editor.value).toBe("");
        expect(send.disabled).toBe(true);
    });
}

test("空白、Shift+Enter 和输入法选词不会触发发送", async () => {
    await typeStory("  \n");
    expect(send.disabled).toBe(true);
    await enter();
    await typeStory("未完成的故事");
    expect(await enter({ shiftKey: true })).toBe(false);
    expect(await enter({ isComposing: true })).toBe(false);
    expect(editor.value).toBe("未完成的故事");
    expect(useGlobalAgentStore.getState()).toMatchObject({ open: false, prefillRequest: null });
});

test("上传小说与粘贴正文独立于 Agent 发送", async () => {
    const buttons = [...host.querySelectorAll<HTMLButtonElement>(".miora-studio-composer-left button, .miora-studio-quick-row button")];
    const click = async (label: string) => act(async () => buttons.find((item) => item.textContent?.includes(label))!.click());
    let filePickers = 0;
    host.querySelector('input[type="file"]')!.addEventListener("click", () => filePickers++);
    await typeStory("留在输入框的故事");
    await click("上传小说");
    await click("小说一键转短剧");
    expect(filePickers).toBe(2);
    await click("粘贴正文");
    expect(router.state.location).toMatchObject({ pathname: "/projects/new", search: "?paste=1" });
    expect(useGlobalAgentStore.getState().prefillRequest).toBeNull();
});

for (const [label, pathname, search] of [
    ["新建短剧", "/projects/new", ""],
    ["剧本 / 大纲粘贴", "/projects/new", "?paste=1"],
    ["自由分镜画布", "/canvas", "?mode=new"],
]) {
    test(`${label}直达人工入口`, async () => {
        await typeStory("留在输入框的故事");
        const button = [...host.querySelectorAll<HTMLButtonElement>(".miora-studio-hero button")].find((item) => item.textContent?.includes(label));
        await act(async () => button!.click());
        expect(router.state.location).toMatchObject({ pathname, search });
        expect(useGlobalAgentStore.getState().prefillRequest).toBeNull();
    });
}
