import { App } from "antd";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
    ArrowUpRight,
    Check,
    ChevronDown,
    ChevronUp,
    Clapperboard,
    PanelLeftClose,
    PanelLeftOpen,
    Plus,
    RefreshCw,
    Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { useEcommerceVideo } from "@/pages/meiye-commerce/video/use-ecommerce-video";
import { useViralPlan } from "@/pages/meiye-commerce/video/use-viral-plan";
import { EcommerceVideoResults } from "@/pages/meiye-commerce/video/video-results";
import { useUserStore } from "@/stores/use-user-store";
import { DRAMA_COMMERCE_FORMAT, dramaExamples, dramaStyle } from "./script/drama-styles";
import { BRAIN_NAME } from "./script/script-brain";
import { ScriptComposer } from "./script/script-composer";
import { ScriptDrafts, useScriptDrafts } from "./script/script-drafts";
import { ScriptProgress } from "./script/script-progress";
import { applyStudioChoicePrompt, StudioTemplateGallery, useStudioCatalog } from "./script/script-studio-catalog";
import { SCRIPT_FORMAT_GROUPS, SCRIPT_FORMATS, scriptFormat, type ScriptFormat, type ScriptFormatId } from "./script-formats";
import { SCRIPT_FORMAT_COVERS } from "./shop-covers";
import "./shop-workbench-v2.css";

const FORMAT_KEY = "meiye.shop.script.format";

const LIVE_INSIGHTS = [
    {
        id: "hook-3s",
        label: "黄金3秒反常识钩子",
        metric: "前3秒留存 TOP",
        headline: "爆款趋势 01 · 黄金3秒反常识钩子（0.5s 音效急停 + 反直觉提问）",
        detail: "跳过冗长开场，首句用反常识结论或情绪冲突打断滑动，第 3 秒内必须亮出核心商品锚点与直观视觉对比。",
        prompt: "采用「黄金3秒反常识钩子」结构：0.5秒音效急停切入反直觉提问，前3秒直接亮出商品核心卖点特写，中段快速给出痛点对比验证，结尾自然引导点击下单。",
    },
    {
        id: "pain-contrast",
        label: "痛点实证·前后反差",
        metric: "完播率 +118%",
        headline: "爆款趋势 02 · 痛点实证与极限前后反差",
        detail: "用真实微距/物理动态对比替代空洞卖点口号，让观众一眼看见材质、性能或效果的显著跃升。",
        prompt: "采用「痛点实证·前后反差」结构：先用3秒还原用户最头疼的使用痛点，再通过一镜到底微距实测展示使用本商品后的惊艳前后反差，真实口播强化信任转化。",
    },
    {
        id: "peer-review",
        label: "平权听劝·闺蜜口播",
        metric: "高互动转化",
        headline: "爆款趋势 03 · 真实手持开箱与闺蜜听劝口播",
        detail: "以第一人称「实测避坑 / 听劝推荐」视角切入，搭配自然居家光影与近景细节展示，拉满评论区追问欲。",
        prompt: "采用「平权听劝·闺蜜口播」风格：自然居家光影手持开箱，第一人称真实分享使用感受与细节特写，语气真诚不硬广，结尾留出互动提问引导转化。",
    },
    {
        id: "story-prop",
        label: "剧情反转·道具破局",
        metric: "分享率翻倍",
        headline: "爆款趋势 04 · 轻剧情小反转 + 商品破局登场",
        detail: "用日常社交/职场小尴尬开场，商品作为关键破局道具在第 5 秒顺理成章登场，把带货拍成高完播微短剧。",
        prompt: "采用「剧情反转·道具破局」短剧带货结构：3秒抛出日常尴尬冲突，商品作为反转破局道具自然登场，特写镜头凸显高级质感与核心功能，结尾爽点收口。",
    },
] as const;

function readFormat(): ScriptFormatId {
    try {
        return scriptFormat(window.localStorage.getItem(FORMAT_KEY) || "free").id;
    } catch {
        return "free";
    }
}

function FormatTile({ format, size = 36 }: { format: ScriptFormat; size?: number }) {
    const cover = SCRIPT_FORMAT_COVERS[format.id];
    return (
        <span className="ss-format-tile" style={{ width: size, height: size }}>
            {cover ? <img src={cover} alt="" width={112} height={112} /> : null}
        </span>
    );
}

/** 剧本创作（1:1 对齐 meiyeai.cn/shop/script 新版布局：左折叠作品记录 + 顶部自由创作/灵犀中枢大框 + 下方创作模板与爆款风向）。 */
export default function ShopScript() {
    const { message } = App.useApp();
    const location = useLocation();
    const navigate = useNavigate();
    const reduced = useReducedMotion();
    const userId = useUserStore((state) => state.user?.id);
    const state = useEcommerceVideo({ draftNamespace: "script" });
    const p = useViralPlan(state, true);
    const [formatId, setFormatId] = useState<ScriptFormatId>(readFormat);
    const [composerKey, setComposerKey] = useState(0);
    const [switching, setSwitching] = useState(false);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [explorerTab, setExplorerTab] = useState<"templates" | "works">("templates");
    const [categoryGroup, setCategoryGroup] = useState<string>("全部");
    const [insightOpen, setInsightOpen] = useState(true);
    const [activeInsightId, setActiveInsightId] = useState<string>(LIVE_INSIGHTS[0].id);

    const drafts = useScriptDrafts(state.refreshProjects);
    const format = scriptFormat(p.options.format ?? formatId);
    const studioCatalog = useStudioCatalog(true);
    const isDramaCommerce = format.id === DRAMA_COMMERCE_FORMAT;
    const selectedDramaStyle = dramaStyle(p.options.dramaStyle);
    const examples = isDramaCommerce ? dramaExamples(p.options.dramaStyle) : format.examples.map((text) => ({ text, style: "" }));
    const exampleKey = `${format.id}:${p.options.dramaStyle || ""}`;
    const [exampleGroup, setExampleGroup] = useState({ key: "", page: 0 });
    const examplePage = exampleGroup.key === exampleKey ? exampleGroup.page : 0;
    const examplePageCount = Math.ceil(examples.length / 3);
    const visibleExamples = examples.slice(examplePage * 3, examplePage * 3 + 3);

    const mainRef = useRef<HTMLDivElement>(null);
    const textarea = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        if (state.feature !== "viral") state.setFeature("viral");
    }, [state.feature, state.setFeature]);

    useEffect(() => {
        try {
            window.localStorage.setItem(FORMAT_KEY, format.id);
        } catch {
            /* 忽略存储受限 */
        }
        if (p.hydrating || p.running) return;
        const id = format.id === "free" ? "" : format.id;
        if (p.options.format !== id || p.options.scene !== format.scene) p.patch({ format: id, scene: format.scene });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [format.id, p.hydrating, p.running, p.options.format, p.options.scene]);

    const activeDraft = p.project?.id;
    const stage = p.project?.stage;
    const directSession = p.options.mode === "direct";
    const directRunning = directSession && p.running;
    const directError = directSession ? p.project?.error || p.error : "";
    const directSubmitted = directSession && stage === "已提交视频";
    const { refetch } = drafts;
    useEffect(() => {
        if (activeDraft) void refetch();
    }, [activeDraft, stage, refetch]);

    const busy = switching || p.busy || p.hydrating || state.linkBusy || state.video?.uploading === true || state.images.some((image) => !image.resourceId && !image.error);

    const saveCurrent = async () => {
        if (p.running || !(p.project || p.options.supplement.trim() || p.options.dramaStyle || state.productName.trim() || p.images.length || p.voices.length || state.video)) return true;
        if (await p.run("draft")) return true;
        message.error("草稿保存失败，可以重试");
        return false;
    };

    const switchDraft = async (id?: string) => {
        if (busy || (id === activeDraft && id)) return false;
        setSwitching(true);
        try {
            if (!(await saveCurrent())) return false;
            if (id) {
                if (!(await p.openProject(id))) return false;
            } else {
                state.reset();
                p.resetDraft({ format: format.id === "free" ? "" : format.id, scene: format.scene, autoMatch: format.id !== "free" });
            }
            setComposerKey((value) => value + 1);
            void refetch();
            return true;
        } finally {
            setSwitching(false);
        }
    };

    const chooseFormat = (item: ScriptFormat) => {
        if (item.id === format.id) return;
        setFormatId(item.id);
        p.patch({
            format: item.id === "free" ? "" : item.id,
            dramaStyle: item.id === DRAMA_COMMERCE_FORMAT ? (state.video ? "reference" : "custom") : "",
            creativeBrief: undefined,
            conflictResolution: "",
            scene: item.scene,
            autoMatch: item.id !== "free",
            contentType: "智能匹配",
            filmingMethod: "智能匹配",
            videoStyle: "不限定",
        });
    };

    // 保留路由透传状态清理逻辑
    useEffect(() => {
        if (!location.state) return;
        navigate(location.pathname + location.search, { replace: true, state: null });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [location.key]);

    const groupTabs = useMemo(() => ["全部", ...SCRIPT_FORMAT_GROUPS.filter(Boolean)], []);
    const groupFormats = useMemo(
        () => (categoryGroup === "全部" ? [] : SCRIPT_FORMATS.filter((item) => item.group === categoryGroup)),
        [categoryGroup],
    );
    const activeInsight = LIVE_INSIGHTS.find((item) => item.id === activeInsightId) || LIVE_INSIGHTS[0];

    const applyInsightPrompt = () => {
        if (p.running) return;
        p.patch({ supplement: activeInsight.prompt });
        mainRef.current?.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
        window.setTimeout(() => textarea.current?.focus({ preventScroll: true }), 260);
        message.success(`已填入「${activeInsight.label}」脚本结构`);
    };

    if (!userId) return null;

    return (
        <div className="sw2-shell ss-script-page ms-scope">
            {/* 左侧可折叠作品记录栏 */}
            <aside className="sw2-sidebar" data-collapsed={sidebarCollapsed || undefined} aria-label="作品记录">
                <div className="sw2-sidebar-head">
                    <span className="sw2-sidebar-title">
                        作品记录
                        <span className="sw2-sidebar-badge">{state.projects.length}</span>
                    </span>
                    <button type="button" className="sw2-collapse-btn" onClick={() => setSidebarCollapsed(true)} aria-label="收起作品记录" title="收起作品记录">
                        <PanelLeftClose size={15} aria-hidden />
                    </button>
                </div>
                <div className="sw2-sidebar-body creation-scrollbar">
                    <EcommerceVideoResults state={state} emptyDescription="生成后的视频与配置会自动保存在这里" />
                </div>
            </aside>

            {/* 右侧主创作工作区 */}
            <main ref={mainRef} className="sw2-main creation-scrollbar">
                <div className="sw2-container">
                    <header className="sw2-header">
                        <div className="sw2-header-left">
                            {sidebarCollapsed ? (
                                <button type="button" className="sw2-collapse-btn" onClick={() => setSidebarCollapsed(false)} aria-label="展开作品记录" title="展开作品记录">
                                    <PanelLeftOpen size={15} aria-hidden />
                                </button>
                            ) : null}
                            <h1>视频创作</h1>
                        </div>
                        <div className="sw2-header-actions">
                            <ScriptDrafts
                                drafts={drafts}
                                current={activeDraft}
                                busy={busy || p.running}
                                onOpen={switchDraft}
                                onDelete={async (id) => {
                                    await p.removeProject(id);
                                    if (id === activeDraft) setComposerKey((value) => value + 1);
                                }}
                            />
                            <button type="button" className="sw2-new-btn" disabled={busy} onClick={() => void switchDraft()}>
                                <Plus size={14} aria-hidden />
                                新建
                            </button>
                        </div>
                    </header>

                    {/* 顶部大创作输入框（自由创作 / 灵犀中枢 一键切换） */}
                    <section className="sw2-composer-panel" aria-label="视频创作输入">
                        <div className="sw2-mode-row">
                            <div className="sw2-mode-tabs" role="tablist" aria-label="视频创作模式">
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={format.id === "free"}
                                    data-active={format.id === "free" || undefined}
                                    disabled={busy || p.running}
                                    onClick={() => chooseFormat(scriptFormat("free"))}
                                >
                                    自由创作
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={format.id !== "free"}
                                    data-active={format.id !== "free" || undefined}
                                    disabled={busy || p.running}
                                    onClick={() => {
                                        if (format.id === "free") {
                                            const firstGuided = SCRIPT_FORMATS.find((item) => item.id !== "free");
                                            if (firstGuided) chooseFormat(firstGuided);
                                        }
                                    }}
                                >
                                    <Sparkles size={13} aria-hidden />
                                    {BRAIN_NAME}
                                    {format.id !== "free" ? ` · ${format.label}` : ""}
                                </button>
                            </div>
                            {format.id !== "free" ? (
                                <span style={{ fontSize: 12, color: "var(--ms-muted)" }}>
                                    当前脚本类型：<strong>{format.label}</strong>（可在下方分类切换或直接打开灵犀中枢）
                                </span>
                            ) : null}
                        </div>

                        <ScriptComposer key={composerKey} state={state} p={p} format={format} textareaRef={textarea} studioCatalog={studioCatalog.data?.catalog} />

                        {directRunning ? (
                            <ScriptProgress key={activeDraft || composerKey} p={p} />
                        ) : directError ? (
                            <p role="alert" className="ss-error">
                                {directError}
                            </p>
                        ) : directSubmitted ? (
                            <div role="status" className="ss-run-progress">
                                <div className="ss-run-stage">
                                    <Check className="size-4" />
                                    <strong>已提交视频</strong>
                                </div>
                                <small className="ss-run-note">可在左侧「作品记录」或下方「生成作品」查看生成进度与成片。</small>
                            </div>
                        ) : null}
                    </section>

                    {/* 下方创作模板与生成作品探索区 */}
                    <section className="sw2-explorer" aria-label="创作模板与作品">
                        <div className="sw2-explorer-head">
                            <div className="sw2-subtabs">
                                <button type="button" data-active={explorerTab === "templates" || undefined} onClick={() => setExplorerTab("templates")}>
                                    创作模板
                                </button>
                                <button type="button" data-active={explorerTab === "works" || undefined} onClick={() => setExplorerTab("works")}>
                                    生成作品
                                    <span className="sw2-sidebar-badge">{state.projects.length}</span>
                                </button>
                            </div>
                        </div>

                        {explorerTab === "templates" ? (
                            <>
                                <div className="sw2-cat-strip" role="group" aria-label="脚本分类">
                                    {groupTabs.map((group) => (
                                        <button
                                            key={group}
                                            type="button"
                                            data-active={categoryGroup === group || undefined}
                                            onClick={() => setCategoryGroup(group)}
                                        >
                                            {group}
                                        </button>
                                    ))}
                                </div>

                                {/* 抖音近期爆款风向 LIVE INSIGHT */}
                                <div className="sw2-insight">
                                    <div className="sw2-insight-top">
                                        <span className="sw2-insight-label">
                                            <span className="sw2-insight-dot" aria-hidden />
                                            抖音近期爆款风向
                                            <span className="sw2-insight-live">LIVE INSIGHT</span>
                                        </span>
                                        <div className="sw2-insight-pills">
                                            {LIVE_INSIGHTS.map((item) => (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    className="sw2-insight-pill"
                                                    data-active={activeInsight.id === item.id || undefined}
                                                    onClick={() => {
                                                        setActiveInsightId(item.id);
                                                        setInsightOpen(true);
                                                    }}
                                                >
                                                    <span>{item.label}</span>
                                                    <small>{item.metric}</small>
                                                </button>
                                            ))}
                                        </div>
                                        <button
                                            type="button"
                                            className="sw2-collapse-btn"
                                            onClick={() => setInsightOpen((v) => !v)}
                                            aria-label={insightOpen ? "收起爆款风向" : "展开爆款风向"}
                                        >
                                            {insightOpen ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
                                        </button>
                                    </div>
                                    {insightOpen ? (
                                        <div className="sw2-insight-body">
                                            <div className="sw2-insight-copy">
                                                <strong>{activeInsight.headline}</strong>
                                                <p>{activeInsight.detail}</p>
                                            </div>
                                            <button type="button" className="sw2-insight-cta" onClick={applyInsightPrompt}>
                                                <Sparkles size={13} aria-hidden />
                                                套用同款爆款结构
                                                <ArrowUpRight size={13} aria-hidden />
                                            </button>
                                        </div>
                                    ) : null}
                                </div>

                                {categoryGroup !== "全部" ? (
                                    <>
                                        <div className="sw2-format-grid">
                                            {groupFormats.map((item) => (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    className="sw2-format-card"
                                                    data-active={item.id === format.id || undefined}
                                                    disabled={busy || p.running}
                                                    onClick={() => {
                                                        chooseFormat(item);
                                                        mainRef.current?.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
                                                    }}
                                                >
                                                    <FormatTile format={item} size={40} />
                                                    <span className="sw2-format-card-copy">
                                                        <strong>{item.label}</strong>
                                                        <small>{item.tagline}</small>
                                                    </span>
                                                </button>
                                            ))}
                                        </div>

                                        {format.id !== "free" && visibleExamples.length ? (
                                            <AnimatePresence mode="wait">
                                                <motion.div key={exampleKey} className="ss-empty" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                                                    <div className="ss-example-heading">
                                                        <span>
                                                            {isDramaCommerce ? <Clapperboard className="size-4 inline mr-1.5" /> : null}
                                                            {format.label} · 推荐开篇灵感
                                                        </span>
                                                        {examplePageCount > 1 ? (
                                                            <button type="button" className="ss-example-next" onClick={() => setExampleGroup({ key: exampleKey, page: (examplePage + 1) % examplePageCount })}>
                                                                <RefreshCw className="size-3.5" aria-hidden="true" />
                                                                换一组 {examplePage + 1}/{examplePageCount}
                                                            </button>
                                                        ) : null}
                                                    </div>
                                                    <div className="ss-examples" aria-label="创作灵感">
                                                        {visibleExamples.map((example) => (
                                                            <button
                                                                key={example.text}
                                                                type="button"
                                                                onClick={() => {
                                                                    p.patch({ supplement: example.text, ...(isDramaCommerce ? { dramaStyle: example.style } : {}) });
                                                                    mainRef.current?.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
                                                                    window.setTimeout(() => textarea.current?.focus(), 220);
                                                                }}
                                                            >
                                                                <span className="ss-example-copy">
                                                                    {isDramaCommerce && !selectedDramaStyle ? <strong className="ss-example-style">{dramaStyle(example.style)?.label}</strong> : null}
                                                                    <span>{example.text}</span>
                                                                </span>
                                                                <ArrowUpRight className="ss-example-arrow size-4" aria-hidden="true" />
                                                            </button>
                                                        ))}
                                                    </div>
                                                </motion.div>
                                            </AnimatePresence>
                                        ) : null}
                                    </>
                                ) : (
                                    <StudioTemplateGallery
                                        catalog={studioCatalog.data?.catalog}
                                        loading={studioCatalog.isPending}
                                        failed={studioCatalog.isError}
                                        onRetry={() => void studioCatalog.refetch()}
                                        selected={p.options.studioChoices?.template}
                                        onSelect={(template) => {
                                            if (p.running) return;
                                            if (format.id !== "free") chooseFormat(scriptFormat("free"));
                                            const previous = p.options.studioChoices;
                                            const nextChoices = { ...previous, template: previous?.template === template ? undefined : template };
                                            const supplement = applyStudioChoicePrompt(p.options.supplement, previous, nextChoices, studioCatalog.data?.catalog, "template");
                                            p.patch({ studioChoices: nextChoices, supplement });
                                            mainRef.current?.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
                                            requestAnimationFrame(() => textarea.current?.focus({ preventScroll: true }));
                                        }}
                                    />
                                )}
                            </>
                        ) : (
                            <EcommerceVideoResults state={state} emptyDescription="提交生成后，可在这里查看视频进度和成片。" />
                        )}
                    </section>
                </div>
            </main>
        </div>
    );
}
