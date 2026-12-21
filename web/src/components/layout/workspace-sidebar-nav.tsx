import { Popover } from "antd";
import {
    Brain,
    Brush,
    ChevronRight,
    ChevronsUpDown,
    CircleUserRound,
    History as HistoryIcon,
    Image as ImageIcon,
    Infinity as InfinityIcon,
    Link2,
    Package,
    PanelLeftClose,
    PanelLeftOpen,
    Plug,
    Puzzle,
    Search,
    ShoppingBag,
    Users,
    UsersRound,
    Video,
    Wallet,
    Wrench,
    X,
} from "lucide-react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

import { AuthLoginLink } from "@/components/auth/auth-login-link";
import { BrandLogoFrame } from "@/components/brand/brand-logo";
import { UserAvatar } from "@/components/layout/user-avatar";
import { UserGroupAvatarRing } from "@/components/layout/user-group-badge";
import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler";
import { Kbd } from "@/components/ui/base/kbd";
import { navigationTools, type NavigationToolSlug } from "@/constant/navigation-tools";
import { useWorkspaceLogout } from "@/hooks/use-workspace-logout";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useEffectiveSkin } from "@/stores/use-appearance-preferences-store";
import { aceternityMotion } from "@/lib/aceternity-motion";
import { ART_BOARD_ROOT_PATH, isArtBoardPath } from "@/lib/plugins/design-studio-registry";
import { cn } from "@/lib/utils";
import { preloadWorkspaceRoute } from "@/lib/workspace-route-modules";
import { useUserStore, type FeatureAvailability } from "@/stores/use-user-store";
import { useSkillLibraryAccess } from "@/lib/skill-access";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { WorkspaceAccountCard } from "./workspace-account-card";
import { WorkspaceSidebarCheckin } from "./workspace-sidebar-checkin";
import { WorkspaceSidebarStorageMeter } from "./workspace-sidebar-storage-meter";
import { openWorkspaceWallet } from "@/lib/workspace-wallet";
import { trackSiteTrafficAction } from "@/services/site-traffic";
import { WorkspaceSidebarHistory } from "./workspace-sidebar-history";
import { TeamSpaceSwitcher } from "./team-space-switcher";
import { teamIdFromPath } from "@/lib/team-query-keys";
import "./workspace-sidebar-history.css";

export type WorkspaceNavItem = {
    id: string;
    title: string;
    collapsedTitle?: string;
    icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
    to?: string;
    shortcut?: string;
    badge?: string | number;
    action?: "search" | "logout";
    children?: WorkspaceNavItem[];
};

type WorkspaceNavGroup = {
    heading?: string;
    kind?: "studio";
    items: WorkspaceNavItem[];
};

// 收起侧栏时只显示短名称。
const COLLAPSED_TITLE_KEYS: Record<string, string> = {
    home: "nav.collapsed.home",
    projects: "nav.collapsed.projects",
    art: "nav.collapsed.art",
    canvas: "nav.collapsed.canvas",
    assets: "nav.collapsed.assets",
    skills: "nav.collapsed.skills",
    plugins: "nav.collapsed.plugins",
    tasks: "nav.collapsed.tasks",
};

function toolItem(slug: NavigationToolSlug, to: string, t: TFunction): WorkspaceNavItem {
    const tool = navigationTools.find((item) => item.slug === slug);
    return { id: slug, title: tool ? t(tool.labelKey) : slug, icon: tool?.icon, to };
}

export function buildNav(features: FeatureAvailability, isAdmin: boolean, t: TFunction, canUseSkills: boolean): { groups: WorkspaceNavGroup[]; footer: WorkspaceNavItem[] } {
    const studioItems: WorkspaceNavItem[] = [
        { ...toolItem("canvas", "/canvas", t), title: t("nav.sidebar.canvas") },
        ...(features.shortDramaEnabled ? [{ ...toolItem("projects", "/projects", t), title: t("nav.sidebar.projects") }] : []),
        { id: "art", title: t("nav.sidebar.art"), icon: Brush, to: ART_BOARD_ROOT_PATH },
        ...(features.ecommerceEnabled ? [{ id: "ecommerce", title: t("nav.sidebar.ecommerce"), icon: ShoppingBag, to: "/ecommerce" }] : []),
    ];

    const groups: WorkspaceNavGroup[] = [
        {
            items: [
                { ...toolItem("create", "/", t), id: "home", title: t("nav.sidebar.home") },
                ...(features.imageWorkbenchEnabled ? [{ id: "toolbox-image", title: t("nav.sidebar.toolboxImage"), icon: ImageIcon, to: "/toolbox/image" }] : []),
                ...(features.videoWorkbenchEnabled ? [{ id: "toolbox-video", title: t("nav.sidebar.toolboxVideo"), icon: Video, to: "/toolbox/video" }] : []),
                { ...toolItem("assets", "/assets", t), title: t("nav.sidebar.assets") },
                { id: "skills-hub", title: "工具 · 技能 · 连接器", collapsedTitle: "扩展", icon: Package, to: "/skills" },
                ...(features.teamsEnabled ? [{ id: "teams", title: "公司与团队", collapsedTitle: "团队", icon: Users, to: "/teams" }] : []),
            ],
        },
        ...(studioItems.length
            ? [
                  {
                      heading: "Studio",
                      kind: "studio" as const,
                      items: studioItems,
                  },
              ]
            : []),
    ];

    // 管理、设置和退出登录不再占据参考站式侧栏底部，而是通过用户卡片菜单进入。
    // 路由和写操作仍保留，避免把用户端导航变成无法访问的装饰。
    return { groups, footer: [] };
}

function WorkspaceSidebarProfile({ collapsed, user }: { collapsed: boolean; user: NonNullable<ReturnType<typeof useUserStore.getState>["user"]> | null }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const { t } = useTranslation();
    const profileName = user?.displayName || user?.username || t("shell.guest");
    const profileMeta = user?.email || (user ? `@${user.username}` : "");
    const teamId = teamIdFromPath(useLocation().pathname);
    const theme = useThemeStore((state) => state.theme);
    const setTheme = useThemeStore((state) => state.setTheme);
    const themeToggle = <AnimatedThemeToggler className="miora-sidebar-theme-toggle hidden" theme={theme} onThemeChange={setTheme} aria-label={t("shell.toggleTheme")} aria-pressed={theme === "dark"} title={t("shell.toggleTheme")} />;

    if (!user) {
        return (
            <div className="miora-sidebar-guest-row contents">
                <AuthLoginLink className={cn("app-workspace-sidebar-profile miora-sidebar-login", collapsed && "is-collapsed")} aria-label={t("shell.login")} title={t("shell.login")}>
                    <span className="app-workspace-sidebar-profile-avatar">
                        <CircleUserRound aria-hidden />
                    </span>
                    {!collapsed ? <span>{t("shell.login")}</span> : null}
                </AuthLoginLink>
                {themeToggle}
            </div>
        );
    }

    const content = (
        <WorkspaceAccountCard
            onNavigate={() => setMenuOpen(false)}
            onWallet={() => {
                setMenuOpen(false);
                openWorkspaceWallet();
            }}
        />
    );

    return (
        <div className={cn("app-workspace-sidebar-account", collapsed && "is-collapsed")}>
            {!teamId ? <WorkspaceSidebarCheckin collapsed={collapsed} /> : null}
            {!teamId ? <WorkspaceSidebarStorageMeter collapsed={collapsed} /> : null}
            <div className={cn("app-workspace-sidebar-profile-row", collapsed && "is-collapsed")}>
                <Popover open={menuOpen} onOpenChange={setMenuOpen} trigger="click" placement="topLeft" arrow={false} rootClassName="workspace-account-popover" content={content}>
                    <button type="button" className={cn("app-workspace-sidebar-profile", collapsed && "is-collapsed")} aria-label={t("shell.openAccountMenu")} title={profileName}>
                        <UserGroupAvatarRing>
                            <UserAvatar user={user} className="app-workspace-sidebar-profile-avatar" />
                        </UserGroupAvatarRing>
                        {!collapsed ? (
                            <span className="app-workspace-sidebar-profile-copy">
                                <strong>{profileName}</strong>
                                <span>{profileMeta}</span>
                            </span>
                        ) : null}
                        {!collapsed ? <ChevronsUpDown className="app-workspace-sidebar-profile-toggle" aria-hidden /> : null}
                    </button>
                </Popover>
                {themeToggle}
            </div>
        </div>
    );
}

function WorkspaceSwitcher({ collapsed, onNavigate, onExpand, onCollapse }: { collapsed: boolean; onNavigate: () => void; onExpand: () => void; onCollapse: () => void }) {
    const appearance = useAppearanceStore((state) => state.appearance);
    const { t } = useTranslation();
    const user = useUserStore((state) => state.user);
    const teamsEnabled = useUserStore((state) => state.features.teamsEnabled);
    if (collapsed) {
        return (
            <div className="app-workspace-sidebar-brand-row is-collapsed relative flex shrink-0 items-center justify-center gap-1 px-2 pt-2">
                {user && teamsEnabled ? (
                    <>
                        <TeamSpaceSwitcher collapsed onNavigate={onNavigate} />
                        <button type="button" className="product-icon-button app-workspace-brand-toggle" aria-label={t("shell.expandSidebarMenu")} title={t("shell.expandSidebarMenu")} onClick={onExpand}>
                            <PanelLeftOpen aria-hidden />
                        </button>
                    </>
                ) : (
                    <button type="button" onClick={onExpand} className="app-workspace-sidebar-brand-button group" aria-label={t("shell.expandSidebarMenu")} title="展开侧边栏">
                        {appearance.logoConfigured ? (
                            <BrandLogoFrame
                                className="app-workspace-brand-mark grid size-8 shrink-0 place-items-center rounded-[var(--r-sm)] shadow-sm"
                                logoClassName="size-5 object-contain"
                                alt=""
                                fallback={<InfinityIcon className="size-4" strokeWidth={2.2} />}
                            />
                        ) : (
                            <span className="miora-aklio-collapsed-mark" aria-hidden="true">
                                <img src="/logo-aklio-owl.png?v=3" alt="Aklio" className="miora-aklio-owl-icon" draggable={false} />
                            </span>
                        )}
                    </button>
                )}
            </div>
        );
    }

    // 未上传自定义 Logo 时用内置取景框字形（与欢迎页、登录框、加载页同一个 /logo.svg），放在墨色实底方块里；
    // 自定义 Logo 的配色不可预知，改用中性浅底方块承托。
    const mark = (
        <BrandLogoFrame
            className={cn("app-workspace-brand-mark grid shrink-0 place-items-center", !appearance.logoConfigured && "is-builtin")}
            logoClassName="size-5 object-contain"
            alt=""
            fallback={<InfinityIcon className="size-4" strokeWidth={2.2} />}
        />
    );
    return (
        <div className="app-workspace-sidebar-brand-row relative shrink-0 px-3 pt-3">
            {user && teamsEnabled ? (
                <TeamSpaceSwitcher collapsed={false} onNavigate={onNavigate} />
            ) : (
                <Link to="/" state={{ creationHome: true }} onClick={onNavigate} className="app-workspace-sidebar-brand-button group" aria-label="Aklio AI Studio">
                    {appearance.logoConfigured ? (
                        <span className="flex min-w-0 items-center gap-2">
                            {mark}
                            <span className="flex min-w-0 flex-col">
                                <span className="app-workspace-brand-wordmark truncate text-[var(--fs-body)] leading-none font-semibold">{appearance.brandName}</span>
                                <span className="mt-1 truncate text-[var(--fs-label)] leading-none text-foreground/60">{t("shell.workbench")}</span>
                            </span>
                        </span>
                    ) : (
                        <span className="miora-aklio-wordmark-wrap">
                            <img src="/logo-aklio-dark.svg?v=3" alt="Aklio AI Studio" className="miora-aklio-wordmark is-dark" draggable={false} />
                            <img src="/logo-aklio-light.svg?v=3" alt="Aklio AI Studio" className="miora-aklio-wordmark is-light" draggable={false} />
                        </span>
                    )}
                </Link>
            )}
            <button type="button" className="product-icon-button app-workspace-brand-toggle" aria-label={t("shell.collapseSidebar")} title={t("shell.collapseSidebar")} onClick={onCollapse}>
                <PanelLeftClose className="size-4" strokeWidth={1.65} aria-hidden />
            </button>
        </div>
    );
}

function NavItem({
    item,
    activeId,
    onSelect,
    onOpenSearch,
    onLogout,
    level = 0,
    collapsed = false,
}: {
    item: WorkspaceNavItem;
    activeId: string;
    onSelect: (id: string) => void;
    onOpenSearch: () => void;
    onLogout: () => void;
    level?: number;
    collapsed?: boolean;
}) {
    const { t } = useTranslation();
    const isActive = activeId === item.id || (item.id === "settings" && activeId.startsWith("settings:"));
    const hasChildren = Boolean(item.children?.length);
    const [isOpen, setIsOpen] = useState(false);
    const reducedMotion = useReducedMotion();

    // 激活分支自动展开（如设置分区子项），保证当前位置可见。
    useEffect(() => {
        if (isActive && hasChildren) setIsOpen(true);
    }, [isActive, hasChildren]);

    const Icon = item.icon;
    const rowStyle = !collapsed && level ? ({ paddingLeft: `${level * 12 + 8}px` } as CSSProperties) : undefined;

    const collapsedTitle = item.collapsedTitle ?? (COLLAPSED_TITLE_KEYS[item.id] ? t(COLLAPSED_TITLE_KEYS[item.id]) : item.title.slice(0, 2));
    const rowContent = (
        <>
            <span className="app-workspace-nav-main flex min-w-0 items-center gap-2">
                {Icon ? (
                    <span className="app-workspace-nav-icon" aria-hidden>
                        <Icon className="size-4 shrink-0" strokeWidth={1.65} />
                    </span>
                ) : (
                    <span className="size-1.5 shrink-0 rounded-full bg-current opacity-40" aria-hidden />
                )}
                <span className="app-workspace-nav-title truncate">{collapsed ? collapsedTitle : item.title}</span>
            </span>
            <span className="app-workspace-nav-meta flex shrink-0 items-center gap-2">
                {item.shortcut ? <Kbd className="hidden group-hover:inline-flex">{item.shortcut}</Kbd> : null}
                {item.badge !== undefined ? <span className="flex min-w-5 items-center justify-center rounded-full bg-primary/10 px-2 py-0.5 text-[var(--fs-tiny)] font-medium tabular-nums text-primary">{item.badge}</span> : null}
                {hasChildren ? <ChevronRight className={cn("size-3.5 shrink-0 text-foreground/40 transition-transform duration-200", isOpen && "rotate-90")} strokeWidth={2} /> : null}
            </span>
        </>
    );

    const rowClassName = cn(
        "app-workspace-nav-link group relative isolate flex min-h-11 w-full items-center justify-between gap-2 rounded-[var(--r-md)] px-3 py-2 text-[var(--fs-body)] transition-[color,transform] duration-200 select-none",
        collapsed && "is-collapsed",
        isActive ? "is-active font-medium" : "text-foreground/62 hover:bg-surface-hover hover:text-foreground",
    );
    const activePill = isActive ? <motion.span layoutId="workspace-nav-active-pill" className="app-workspace-nav-active-pill" aria-hidden transition={reducedMotion ? { duration: 0 } : aceternityMotion.spring.dock} /> : null;

    const handleClick = () => {
        if (item.action === "search") {
            onOpenSearch();
            return;
        }
        if (item.action === "logout") {
            onLogout();
            return;
        }
        if (hasChildren) {
            setIsOpen((open) => !open);
            return;
        }
        if (item.to === "/" || item.to === "/create") trackSiteTrafficAction("open_create");
        if (item.to === "/ecommerce") trackSiteTrafficAction("open_ecommerce");
        onSelect(item.id);
    };

    // 局部 const：闭包内 TS 保留窄化，供 preload 回调使用。
    const linkTo = item.to;

    return (
        <div className="flex w-full flex-col">
            {linkTo ? (
                <Link
                    to={linkTo}
                    viewTransition
                    aria-current={isActive ? "page" : undefined}
                    className={rowClassName}
                    data-nav-id={item.id}
                    style={rowStyle}
                    aria-label={collapsed ? item.title : undefined}
                    title={collapsed ? item.title : undefined}
                    onClick={handleClick}
                    onFocus={() => preloadWorkspaceRoute(linkTo)}
                    onPointerDown={() => preloadWorkspaceRoute(linkTo)}
                    onPointerEnter={() => preloadWorkspaceRoute(linkTo)}
                >
                    {activePill}
                    {rowContent}
                </Link>
            ) : (
                <button
                    type="button"
                    className={rowClassName}
                    data-nav-id={item.id}
                    style={rowStyle}
                    aria-label={collapsed ? item.title : undefined}
                    title={collapsed ? item.title : undefined}
                    onClick={handleClick}
                    aria-expanded={hasChildren ? isOpen : undefined}
                >
                    {activePill}
                    {rowContent}
                </button>
            )}

            {hasChildren && !collapsed ? (
                <div className={cn("grid transition-[grid-template-rows,opacity] duration-200 ease-in-out", isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
                    <div className="relative flex min-h-0 flex-col gap-0.5 overflow-hidden pt-0.5">
                        {item.children!.map((child) => (
                            <NavItem key={child.id} item={child} activeId={activeId} onSelect={onSelect} onOpenSearch={onOpenSearch} onLogout={onLogout} level={level + 1} collapsed={false} />
                        ))}
                    </div>
                </div>
            ) : null}
        </div>
    );
}

function NavGroup({ group, activeId, onNavigate, onOpenSearch, onLogout, collapsed }: { group: WorkspaceNavGroup; activeId: string; onNavigate: () => void; onOpenSearch: () => void; onLogout: () => void; collapsed: boolean }) {
    const mobile = useMediaQuery("(max-width: 1023px)");
    const skin = useEffectiveSkin().id;
    const hasActive = group.items.some((item) => item.id === activeId || (item.id === "settings" && activeId.startsWith("settings:")));
    const [isOpen, setIsOpen] = useState(true);

    // 激活项所在分组自动展开，保证当前位置可见。
    useEffect(() => {
        if (hasActive) setIsOpen(true);
    }, [hasActive]);

    const isStudioMiniGrid = group.kind === "studio" && !collapsed;
    const miniItems = isStudioMiniGrid ? [...group.items] : [];
    if (isStudioMiniGrid && mobile && skin !== "longying-ink" && skin !== "yunhe-xianguan" && !miniItems.some((item) => item.id === "ecommerce")) {
        miniItems.push({ id: "assets", title: "资产库", icon: Package, to: "/assets" });
    }
    const restItems = isStudioMiniGrid ? [] : group.items;

    const content = (
        <div className="flex flex-col gap-1">
            {isStudioMiniGrid ? (
                <div className="miora-sidebar-studio-grid" style={mobile && skin !== "longying-ink" && skin !== "yunhe-xianguan" ? { gridTemplateColumns: `repeat(${miniItems.length}, minmax(0, 1fr))` } : undefined}>
                    {miniItems.map((item, idx) => {
                        const Icon = item.icon;
                        const isActive = activeId === item.id;
                        const linkTo = item.to || "/";
                        return (
                            <Link
                                key={item.id}
                                to={linkTo}
                                viewTransition
                                aria-current={isActive ? "page" : undefined}
                                data-studio-slot={idx % 4}
                                className={cn("miora-sidebar-studio-tile", isActive && "is-active")}
                                title={item.title}
                                onClick={() => onNavigate()}
                                onFocus={() => preloadWorkspaceRoute(linkTo)}
                                onPointerEnter={() => preloadWorkspaceRoute(linkTo)}
                            >
                                <span className="miora-sidebar-studio-icon" aria-hidden>
                                    {Icon ? <Icon className="size-4" strokeWidth={1.9} /> : null}
                                    {item.badge ? <span className="miora-sidebar-studio-badge">{item.badge}</span> : null}
                                </span>
                                <span className="miora-sidebar-studio-label">{item.title}</span>
                            </Link>
                        );
                    })}
                </div>
            ) : null}
            {restItems.map((item) => {
                if (item.id === "skills-hub") {
                    return <SkillsHubPopoverNavItem key={item.id} item={item} activeId={activeId} collapsed={collapsed} onSelect={onNavigate} />;
                }
                return <NavItem key={item.id} item={item} activeId={activeId} onSelect={onNavigate} onOpenSearch={onOpenSearch} onLogout={onLogout} collapsed={collapsed} />;
            })}
        </div>
    );

    // 无标题分组（核心导航入口）常驻展示，不做折叠。
    if (!group.heading || collapsed) {
        return (
            <div className="app-workspace-nav-group flex shrink-0 flex-col" data-nav-group-heading={group.heading || ""}>
                {content}
            </div>
        );
    }

    return (
        <div className="app-workspace-nav-group flex shrink-0 flex-col" data-nav-group-heading={group.heading}>
            <button type="button" onClick={() => setIsOpen((open) => !open)} aria-expanded={isOpen} className="app-workspace-nav-group-toggle select-none">
                <span className="app-workspace-nav-group-label">{group.heading}</span>
                <ChevronRight className={cn("size-3.5 shrink-0 text-foreground/35 transition-transform duration-200", isOpen && "rotate-90")} strokeWidth={2} />
            </button>
            {isOpen ? <div className="min-h-0 pt-1">{content}</div> : null}
        </div>
    );
}

function SkillsHubPopoverNavItem({ item, activeId, collapsed, onSelect }: { item: WorkspaceNavItem; activeId: string; collapsed: boolean; onSelect: () => void }) {
    const [open, setOpen] = useState(false);
    const { pathname, search } = useLocation();
    const features = useUserStore((state) => state.features);
    const isAdmin = useUserStore((state) => state.user?.role === "admin");
    const Icon = item.icon;
    const isActive = activeId === "skills-hub";
    const reducedMotion = useReducedMotion();
    const showPlugins = features.pluginCenterEnabled || isAdmin;
    const entries = [
        { to: "/tools", title: "工具", desc: "独立图像、空间、游戏与纹理工具", icon: Wrench, active: pathname === "/tools" || pathname.startsWith("/tools/") },
        { to: "/skills", title: "技能", desc: "可复用的提示词与工作流", icon: Puzzle, active: pathname.startsWith("/skills") },
        ...(showPlugins ? [{ to: "/plugins", title: "插件", desc: "模型渠道、素材库与工作流插件", icon: Link2, active: pathname.startsWith("/plugins") }] : []),
        { to: "/connectors", title: "连接器", desc: "连接你常用的外部应用", icon: Plug, active: pathname.startsWith("/connectors") },
        { to: "/settings?section=agent-memory", title: "记忆", desc: "影策对你的长期记忆", icon: Brain, active: pathname.startsWith("/settings") && search.includes("agent-memory") },
    ];

    const popoverContent = (
        <div className="miora-hub-popover-card" role="menu" aria-label="工具 · 技能 · 插件 · 连接器 · 记忆">
            {entries.map((entry) => {
                const EntryIcon = entry.icon;
                return (
                    <Link
                        key={entry.to}
                        to={entry.to}
                        role="menuitem"
                        className={cn("miora-hub-popover-item", entry.active && "is-active")}
                        onFocus={() => preloadWorkspaceRoute(entry.to)}
                        onPointerEnter={() => preloadWorkspaceRoute(entry.to)}
                        onClick={() => {
                            setOpen(false);
                            onSelect();
                        }}
                    >
                        <span className="miora-hub-popover-icon" aria-hidden>
                            <EntryIcon className="size-4" strokeWidth={1.85} />
                        </span>
                        <span className="miora-hub-popover-copy">
                            <strong>{entry.title}</strong>
                            <span>{entry.desc}</span>
                        </span>
                    </Link>
                );
            })}
        </div>
    );

    return (
        <div className="flex flex-col">
            <Popover open={open} onOpenChange={setOpen} trigger="hover" mouseEnterDelay={0.12} placement="rightTop" arrow={false} rootClassName="workspace-quiet-popup" content={popoverContent}>
                <Link
                    to="/skills"
                    viewTransition
                    aria-current={isActive ? "page" : undefined}
                    data-nav-id={item.id}
                    aria-label={collapsed ? item.title : undefined}
                    title={collapsed ? item.title : undefined}
                    onClick={() => {
                        setOpen(false);
                        onSelect();
                    }}
                    onFocus={() => preloadWorkspaceRoute("/skills")}
                    onPointerEnter={() => preloadWorkspaceRoute("/skills")}
                    className={cn(
                        "app-workspace-nav-link group relative isolate flex min-h-11 w-full items-center justify-between gap-2 rounded-[var(--r-md)] px-3 py-2 text-[var(--fs-body)] transition-[color,transform] duration-200 select-none",
                        collapsed && "is-collapsed",
                        isActive ? "is-active font-medium" : "text-foreground/62 hover:bg-surface-hover hover:text-foreground",
                    )}
                >
                    {isActive ? <motion.span layoutId="workspace-nav-active-pill" className="app-workspace-nav-active-pill" aria-hidden transition={reducedMotion ? { duration: 0 } : aceternityMotion.spring.dock} /> : null}
                    <span className="app-workspace-nav-main flex min-w-0 items-center gap-2">
                        {Icon ? (
                            <span className="app-workspace-nav-icon" aria-hidden>
                                <Icon className="size-4.5 shrink-0" strokeWidth={2.2} />
                            </span>
                        ) : null}
                        <span className="app-workspace-nav-title truncate">{collapsed ? (item.collapsedTitle ?? "扩展") : item.title}</span>
                    </span>
                </Link>
            </Popover>
        </div>
    );
}

// 菜单项 id 与实际路由不一定同名：/toolbox/image 和 /toolbox/video 共用 toolbox 前缀，
// 只取首段会让两个工具箱入口都匹配不到任何菜单项，侧栏因此没有高亮。
export function workspaceNavActiveId(pathname: string, section?: string | null) {
    const segments = pathname.split("/").filter(Boolean);
    if (isArtBoardPath(pathname)) return "art";
    if (segments[0] === "toolbox" && segments[1]) return `toolbox-${segments[1]}`;
    const slug = segments[0] || "home";
    if (slug === "create" || slug === "c") return "home";
    if (slug === "tools" || slug === "skills" || slug === "plugins" || slug === "connectors" || (slug === "settings" && section === "agent-memory")) return "skills-hub";
    return slug === "settings" && section ? `settings:${section}` : slug;
}

export function WorkspaceSidebarNav({ collapsed, onNavigate, onOpenSearch, onExpand, onCollapse }: { collapsed: boolean; onNavigate: () => void; onOpenSearch: () => void; onExpand: () => void; onCollapse: () => void }) {
    const { pathname } = useLocation();
    const [searchParams] = useSearchParams();
    const features = useUserStore((state) => state.features);
    const user = useUserStore((state) => state.user);
    const { handleLogout } = useWorkspaceLogout();
    const { t, i18n } = useTranslation();
    const canUseSkills = useSkillLibraryAccess();
    const personalNav = useMemo(() => buildNav(features, user?.role === "admin", t, canUseSkills), [features, user?.role, t, i18n.language, canUseSkills]);
    const teamId = features.teamsEnabled ? teamIdFromPath(pathname) : undefined;
    const base = teamId ? `/teams/${encodeURIComponent(teamId)}` : "";
    const { groups, footer } = teamId
        ? {
              groups: [
                  {
                      items: [
                          ...personalNav.groups
                              .flatMap((group) => group.items)
                              .filter((item) => item.id === "canvas" || item.id === "assets" || (features.creditsEnabled && item.id === "home"))
                              .map((item) => ({ ...item, to: `${base}${item.id === "home" ? "/create" : item.to}` })),
                          { id: "team-members", title: "成员与邀请", icon: UsersRound, to: `${base}/members` },
                          ...(features.creditsEnabled ? [{ id: "team-wallet", title: "团队积分", icon: Wallet, to: `${base}/wallet` }] : []),
                      ],
                  },
              ],
              footer: [],
          }
        : personalNav;
    const section = pathname.slice(base.length).split("/")[1];
    const activeId = teamId && (section === "members" || section === "wallet") ? `team-${section}` : pathname === "/teams" ? "teams" : workspaceNavActiveId(pathname.slice(base.length) || "/canvas", searchParams.get("section"));

    const scrollRef = useRef<HTMLDivElement>(null);
    const sectionsRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [sidebarSearch, setSidebarSearch] = useState("");
    const [scrollState, setScrollState] = useState({ hasTopFade: false, hasBottomFade: false });
    const handleScroll = () => {
        const element = scrollRef.current;
        if (!element) return;
        const { scrollTop, scrollHeight, clientHeight } = element;
        const next = {
            hasTopFade: scrollTop > 0,
            hasBottomFade: scrollTop + clientHeight < scrollHeight - 1,
        };
        setScrollState((previous) => (previous.hasTopFade === next.hasTopFade && previous.hasBottomFade === next.hasBottomFade ? previous : next));
    };
    useEffect(() => {
        handleScroll();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(handleScroll);
        if (scrollRef.current) observer.observe(scrollRef.current);
        if (sectionsRef.current) observer.observe(sectionsRef.current);
        return () => observer.disconnect();
    }, []);

    return (
        <div className={cn("app-workspace-sidebar-nav flex h-full shrink-0 flex-col", collapsed && "is-collapsed")}>
            <WorkspaceSwitcher collapsed={collapsed} onNavigate={onNavigate} onExpand={onExpand} onCollapse={onCollapse} />

            {!teamId ? (
                <div className={cn("miora-sidebar-search-wrap shrink-0 px-3 pt-3", collapsed && "is-collapsed")}>
                    {collapsed ? (
                        <button
                            type="button"
                            className="miora-sidebar-search-btn is-collapsed"
                            onClick={() => {
                                onExpand();
                                window.requestAnimationFrame(() => searchInputRef.current?.focus());
                            }}
                            aria-label="搜索项目"
                            title="搜索项目"
                        >
                            <Search className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
                        </button>
                    ) : (
                        <label className="miora-sidebar-search-box">
                            <Search className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
                            <input
                                ref={searchInputRef}
                                type="text"
                                value={sidebarSearch}
                                onChange={(event) => setSidebarSearch(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === "Escape") setSidebarSearch("");
                                }}
                                placeholder="搜索项目"
                                aria-label="搜索项目"
                            />
                            {sidebarSearch ? (
                                <button type="button" className="miora-sidebar-search-clear" aria-label="清空搜索" onClick={() => setSidebarSearch("")}>
                                    <X className="size-3" />
                                </button>
                            ) : null}
                        </label>
                    )}
                </div>
            ) : null}

            <LayoutGroup id="workspace-sidebar-nav">
                <div
                    ref={scrollRef}
                    onScroll={handleScroll}
                    className={cn(
                        "app-workspace-sidebar-scroll-area flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2.5 pb-3 pt-2",
                        collapsed && "is-collapsed",
                        scrollState.hasTopFade && "has-top-fade",
                        scrollState.hasBottomFade && "has-bottom-fade",
                    )}
                >
                    <div ref={sectionsRef} className="app-workspace-sidebar-sections">
                        {sidebarSearch.trim() && !collapsed && user && !teamId ? (
                            <div className="app-workspace-nav-group flex shrink-0 flex-col">
                                <WorkspaceSidebarHistory
                                    key={`search-${user.id}`}
                                    userId={user.id}
                                    searchQuery={sidebarSearch}
                                    onNavigate={() => {
                                        setSidebarSearch("");
                                        onNavigate();
                                    }}
                                />
                            </div>
                        ) : (
                            <nav className="app-workspace-sidebar-navigation" aria-label={t("nav.sections.create")}>
                                {groups.map((group, index) => (
                                    <NavGroup key={index} group={group} activeId={activeId} onNavigate={onNavigate} onOpenSearch={onOpenSearch} onLogout={() => void handleLogout()} collapsed={collapsed} />
                                ))}
                                {!teamId && (features.taskCenterEnabled || (!collapsed && user)) ? (
                                    <div className="app-workspace-nav-group flex shrink-0 flex-col" data-nav-group-heading="我的空间">
                                        {!collapsed ? (
                                            <div className="app-workspace-nav-group-toggle select-none" style={{ cursor: "default" }}>
                                                <span className="app-workspace-nav-group-label">我的空间</span>
                                            </div>
                                        ) : null}
                                        <div className="flex min-h-0 flex-col gap-1 pt-1">
                                            {features.taskCenterEnabled ? (
                                                <NavItem
                                                    item={{ id: "tasks", title: t("nav.sidebar.history"), icon: HistoryIcon, to: "/tasks" }}
                                                    activeId={activeId}
                                                    onSelect={onNavigate}
                                                    onOpenSearch={onOpenSearch}
                                                    onLogout={() => void handleLogout()}
                                                    collapsed={collapsed}
                                                />
                                            ) : null}
                                            {!collapsed && user ? <WorkspaceSidebarHistory key={user.id} userId={user.id} onNavigate={onNavigate} /> : null}
                                        </div>
                                    </div>
                                ) : null}
                            </nav>
                        )}
                    </div>
                </div>
            </LayoutGroup>

            <div className="app-workspace-sidebar-footer shrink-0 px-3 py-3">
                <WorkspaceSidebarProfile collapsed={collapsed} user={user} />
                {footer.length ? (
                    <div className="mt-2 flex flex-col gap-0.5">
                        {footer.map((item) => (
                            <NavItem key={item.id} item={item} activeId={activeId} onSelect={onNavigate} onOpenSearch={onOpenSearch} onLogout={() => void handleLogout()} collapsed={collapsed} />
                        ))}
                    </div>
                ) : null}
            </div>
        </div>
    );
}
