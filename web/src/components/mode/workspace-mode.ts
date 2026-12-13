export type WorkspaceMode = "create" | "ecommerce" | "drama";

export const WORKSPACE_MODE_HOME: Record<WorkspaceMode, string> = {
    create: "/",
    ecommerce: "/ecommerce",
    drama: "/projects",
};

function isPath(pathname: string, base: string) {
    return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * Infer the selected workspace mode from the live route so deep links, redirects,
 * and browser history always show the mode that actually owns the page.
 */
export function workspaceModeFromPath(pathname: string): WorkspaceMode {
    if (isPath(pathname, "/ecommerce")) return "ecommerce";
    if (isPath(pathname, "/projects")) return "drama";
    return "create";
}

export function workspaceModeMenuPosition(anchor: Pick<DOMRect, "left" | "right" | "top" | "bottom">, menu: Pick<DOMRect, "width" | "height">, viewport: { width: number; height: number }, collapsed: boolean) {
    const margin = 12;
    const horizontalMargin = viewport.width >= menu.width + margin * 2 ? margin : Math.max(0, (viewport.width - menu.width) / 2);
    const verticalMargin = viewport.height >= menu.height + margin * 2 ? margin : Math.max(0, (viewport.height - menu.height) / 2);
    const preferredLeft = collapsed ? anchor.right + 10 : anchor.left;
    const preferredTop = collapsed ? anchor.top : anchor.bottom + 8;
    const left = Math.max(horizontalMargin, Math.min(preferredLeft, viewport.width - menu.width - horizontalMargin));
    let top = preferredTop;

    if (!collapsed && top + menu.height > viewport.height - verticalMargin) {
        top = anchor.top - menu.height - 8;
    }

    return {
        left,
        top: Math.max(verticalMargin, Math.min(top, viewport.height - menu.height - verticalMargin)),
    };
}
