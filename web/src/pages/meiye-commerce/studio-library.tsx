import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, FolderOpen, Images, Play, SlidersHorizontal } from "lucide-react";
import { lazy, Suspense, useId, useState, type ComponentProps, type KeyboardEvent } from "react";
import { Link } from "react-router";

import { CachedResourceImage } from "@/components/cached-resource-image";
import { WorkspaceErrorState, WorkspaceLoadingState, WorkspaceState } from "@/components/layout/workspace-state";
import { PassiveVideoPoster } from "@/components/passive-video-poster";
import { MEIYE_COMMERCE_ROOT_PATH as ROOT } from "@/lib/meiye-commerce-routes";
import { listEcommerceProjects, projectDraft } from "@/services/api/meiye-ecommerce";
import { resourceStorageKey } from "@/services/api/meiye-resources";
import { loadAssetLibraryPage } from "@/services/user-data-sync";
import type { ImageAsset, VideoAsset } from "@/stores/use-asset-store";
import { EcommerceLandingExamples } from "./landing-examples";
import "./landing.css";
import "./studio-library.css";

const WorkPreview = lazy(() => import("@/components/canvas/canvas-workspace-personal-asset-preview").then(({ CanvasWorkspacePersonalAssetPreview }) => ({ default: CanvasWorkspacePersonalAssetPreview })));
const tabs = ["我的电商项目", "我的电商作品", "灵感模板"];

async function loadStudioProjects() {
    const projects = await listEcommerceProjects();
    return projects.flatMap((project) => {
        const draft = projectDraft(project);
        if (draft.execution?.kind) return [];
        const cover = draft.references.find((ref) => ref.role === "primary" && ref.resourceId);
        return [{ id: project.id, title: project.name?.trim() || draft.productName?.trim() || "未命名商品", cover: cover?.resourceId }];
    });
}

function StudioProjects({ scope }: { scope: string }) {
    const query = useQuery({ queryKey: ["ecommerce-studio-projects", scope], queryFn: loadStudioProjects, enabled: Boolean(scope) });
    if (query.isPending) return <WorkspaceLoadingState label="正在加载电商项目" />;
    if (query.isError) return <WorkspaceErrorState compact title="电商项目加载失败" description={query.error.message} onRetry={() => void query.refetch()} />;
    if (!query.data.length) return <WorkspaceState compact icon="projects" title="还没有电商项目" description="在高级策划中保存商品草稿后，可以在这里继续编辑。" />;
    return (
        <div className="commerce-library-grid">
            {query.data.map(({ id, title, cover }) => (
                <Link className="commerce-library-item" key={id} to={`${ROOT}/agent?project=${encodeURIComponent(id)}`} aria-label={`打开项目：${title}`}>
                    <span className="commerce-library-cover">{cover ? <CachedResourceImage storageKey={resourceStorageKey(cover)} alt="" variant="thumbnail" loading="lazy" fallback={<FolderOpen aria-hidden />} /> : <FolderOpen aria-hidden />}</span>
                    <strong title={title}>{title}</strong>
                </Link>
            ))}
        </div>
    );
}

function RecentWorks({ scope }: { scope: string }) {
    const [selected, setSelected] = useState<ImageAsset | VideoAsset | null>(null);
    const query = useQuery({
        queryKey: ["shop-works", scope, "ecommerce", "studio-recent"],
        queryFn: ({ signal }) => loadAssetLibraryPage({ page: 1, pageSize: 12, status: "active", scope: "ecommerce", signal }),
        enabled: Boolean(scope),
    });
    if (query.isPending) return <WorkspaceLoadingState label="正在加载电商作品" />;
    if (query.isError) return <WorkspaceErrorState compact title="电商作品加载失败" description={query.error.message} onRetry={() => void query.refetch()} />;
    const works = query.data.assets.filter((asset) => asset.kind === "image" || asset.kind === "video");
    if (!works.length) return <WorkspaceState compact icon="assets" title="还没有电商作品" description="生成的商品图片和视频会显示在这里。" />;
    return (
        <div className="commerce-library-grid">
            {works.map((asset) => (
                <button key={asset.id} className="commerce-library-item" type="button" onClick={() => setSelected(asset)} aria-label={`预览作品：${asset.title}`}>
                    <span className="commerce-library-cover">
                        {asset.kind === "video" ? (
                            <>
                                <PassiveVideoPoster src={asset.data.url} storageKey={asset.data.storageKey} poster={asset.coverUrl} alt="" />
                                <Play className="commerce-library-play" size={16} aria-hidden />
                            </>
                        ) : (
                            <CachedResourceImage storageKey={asset.data.storageKey} src={asset.coverUrl || asset.data.dataUrl} alt="" variant="thumbnail" loading="lazy" fallback={<Images aria-hidden />} />
                        )}
                    </span>
                    <strong title={asset.title}>{asset.title}</strong>
                </button>
            ))}
            {selected ? (
                <Suspense fallback={<span role="status">正在打开预览…</span>}>
                    <WorkPreview asset={selected} onClose={() => setSelected(null)} />
                </Suspense>
            ) : null}
        </div>
    );
}

export function CommerceStudioLibrary({ scope, ...examples }: { scope: string } & ComponentProps<typeof EcommerceLandingExamples>) {
    const [active, setActive] = useState(0);
    const id = useId();
    function navigateTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
        const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        setActive(next);
        document.getElementById(`${id}-tab-${next}`)?.focus();
    }
    return (
        <section className="miora-studio-section commerce-library" aria-label="电商项目与作品">
            <div className="miora-studio-tab-bar" role="tablist" aria-label="电商内容">
                {tabs.map((label, index) => (
                    <button
                        type="button"
                        id={`${id}-tab-${index}`}
                        key={label}
                        className={`miora-studio-tab${active === index ? " is-active" : ""}`}
                        role="tab"
                        aria-selected={active === index}
                        aria-controls={`${id}-panel`}
                        tabIndex={active === index ? 0 : -1}
                        onClick={() => setActive(index)}
                        onKeyDown={(event) => navigateTab(event, index)}
                    >
                        {label}
                    </button>
                ))}
            </div>
            <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${active}`}>
                <div className="miora-studio-controls">
                    <span className="miora-studio-section-count">{["最近更新", "近期作品", "选择模板填入对话框"][active]}</span>
                    <div className="miora-studio-tools">
                        <Link className="miora-studio-filter-pill" to={`${ROOT}/agent`}>
                            <SlidersHorizontal size={14} aria-hidden /> 高级策划
                        </Link>
                        <Link className="miora-studio-filter-pill" to={`${ROOT}/works`}>
                            查看全部作品 <ArrowUpRight size={14} aria-hidden />
                        </Link>
                    </div>
                </div>
                {active === 0 ? <StudioProjects scope={scope} /> : active === 1 ? <RecentWorks key={scope} scope={scope} /> : <EcommerceLandingExamples {...examples} />}
            </div>
        </section>
    );
}
