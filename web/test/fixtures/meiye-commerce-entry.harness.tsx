import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { Window } from "happy-dom";

const dom = new Window({ url: "http://localhost/" });
const globals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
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
const { createMemoryRouter, RouterProvider } = await import("react-router");
const { MeiyeCommerceEntry } = await import("@/pages/meiye-commerce/entry");
const { MEIYE_COMMERCE_ROOT_PATH: ROOT } = await import("@/lib/meiye-commerce-routes");

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let router: ReturnType<typeof createMemoryRouter> | undefined;

beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => root.unmount());
    router?.dispose();
    router = undefined;
    host.remove();
});

afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

async function open(entry: string) {
    if (router) {
        await act(async () => root.render(null));
        router.dispose();
    }
    router = createMemoryRouter(
        [
            { path: "/", element: <div>Studio</div> },
            { path: "/ecommerce", element: <MeiyeCommerceEntry /> },
            { path: ROOT, element: <MeiyeCommerceEntry /> },
            { path: `${ROOT}/image`, element: <div>商品图片</div> },
            { path: `${ROOT}/agent`, element: <div>电商策划</div> },
        ],
        { initialEntries: ["/", entry], initialIndex: 1 },
    );
    await act(async () => root.render(<RouterProvider router={router!} />));
    return router;
}

test("Studio 电商直接打开统一创作入口，返回时回到 Studio，不经过旧首页", async () => {
    const current = await open("/ecommerce");
    expect(current.state.location.pathname).toBe(`${ROOT}/agent`);
    expect(host.textContent).toBe("电商策划");
    await act(async () => current.navigate(-1));
    expect(current.state.location.pathname).toBe("/");
    expect(host.textContent).toBe("Studio");
});

test("旧项目与重复参考图在主入口和工作台根路径都进入策划并原样保留", async () => {
    const query = "?project=project-a&focus=result-b&canvas=canvas-c&agentNode=node-d&imageModel=model-e&reference=first&reference=second#results";
    for (const path of ["/ecommerce", ROOT]) {
        const current = await open(`${path}${query}`);
        expect(current.state.location.pathname).toBe(`${ROOT}/agent`);
        expect(current.state.location.search + current.state.location.hash).toBe(query);
        expect(new URLSearchParams(current.state.location.search).getAll("reference")).toEqual(["first", "second"]);
    }
});

test("来源场景、创作参数及旧快速模式进入策划", async () => {
    for (const query of ["?new=draft-a&kind=detail&imageType=main&platform=amazon&language=zh&instruction=%E5%92%96%E5%95%A1&count=3&resolution=2K&ratio=3%3A4&next=directions", "?mode=quick"]) {
        const current = await open(`/ecommerce${query}`);
        expect(current.state.location.pathname).toBe(`${ROOT}/agent`);
        expect(current.state.location.search).toBe(query);
    }
});

test("商品视频的专用入口保留查询及锚点", async () => {
    const current = await open(`${ROOT}?media=video&ref=resource-a#composer`);
    expect(current.state.location.pathname).toBe(`${ROOT}/image`);
    expect(current.state.location.search).toBe("?media=video&ref=resource-a");
    expect(current.state.location.hash).toBe("#composer");
});

test("工作台根路径与无关查询仍进入统一创作入口", async () => {
    for (const entry of [ROOT, `${ROOT}?source=studio#composer`]) {
        const current = await open(entry);
        expect(current.state.location.pathname).toBe(`${ROOT}/agent`);
        expect(current.state.location.search + current.state.location.hash).toBe(entry.slice(ROOT.length));
    }
});
