import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Input, Select } from "antd";
import { ArrowLeft, ArrowUpRight, Boxes, FolderOpen, Heart, Image, LayoutGrid, Play, Search, Trash2 } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { AppModal } from "@/components/ui/product/app-modal";
import { localForageStorageForScope } from "@/lib/localforage-storage";
import { getActiveUserScope } from "@/lib/user-scope";
import { deleteDesignDocument, listDesignDocuments, getDesignDocument, type DesignDocumentSummary } from "@/services/api/design";
import { listGenerationTasks, type GenerationTask } from "@/services/api/task-center";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { useDesignCapabilities } from "../../shared/capabilities";
import { emitDesignDocumentsChanged, onDesignDocumentsChanged } from "../../shared/design-events";
import { readDesignProject } from "../../shared/design-project";
import { useMonaShell } from "../../shell/mona-shell-context";
import { APP_CATEGORIES, filterSuiteCatalog, runningHubApps, SUITE_APPS, SUITE_ROOT, SUITE_WORKFLOWS, WORKFLOW_CATEGORIES, type SuiteApp } from "./suite-catalog";
import { suiteError } from "./suite-media";
import { SuiteRunner, WorkflowRunner } from "./suite-runner";
import { readSuiteRunnerState, suiteTaskTool } from "./suite-runner-model";

type Collection = { favorites: string[]; usage: Record<string, number> };
const emptyCollection = (): Collection => ({ favorites: [], usage: {} });

function useSuiteCollection() {
    const scope = getActiveUserScope();
    const storage = useMemo(() => localForageStorageForScope(scope), [scope]);
    const [collection, setCollection] = useState<Collection>(emptyCollection);
    const latest = useRef(collection);
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => {
        let active = true;
        void Promise.resolve(storage.getItem("design-suite-collection"))
            .then((raw) => {
                if (!active) return;
                if (raw) {
                    const parsed = JSON.parse(raw) as Collection;
                    if (
                        !Array.isArray(parsed.favorites) ||
                        parsed.favorites.some((id) => typeof id !== "string") ||
                        !parsed.usage ||
                        typeof parsed.usage !== "object" ||
                        Object.values(parsed.usage).some((count) => !Number.isSafeInteger(count) || count < 0)
                    )
                        throw new Error("收藏记录格式无效，请重新收藏应用。");
                    latest.current = parsed;
                    setCollection(parsed);
                }
            })
            .catch((cause) => {
                if (active) setError(suiteError(cause));
            })
            .finally(() => {
                if (active) setLoaded(true);
            });
        return () => {
            active = false;
        };
    }, [storage]);
    const update = (change: (current: Collection) => Collection) => {
        const next = change(latest.current);
        latest.current = next;
        setCollection(next);
        void Promise.resolve(storage.setItem("design-suite-collection", JSON.stringify(next))).catch((cause) => {
            if (getActiveUserScope() === scope) setError(suiteError(cause));
        });
    };
    return {
        ...collection,
        loaded,
        error,
        favorite: (id: string) => {
            if (loaded) update((current) => ({ ...current, favorites: current.favorites.includes(id) ? current.favorites.filter((entry) => entry !== id) : [...current.favorites, id] }));
        },
        ran: (id: string) => update((current) => ({ ...current, usage: { ...current.usage, [id]: (current.usage[id] || 0) + 1 } })),
    };
}

function SuiteCard({ app, href, favorite, onFavorite, ready }: { app: SuiteApp; href: string; favorite: boolean; onFavorite(): void; ready: boolean }) {
    const [coverLoaded, setCoverLoaded] = useState(false);
    const coverRef = useCallback((image: HTMLImageElement | null) => {
        if (image?.complete && image.naturalWidth > 0) setCoverLoaded(true);
    }, []);
    return (
        <article className="suite-catalog-card">
            <Link className="suite-catalog-cover" data-cover-loaded={coverLoaded} to={href} aria-label={`打开${app.title}`}>
                <span className="suite-cover-symbol" aria-hidden>
                    {app.mode === "video" ? <Play size={36} /> : <Image size={36} />}
                </span>
                {app.cover ? (
                    <img
                        ref={coverRef}
                        src={app.cover}
                        alt=""
                        loading="eager"
                        decoding="sync"
                        onLoad={() => setCoverLoaded(true)}
                        onError={(event) => {
                            event.currentTarget.hidden = true;
                        }}
                    />
                ) : null}
                <span className="suite-card-kind">{app.source === "runninghub" ? "RunningHub" : app.category}</span>
            </Link>
            <div className="suite-card-copy">
                <div className="suite-inline">
                    <Link to={href}>
                        <h3>{app.title}</h3>
                    </Link>
                    <Button type="text" size="small" disabled={!ready} aria-label={favorite ? `取消收藏${app.title}` : `收藏${app.title}`} aria-pressed={favorite} icon={<Heart size={15} fill={favorite ? "currentColor" : "none"} />} onClick={onFavorite} />
                </div>
                <p>{app.description}</p>
                <Link className="suite-card-open" to={href}>
                    打开应用 <ArrowUpRight size={14} />
                </Link>
            </div>
        </article>
    );
}

function RunHistory({ apps }: { apps: readonly SuiteApp[] }) {
    const [tasks, setTasks] = useState<GenerationTask[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [page, setPage] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        void listGenerationTasks(200, undefined, undefined, controller.signal)
            .then((items) => {
                if (!controller.signal.aborted) setTasks(items.filter((item) => Boolean(suiteTaskTool(item))));
            })
            .catch((cause) => {
                if (!controller.signal.aborted) setError(suiteError(cause));
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, []);
    return (
        <section className="suite-history">
            {loading ? <p role="status">正在读取任务记录…</p> : null}
            {error ? (
                <p className="suite-error" role="alert">
                    {error}
                </p>
            ) : null}
            {!loading && !error && !tasks.length ? (
                <div className="suite-empty">
                    <Boxes size={32} />
                    <h2>开始你的第一次创作</h2>
                    <p>在应用广场选择应用，运行后可在这里查看结果。</p>
                </div>
            ) : null}
            <div className="suite-task-list">
                {tasks.slice(page * 12, (page + 1) * 12).map((task) => {
                    const id = suiteTaskTool(task),
                        app = apps.find((entry) => entry.id === id),
                        workflow = SUITE_WORKFLOWS.some((entry) => entry.id === id);
                    return (
                        <article key={task.id}>
                            <div className="suite-inline">
                                <strong>{app?.title || SUITE_WORKFLOWS.find((entry) => entry.id === id)?.title || (id === "realtime" ? "实时绘制" : id)}</strong>
                                <span className="suite-meta">{new Date(task.createdAt).toLocaleString()}</span>
                                <span>{{ queued: "排队中", running: "运行中", succeeded: "已完成", failed: "失败", cancelled: "已取消" }[task.status]}</span>
                            </div>
                            <p>{task.error || task.prompt}</p>
                            <div className="suite-inline">
                                {task.previewUrl ? (
                                    <a href={task.previewUrl} target="_blank" rel="noreferrer">
                                        打开生成结果
                                    </a>
                                ) : null}
                                <Link to={id === "realtime" ? `${SUITE_ROOT}/realtime` : `${SUITE_ROOT}/${workflow ? "workflow" : "ai-apps"}/${encodeURIComponent(id)}`}>再次创作</Link>
                                <Link to="/tasks">任务中心</Link>
                            </div>
                        </article>
                    );
                })}
            </div>
            {tasks.length > 12 ? (
                <div className="suite-pagination">
                    <Button disabled={!page} onClick={() => setPage((value) => value - 1)}>
                        上一页
                    </Button>
                    <span>
                        {page + 1} / {Math.ceil(tasks.length / 12)}
                    </span>
                    <Button disabled={(page + 1) * 12 >= tasks.length} onClick={() => setPage((value) => value + 1)}>
                        下一页
                    </Button>
                </div>
            ) : null}
        </section>
    );
}

export function SuiteCatalog({ kind, itemId }: { kind: "ai-apps" | "workflow"; itemId?: string }) {
    const config = useEffectiveConfig();
    const capabilities = useDesignCapabilities();
    const collection = useSuiteCollection();
    const monaShell = useMonaShell();
    const [tab, setTab] = useState<"gallery" | "history">("gallery");
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState(kind === "workflow" ? "全部分类" : "全部");
    const [favoritesOnly, setFavoritesOnly] = useState(false);
    const [sort, setSort] = useState<"featured" | "recent" | "used">("featured");
    const [projects, setProjects] = useState<DesignDocumentSummary[]>([]);
    const [historyError, setHistoryError] = useState("");
    const [opening, setOpening] = useState("");
    const [deleteTarget, setDeleteTarget] = useState<DesignDocumentSummary | null>(null);
    const [deleting, setDeleting] = useState(false);
    const openingRequest = useRef<AbortController | undefined>(undefined);
    const navigate = useNavigate();
    const apps = useMemo(
        () =>
            kind === "workflow"
                ? [...SUITE_WORKFLOWS, ...runningHubApps(config.runningHub.workflows, capabilities.available.runninghub, config.runningHub.capability, true)]
                : [...SUITE_APPS, ...runningHubApps(config.runningHub.workflows, capabilities.available.runninghub, config.runningHub.capability)],
        [capabilities.available.runninghub, config.runningHub, kind],
    );
    const app = apps.find((entry) => entry.id === itemId);
    const shown = filterSuiteCatalog(apps, { query, category, favorites: favoritesOnly ? collection.favorites : undefined, sort, usage: collection.usage });
    useEffect(() => () => openingRequest.current?.abort(), []);
    useEffect(() => {
        if (kind !== "workflow" || itemId) return;
        let active = true;
        let controller = new AbortController();
        const refresh = () => {
            controller.abort();
            controller = new AbortController();
            void listDesignDocuments(controller.signal)
                .then(({ items }) => {
                    if (active && !controller.signal.aborted) setProjects(items.filter((item) => item.subModule === "suite-workflow"));
                })
                .catch((cause) => {
                    if (active && !controller.signal.aborted) setHistoryError(suiteError(cause));
                });
        };
        refresh();
        const unsubscribe = onDesignDocumentsChanged(refresh);
        return () => {
            active = false;
            controller.abort();
            unsubscribe();
        };
    }, [kind, itemId]);
    const openProject = async (project: DesignDocumentSummary) => {
        if (openingRequest.current) return;
        const controller = new AbortController();
        openingRequest.current = controller;
        setOpening(project.id);
        setHistoryError("");
        try {
            const document = await getDesignDocument(project.id, controller.signal);
            controller.signal.throwIfAborted();
            const state = readDesignProject(document, "suite-workflow", readSuiteRunnerState);
            if (!apps.some((entry) => entry.id === state.templateId)) throw new Error("此工程的工作流模板不在当前目录中。");
            navigate(`${SUITE_ROOT}/workflow/${encodeURIComponent(state.templateId)}?project=${encodeURIComponent(project.id)}`);
        } catch (cause) {
            if (!controller.signal.aborted) setHistoryError(suiteError(cause));
        } finally {
            if (openingRequest.current === controller) openingRequest.current = undefined;
            if (!controller.signal.aborted) setOpening("");
        }
    };
    const confirmDeleteProject = async () => {
        if (!deleteTarget || deleting) return;
        setDeleting(true);
        setHistoryError("");
        try {
            await deleteDesignDocument(deleteTarget.id);
            setProjects((items) => items.filter((item) => item.id !== deleteTarget.id));
            emitDesignDocumentsChanged();
            setDeleteTarget(null);
        } catch (cause) {
            setHistoryError(suiteError(cause));
        } finally {
            setDeleting(false);
        }
    };
    if (itemId && !app)
        return (
            <div className="suite-empty">
                <h1>找不到这个应用</h1>
                <p>应用可能已从配置移除，请选择当前可用的应用。</p>
                <Link to={`${SUITE_ROOT}/${kind}`}>
                    <ArrowLeft size={15} /> 返回目录
                </Link>
            </div>
        );
    if (app) {
        const common = { favorite: collection.favorites.includes(app.id), onFavorite: () => collection.favorite(app.id), onRan: () => collection.ran(app.id) };
        return app.source === "yingce-preset" && kind === "workflow" ? <WorkflowRunner key={app.id} app={app} {...common} /> : <SuiteRunner key={app.id} app={app} {...common} />;
    }
    return (
        <div className="suite-catalog">
            <header className="suite-catalog-header">
                <h1>{kind === "workflow" ? "工作流模板" : "AI 应用广场"}</h1>
                <Input aria-label="搜索应用" className="suite-search" prefix={<Search size={16} />} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={kind === "workflow" ? "搜索工作流…" : "搜索应用…"} allowClear />
                {kind === "workflow" && monaShell ? (
                    <div className="suite-inline">
                        <Button size="small" icon={<FolderOpen size={14} />} onClick={() => monaShell.openGlobalView("assets")}>
                            资产
                        </Button>
                        <Button size="small" icon={<LayoutGrid size={14} />} onClick={() => monaShell.openGlobalView("projects")}>
                            项目总览
                        </Button>
                    </div>
                ) : null}
                <div className="suite-tabs" role="group" aria-label="应用内容">
                    <Button type="text" aria-pressed={tab === "gallery"} onClick={() => setTab("gallery")}>
                        {kind === "workflow" ? "工作流模板" : "应用广场"}
                    </Button>
                    <Button type="text" aria-pressed={tab === "history"} onClick={() => setTab("history")}>
                        运行记录
                    </Button>
                </div>
            </header>
            {collection.error ? (
                <p role="alert" className="suite-error">
                    {collection.error}
                </p>
            ) : null}
            {tab === "history" ? (
                <RunHistory apps={apps} />
            ) : (
                <>
                    <div className="suite-catalog-filters">
                        <div className="suite-category-list" role="group" aria-label="应用分类">
                            {(kind === "workflow" ? WORKFLOW_CATEGORIES : APP_CATEGORIES).map((value) => (
                                <Button key={value} size="small" type="text" aria-pressed={category === value} onClick={() => setCategory(value)}>
                                    {value}
                                </Button>
                            ))}
                        </div>
                        <div className="suite-inline">
                            <Button size="small" disabled={!collection.loaded} aria-pressed={favoritesOnly} icon={<Heart size={14} />} onClick={() => setFavoritesOnly(!favoritesOnly)}>
                                我的收藏
                            </Button>
                            <Select
                                aria-label="应用排序"
                                value={sort}
                                onChange={setSort}
                                options={[
                                    { value: "featured", label: "精选推荐" },
                                    { value: "recent", label: "最新加入" },
                                    { value: "used", label: "常用优先" },
                                ]}
                                classNames={{ popup: { root: "mona-dark-select-popup" } }}
                            />
                        </div>
                    </div>
                    <div className="suite-catalog-grid">
                        {shown.map((entry) => (
                            <SuiteCard
                                key={entry.id}
                                app={entry}
                                href={`${SUITE_ROOT}/${kind}/${encodeURIComponent(entry.id)}`}
                                favorite={collection.favorites.includes(entry.id)}
                                onFavorite={() => collection.favorite(entry.id)}
                                ready={collection.loaded}
                            />
                        ))}
                    </div>
                    {!shown.length ? (
                        <div className="suite-empty">
                            <Search size={30} />
                            <h2>没有符合条件的应用</h2>
                            <p>调整关键词、分类或收藏筛选后重试。</p>
                        </div>
                    ) : null}
                    {kind === "workflow" ? (
                        <section className="suite-recent-projects">
                            <h2>最近工程</h2>
                            {historyError ? (
                                <p role="alert" className="suite-error">
                                    {historyError}
                                </p>
                            ) : null}
                            {projects.length ? (
                                <div className="suite-project-list">
                                    {projects.slice(0, 12).map((project) => (
                                        <div key={project.id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                            <Button loading={opening === project.id} onClick={() => void openProject(project)}>
                                                {project.title}
                                                <span className="suite-meta">{new Date(project.updatedAt).toLocaleDateString()}</span>
                                            </Button>
                                            <Button
                                                size="small"
                                                danger
                                                type="text"
                                                aria-label={`删除工作流工程 ${project.title}`}
                                                icon={<Trash2 size={14} />}
                                                onClick={() => setDeleteTarget(project)}
                                            />
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="suite-meta">保存工作流后，可从这里继续编辑输入参数与运行记录。</p>
                            )}
                            <AppModal
                                open={Boolean(deleteTarget)}
                                title="删除工作流工程？"
                                onCancel={() => !deleting && setDeleteTarget(null)}
                                footer={
                                    <>
                                        <Button disabled={deleting} onClick={() => setDeleteTarget(null)}>
                                            取消
                                        </Button>
                                        <Button danger type="primary" loading={deleting} onClick={() => void confirmDeleteProject()}>
                                            删除
                                        </Button>
                                    </>
                                }
                            >
                                <p>删除「{deleteTarget?.title || "未命名工程"}」后无法恢复。</p>
                            </AppModal>
                        </section>
                    ) : null}
                </>
            )}
        </div>
    );
}
