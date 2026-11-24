import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Copy, ExternalLink, FolderOpen, ImagePlus, Loader2, MoreHorizontal, Pencil, Plus, Search, Share2, Sparkles, Trash2, Upload } from "lucide-react";
import { useNavigate } from "react-router";
import { Button, Input } from "antd";
import { AppModal } from "@/components/ui/product/app-modal";
import { deleteAgentSession, listAgentSessions } from "@/services/api/agent";
import { useCallback } from "react";
import { AssetMediaPreview } from "@/components/asset-media-preview";
import { createDesignDocument as createRemoteDesignDocument, deleteDesignDocument, getDesignDocument, listDesignDocuments, saveDesignDocument, type DesignDocumentSummary } from "@/services/api/design";
import { createDesignDocument } from "@/lib/design/document";
import { searchPinterestPins, type PinterestPinItem } from "@/services/api/design-integrations";
import { resolveResourceUrl } from "@/services/api/resources";
import { loadAssetLibraryPage } from "@/services/user-data-sync";
import { useAssetStore, type Asset } from "@/stores/use-asset-store";
import { useDesignHandoffStore } from "@/pages/design/shared/use-design-handoff-store";
import { emitDesignDocumentsChanged, onDesignDocumentsChanged } from "@/pages/design/shared/design-events";
import { MonaGlobalView as GlobalViewId, useMonaShell } from "./mona-shell-context";

const categories = ["全部", "专业影视", "动画动漫", "商业广告", "游戏创作", "音乐音频", "教育生活", "画布工作流"];
const modules = [
    ["创意画板", "art", "无限画布与视觉编辑", "✦"],
    ["AI 对话", "chat", "多模态创作助手", "◌"],
    ["音频工坊", "audio", "声音与配乐", "♫"],
    ["电商视觉", "ecommerce", "商品视觉套图", "▣"],
    ["高清增强", "enhance", "清晰度与细节", "◇"],
    ["短剧影视", "tv/drama", "从脚本到成片", "▰"],
    ["创意套件", "suite/ai-apps", "专业工具集", "⌘"],
    ["图片分层", "layers", "透明图层拆解", "▥"],
] as const;

export function MonaGlobalView({ view }: { view: GlobalViewId }) {
    if (view === "home") return <MonaHome />;
    if (view === "showcase") return <MonaShowcase />;
    if (view === "references") return <MonaReferences />;
    if (view === "assets") return <MonaAssets />;
    return <MonaProjects />;
}

function GlobalHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
    const shell = useMonaShell();
    return (
        <header className="mona-global-header">
            <div className="mona-global-header-left">
                <button className="mona-back-button" type="button" onClick={() => shell?.closeGlobalView()}>
                    <ArrowLeft size={15} /> 返回当前编辑
                </button>
                <h1>{title}</h1>
                {description ? <p>{description}</p> : null}
            </div>
            {action}
        </header>
    );
}

function MonaHome() {
    const shell = useMonaShell();
    const navigate = useNavigate();
    const [prompt, setPrompt] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!prompt.trim()) return;
        shell?.closeGlobalView();
        navigate(`/plugins/design/${prompt.includes("对话") ? "chat" : "art"}`);
    };
    return (
        <div className="mona-home-view">
            <div className="mona-starfield" aria-hidden="true" />
            <div className="mona-home-content">
                <div className="mona-home-copy">
                    <span className="mona-eyebrow">YINGCE DESIGN STUDIO</span>
                    <h1>创作，从此不同</h1>
                    <p>认识小影 Agent，让灵感自然成为作品。</p>
                    <form className="mona-idea-input" onSubmit={submit}>
                        <textarea
                            value={prompt}
                            onChange={(event) => setPrompt(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter" && !event.shiftKey) {
                                    event.preventDefault();
                                    submit(event);
                                }
                            }}
                            placeholder="尽管说出你的想法…"
                            aria-label="描述创作想法"
                            rows={2}
                        />
                        <div className="mona-idea-bar">
                            <label className="mona-idea-attach" title="添加参考图">
                                <Upload size={14} />
                                <span>{files.length ? `已添加 ${files.length} 个参考` : "添加参考"}</span>
                                <input type="file" accept="image/*" multiple hidden onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
                            </label>
                            <button className="mona-idea-submit" type="submit" aria-label="开始创作">
                                <Sparkles size={16} />
                            </button>
                        </div>
                    </form>
                </div>
                <div className="mona-workshop-grid">
                    {modules.map(([label, id, copy, icon]) => (
                        <button
                            key={id}
                            type="button"
                            className="mona-workshop-card"
                            onClick={() => {
                                shell?.closeGlobalView();
                                navigate(`/plugins/design/${id}`);
                            }}
                        >
                            <span className="mona-workshop-icon">{icon}</span>
                            <span>
                                <strong>{label}</strong>
                                <small>{copy}</small>
                            </span>
                            <ExternalLink size={14} />
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}

function MonaShowcase() {
    const shell = useMonaShell();
    const navigate = useNavigate();
    const [category, setCategory] = useState("全部");
    const [query, setQuery] = useState("");
    const [items, setItems] = useState<DesignDocumentSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    useEffect(() => {
        void listDesignDocuments()
            .then((result) => setItems(result.items))
            .catch((cause) => setError(cause instanceof Error ? cause.message : "作品读取失败，请稍后重试。"))
            .finally(() => setLoading(false));
    }, []);
    const filtered = items.filter((item) => (category === "全部" || categoryForModule(item.subModule) === category) && `${item.title} ${item.description}`.toLowerCase().includes(query.toLowerCase()));
    const share = async () => {
        const url = window.location.origin + window.location.pathname;
        try {
            if (navigator.share) await navigator.share({ title: "设计工作台", url });
            else await navigator.clipboard.writeText(url);
        } catch {
            /* 用户取消分享 */
        }
    };
    const open = (item: DesignDocumentSummary) => {
        const route = designProjectRoute(item.subModule, item.id);
        shell?.closeGlobalView();
        navigate(route.pathname, route.state ? { state: route.state } : undefined);
    };
    return (
        <div className="mona-global-page">
            <GlobalHeader
                title="作品展示"
                description="浏览已保存的设计项目。"
                action={
                    <button className="mona-light-button" type="button" onClick={() => void share()}>
                        <Share2 size={15} /> 分享画布
                    </button>
                }
            />
            <div className="mona-tabs">
                <button className="is-active" type="button">
                    作品广场
                </button>
                <button
                    type="button"
                    onClick={() => {
                        shell?.closeGlobalView();
                        navigate("/plugins/design/art");
                    }}
                >
                    我的投稿
                </button>
            </div>
            <div className="mona-filter-row">
                <div>
                    {categories.map((item) => (
                        <button key={item} type="button" className={category === item ? "is-active" : ""} onClick={() => setCategory(item)}>
                            {item}
                        </button>
                    ))}
                </div>
                <label className="mona-search">
                    <Search size={15} />
                    <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索作品" />
                </label>
            </div>
            {error ? (
                <p className="mona-error" role="alert">
                    {error}
                </p>
            ) : null}
            {loading ? (
                <div className="mona-loading">
                    <Loader2 className="mona-spin" /> 正在读取作品
                </div>
            ) : filtered.length ? (
                <div className="mona-showcase-grid">
                    {filtered.map((item) => (
                        <button type="button" className="mona-showcase-card" key={item.id} onClick={() => open(item)}>
                            <div className="mona-showcase-cover" style={{ backgroundImage: item.coverUrl ? `url(${item.coverUrl})` : undefined }}>
                                <span>{item.title || "未命名项目"}</span>
                            </div>
                            <strong>{item.title || "未命名项目"}</strong>
                            <small>
                                {item.pageCount} 个画板 · {new Date(item.updatedAt).toLocaleDateString()}
                            </small>
                        </button>
                    ))}
                </div>
            ) : (
                <div className="mona-empty-panel">
                    <FolderOpen size={30} />
                    <h2>已保存的作品会显示在这里</h2>
                    <p>新建项目并保存后，可从此处打开继续编辑。</p>
                    <button
                        type="button"
                        className="mona-light-button"
                        onClick={() => {
                            shell?.closeGlobalView();
                            navigate("/plugins/design/art");
                        }}
                    >
                        打开创意画板
                    </button>
                </div>
            )}
        </div>
    );
}

function MonaReferences() {
    const shell = useMonaShell();
    const navigate = useNavigate();
    const send = useDesignHandoffStore((state) => state.send);
    const [query, setQuery] = useState("极简海报");
    const [items, setItems] = useState<PinterestPinItem[]>([]);
    const [bookmark, setBookmark] = useState("");
    const [aspect, setAspect] = useState("all");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const search = async (next = false) => {
        setLoading(true);
        setError("");
        try {
            const result = await searchPinterestPins(query.trim() || "設計灵感", next ? bookmark : undefined);
            setItems((current) => (next ? [...current, ...result.items] : result.items));
            setBookmark(result.bookmark);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Pinterest 灵感加载失败，请检查连接后重试。");
        } finally {
            setLoading(false);
        }
    };
    useEffect(() => {
        void search();
    }, []);
    const filtered = items.filter((item) => aspect === "all" || (aspect === "portrait" ? item.height > item.width : item.width === item.height));
    const handoff = (item: PinterestPinItem, referenceOnly = false) => {
        send("art", [{ kind: "image", url: item.proxyImageUrl || item.imageUrl, width: item.width, height: item.height, name: item.title || "Pinterest 灵感", metadata: { source: item.pinUrl, referenceOnly } }], "art");
        shell?.closeGlobalView();
        navigate("/plugins/design/art");
    };
    return (
        <div className="mona-global-page">
            <div className="mona-ref-hero">
                <button className="mona-back-button" type="button" onClick={() => shell?.closeGlobalView()} style={{ margin: "0 auto 6px" }}>
                    <ArrowLeft size={14} /> 返回当前编辑
                </button>
                <h1>发现来自全球的设计灵感</h1>
                <p>实时检索 Pinterest 高清作品，浏览不同构图与风格，一键带入画布。</p>
                <div className="mona-reference-search">
                    <Search size={17} />
                    <input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter") void search();
                        }}
                        placeholder="搜索风格、主题或场景..."
                    />
                    <button type="button" onClick={() => void search()} aria-label="搜索">
                        <Search size={15} />
                    </button>
                </div>
            </div>
            <div className="mona-ref-filter">
                {[
                    ["all", "全部作品"],
                    ["portrait", "竖幅"],
                    ["square", "方形"],
                ].map(([id, label]) => (
                    <button key={id} className={aspect === id ? "is-active" : ""} type="button" onClick={() => setAspect(id)}>
                        {label}
                    </button>
                ))}
            </div>
            {error ? (
                <p className="mona-error" role="alert">
                    {error}
                </p>
            ) : null}
            {loading && !items.length ? (
                <div className="mona-loading">
                    <Loader2 className="mona-spin" /> 正在连接 Pinterest 拉取高清灵感…
                </div>
            ) : (
                <>
                    <div className="mona-pin-grid">
                        {filtered.map((item, index) => (
                            <article key={item.id} className="mona-pin-card" style={{ backgroundColor: item.dominantColor || "#141418" }}>
                                <img
                                    src={item.proxyThumbUrl || item.proxyImageUrl}
                                    alt={item.title || "Pinterest 灵感"}
                                    loading={index < 12 ? "eager" : "lazy"}
                                    decoding="async"
                                    onError={(event) => {
                                        const image = event.currentTarget;
                                        if (item.proxyImageUrl && image.getAttribute("src") !== item.proxyImageUrl) {
                                            image.src = item.proxyImageUrl;
                                        } else {
                                            const card = image.closest<HTMLElement>(".mona-pin-card");
                                            if (card) card.style.display = "none";
                                        }
                                    }}
                                />
                                <div className="mona-pin-overlay">
                                    <strong>{item.title || "Pinterest 灵感"}</strong>
                                    <div>
                                        <button type="button" onClick={() => handoff(item, true)}>
                                            加入参考
                                        </button>
                                        <button type="button" onClick={() => handoff(item)}>
                                            插入画板
                                        </button>
                                    </div>
                                </div>
                            </article>
                        ))}
                    </div>
                    {!filtered.length && !loading ? <p className="mona-global-note">没有符合当前画幅的图片。</p> : null}
                    {bookmark ? (
                        <button className="mona-load-more" disabled={loading} type="button" onClick={() => void search(true)}>
                            {loading ? "正在加载…" : "加载更多灵感"}
                        </button>
                    ) : null}
                </>
            )}
        </div>
    );
}

function MonaAssets() {
    const shell = useMonaShell();
    const navigate = useNavigate();
    const storeAssets = useAssetStore((state) => state.assets);
    const [remoteAssets, setRemoteAssets] = useState<Asset[]>([]);
    const [loading, setLoading] = useState(true);
    const [kind, setKind] = useState("all");

    useEffect(() => {
        let disposed = false;
        setLoading(true);
        void loadAssetLibraryPage({ page: 1, pageSize: 60 })
            .then((result) => {
                if (!disposed) setRemoteAssets(result.assets);
            })
            .catch(() => undefined)
            .finally(() => {
                if (!disposed) setLoading(false);
            });
        return () => {
            disposed = true;
        };
    }, []);

    const assets = useMemo(() => {
        const merged = new Map<string, Asset>();
        for (const asset of [...remoteAssets, ...storeAssets]) merged.set(asset.id, asset);
        return [...merged.values()];
    }, [remoteAssets, storeAssets]);

    const visible = assets.filter((asset) => kind === "all" || asset.kind === kind);
    const sendAsset = (asset: Asset, target: "art" | "enhance" | "layers" | "suite/color") => {
        if (!["image", "video", "audio"].includes(asset.kind)) return;
        const storageKey = "storageKey" in asset.data ? asset.data.storageKey : undefined;
        const fallbackUrl = asset.coverUrl || ("dataUrl" in asset.data ? asset.data.dataUrl : "url" in asset.data ? asset.data.url : "");
        const src = resolveResourceUrl(storageKey, fallbackUrl || "");
        if (!src && !storageKey) return;
        sendToArt(asset.id, asset.kind as "image" | "video" | "audio", src || fallbackUrl || "", target, storageKey);
        shell?.closeGlobalView();
        navigate(target === "art" ? "/plugins/design/art" : `/plugins/design/${target}`);
    };

    return (
        <div className="mona-global-page">
            <GlobalHeader
                title="资产"
                description="选择素材类型，再发送到对应工作坊。"
                action={
                    <button
                        className="mona-light-button"
                        type="button"
                        onClick={() => {
                            shell?.closeGlobalView();
                            navigate("/assets");
                        }}
                    >
                        <ImagePlus size={15} /> 打开素材管理
                    </button>
                }
            />
            <div className="mona-ref-filter">
                {["all", "image", "video", "audio"].map((value) => (
                    <button type="button" key={value} className={kind === value ? "is-active" : ""} onClick={() => setKind(value)}>
                        {({ all: "全部", image: "图片", video: "视频", audio: "音频" } as Record<string, string>)[value]}
                    </button>
                ))}
            </div>
            {loading && !visible.length ? (
                <div className="mona-loading">
                    <Loader2 className="mona-spin" /> 正在读取素材库…
                </div>
            ) : visible.length ? (
                <div className="mona-project-grid">
                    {visible.map((asset) => (
                        <article key={asset.id} className="mona-project-card">
                            <div className="mona-project-cover">
                                <AssetMediaPreview asset={asset} alt={asset.title} className="mona-asset-cover-media" fallback={<ImagePlus size={20} />} />
                            </div>
                            <strong>{asset.title}</strong>
                            <small>{asset.kind}</small>
                            <div className="mona-asset-actions">
                                {(
                                    [
                                        ["art", "创意画板"],
                                        ["enhance", "高清增强"],
                                        ["layers", "图片分层"],
                                        ["suite/color", "专业调色"],
                                    ] as const
                                ).map(([target, label]) => (
                                    <button key={target} type="button" onClick={() => sendAsset(asset, target)}>
                                        {label}
                                    </button>
                                ))}
                            </div>
                        </article>
                    ))}
                </div>
            ) : (
                <div className="mona-empty-panel">
                    <ImagePlus size={30} />
                    <h2>素材将显示在这里</h2>
                    <p>从素材管理添加图片、视频或音频，再带入对应工作坊。</p>
                    <button
                        className="mona-light-button"
                        type="button"
                        onClick={() => {
                            shell?.closeGlobalView();
                            navigate("/assets");
                        }}
                    >
                        打开素材管理
                    </button>
                </div>
            )}
        </div>
    );
}

function sendToArt(id: string, kind: "image" | "video" | "audio", url: string, target: "art" | "enhance" | "layers" | "suite/color", storageKey?: string) {
    useDesignHandoffStore.getState().send(target, [{ kind, id, url, storageKey }], "art");
}

export function designProjectModuleLabel(subModule: string): string {
    switch (subModule) {
        case "art":
            return "创意画板";
        case "chat":
            return "AI 对话";
        case "ecommerce":
            return "电商视觉";
        case "enhance":
            return "高清增强";
        case "layers":
            return "图片分层";
        case "audio":
            return "音频工坊";
        case "tv-remix":
            return "视频复刻";
        case "tv-clip":
            return "智能剪辑";
        case "tv-filmstage":
            return "3D 片场";
        case "tv":
        case "drama":
            return "短剧影视";
        case "suite-realtime":
            return "实时绘制";
        case "suite-color":
            return "专业调色";
        case "suite-workflow":
            return "工作流";
        default:
            return "创意画板";
    }
}

export function designProjectTabForSubModule(subModule: string): string {
    if (subModule.startsWith("tv") || subModule === "drama") return "短剧影视";
    if (subModule.startsWith("suite")) return "创意套件";
    switch (subModule) {
        case "art":
            return "创意画板";
        case "chat":
            return "AI 对话";
        case "ecommerce":
            return "电商视觉";
        case "enhance":
            return "高清增强";
        case "layers":
            return "图片分层";
        case "audio":
            return "音频工坊";
        default:
            return "创意画板";
    }
}

export function designProjectRoute(subModule: string, id: string): { pathname: string; state?: Record<string, unknown> } {
    switch (subModule) {
        case "art":
            return { pathname: `/plugins/design/art/${id}` };
        case "chat":
            return { pathname: `/plugins/design/chat/${id}` };
        case "enhance":
            return { pathname: "/plugins/design/enhance", state: { enhanceHistoryId: id } };
        case "layers":
            return { pathname: `/plugins/design/layers/${id}` };
        case "ecommerce":
            return { pathname: "/plugins/design/ecommerce", state: { ecommerceHistoryId: id } };
        case "audio":
            return { pathname: `/plugins/design/audio/studio?project=${encodeURIComponent(id)}` };
        case "tv-remix":
            return { pathname: `/plugins/design/tv/video-remix/${id}` };
        case "tv-clip":
            return { pathname: `/plugins/design/tv/clip/${id}` };
        case "tv-filmstage":
            return { pathname: `/plugins/design/tv/filmstage/${id}` };
        case "suite-realtime":
            return { pathname: `/plugins/design/suite/realtime/${id}` };
        case "suite-color":
            return { pathname: `/plugins/design/suite/color/${id}` };
        case "suite-workflow":
            return { pathname: "/plugins/design/suite/workflow", state: { workflowProjectId: id } };
        default:
            return { pathname: `/plugins/design/art/${id}` };
    }
}

type ProjectRow = { id: string; kind: "document" | "chat"; title: string; subModule: string; coverUrl: string; pageCount: number; updatedAt: string };

const PROJECT_TABS = ["全部", "创意画板", "AI 对话", "电商视觉", "高清增强", "图片分层", "短剧影视", "音频工坊", "创意套件"];

function MonaProjects() {
    const shell = useMonaShell();
    const navigate = useNavigate();
    const [items, setItems] = useState<ProjectRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [kind, setKind] = useState("全部");
    const [query, setQuery] = useState("");
    const [renameTarget, setRenameTarget] = useState<ProjectRow | null>(null);
    const [renameDraft, setRenameDraft] = useState("");
    const [deleteTarget, setDeleteTarget] = useState<ProjectRow | null>(null);
    const [mutating, setMutating] = useState(false);
    const [actionError, setActionError] = useState("");

    const refresh = useCallback(async () => {
        setLoading(true);
        const [docs, chats] = await Promise.allSettled([listDesignDocuments(), listAgentSessions({ surface: "creation", limit: 50 })]);
        const rows: ProjectRow[] = [];
        if (docs.status === "fulfilled") {
            for (const item of docs.value.items) {
                if (item.description === "ecommerce-preferences") continue;
                rows.push({ id: item.id, kind: "document", title: item.title || "未命名项目", subModule: item.subModule || "art", coverUrl: item.coverUrl || "", pageCount: item.pageCount || 1, updatedAt: item.updatedAt });
            }
        }
        if (chats.status === "fulfilled") {
            for (const s of chats.value.sessions) {
                rows.push({ id: s.id, kind: "chat", subModule: "chat", title: s.title || "AI 对话", coverUrl: "", pageCount: 1, updatedAt: s.updatedAt || s.createdAt });
            }
        }
        rows.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        setItems(rows);
        setLoading(false);
    }, []);

    useEffect(() => {
        void refresh();
        return onDesignDocumentsChanged(() => {
            void refresh();
        });
    }, [refresh]);

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        return items.filter((item) => (kind === "全部" || designProjectTabForSubModule(item.subModule) === kind) && (!q || item.title.toLowerCase().includes(q)));
    }, [items, kind, query]);

    const openItem = (item: ProjectRow) => {
        const route = designProjectRoute(item.subModule, item.id);
        shell?.closeGlobalView();
        navigate(route.pathname, route.state ? { state: route.state } : undefined);
    };

    const createNew = async () => {
        setMutating(true);
        setActionError("");
        try {
            const nextTitle = `未命名项目 ${items.filter((i) => i.kind === "document").length + 1}`;
            const doc = createDesignDocument(nextTitle);
            const result = await createRemoteDesignDocument({
                title: doc.title,
                description: "创意画板项目",
                coverUrl: "",
                pageCount: doc.pages.length,
                doc,
            });
            emitDesignDocumentsChanged();
            openItem({ id: result.id, kind: "document", title: result.title, subModule: result.subModule || "art", coverUrl: result.coverUrl || "", pageCount: result.pageCount || 1, updatedAt: result.updatedAt || "" });
        } catch (cause) {
            setActionError(cause instanceof Error ? cause.message : "新建项目失败，请重试");
        } finally {
            setMutating(false);
        }
    };

    const duplicate = async (item: ProjectRow) => {
        setMutating(true);
        setActionError("");
        try {
            const loaded = await getDesignDocument(item.id);
            const doc = {
                ...loaded.doc,
                title: `${loaded.title || item.title} 副本`,
                pages: loaded.doc.pages.map((page) => ({
                    ...page,
                    id: crypto.randomUUID(),
                    elements: page.elements.map((element) => ({ ...element, id: crypto.randomUUID() })),
                })),
            };
            await createRemoteDesignDocument({
                title: doc.title,
                description: loaded.description,
                coverUrl: loaded.coverUrl,
                pageCount: doc.pages.length,
                doc,
            });
            emitDesignDocumentsChanged();
        } catch (cause) {
            setActionError(cause instanceof Error ? cause.message : "复制项目失败，请重试");
        } finally {
            setMutating(false);
        }
    };

    const confirmRename = async () => {
        const title = renameDraft.trim();
        if (!renameTarget || !title) return;
        setMutating(true);
        setActionError("");
        try {
            const loaded = await getDesignDocument(renameTarget.id);
            await saveDesignDocument(renameTarget.id, {
                title,
                description: loaded.description,
                coverUrl: loaded.coverUrl,
                pageCount: loaded.pageCount,
                doc: { ...loaded.doc, title },
            });
            setItems((prev) => prev.map((row) => (row.id === renameTarget.id ? { ...row, title } : row)));
            emitDesignDocumentsChanged();
            setRenameTarget(null);
        } catch (cause) {
            setActionError(cause instanceof Error ? cause.message : "重命名失败，请重试");
        } finally {
            setMutating(false);
        }
    };

    const confirmDelete = async () => {
        if (!deleteTarget) return;
        setMutating(true);
        setActionError("");
        try {
            await (deleteTarget.kind === "chat" ? deleteAgentSession(deleteTarget.id) : deleteDesignDocument(deleteTarget.id));
            setItems((prev) => prev.filter((row) => !(row.id === deleteTarget.id && row.kind === deleteTarget.kind)));
            emitDesignDocumentsChanged();
            setDeleteTarget(null);
        } catch (cause) {
            setActionError(cause instanceof Error ? `删除失败：${cause.message}` : "删除失败，请检查该会话是否仍在运行");
            setDeleteTarget(null);
        } finally {
            setMutating(false);
        }
    };

    return (
        <div className="mona-global-page">
            <GlobalHeader
                title="项目总览"
                description="统一查看、检索与管理所有创意模块的云端工程与小影会话。"
                action={
                    <button className="mona-light-button" type="button" onClick={() => void createNew()}>
                        <Plus size={15} /> 新建项目
                    </button>
                }
            />
            <div className="mona-project-toolbar">
                <div className="mona-ref-filter" style={{ margin: 0, flexWrap: "wrap" }}>
                    {PROJECT_TABS.map((tab) => (
                        <button key={tab} type="button" className={tab === kind ? "is-active" : undefined} onClick={() => setKind(tab)}>
                            {tab}
                        </button>
                    ))}
                </div>
                <label className="mona-search">
                    <Search size={14} />
                    <input placeholder="搜索项目" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
            </div>
            {actionError ? (
                <p className="mona-error" role="alert">
                    {actionError}
                </p>
            ) : null}
            {loading ? (
                <div className="mona-loading">
                    <Loader2 className="mona-spin" size={18} /> 正在加载项目…
                </div>
            ) : visible.length === 0 ? (
                <div className="mona-empty-panel">
                    <FolderOpen size={30} />
                    <h2>暂无项目</h2>
                    <p>在任意模块创建的工程与小影会话都会汇总在这里。</p>
                </div>
            ) : (
                <div className="mona-project-grid">
                    {visible.map((item) => {
                        const cover = item.coverUrl ? resolveResourceUrl(item.coverUrl, item.coverUrl) || item.coverUrl : "";
                        return (
                            <article key={`${item.kind}-${item.id}`} className="mona-project-card">
                                <button type="button" className="mona-project-open" onClick={() => openItem(item)}>
                                    <div className="mona-project-cover">{cover ? <img src={cover} alt={item.title} /> : <FolderOpen size={22} />}</div>
                                    <div style={{ padding: "10px 13px 0" }}>
                                        <span className="mona-project-badge">{designProjectModuleLabel(item.subModule)}</span>
                                    </div>
                                    <strong>{item.title}</strong>
                                    <small>{new Date(item.updatedAt).toLocaleString()}</small>
                                </button>
                                <div className="mona-project-actions">
                                    {item.kind !== "chat" && (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setRenameTarget(item);
                                                    setRenameDraft(item.title);
                                                }}
                                            >
                                                <Pencil size={12} /> 重命名
                                            </button>
                                            <button type="button" disabled={mutating} onClick={() => void duplicate(item)}>
                                                <Copy size={12} /> 复制
                                            </button>
                                        </>
                                    )}
                                    <button type="button" onClick={() => setDeleteTarget(item)} style={{ color: "#f87171" }}>
                                        <Trash2 size={12} /> 删除
                                    </button>
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
            <AppModal
                open={!!renameTarget}
                title="重命名项目"
                onCancel={() => setRenameTarget(null)}
                footer={[
                    <Button key="cancel" onClick={() => setRenameTarget(null)}>
                        取消
                    </Button>,
                    <Button key="ok" type="primary" loading={mutating} disabled={!renameDraft.trim()} onClick={() => void confirmRename()}>
                        确定
                    </Button>,
                ]}
            >
                <Input autoFocus value={renameDraft} onChange={(e) => setRenameDraft(e.target.value)} onPressEnter={() => void confirmRename()} />
            </AppModal>
            <AppModal
                open={!!deleteTarget}
                title="删除项目"
                onCancel={() => setDeleteTarget(null)}
                footer={[
                    <Button key="cancel" onClick={() => setDeleteTarget(null)}>
                        取消
                    </Button>,
                    <Button key="ok" danger type="primary" loading={mutating} onClick={() => void confirmDelete()}>
                        删除
                    </Button>,
                ]}
            >
                确定删除「{deleteTarget?.title}」吗？此操作不可撤销。
            </AppModal>
        </div>
    );
}

function categoryForModule(module: string) {
    if (module === "tv" || module === "drama") return "专业影视";
    if (module === "ecommerce") return "商业广告";
    if (module === "audio") return "音乐音频";
    if (module === "chat" || module === "art") return "画布工作流";
    return "教育生活";
}
