import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Link, useBlocker, useLocation, useNavigate, useParams } from "react-router";
import { Button, Input, InputNumber, Select } from "antd";
import {
    ArrowDownToLine,
    ArrowRight,
    BookOpen,
    Check,
    ChevronDown,
    ChevronRight,
    CircleAlert,
    Clock3,
    FileArchive,
    Film,
    ImagePlus,
    Images,
    Layers3,
    LoaderCircle,
    Maximize2,
    Package,
    Palette,
    Plus,
    RefreshCw,
    Search,
    SlidersHorizontal,
    Sparkles,
    Square,
    Star,
    Trash2,
    Upload,
    WandSparkles,
    Workflow,
    X,
} from "lucide-react";

import { IconButton } from "@/components/ui/base/buttons";
import { ModelPicker } from "@/components/model-picker";
import { SegmentedControl } from "@/components/ui/base/segmented-control";
import { AntTooltip as Tooltip } from "@/components/ui/base/tooltip/ant-tooltip";
import { AppDrawer } from "@/components/ui/product/app-drawer";
import { AppModal } from "@/components/ui/product/app-modal";
import { EmptyState } from "@/components/ui/product/empty-state";
import { AgentAvatarVideo } from "@/components/canvas/agent-avatar-video";
import { CapabilityBanner } from "@/pages/design/shared/capability-banner";
import { StudioSideRail } from "@/pages/design/shell/studio-side-rail";
import { commerceModelCatalog } from "@/pages/ecommerce/model-catalog";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { useGlobalAgentStore } from "@/stores/use-global-agent-store";
import type { DesignDocumentSummary } from "@/services/api/design";
import { ECOMMERCE_STUDIO_TOOLS, ecommerceToolPath, resolveEcommerceRoute, searchEcommerceCatalog, type EcommerceTool } from "./catalog";
import { addEcommerceSlot, MAX_ECOMMERCE_OUTPUTS, removeEcommerceSlot, resizeEcommerceSlots, resolveEcommerceSlotSize, updateEcommerceSlot, type EcommerceOutput } from "./ecommerce-model";
import { ecommerceOutputUrl, ecommerceSourceUrl } from "./ecommerce-media";
import { EcommerceExamples } from "./ecommerce-examples";
import { EcommerceLocalControls, EcommerceRoiCalculator } from "./ecommerce-utilities";
import { useEcommerceWorkspace, type EcommerceWorkspace } from "./use-ecommerce-workspace";
import { MeiyeControls, MeiyeGuidance } from "./meiye-controls";
import "./ecommerce-welcome.css";
import "./ecommerce.css";
import { shouldShowEcommerceWelcome } from "./ecommerce-welcome";

const RATIOS = ["1:1", "3:4", "4:3", "9:16", "16:9", "2:3", "3:2"];
const RESOLUTIONS = ["1K", "2K", "4K"];
const option = (value: string) => ({ value, label: value });
const archetypeLabels = {
    "multi-slot-image": "整组创作",
    "single-image-edit": "商品图片编辑",
    "model-tryon": "模特与商品",
    "ecommerce-video": "商品视频",
    "text-and-listing": "小影分析与文案",
    "local-utility": "本地工具",
    "one-sentence-agent": "小影策划",
};

export function DesignEcommerceModule() {
    const { categorySlug, toolSlug } = useParams();
    const location = useLocation();
    const tool = resolveEcommerceRoute(categorySlug, toolSlug);
    const [welcomeOpen, setWelcomeOpen] = useState(() => shouldShowEcommerceWelcome({ pathname: location.pathname, categorySlug, toolSlug, search: location.search, hash: location.hash }));
    useEffect(() => {
        setWelcomeOpen(shouldShowEcommerceWelcome({ pathname: location.pathname, categorySlug, toolSlug, search: location.search, hash: location.hash }));
    }, [categorySlug, toolSlug, location.pathname, location.search, location.hash]);
    if (!tool)
        return (
            <div className="design-ecommerce decom-unavailable">
                <EmptyState icon={Package} title="没有找到这个电商工具" description="从完整场景目录选择一个工具继续创作。" action={<Link to="/plugins/design/ecommerce">返回电商视觉</Link>} />
            </div>
        );
    // A route owns its operation and document. Remounting prevents late tasks from
    // writing into a different tool after a user confirms navigation.
    return (
        <>
            <EcommerceWorkbench key={tool.id} tool={tool} />
            <EcommerceWelcomeDialog open={welcomeOpen} onClose={() => setWelcomeOpen(false)} />
        </>
    );
}

function EcommerceWelcomeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    return (
        <AppModal open={open} title="电商创作助手" centered width={540} onCancel={onClose} footer={null} className="decom-welcome-modal">
            <div className="decom-welcome">
                <div className="decom-welcome-owl" aria-hidden="true">
                    <img src="/doll/owl/mascot-idle.webp" alt="" draggable={false} />
                    <AgentAvatarVideo src="/doll/owl/idle.mp4" className="decom-welcome-owl-video" />
                </div>
                <div className="decom-welcome-copy">
                    <h2>你好，我是小影</h2>
                    <p>告诉我商品和想要的效果，我会先帮你梳理电商创作方案，再由你确认下一步。</p>
                </div>
                <div className="decom-welcome-actions">
                    <Button onClick={onClose}>先看看工作台</Button>
                    <Button type="primary" onClick={() => { onClose(); useGlobalAgentStore.getState().openAgent(); }}>开始对话</Button>
                </div>
            </div>
        </AppModal>
    );
}

function EcommerceWorkbench({ tool }: { tool: EcommerceTool }) {
    const workspace = useEcommerceWorkspace(tool);
    const config = useEffectiveConfig();
    const filterModel = useCallback((model: string) => workspace.models.includes(model), [workspace.models]);
    const location = useLocation();
    const navigate = useNavigate();
    const [query, setQuery] = useState("");
    const [onlyFavorites, setOnlyFavorites] = useState(false);
    const [collapsed, setCollapsed] = useState(false);
    const [openCategories, setOpenCategories] = useState<string[]>([tool.categorySlug]);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<DesignDocumentSummary | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [stageTab, setStageTab] = useState<"results" | "examples">("results");
    const [mobilePane, setMobilePane] = useState<"settings" | "results">("settings");
    const [comparison, setComparison] = useState<EcommerceOutput>();
    const historyRestored = useRef(false);
    const blocker = useBlocker(({ currentLocation, nextLocation }) => workspace.busy && currentLocation.pathname !== nextLocation.pathname && !workspace.isHistoryNavigation(nextLocation));
    const categories = useMemo(() => searchEcommerceCatalog(query, onlyFavorites ? workspace.favorites : undefined), [query, onlyFavorites, workspace.favorites]);
    const favoriteTools = ECOMMERCE_STUDIO_TOOLS.filter((entry) => workspace.favorites.includes(entry.id));
    const completed = workspace.outputs.filter((output) => output.status === "completed");
    const isRoi = tool.name === "ROI计算器";

    useEffect(() => {
        const state = location.state as { ecommerceHistoryId?: string } | null;
        if (!historyRestored.current && state?.ecommerceHistoryId) {
            historyRestored.current = true;
            void workspace.restoreHistory(state.ecommerceHistoryId);
            navigate(location.pathname, { replace: true, state: null });
        }
    }, []);
    useEffect(() => {
        const beforeUnload = (event: BeforeUnloadEvent) => {
            if (workspace.busy) {
                event.preventDefault();
                event.returnValue = "";
            }
        };
        window.addEventListener("beforeunload", beforeUnload);
        return () => window.removeEventListener("beforeunload", beforeUnload);
    }, [workspace.busy]);
    useEffect(() => {
        if (workspace.outputs.length || workspace.analysis || workspace.approval) {
            setStageTab("results");
            setMobilePane("results");
        }
    }, [workspace.outputs.length, workspace.analysis, workspace.approval]);
    useEffect(() => {
        if (comparison && !workspace.outputs.some((output) => output.id === comparison.id)) setComparison(undefined);
    }, [workspace.outputs, comparison]);

    const selectTool = (entry: EcommerceTool) => navigate(ecommerceToolPath(entry));
    const openHistory = () => {
        setHistoryOpen(true);
        void workspace.refreshHistory();
    };
    const changeCategory = (slug: string) => setOpenCategories((current) => (current.includes(slug) ? current.filter((entry) => entry !== slug) : [...current, slug]));
    const toolButton = (entry: EcommerceTool, favorite = false) => (
        <button type="button" key={entry.id} className={`decom-tool-link${entry.id === tool.id ? " is-active" : ""}`} aria-current={entry.id === tool.id ? "page" : undefined} onClick={() => selectTool(entry)}>
            <span>
                {favorite ? <Star size={12} aria-hidden /> : null}
                {entry.name}
            </span>
            {entry.isLearning ? <BookOpen size={12} aria-label="学习入口" /> : null}
        </button>
    );

    return (
        <div className={`design-ecommerce${collapsed ? " is-rail-collapsed" : ""}`}>
            <StudioSideRail title="电商视觉" collapsed={collapsed} onCollapsedChange={setCollapsed} className="decom-rail">
                <Link to="/plugins/design/ecommerce/workbench" className="decom-meiye-entry">
                    <Workflow size={17} aria-hidden />
                    <span>
                        <strong>梅野电商工作台</strong>
                        <small>画布 · 图片 · 视频 · 详情套餐</small>
                    </span>
                    <ArrowRight size={14} aria-hidden />
                </Link>
                <div className="decom-rail-section-label">创作</div>
                <div className="decom-rail-search">
                    <Input aria-label="搜索功能" placeholder="搜索功能" prefix={<Search size={14} aria-hidden />} allowClear value={query} onChange={(event) => setQuery(event.target.value)} />
                    <button type="button" className={`decom-favorites-filter${onlyFavorites ? " is-active" : ""}`} aria-pressed={onlyFavorites} onClick={() => setOnlyFavorites(!onlyFavorites)}>
                        <Star size={13} aria-hidden />
                        收藏 <span>{workspace.favorites.length}</span>
                    </button>
                </div>
                <nav className="decom-catalog" aria-label="电商场景目录">
                    {favoriteTools.length > 0 && !query && !onlyFavorites && (
                        <section className="decom-favorites-pinned">
                            <h3>收藏置顶</h3>
                            {favoriteTools.map((entry) => toolButton(entry, true))}
                        </section>
                    )}
                    <div className="decom-catalog-caption">{query ? `找到 ${categories.reduce((sum, category) => sum + category.tools.length, 0)} 个入口` : "206 个创作场景 · 13 个梅野工作流"}</div>
                    {categories.map((category) => {
                        const open = Boolean(query) || onlyFavorites || openCategories.includes(category.slug);
                        return (
                            <section key={category.id} className="decom-category">
                                <button type="button" className="decom-category-heading" onClick={() => changeCategory(category.slug)} aria-expanded={open}>
                                    <span>
                                        {open ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
                                        {category.name}
                                    </span>
                                    <small>{category.tools.length}</small>
                                </button>
                                {open && <div className="decom-category-tools">{category.tools.map((entry) => toolButton(entry))}</div>}
                            </section>
                        );
                    })}
                    {!categories.length && <p className="decom-search-empty">没有匹配的工具。试试「套图」「视频」或「改尺寸」。</p>}
                </nav>
                <div className="decom-rail-bottom">
                    <button type="button" onClick={openHistory}>
                        <Clock3 size={14} aria-hidden />
                        生成记录 <ChevronRight size={13} aria-hidden />
                    </button>
                </div>
            </StudioSideRail>

            <div className="decom-shell-body">
                <header className="decom-topbar">
                    <nav aria-label="面包屑">
                        <Package size={15} aria-hidden />
                        <span>电商视觉</span>
                        <ChevronRight size={12} aria-hidden />
                        <span>{tool.categoryName}</span>
                        <ChevronRight size={12} aria-hidden />
                        <strong>{tool.name}</strong>
                    </nav>
                    <Link to="/plugins/design/ecommerce/workbench" className="decom-topbar-history decom-topbar-workbench">
                        <Workflow size={14} aria-hidden />
                        <span>梅野工作台</span>
                    </Link>
                    <button type="button" className="decom-topbar-history" onClick={openHistory}>
                        <Clock3 size={14} aria-hidden />
                        <span>生成记录</span>
                    </button>
                </header>

                <div className="decom-mobile-tabs">
                    <SegmentedControl
                        block
                        value={mobilePane}
                        onChange={setMobilePane}
                        ariaLabel="电商工作台视图"
                        options={[
                            { value: "settings", label: "参数设置", icon: <SlidersHorizontal size={14} /> },
                            { value: "results", label: "创作结果", icon: <Images size={14} /> },
                        ]}
                    />
                </div>

                <div className="decom-workspace-cards">
                    <section className={`decom-form-panel${mobilePane === "settings" ? " is-mobile-active" : ""}`} aria-label={`${tool.name}参数`}>
                        <header className="decom-form-heading">
                            <div className="decom-title-row">
                                <div className="decom-title-left">
                                    <Tooltip title={workspace.favorites.includes(tool.id) ? "取消收藏" : "收藏工具"}>
                                        <IconButton
                                            icon={Star}
                                            size="sm"
                                            aria-label={workspace.favorites.includes(tool.id) ? "取消收藏当前工具" : "收藏当前工具"}
                                            aria-pressed={workspace.favorites.includes(tool.id)}
                                            disabled={!workspace.favoritesLoaded}
                                            className={workspace.favorites.includes(tool.id) ? "is-favorite" : ""}
                                            onClick={() => workspace.toggleFavorite(tool.id)}
                                        />
                                    </Tooltip>
                                    <h1>{tool.name}</h1>
                                </div>
                                <button
                                    type="button"
                                    className="decom-new-task"
                                    disabled={workspace.busy}
                                    onClick={() => {
                                        workspace.clearTask();
                                        setStageTab("results");
                                    }}
                                >
                                    <Plus size={13} aria-hidden />
                                    新建任务
                                </button>
                            </div>
                        </header>
                        <div className="decom-form-scroll">
                            <div className="decom-archetype">
                                <span>{archetypeLabels[tool.archetype]}</span>
                                {workspace.documentId && (
                                    <span>
                                        <Check size={12} aria-hidden />
                                        已保存批次
                                    </span>
                                )}
                            </div>
                            {isRoi ? (
                                <div className="decom-roi-intro">
                                    <CalculatorIntro />
                                    <p>在右侧输入经营数据，结果实时更新。计算在浏览器本地完成。</p>
                                    <p className="decom-muted">订单成本包含商品、平台费、广告与固定支出；退货率单独列出。</p>
                                </div>
                            ) : tool.meiyeFunction ? (
                                <MeiyeControls workspace={workspace} />
                            ) : (
                                <EcommerceToolForm workspace={workspace} />
                            )}
                            {workspace.error && (
                                <div className="decom-feedback is-error" role="alert">
                                    <CircleAlert size={16} aria-hidden />
                                    <span>{workspace.error}</span>
                                </div>
                            )}
                            {workspace.saveError && (
                                <div className="decom-feedback is-warning" role="alert">
                                    <CircleAlert size={16} aria-hidden />
                                    <span>{workspace.saveError}</span>
                                </div>
                            )}
                            {workspace.backgroundSaving && (
                                <p className="decom-feedback" role="status">
                                    <LoaderCircle size={15} className="decom-spinning" aria-hidden />
                                    <span>本地结果已就绪，正在后台保存生成记录。可直接下载、导出或存入资产库。</span>
                                </p>
                            )}
                            {workspace.backgroundSaveError && (
                                <div className="decom-feedback is-warning" role="alert">
                                    <CircleAlert size={16} aria-hidden />
                                    <span>{workspace.backgroundSaveError}</span>
                                </div>
                            )}
                            {workspace.notice && (
                                <p className="decom-feedback" role="status">
                                    <Check size={15} aria-hidden />
                                    <span>{workspace.notice}</span>
                                </p>
                            )}
                            {workspace.historyError && !workspace.favoritesLoaded && (
                                <div className="decom-feedback is-warning">
                                    <span>收藏与历史加载失败：{workspace.historyError}</span>
                                    <button type="button" onClick={() => void workspace.refreshHistory()}>
                                        重新加载
                                    </button>
                                </div>
                            )}
                        </div>
                        {!isRoi && (
                            <footer className="decom-submit">
                                {tool.archetype !== "local-utility" && tool.archetype !== "text-and-listing" && (
                                    <fieldset className="decom-model-control" disabled={workspace.busy || !workspace.models.length}>
                                        <legend>系统{tool.archetype === "ecommerce-video" ? "视频" : "图片"}模型</legend>
                                        <ModelPicker
                                            config={config}
                                            value={workspace.model}
                                            onChange={workspace.setModel}
                                            capability={tool.archetype === "ecommerce-video" ? "video" : "image"}
                                            modelFilter={filterModel}
                                            fullWidth
                                            showSelectedPrice={false}
                                            showOptionPrices={false}
                                            showConfiguredModelName
                                            placeholder="请先配置系统模型"
                                            popoverClassName="mona-model-picker-popover"
                                        />
                                    </fieldset>
                                )}
                                <div className="decom-submit-summary">
                                    <span>
                                        {workspace.progress ||
                                            (tool.archetype === "local-utility"
                                                ? "浏览器本地处理"
                                                : tool.archetype === "text-and-listing"
                                                  ? "由小影完成分析"
                                                  : tool.archetype === "one-sentence-agent" && !workspace.planned
                                                    ? "先策划，再确认生成"
                                                    : `${workspace.outputCount} 个结果 · ${workspace.ratio === "auto" ? "原图比例" : workspace.ratio} · ${workspace.resolution}`)}
                                    </span>
                                    <span>{workspace.busy && <LoaderCircle size={13} className="decom-spinning" aria-hidden />}</span>
                                </div>
                                {workspace.busy ? (
                                    <Button block onClick={workspace.cancel} icon={<Square size={14} />}>
                                        停止当前操作
                                    </Button>
                                ) : (
                                    <Button
                                        type="primary"
                                        block
                                        size="large"
                                        className="decom-primary-cta"
                                        icon={tool.archetype === "local-utility" ? <Images size={16} /> : <Sparkles size={16} />}
                                        onClick={() => void workspace.primary()}
                                        disabled={
                                            tool.archetype === "text-and-listing"
                                                ? !workspace.capabilities.available.text
                                                : tool.archetype === "local-utility"
                                                  ? !workspace.product
                                                  : tool.archetype === "one-sentence-agent" && !workspace.planned
                                                    ? !workspace.capabilities.available.text
                                                    : !workspace.models.length
                                        }
                                    >
                                        {tool.archetype === "local-utility"
                                            ? "开始本地处理"
                                            : tool.archetype === "text-and-listing"
                                              ? tool.isLearning
                                                  ? "小影讲解"
                                                  : "小影分析与创作"
                                              : tool.archetype === "one-sentence-agent" && !workspace.planned
                                                ? "小影规划出图方案"
                                                : `开始生成 ${workspace.outputCount}`}
                                    </Button>
                                )}
                            </footer>
                        )}
                    </section>

                    <section className={`decom-stage${mobilePane === "results" ? " is-mobile-active" : ""}`} aria-label="电商创作结果">
                        {isRoi ? (
                            <div className="decom-stage-scroll">
                                <EcommerceRoiCalculator />
                            </div>
                        ) : (
                            <>
                                <div className="decom-stage-toolbar">
                                    <div className="decom-underline-tabs" role="tablist" aria-label="结果与案例">
                                        <button type="button" role="tab" aria-selected={stageTab === "results"} className={stageTab === "results" ? "is-active" : ""} onClick={() => setStageTab("results")}>
                                            <Images size={14} aria-hidden />
                                            <span>创作结果</span>
                                        </button>
                                        <button type="button" role="tab" aria-selected={stageTab === "examples"} className={stageTab === "examples" ? "is-active" : ""} onClick={() => setStageTab("examples")}>
                                            <BookOpen size={14} aria-hidden />
                                            <span>案例展示</span>
                                        </button>
                                    </div>
                                    <div className="decom-stage-actions">
                                        {completed.length > 0 && (
                                            <Button size="small" disabled={workspace.busy} icon={<FileArchive size={14} />} onClick={() => void workspace.downloadZip()}>
                                                ZIP 打包导出 ({completed.length})
                                            </Button>
                                        )}
                                        {workspace.outputs.length > 0 && (
                                            <span className="decom-muted">
                                                {completed.length} / {workspace.outputs.length} 已完成
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <div className="decom-stage-scroll">
                                    {tool.meiyeFunction && (stageTab === "examples" || (!workspace.outputs.length && !workspace.analysis && !workspace.approval)) ? (
                                        <MeiyeGuidance workspace={workspace} />
                                    ) : stageTab === "examples" ? (
                                        <EcommerceExamples tool={tool} busy={workspace.busy} onUse={() => void workspace.useExample()} />
                                    ) : (
                                        <>
                                            {workspace.approval && (
                                                <section className="decom-agent-approval" role="status">
                                                    <Sparkles size={20} aria-hidden />
                                                    <h2>{workspace.approval.result.approval?.preview?.title || "小影操作需要确认"}</h2>
                                                    <p>{workspace.approval.result.approval?.preview?.description || "请核对小影即将执行的操作。"}</p>
                                                    <pre>{JSON.stringify(workspace.approval.result.approval?.preview?.items || workspace.approval.result.approval?.call, null, 2)}</pre>
                                                    <div>
                                                        <Button disabled={workspace.busy} onClick={() => void workspace.decideApproval("reject")}>
                                                            拒绝
                                                        </Button>
                                                        <Button type="primary" disabled={workspace.busy} onClick={() => void workspace.decideApproval("approve")}>
                                                            确认并继续
                                                        </Button>
                                                    </div>
                                                </section>
                                            )}
                                            {workspace.analysis && (
                                                <section className="decom-analysis">
                                                    <header>
                                                        <div>
                                                            <Sparkles size={17} aria-hidden />
                                                            <h2>小影创作稿</h2>
                                                        </div>
                                                        <Button size="small" onClick={() => void workspace.copyAnalysis()}>
                                                            复制文案
                                                        </Button>
                                                    </header>
                                                    <div className="decom-analysis-body">{workspace.analysis}</div>
                                                    <p className="decom-muted">根据商品信息与图片分析，请核对规格、功效与平台要求后使用。</p>
                                                </section>
                                            )}
                                            {workspace.outputs.length > 0 && (
                                                <div className="decom-results-grid">
                                                    {workspace.outputs.map((output, index) => (
                                                        <EcommerceResultCard key={output.id} output={output} index={index} workspace={workspace} onCompare={() => setComparison(output)} />
                                                    ))}
                                                </div>
                                            )}
                                            {!workspace.outputs.length && !workspace.analysis && !workspace.approval && <EcommerceExamples tool={tool} busy={workspace.busy} onUse={() => void workspace.useExample()} intro />}
                                        </>
                                    )}
                                </div>
                            </>
                        )}
                    </section>
                </div>
            </div>

            <AppDrawer title="电商生成记录" open={historyOpen} onClose={() => setHistoryOpen(false)} size={460} rootClassName="mona-dark-drawer">
                <div className="decom-history">
                    <div className="decom-history-toolbar">
                        <p>恢复用途、商品参考与生成结果。</p>
                        <Button size="small" onClick={() => void workspace.refreshHistory()} loading={workspace.historyLoading}>
                            刷新
                        </Button>
                    </div>
                    {workspace.historyError && (
                        <p role="alert" className="decom-feedback is-error">
                            {workspace.historyError}
                        </p>
                    )}
                    {!workspace.historyLoading && !workspace.history.length && <EmptyState icon={Clock3} title="还没有生成记录" description="完成小影分析或生成任务后，批次会保存在这里。" />}
                    {workspace.history.map((record) => (
                        <div key={record.id} className="decom-history-row" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <button
                                type="button"
                                className="decom-history-record"
                                style={{ flex: 1 }}
                                disabled={workspace.busy}
                                onClick={() => {
                                    setHistoryOpen(false);
                                    void workspace.restoreHistory(record.id);
                                }}
                            >
                                <span>
                                    <strong>{record.title}</strong>
                                    <small>{new Date(record.updatedAt).toLocaleString("zh-CN")}</small>
                                </span>
                                <ChevronRight size={16} aria-hidden />
                            </button>
                            <button
                                type="button"
                                className="decom-history-delete"
                                aria-label={`删除生成记录 ${record.title}`}
                                title="删除记录"
                                disabled={workspace.busy || deleting}
                                onClick={() => setDeleteTarget(record)}
                                style={{
                                    flexShrink: 0,
                                    width: 32,
                                    height: 32,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    borderRadius: 8,
                                    border: "1px solid rgba(255,255,255,0.08)",
                                    background: "transparent",
                                    color: "#a1a1aa",
                                    cursor: "pointer",
                                }}
                            >
                                <Trash2 size={14} />
                            </button>
                        </div>
                    ))}
                </div>
            </AppDrawer>
            <AppModal title="原图与创作结果" open={Boolean(comparison)} onCancel={() => setComparison(undefined)} footer={null} width={1000}>
                <div className="decom-compare">
                    {comparison?.sources?.length ? (
                        comparison.sources.map((source, index) => (
                            <figure key={source.id}>
                                <figcaption>
                                    本次原图{comparison.sources!.length > 1 ? ` ${index + 1}` : ""} · {source.name}
                                </figcaption>
                                <img src={ecommerceSourceUrl(source)} alt={`本次原图：${source.name}`} />
                            </figure>
                        ))
                    ) : (
                        <p className="decom-muted">这条旧记录没有保存对应原图，仍可查看与导出结果。</p>
                    )}
                    <figure>
                        <figcaption>{comparison?.name}</figcaption>
                        {comparison?.kind === "video" ? <video src={ecommerceOutputUrl(comparison)} controls /> : comparison && <img src={ecommerceOutputUrl(comparison)} alt={comparison.name} />}
                    </figure>
                </div>
            </AppModal>
            <AppModal
                open={Boolean(deleteTarget)}
                title="删除电商生成记录？"
                onCancel={() => !deleting && setDeleteTarget(null)}
                footer={
                    <>
                        <Button disabled={deleting} onClick={() => setDeleteTarget(null)}>
                            取消
                        </Button>
                        <Button
                            danger
                            type="primary"
                            loading={deleting}
                            onClick={async () => {
                                if (!deleteTarget) return;
                                setDeleting(true);
                                try {
                                    await workspace.deleteHistory(deleteTarget.id);
                                    setDeleteTarget(null);
                                } catch (cause) {
                                    /* error shown */
                                } finally {
                                    setDeleting(false);
                                }
                            }}
                        >
                            删除
                        </Button>
                    </>
                }
            >
                <p>删除「{deleteTarget?.title || "未命名记录"}」后无法恢复。</p>
            </AppModal>
            <AppModal
                title="停止操作并离开？"
                open={blocker.state === "blocked"}
                onCancel={() => blocker.state === "blocked" && blocker.reset()}
                onOk={() => {
                    workspace.cancel();
                    if (blocker.state === "blocked") blocker.proceed();
                }}
                okText="停止并离开"
                cancelText="继续当前操作"
            >
                <p>未提交的用途将停止排队。已提交任务会请求取消，实际状态可在任务中心查看。已完成并保存的批次仍可从生成记录恢复。</p>
            </AppModal>
        </div>
    );
}

function CalculatorIntro() {
    return (
        <div className="decom-roi-intro-icon">
            <SlidersHorizontal size={30} aria-hidden />
            <h2>经营投入，一目了然</h2>
        </div>
    );
}

function EcommerceToolForm({ workspace: w }: { workspace: EcommerceWorkspace }) {
    const { tool } = w;
    const productInput = useRef<HTMLInputElement>(null);
    const referenceInput = useRef<HTMLInputElement>(null);
    const videoInput = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const [outputOptions, setOutputOptions] = useState(false);
    const [perSlot, setPerSlot] = useState(false);
    const isLocal = tool.archetype === "local-utility";
    const isText = tool.archetype === "text-and-listing";
    const isAgent = tool.archetype === "one-sentence-agent";
    const isVideo = tool.archetype === "ecommerce-video";
    const showSlots = tool.archetype === "multi-slot-image" || (isAgent && w.planned);
    const setSlot = (id: string, patch: Parameters<typeof updateEcommerceSlot>[2]) => w.setSlots((slots) => updateEcommerceSlot(slots, id, patch));
    const drop = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        setDragging(false);
        if (!w.busy) void w.importFiles(Array.from(event.dataTransfer.files));
    };
    const changeFile = (input: HTMLInputElement, asReference = false) => {
        const files = Array.from(input.files || []);
        input.value = "";
        if (files.length) void w.importFiles(files, asReference);
    };

    return (
        <fieldset className="decom-fields" disabled={w.busy}>
            <input type="file" ref={productInput} hidden accept="image/png,image/jpeg,image/webp" multiple={isLocal} onChange={(event) => changeFile(event.currentTarget)} />
            <input type="file" ref={referenceInput} hidden accept="image/png,image/jpeg,image/webp" multiple onChange={(event) => changeFile(event.currentTarget, true)} />
            <input
                type="file"
                ref={videoInput}
                hidden
                accept="video/mp4,video/webm"
                onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) void w.importVideo(file);
                }}
            />
            {!isLocal && <CapabilityBanner capability={isText || (isAgent && !w.planned) ? "text" : isVideo ? "video" : "image"} compact />}
            <section className="decom-form-section">
                <div className="decom-section-label">
                    <h2>{tool.isLearning ? "参考图片（可选）" : isLocal ? "待处理图片" : "商品图片"}</h2>
                    <span>{w.product ? "1 张商品主参考" : "PNG / JPEG / WebP"}</span>
                </div>
                <div
                    className={`decom-upload${dragging ? " is-dragging" : ""}${w.product ? " has-image" : ""}`}
                    onDragOver={(event) => {
                        event.preventDefault();
                        if (!w.busy) setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={drop}
                >
                    {w.product ? (
                        <>
                            <img src={w.product.dataUrl} alt={w.product.name} />
                            <div className="decom-upload-caption">
                                <span>{w.product.name}</span>
                                <small>
                                    {w.product.width} × {w.product.height}
                                </small>
                            </div>
                            <IconButton icon={X} size="sm" aria-label="移除商品图片" className="decom-upload-remove" onClick={w.removeProduct} disabled={w.busy} />
                        </>
                    ) : (
                        <button type="button" onClick={() => productInput.current?.click()} disabled={w.busy}>
                            <ImagePlus size={30} strokeWidth={1.4} aria-hidden />
                            <strong>点击上传或拖拽图片到这里</strong>
                            <span>商品外观与细节将作为创作依据</span>
                            <small>单张最大 20 MB · 1600 万像素</small>
                        </button>
                    )}
                </div>
                <div className="decom-upload-actions">
                    <button type="button" onClick={() => productInput.current?.click()} disabled={w.busy}>
                        <Upload size={13} aria-hidden />
                        本地上传
                    </button>
                    <button type="button" onClick={() => w.openAssets()} disabled={w.busy}>
                        <Images size={13} aria-hidden />
                        资产库
                    </button>
                    <button type="button" onClick={() => void w.useExample()} disabled={w.busy}>
                        试试示例 <ArrowRight size={12} aria-hidden />
                    </button>
                </div>
            </section>

            <section className="decom-form-section">
                <div className="decom-section-label">
                    <h2>{tool.archetype === "model-tryon" ? "模特 / 姿态参考" : isLocal ? "更多待处理图片" : "其他参考图片"}</h2>
                    <span>{w.references.length} / 12</span>
                </div>
                <div className="decom-reference-row">
                    {w.references.map((reference) => (
                        <div className="decom-reference" key={reference.id}>
                            <img src={reference.dataUrl} alt={reference.name} />
                            <IconButton icon={X} size="sm" aria-label={`移除${reference.name}`} onClick={() => w.removeReference(reference.id)} disabled={w.busy} />
                        </div>
                    ))}
                    {w.references.length < 12 && (
                        <button type="button" className="decom-reference-add" disabled={w.busy} onClick={() => referenceInput.current?.click()} aria-label="添加参考图片">
                            <Plus size={18} aria-hidden />
                        </button>
                    )}
                </div>
                <button type="button" className="decom-text-action" onClick={() => w.openAssets(true)} disabled={w.busy}>
                    从资产库选择参考图
                </button>
            </section>

            {tool.archetype === "model-tryon" && (
                <section className="decom-form-section">
                    <label>
                        <span>模特预设</span>
                        <Select
                            aria-label="模特预设"
                            value={w.modelPreset}
                            disabled={w.busy}
                            onChange={w.setModelPreset}
                            options={commerceModelCatalog.map((model) => ({ value: model.id, label: model.name }))}
                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                        />
                    </label>
                    <p className="decom-muted">{commerceModelCatalog.find((model) => model.id === w.modelPreset)?.description}。预设提供人物方向，上传模特参考图可控制具体形象。</p>
                    <label>
                        <span>姿势与场景</span>
                        <Input aria-label="姿势与场景" value={w.pose} onChange={(event) => w.setPose(event.target.value)} placeholder="例如：正面站姿，轻抬手臂展示袖口" />
                    </label>
                </section>
            )}
            {isVideo && (
                <section className="decom-form-section">
                    <label>
                        <span>参考视频（可选）</span>
                        {w.sourceVideo ? (
                            <div className="decom-video-reference">
                                <video src={w.sourceVideo.url} controls />
                                <div>
                                    <span>{w.sourceVideo.name}</span>
                                    <IconButton icon={X} size="sm" aria-label="移除参考视频" onClick={w.removeVideo} disabled={w.busy} />
                                </div>
                            </div>
                        ) : (
                            <Button icon={<Film size={14} />} disabled={w.busy} onClick={() => videoInput.current?.click()}>
                                上传参考视频 · MP4 / WebM
                            </Button>
                        )}
                    </label>
                    <p className="decom-muted">参考视频仅发送给支持该输入的系统视频通道。</p>
                </section>
            )}

            {isLocal ? (
                <EcommerceLocalControls toolName={tool.name} value={w.localOptions} onChange={w.setLocalOptions} />
            ) : (
                <>
                    <section className="decom-form-section">
                        <div className="decom-section-label">
                            <h2>{isAgent ? "一句话描述你的需求" : tool.isLearning ? "想了解的问题" : "商品卖点与创作要求"}</h2>
                            {!tool.isLearning && (
                                <button type="button" disabled={!w.product || w.busy || !w.capabilities.available.text} onClick={() => void w.askAgent("recognize")}>
                                    <Sparkles size={12} aria-hidden />
                                    小影识别卖点
                                </button>
                            )}
                        </div>
                        <Input.TextArea
                            aria-label="商品卖点与创作要求"
                            autoSize={{ minRows: isAgent ? 5 : 4, maxRows: 10 }}
                            maxLength={12000}
                            showCount
                            value={w.instruction}
                            onChange={(event) => w.setInstruction(event.target.value)}
                            placeholder={isAgent ? "为这款商品做一套自然生活方式图片，用于新品上架……" : isText ? "填写商品名称、已证实的特点、目标市场与输出要求……" : "描述商品特点、使用场景、风格与需要保留的细节……"}
                        />
                    </section>
                    {showSlots && (
                        <section className="decom-form-section">
                            <div className="decom-section-label">
                                <h2>
                                    用途槽位 <span>{w.slots.length}</span>
                                </h2>
                                <button type="button" disabled={!w.product || !w.instruction.trim() || w.busy || !w.capabilities.available.text} onClick={() => void w.askAgent("slots")}>
                                    <Sparkles size={12} aria-hidden />
                                    小影规划槽位
                                </button>
                            </div>
                            <div className="decom-slot-list">
                                {w.slots.map((slot, index) => (
                                    <div className="decom-slot" key={slot.id}>
                                        <div>
                                            <span className="decom-slot-number">{String(index + 1).padStart(2, "0")}</span>
                                            <Input aria-label={`用途 ${index + 1}`} value={slot.purpose} maxLength={80} onChange={(event) => setSlot(slot.id, { purpose: event.target.value })} />
                                            <IconButton icon={Trash2} size="sm" aria-label={`删除用途 ${index + 1}`} disabled={w.busy || w.slots.length === 1} onClick={() => w.setSlots((slots) => removeEcommerceSlot(slots, slot.id))} />
                                        </div>
                                        <Input.TextArea
                                            aria-label={`用途 ${index + 1}的补充提示词`}
                                            autoSize={{ minRows: 1, maxRows: 5 }}
                                            placeholder="此图的构图、场景或文字要求"
                                            value={slot.prompt}
                                            maxLength={6000}
                                            onChange={(event) => setSlot(slot.id, { prompt: event.target.value })}
                                        />
                                    </div>
                                ))}
                            </div>
                            <button type="button" className="decom-add-slot" disabled={w.busy || w.slots.length >= MAX_ECOMMERCE_OUTPUTS} onClick={() => w.setSlots((slots) => addEcommerceSlot(slots))}>
                                <Plus size={13} aria-hidden />
                                添加图片用途
                            </button>
                        </section>
                    )}
                    <section className="decom-form-section">
                        <label>
                            <span>{isText ? "输出语言" : "画面文字语言"}</span>
                            <Select
                                aria-label="输出语言"
                                showSearch
                                value={w.outputLanguage}
                                disabled={w.busy}
                                onChange={w.setOutputLanguage}
                                options={["中文", "英语", "日语", "韩语", "德语", "法语", "西班牙语", "意大利语", "葡萄牙语", "阿拉伯语", "印尼语"].map(option)}
                                classNames={{ popup: { root: "mona-dark-select-popup" } }}
                            />
                        </label>
                    </section>
                    {!isText && (
                        <>
                            <section className="decom-form-section">
                                <label>
                                    <span>创作类型</span>
                                    <div className="decom-creation-kind">
                                        {isVideo ? <Film size={16} aria-hidden /> : <Images size={16} aria-hidden />}
                                        <span>{isVideo ? "商品视频" : "参考商品创作"}</span>
                                        <small>系统通道</small>
                                    </div>
                                </label>
                                <label>
                                    <span>{isVideo ? "生成条数" : "生成张数"}</span>
                                    <InputNumber
                                        aria-label={isVideo ? "生成条数" : "生成张数"}
                                        min={1}
                                        max={MAX_ECOMMERCE_OUTPUTS}
                                        precision={0}
                                        step={1}
                                        value={w.slots.length}
                                        disabled={w.busy}
                                        onChange={(count) => {
                                            if (count !== null && Number.isInteger(count) && count >= 1 && count <= MAX_ECOMMERCE_OUTPUTS) w.setSlots((current) => resizeEcommerceSlots(current, count, tool));
                                        }}
                                    />
                                </label>
                                <p className="decom-muted">
                                    每批 1–{MAX_ECOMMERCE_OUTPUTS} {isVideo ? "条视频" : "张图片"}，每{isVideo ? "条" : "张"}分别提交系统任务，最多同时处理 3 个。{showSlots ? "数量与用途槽位同步。" : "可在下方逐张调整比例。"}
                                </p>
                                <div className="decom-form-row">
                                    <label>
                                        <span>全局比例</span>
                                        <Select aria-label="全局比例" value={w.ratio} disabled={w.busy} onChange={w.setRatio} options={RATIOS.map(option)} classNames={{ popup: { root: "mona-dark-select-popup" } }} />
                                    </label>
                                    <label>
                                        <span>{isVideo ? "视频时长" : "分辨率"}</span>
                                        <Select
                                            aria-label={isVideo ? "视频时长" : "分辨率"}
                                            value={isVideo ? w.videoSeconds : w.resolution}
                                            disabled={w.busy}
                                            onChange={isVideo ? w.setVideoSeconds : w.setResolution}
                                            options={isVideo ? ["4", "5", "6", "8", "10", "12"].map((value) => ({ value, label: `${value} 秒` })) : RESOLUTIONS.map(option)}
                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                        />
                                    </label>
                                </div>
                                <p className="decom-muted">参数由系统通道适配；具体支持范围以当前模型的执行结果为准。</p>
                            </section>
                            <section className="decom-form-section decom-output-options">
                                <button type="button" className="decom-disclosure" onClick={() => setOutputOptions(!outputOptions)} aria-expanded={outputOptions}>
                                    <span>图像输出选项</span>
                                    <ChevronDown size={14} className={outputOptions ? "is-open" : ""} aria-hidden />
                                </button>
                                {outputOptions && (
                                    <div className="decom-options-body">
                                        <label>
                                            <span>背景倾向</span>
                                            <Input aria-label="背景倾向" value={w.background} onChange={(event) => w.setBackground(event.target.value)} placeholder="例如：暖色家居、纯白摄影棚" />
                                        </label>
                                        <label>
                                            <span>画面要求</span>
                                            <Input aria-label="画面要求" value={w.quality} onChange={(event) => w.setQuality(event.target.value)} placeholder="商品细节、自然光影、文字清晰" />
                                        </label>
                                    </div>
                                )}
                            </section>
                            <section className="decom-form-section">
                                <button type="button" className="decom-disclosure" onClick={() => setPerSlot(!perSlot)} aria-expanded={perSlot}>
                                    <span>逐张尺寸与比例 ({w.slots.length})</span>
                                    <ChevronDown size={14} className={perSlot ? "is-open" : ""} aria-hidden />
                                </button>
                                {perSlot && (
                                    <div className="decom-per-slot">
                                        {w.slots.map((slot, index) => {
                                            let dimensions = "比例无效";
                                            try {
                                                const size = resolveEcommerceSlotSize(slot, { ratio: w.ratio, resolution: w.resolution });
                                                dimensions = `${size.width} × ${size.height}`;
                                            } catch {
                                                /* The request parser reports the invalid plan before submission. */
                                            }
                                            return (
                                                <div key={slot.id}>
                                                    <strong>
                                                        {index + 1}. {slot.purpose}
                                                    </strong>
                                                    <div className="decom-form-row">
                                                        <Select
                                                            aria-label={`用途 ${index + 1}比例覆盖`}
                                                            value={slot.ratio || ""}
                                                            disabled={w.busy}
                                                            onChange={(ratio) => setSlot(slot.id, { ratio: ratio || undefined })}
                                                            options={[{ value: "", label: "沿用全局比例" }, ...RATIOS.map(option)]}
                                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                                        />
                                                        <Select
                                                            aria-label={`用途 ${index + 1}分辨率覆盖`}
                                                            value={slot.resolution || ""}
                                                            disabled={w.busy}
                                                            onChange={(resolution) => setSlot(slot.id, { resolution: resolution || undefined })}
                                                            options={[{ value: "", label: "沿用全局分辨率" }, ...RESOLUTIONS.map(option)]}
                                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                                        />
                                                    </div>
                                                    <small className="decom-muted">{dimensions} · 以模型原生输出为准</small>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </section>
                        </>
                    )}
                </>
            )}
        </fieldset>
    );
}

function EcommerceResultCard({ output, index, workspace: w, onCompare }: { output: EcommerceOutput; index: number; workspace: EcommerceWorkspace; onCompare: () => void }) {
    const ready = output.status === "completed";
    const isLocal = w.tool.archetype === "local-utility";
    const status = { queued: "排队中", running: "正在创作", completed: "已完成", error: "生成失败", cancelled: "已停止" }[output.status];
    const sendTargets =
        output.kind === "image"
            ? [
                  { target: "art" as const, label: "创意画板", icon: Palette },
                  { target: "enhance" as const, label: "高清增强", icon: WandSparkles },
                  { target: "layers" as const, label: "图片分层", icon: Layers3 },
                  { target: "suite/color" as const, label: "专业调色", icon: SlidersHorizontal },
              ]
            : [{ target: "tv" as const, label: "短剧工坊", icon: Film }];
    return (
        <article className={`decom-result-card is-${output.status}`}>
            <header>
                <div>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <strong>{output.name}</strong>
                </div>
                <small>{status}</small>
            </header>
            <div className="decom-result-media">
                {ready ? (
                    output.kind === "video" ? (
                        <video src={ecommerceOutputUrl(output)} controls preload="metadata" />
                    ) : (
                        <button type="button" onClick={onCompare} aria-label={`放大${output.name}`}>
                            <img src={ecommerceOutputUrl(output)} alt={output.name} loading="lazy" />
                            <span>
                                <Maximize2 size={15} aria-hidden />
                                查看大图 / 原图对比
                            </span>
                        </button>
                    )
                ) : (
                    <div className="decom-result-pending">
                        {output.status === "running" || output.status === "queued" ? <LoaderCircle size={25} className="decom-spinning" aria-hidden /> : <CircleAlert size={25} aria-hidden />}
                        <strong>{status}</strong>
                        {output.error && <p role="alert">{output.error}</p>}
                        {output.taskId && <small>任务 {output.taskId.slice(-8)}</small>}
                    </div>
                )}
            </div>
            <div className="decom-result-meta">
                <span>{output.width && output.height ? `${output.width} × ${output.height}` : output.ratio}</span>
                <span>{output.kind === "video" ? "商品视频" : output.resolution}</span>
            </div>
            <div className="decom-result-actions">
                {ready && (
                    <>
                        <Tooltip title="下载原文件">
                            <IconButton icon={ArrowDownToLine} size="sm" disabled={w.busy} aria-label={`下载${output.name}`} onClick={() => void w.download(output)} />
                        </Tooltip>
                        <Tooltip title="存入资产库">
                            <IconButton icon={output.assetId ? Check : Images} size="sm" disabled={w.busy} aria-label={`保存${output.name}到资产库`} onClick={() => void w.saveAsset(output)} />
                        </Tooltip>
                        {output.kind === "video" && (
                            <Tooltip title="对比原图">
                                <IconButton icon={Maximize2} size="sm" disabled={w.busy} aria-label={`查看${output.name}与原图`} onClick={onCompare} />
                            </Tooltip>
                        )}
                    </>
                )}
                <Button size="small" type="text" disabled={w.busy} icon={<RefreshCw size={13} />} onClick={() => void (isLocal ? w.primary() : w.runBatch(output))}>
                    {isLocal ? "重新处理" : ready ? "单张重绘" : "重试"}
                </Button>
            </div>
            {ready && (
                <div className="decom-result-handoff">
                    {sendTargets.map(({ target, label, icon: Icon }) => (
                        <button type="button" key={target} disabled={w.busy} onClick={() => w.handoff(output, target)}>
                            <Icon size={12} aria-hidden />
                            {label}
                        </button>
                    ))}
                </div>
            )}
        </article>
    );
}
