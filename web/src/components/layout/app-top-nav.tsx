import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { PanelLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";

import { BannerAnnouncementsSlider } from "@/components/layout/banner-announcements-slider";
import { ModelSetupGuide } from "@/components/layout/model-setup-guide";
import { WorkspaceSidebarNav } from "@/components/layout/workspace-sidebar-nav";
import { readWorkspaceSidebarCollapsed, writeWorkspaceSidebarCollapsed } from "@/components/layout/workspace-sidebar-state";
import { WorkspaceTopBar } from "@/components/layout/workspace-top-bar";
import { WorkspaceTopBarExtensionProvider } from "@/components/layout/workspace-top-bar-extension";
import { WorkspaceStorageLimitNotice } from "@/components/layout/workspace-storage-limit-notice";
import { WorkspaceWalletHost } from "@/components/layout/workspace-wallet-modal";
import { GenerationSuccessNotifier } from "@/components/layout/generation-success-notifier";
import { useWorkspaceDocumentTitle } from "@/hooks/use-workspace-document-title";
import { isArtCanvasEditorPath, isDesignStudioPath } from "@/lib/plugins/design-studio-registry";
import { cn } from "@/lib/utils";
import { isSpatialWorkbenchPath, workspacePagePath } from "@/lib/workspace-routes";

const WorkspaceCommandPalette = lazy(() => import("@/components/layout/workspace-command-palette").then((module) => ({ default: module.WorkspaceCommandPalette })));

export function AppWorkspaceShell({ children }: { children: ReactNode }) {
    const { t } = useTranslation();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const [mobileSidebarExpanded, setMobileSidebarExpanded] = useState(false);
    const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(readWorkspaceSidebarCollapsed);
    const [designSidebarExpanded, setDesignSidebarExpanded] = useState(false);
    const [paletteOpen, setPaletteOpen] = useState(false);
    useWorkspaceDocumentTitle();

    const pagePath = workspacePagePath(pathname);
    const hideChrome = pathname.startsWith("/admin") || /^\/canvas\/[^/]+/.test(pagePath);
    const showGlobalTopBar = !hideChrome;
    const spatialWorkbench = isSpatialWorkbenchPath(pathname);
    const creationWorkspace = pagePath === "/" || pagePath === "/create" || pagePath.startsWith("/c/");
    const designStudio = isDesignStudioPath(pathname) || isArtCanvasEditorPath(pagePath);
    const studioSubWorkbench =
        !hideChrome &&
        !designStudio &&
        (pagePath === "/canvas" ||
            pagePath === "/projects" ||
            pagePath.startsWith("/projects/") ||
            pagePath === "/art" ||
            (pagePath.startsWith("/art/") && !pagePath.startsWith("/art/canvas")) ||
            pagePath === "/ecommerce" ||
            pagePath.startsWith("/ecommerce/"));
    const isMioraFullBleed =
        !hideChrome &&
        !designStudio &&
        (creationWorkspace || studioSubWorkbench || pagePath === "/skills" || pagePath === "/connectors" || pagePath === "/settings");
    const showTopBar = showGlobalTopBar && !designStudio && !isMioraFullBleed;
    const teamWorkspace = pathname.startsWith("/teams/");

    const isMobileViewport = () => window.innerWidth < 1024;
    const sidebarCollapsed = designStudio ? !isMobileViewport() && !designSidebarExpanded : desktopSidebarCollapsed;
    const showHostSidebar = !hideChrome;

    const setSidebarCollapsed = (collapsed: boolean) => {
        if (isMobileViewport()) {
            setMobileSidebarExpanded(!collapsed);
            return;
        }
        if (designStudio) {
            setDesignSidebarExpanded(!collapsed);
            return;
        }
        setDesktopSidebarCollapsed(collapsed);
        writeWorkspaceSidebarCollapsed(collapsed);
    };

    const handleNavClick = () => {
        if (isMobileViewport()) setMobileSidebarExpanded(false);
    };

    useEffect(() => {
        if (!designStudio || pagePath === "/art/canvas" || pagePath.startsWith("/art/canvas/")) {
            setDesignSidebarExpanded(false);
        }
    }, [designStudio, pagePath]);

    useEffect(() => {
        if (!designStudio) return;
        const toggleSidebar = () => {
            if (isMobileViewport()) {
                setMobileSidebarExpanded((expanded) => !expanded);
            } else {
                setDesignSidebarExpanded((expanded) => !expanded);
            }
        };
        window.addEventListener("design-studio:toggle-host-sidebar", toggleSidebar);
        return () => window.removeEventListener("design-studio:toggle-host-sidebar", toggleSidebar);
    }, [designStudio]);

    useEffect(() => {
        if (designStudio) {
            setPaletteOpen(false);
            return;
        }
        const handler = (event: KeyboardEvent) => {
            if (teamWorkspace) return;
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                setPaletteOpen((open) => !open);
            }
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, [designStudio, teamWorkspace]);

    useEffect(() => {
        const handleWorkspaceNavigation = (rawEvent: Event) => {
            const event = rawEvent as CustomEvent<{ to?: string }>;
            if (!event.detail?.to) return;
            event.preventDefault();
            navigate(event.detail.to);
        };
        window.addEventListener("workspace:navigate", handleWorkspaceNavigation);
        return () => window.removeEventListener("workspace:navigate", handleWorkspaceNavigation);
    }, [navigate]);

    return (
        <>
            <WorkspaceTopBarExtensionProvider>
                <div className={cn("app-workspace-shell flex h-dvh min-h-0 w-full flex-col overflow-hidden", spatialWorkbench && "is-spatial", creationWorkspace && "is-creation-workspace", studioSubWorkbench && "is-studio-workbench", isMioraFullBleed && "is-miora-full-bleed", designStudio && "is-design-studio")}>
                    {!hideChrome && mobileSidebarExpanded ? <button type="button" className="app-workspace-sidebar-scrim lg:hidden" aria-label={t("shell.collapseSidebar")} onClick={() => setMobileSidebarExpanded(false)} /> : null}

                    {showGlobalTopBar && !designStudio ? <BannerAnnouncementsSlider /> : null}

                    <div className="app-workspace-main-row flex min-h-0 min-w-0 flex-1 overflow-hidden">
                        {showHostSidebar ? (
                            <aside className={cn("app-workspace-sidebar flex h-full shrink-0 flex-col overflow-hidden", mobileSidebarExpanded && "is-mobile-expanded", sidebarCollapsed && "is-collapsed")}>
                                <WorkspaceSidebarNav collapsed={sidebarCollapsed} onNavigate={handleNavClick} onOpenSearch={() => setPaletteOpen(true)} onExpand={() => setSidebarCollapsed(false)} onCollapse={() => setSidebarCollapsed(true)} />
                            </aside>
                        ) : null}

                        <div className="app-workspace-stage relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                            {showTopBar ? (
                                <WorkspaceTopBar sidebarOpen={isMobileViewport() ? mobileSidebarExpanded : !sidebarCollapsed} onToggleSidebar={() => setSidebarCollapsed(isMobileViewport() ? mobileSidebarExpanded : !sidebarCollapsed)} />
                            ) : !hideChrome && !designStudio && !mobileSidebarExpanded ? (
                                <button
                                    type="button"
                                    className="miora-floating-sidebar-trigger lg:hidden"
                                    aria-label={t("shell.expandSidebar", { defaultValue: "展开导航" })}
                                    title={t("shell.expandSidebar", { defaultValue: "展开导航" })}
                                    onClick={() => setMobileSidebarExpanded(true)}
                                >
                                    <PanelLeft className="size-4" />
                                </button>
                            ) : null}
                            <div className={cn("relative min-h-0 min-w-0 flex-1 overflow-hidden", showTopBar && "workspace-route-content")}>{children}</div>
                        </div>
                    </div>

                    {paletteOpen && !teamWorkspace ? (
                        <Suspense fallback={null}>
                            <WorkspaceCommandPalette open onClose={() => setPaletteOpen(false)} />
                        </Suspense>
                    ) : null}
                </div>
            </WorkspaceTopBarExtensionProvider>
            <WorkspaceWalletHost />
            <WorkspaceStorageLimitNotice />
            <GenerationSuccessNotifier />
            <ModelSetupGuide hidden={pathname === "/login" || pathname === "/register" || pathname.startsWith("/admin") || pathname.startsWith("/teams")} />
        </>
    );
}
