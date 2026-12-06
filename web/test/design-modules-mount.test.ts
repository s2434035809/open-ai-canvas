import { afterAll, expect, test } from "bun:test";
import { Window } from "happy-dom";

const dom = new Window({ url: "http://localhost:13000/plugins/design/art" });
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
if (dom.Element?.prototype) {
    Object.defineProperty(dom.Element.prototype, "animate", { configurable: true, writable: true, value: undefined });
}

const originalFetch = globalThis.fetch;

test("all 8 Design Studio modules mount cleanly without React/Zustand snapshot loops", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        let body: unknown = {};
        if (url.includes("/plugins/status")) {
            body = {
                statuses: { "design-studio": "enabled" },
                states: {
                    "design-studio": {
                        pluginId: "design-studio",
                        platformAvailable: true,
                        userEnabled: true,
                        userConfigured: true,
                        effectiveEnabled: true,
                        canToggle: true,
                        canConfigure: false,
                    },
                },
            };
        } else if (url.includes("/design/documents")) body = { items: [] };
        else if (url.includes("/agent/sessions")) body = { sessions: [] };
        else if (url.includes("/skills")) body = { skills: [], items: [] };
        else if (url.includes("/tasks")) body = { items: [], tasks: [] };
        else if (url.includes("/drama")) body = { items: [], projects: [] };
        else if (url.includes("/assets") || url.includes("/resources")) body = { items: [], assets: [], total: 0 };
        return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;

    try {
        const React = await import("react");
        const { act, Component } = React;
        const { createRoot } = await import("react-dom/client");
        const { createMemoryRouter, RouterProvider } = await import("react-router");
        const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
        const { ConfigProvider } = await import("antd");
        const { RequireApplicationPlugin, StandaloneWorkspaceAdmission } = await import("../src/components/plugins/require-application-plugin");
        const { DesignStudioShell } = await import("../src/pages/design/shell/design-studio-shell");
        const { ArtHubScreen } = await import("../src/pages/art");
        const { DesignArtModule } = await import("../src/pages/design/modules/art");
        const { ChatModuleScreen } = await import("../src/pages/design/modules/chat");
        const { DesignAudioModule } = await import("../src/pages/design/modules/audio");
        const { DesignEcommerceModule } = await import("../src/pages/design/modules/ecommerce");
        const { DesignEnhanceModule } = await import("../src/pages/design/modules/enhance");
        const { DesignTvModule } = await import("../src/pages/design/modules/tv");
        const { DesignSuiteModule } = await import("../src/pages/design/modules/suite");
        const { DesignLayersModule } = await import("../src/pages/design/modules/layers");

        const routes = [
            "/art",
            "/art/projects",
            "/art/skills",
            "/art/assets",
            "/art/schedules",
            "/art/xiaoying",
            "/art/canvas",
            "/plugins/design/chat",
            "/plugins/design/audio/home",
            "/plugins/design/audio/tts",
            "/plugins/design/audio/studio",
            "/plugins/design/ecommerce",
            "/plugins/design/enhance",
            "/plugins/design/tv/drama",
            "/plugins/design/tv/video-remix",
            "/plugins/design/tv/clip",
            "/plugins/design/suite/ai-apps",
            "/plugins/design/suite/realtime",
            "/plugins/design/suite/color",
            "/plugins/design/suite/workflow",
            "/plugins/design/suite/craft-ppt",
            "/plugins/design/suite/craft-word",
            "/plugins/design/suite/craft-excel",
            "/plugins/design/suite/craft-pdf",
            "/plugins/design/layers",
        ];

        const failures: string[] = [];
        for (const url of routes) {
            let caught: unknown = null;
            class ErrorBoundary extends Component<{ children: React.ReactNode }, { hasError: boolean }> {
                state = { hasError: false };
                static getDerivedStateFromError() {
                    return { hasError: true };
                }
                componentDidCatch(error: unknown) {
                    caught = error;
                }
                render() {
                    return this.state.hasError ? null : this.props.children;
                }
            }
            const container = dom.document.createElement("div");
            dom.document.body.appendChild(container);
            const root = createRoot(container);
            const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
            const router = createMemoryRouter(
                [
                    {
                        path: "/art",
                        element: React.createElement(StandaloneWorkspaceAdmission, null, React.createElement(ArtHubScreen, { initialSection: "home" })),
                    },
                    {
                        path: "/art/projects",
                        element: React.createElement(StandaloneWorkspaceAdmission, null, React.createElement(ArtHubScreen, { initialSection: "projects" })),
                    },
                    {
                        path: "/art/skills",
                        element: React.createElement(StandaloneWorkspaceAdmission, null, React.createElement(ArtHubScreen, { initialSection: "skills" })),
                    },
                    {
                        path: "/art/assets",
                        element: React.createElement(StandaloneWorkspaceAdmission, null, React.createElement(ArtHubScreen, { initialSection: "assets" })),
                    },
                    {
                        path: "/art/schedules",
                        element: React.createElement(StandaloneWorkspaceAdmission, null, React.createElement(ArtHubScreen, { initialSection: "schedules" })),
                    },
                    {
                        path: "/art/xiaoying",
                        element: React.createElement(StandaloneWorkspaceAdmission, null, React.createElement(ArtHubScreen, { initialSection: "xiaoying" })),
                    },
                    {
                        path: "/art/canvas/:documentId?",
                        element: React.createElement(StandaloneWorkspaceAdmission, null, React.createElement(DesignArtModule)),
                    },
                    {
                        path: "/plugins/design",
                        element: React.createElement(RequireApplicationPlugin, { pluginId: "design-studio" }, React.createElement(DesignStudioShell)),
                        children: [
                            { path: "chat/:conversationId?", element: React.createElement(ChatModuleScreen) },
                            { path: "audio/:subView?", element: React.createElement(DesignAudioModule) },
                            { path: "ecommerce/:categorySlug?/:toolSlug?", element: React.createElement(DesignEcommerceModule) },
                            { path: "enhance", element: React.createElement(DesignEnhanceModule) },
                            { path: "tv/:subApp/:projectId?", element: React.createElement(DesignTvModule) },
                            { path: "suite/:toolSlug/:itemId?", element: React.createElement(DesignSuiteModule) },
                            { path: "layers/:projectId?", element: React.createElement(DesignLayersModule) },
                        ],
                    },
                ],
                { initialEntries: [url] },
            );
            try {
                await act(async () => {
                    root.render(React.createElement(ErrorBoundary, null, React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(ConfigProvider, null, React.createElement(RouterProvider, { router })))));
                    await new Promise((resolve) => setTimeout(resolve, 60));
                });
                await act(async () => {
                    await new Promise((resolve) => setTimeout(resolve, 60));
                });
            } catch (error) {
                caught = error;
            }
            if (caught) {
                failures.push(`${url}: ${caught instanceof Error ? caught.message : String(caught)}`);
            } else if ((container.textContent || "").trim().length < 20) {
                failures.push(`${url}: rendered empty content`);
            }
            await act(async () => {
                root.unmount();
            });
            container.remove();
            queryClient.clear();
        }
        expect(failures).toEqual([]);
    } finally {
        globalThis.fetch = originalFetch;
    }
}, 20_000);
