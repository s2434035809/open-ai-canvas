import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useMonaShell } from "./mona-shell-context";

import { IconButton } from "@/components/ui/base/buttons";
import { cn } from "@/lib/utils";

type StudioSideRailProps = {
    title: string;
    collapsed?: boolean;
    onCollapsedChange?: (collapsed: boolean) => void;
    children: ReactNode;
    className?: string;
};

export function StudioSideRail({ title, collapsed = false, onCollapsedChange, children, className }: StudioSideRailProps) {
    const shell = useMonaShell();
    if (shell?.railSlotEl) return createPortal(<div className={cn("mona-rail-portal-body", className)}>{children}</div>, shell.railSlotEl);
    return (
        <aside className={cn("design-studio-side-rail", collapsed && "is-collapsed", className)} aria-label={`${title}导航`}>
            <header className="design-studio-side-rail-header">
                {!collapsed ? <h2>{title}</h2> : <span className="sr-only">{title}</span>}
                {onCollapsedChange ? (
                    <IconButton
                        icon={collapsed ? PanelLeftOpen : PanelLeftClose}
                        size="sm"
                        aria-label={collapsed ? `展开${title}侧栏` : `收起${title}侧栏`}
                        aria-expanded={!collapsed}
                        title={collapsed ? `展开${title}侧栏` : `收起${title}侧栏`}
                        onClick={() => onCollapsedChange(!collapsed)}
                    />
                ) : null}
            </header>
            <div className="design-studio-side-rail-content" hidden={collapsed}>
                {children}
            </div>
        </aside>
    );
}
