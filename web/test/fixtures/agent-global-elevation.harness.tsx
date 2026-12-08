import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { ReactNode } from "react";

// 仅隔离网络、持久化和消息内容；Portal、AntD、路由、动画、全局 store 与停靠 hook 使用真实实现。
const dom = new Window({ url: "http://localhost/", settings: { device: { prefersReducedMotion: "reduce" } } });
// happy-dom 的 Web Animations cancel 会拒绝未消费的 finished；保留真实 motion，使用其 JS 动画路径。
Reflect.deleteProperty(dom.Element.prototype, "animate");
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    HTMLBodyElement: dom.HTMLBodyElement,
    HTMLHtmlElement: dom.HTMLHtmlElement,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    Element: dom.Element,
    Node: dom.Node,
    SVGElement: dom.SVGElement,
    ShadowRoot: dom.ShadowRoot,
    DocumentFragment: dom.DocumentFragment,
    Event: dom.Event,
    InputEvent: dom.InputEvent,
    MouseEvent: dom.MouseEvent,
    KeyboardEvent: dom.KeyboardEvent,
    CustomEvent: dom.CustomEvent,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { App, ConfigProvider, Dropdown, theme: antdTheme } = await import("antd");
const { MotionConfig } = await import("motion/react");
const { MemoryRouter } = await import("react-router");
const history = await import("@/services/cloud-agent-conversations");
const agent = await import("@/services/api/agent");

const noop = () => {};
const Empty = () => null;
mock.module("file-saver", () => ({ saveAs: noop }));
mock.module("@/services/api/agent", () => ({
    ...agent,
    getAgentProfile: async () => ({ revision: "fixture", hash: "fixture", layers: [] }),
    getAgentCapabilities: async () => ({ permissionModes: ["request_approval"], skills: false }),
}));
mock.module("@/services/cloud-agent-conversations", () => ({
    ...history,
    loadCloudAgentConversations: async () => ({ version: 1, activeId: null, conversations: [] }),
    saveCloudAgentConversations: async () => {},
    loadCloudAgentPendingSubmission: async () => null,
    saveCloudAgentPendingSubmission: async () => {},
    clearCloudAgentPendingSubmission: async () => {},
}));
mock.module("@/services/cloud-agent-outbox", () => ({ loadCloudAgentOutbox: async () => null, saveCloudAgentOutbox: async () => {}, clearCloudAgentOutbox: async () => {} }));
mock.module("@/services/user-data-sync", () => ({ prepareCanvasForCloudAction: async () => {}, applyAgentCanvasPatches: async () => {}, refreshCanvasAfterAgent: async () => {}, saveRemoteUserDataNow: async () => {} }));
mock.module("@/components/skills/skill-curation-browser", () => ({ useSkillCuration: () => ({ curation: null }), curationQuery: () => ({}) }));
mock.module("@/components/model-picker", () => ({ ModelPicker: Empty }));
mock.module("@/components/canvas/canvas-cloud-agent-chat-ui", () => ({
    AGENT_SCENE_DEFS: [],
    parseCloudAgentFormAnswer: () => undefined,
    AgentChatComposer: ({ left, submitAccessory }: { left?: ReactNode; submitAccessory?: ReactNode }) => (
        <>
            {left}
            {submitAccessory}
            <textarea aria-label="Agent 输入" />
        </>
    ),
    AgentPlanBar: Empty,
    AgentQuestionBar: Empty,
    AgentSceneCapsules: Empty,
}));
mock.module("@/components/canvas/canvas-cloud-agent-panel-parts", () => ({
    AgentLauncher: ({ hidden, onOpen }: { hidden: boolean; onOpen: (anchor: { left: number; top: number; width: number; height: number }) => void }) => (
        <button type="button" className="canvas-agent-launcher" hidden={hidden} onClick={() => onOpen({ left: 20, top: 200, width: 48, height: 48 })}>
            小影
        </button>
    ),
    AgentHeader: ({ onCollapse }: { onCollapse: () => void }) => {
        const { token } = antdTheme.useToken();
        return (
            <div data-testid="theme-probe" data-popup-base={token.zIndexPopupBase} data-primary={token.colorPrimary} data-container={token.colorBgContainer}>
                <Dropdown trigger={["click"]} menu={{ items: [{ key: "fixture", label: "真实 AntD 菜单" }] }} rootClassName="elevation-harness-menu">
                    <button type="button" aria-label="面板菜单">
                        更多
                    </button>
                </Dropdown>
                <button type="button" aria-label="收起小影" onClick={onCollapse}>
                    收起
                </button>
            </div>
        );
    },
    AgentContextRing: Empty,
    ComposerControls: Empty,
    AgentConversation: Empty,
    AgentHistory: Empty,
}));
mock.module("@/components/canvas/canvas-agent-skill-library-modal", () => ({ CanvasAgentSkillLibraryModal: Empty }));
mock.module("@/components/skills/skill-recommendations-modal", () => ({ SkillRecommendationsModal: Empty }));
mock.module("@/components/canvas/canvas-cloud-agent-settings", () => ({ CanvasCloudAgentSettings: Empty, agentPermissionLabel: (mode: string) => mode }));
mock.module("@/components/canvas/canvas-cloud-agent-composer", () => ({ AgentContextChip: Empty }));
mock.module("@/components/canvas/canvas-cloud-agent-connectors", () => ({ AgentConnectorsBar: Empty }));
mock.module("@/components/canvas/canvas-cloud-agent-outbox", () => ({ AgentOutboxTray: Empty }));

const { useGlobalAgentStore } = await import("@/stores/use-global-agent-store");
const { useUserStore } = await import("@/stores/use-user-store");
const { CanvasCloudAgentPanel } = await import("@/components/canvas/canvas-cloud-agent-panel");
const initialDock = { ...useGlobalAgentStore.getState().dock };
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let errors: unknown[];

beforeEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
    useUserStore.setState({ hydrated: true, user: null });
    useGlobalAgentStore.setState({ open: false, canvas: null, page: null, pageActivity: null, prefillRequest: null, dock: { ...initialDock, docked: false } });
    host = document.createElement("div");
    host.style.transform = "translateZ(0)";
    host.style.overflow = "hidden";
    document.body.append(host);
    errors = [];
    root = createRoot(host, { onUncaughtError: (error) => errors.push(error) });
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    expect(errors).toEqual([]);
});
afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

async function render(path = "/art", dark = false) {
    await act(async () =>
        root.render(
            <ConfigProvider theme={{ algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm, token: { motion: false, colorPrimary: "#123456" } }}>
                <App>
                    <MemoryRouter initialEntries={[path]}>
                        <MotionConfig reducedMotion="always">
                            <CanvasCloudAgentPanel />
                        </MotionConfig>
                    </MemoryRouter>
                </App>
            </ConfigProvider>,
        ),
    );
}
async function eventually(check: () => void) {
    const deadline = Date.now() + 1500;
    let failure: unknown;
    do {
        try {
            check();
            return;
        } catch (error) {
            failure = error;
        }
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
    } while (Date.now() < deadline);
    throw failure;
}
function panel() {
    const element = document.querySelector<HTMLElement>(".canvas-agent-panel");
    expect(element).not.toBeNull();
    expect(host.contains(element)).toBe(false);
    expect(document.body.contains(element)).toBe(true);
    return element!;
}
async function click(selector: string) {
    const element = document.querySelector<HTMLElement>(selector);
    expect(element, selector).not.toBeNull();
    await act(async () => element!.click());
}

test("/art 的 launcher 和面板脱离布局层，开合不卸载 launcher", async () => {
    await render("/art");
    const launcher = document.querySelector<HTMLButtonElement>(".canvas-agent-launcher")!;
    expect(launcher).not.toBeNull();
    expect(launcher.hidden).toBe(false);
    expect(host.contains(launcher)).toBe(false);
    await click(".canvas-agent-launcher");
    panel();
    expect(document.querySelector(".canvas-agent-launcher")).toBe(launcher);
    expect(launcher.hidden).toBe(true);
    await click('[aria-label="收起小影"]');
    await eventually(() => expect(document.querySelector(".canvas-agent-panel")).toBeNull());
    expect(document.querySelector(".canvas-agent-launcher")).toBe(launcher);
    expect(launcher.hidden).toBe(false);
});

test("已有内置对话的 Design Studio 隐藏全局 launcher", async () => {
    await render("/plugins/design/project");
    expect(document.querySelector<HTMLButtonElement>(".canvas-agent-launcher")?.hidden).toBe(true);
});

test("短剧内嵌入口保留 launcherHost，展开面板仍挂 body", async () => {
    await render("/drama/elevation-project");
    const launcherHost = document.createElement("div");
    host.append(launcherHost);
    await act(async () => useGlobalAgentStore.setState({ page: { context: { kind: "drama", projectId: "elevation-project", view: "overview" }, label: "短剧详情", launcherHost } }));
    expect(launcherHost.querySelector("[data-agent-entry]")).not.toBeNull();
    expect(document.querySelector(".canvas-agent-launcher")).toBeNull();
    await click("[data-agent-entry]");
    panel();
    expect(launcherHost.querySelector(".canvas-agent-panel")).toBeNull();
});

for (const dark of [false, true]) {
    test(`${dark ? "暗色" : "亮色"}主题继承原有 token，子菜单挂 body 且高于面板`, async () => {
        useGlobalAgentStore.setState({ open: true });
        await render("/art", dark);
        const probe = panel().querySelector<HTMLElement>('[data-testid="theme-probe"]')!;
        expect(probe.dataset.popupBase).toBe("1660");
        const outer = antdTheme.getDesignToken({ algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm, token: { colorPrimary: "#123456" } });
        expect(probe.dataset.primary).toBe(outer.colorPrimary);
        expect(probe.dataset.container).toBe(outer.colorBgContainer);
        await click('[aria-label="面板菜单"]');
        await eventually(() => {
            const popup = document.querySelector<HTMLElement>(".elevation-harness-menu.ant-dropdown");
            expect(popup).not.toBeNull();
            expect(host.contains(popup)).toBe(false);
            expect(panel().contains(popup)).toBe(false);
            expect(Number(getComputedStyle(popup!).zIndex)).toBeGreaterThan(1610);
        });
    });
}

test("Portal 后停靠尺寸与键盘快捷键仍走真实布局 hook", async () => {
    useGlobalAgentStore.setState({ open: true, canvas: { canvasId: "elevation-canvas", nodeCount: 0, selectedNodeIds: [], references: [] }, dock: { docked: true, width: 420 } });
    await render("/canvas/elevation-canvas");
    expect(panel().classList.contains("is-docked")).toBe(true);
    expect(panel().style.width).toBe("420px");
    const separator = panel().querySelector<HTMLElement>('[data-agent-resize="dock"]')!;
    await act(async () => separator.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })));
    expect(useGlobalAgentStore.getState().dock.width).toBe(430);
    expect(panel().style.width).toBe("430px");
    const composer = panel().querySelector<HTMLTextAreaElement>('[aria-label="Agent 输入"]')!;
    composer.focus();
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "j", ctrlKey: true, bubbles: true })));
    expect(useGlobalAgentStore.getState().open).toBe(false);
    await eventually(() => expect(document.querySelector(".canvas-agent-panel")).toBeNull());
});
