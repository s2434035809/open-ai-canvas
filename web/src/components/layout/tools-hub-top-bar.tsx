import { ArrowUpRight, Brain, LayoutGrid, Link2, Plug, Puzzle, Wrench } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { preloadWorkspaceRoute } from "@/lib/workspace-route-modules";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { useUserStore } from "@/stores/use-user-store";
import { cn } from "@/lib/utils";
import "./tools-hub-top-bar.css";

export type ToolsHubTabKey = "tools" | "skills" | "plugins" | "connectors" | "memory";

const HUB_TABS: Array<{ key: ToolsHubTabKey; label: string; to: string; icon: typeof Wrench; external?: boolean }> = [
    { key: "tools", label: "工具", to: "/tools", icon: Wrench },
    { key: "skills", label: "技能", to: "/skills", icon: Puzzle },
    { key: "plugins", label: "插件", to: "/plugins", icon: Link2 },
    { key: "connectors", label: "连接器", to: "/connectors", icon: Plug },
    { key: "memory", label: "记忆", to: "/settings?section=agent-memory", icon: Brain, external: true },
];

export function ToolsHubTopBar({ active, embedded = false, trailing }: { active: ToolsHubTabKey; embedded?: boolean; trailing?: ReactNode }) {
    const navigate = useNavigate();
    const pluginCenterEnabled = useUserStore((state) => state.features.pluginCenterEnabled);
    const isAdmin = useUserStore((state) => state.user?.role === "admin");
    const visibleTabs = HUB_TABS.filter((tab) => tab.key !== "plugins" || pluginCenterEnabled || isAdmin);

    const handleBackToCanvas = () => {
        const projects = useCanvasStore.getState().projects;
        const latest = [...projects].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))[0];
        if (latest?.id) {
            navigate(`/canvas/${encodeURIComponent(latest.id)}`);
            return;
        }
        navigate("/canvas");
    };

    return (
        <header className={cn("tools-hub-topbar", embedded && "is-embedded")} aria-label="能力中心导航栏">
            <nav className="tools-hub-tabs" aria-label="工具、技能、插件、连接器与记忆导航">
                {visibleTabs.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = tab.key === active;
                    return (
                        <Link
                            key={tab.key}
                            to={tab.to}
                            className={cn("tools-hub-tab", isActive && "is-active")}
                            aria-current={isActive ? "page" : undefined}
                            onFocus={() => preloadWorkspaceRoute(tab.to)}
                            onPointerEnter={() => preloadWorkspaceRoute(tab.to)}
                        >
                            <Icon className="size-4" strokeWidth={isActive ? 2 : 1.8} aria-hidden="true" />
                            <span>{tab.label}</span>
                            {tab.external ? <ArrowUpRight className="size-3.5 opacity-60" aria-hidden="true" /> : null}
                        </Link>
                    );
                })}
            </nav>

            <div className="tools-hub-topbar-right">
                {trailing}
                <button type="button" className="tools-hub-back-canvas" onClick={handleBackToCanvas}>
                    <LayoutGrid className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>回到画布</span>
                </button>
            </div>
        </header>
    );
}
