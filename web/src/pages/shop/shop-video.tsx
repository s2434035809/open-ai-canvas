import { PanelLeftClose, PanelLeftOpen, Plus, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { useEcommerceVideo } from "@/pages/meiye-commerce/video/use-ecommerce-video";
import { REPLACE_KINDS, type ReplaceKind } from "@/pages/meiye-commerce/video/video-kinds";
import { EcommerceVideoResults } from "@/pages/meiye-commerce/video/video-results";
import type { EcommerceWorkRemix } from "@/services/api/canvas-templates";
import { takeHotLaunch } from "./hot-launch";
import { ShopVideoComposer } from "./shop-video-composer";
import { VIDEO_GUIDES } from "./shop-video-guide";
import { ShopVideoPending } from "./shop-video-pending";
import "./shop-workbench-v2.css";

type Item = { id: ReplaceKind | "dance"; comingSoon?: boolean };

/** 视频复刻（1:1 对齐 meiyeai.cn/shop/video 新版布局：左折叠复刻记录 + 顶部 9 标签复刻方式导航 + 主复刻工作台）。 */
export default function ShopVideo() {
    const location = useLocation();
    const navigate = useNavigate();
    const state = useEcommerceVideo();
    const pending = useRef<{ work: EcommerceWorkRemix; started: number; loaded: boolean } | null>(null);
    const appliedRender = useRef<typeof state | null>(null);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

    useEffect(() => {
        if (state.feature === "viral") state.setFeature("replace");
    }, [state.feature, state.setFeature]);

    useEffect(() => {
        const incoming = location.state as { hotLaunch?: string; videoFeature?: unknown; workRemix?: EcommerceWorkRemix; workPrompt?: unknown } | null;
        if (!incoming) return;
        if (incoming.hotLaunch) {
            const work = takeHotLaunch(incoming.hotLaunch);
            if (work) pending.current = { work, started: Date.now(), loaded: false };
        }
        if (incoming.videoFeature === "dance" || incoming.videoFeature === "replace") state.setFeature(incoming.videoFeature);
        if (incoming.videoFeature === "viral") {
            navigate("/ecommerce/workbench/script", { replace: true });
            return;
        }
        if (incoming.workRemix?.materials?.length) state.applyWorkRemix(incoming.workRemix);
        else if (typeof incoming.workPrompt === "string" && incoming.workPrompt.trim()) state.setNotes(incoming.workPrompt.slice(0, 6000));
        navigate(location.pathname + location.search, { replace: true, state: null });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [location.key]);

    useEffect(() => {
        const task = pending.current;
        if (!task) return;
        if (Date.now() - task.started > 60000) {
            pending.current = null;
            return;
        }
        if (!state.draftHydrated || state.publicConfigLoading || !state.publicConfig || !state.config) return;
        const { work } = task;
        if (!task.loaded) {
            if (!state.applyWorkRemix(work)) {
                pending.current = null;
                return;
            }
            appliedRender.current = state;
            task.loaded = true;
            return;
        }
        if (appliedRender.current === state) return;
        appliedRender.current = null;
        const ref = work.materials.find((v) => v.category === "reference_video");
        const images = work.materials.filter((v) => v.category === "product_image");
        if (
            state.kind !== work.replaceMode ||
            state.feature !== "replace" ||
            state.notes !== work.prompt ||
            state.video?.resourceId !== ref?.resourceId ||
            state.images.length !== images.length ||
            images.some((v, i) => v.resourceId !== state.images[i]?.resourceId)
        ) {
            pending.current = null;
            return;
        }
        if (state.missing === "正在估算积分" || !state.selectedModel || state.submitting) return;
        pending.current = null;
        void state.generate();
    }, [state]);

    const items: Item[] = [
        ...REPLACE_KINDS.filter((kind) => !state.disabledKinds.includes(kind.id)).map((kind) => ({
            id: kind.id,
            comingSoon: kind.comingSoon,
        })),
        ...(state.disabledKinds.includes("dance") ? [] : [{ id: "dance" as const }]),
    ];
    const activeId = state.feature === "dance" ? "dance" : state.kind;
    const active = items.find((item) => item.id === activeId) || items[0];

    const pick = (id: Item["id"]) => {
        if (items.find((item) => item.id === id)?.comingSoon) return;
        if (id === "dance") state.setFeature("dance");
        else {
            state.setFeature("replace");
            state.setKind(id);
        }
    };

    const [submittedAt, setSubmittedAt] = useState(0);
    useEffect(() => {
        setSubmittedAt(state.submitting ? Date.now() : 0);
    }, [state.submitting]);

    const running = state.projects.filter((project) => ["analyzing", "generating", "composing"].includes(project.status)).length;

    return (
        <div className="sw2-shell sv-page ms-scope" data-material-drop-zone="">
            {/* 左侧可折叠复刻记录栏 */}
            <aside className="sw2-sidebar" data-collapsed={sidebarCollapsed || undefined} aria-label="复刻记录">
                <div className="sw2-sidebar-head">
                    <span className="sw2-sidebar-title">
                        复刻记录
                        <span className="sw2-sidebar-badge">{state.projects.length}</span>
                    </span>
                    <button type="button" className="sw2-collapse-btn" onClick={() => setSidebarCollapsed(true)} aria-label="收起复刻记录" title="收起复刻记录">
                        <PanelLeftClose size={15} aria-hidden />
                    </button>
                </div>
                <div className="sw2-sidebar-body creation-scrollbar">
                    <EcommerceVideoResults
                        replicationHistory
                        state={state}
                        emptyDescription="生成后的视频与配置会自动保存在这里"
                        pending={
                            submittedAt ? (
                                <ShopVideoPending ratio={state.ratio} since={submittedAt} label="视频生成中" phrases={["上传素材", "登记参考视频", "AI 正在理解原片", "准备逐段生成"]} />
                            ) : null
                        }
                    />
                </div>
            </aside>

            {/* 右侧主视频复刻工作区 */}
            <main className="sw2-main creation-scrollbar">
                <div className="sw2-container">
                    <header className="sw2-header">
                        <div className="sw2-header-left">
                            {sidebarCollapsed ? (
                                <button type="button" className="sw2-collapse-btn" onClick={() => setSidebarCollapsed(false)} aria-label="展开复刻记录" title="展开复刻记录">
                                    <PanelLeftOpen size={15} aria-hidden />
                                </button>
                            ) : null}
                            <h1>视频复刻</h1>
                            {running ? <span className="sv-running">{running} 个生成中</span> : null}
                        </div>
                        <div className="sw2-header-actions">
                            <button type="button" className="sw2-new-btn" disabled={state.submitting} onClick={() => state.reset()}>
                                <Plus size={14} aria-hidden />
                                新建复刻
                            </button>
                        </div>
                    </header>

                    {/* 顶部横向 9 标签复刻方式导航 */}
                    <nav className="sw2-repl-tabs" aria-label="复刻方式导航">
                        {items.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                aria-pressed={item.id === active?.id}
                                data-coming-soon={item.comingSoon || undefined}
                                title={item.comingSoon ? "功能暂未开放，敬请期待" : VIDEO_GUIDES[item.id].summary}
                                data-active={(!item.comingSoon && item.id === active?.id) || undefined}
                                onClick={() => pick(item.id)}
                                disabled={state.submitting || item.comingSoon}
                            >
                                {VIDEO_GUIDES[item.id].title}
                            </button>
                        ))}
                    </nav>

                    {/* 3 步极简引导条 */}
                    {active ? (
                        <div className="sw2-guide-line">
                            <Sparkles size={14} aria-hidden />
                            <span>
                                {active.comingSoon
                                    ? "该复刻模式暂未开放，敬请期待。"
                                    : `1. 上传或粘贴对标参考视频 → 2. 上传要替换的${VIDEO_GUIDES[active.id].material}${state.audio === "replace" ? " + 音色样本" : ""} → 3. 点击「开始复刻」`}
                            </span>
                        </div>
                    ) : null}

                    {/* 主复刻输入工作区 */}
                    <section className="sw2-repl-stage" hidden={active?.comingSoon}>
                        <div className="svx-dock">
                            <ShopVideoComposer state={state} guided showMaterialLibraryShortcuts={false} />
                        </div>
                    </section>
                </div>
            </main>
        </div>
    );
}
