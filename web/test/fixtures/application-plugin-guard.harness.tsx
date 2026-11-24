import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import { DESIGN_STUDIO_PLUGIN_ID, DESIGN_STUDIO_ROOT_PATH } from "../../src/lib/plugins/design-studio-registry";
import type { PluginState } from "../../src/services/api/plugins";

const dom = new Window({ url: `http://localhost:13000${DESIGN_STUDIO_ROOT_PATH}/chat` });
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { create } = await import("zustand");
const userStore = create<{ user: { id: string } }>(() => ({ user: { id: "account-a" } }));
type RuntimeState = { states: Record<string, PluginState> };
const requests: Array<{ signal?: AbortSignal; resolve: (value: RuntimeState) => void; reject: (error: Error) => void }> = [];
mock.module("../../src/services/api/plugins", () => ({
    fetchPluginRuntimeState: (options?: { signal?: AbortSignal }) => new Promise<RuntimeState>((resolve, reject) => requests.push({ signal: options?.signal, resolve, reject })),
}));
mock.module("../../src/stores/use-user-store", () => ({ useUserStore: userStore }));
mock.module("antd", () => ({ Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{children}</button> }));
mock.module("react-router", () => ({ Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a> }));
mock.module("../../src/components/layout/workspace-page", () => ({ WorkspacePage: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
mock.module("../../src/components/layout/workspace-state", () => ({
    WorkspaceLoadingState: ({ label }: { label: string }) => <p role="status">{label}</p>,
    WorkspaceState: ({ title, description, action, secondaryAction }: { title: string; description: string; action: React.ReactNode; secondaryAction: React.ReactNode }) => (
        <section>
            <h1>{title}</h1>
            <p>{description}</p>
            {action}
            {secondaryAction}
        </section>
    ),
}));
const { RequireApplicationPlugin, useApplicationPluginAdmission } = await import("../../src/components/plugins/require-application-plugin");
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let admission: () => Promise<void>;
function Child() {
    admission = useApplicationPluginAdmission();
    return <p>工作台内容</p>;
}
function allowed(value: boolean, blockedReason = "") {
    return { states: { [DESIGN_STUDIO_PLUGIN_ID]: { pluginId: DESIGN_STUDIO_PLUGIN_ID, effectiveEnabled: value, blockedReason } as PluginState } };
}
beforeEach(async () => {
    requests.length = 0;
    userStore.setState({ user: { id: "account-a" } });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
        root.render(
            <RequireApplicationPlugin pluginId={DESIGN_STUDIO_PLUGIN_ID}>
                <Child />
            </RequireApplicationPlugin>,
        ),
    );
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});
test("停用和网络失败都拒绝显示工作台，支持重试", async () => {
    await act(async () => requests[0]!.resolve(allowed(false, "插件已停用")));
    expect(host.textContent).toContain("插件已停用");
    expect(host.textContent).not.toContain("工作台内容");
    await act(async () =>
        Array.from(host.querySelectorAll("button"))
            .find((button) => button.textContent === "重新检查")!
            .click(),
    );
    await act(async () => requests[1]!.reject(new Error("offline")));
    expect(host.textContent).toContain("无法确认插件启用状态");
    expect(host.textContent).not.toContain("工作台内容");
});
test("切换账号立即隐藏旧页面，旧请求不能覆盖新账号状态", async () => {
    await act(async () => userStore.setState({ user: { id: "account-b" } }));
    expect(requests[0]!.signal?.aborted).toBe(true);
    expect(host.textContent).toContain("正在检查插件状态");
    await act(async () => requests[1]!.resolve(allowed(false, "账号 B 未启用")));
    await act(async () => requests[0]!.resolve(allowed(true)));
    expect(host.textContent).toContain("账号 B 未启用");
    expect(host.textContent).not.toContain("工作台内容");
});
test("窗口聚焦复查时忽略较早请求的结果", async () => {
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(requests[0]!.signal?.aborted).toBe(true);
    await act(async () => requests[1]!.resolve(allowed(false, "管理员暂停")));
    await act(async () => requests[0]!.resolve(allowed(true)));
    expect(host.textContent).toContain("管理员暂停");
    expect(host.textContent).not.toContain("工作台内容");
});
test("页面获准后每次提交仍请求最新启停状态", async () => {
    await act(async () => requests[0]!.resolve(allowed(true)));
    expect(host.textContent).toContain("工作台内容");
    const rejected = admission().then(
        () => null,
        (error: unknown) => error,
    );
    requests[1]!.resolve(allowed(false, "提交前停用"));
    const error = await rejected;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("提交前停用");
    const accepted = admission();
    requests[2]!.resolve(allowed(true));
    await accepted;
    expect(requests).toHaveLength(3);
});
