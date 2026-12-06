import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Button } from "antd";
import { Link } from "react-router";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { WorkspaceLoadingState, WorkspaceState } from "@/components/layout/workspace-state";
import { fetchPluginRuntimeState } from "@/services/api/plugins";
import { useUserStore } from "@/stores/use-user-store";

const PluginAdmission = createContext<(() => Promise<void>) | null>(null);
const noopAdmission = async () => undefined;

export function StandaloneWorkspaceAdmission({ children }: { children: ReactNode }) {
    return <PluginAdmission.Provider value={noopAdmission}>{children}</PluginAdmission.Provider>;
}

export function useApplicationPluginAdmission() {
    const admission = useContext(PluginAdmission);
    if (!admission) throw new Error("应用插件必须在启停守卫内运行");
    return admission;
}

export function RequireApplicationPlugin({ pluginId, children }: { pluginId: string; children: ReactNode }) {
    const userId = useUserStore((state) => state.user?.id);
    return (
        <AccountPlugin key={`${userId || "guest"}:${pluginId}`} pluginId={pluginId}>
            {children}
        </AccountPlugin>
    );
}

function AccountPlugin({ pluginId, children }: { pluginId: string; children: ReactNode }) {
    const [state, setState] = useState<{ allowed: boolean; reason: string } | null>(null);
    const [revision, setRevision] = useState(0);
    const admission = useCallback(async () => {
        const result = await fetchPluginRuntimeState();
        const plugin = result.states?.[pluginId];
        if (!plugin?.effectiveEnabled) throw new Error(plugin?.blockedReason || "插件尚未启用，请前往插件中心启用。");
    }, [pluginId]);

    useEffect(() => {
        let sequence = 0;
        let disposed = false;
        let controller: AbortController | undefined;
        const refresh = async () => {
            const current = ++sequence;
            controller?.abort();
            controller = new AbortController();
            try {
                const result = await fetchPluginRuntimeState({ signal: controller.signal });
                if (disposed || current !== sequence) return;
                const plugin = result.states?.[pluginId];
                setState({ allowed: plugin?.effectiveEnabled === true, reason: plugin?.blockedReason || "插件尚未启用，请前往插件中心启用。" });
            } catch {
                if (!disposed && current === sequence) setState({ allowed: false, reason: "无法确认插件启用状态，请检查连接后重试。" });
            }
        };
        void refresh();
        window.addEventListener("focus", refresh);
        return () => {
            disposed = true;
            controller?.abort();
            window.removeEventListener("focus", refresh);
        };
    }, [pluginId, revision]);

    if (!state)
        return (
            <WorkspacePage>
                <WorkspaceLoadingState label="正在检查插件状态" />
            </WorkspacePage>
        );
    if (!state.allowed)
        return (
            <WorkspacePage>
                <WorkspaceState
                    kind="forbidden"
                    title="暂时无法打开此插件"
                    description={state.reason}
                    action={
                        <Link to="/plugins">
                            <Button type="primary">前往插件中心</Button>
                        </Link>
                    }
                    secondaryAction={
                        <Button
                            onClick={() => {
                                setState(null);
                                setRevision((value) => value + 1);
                            }}
                        >
                            重新检查
                        </Button>
                    }
                />
            </WorkspacePage>
        );
    return <PluginAdmission.Provider value={admission}>{children}</PluginAdmission.Provider>;
}
