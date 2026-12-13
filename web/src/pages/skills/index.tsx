import { CollectionToolbar } from "@/components/layout/collection-toolbar";
import { AppModal } from "@/components/ui/product/app-modal";
import { App, Button, Dropdown, Input } from "antd";
import { ListSearchInput } from "@/components/ui/base/list-search-input";
import { Tooltip } from "@/components/ui/base/tooltip";

import {
    ArrowUpRight,
    Boxes,
    Brain,
    Check,
    ChevronDown,
    ChevronRight,
    Clapperboard,
    FolderInput,
    FolderPlus,
    Globe2,
    Heart,
    Library,
    LoaderCircle,
    Lock,
    Megaphone,
    MoreHorizontal,
    Palette,
    Pencil,
    Plug,
    Plus,
    Puzzle,
    ShoppingBag,
    Sparkles,
    Trash2,
    UserRound,
    Users,
    Info,
    LayoutGrid,
    Store,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import "./skills-miora.css";

import { PageHeader, PaginationBar, WorkspacePage } from "@/components/layout/workspace-page";
import { WorkspaceErrorState, WorkspaceState } from "@/components/layout/workspace-state";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { fallbackSkillCategories, formatSkillCount, skillAccent, skillCategoryLabel, skillGlyph } from "@/pages/skills/skill-catalog";
import { SkillDetailModal } from "@/pages/skills/skill-detail-drawer";
import { SkillEditorDrawer } from "@/pages/skills/skill-editor-drawer";
import { SkillInstallModal } from "@/pages/skills/skill-install-modal";
import {
    addSkill,
    createSkillLibraryCategory,
    deleteSkill,
    deleteSkillLibraryCategory,
    getSkill,
    likeSkill,
    listSkillLibraryCategories,
    listSkills,
    removeSkill,
    setSkillLibraryCategory,
    syncSkill,
    unlikeSkill,
    type Skill,
    type SkillCategory,
    type SkillLibraryCategory,
    type SkillLibraryCategoryList,
    type SkillScope,
    type SkillSort,
} from "@/services/api/skills";
import { useSkillAdministrationAccess } from "@/lib/skill-access";
import { Select } from "@/components/ui/base/select";
import { useSkillCuration, curationQuery, curationIcon, effectiveCurationRoot } from "@/components/skills/skill-curation-browser";
import { SkillRecommendationsModal } from "@/components/skills/skill-recommendations-modal";

const scopeOptions: { label: string; value: SkillScope; icon: LucideIcon }[] = [
    { label: "探索技能", value: "public", icon: Store },
    { label: "我的技能", value: "mine", icon: Library },
    { label: "我创建的", value: "created", icon: UserRound },
    { label: "我的收藏", value: "favorites", icon: Heart },
];

/* 分类图标映射：左侧导航里的分类图标，未知分类回退 Boxes。 */
const categoryIcons: Record<string, LucideIcon> = {
    drama: Clapperboard,
    ecommerce: ShoppingBag,
    creative: Palette,
    social: Megaphone,
    others: Puzzle,
};
const categoryIconOf = (value: string) => categoryIcons[value] ?? Boxes;

const sortOptions: { label: string; value: SkillSort }[] = [
    { label: "最多加入", value: "popular" },
    { label: "最新发布", value: "new" },
    { label: "最近更新", value: "updated" },
];

/**
 * 技能库：左侧一条导航（范围 → 当前范围下的分类），右侧是结果标题、搜索排序和卡片网格。
 * 范围切换会清空分类筛选，避免切到「我的技能」后仍带着广场分类这类看不见的过滤条件。
 */
export default function SkillsPage() {
    const { curation, error: curationError, retry: retryCuration } = useSkillCuration();
    const [platformCategory, setPlatformCategory] = useState("");
    const { message, modal } = App.useApp();
    const navigate = useNavigate();
    const [scope, setScope] = useState<SkillScope>("public");
    const [sort, setSort] = useState<SkillSort>("popular");
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedValue(search, 250);
    const [tag, setTag] = useState("all");
    useEffect(() => {
        if (curation?.enabled) setTag("all");
    }, [curation?.enabled]);
    const [libraryCategoryId, setLibraryCategoryId] = useState("all");
    const [libraryCategoryList, setLibraryCategoryList] = useState<SkillLibraryCategoryList | null>(null);
    const [libraryCategoryError, setLibraryCategoryError] = useState("");
    const [categoryEditorOpen, setCategoryEditorOpen] = useState(false);
    const [categoryName, setCategoryName] = useState("");
    const [categoryScope, setCategoryScope] = useState<"personal" | "platform">("personal");
    const [categorySaving, setCategorySaving] = useState(false);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(24);
    const [skills, setSkills] = useState<Skill[]>([]);
    const [mySkills, setMySkills] = useState<Skill[]>([]);
    const [mySkillsTotal, setMySkillsTotal] = useState(0);
    const [mySkillsFilter, setMySkillsFilter] = useState<"all" | "added" | "created">("all");
    const [mobileMySkillsExpanded, setMobileMySkillsExpanded] = useState(false);
    const [categories, setCategories] = useState<SkillCategory[]>(fallbackSkillCategories);
    const [total, setTotal] = useState(0);
    const [scopeCounts, setScopeCounts] = useState<Partial<Record<SkillScope, number>>>({});
    const [countsKey, setCountsKey] = useState(0);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [reloadKey, setReloadKey] = useState(0);
    const [activeSkill, setActiveSkill] = useState<Skill | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [mutatingID, setMutatingID] = useState("");
    const [editorOpen, setEditorOpen] = useState(false);
    const [installOpen, setInstallOpen] = useState(false);
    const [recommendationsOpen, setRecommendationsOpen] = useState(false);
    const [editingSkill, setEditingSkill] = useState<Skill | null>(null);
    const isAdmin = useSkillAdministrationAccess();
    const isLibraryScope = scope === "mine" || scope === "created";
    const libraryCategoryScope = scope === "created" ? "created" : "mine";

    const reload = useCallback(() => setReloadKey((value) => value + 1), []);
    const refreshCounts = useCallback(() => setCountsKey((value) => value + 1), []);
    const selectScope = (next: SkillScope) => {
        setScope(next);
        setTag("all");
        setPlatformCategory("");
        setLibraryCategoryId("all");
        setPage(1);
    };
    const selectMarketplaceCategory = (categoryId: string, nextPlatformCategory = "") => {
        setTag(categoryId);
        setPlatformCategory(nextPlatformCategory);
        setPage(1);
    };
    const selectLibraryCategory = (categoryId: string) => {
        setLibraryCategoryId(categoryId);
        setPage(1);
    };

    /* 平台策展分类失效（被停用或策展关闭）时回到「全部」，原先由下拉选择器承担的校验移到这里。 */
    useEffect(() => {
        if (!platformCategory) return;
        const valid = platformCategory === "__uncategorized__" || (platformCategory.startsWith("root:") ? curation?.roots?.some((root) => root.id === platformCategory.slice(5)) : curation?.categories.some((item) => item.id === platformCategory));
        if (!curation?.enabled || !valid) {
            setPlatformCategory("");
            setPage(1);
        }
    }, [curation, platformCategory]);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setLoadError("");
        const libraryFilter = isLibraryScope ? (libraryCategoryId === "__uncategorized__" ? { libraryUncategorized: true } : libraryCategoryId !== "all" ? { libraryCategoryId } : {}) : {};
        listSkills({ page, pageSize, scope, sort, search: debouncedSearch || undefined, tag: !isLibraryScope && tag !== "all" ? tag : undefined, ...libraryFilter, ...(isLibraryScope ? {} : curationQuery(curation, platformCategory)) })
            .then((result) => {
                if (cancelled) return;
                setSkills(result.skills);
                setTotal(result.totalCount);
                if (result.categories.length) setCategories(result.categories);
            })
            .catch((error) => {
                if (cancelled) return;
                setSkills([]);
                setTotal(0);
                setLoadError(error instanceof Error ? error.message : "技能加载失败");
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [debouncedSearch, isLibraryScope, libraryCategoryId, page, pageSize, reloadKey, scope, sort, tag, curation, platformCategory]);

    /* 范围计数 + 「我的技能」独立置顶板块（默认展示前 3 条，写操作后自动刷新）。 */
    useEffect(() => {
        let cancelled = false;
        void Promise.allSettled([
            ...scopeOptions.map((option) => listSkills({ scope: option.value, page: 1, pageSize: 1 })),
            listSkills({ scope: "mine", page: 1, pageSize: 12, sort: "updated" }),
        ]).then((results) => {
            if (cancelled) return;
            const next: Partial<Record<SkillScope, number>> = {};
            scopeOptions.forEach((option, index) => {
                const res = results[index];
                if (res && res.status === "fulfilled") next[option.value] = res.value.totalCount;
            });
            setScopeCounts(next);
            const mineRes = results[scopeOptions.length];
            if (mineRes && mineRes.status === "fulfilled") {
                setMySkills(mineRes.value.skills);
                setMySkillsTotal(mineRes.value.totalCount);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [reloadKey, countsKey]);

    useEffect(() => {
        let cancelled = false;
        setLibraryCategoryError("");
        listSkillLibraryCategories(libraryCategoryScope)
            .then((result) => {
                if (!cancelled) setLibraryCategoryList(result);
            })
            .catch((error) => {
                if (!cancelled) {
                    setLibraryCategoryList(null);
                    setLibraryCategoryError(error instanceof Error ? error.message : "技能库分类加载失败");
                }
            });
        return () => {
            cancelled = true;
        };
    }, [libraryCategoryScope, reloadKey]);

    const curationRoots = curation?.enabled ? (curation.roots || []).filter((root) => root.enabled !== false) : [];
    const browseCategories: (SkillCategory & { iconKey?: string })[] = curation?.enabled ? curationRoots.map((root) => ({ value: root.id, label: root.name, iconKey: root.iconKey })) : categories;
    const activeCurationCategory = curation?.enabled && platformCategory && !platformCategory.startsWith("root:") && platformCategory !== "__uncategorized__" ? curation.categories.find((item) => item.id === platformCategory) : undefined;
    const activeCurationRootId = platformCategory.startsWith("root:") ? platformCategory.slice(5) : activeCurationCategory?.rootTag || "";
    const libraryCategories = libraryCategoryList?.categories ?? [];
    const scopeLabel = scopeOptions.find((option) => option.value === scope)?.label || "技能";
    const viewLabel = isLibraryScope
        ? libraryCategoryId === "all"
            ? scopeLabel
            : libraryCategoryId === "__uncategorized__"
              ? "未分类"
              : libraryCategories.find((category) => category.id === libraryCategoryId)?.name || "分类"
        : curation?.enabled && platformCategory
          ? platformCategory === "__uncategorized__"
              ? "未细分"
              : [curationRoots.find((root) => root.id === activeCurationRootId)?.name, activeCurationCategory?.name].filter(Boolean).join(" / ") || "分类"
          : tag !== "all"
            ? skillCategoryLabel(tag, categories)
            : scopeLabel;
    const categoryFiltered = isLibraryScope ? libraryCategoryId !== "all" : Boolean(platformCategory) || tag !== "all";
    const filtersActive = Boolean(search || categoryFiltered || sort !== "popular");
    const resetFilters = useCallback(() => {
        setSearch("");
        setTag("all");
        setPlatformCategory("");
        setLibraryCategoryId("all");
        setSort("popular");
        setPage(1);
    }, []);

    const openSkill = async (skill: Skill) => {
        setActiveSkill(skill);
        setDetailLoading(true);
        try {
            const result = await getSkill(skill.skillId);
            setActiveSkill(result.skill);
            patchSkill(result.skill);
        } catch (error) {
            message.error(error instanceof Error ? error.message : "技能详情加载失败");
            setActiveSkill(null);
        } finally {
            setDetailLoading(false);
        }
    };

    const openEditor = async (skill?: Skill) => {
        if (!isAdmin) return;
        if (!skill) {
            setEditingSkill(null);
            setEditorOpen(true);
            return;
        }
        try {
            const result = skill.instruction ? { skill } : await getSkill(skill.skillId);
            setActiveSkill(null);
            setEditingSkill(result.skill);
            setEditorOpen(true);
        } catch (error) {
            message.error(error instanceof Error ? error.message : "技能读取失败");
        }
    };

    const openWorkbench = (skill: Skill) => {
        if (!isAdmin || !skill.isOwner) return;
        setActiveSkill(null);
        navigate(`/skills/${encodeURIComponent(skill.skillId)}/edit`);
    };

    const patchSkill = (next: Skill) => {
        setSkills((items) => items.map((item) => (item.skillId === next.skillId ? { ...item, ...next, instruction: next.instruction || item.instruction } : item)));
        setActiveSkill((current) => (current?.skillId === next.skillId ? { ...current, ...next, instruction: next.instruction || current.instruction } : current));
    };

    const toggleAdded = async (skill: Skill) => {
        if (skill.isOwner) return;
        setMutatingID(skill.skillId);
        try {
            const result = skill.isAdded ? await removeSkill(skill.skillId) : await addSkill(skill.skillId);
            patchSkill(result.skill);
            message.success(result.skill.isAdded ? "已加入我的技能" : "已从我的技能移除");
            if (scope === "mine") reload();
            else refreshCounts();
        } catch (error) {
            message.error(error instanceof Error ? error.message : "技能状态更新失败");
        } finally {
            setMutatingID("");
        }
    };

    const toggleLiked = async (skill: Skill) => {
        setMutatingID(skill.skillId);
        try {
            const result = skill.isLike ? await unlikeSkill(skill.skillId) : await likeSkill(skill.skillId);
            patchSkill(result.skill);
            message.success(result.skill.isLike ? "已收藏" : "已取消收藏");
            if (scope === "favorites" && !result.skill.isLike) reload();
            else refreshCounts();
        } catch (error) {
            message.error(error instanceof Error ? error.message : "收藏状态更新失败");
        } finally {
            setMutatingID("");
        }
    };

    const synchronizeSkill = async (skill: Skill) => {
        if (!isAdmin) return;
        setMutatingID(skill.skillId);
        try {
            const result = await syncSkill(skill.skillId);
            patchSkill(result.skill);
            message.success(result.skill.versionId === skill.versionId ? "已是最新版本" : "已同步最新版本");
            reload();
        } catch (error) {
            message.error(error instanceof Error ? error.message : "GitHub 技能同步失败");
        } finally {
            setMutatingID("");
        }
    };

    const confirmDelete = (skill: Skill) => {
        if (!isAdmin) return;
        modal.confirm({
            title: `删除“${skill.skillName}”？`,
            content: "删除后，其他用户将无法继续使用该技能，已有加入和收藏关系也会一并移除。",
            okText: "删除技能",
            okButtonProps: { danger: true },
            cancelText: "取消",
            onOk: async () => {
                try {
                    await deleteSkill(skill.skillId);
                    setActiveSkill(null);
                    message.success("技能已删除");
                    reload();
                } catch (error) {
                    message.error(error instanceof Error ? error.message : "技能删除失败");
                    throw error;
                }
            },
        });
    };

    const saveLibraryCategory = async () => {
        const name = categoryName.trim();
        if (!name) {
            message.error("请输入分类名称");
            return;
        }
        setCategorySaving(true);
        try {
            await createSkillLibraryCategory({ name, scope: isAdmin ? categoryScope : "personal" });
            message.success("技能库分类已创建");
            setCategoryEditorOpen(false);
            setCategoryName("");
            setLibraryCategoryId("all");
            setPage(1);
            reload();
        } catch (error) {
            message.error(error instanceof Error ? error.message : "分类创建失败");
        } finally {
            setCategorySaving(false);
        }
    };

    const confirmDeleteLibraryCategory = (category: SkillLibraryCategory) => {
        modal.confirm({
            title: `删除分类“${category.name}”？`,
            content: "删除分类只会解除技能与该分类的关联，不会删除技能本身。",
            okText: "删除分类",
            okButtonProps: { danger: true },
            cancelText: "取消",
            onOk: async () => {
                try {
                    await deleteSkillLibraryCategory(category.id);
                    if (libraryCategoryId === category.id) setLibraryCategoryId("all");
                    message.success("分类已删除，技能仍保留在技能库中");
                    reload();
                } catch (error) {
                    message.error(error instanceof Error ? error.message : "分类删除失败");
                    throw error;
                }
            },
        });
    };

    const assignLibraryCategory = async (skill: Skill, categoryId: string) => {
        setMutatingID(skill.skillId);
        try {
            const result = await setSkillLibraryCategory(skill.skillId, categoryId);
            patchSkill(result.skill);
            message.success(categoryId ? "技能已归类" : "已取消技能归类");
            reload();
        } catch (error) {
            message.error(error instanceof Error ? error.message : "技能归类失败");
        } finally {
            setMutatingID("");
        }
    };

    const openCategoryEditor = () => {
        setCategoryName("");
        setCategoryScope("personal");
        setCategoryEditorOpen(true);
    };

    const renderSkillGrid = (list: Skill[], extraClass?: string) => {
        const usedFallbackCovers = new Set<string>();
        for (const skill of list) {
            const ownImage = skill.showcaseMedia?.find((item) => item.type === "image" && item.showcaseUrl)?.showcaseUrl;
            if (ownImage) usedFallbackCovers.add(ownImage);
        }
        return (
            <div className={cn("miora-skills-grid", extraClass, loading && !extraClass && "is-refreshing")} aria-busy={loading && !extraClass ? true : undefined}>
                {list.map((skill) => {
                    const rootId = curation?.enabled ? effectiveCurationRoot(skill, curation) : "";
                    const rootLabel = rootId ? curationRoots.find((root) => root.id === rootId)?.name : undefined;
                    const coverSrc = resolveSkillCover(skill, usedFallbackCovers);
                    return (
                        <SkillCard
                            key={skill.skillId}
                            skill={skill}
                            coverSrc={coverSrc}
                            accentKey={rootId && rootId !== "__unassigned__" ? rootId : skill.tag}
                            categoryLabel={!isLibraryScope && !categoryFiltered ? rootLabel || skillCategoryLabel(skill.tag, categories) : undefined}
                            libraryCategories={libraryCategories}
                            canCategorize={isLibraryScope}
                            canManage={isAdmin && skill.isOwner}
                            loading={mutatingID === skill.skillId}
                            onOpen={() => void openSkill(skill)}
                            onAdd={() => void toggleAdded(skill)}
                            onLike={() => void toggleLiked(skill)}
                            onEdit={() => void openEditor(skill)}
                            onOpenWorkbench={() => openWorkbench(skill)}
                            onDelete={() => confirmDelete(skill)}
                            onSetLibraryCategory={(categoryId) => void assignLibraryCategory(skill, categoryId)}
                        />
                    );
                })}
            </div>
        );
    };

    const skillContent =
        loading && !skills.length ? (
            <SkillSkeleton />
        ) : loadError ? (
            <WorkspaceErrorState compact description={loadError} onRetry={reload} />
        ) : skills.length ? (
            renderSkillGrid(skills)
        ) : (
            <WorkspaceState
                compact
                className="min-h-[188px]"
                icon="skills"
                title={filtersActive ? (search.trim() ? `没有找到与“${search.trim()}”相关的技能` : "没有符合筛选条件的技能") : scope === "created" ? "还没有创建技能" : scope === "public" ? "技能广场还是空的" : "这里还没有技能"}
                description={
                    filtersActive
                        ? "换一个关键词或分类，或清除筛选后查看全部。"
                        : scope === "favorites"
                          ? "收藏的公开技能会显示在这里。"
                          : scope === "mine"
                            ? "从技能广场加入后会显示在这里。"
                            : isAdmin
                              ? "创建并公开第一个技能，其他用户就能直接加入使用。"
                              : "管理员发布的公开技能会显示在这里。"
                }
                action={
                    filtersActive ? (
                        <Button onClick={resetFilters}>清除筛选</Button>
                    ) : scope === "mine" ? (
                        <Button onClick={() => selectScope("public")}>去技能广场</Button>
                    ) : isAdmin && (scope === "created" || scope === "public") ? (
                        <Button type="primary" icon={<Plus className="size-4" />} onClick={() => setInstallOpen(true)}>
                            安装技能
                        </Button>
                    ) : undefined
                }
            />
        );

    const railItem = ({ key, label, icon: Icon, count, active, nested = false, onClick }: { key: string; label: string; icon?: LucideIcon; count?: number; active: boolean; nested?: boolean; onClick: () => void }) => (
        <button key={key} type="button" className={cn("skills-rail-item", nested && "is-nested")} aria-pressed={active} onClick={onClick}>
            {Icon ? <Icon aria-hidden="true" /> : null}
            <span className="skills-rail-item-label">{label}</span>
            {count !== undefined ? <span className="skills-rail-count">{formatSkillCount(count)}</span> : null}
        </button>
    );

    const marketplaceAllActive = tag === "all" && !platformCategory;

    return (
        <>
            <div className="miora-skills-page creation-scrollbar">
                {/* Original full-scene artwork, with separate light and dark sources. */}
                <div className="miora-skills-hero-art" aria-hidden="true">
                    <img src="/studio/aklio-skills-flow-light-2k.jpg" alt="" draggable={false} className="miora-skills-hero-img is-aklio-owl is-light" />
                    <img src="/studio/aklio-skills-flow-dark-2k.jpg" alt="" draggable={false} className="miora-skills-hero-img is-aklio-owl is-dark" />
                </div>
                <div className="miora-skills-shell">
                    {/* Top Sub-Navigation: 技能 | 连接器 | 记忆 ↗ */}
                    <nav className="miora-connectors-subnav" aria-label="技能、连接器与记忆导航">
                        <Link to="/skills" className="miora-connectors-subnav-link is-active" aria-current="page">
                            <Puzzle className="size-4" strokeWidth={2} />
                            <span>技能</span>
                        </Link>
                        <Link to="/connectors" className="miora-connectors-subnav-link">
                            <Plug className="size-4" strokeWidth={1.9} />
                            <span>连接器</span>
                        </Link>
                        <Link to="/settings?section=agent-memory" className="miora-connectors-subnav-link">
                            <Brain className="size-4" strokeWidth={1.9} />
                            <span>记忆</span>
                            <ArrowUpRight className="size-3.5 opacity-60" />
                        </Link>
                    </nav>

                    {/* Hero Section + Dual-Theme Flashlight Rainbow Art */}
                    <header className="miora-skills-hero">
                        <div className="miora-skills-hero-copy">
                            <h1>探索和管理技能</h1>
                            <p>将成熟的工作流程、创作方法形成技能，即可反复调用，更可分享至社区。</p>
                            <div className="miora-skills-hero-actions">
                                <button
                                    type="button"
                                    className="miora-skills-action-btn"
                                    onClick={() => navigate("/", { state: { creationHome: true, initialPrompt: "帮我创建一个可复用的创作技能，先聊聊这个技能的适用场景与输出规范：" } })}
                                >
                                    <Sparkles className="size-3.5" />
                                    <span>通过对话创建技能</span>
                                </button>
                                <button type="button" className="miora-skills-action-btn" onClick={() => setRecommendationsOpen(true)}>
                                    <LayoutGrid className="size-3.5" />
                                    <span>按行业推荐</span>
                                </button>
                                {isAdmin ? (
                                    <button type="button" className="miora-skills-action-btn is-primary" onClick={() => setInstallOpen(true)}>
                                        <Plus className="size-3.5" strokeWidth={2.2} />
                                        <span>发布 / 安装 Skill</span>
                                    </button>
                                ) : null}
                            </div>
                        </div>
                    </header>

                    {/* Dedicated "我的技能 (N)" Shelf Section (1:1 miora.design/skills, distinguishing 已加入 vs 我创建的) */}
                    {scope === "public" && (mySkills.length > 0 || (scopeCounts.mine ?? 0) > 0) ? (() => {
                        const mineTotalCount = scopeCounts.mine ?? mySkillsTotal;
                        const createdTotalCount = scopeCounts.created ?? mySkills.filter((item) => item.isOwner).length;
                        const addedTotalCount = Math.max(0, mineTotalCount - createdTotalCount);
                        const filteredMySkills = mySkills
                            .filter((item) => (mySkillsFilter === "added" ? !item.isOwner : mySkillsFilter === "created" ? item.isOwner : true))
                            .slice(0, 3);
                        return (
                            <section className={cn("miora-my-skills-section", mobileMySkillsExpanded && "is-mobile-expanded")} aria-label="我的技能">
                                <div className="miora-my-skills-head">
                                    <div className="miora-my-skills-head-left">
                                        <h2 className="miora-skills-block-title">
                                            <span>我的技能</span>
                                            <span className="miora-skills-block-count">({formatSkillCount(mineTotalCount)})</span>
                                        </h2>
                                        <button
                                            type="button"
                                            className="miora-my-skills-mobile-toggle"
                                            aria-expanded={mobileMySkillsExpanded}
                                            aria-controls="miora-my-skills-filters miora-my-skills-content"
                                            aria-label={mobileMySkillsExpanded ? "收起我的技能" : "展开我的技能"}
                                            onClick={() => setMobileMySkillsExpanded((expanded) => !expanded)}
                                        >
                                            <span>{mobileMySkillsExpanded ? "收起" : "展开"}</span>
                                            <ChevronDown className="size-3.5" aria-hidden="true" />
                                        </button>
                                        <div id="miora-my-skills-filters" className="miora-my-skills-subtabs" role="tablist" aria-label="我的技能来源筛选">
                                            <button
                                                type="button"
                                                role="tab"
                                                aria-selected={mySkillsFilter === "all"}
                                                className={cn("miora-my-skills-subtab", mySkillsFilter === "all" && "is-active")}
                                                onClick={() => setMySkillsFilter("all")}
                                            >
                                                <span>全部</span>
                                                <span>{formatSkillCount(mineTotalCount)}</span>
                                            </button>
                                            <button
                                                type="button"
                                                role="tab"
                                                aria-selected={mySkillsFilter === "added"}
                                                className={cn("miora-my-skills-subtab", mySkillsFilter === "added" && "is-active")}
                                                onClick={() => setMySkillsFilter("added")}
                                            >
                                                <span>已加入</span>
                                                <span>{formatSkillCount(addedTotalCount)}</span>
                                            </button>
                                            <button
                                                type="button"
                                                role="tab"
                                                aria-selected={mySkillsFilter === "created"}
                                                className={cn("miora-my-skills-subtab", mySkillsFilter === "created" && "is-active")}
                                                onClick={() => setMySkillsFilter("created")}
                                            >
                                                <span>我创建的</span>
                                                <span>{formatSkillCount(createdTotalCount)}</span>
                                            </button>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        className="miora-my-skills-more"
                                        onClick={() => selectScope(mySkillsFilter === "created" ? "created" : "mine")}
                                    >
                                        <span>查看全部</span>
                                        <ChevronRight className="size-3.5" aria-hidden="true" />
                                    </button>
                                </div>
                                <div id="miora-my-skills-content" className="miora-my-skills-content">
                                    {filteredMySkills.length > 0 ? (
                                        renderSkillGrid(filteredMySkills, "is-my-skills")
                                    ) : (
                                        <div className="miora-my-skills-empty">
                                            {mySkillsFilter === "added"
                                                ? "还没有从技能广场开启技能，点击下方卡片右上角的开关即可加入。"
                                                : "还没有自己创建的技能。"}
                                        </div>
                                    )}
                                </div>
                            </section>
                        );
                    })() : null}

                    {/* Scope Tabs (探索技能 | 我的技能 | 我创建的 | 我的收藏) */}
                    <div className="miora-skills-section-head">
                        <div className="miora-skills-scope-tabs" role="tablist" aria-label="技能范围">
                            {scopeOptions.map((option) => (
                                <button
                                    key={option.value}
                                    type="button"
                                    role="tab"
                                    aria-selected={scope === option.value}
                                    className={cn("miora-skills-scope-tab", scope === option.value && "is-active")}
                                    onClick={() => selectScope(option.value)}
                                >
                                    <span>{option.label}</span>
                                    {typeof scopeCounts[option.value] === "number" ? (
                                        <span className="miora-skills-scope-count">({formatSkillCount(scopeCounts[option.value] ?? 0)})</span>
                                    ) : null}
                                </button>
                            ))}
                        </div>
                        {isLibraryScope ? (
                            <Button size="small" icon={<FolderPlus className="size-3.5" />} onClick={openCategoryEditor}>
                                新建分类
                            </Button>
                        ) : null}
                    </div>

                    {/* Controls Bar: Category Filter Pills (Left) + Sort & Search (Right) */}
                    <div className="miora-skills-controls">
                        <div className="miora-skills-cat-pills" role="tablist" aria-label="技能分类">
                            {!isLibraryScope ? (
                                <>
                                    <button type="button" className={cn("miora-skills-cat-pill", marketplaceAllActive && "is-active")} onClick={() => selectMarketplaceCategory("all")}>
                                        全部
                                    </button>
                                    {browseCategories.map((category) => {
                                        const isActive = curation?.enabled ? platformCategory === `root:${category.value}` : tag === category.value;
                                        return (
                                            <button
                                                key={category.value}
                                                type="button"
                                                className={cn("miora-skills-cat-pill", isActive && "is-active")}
                                                onClick={() => (curation?.enabled ? selectMarketplaceCategory("all", `root:${category.value}`) : selectMarketplaceCategory(category.value))}
                                            >
                                                <span>{category.label}</span>
                                            </button>
                                        );
                                    })}
                                </>
                            ) : (
                                <>
                                    <button type="button" className={cn("miora-skills-cat-pill", libraryCategoryId === "all" && "is-active")} onClick={() => selectLibraryCategory("all")}>
                                        全部
                                    </button>
                                    <button type="button" className={cn("miora-skills-cat-pill", libraryCategoryId === "__uncategorized__" && "is-active")} onClick={() => selectLibraryCategory("__uncategorized__")}>
                                        未分类
                                    </button>
                                    {libraryCategories.map((category) => (
                                        <button key={category.id} type="button" className={cn("miora-skills-cat-pill", libraryCategoryId === category.id && "is-active")} onClick={() => selectLibraryCategory(category.id)}>
                                            <span>{category.name}</span>
                                        </button>
                                    ))}
                                </>
                            )}
                        </div>
                        <div className="miora-skills-right-tools">
                            <Select
                                aria-label="技能排序"
                                className="w-28"
                                value={sort}
                                options={sortOptions}
                                onChange={(value) => {
                                    setSort(value);
                                    setPage(1);
                                }}
                            />
                            <ListSearchInput
                                className="min-w-0 sm:!w-64"
                                value={search}
                                placeholder="搜索 Skill"
                                aria-label="搜索 Skill"
                                onValueChange={(value) => {
                                    setSearch(value);
                                    setPage(1);
                                }}
                            />
                        </div>
                    </div>

                    {skillContent}

                    <div className="mt-6">
                        <PaginationBar
                            current={page}
                            pageSize={pageSize}
                            total={total}
                            itemLabel="个"
                            pageSizeOptions={[24, 48, 96]}
                            onChange={(nextPage, nextPageSize) => {
                                setPage(nextPageSize !== pageSize ? 1 : nextPage);
                                setPageSize(nextPageSize);
                            }}
                        />
                    </div>
                </div>
            </div>

            <AppModal
                open={categoryEditorOpen}
                title={
                    <div className="skills-library-category-title">
                        <span className="skills-library-category-title-icon">
                            <FolderPlus className="size-4" aria-hidden="true" />
                        </span>
                        <span>
                            <small>技能库整理</small>
                            <strong>新建分类</strong>
                        </span>
                    </div>
                }
                className="library-modal skills-library-category-modal"
                width="min(480px, calc(100vw - 32px))"
                centered
                okText="创建分类"
                cancelText="取消"
                okButtonProps={{ disabled: !categoryName.trim() }}
                confirmLoading={categorySaving}
                onOk={() => void saveLibraryCategory()}
                onCancel={() => setCategoryEditorOpen(false)}
                destroyOnHidden
            >
                <div className="skills-library-category-editor">
                    <div className="skills-library-category-field">
                        <label htmlFor="skills-library-category-name">分类名称</label>
                        <Input
                            id="skills-library-category-name"
                            autoFocus
                            maxLength={64}
                            showCount
                            value={categoryName}
                            onChange={(event) => setCategoryName(event.target.value)}
                            onPressEnter={() => void saveLibraryCategory()}
                            placeholder="例如：角色设定、分镜、宣发"
                        />
                        <span className="skills-library-category-field-hint">最多 64 个字符；名称不能与当前可用分类重名。</span>
                    </div>
                    {isAdmin ? (
                        <div className="skills-library-category-scope">
                            <span className="skills-library-category-field-label">分类范围</span>
                            <div className="skills-library-category-scope-options" role="group" aria-label="分类范围">
                                <button type="button" className={`skills-library-category-scope-option${categoryScope === "personal" ? " is-active" : ""}`} aria-pressed={categoryScope === "personal"} onClick={() => setCategoryScope("personal")}>
                                    <span className="skills-library-category-scope-icon">
                                        <UserRound className="size-4" aria-hidden="true" />
                                    </span>
                                    <span className="skills-library-category-scope-copy">
                                        <strong>个人分类</strong>
                                        <small>仅你自己可见和使用</small>
                                    </span>
                                    {categoryScope === "personal" ? <Check className="skills-library-category-scope-check size-4" aria-hidden="true" /> : null}
                                </button>
                                <button type="button" className={`skills-library-category-scope-option${categoryScope === "platform" ? " is-active" : ""}`} aria-pressed={categoryScope === "platform"} onClick={() => setCategoryScope("platform")}>
                                    <span className="skills-library-category-scope-icon">
                                        <Globe2 className="size-4" aria-hidden="true" />
                                    </span>
                                    <span className="skills-library-category-scope-copy">
                                        <strong>平台分类</strong>
                                        <small>所有用户可见、可分配</small>
                                    </span>
                                    {categoryScope === "platform" ? <Check className="skills-library-category-scope-check size-4" aria-hidden="true" /> : null}
                                </button>
                            </div>
                        </div>
                    ) : null}
                    <div className={`skills-library-category-note${categoryScope === "platform" && isAdmin ? " is-platform" : ""}`}>
                        <Info className="size-4" aria-hidden="true" />
                        <p>
                            {categoryScope === "platform" && isAdmin
                                ? "平台分类对所有用户可见、可分配，并可用于各自的技能库和画布 Agent；不会替换技能广场分类。"
                                : "个人分类只影响你的技能库和画布 Agent。短剧影视、电商营销是技能广场的共享分类，可在左侧“技能广场”下的分类中筛选。"}
                        </p>
                    </div>
                </div>
            </AppModal>
            <SkillDetailModal
                skill={activeSkill}
                loading={detailLoading}
                mutating={Boolean(activeSkill && mutatingID === activeSkill.skillId)}
                categories={categories}
                onClose={() => setActiveSkill(null)}
                onAdd={(skill) => void toggleAdded(skill)}
                onLike={(skill) => void toggleLiked(skill)}
                onEdit={(skill) => void openEditor(skill)}
                onOpenWorkbench={openWorkbench}
                onSync={(skill) => void synchronizeSkill(skill)}
            />
            {isAdmin ? (
                <SkillInstallModal
                    open={installOpen}
                    onClose={() => setInstallOpen(false)}
                    onInstalled={(skill) => {
                        setInstallOpen(false);
                        setActiveSkill(skill);
                        reload();
                    }}
                    onManualCreate={() => {
                        setInstallOpen(false);
                        void openEditor();
                    }}
                />
            ) : null}
            <SkillRecommendationsModal
                open={recommendationsOpen}
                onClose={() => setRecommendationsOpen(false)}
                onInstalled={(installed) => {
                    if (installed.length) {
                        reload();
                        refreshCounts();
                    }
                }}
            />
            {isAdmin ? (
                <SkillEditorDrawer
                    open={editorOpen}
                    skill={editingSkill}
                    onClose={() => setEditorOpen(false)}
                    onSaved={(skill) => {
                        setEditorOpen(false);
                        setEditingSkill(null);
                        setActiveSkill(skill);
                        reload();
                    }}
                />
            ) : null}
        </>
    );
}

const SKILL_COVER_POOL = [
    "/lovart-assets/skill-01.jpg",
    "/lovart-assets/skill-02.jpg",
    "/lovart-assets/skill-03.jpg",
    "/lovart-assets/skill-04.jpg",
    "/lovart-assets/skill-05.jpg",
    "/lovart-assets/skill-06.jpg",
    "/lovart-assets/skill-07.jpg",
    "/lovart-assets/skill-08.jpg",
    "/lovart-assets/skill-09.jpg",
    "/lovart-assets/skill-10.jpg",
    "/lovart-assets/skill-11.jpg",
    "/lovart-assets/skill-12.jpg",
    "/lovart-assets/skill-13.jpg",
    "/lovart-assets/skill-14.jpg",
    "/lovart-assets/skill-15.jpg",
    "/lovart-assets/showcase-editorial-1.webp",
    "/lovart-assets/showcase-editorial-2.webp",
    "/lovart-assets/showcase-editorial-3.webp",
    "/lovart-assets/showcase-editorial-4.webp",
    "/lovart-assets/showcase-editorial-5.webp",
    "/lovart-assets/showcase-editorial-6.webp",
    "/lovart-assets/showcase-editorial-7.webp",
    "/lovart-assets/showcase-editorial-8.webp",
    "/lovart-assets/showcase-editorial-9.webp",
    "/lovart-assets/showcase-editorial-10.webp",
    "/lovart-assets/showcase-editorial-11.webp",
    "/lovart-assets/sys-ecommerce-suite.jpg",
    "/lovart-assets/sys-brand-craft.jpg",
    "/lovart-assets/sys-creative-layers.jpg",
    "/lovart-assets/sys-drama-cinema.jpg",
    "/lovart-assets/sys-pack-actor.jpg",
    "/lovart-assets/sys-pack-character.jpg",
    "/lovart-assets/campaign-1.jpg",
    "/lovart-assets/campaign-2.jpg",
    "/lovart-assets/campaign-3.jpg",
    "/lovart-assets/assets-bento-moodboard.webp",
    "/lovart-assets/showcase-viral-video.jpg",
    "/lovart-assets/schedule-2-competitor.webp",
    "/lovart-assets/schedule-3-holiday.webp",
];

function hashString(input: string): number {
    let h = 2166136261;
    for (let i = 0; i < input.length; i += 1) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function pickUnusedCover(candidates: string[], seed: number, used?: Set<string>): string | undefined {
    for (let offset = 0; offset < candidates.length; offset += 1) {
        const pick = candidates[(seed + offset) % candidates.length];
        if (!used || !used.has(pick)) {
            used?.add(pick);
            return pick;
        }
    }
    return undefined;
}

function resolveSkillCover(skill: Skill, usedFallbackCovers?: Set<string>): string {
    // 1. 优先使用技能自带的真实展示封面（showcaseMedia），避免双图和张冠李戴
    const ownImage = skill.showcaseMedia?.find((item) => item.type === "image" && item.showcaseUrl)?.showcaseUrl;
    if (ownImage) {
        return ownImage;
    }

    // 2. 先用未占用的语义封面，再用完整图库；完整图库耗尽后才复用。
    const haystack = `${skill.skillName} ${skill.description || ""} ${skill.tag || ""}`.toLowerCase();
    const h = hashString(skill.skillId || skill.skillName);

    const semanticMatches: string[] = [];
    if (/电商|商品|详情页|主图|带货|橱窗|淘宝|天猫|亚马逊|ecommerce/.test(haystack)) {
        semanticMatches.push("/lovart-assets/sys-ecommerce-suite.jpg", "/lovart-assets/campaign-1.jpg", "/lovart-assets/campaign-2.jpg", "/lovart-assets/skill-04.jpg", "/lovart-assets/skill-09.jpg");
    }
    if (/品牌|logo|vi|视觉全案|标志|包装|brand/.test(haystack)) {
        semanticMatches.push("/lovart-assets/sys-brand-craft.jpg", "/lovart-assets/campaign-3.jpg", "/lovart-assets/skill-02.jpg", "/lovart-assets/showcase-editorial-6.webp");
    }
    if (/分镜|镜头|storyboard/.test(haystack)) {
        semanticMatches.push("/lovart-assets/sys-drama-cinema.jpg", "/lovart-assets/skill-01.jpg", "/lovart-assets/skill-07.jpg", "/lovart-assets/showcase-editorial-3.webp");
    }
    if (/剧本|脚本|台词|文案|故事|script/.test(haystack)) {
        semanticMatches.push("/lovart-assets/showcase-editorial-2.webp", "/lovart-assets/skill-05.jpg", "/lovart-assets/skill-11.jpg");
    }
    if (/角色|ip|人设|形象|吉祥物|character/.test(haystack)) {
        semanticMatches.push("/lovart-assets/sys-pack-character.jpg", "/lovart-assets/sys-pack-actor.jpg", "/lovart-assets/skill-06.jpg", "/lovart-assets/skill-12.jpg");
    }
    if (/演员|真人|模特|人像|写真|portrait|actor/.test(haystack)) {
        semanticMatches.push("/lovart-assets/sys-pack-actor.jpg", "/lovart-assets/showcase-editorial-1.webp", "/lovart-assets/showcase-editorial-5.webp");
    }
    if (/剪辑|成片|视频|短剧|影视|电影|tiktok|抖音|video|drama/.test(haystack)) {
        semanticMatches.push("/lovart-assets/sys-drama-cinema.jpg", "/lovart-assets/showcase-viral-video.jpg", "/lovart-assets/skill-08.jpg", "/lovart-assets/skill-14.jpg");
    }
    if (/社媒|小红书|公众号|爆款|营销|投放|广告|social/.test(haystack)) {
        semanticMatches.push("/lovart-assets/schedule-2-competitor.webp", "/lovart-assets/schedule-3-holiday.webp", "/lovart-assets/skill-10.jpg");
    }
    if (/海报|平面|创意|艺术|插画|封面|波普|世界观|poster|creative/.test(haystack)) {
        semanticMatches.push("/lovart-assets/sys-creative-layers.jpg", "/lovart-assets/assets-bento-moodboard.webp", "/lovart-assets/skill-03.jpg", "/lovart-assets/skill-13.jpg", "/lovart-assets/skill-15.jpg");
    }

    return pickUnusedCover(semanticMatches, h, usedFallbackCovers) ?? pickUnusedCover(SKILL_COVER_POOL, h, usedFallbackCovers) ?? SKILL_COVER_POOL[h % SKILL_COVER_POOL.length];
}

/**
 * Miora 1:1 水平技能卡片：
 * 顶部标题 + 右上角更多操作与橙色启用开关（本人技能显示「我创建的」标签）；
 * 左侧两行简介 + 作者/收藏/加入数，右侧唯一 128×76px 可视化封面预览图（优先使用技能自带封面）。
 */
function SkillCard({
    skill,
    coverSrc,
    libraryCategories,
    canCategorize,
    canManage,
    loading,
    onOpen,
    onAdd,
    onLike,
    onEdit,
    onOpenWorkbench,
    onDelete,
    onSetLibraryCategory,
}: {
    skill: Skill;
    coverSrc: string;
    accentKey: string;
    categoryLabel?: string;
    libraryCategories: SkillLibraryCategory[];
    canCategorize: boolean;
    canManage: boolean;
    loading: boolean;
    onOpen: () => void;
    onAdd: () => void;
    onLike: () => void;
    onEdit: () => void;
    onOpenWorkbench: () => void;
    onDelete: () => void;
    onSetLibraryCategory: (categoryId: string) => void;
}) {
    const currentLibraryCategory = libraryCategories.find((category) => category.id === skill.libraryCategoryId);
    const libraryCategoryLabel = currentLibraryCategory?.name || (skill.libraryCategoryId ? "已归类" : "未分类");
    const author = skill.effectiveUser.name || "官方";
    const authorInitial = skillGlyph(author);
    const [failedCoverUrl, setFailedCoverUrl] = useState("");
    const workbenchLabel = skill.sourceType === "github" ? "在工作台查看" : "在工作台编辑";
    const likeLabel = `${skill.isLike ? "取消收藏" : "收藏"}，${skill.likeCount} 人已收藏`;
    const menuItems = [
        { key: "detail", label: "查看详情" },
        ...(canManage
            ? [
                  { key: "workbench", label: workbenchLabel },
                  { key: "edit", label: "编辑技能信息" },
                  { type: "divider" as const },
                  { key: "delete", label: "删除技能", danger: true },
              ]
            : skill.isOwner
              ? []
              : [{ key: "toggle-added", label: skill.isAdded ? "从我的技能移除" : "加入我的技能", disabled: loading }]),
    ];

    return (
        <article className={cn("miora-skill-card", skill.isAdded && "is-added")}>
            <div className="miora-skill-card-top">
                <button type="button" className="miora-skill-card-title-btn" title={skill.skillName} onClick={onOpen}>
                    <span className="miora-skill-card-title">{skill.skillName}</span>
                    {skill.isPrivate ? (
                        <Tooltip title="仅自己可见">
                            <Lock className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
                        </Tooltip>
                    ) : null}
                </button>

                <div className="miora-skill-card-top-actions">
                    {canManage ? (
                        <Tooltip title={workbenchLabel}>
                            <button
                                type="button"
                                className="miora-skill-icon-btn"
                                aria-label={`${workbenchLabel}：${skill.skillName}`}
                                onClick={onOpenWorkbench}
                            >
                                <Pencil className="size-3.5" aria-hidden="true" />
                            </button>
                        </Tooltip>
                    ) : null}
                    <Dropdown
                        trigger={["click"]}
                        placement="bottomRight"
                        menu={{
                            items: menuItems,
                            onClick: ({ key }) =>
                                key === "detail"
                                    ? onOpen()
                                    : key === "workbench"
                                      ? onOpenWorkbench()
                                      : key === "edit"
                                        ? onEdit()
                                        : key === "delete"
                                          ? onDelete()
                                          : onAdd(),
                        }}
                    >
                        <button
                            type="button"
                            className="miora-skill-icon-btn"
                            aria-label={`${skill.skillName} 更多操作`}
                            title="更多操作"
                        >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                        </button>
                    </Dropdown>

                    {skill.isOwner ? (
                        <span className="miora-skill-own-badge" title="你创建或导入的技能，始终保留在我的技能中">
                            我创建的
                        </span>
                    ) : (
                        <Tooltip title={skill.isAdded ? "已加入我的技能，点击移除" : "加入我的技能"}>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={skill.isAdded}
                                aria-label={skill.isAdded ? `从我的技能移除 ${skill.skillName}` : `加入我的技能 ${skill.skillName}`}
                                className={cn("miora-skill-switch", skill.isAdded && "is-on")}
                                disabled={loading}
                                onClick={onAdd}
                            >
                                <span className="miora-skill-switch-thumb" aria-hidden="true" />
                            </button>
                        </Tooltip>
                    )}
                </div>
            </div>

            <div className="miora-skill-card-body">
                <div className="miora-skill-card-content">
                    <p className="miora-skill-card-desc" onClick={onOpen}>
                        {skill.description || "暂无技能简介"}
                    </p>

                    <div className="miora-skill-card-footer">
                        <div className="miora-skill-card-author" title={`作者：${author}`}>
                            <span className="miora-skill-author-dot" aria-hidden="true">
                                {authorInitial}
                            </span>
                            <span className="truncate">{author}</span>
                            {canCategorize ? (
                                <Dropdown
                                    trigger={["click"]}
                                    menu={{
                                        selectable: true,
                                        selectedKeys: [skill.libraryCategoryId || "__uncategorized__"],
                                        items: [
                                            { key: "__uncategorized__", label: "未分类" },
                                            ...libraryCategories.map((category) => ({ key: category.id, label: category.name })),
                                        ],
                                        onClick: ({ key }) => onSetLibraryCategory(key === "__uncategorized__" ? "" : key),
                                    }}
                                >
                                    <button
                                        type="button"
                                        className="miora-skill-chip"
                                        aria-label={`设置技能分类，当前为${libraryCategoryLabel}`}
                                        title="设置技能库分类"
                                        disabled={loading}
                                    >
                                        <FolderInput className="size-3 shrink-0" aria-hidden="true" />
                                        <span className="truncate">{libraryCategoryLabel}</span>
                                        <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
                                    </button>
                                </Dropdown>
                            ) : null}
                        </div>

                        <div className="miora-skill-card-metrics">
                            <Tooltip title={likeLabel}>
                                <button
                                    type="button"
                                    disabled={loading}
                                    className="miora-skill-metric-btn"
                                    aria-pressed={skill.isLike}
                                    aria-label={likeLabel}
                                    onClick={onLike}
                                >
                                    <Heart className={cn("size-3.5", skill.isLike && "fill-current")} aria-hidden="true" />
                                    <span>{formatSkillCount(skill.likeCount)}</span>
                                </button>
                            </Tooltip>
                            <span className="miora-skill-metric-btn" title={`${skill.addedCount} 人已加入技能库`}>
                                <Users className="size-3.5" aria-hidden="true" />
                                <span>{formatSkillCount(skill.addedCount)}</span>
                            </span>
                        </div>
                    </div>
                </div>

                <div
                    className="miora-skill-cover-wrap"
                    role="button"
                    tabIndex={0}
                    aria-label={`查看 ${skill.skillName} 详情`}
                    onClick={onOpen}
                    onKeyDown={(event) => {
                        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                            event.preventDefault();
                            onOpen();
                        }
                    }}
                >
                    {failedCoverUrl !== coverSrc ? <img src={coverSrc} alt={skill.skillName} loading="lazy" onError={() => setFailedCoverUrl(coverSrc)} /> : null}
                    <div className="miora-skill-cover-overlay">
                        <button
                            type="button"
                            className="miora-skill-cover-cta"
                            disabled={loading}
                            onClick={(event) => {
                                event.stopPropagation();
                                if (skill.isAdded || skill.isOwner) {
                                    onOpen();
                                } else {
                                    onAdd();
                                }
                            }}
                        >
                            {skill.isAdded || skill.isOwner ? "查看详情" : "安装技能"}
                        </button>
                    </div>
                </div>
            </div>
        </article>
    );
}

function SkillSkeleton() {
    return (
        <div className="miora-skills-grid" aria-busy="true" aria-label="正在加载技能">
            {Array.from({ length: 9 }, (_, index) => (
                <div key={index} className="miora-skill-skeleton" />
            ))}
        </div>
    );
}
