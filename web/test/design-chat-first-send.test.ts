/**
 * AI 对话模块新会话首条消息的竞态回归测试。
 *
 * 真机复现的致命链路：/plugins/design/chat（conversationId === undefined）发送首条消息时，
 * send() 内部 switchSession(activeSession) + navigate() 之后、路由尚未更新的渲染帧里，
 * 旧的路由同步 useEffect（依赖 [conversationId, switchSession]）因 switchSession 引用变化
 * 立刻回退调用 switchSession(undefined)，把刚发出的 operation abort 掉，首条消息永远发不出去。
 *
 * 这里通过内存路由 + axios/fetch 桩驱动真实组件：发送后必须正常创建会话与运行，
 * 且助手回复最终渲染到消息列表。
 */

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Window } from "happy-dom";

const dom = new Window({ url: "http://localhost:13000/plugins/design/chat" });
const previousGlobals = new Map<string, PropertyDescriptor | undefined>();
function installGlobal(key: string, value: unknown) {
    previousGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
afterAll(() => {
    for (const [key, descriptor] of previousGlobals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});
for (const key of [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "HTMLAnchorElement",
    "HTMLCanvasElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLVideoElement",
    "HTMLImageElement",
    "SVGElement",
    "Element",
    "Node",
    "Event",
    "CustomEvent",
    "MouseEvent",
    "PointerEvent",
    "KeyboardEvent",
    "DOMException",
    "URL",
    "localStorage",
    "sessionStorage",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
] as const) {
    if (key in dom) {
        installGlobal(key, (dom as any)[key]);
    }
}
installGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const matchMediaMock = (q: string) => ({
    matches: false,
    media: q,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
});
installGlobal("matchMedia", matchMediaMock);
Object.defineProperty(dom, "matchMedia", { configurable: true, writable: true, value: matchMediaMock });
class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
}
installGlobal("ResizeObserver", NoopObserver);
Object.defineProperty(dom, "ResizeObserver", { configurable: true, writable: true, value: NoopObserver });
installGlobal("IntersectionObserver", NoopObserver);
// happy-dom 的 Web Animations 在卸载时会抛出未处理的 AbortError，间接干扰断言；
// 组件动画不是本用例的验证目标，直接禁用 Element.animate。
if (dom.Element?.prototype) {
    Object.defineProperty(dom.Element.prototype, "animate", { configurable: true, writable: true, value: undefined });
}
// React DOM 在模块初始化时一次性判定输入事件能力（canUseDOM / isInputEventSupported）。
// Bun 的测试进程共享模块缓存：同批运行的其它测试文件可能在本文件安装 happy-dom 之前
// 就加载了 react-dom/client，React 会永久停留在 IE 的 onpropertychange 回退路径，
// 真实 input 事件就不会触发 onChange。这里丢弃已初始化的 renderer 模块，让后续 import
// 在本文件的 DOM 环境下重新判定。
for (const cacheKey of Object.keys((require as any).cache || {})) {
    if (/react-dom(\/client\.js|\/cjs\/react-dom-client\.(development|production)\.js)$/.test(cacheKey)) {
        delete (require as any).cache[cacheKey];
    }
}

// 临时适配模块：把 request.ts 里的 axios 换成内存桩，避免真实网络；
// 其余模块按原样引用真实源码。fixture 放在测试目录内，结束后清理。
const adapterDir = mkdtempSync(join(fileURLToPath(new URL(".", import.meta.url)), ".chat-first-send-"));
const axiosStubPath = join(adapterDir, "axios.ts");
writeFileSync(
    axiosStubPath,
    `export class AxiosHeaders {
    constructor() {
        this.headers = new Map();
    }
    set(name, value) {
        this.headers.set(String(name).toLowerCase(), value);
        return this;
    }
    get(name) {
        return this.headers.get(String(name).toLowerCase());
    }
}
let handler = async () => {
    throw new Error("axios stub handler not installed");
};
export const installHandler = (next) => {
    handler = next;
};
const axios = {
    create: () => ({ request: (config) => handler(config) }),
    isCancel: () => false,
    isAxiosError: () => false,
    AxiosError: class AxiosError extends Error {},
};
export default axios;
`,
);
const srcRoot = new URL("../src/", import.meta.url);
const requestPath = join(adapterDir, "request.ts");
writeFileSync(
    requestPath,
    readFileSync(new URL("services/api/request.ts", srcRoot), "utf8")
        .replace(
            'import axios, { AxiosHeaders, type AxiosRequestConfig, type AxiosResponse, type RawAxiosRequestHeaders } from "axios";',
            `import axios, { AxiosHeaders } from ${JSON.stringify(axiosStubPath)}; import type { AxiosRequestConfig, AxiosResponse, RawAxiosRequestHeaders } from "axios";`,
        )
        .replace('"@/i18n"', JSON.stringify(fileURLToPath(new URL("i18n/index.ts", srcRoot))))
        .replace('"@/lib/user-scope"', JSON.stringify(fileURLToPath(new URL("lib/user-scope.ts", srcRoot))))
        .replace('"@/services/api/error-codes"', JSON.stringify(fileURLToPath(new URL("services/api/error-codes.ts", srcRoot)))),
);
const agentPath = join(adapterDir, "agent.ts");
writeFileSync(
    agentPath,
    readFileSync(new URL("services/api/agent.ts", srcRoot), "utf8")
        .replace('"@/services/api/request"', JSON.stringify(requestPath))
        .replace('"@/lib/skill-access"', JSON.stringify(fileURLToPath(new URL("lib/skill-access.ts", srcRoot))))
        .replace('"@/lib/user-scope"', JSON.stringify(fileURLToPath(new URL("lib/user-scope.ts", srcRoot))))
        .replace('"@/services/api/task-text-stream"', JSON.stringify(fileURLToPath(new URL("services/api/task-text-stream.ts", srcRoot)))),
);
const pluginsPath = join(adapterDir, "plugins.ts");
writeFileSync(pluginsPath, readFileSync(new URL("services/api/plugins.ts", srcRoot), "utf8").replace('"@/services/api/request"', JSON.stringify(requestPath)));
const pluginGuardPath = join(adapterDir, "require-application-plugin.tsx");
writeFileSync(pluginGuardPath, readFileSync(new URL("components/plugins/require-application-plugin.tsx", srcRoot), "utf8").replace('"@/services/api/plugins"', JSON.stringify(pluginsPath)));
const resourcesPath = join(adapterDir, "resources.ts");
writeFileSync(resourcesPath, readFileSync(new URL("services/api/resources.ts", srcRoot), "utf8").replace('"@/services/api/request"', JSON.stringify(requestPath)));
const xiaoyingPath = join(adapterDir, "use-design-xiaoying.ts");
writeFileSync(
    xiaoyingPath,
    readFileSync(new URL("pages/design/shared/use-design-xiaoying.ts", srcRoot), "utf8")
        .replace('"@/services/api/agent"', JSON.stringify(agentPath))
        .replace('"@/services/api/resources"', JSON.stringify(resourcesPath))
        .replace('"@/components/plugins/require-application-plugin"', JSON.stringify(pluginGuardPath))
        .replace('"./capabilities"', JSON.stringify(fileURLToPath(new URL("pages/design/shared/capabilities.ts", srcRoot)))),
);
const generationPath = join(adapterDir, "use-design-generation.ts");
writeFileSync(
    generationPath,
    readFileSync(new URL("pages/design/shared/use-design-generation.ts", srcRoot), "utf8")
        .replace('"@/services/api/agent"', JSON.stringify(agentPath))
        .replace('"@/services/api/resources"', JSON.stringify(resourcesPath))
        .replace('"@/components/plugins/require-application-plugin"', JSON.stringify(pluginGuardPath))
        .replace('"./capabilities"', JSON.stringify(fileURLToPath(new URL("pages/design/shared/capabilities.ts", srcRoot))))
        .replace('"./design-runninghub"', JSON.stringify(fileURLToPath(new URL("pages/design/shared/design-runninghub.ts", srcRoot)))),
);
const chatIndexPath = join(adapterDir, "chat-index.tsx");
writeFileSync(
    chatIndexPath,
    readFileSync(new URL("pages/design/modules/chat/index.tsx", srcRoot), "utf8")
        .replace('"@/services/api/agent"', JSON.stringify(agentPath))
        .replace('"@/services/api/resources"', JSON.stringify(resourcesPath))
        .replace('"@/components/plugins/require-application-plugin"', JSON.stringify(pluginGuardPath))
        .replace('"@/lib/skill-access"', JSON.stringify(fileURLToPath(new URL("lib/skill-access.ts", srcRoot))))
        .replace('"@/pages/design/shared/use-design-xiaoying"', JSON.stringify(xiaoyingPath))
        .replace('"@/pages/design/shared/use-design-generation"', JSON.stringify(generationPath))
        .replace('"./chat-model"', JSON.stringify(fileURLToPath(new URL("pages/design/modules/chat/chat-model.ts", srcRoot))))
        .replace('"./chat-local-state"', JSON.stringify(fileURLToPath(new URL("pages/design/modules/chat/chat-local-state.ts", srcRoot))))
        .replace('"./chat.css"', JSON.stringify(fileURLToPath(new URL("pages/design/modules/chat/chat.css", srcRoot)))),
);

const axiosStub = (await import(axiosStubPath)) as { installHandler: (next: (config: { method?: string; url?: string; data?: unknown }) => Promise<unknown>) => void };
const { createModelChannel, defaultConfig, useConfigStore } = await import("../src/stores/use-config-store");
const { useUserStore } = await import("../src/stores/use-user-store");
const { ChatModuleScreen } = (await import(pathToFileURL(chatIndexPath).href)) as typeof import("../src/pages/design/modules/chat");

// 同一测试进程里其它用例可能在本文件建立 DOM 之前就初始化了 localforage，驱动探测失败后
// 无法再恢复，读写会抛 "No available storage method found"。本用例只验证会话竞态，
// 用内存读写替换 localforage，chat-local-state 的序列化与合并逻辑仍走真实实现。
const localforage = (await import("localforage")).default as unknown as Record<string, unknown>;
const localforageOriginals = {
    getItem: localforage.getItem,
    setItem: localforage.setItem,
    removeItem: localforage.removeItem,
};
const chatStorage = new Map<string, string>();
Object.assign(localforage, {
    getItem: async (key: string) => chatStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => {
        chatStorage.set(key, value);
        return value;
    },
    removeItem: async (key: string) => {
        chatStorage.delete(key);
    },
});

afterAll(() => {
    Object.assign(localforage, localforageOriginals);
    rmSync(adapterDir, { recursive: true, force: true });
});

const envelope = (data: unknown) => ({ code: 0, data, msg: "" });
const okResponse = (data: unknown) => ({ data: envelope(data), status: 200, headers: {} });

const managedTextModel = "gpt-5.5";
const managedChannel = createModelChannel({
    id: "managed",
    scope: "system",
    models: [managedTextModel],
    modelCosts: [
        {
            model: managedTextModel,
            capability: "text",
            billingMode: "fixed_request",
            unitPriceMicrocredits: 0,
            logicalModelId: "logical-text",
        },
    ],
});

function encodeSse(events: Array<Record<string, unknown>>) {
    return events.map((event) => `event: agent_event\ndata: ${JSON.stringify(event)}\n\n`).join("");
}

describe("design chat 新会话首条消息", () => {
    let cleanup: (() => Promise<void>) | undefined;

    afterEach(async () => {
        await cleanup?.();
        cleanup = undefined;
    });

    test("路由 conversationId 未更新期间不回退 switchSession(undefined)，首条消息正常完成", async () => {
        const previousConfig = useConfigStore.getState().config;
        const previousUser = useUserStore.getState();
        useUserStore.setState({ hydrated: true, user: { id: "chat-first-send-user", username: "chat-first-send-user", displayName: "测试用户", role: "user", status: "active" } });
        useConfigStore.setState({
            config: {
                ...defaultConfig,
                channels: [managedChannel],
                model: `managed::${managedTextModel}`,
                textModel: `managed::${managedTextModel}`,
            },
        });

        const requests: Array<{ method?: string; url?: string }> = [];
        let createRunBody: Record<string, unknown> | undefined;
        axiosStub.installHandler(async (config) => {
            const url = String(config.url || "");
            requests.push({ method: config.method, url });
            if (url.includes("/plugins/status") || url.includes("/plugins/runtime")) {
                return okResponse({
                    statuses: { "design-studio": "enabled" },
                    states: { "design-studio": { pluginId: "design-studio", platformAvailable: true, userEnabled: true, userConfigured: true, effectiveEnabled: true, canToggle: true, canConfigure: false } },
                });
            }
            if (config.method === "post" && url.endsWith("/agent/sessions")) {
                return okResponse({ session: { id: "session-new-1", title: "新对话", surface: "creation", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } });
            }
            if (config.method === "get" && url.includes("/agent/sessions/session-new-1")) return okResponse({ session: { id: "session-new-1" }, runs: [] });
            if (config.method === "get" && url.includes("/agent/sessions")) return okResponse({ sessions: [] });
            if (config.method === "post" && url.endsWith("/agent/runs")) {
                createRunBody = config.data as Record<string, unknown>;
                return okResponse({ run: { id: "run-1", sessionId: "session-new-1", status: "running", events: [] } });
            }
            if (url.includes("/skills")) return okResponse({ skills: [], items: [] });
            if (url.includes("/tasks")) return okResponse({ items: [], tasks: [] });
            return okResponse({});
        });

        const nativeFetch = globalThis.fetch;
        globalThis.fetch = (async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes("/agent/runs/run-1/events")) {
                const stream = encodeSse([
                    { eventId: "run-1:1", runId: "run-1", seq: 1, type: "assistant_message", payload: { text: "首条回复正常到达" }, createdAt: new Date().toISOString() },
                    { eventId: "run-1:2", runId: "run-1", seq: 2, type: "run_status", payload: { status: "completed" }, createdAt: new Date().toISOString() },
                ]);
                return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
            }
            throw new Error(`unexpected fetch: ${url}`);
        }) as typeof fetch;

        const React = await import("react");
        const { act } = React;
        const { createRoot } = await import("react-dom/client");
        const { createMemoryRouter, RouterProvider, Outlet } = await import("react-router");
        const { ConfigProvider } = await import("antd");
        const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
        const { RequireApplicationPlugin } = (await import(pathToFileURL(pluginGuardPath).href)) as typeof import("../src/components/plugins/require-application-plugin");

        const container = dom.document.createElement("div");
        dom.document.body.appendChild(container);
        const root = createRoot(container);
        const router = createMemoryRouter(
            [
                {
                    path: "/plugins/design",
                    element: React.createElement(RequireApplicationPlugin, { pluginId: "design-studio" }, React.createElement(Outlet)),
                    children: [{ path: "chat/:conversationId?", element: React.createElement(ChatModuleScreen) }],
                },
            ],
            { initialEntries: ["/plugins/design/chat"] },
        );

        try {
            const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
            await act(async () => {
                root.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(ConfigProvider, null, React.createElement(RouterProvider, { router }))));
                await new Promise((resolve) => setTimeout(resolve, 60));
            });
            cleanup = async () => {
                await act(async () => {
                    root.unmount();
                });
                container.remove();
                queryClient.clear();
                globalThis.fetch = nativeFetch;
                useConfigStore.setState({ config: previousConfig });
                useUserStore.setState(previousUser);
            };

            const textarea = container.querySelector("textarea");
            expect(textarea).toBeTruthy();
            await act(async () => {
                const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, "value")?.set;
                setter?.call(textarea, "你好，小影");
                textarea!.dispatchEvent(new dom.Event("input", { bubbles: true }) as unknown as Event);
            });
            const form = container.querySelector("form.design-chat-composer");
            expect(form).toBeTruthy();
            await act(async () => {
                form!.dispatchEvent(new dom.Event("submit", { bubbles: true, cancelable: true }) as unknown as Event);
                await new Promise((resolve) => setTimeout(resolve, 80));
            });
            // 等 SSE 与收尾 effect 完成
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 240));
            });

            expect(router.state.location.pathname).toBe("/plugins/design/chat/session-new-1");
            // 会话详情与运行创建都必须发生；若 switchSession(undefined) 回退中止，createAgentRun 永远不会被调用。
            expect(requests.some((item) => item.method === "get" && item.url?.includes("/agent/sessions/session-new-1"))).toBe(true);
            expect(createRunBody).toBeTruthy();
            expect(createRunBody).toMatchObject({ surface: "creation", sessionId: "session-new-1", prompt: "你好，小影" });
            const text = container.textContent || "";
            expect(text).toContain("你好，小影");
            expect(text).toContain("首条回复正常到达");
            expect(text).not.toContain("发送失败");
        } finally {
            await cleanup?.();
            cleanup = undefined;
        }
    }, 20_000);
});
