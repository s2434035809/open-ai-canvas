import { App, Button, Dropdown } from "antd";
import { ChevronRight, Cpu, Info, MoreHorizontal, Sparkles, Star, Wrench } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router";

import { ToolsHubTopBar } from "@/components/layout/tools-hub-top-bar";
import { WorkspaceNoResultsState } from "@/components/layout/workspace-state";
import { ListSearchInput } from "@/components/ui/base/list-search-input";
import { Tooltip } from "@/components/ui/base/tooltip";
import { AppModal } from "@/components/ui/product/app-modal";
import { cn } from "@/lib/utils";
import "@/pages/skills/skills-miora.css";
import { TOOL_CATEGORIES, TOOL_REGISTRY, type ToolCategoryId, type ToolRegistryItem } from "./tool-registry";
import "./tools.css";

const FAVORITES_STORAGE_KEY = "yingce.tools.favorites.v1";
const RECENT_STORAGE_KEY = "yingce.tools.recent.v1";
const STARTER_TOOLS = TOOL_REGISTRY.slice(0, 3);

type ToolScope = "all" | "local" | "ai" | "pattern" | "favorites";
type MyToolsShelfFilter = "all" | "favorites" | "recent";

function readStringList(storageKey: string): string[] {
    try {
        const raw = window.localStorage.getItem(storageKey);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
    } catch {
        return [];
    }
}

function runtimeLabel(runtime: ToolRegistryItem["runtime"]): string {
    if (runtime === "ai") return "AI 协作";
    if (runtime === "pattern") return "程序化纹理";
    return "本地即时";
}

const CATEGORY_MAP = new Map(TOOL_CATEGORIES.map((category) => [category.id, category]));

export default function ToolsHubPage() {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const [scope, setScope] = useState<ToolScope>("all");
    const [activeCategory, setActiveCategory] = useState<ToolCategoryId | "all">("all");
    const [search, setSearch] = useState("");
    const [favorites, setFavorites] = useState<string[]>(() => readStringList(FAVORITES_STORAGE_KEY));
    const [recentIds, setRecentIds] = useState<string[]>(() => readStringList(RECENT_STORAGE_KEY));
    const [shelfFilter, setShelfFilter] = useState<MyToolsShelfFilter>("all");
    const [detailTool, setDetailTool] = useState<ToolRegistryItem | null>(null);

    useEffect(() => {
        try {
            window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
        } catch {
            // ignore storage quota errors
        }
    }, [favorites]);

    useEffect(() => {
        try {
            window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recentIds));
        } catch {
            // ignore storage quota errors
        }
    }, [recentIds]);

    const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
    const toolById = useMemo(() => new Map(TOOL_REGISTRY.map((tool) => [tool.id, tool])), []);

    const scopeCounts = useMemo(() => {
        let local = 0;
        let ai = 0;
        let pattern = 0;
        for (const tool of TOOL_REGISTRY) {
            if (tool.runtime === "local" || tool.runtime === "proxy") local += 1;
            else if (tool.runtime === "ai") ai += 1;
            else pattern += 1;
        }
        return {
            all: TOOL_REGISTRY.length,
            local,
            ai,
            pattern,
            favorites: favorites.filter((id) => toolById.has(id)).length,
        };
    }, [favorites, toolById]);

    const shelfTools = useMemo(() => {
        const favTools = favorites.map((id) => toolById.get(id)).filter((item): item is ToolRegistryItem => Boolean(item));
        const recentTools = recentIds.map((id) => toolById.get(id)).filter((item): item is ToolRegistryItem => Boolean(item));
        const mergedIds = new Set<string>();
        const allPersonal: ToolRegistryItem[] = [];
        for (const item of [...favTools, ...recentTools]) {
            if (!mergedIds.has(item.id)) {
                mergedIds.add(item.id);
                allPersonal.push(item);
            }
        }
        const starters = STARTER_TOOLS;
        const visible = shelfFilter === "favorites" ? favTools : shelfFilter === "recent" ? recentTools : allPersonal.length > 0 ? allPersonal : starters;
        return {
            allCount: allPersonal.length,
            favCount: favTools.length,
            recentCount: recentTools.length,
            usingStarters: shelfFilter === "all" && allPersonal.length === 0,
            items: visible.slice(0, 3),
        };
    }, [favorites, recentIds, shelfFilter, toolById]);

    const filteredTools = useMemo(() => {
        const query = search.trim().toLowerCase();
        return TOOL_REGISTRY.filter((tool) => {
            if (scope === "local" && tool.runtime !== "local" && tool.runtime !== "proxy") return false;
            if (scope === "ai" && tool.runtime !== "ai") return false;
            if (scope === "pattern" && tool.runtime !== "pattern") return false;
            if (scope === "favorites" && !favoriteSet.has(tool.id)) return false;
            if (activeCategory !== "all" && tool.category !== activeCategory) return false;
            if (!query) return true;
            return tool.title.toLowerCase().includes(query) || tool.description.toLowerCase().includes(query) || tool.keywords.some((kw) => kw.toLowerCase().includes(query));
        });
    }, [activeCategory, favoriteSet, scope, search]);

    const groupedSections = useMemo(() => {
        return TOOL_CATEGORIES.map((category) => ({
            category,
            items: filteredTools.filter((tool) => tool.category === category.id),
        })).filter((section) => section.items.length > 0);
    }, [filteredTools]);

    const toggleFavorite = (tool: ToolRegistryItem) => {
        const exists = favoriteSet.has(tool.id);
        setFavorites((prev) => (exists ? prev.filter((id) => id !== tool.id) : [tool.id, ...prev]));
        message.success(exists ? `已将「${tool.title}」移出常用工具` : `已将「${tool.title}」加入常用工具`);
    };

    const handleOpenTool = (tool: ToolRegistryItem) => {
        setRecentIds((prev) => [tool.id, ...prev.filter((id) => id !== tool.id)].slice(0, 12));
        navigate(`/tools/${encodeURIComponent(tool.id)}`);
    };

    const scopeTabs: Array<{ value: ToolScope; label: string; count: number }> = [
        { value: "all", label: "探索工具", count: scopeCounts.all },
        { value: "local", label: "本地即时", count: scopeCounts.local },
        { value: "ai", label: "AI 创作", count: scopeCounts.ai },
        { value: "pattern", label: "程序化纹理", count: scopeCounts.pattern },
        { value: "favorites", label: "我的常用", count: scopeCounts.favorites },
    ];

    const showGroupedHeaders = scope === "all" && activeCategory === "all" && !search.trim();

    return (
        <>
            <main className="miora-skills-page miora-tools-page creation-scrollbar">
                {/* Atmospheric dual-theme Aklio Owl hero artwork */}
                <div className="miora-skills-hero-art" aria-hidden="true">
                    <img src="/studio/aklio-hero-canvas.jpg" alt="" draggable={false} className="miora-skills-hero-img is-aklio-owl is-light" />
                    <img src="/studio/aklio-hero-canvas-dark.jpg" alt="" draggable={false} className="miora-skills-hero-img is-aklio-owl is-dark" />
                </div>

                <div className="miora-skills-shell miora-tools-shell">
                    {/* 统一能力中心子导航：工具 | 技能 | 插件 | 连接器 | 记忆 ↗ */}
                    <ToolsHubTopBar active="tools" embedded />

                    {/* Hero Section */}
                    <header className="miora-skills-hero">
                        <div className="miora-skills-hero-copy">
                            <h1>探索和使用工具</h1>
                            <p>82 件独立图像、电商、空间、游戏与程序化纹理工具，选一件单独做完，一键保存到资产或回传画布。</p>
                            <div className="miora-skills-hero-actions">
                                <button
                                    type="button"
                                    className="miora-skills-action-btn"
                                    onClick={() => {
                                        setScope("local");
                                        setActiveCategory("all");
                                    }}
                                >
                                    <Cpu className="size-3.5" aria-hidden="true" />
                                    <span>本地即时 ({scopeCounts.local})</span>
                                </button>
                                <button
                                    type="button"
                                    className="miora-skills-action-btn"
                                    onClick={() => {
                                        setScope("ai");
                                        setActiveCategory("all");
                                    }}
                                >
                                    <Sparkles className="size-3.5" aria-hidden="true" />
                                    <span>AI 创作 ({scopeCounts.ai})</span>
                                </button>
                                <button
                                    type="button"
                                    className="miora-skills-action-btn is-primary"
                                    onClick={() => {
                                        setScope("favorites");
                                        setActiveCategory("all");
                                    }}
                                >
                                    <Star className="size-3.5" aria-hidden="true" />
                                    <span>我的常用 ({scopeCounts.favorites})</span>
                                </button>
                            </div>
                        </div>
                    </header>

                    {/* Dedicated "我的常用工具" Shelf Section (1:1 parity with 我的技能 shelf) */}
                    {scope === "all" && !search.trim() ? (
                        <section className="miora-my-skills-section" aria-label="我的常用工具">
                            <div className="miora-my-skills-head">
                                <div className="miora-my-skills-head-left">
                                    <h2 className="miora-skills-block-title">
                                        <span>{shelfTools.usingStarters ? "精选常用工具" : "我的常用工具"}</span>
                                        <span className="miora-skills-block-count">({shelfTools.usingStarters ? shelfTools.items.length : shelfTools.allCount})</span>
                                    </h2>
                                    <div className="miora-my-skills-subtabs" role="tablist" aria-label="常用工具来源筛选">
                                        <button type="button" role="tab" aria-selected={shelfFilter === "all"} className={cn("miora-my-skills-subtab", shelfFilter === "all" && "is-active")} onClick={() => setShelfFilter("all")}>
                                            <span>全部</span>
                                            <span>{shelfTools.usingStarters ? shelfTools.items.length : shelfTools.allCount}</span>
                                        </button>
                                        <button type="button" role="tab" aria-selected={shelfFilter === "favorites"} className={cn("miora-my-skills-subtab", shelfFilter === "favorites" && "is-active")} onClick={() => setShelfFilter("favorites")}>
                                            <span>已收藏</span>
                                            <span>{shelfTools.favCount}</span>
                                        </button>
                                        <button type="button" role="tab" aria-selected={shelfFilter === "recent"} className={cn("miora-my-skills-subtab", shelfFilter === "recent" && "is-active")} onClick={() => setShelfFilter("recent")}>
                                            <span>最近使用</span>
                                            <span>{shelfTools.recentCount}</span>
                                        </button>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    className="miora-my-skills-more"
                                    onClick={() => {
                                        setScope("favorites");
                                        setActiveCategory("all");
                                    }}
                                >
                                    <span>查看全部</span>
                                    <ChevronRight className="size-3.5" aria-hidden="true" />
                                </button>
                            </div>
                            <div className="miora-my-skills-content">
                                {shelfTools.items.length > 0 ? (
                                    <div className="miora-skills-grid is-my-skills">
                                        {shelfTools.items.map((tool) => (
                                            <ToolCard key={`shelf-${tool.id}`} tool={tool} isFav={favoriteSet.has(tool.id)} onOpen={() => handleOpenTool(tool)} onInspect={() => setDetailTool(tool)} onToggleFavorite={() => toggleFavorite(tool)} />
                                        ))}
                                    </div>
                                ) : (
                                    <div className="miora-my-skills-empty">{shelfFilter === "favorites" ? "还没有收藏常用工具，点击下方卡片右上角的开关即可加入。" : "还没有最近使用记录，点击任意工具即可立即打开工作台。"}</div>
                                )}
                            </div>
                        </section>
                    ) : null}

                    {/* Scope Tabs (探索工具 | 本地即时 | AI 创作 | 程序化纹理 | 我的常用) */}
                    <div className="miora-skills-section-head">
                        <div className="miora-skills-scope-tabs" role="tablist" aria-label="工具范围">
                            {scopeTabs.map((tab) => (
                                <button key={tab.value} type="button" role="tab" aria-selected={scope === tab.value} className={cn("miora-skills-scope-tab", scope === tab.value && "is-active")} onClick={() => setScope(tab.value)}>
                                    <span>{tab.label}</span>
                                    <span className="miora-skills-scope-count">({tab.count})</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Controls Bar: Category Filter Pills (Left) + Search (Right) */}
                    <div className="miora-skills-controls">
                        <div className="miora-skills-cat-pills" role="tablist" aria-label="工具分类">
                            <button type="button" role="tab" aria-selected={activeCategory === "all"} className={cn("miora-skills-cat-pill", activeCategory === "all" && "is-active")} onClick={() => setActiveCategory("all")}>
                                <span>全部</span>
                            </button>
                            {TOOL_CATEGORIES.map((category) => {
                                const isActive = activeCategory === category.id;
                                return (
                                    <button key={category.id} type="button" role="tab" aria-selected={isActive} className={cn("miora-skills-cat-pill", isActive && "is-active")} onClick={() => setActiveCategory(category.id)}>
                                        <span className="miora-tool-pill-dot" style={{ background: category.dotColor }} aria-hidden="true" />
                                        <span>{category.name}</span>
                                    </button>
                                );
                            })}
                        </div>
                        <div className="miora-skills-right-tools">
                            <ListSearchInput className="min-w-0 sm:!w-64" value={search} placeholder="搜索工具" aria-label="搜索工具" onValueChange={(value) => setSearch(value)} />
                        </div>
                    </div>

                    {/* Tool Cards Grid */}
                    {filteredTools.length > 0 ? (
                        showGroupedHeaders ? (
                            <div className="miora-tools-groups">
                                {groupedSections.map(({ category, items }) => (
                                    <section key={category.id} className="miora-tools-group-section" aria-label={category.name}>
                                        <div className="miora-tools-group-head">
                                            <span className="miora-tool-pill-dot" style={{ background: category.dotColor }} aria-hidden="true" />
                                            <h2 className="miora-tools-group-title">{category.name}</h2>
                                            <span className="miora-tools-group-en">{category.englishName}</span>
                                            <span className="miora-tools-group-count">({items.length})</span>
                                        </div>
                                        <div className="miora-skills-grid">
                                            {items.map((tool) => (
                                                <ToolCard key={tool.id} tool={tool} isFav={favoriteSet.has(tool.id)} onOpen={() => handleOpenTool(tool)} onInspect={() => setDetailTool(tool)} onToggleFavorite={() => toggleFavorite(tool)} />
                                            ))}
                                        </div>
                                    </section>
                                ))}
                            </div>
                        ) : (
                            <div className="miora-skills-grid">
                                {filteredTools.map((tool) => (
                                    <ToolCard key={tool.id} tool={tool} isFav={favoriteSet.has(tool.id)} onOpen={() => handleOpenTool(tool)} onInspect={() => setDetailTool(tool)} onToggleFavorite={() => toggleFavorite(tool)} />
                                ))}
                            </div>
                        )
                    ) : (
                        <WorkspaceNoResultsState
                            title={scope === "favorites" ? "还没有收藏常用工具" : "未找到匹配的工具"}
                            description={scope === "favorites" ? "点击任意工具卡片右上角的开关，即可把它固定到「我的常用」中。" : "换个关键词或切换分类试试。"}
                            clearLabel="重置筛选"
                            onClear={() => {
                                setSearch("");
                                setActiveCategory("all");
                                setScope("all");
                            }}
                        />
                    )}
                </div>
            </main>

            {/* Quick Detail Modal (1:1 interaction with SkillDetailModal) */}
            <AppModal
                open={Boolean(detailTool)}
                onCancel={() => setDetailTool(null)}
                centered
                width="min(520px, calc(100vw - 32px))"
                title={
                    detailTool ? (
                        <div className="miora-tool-modal-title">
                            <span className="miora-tool-modal-icon" style={{ "--tool-accent": CATEGORY_MAP.get(detailTool.category)?.dotColor ?? "#fa7014" } as CSSProperties}>
                                <detailTool.icon className="size-4" strokeWidth={1.85} aria-hidden="true" />
                            </span>
                            <div>
                                <strong>{detailTool.title}</strong>
                                <span>
                                    {CATEGORY_MAP.get(detailTool.category)?.name} · {runtimeLabel(detailTool.runtime)}
                                </span>
                            </div>
                        </div>
                    ) : null
                }
                footer={
                    detailTool ? (
                        <div className="flex items-center justify-between gap-2">
                            <Button icon={<Star className="size-3.5" fill={favoriteSet.has(detailTool.id) ? "currentColor" : "none"} />} onClick={() => toggleFavorite(detailTool)}>
                                {favoriteSet.has(detailTool.id) ? "移出常用" : "加入常用"}
                            </Button>
                            <div className="flex items-center gap-2">
                                <Button onClick={() => setDetailTool(null)}>关闭</Button>
                                <Button
                                    type="primary"
                                    icon={<Wrench className="size-3.5" />}
                                    onClick={() => {
                                        const target = detailTool;
                                        setDetailTool(null);
                                        handleOpenTool(target);
                                    }}
                                >
                                    打开工具
                                </Button>
                            </div>
                        </div>
                    ) : null
                }
            >
                {detailTool ? (
                    <div className="miora-tool-modal-body">
                        <p className="miora-tool-modal-desc">{detailTool.description}</p>
                        <div className="miora-tool-modal-meta">
                            <span>运行模式：{runtimeLabel(detailTool.runtime)}</span>
                            <span>所属分类：{CATEGORY_MAP.get(detailTool.category)?.name}</span>
                            {detailTool.badge ? <span>能力标签：{detailTool.badge}</span> : null}
                        </div>
                        {detailTool.keywords.length > 0 ? (
                            <div className="miora-tool-modal-tags">
                                {detailTool.keywords.map((kw) => (
                                    <span key={kw} className="miora-tool-modal-tag">
                                        {kw}
                                    </span>
                                ))}
                            </div>
                        ) : null}
                    </div>
                ) : null}
            </AppModal>
        </>
    );
}

function ToolCard({ tool, isFav, onOpen, onInspect, onToggleFavorite }: { tool: ToolRegistryItem; isFav: boolean; onOpen: () => void; onInspect: () => void; onToggleFavorite: () => void }) {
    const Icon = tool.icon;
    const category = CATEGORY_MAP.get(tool.category);
    const accent = category?.dotColor ?? "#fa7014";
    const modeText = runtimeLabel(tool.runtime);

    const menuItems = [{ key: "open", label: "打开工具" }, { key: "detail", label: "查看工具说明" }, { type: "divider" as const }, { key: "favorite", label: isFav ? "移出我的常用" : "加入我的常用" }];

    return (
        <article className={cn("miora-skill-card", isFav && "is-added")}>
            <div className="miora-skill-card-top">
                <button type="button" className="miora-skill-card-title-btn" title={tool.title} onClick={onOpen}>
                    <span className="miora-skill-card-title">{tool.title}</span>
                </button>

                <div className="miora-skill-card-top-actions">
                    <Tooltip title="查看工具说明">
                        <button type="button" className="miora-skill-icon-btn" aria-label={`查看 ${tool.title} 说明`} onClick={onInspect}>
                            <Info className="size-3.5" aria-hidden="true" />
                        </button>
                    </Tooltip>

                    <Dropdown
                        trigger={["click"]}
                        placement="bottomRight"
                        menu={{
                            items: menuItems,
                            onClick: ({ key }) => {
                                if (key === "open") onOpen();
                                else if (key === "detail") onInspect();
                                else onToggleFavorite();
                            },
                        }}
                    >
                        <button type="button" className="miora-skill-icon-btn" aria-label={`${tool.title} 更多操作`} title="更多操作">
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                        </button>
                    </Dropdown>

                    <Tooltip title={isFav ? "已加入我的常用，点击移出" : "加入我的常用工具"}>
                        <button type="button" role="switch" aria-checked={isFav} aria-label={isFav ? `移出常用工具 ${tool.title}` : `加入常用工具 ${tool.title}`} className={cn("miora-skill-switch", isFav && "is-on")} onClick={onToggleFavorite}>
                            <span className="miora-skill-switch-thumb" aria-hidden="true" />
                        </button>
                    </Tooltip>
                </div>
            </div>

            <div className="miora-skill-card-body">
                <div className="miora-skill-card-content">
                    <p className="miora-skill-card-desc" onClick={onOpen}>
                        {tool.description}
                    </p>

                    <div className="miora-skill-card-footer">
                        <div className="miora-skill-card-author" title={`${category?.name ?? ""} · ${modeText}`}>
                            <span className="miora-tool-cat-dot-badge" style={{ "--tool-accent": accent } as CSSProperties} aria-hidden="true" />
                            <span className="truncate">{category?.name}</span>
                            <span className="miora-skill-chip">{modeText}</span>
                        </div>

                        <div className="miora-skill-card-metrics">
                            <Tooltip title={isFav ? "取消常用标记" : "标记为常用"}>
                                <button type="button" className="miora-skill-metric-btn" aria-pressed={isFav} aria-label={isFav ? `取消收藏 ${tool.title}` : `收藏 ${tool.title}`} onClick={onToggleFavorite}>
                                    <Star className={cn("size-3.5", isFav && "fill-current")} aria-hidden="true" />
                                </button>
                            </Tooltip>
                        </div>
                    </div>
                </div>

                <div
                    className="miora-skill-cover-wrap miora-tool-cover"
                    style={{ "--tool-accent": accent } as CSSProperties}
                    role="button"
                    tabIndex={0}
                    aria-label={`打开 ${tool.title}`}
                    onClick={onOpen}
                    onKeyDown={(event) => {
                        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                            event.preventDefault();
                            onOpen();
                        }
                    }}
                >
                    <div className="miora-tool-cover-stage" aria-hidden="true">
                        <span className="miora-tool-cover-icon">
                            <Icon className="size-6" strokeWidth={1.7} />
                        </span>
                        {tool.badge ? <span className="miora-tool-cover-badge">{tool.badge}</span> : null}
                    </div>
                    <div className="miora-skill-cover-overlay">
                        <button
                            type="button"
                            className="miora-skill-cover-cta"
                            onClick={(event) => {
                                event.stopPropagation();
                                onOpen();
                            }}
                        >
                            打开工具
                        </button>
                    </div>
                </div>
            </div>
        </article>
    );
}
