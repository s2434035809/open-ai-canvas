import { Popover, Tooltip } from "antd";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import {
    Bot,
    ChevronDown,
    Clapperboard,
    Film,
    Flame,
    FolderOpen,
    Home,
    Images,
    Layers3,
    LayoutTemplate,
    Package,
    Scissors,
    ScrollText,
    Sparkles,
    Workflow,
    type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { MEIYE_COMMERCE_ROOT_PATH as ROOT } from "@/lib/meiye-commerce-routes";
import { ShopAgentHost } from "@/pages/shop/shop-agent-host";
import { useShopAgentStore } from "@/pages/shop/shop-agent-store";
import { SHOP_VIDEO_TEMPLATES } from "@/pages/shop/shop-template-catalog";
import { useUserStore } from "@/stores/use-user-store";
import "@/components/mode/mode-shell.css";
import "@/pages/shop/shop.css";
import "./studio.css";

type NavItem = {
    key: string;
    label: string;
    title: string;
    description?: string;
    to: string;
    icon: LucideIcon;
};

function buildPrimaryNav(videoAvailable: boolean): NavItem[] {
    return [
        { key: "__home__", label: "首页", title: "电商首页 · 快捷生图与视频创作", to: "/ecommerce", icon: Home },
        { key: "image", label: "生图", title: "商品生图 & 换装（17 项工具）", to: `${ROOT}/image`, icon: Images },
        { key: "detail", label: "详情", title: "主图与详情页", to: `${ROOT}/detail`, icon: Layers3 },
        { key: "canvas", label: "画布", title: "电商画布（120 套商品工作流）", to: `${ROOT}/canvas`, icon: Workflow },
        ...(videoAvailable
            ? [
                  { key: "video", label: "复刻", title: "深度视频复刻", to: `${ROOT}/video`, icon: Film },
                  { key: "script", label: "短片", title: "灵犀中枢 · 带货剧本短片", to: `${ROOT}/script`, icon: ScrollText },
              ]
            : []),
        { key: "hot", label: "热点", title: "抖音爆款视频榜与 AI 拆解", to: `${ROOT}/hot`, icon: Flame },
        { key: "works", label: "作品", title: "我的电商作品", to: `${ROOT}/works`, icon: FolderOpen },
    ];
}

function buildMoreNav(videoAvailable: boolean): NavItem[] {
    return [
        { key: "batch", label: "批量换装", title: "批量换装", description: "多商品 × 多模特一键批量出图", to: `${ROOT}/batch`, icon: Package },
        ...(videoAvailable
            ? [
                  { key: "clip", label: "视频剪辑", title: "视频剪辑", description: "智能切片、口播字幕与成片剪辑", to: `${ROOT}/clip`, icon: Scissors },
                  { key: "image?media=video", label: "商品视频", title: "商品视频", description: "上传商品图直接生成电商短片", to: `${ROOT}/image?media=video`, icon: Clapperboard },
                  ...(SHOP_VIDEO_TEMPLATES.length
                      ? [{ key: "templates", label: "视频模板", title: "视频模板", description: "套用爆款带货视频分镜模板", to: `${ROOT}/templates`, icon: LayoutTemplate }]
                      : []),
              ]
            : []),
        { key: "agent", label: "高级策划", title: "高级策划", description: "商品卖点拆解与套图策划工作台", to: `${ROOT}/agent`, icon: Sparkles },
    ];
}

export function MeiyeCommerceFrame({ children }: { children: ReactNode }) {
    const location = useLocation();
    const navigate = useNavigate();
    const reduced = useReducedMotion();
    const currentLink = useRef<HTMLAnchorElement>(null);
    const features = useUserStore((state) => state.features);
    const agentOpen = useShopAgentStore((state) => state.open);
    const videoAvailable = features.ecommerceEnabled && features.ecommerceVideoEnabled;
    const [moreOpen, setMoreOpen] = useState(false);

    const isHome = location.pathname === "/ecommerce";
    const section = isHome ? "" : location.pathname.slice(ROOT.length).split("/")[1] || "agent";
    const videoSelected = !isHome && section === "image" && new URLSearchParams(location.search).get("media") === "video";
    const activeKey = isHome ? "__home__" : videoSelected ? "image?media=video" : section;

    const primaryItems = useMemo(() => buildPrimaryNav(videoAvailable), [videoAvailable]);
    const moreItems = useMemo(() => buildMoreNav(videoAvailable), [videoAvailable]);
    const activeMoreItem = moreItems.find((item) => item.key === activeKey);

    useEffect(() => {
        setMoreOpen(false);
        currentLink.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [activeKey, videoAvailable]);

    const moreMenu = (
        <div className="mcy-more-menu ms-scope">
            <div className="mcy-more-heading">更多电商工具</div>
            <div className="mcy-more-list">
                {moreItems.map(({ key, label, description, to, icon: Icon }) => {
                    const active = activeKey === key;
                    return (
                        <button
                            key={key}
                            type="button"
                            className="mcy-more-item"
                            data-active={active || undefined}
                            onClick={() => {
                                setMoreOpen(false);
                                navigate(to);
                            }}
                        >
                            <span className="mcy-more-icon">
                                <Icon size={15} aria-hidden />
                            </span>
                            <span className="mcy-more-copy">
                                <strong>{label}</strong>
                                {description ? <small>{description}</small> : null}
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );

    return (
        <div className="meiye-studio ms-scope" data-home={isHome || undefined}>
            <div className="mcy-body">
                <header className="mcy-header">
                    <div className="mcy-header-spacer" aria-hidden />
                    <LayoutGroup id="mcy-top-nav">
                        <nav className="mcy-branches creation-scrollbar" aria-label="电商工作台">
                            {primaryItems.map(({ key, label, title, to, icon: Icon }) => {
                                const active = activeKey === key;
                                return (
                                    <Tooltip key={key} title={title} mouseEnterDelay={0.45}>
                                        <Link
                                            to={to}
                                            className="mcy-nav-link"
                                            ref={active ? currentLink : undefined}
                                            data-active={active || undefined}
                                            aria-current={active ? "page" : undefined}
                                        >
                                            {active ? (
                                                <motion.span
                                                    layoutId="mcy-nav-active-pill"
                                                    className="mcy-nav-active-pill"
                                                    transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38 }}
                                                />
                                            ) : null}
                                            <Icon size={14} className="mcy-nav-icon" aria-hidden />
                                            <span>{label}</span>
                                        </Link>
                                    </Tooltip>
                                );
                            })}
                            <Popover
                                open={moreOpen}
                                onOpenChange={setMoreOpen}
                                trigger="click"
                                placement="bottomRight"
                                arrow={false}
                                styles={{ container: { padding: 0, borderRadius: 14, overflow: "hidden" } }}
                                content={moreMenu}
                            >
                                <button
                                    type="button"
                                    className="mcy-nav-more"
                                    data-active={Boolean(activeMoreItem) || undefined}
                                    data-open={moreOpen || undefined}
                                    aria-expanded={moreOpen}
                                    aria-label="更多电商工具"
                                >
                                    {activeMoreItem ? (
                                        <>
                                            <activeMoreItem.icon size={14} className="mcy-nav-icon" aria-hidden />
                                            <span>{activeMoreItem.label}</span>
                                        </>
                                    ) : (
                                        <span>更多</span>
                                    )}
                                    <ChevronDown size={13} className="mcy-nav-chevron" aria-hidden />
                                </button>
                            </Popover>
                        </nav>
                    </LayoutGroup>

                    <div className="mcy-header-actions">
                        <Tooltip title="打开电商 Agent（⌘J）">
                            <button
                                type="button"
                                className="mcy-agent-btn"
                                data-active={agentOpen || undefined}
                                onClick={() => useShopAgentStore.getState().setOpen(!agentOpen)}
                                aria-label="打开电商 Agent"
                                aria-pressed={agentOpen}
                            >
                                <span className="mcy-agent-dot" aria-hidden />
                                <Bot size={15} aria-hidden />
                                <span>电商 Agent</span>
                                <kbd className="mcy-agent-kbd">⌘J</kbd>
                            </button>
                        </Tooltip>
                    </div>
                </header>
                {!features.ecommerceEnabled ? (
                    <p className="mcy-disabled" role="status">
                        电商创作暂未开放，仍可查看历史方案和作品。
                    </p>
                ) : null}
                <div className="mcy-stage">{children}</div>
            </div>
            <ShopAgentHost active />
        </div>
    );
}
