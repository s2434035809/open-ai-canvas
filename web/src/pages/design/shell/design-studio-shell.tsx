import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    AudioLines,
    Bot,
    Check,
    ChevronsUpDown,
    CircleAlert,
    Clapperboard,
    FolderOpen,
    Home,
    Image as ImageIcon,
    Layers,
    LayoutGrid,
    ListTodo,
    MessageSquare,
    Package,
    Palette,
    PanelLeft,
    PanelLeftClose,
    PanelLeftOpen,
    PanelsTopLeft,
    ScanLine,
    type LucideIcon,
} from "lucide-react";
import { Button, Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { useMediaQuery } from "@/hooks/use-media-query";
import { DESIGN_STUDIO_MODULES, DESIGN_STUDIO_ROOT_PATH, type DesignStudioModuleId } from "@/lib/plugins/design-studio-registry";
import { listGenerationTasks } from "@/services/api/task-center";
import { useGlobalAgentStore } from "@/stores/use-global-agent-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { refreshSystemChannels } from "@/lib/user-session";
import { MonaGlobalView } from "./mona-global-views";
import { MonaShellContext, type MonaGlobalView as MonaGlobalViewId } from "./mona-shell-context";
import "./studio-shell.css";

const AssetPickerModal = lazy(() => import("@/components/canvas/asset-picker-modal").then((module) => ({ default: module.AssetPickerModal })));

const moduleDetails: Record<DesignStudioModuleId, { icon: LucideIcon; description: string }> = {
    chat: { icon: MessageSquare, description: "与小影展开多模态对话" },
    audio: { icon: AudioLines, description: "文本转语音、长音频与音色实验" },
    ecommerce: { icon: Package, description: "商品套图与模特试穿" },
    enhance: { icon: ScanLine, description: "图片与视频画质增强" },
    tv: { icon: Clapperboard, description: "短剧制作、视频复刻、剪辑与 3D 片场" },
    suite: { icon: PanelsTopLeft, description: "AI 应用、实时绘制、调色与工作流" },
    layers: { icon: Layers, description: "拆解可编辑的透明图层" },
};

const GLOBAL_NAV_ITEMS: Array<{ id: MonaGlobalViewId; label: string; icon: LucideIcon }> = [
    { id: "home", label: "首页", icon: Home },
    { id: "showcase", label: "作品展示", icon: Clapperboard },
    { id: "references", label: "参考", icon: ImageIcon },
    { id: "assets", label: "资产", icon: FolderOpen },
    { id: "projects", label: "项目总览", icon: LayoutGrid },
];

export type StudioAssetContext = {
    assets: InsertAssetPayload[];
    removeAsset: (index: number) => void;
    clearAssets: () => void;
    openAssetPicker: () => void;
};

function StudioTaskLink() {
    const { data: activeCount, isError } = useQuery({
        queryKey: ["design-studio", "active-tasks"],
        queryFn: ({ signal }) => listGenerationTasks(100, { activeOnly: true }, undefined, signal),
        select: (tasks) => tasks.length,
        refetchInterval: 10_000,
    });
    const count = activeCount === 100 ? "100+" : activeCount;
    return (
        <Link to="/tasks" className="mona-rail-tool" title="任务中心">
            <ListTodo size={15} />
            <span>任务中心</span>
            {isError ? <CircleAlert size={13} /> : activeCount ? <b>{count}</b> : null}
        </Link>
    );
}

export function DesignStudioShell() {
    useEffect(() => {
        void refreshSystemChannels().catch(() => undefined);
    }, []);
    const { pathname, search } = useLocation();
    const navigate = useNavigate();
    const moduleId = pathname.slice(DESIGN_STUDIO_ROOT_PATH.length).split("/")[1];
    const activeModule = DESIGN_STUDIO_MODULES.find(({ id }) => id === moduleId) ?? DESIGN_STUDIO_MODULES[0];
    const ActiveIcon = moduleDetails[activeModule.id].icon;
    const [menuOpen, setMenuOpen] = useState(false);
    const [railCompact, setRailCompact] = useState(false);
    const mobileViewport = useMediaQuery("(max-width: 760px)");
    const [mobileRailExpanded, setMobileRailExpanded] = useState(false);
    const effectiveRailCompact = mobileViewport ? !mobileRailExpanded : railCompact;
    const [globalView, setGlobalView] = useState<MonaGlobalViewId | null>(null);
    const [assetPickerModule, setAssetPickerModule] = useState<DesignStudioModuleId | null>(null);
    const [assetsByModule, setAssetsByModule] = useState<Partial<Record<DesignStudioModuleId, InsertAssetPayload[]>>>({});
    const railSlotRef = useRef<HTMLDivElement | null>(null);
    const railCollapseRef = useRef<HTMLButtonElement | null>(null);
    const [railSlotEl, setRailSlotEl] = useState<HTMLElement | null>(null);
    const theme = useThemeStore((state) => state.theme);

    const setRailSlotRef = useCallback((element: HTMLDivElement | null) => {
        railSlotRef.current = element;
        setRailSlotEl(element);
    }, []);

    useEffect(() => {
        setMobileRailExpanded(false);
    }, [pathname, search, mobileViewport]);

    useEffect(() => {
        if (!mobileViewport || !mobileRailExpanded) return;
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            setMobileRailExpanded(false);
            railCollapseRef.current?.focus();
        };
        window.addEventListener("keydown", closeOnEscape);
        return () => window.removeEventListener("keydown", closeOnEscape);
    }, [mobileViewport, mobileRailExpanded]);

    useEffect(() => {
        const handler = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !event.defaultPrevented) {
                const target = event.target;
                if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [role=textbox], [role=dialog]"))) return;
                event.preventDefault();
                setMenuOpen((open) => !open);
            }
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, []);

    const assetContext: StudioAssetContext = useMemo(
        () => ({
            assets: assetsByModule[activeModule.id] ?? [],
            removeAsset: (index) =>
                setAssetsByModule((current) => ({
                    ...current,
                    [activeModule.id]: current[activeModule.id]?.filter((_, itemIndex) => index !== itemIndex),
                })),
            clearAssets: () => setAssetsByModule((current) => ({ ...current, [activeModule.id]: [] })),
            openAssetPicker: () => setAssetPickerModule(activeModule.id),
        }),
        [activeModule.id, assetsByModule],
    );

    const shellContext = useMemo(
        () => ({
            railSlotEl,
            openGlobalView: setGlobalView,
            activeGlobalView: globalView,
            setRailCompact,
            closeGlobalView: () => setGlobalView(null),
        }),
        [railSlotEl, globalView],
    );

    return (
        <WorkspacePage fluid scroll={false}>
            <MonaShellContext.Provider value={shellContext}>
                <div className={`design-studio-shell ${effectiveRailCompact ? "is-rail-compact" : ""}`} data-mona-theme={theme}>
                    {mobileViewport && mobileRailExpanded ? <button type="button" className="mona-rail-scrim" aria-label="收起导航栏" onClick={() => setMobileRailExpanded(false)} /> : null}
                    <aside className="mona-rail" aria-label="设计工作台主导航">
                        <div className="mona-rail-header">
                            <button
                                type="button"
                                ref={railCollapseRef}
                                className="mona-rail-collapse"
                                aria-label={effectiveRailCompact ? "展开导航栏" : "收起导航栏"}
                                aria-expanded={!effectiveRailCompact}
                                title={effectiveRailCompact ? "展开导航栏" : "收起导航栏"}
                                onClick={() => (mobileViewport ? setMobileRailExpanded((expanded) => !expanded) : setRailCompact((compact) => !compact))}
                            >
                                {effectiveRailCompact ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
                            </button>
                            {!effectiveRailCompact ? (
                                <MenuTrigger isOpen={menuOpen} onOpenChange={setMenuOpen}>
                                    <Button className="mona-module-trigger" aria-label={`切换设计工作台模块，当前${activeModule.label}`} aria-keyshortcuts="Meta+K Control+K">
                                        <span className="mona-module-trigger-badge">
                                            <ActiveIcon size={13} strokeWidth={2} />
                                        </span>
                                        <span className="mona-module-trigger-label">{activeModule.label}</span>
                                        <ChevronsUpDown size={13} className="mona-module-trigger-chevron" />
                                    </Button>
                                    <Popover className="mona-module-popover" placement="bottom start" offset={6}>
                                        <div className="mona-popover-title">
                                            <span>切换工作坊</span>
                                            <kbd>⌘K</kbd>
                                        </div>
                                        <Menu
                                            selectionMode="single"
                                            selectedKeys={[activeModule.id]}
                                            onAction={(key) => {
                                                const item = DESIGN_STUDIO_MODULES.find((entry) => entry.id === key);
                                                if (item) {
                                                    setGlobalView(null);
                                                    navigate(item.path);
                                                }
                                            }}
                                            aria-label="设计工作台模块"
                                        >
                                            {DESIGN_STUDIO_MODULES.map(({ id, label }) => {
                                                const Icon = moduleDetails[id].icon;
                                                return (
                                                    <MenuItem key={id} id={id} textValue={label} className="mona-module-option">
                                                        <span className="mona-module-badge">
                                                            <Icon size={14} strokeWidth={1.9} />
                                                        </span>
                                                        <span className="mona-module-option-label">{label}</span>
                                                        {id === activeModule.id ? <Check size={14} className="mona-module-check" /> : null}
                                                    </MenuItem>
                                                );
                                            })}
                                        </Menu>
                                    </Popover>
                                </MenuTrigger>
                            ) : null}
                        </div>

                        <nav className="mona-global-nav" aria-label="工作台导航">
                            {GLOBAL_NAV_ITEMS.map(({ id, label, icon: Icon }) => (
                                <button
                                    key={id}
                                    type="button"
                                    className={globalView === id ? "is-active" : ""}
                                    title={label}
                                    onClick={() => {
                                        setGlobalView(id);
                                        setMobileRailExpanded(false);
                                    }}
                                >
                                    <Icon size={15} strokeWidth={1.75} />
                                    {!effectiveRailCompact ? <span>{label}</span> : null}
                                </button>
                            ))}
                        </nav>

                        <div
                            ref={setRailSlotRef}
                            className="mona-rail-module-slot"
                            onClick={() => {
                                if (globalView) setGlobalView(null);
                            }}
                        />

                        <div className="mona-rail-footer">
                            {!effectiveRailCompact ? (
                                <>
                                    <StudioTaskLink />
                                    <button type="button" className="mona-rail-tool" onClick={() => useGlobalAgentStore.getState().openAgent()}>
                                        <Bot size={15} />
                                        <span>小影助手</span>
                                    </button>
                                    <button type="button" className="mona-rail-tool" onClick={() => window.dispatchEvent(new Event("design-studio:toggle-host-sidebar"))}>
                                        <PanelLeft size={15} />
                                        <span>返回影策</span>
                                    </button>
                                </>
                            ) : (
                                <button type="button" className="mona-rail-tool is-icon-only" aria-label="展开影策侧栏" title="返回影策" onClick={() => window.dispatchEvent(new Event("design-studio:toggle-host-sidebar"))}>
                                    <PanelLeft size={16} />
                                </button>
                            )}
                        </div>
                    </aside>

                    <main className="design-studio-main" inert={mobileViewport && mobileRailExpanded ? true : undefined}>
                        <div className="design-studio-content" aria-hidden={globalView ? true : undefined}>
                            <Outlet context={assetContext} />
                        </div>
                        {globalView ? (
                            <div className="mona-global-overlay">
                                <MonaGlobalView view={globalView} />
                            </div>
                        ) : null}
                    </main>

                    {assetPickerModule === activeModule.id ? (
                        <Suspense fallback={<span className="sr-only">正在加载资产库</span>}>
                            <AssetPickerModal open onClose={() => setAssetPickerModule(null)} onInsert={(assets) => setAssetsByModule((current) => ({ ...current, [assetPickerModule]: assets }))} />
                        </Suspense>
                    ) : null}
                </div>
            </MonaShellContext.Provider>
        </WorkspacePage>
    );
}
