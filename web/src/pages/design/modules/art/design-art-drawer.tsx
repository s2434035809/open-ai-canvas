import { useCallback, useEffect, useRef, useState } from "react";
import {
    AlignCenterHorizontal,
    AlignCenterVertical,
    AlignEndHorizontal,
    AlignEndVertical,
    AlignStartHorizontal,
    AlignStartVertical,
    ArrowDown,
    ArrowDownToLine,
    ArrowUp,
    ArrowUpToLine,
    BookOpen,
    Box,
    Check,
    ChevronDown,
    ChevronRight,
    Clipboard,
    ClipboardPaste,
    Cloud,
    Copy,
    Download,
    Eye,
    EyeOff,
    FileCode2,
    FileImage,
    FilePlus2,
    FileText,
    Film,
    FolderOpen,
    Frame,
    Globe,
    HelpCircle,
    Image as ImageIcon,
    ImagePlus,
    Layers,
    LayoutGrid,
    Link2,
    ListTodo,
    Lock,
    LockOpen,
    MessageSquare,
    Mic,
    MoreHorizontal,
    Paintbrush,
    Palette,
    Pencil,
    Plus,
    Presentation,
    RefreshCw,
    Scan,
    Search,
    Share2,
    Shapes,
    SlidersHorizontal,
    Sparkles,
    Square,
    StickyNote,
    Trash2,
    Type,
    Upload,
    Wrench,
    X,
} from "lucide-react";

import { CachedResourceImage } from "@/components/cached-resource-image";
import type { DesignElement, DesignPage } from "@/lib/design/contracts";
import type { DesignStore } from "@/lib/design/store";
import { resolveResourceUrl, resourceStorageKey } from "@/services/api/resources";
import type { GenerationTask } from "@/services/api/task-center";
import { clipWebpage, fetchPinterestBoard, searchPinterestPins, type ClippedWebpageResult, type PinterestPinItem } from "@/services/api/design-integrations";
import type { ImageAsset } from "@/stores/use-asset-store";
import type { AiConfig } from "@/stores/use-config-store";
import { designModelOptionLabel } from "@/pages/design/shared/capabilities";
import { useArtXiaoyingStore } from "@/pages/art/art-xiaoying-memory-store";
import { ArtClipperInstallModal } from "@/pages/art/art-clipper-modal";
import { useClipperExtensionStatus } from "@/pages/art/use-clipper-extension-status";
import { CLIPPER_PROMO_URL, LOVART_SHOWCASE_ITEMS } from "@/pages/art/art-lovart-visuals";
import {
    ART_WORKFLOW_ITEMS,
    ARTBOARD_QUICK_PRESETS,
    COLOR_SWATCHES,
    CURATED_INSPIRATION_CARDS,
    STAGE_BG_SWATCHES,
    type ArtCanvasTool,
    type ArtCustomFont,
    type ArtDrawerTab,
    type ArtModalKind,
    type ArtMoreToolsSubTab,
    type ArtPropertySubTab,
    type ArtReferenceFilter,
    type ArtReferenceItem,
} from "./design-art-types";

export type ArtDrawerProps = {
    tab: ArtDrawerTab;
    onSelectTab: (tab: ArtDrawerTab) => void;
    onClose: () => void;
    propSubTab: ArtPropertySubTab;
    onPropSubTabChange: (sub: ArtPropertySubTab) => void;
    moreToolsSubTab: ArtMoreToolsSubTab;
    onMoreToolsSubTabChange: (sub: ArtMoreToolsSubTab) => void;
    store: DesignStore;
    activeTitle: string;
    page: DesignPage | null;
    allPages: DesignPage[];
    pageIndex: number;
    hasVisibleArtboard: boolean;
    selected: DesignElement[];
    references: ArtReferenceItem[];
    onUploadFileClick: () => void;
    onUploadPdfClick: () => void;
    onOpenAssetPicker: () => void;
    onOpenModal: (modal: ArtModalKind) => void;
    onOpenLocalProjects: () => void;
    onToggleRefForRound: (id: string) => void;
    onRemoveReference: (id: string) => void;
    onInsertReferenceToCanvas: (item: ArtReferenceItem) => void;
    onClipUrl: (url: string, label?: string) => void;
    onClipImage: (url: string, name: string, insert: boolean, width?: number, height?: number) => void;
    onAttachToComposer?: (url: string, name?: string) => void;
    onInjectAssetContext?: (summaryText: string, images: Array<{ url: string; name: string }>) => void;
    initialClipUrl?: string;
    onClearInitialClipUrl?: () => void;
    onClipClipboard: () => void;
    assets: ImageAsset[];
    assetSearch: string;
    onAssetSearchChange: (q: string) => void;
    assetLoading: boolean;
    onInsertAsset: (asset: ImageAsset) => void;
    tasks: GenerationTask[];
    onInsertTask: (task: GenerationTask) => void;
    onEditTask: (task: GenerationTask) => void;
    onCopyObjects: () => void;
    onPasteObjects: () => void;
    onCopyToClipboard: () => void;
    onPasteFromClipboard: () => void;
    onDeleteSelectedOrArtboard: () => void;
    onFileAction: (action: string) => void;
    onShareElement: (target: "enhance" | "layers" | "suite/color" | "tv", element: Extract<DesignElement, { kind: "image" }>) => void;
    onAddText: () => void;
    onAddShape: (kind: "rect" | "ellipse" | "line") => void;
    activeTool: ArtCanvasTool;
    onSetActiveTool: (tool: ArtCanvasTool) => void;
    brushColor: string;
    onBrushColorChange: (color: string) => void;
    brushWidth: number;
    onBrushWidthChange: (width: number) => void;
    snapEnabled: boolean;
    onToggleSnap: () => void;
    stageGrid: boolean;
    onToggleStageGrid: () => void;
    stageBg: string;
    onStageBgChange: (color: string) => void;
    showMinimap: boolean;
    onToggleMinimap: () => void;
    customFonts: ArtCustomFont[];
    onRunWorkflow: (prompt: string) => void;
    config: AiConfig;
    agentModels: string[];
    selectedAgentModel: string;
    onAgentModelChange: (model: string) => void;
    imageModels: string[];
    selectedImageModel: string;
    onImageModelChange: (model: string) => void;
    videoModels: string[];
    selectedVideoModel: string;
    onVideoModelChange: (model: string) => void;
    defaultStyle: string;
    onDefaultStyleChange: (style: string) => void;
    autoAttachSelection: boolean;
    onToggleAutoAttachSelection: () => void;
    autoAttachRefs: boolean;
    onToggleAutoAttachRefs: () => void;
    onQuickGenerate: (mode: "image" | "video", prompt: string, aspect: string, duration?: string) => void;
    onExportAction: (action: string) => void;
    onSpawnImageSequence: () => void;
    onNavigateSuiteCraft: () => void;
    onSpawnGeneratorWithPrompt: (mode: "image" | "video", prompt: string) => void;
};

function extractDrawerStorageKey(src?: string): string | undefined {
    const trimmed = src?.trim();
    if (!trimmed) return undefined;
    if (trimmed.startsWith("resource:") || trimmed.startsWith("image:")) return trimmed;
    const match = trimmed.match(/\/resources\/([^/?#]+)\/file(?:$|[?#])/i);
    if (!match) return undefined;
    try {
        const decoded = decodeURIComponent(match[1]);
        if (decoded.startsWith("resource:")) return decoded;
        return decoded ? resourceStorageKey(decoded) : undefined;
    } catch {
        return undefined;
    }
}

export function DesignArtDrawer(props: ArtDrawerProps) {
    const { tab, onClose } = props;
    const artMemStore = useArtXiaoyingStore();
    const [assetSubTab, setAssetSubTab] = useState<"brand" | "character" | "product" | "custom">("brand");
    const [editingBrandKitId, setEditingBrandKitId] = useState<string | null>(null);
    const [editingCatAssetId, setEditingCatAssetId] = useState<string | null>(null);
    const [kitMenuOpen, setKitMenuOpen] = useState(false);
    const [fontPickerOpen, setFontPickerOpen] = useState(false);
    const kitLogoInputRef = useRef<HTMLInputElement>(null);
    const kitPhotoInputRef = useRef<HTMLInputElement>(null);
    const catAssetImgInputRef = useRef<HTMLInputElement>(null);
    const [pinterestSubTab, setPinterestSubTab] = useState<"pins" | "boards">("pins");
    const [pinterestToolsOpen, setPinterestToolsOpen] = useState(false);
    const [clipperSubTab, setClipperSubTab] = useState<"all" | "uncategorized">("all");
    const [clipperAddOpen, setClipperAddOpen] = useState(true);
    const [clipperPluginModalOpen, setClipperPluginModalOpen] = useState(false);
    const clipperExtStatus = useClipperExtensionStatus();
    const [selectedClipUrls, setSelectedClipUrls] = useState<string[]>([]);
    const [refFilter, setRefFilter] = useState<ArtReferenceFilter>("all");
    const [refFilterOpen, setRefFilterOpen] = useState(false);
    const [clipUrlInput, setClipUrlInput] = useState("");
    const [inspoQuery, setInspoQuery] = useState("");
    const [pinterestInput, setPinterestInput] = useState("");
    const [pinterestPins, setPinterestPins] = useState<PinterestPinItem[]>([]);
    const [pinterestBookmark, setPinterestBookmark] = useState("");
    const [pinterestLoading, setPinterestLoading] = useState(false);
    const [pinterestError, setPinterestError] = useState("");
    const [pinterestConnections, setPinterestConnections] = useState<Array<{ input: string; title: string; count: number }>>(() => {
        try {
            const stored = localStorage.getItem("yingce:design:pinterest-connections");
            return stored ? (JSON.parse(stored) as Array<{ input: string; title: string; count: number }>) : [];
        } catch {
            return [];
        }
    });
    const [clippedPage, setClippedPage] = useState<ClippedWebpageResult | null>(null);
    const [clipHistory, setClipHistory] = useState<ClippedWebpageResult[]>(() => {
        try {
            const stored = localStorage.getItem("yingce:design:clip-history");
            return stored ? (JSON.parse(stored) as ClippedWebpageResult[]) : [];
        } catch {
            return [];
        }
    });
    const [clipLoading, setClipLoading] = useState(false);
    const [clipError, setClipError] = useState("");
    const pinterestSearchRef = useRef<HTMLInputElement>(null);
    const clipRequestRef = useRef(0);
    const [openSections, setOpenSections] = useState<Record<string, boolean>>({
        pos: true,
        size: true,
        layout: true,
        ops: false,
        frame: false,
        workflows: true,
        modelStyle: false,
        refSel: false,
        seq: true,
    });
    const [scalePct, setScalePct] = useState(100);
    const [rotDelta, setRotDelta] = useState(0);
    const [quickImgPrompt, setQuickImgPrompt] = useState("");
    const [quickImgRatio, setQuickImgRatio] = useState("1:1");
    const [quickVidPrompt, setQuickVidPrompt] = useState("");
    const [quickVidDuration, setQuickVidDuration] = useState("5");
    const draggedLayerId = useRef<string | null>(null);

    const toggleSection = (key: string) => setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

    const headerTitle: Record<ArtDrawerTab, string> = {
        references: "参考",
        assets: "我的素材",
        pinterest: "Pinterest",
        clipper: "小影剪藏",
        files: "文件",
        tasks: "任务",
        layers: "图层",
        properties: props.propSubTab === "tools" ? "工具" : props.propSubTab === "color" ? "颜色" : props.propSubTab === "view" ? "视图" : "属性",
        tools: "工具与设置",
        "more-tools": props.moreToolsSubTab === "image" ? "生成图像" : props.moreToolsSubTab === "video" ? "视频创作" : props.moreToolsSubTab === "document" ? "生成文件" : "更多工具",
    };

    const filteredRefs = props.references.filter((item) => (refFilter === "all" ? true : item.kind === refFilter));
    const selectedElement = props.selected[0] ?? null;

    const searchPinterest = useCallback(
        async (query = inspoQuery, bookmark?: string) => {
            const normalized = query.trim();
            if (!normalized) return;
            setPinterestLoading(true);
            setPinterestError("");
            try {
                const result = await searchPinterestPins(normalized, bookmark);
                setPinterestPins((current) => (bookmark ? [...current, ...result.items] : result.items));
                setPinterestBookmark(result.bookmark);
                setInspoQuery(normalized);
            } catch (cause) {
                setPinterestError(cause instanceof Error ? cause.message : "Pinterest 搜索失败，请稍后重试。");
            } finally {
                setPinterestLoading(false);
            }
        },
        [inspoQuery],
    );

    const connectPinterest = async (input = pinterestInput) => {
        const normalized = input.trim();
        if (!normalized) return;
        setPinterestLoading(true);
        setPinterestError("");
        try {
            const result = await fetchPinterestBoard(normalized);
            const connection = { input: normalized, title: result.title || result.handle || normalized, count: result.items.length };
            setPinterestConnections((current) => [connection, ...current.filter((item) => item.input !== normalized)].slice(0, 12));
            setPinterestPins(result.items);
            setPinterestBookmark("");
            setPinterestInput("");
        } catch (cause) {
            setPinterestError(cause instanceof Error ? cause.message : "连接 Pinterest 画板失败，请检查输入后重试。");
        } finally {
            setPinterestLoading(false);
        }
    };

    const fetchClip = async (input = clipUrlInput) => {
        const normalized = input.trim();
        if (!normalized) return;
        const requestId = ++clipRequestRef.current;
        setClipLoading(true);
        setClipError("");
        try {
            const result = await clipWebpage(normalized);
            if (requestId !== clipRequestRef.current) return;
            setClippedPage(result);
            setClipHistory((current) => {
                const next = [result, ...current.filter((item) => item.url !== result.url)].slice(0, 20);
                try {
                    localStorage.setItem("yingce:design:clip-history", JSON.stringify(next.map((item) => ({ ...item, images: [] }))));
                } catch {
                    /* current results remain available */
                }
                return next;
            });
        } catch (cause) {
            if (requestId === clipRequestRef.current) setClipError(cause instanceof Error ? cause.message : "网页剪藏失败，请稍后重试。");
        } finally {
            if (requestId === clipRequestRef.current) setClipLoading(false);
        }
    };

    useEffect(() => {
        if (tab === "pinterest" && !pinterestPins.length && !pinterestLoading && !pinterestError) void searchPinterest("极简海报");
    }, [tab, pinterestPins.length, pinterestLoading, pinterestError, searchPinterest]);

    useEffect(() => {
        if (props.initialClipUrl?.trim()) {
            const targetUrl = props.initialClipUrl.trim();
            setClipUrlInput(targetUrl);
            setClipperAddOpen(true);
            props.onClearInitialClipUrl?.();
            void fetchClip(targetUrl);
        }
    }, [props.initialClipUrl]);

    useEffect(() => {
        try {
            localStorage.setItem("yingce:design:pinterest-connections", JSON.stringify(pinterestConnections));
        } catch {
            /* session-only connection state */
        }
    }, [pinterestConnections]);

    return (
        <aside className="art-drawer" aria-label={headerTitle[tab]}>
            <header className="art-drawer-header">
                <h2>{headerTitle[tab]}</h2>
                <div className="art-drawer-header-right">
                    {tab === "references" ? (
                        <div className="art-popover-anchor">
                            <button type="button" className={`art-drawer-icon-btn ${refFilterOpen || refFilter !== "all" ? "is-active" : ""}`} aria-label="按类型筛选" title="按类型筛选" onClick={() => setRefFilterOpen((v) => !v)}>
                                <SlidersHorizontal size={15} />
                            </button>
                            {refFilterOpen ? (
                                <div className="art-popover-menu art-popover-right">
                                    <div className="art-popover-caption">按类型</div>
                                    {(
                                        [
                                            { id: "all", label: "全部" },
                                            { id: "image", label: "图片" },
                                            { id: "video", label: "视频" },
                                            { id: "audio", label: "音频" },
                                            { id: "document", label: "文档" },
                                        ] as const
                                    ).map((opt) => (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            className={`art-popover-item ${refFilter === opt.id ? "is-selected" : ""}`}
                                            onClick={() => {
                                                setRefFilter(opt.id);
                                                setRefFilterOpen(false);
                                            }}
                                        >
                                            <span>{opt.label}</span>
                                            {refFilter === opt.id ? <Check size={13} /> : null}
                                        </button>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                    ) : tab === "pinterest" ? (
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                            <button type="button" className="art-drawer-icon-btn" aria-label="刷新灵感" title="刷新灵感" onClick={() => void searchPinterest(inspoQuery || "极简海报")}>
                                <RefreshCw size={14} className={pinterestLoading ? "is-spin" : ""} />
                            </button>
                            <button type="button" className={`art-drawer-icon-btn ${pinterestToolsOpen ? "is-active" : ""}`} aria-label="连接与搜索" title="连接 Pinterest 账号或搜索" onClick={() => setPinterestToolsOpen((v) => !v)}>
                                <MoreHorizontal size={15} />
                            </button>
                        </div>
                    ) : tab === "clipper" ? (
                        <button
                            type="button"
                            className="art-tiny-btn"
                            title={clipperExtStatus.installed ? "点击查看插件用法或更新扩展包" : "下载安装 Chrome/Edge 网页采集插件"}
                            onClick={() => setClipperPluginModalOpen(true)}
                            style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                ...(clipperExtStatus.installed ? { borderColor: "rgba(34,197,94,0.35)", background: "rgba(34,197,94,0.14)", color: "#86efac" } : {}),
                            }}
                        >
                            {clipperExtStatus.installed ? <Check size={12} /> : <Download size={12} />}
                            <span>{clipperExtStatus.installed ? "插件已就绪" : "插件"}</span>
                        </button>
                    ) : tab === "assets" ? null : (
                        <button type="button" className="art-drawer-icon-btn" aria-label="关闭面板" onClick={onClose}>
                            <X size={15} />
                        </button>
                    )}
                </div>
            </header>

            {/* 属性 4 sub-tabs */}
            {tab === "properties" ? (
                <div className="art-drawer-subtabs" role="tablist" aria-label="属性子面板">
                    {(
                        [
                            { id: "props", label: "属性", icon: SlidersHorizontal },
                            { id: "tools", label: "工具", icon: Wrench },
                            { id: "color", label: "颜色", icon: Palette },
                            { id: "view", label: "视图", icon: Scan },
                        ] as const
                    ).map((item) => {
                        const Icon = item.icon;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                role="tab"
                                aria-selected={props.propSubTab === item.id}
                                className={`art-subtab-btn ${props.propSubTab === item.id ? "is-active" : ""}`}
                                title={item.label}
                                onClick={() => props.onPropSubTabChange(item.id)}
                            >
                                <Icon size={15} />
                            </button>
                        );
                    })}
                </div>
            ) : null}

            {/* 更多工具 4 sub-tabs */}
            {tab === "more-tools" ? (
                <div className="art-drawer-subtabs" role="tablist" aria-label="更多工具子面板">
                    {(
                        [
                            { id: "image", label: "生成图像", icon: ImageIcon },
                            { id: "video", label: "视频创作", icon: Film },
                            { id: "document", label: "生成文件", icon: FileText },
                            { id: "more", label: "更多工具", icon: Shapes },
                        ] as const
                    ).map((item) => {
                        const Icon = item.icon;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                role="tab"
                                aria-selected={props.moreToolsSubTab === item.id}
                                className={`art-subtab-btn ${props.moreToolsSubTab === item.id ? "is-active" : ""}`}
                                title={item.label}
                                onClick={() => props.onMoreToolsSubTabChange(item.id)}
                            >
                                <Icon size={15} />
                            </button>
                        );
                    })}
                </div>
            ) : null}

            <div className="art-drawer-body">
                {/* 1. 参考 */}
                {tab === "references" ? (
                    filteredRefs.length === 0 ? (
                        <div className="art-ref-empty">
                            <svg className="art-ref-illustration" viewBox="0 0 112 76" fill="none" aria-hidden="true">
                                <rect x="12" y="14" width="32" height="44" rx="4" transform="rotate(-12 12 14)" fill="#f4f4f6" />
                                <rect x="18" y="21" width="12" height="10" rx="2" transform="rotate(-12 18 21)" fill="#ef4444" />
                                <rect x="64" y="10" width="34" height="46" rx="4" transform="rotate(10 64 10)" fill="#d4d4d8" />
                                <path d="M68 38 C74 30, 82 44, 92 34 L90 52 L65 50 Z" fill="#27272a" />
                                <rect x="34" y="8" width="40" height="54" rx="5" fill="#ffffff" />
                                <circle cx="54" cy="36" r="15" fill="#1d4ed8" />
                                <path d="M44 54 C46 39, 62 39, 64 54" fill="#0f172a" />
                                <circle cx="54" cy="28" r="5" fill="#f8fafc" />
                            </svg>
                            <h3>从参考素材开始</h3>
                            <p>在对话或画布中上传的文件会出现在这里。</p>
                            <div className="art-ref-actions">
                                <button type="button" className="art-pill-btn" onClick={props.onUploadFileClick}>
                                    <Upload size={14} />
                                    上传文件
                                </button>
                                <button type="button" className="art-pill-btn" onClick={() => props.onOpenModal("web-link")}>
                                    <Link2 size={14} />
                                    链接
                                </button>
                                <button type="button" className="art-pill-btn" onClick={props.onOpenAssetPicker}>
                                    <Sparkles size={14} />
                                    选择素材
                                </button>
                                <button type="button" className="art-pill-btn" onClick={() => props.onSelectTab("pinterest")}>
                                    <Globe size={14} />
                                    连接器
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="art-drawer-stack">
                            <div className="art-mini-toolbar">
                                <button type="button" className="art-mini-btn" onClick={props.onUploadFileClick}>
                                    <Upload size={13} />
                                    上传
                                </button>
                                <button type="button" className="art-mini-btn" onClick={() => props.onOpenModal("web-link")}>
                                    <Link2 size={13} />
                                    链接
                                </button>
                                <button type="button" className="art-mini-btn" onClick={props.onOpenAssetPicker}>
                                    <FolderOpen size={13} />
                                    素材
                                </button>
                            </div>
                            <div className="art-ref-grid">
                                {filteredRefs.map((item) => {
                                    const refStorageKey = extractDrawerStorageKey(item.src);
                                    const refResolvedSrc = resolveResourceUrl(item.src, item.src);
                                    return (
                                        <article key={item.id} className={`art-ref-card ${item.selectedForRound ? "is-selected" : ""}`}>
                                            <div className="art-ref-thumb" onClick={() => props.onInsertReferenceToCanvas(item)}>
                                                {item.kind === "image" && item.src ? (
                                                    refStorageKey ? (
                                                        <CachedResourceImage
                                                            storageKey={refStorageKey}
                                                            src={refResolvedSrc}
                                                            variant="thumbnail"
                                                            alt={item.name}
                                                            fallback={
                                                                <div className="art-ref-doc-icon">
                                                                    <ImageIcon size={20} />
                                                                </div>
                                                            }
                                                        />
                                                    ) : (
                                                        <img src={refResolvedSrc} alt={item.name} decoding="async" />
                                                    )
                                                ) : (
                                                    <div className="art-ref-doc-icon">
                                                        <Globe size={20} />
                                                    </div>
                                                )}
                                                <button
                                                    type="button"
                                                    className="art-ref-remove-btn"
                                                    aria-label="移除参考"
                                                    title="移除参考"
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        props.onRemoveReference(item.id);
                                                    }}
                                                >
                                                    <X size={12} />
                                                </button>
                                            </div>
                                            <div className="art-ref-meta">
                                                <span title={item.name}>{item.name}</span>
                                                <div className="art-ref-card-actions">
                                                    <button type="button" className={`art-tiny-btn ${item.selectedForRound ? "is-active" : ""}`} title="选入本轮对话参考" onClick={() => props.onToggleRefForRound(item.id)}>
                                                        {item.selectedForRound ? "已选" : "引用"}
                                                    </button>
                                                    <button type="button" className="art-tiny-btn" title="插入画布" onClick={() => props.onInsertReferenceToCanvas(item)}>
                                                        入画布
                                                    </button>
                                                </div>
                                            </div>
                                        </article>
                                    );
                                })}
                            </div>
                        </div>
                    )
                ) : null}

                {/* 2. 我的素材 (1:1 Original Lovart 2.0 Creation & Detail UI — Image 3 `media_1795684491159_7678e0f9.png`) */}
                {tab === "assets" ? (
                    <div className="art-drawer-stack" style={{ minHeight: "100%", display: "flex", flexDirection: "column" }}>
                        <input
                            ref={kitLogoInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            hidden
                            onChange={(e) => {
                                const files = Array.from(e.target.files || []);
                                e.target.value = "";
                                const kit = artMemStore.brandKits.find((k) => k.id === editingBrandKitId);
                                if (!kit || !files.length) return;
                                files.forEach((f) => {
                                    const reader = new FileReader();
                                    reader.onload = () => {
                                        if (typeof reader.result === "string") {
                                            const latest = useArtXiaoyingStore.getState().brandKits.find((k) => k.id === kit.id);
                                            const logos = [...(latest?.logos || []), reader.result];
                                            artMemStore.updateBrandKit(kit.id, { logos, logoUrl: logos[0] });
                                        }
                                    };
                                    reader.readAsDataURL(f);
                                });
                            }}
                        />
                        <input
                            ref={kitPhotoInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            hidden
                            onChange={(e) => {
                                const files = Array.from(e.target.files || []);
                                e.target.value = "";
                                const kit = artMemStore.brandKits.find((k) => k.id === editingBrandKitId);
                                if (!kit || !files.length) return;
                                files.forEach((f) => {
                                    const reader = new FileReader();
                                    reader.onload = () => {
                                        if (typeof reader.result === "string") {
                                            const latest = useArtXiaoyingStore.getState().brandKits.find((k) => k.id === kit.id);
                                            const photos = [...(latest?.photos || []), reader.result];
                                            artMemStore.updateBrandKit(kit.id, { photos });
                                        }
                                    };
                                    reader.readAsDataURL(f);
                                });
                            }}
                        />
                        <input
                            ref={catAssetImgInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            hidden
                            onChange={(e) => {
                                const files = Array.from(e.target.files || []);
                                e.target.value = "";
                                const target = artMemStore.categorizedAssets.find((a) => a.id === editingCatAssetId);
                                if (!target || !files.length) return;
                                files.forEach((f) => {
                                    const reader = new FileReader();
                                    reader.onload = () => {
                                        if (typeof reader.result === "string") {
                                            const latest = useArtXiaoyingStore.getState().categorizedAssets.find((a) => a.id === target.id);
                                            const imgs = [...(latest?.images || (latest?.url ? [latest.url] : [])), reader.result];
                                            artMemStore.updateCategorizedAsset(target.id, { url: imgs[0] || reader.result, images: imgs });
                                        }
                                    };
                                    reader.readAsDataURL(f);
                                });
                            }}
                        />

                        <div className="lovart-drawer-text-tabs">
                            {(
                                [
                                    ["brand", "品牌套件"],
                                    ["character", "角色"],
                                    ["product", "产品"],
                                    ["custom", "自定义"],
                                ] as const
                            ).map(([id, label]) => (
                                <button
                                    key={id}
                                    type="button"
                                    className={assetSubTab === id ? "is-active" : ""}
                                    onClick={() => {
                                        setAssetSubTab(id);
                                        setEditingBrandKitId(null);
                                        setEditingCatAssetId(null);
                                    }}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>

                        {assetSubTab === "brand"
                            ? (() => {
                                  const editingKit = editingBrandKitId ? artMemStore.brandKits.find((k) => k.id === editingBrandKitId) || null : null;
                                  if (editingKit) {
                                      const kitLogos = editingKit.logos || (editingKit.logoUrl ? [editingKit.logoUrl] : []);
                                      const kitFonts = editingKit.fonts || (editingKit.headingFont ? [editingKit.headingFont] : []);
                                      const kitPhotos = editingKit.photos || [];
                                      return (
                                          <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 420 }}>
                                              {/* `< 未命名` + `...` row */}
                                              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 0 12px" }}>
                                                  <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
                                                      <button
                                                          type="button"
                                                          className="art-drawer-icon-btn"
                                                          aria-label="返回品牌套件列表"
                                                          onClick={() => {
                                                              setEditingBrandKitId(null);
                                                              setKitMenuOpen(false);
                                                          }}
                                                      >
                                                          <ChevronRight size={15} style={{ transform: "rotate(180deg)" }} />
                                                      </button>
                                                      <input
                                                          value={editingKit.name}
                                                          onChange={(e) => artMemStore.updateBrandKit(editingKit.id, { name: e.target.value })}
                                                          placeholder="未命名"
                                                          style={{ flex: 1, minWidth: 0, background: "transparent", border: 0, outline: "none", color: "#fff", fontSize: 13.5, fontWeight: 600 }}
                                                      />
                                                  </div>
                                                  <div style={{ position: "relative" }}>
                                                      <button type="button" className="art-drawer-icon-btn" aria-label="更多操作" onClick={() => setKitMenuOpen((v) => !v)}>
                                                          <MoreHorizontal size={15} />
                                                      </button>
                                                      {kitMenuOpen ? (
                                                          <div className="art-popover-menu art-popover-right" style={{ top: 28, right: 0, width: 132 }}>
                                                              <button
                                                                  type="button"
                                                                  className="art-popover-item"
                                                                  onClick={() => {
                                                                      setKitMenuOpen(false);
                                                                      artMemStore.removeBrandKit(editingKit.id);
                                                                      setEditingBrandKitId(null);
                                                                  }}
                                                                  style={{ color: "#f87171" }}
                                                              >
                                                                  <Trash2 size={13} />
                                                                  <span>删除套件</span>
                                                              </button>
                                                          </div>
                                                      ) : null}
                                                  </div>
                                              </div>

                                              {/* 描述 */}
                                              <div style={{ paddingBottom: 14, borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
                                                  <div style={{ fontSize: 12.5, fontWeight: 600, color: "#f4f4f5", marginBottom: 8 }}>描述</div>
                                                  <input
                                                      value={editingKit.tagline}
                                                      onChange={(e) => artMemStore.updateBrandKit(editingKit.id, { tagline: e.target.value })}
                                                      placeholder="添加描述..."
                                                      style={{
                                                          width: "100%",
                                                          height: 36,
                                                          borderRadius: 9,
                                                          border: "1px solid rgba(255,255,255,0.06)",
                                                          background: "rgba(255,255,255,0.05)",
                                                          color: "#f4f4f5",
                                                          padding: "0 11px",
                                                          fontSize: 12.5,
                                                          outline: "none",
                                                      }}
                                                  />
                                              </div>

                                              {/* Logo */}
                                              <div style={{ padding: "14px 0", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
                                                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                                      <span style={{ fontSize: 12.5, fontWeight: 600, color: "#f4f4f5" }}>Logo</span>
                                                      <button
                                                          type="button"
                                                          onClick={() => kitLogoInputRef.current?.click()}
                                                          style={{ display: "inline-flex", alignItems: "center", gap: 4, border: 0, background: "transparent", color: "rgba(255,255,255,0.68)", fontSize: 12, cursor: "pointer" }}
                                                      >
                                                          <Plus size={13} />
                                                          <span>添加</span>
                                                      </button>
                                                  </div>
                                                  {kitLogos.length > 0 ? (
                                                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
                                                          {kitLogos.map((logo, idx) => (
                                                              <div key={idx} style={{ position: "relative", width: 52, height: 52, borderRadius: 8, overflow: "hidden", border: "1px solid rgba(255,255,255,0.12)", background: "#141417" }}>
                                                                  <img src={logo} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                                                                  <button
                                                                      type="button"
                                                                      onClick={() => {
                                                                          const nextLogos = kitLogos.filter((_, i) => i !== idx);
                                                                          artMemStore.updateBrandKit(editingKit.id, { logos: nextLogos, logoUrl: nextLogos[0] });
                                                                      }}
                                                                      style={{
                                                                          position: "absolute",
                                                                          top: 2,
                                                                          right: 2,
                                                                          width: 16,
                                                                          height: 16,
                                                                          borderRadius: 999,
                                                                          border: 0,
                                                                          background: "rgba(0,0,0,0.7)",
                                                                          color: "#fff",
                                                                          display: "grid",
                                                                          placeItems: "center",
                                                                          cursor: "pointer",
                                                                      }}
                                                                  >
                                                                      <X size={10} />
                                                                  </button>
                                                              </div>
                                                          ))}
                                                      </div>
                                                  ) : null}
                                              </div>

                                              {/* 颜色 */}
                                              <div style={{ padding: "14px 0", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
                                                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                                      <span style={{ fontSize: 12.5, fontWeight: 600, color: "#f4f4f5" }}>颜色</span>
                                                      <button
                                                          type="button"
                                                          onClick={() => {
                                                              const paletteDefaults = ["#18181b", "#3b82f6", "#f59e0b", "#10b981", "#f4f4f5"];
                                                              const nextCol = paletteDefaults[editingKit.colors.length % paletteDefaults.length] || "#6366f1";
                                                              artMemStore.updateBrandKit(editingKit.id, { colors: [...editingKit.colors, nextCol] });
                                                          }}
                                                          style={{ display: "inline-flex", alignItems: "center", gap: 4, border: 0, background: "transparent", color: "rgba(255,255,255,0.68)", fontSize: 12, cursor: "pointer" }}
                                                      >
                                                          <Plus size={13} />
                                                          <span>添加</span>
                                                      </button>
                                                  </div>
                                                  {editingKit.colors.length > 0 ? (
                                                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
                                                          {editingKit.colors.map((col, idx) => (
                                                              <label
                                                                  key={idx}
                                                                  style={{
                                                                      display: "inline-flex",
                                                                      alignItems: "center",
                                                                      gap: 6,
                                                                      padding: "4px 8px 4px 5px",
                                                                      borderRadius: 8,
                                                                      background: "rgba(255,255,255,0.05)",
                                                                      border: "1px solid rgba(255,255,255,0.1)",
                                                                      fontSize: 11.5,
                                                                      cursor: "pointer",
                                                                  }}
                                                              >
                                                                  <input
                                                                      type="color"
                                                                      value={col}
                                                                      onChange={(e) => {
                                                                          const next = [...editingKit.colors];
                                                                          next[idx] = e.target.value;
                                                                          artMemStore.updateBrandKit(editingKit.id, { colors: next });
                                                                      }}
                                                                      style={{ width: 18, height: 18, border: 0, padding: 0, background: "transparent", cursor: "pointer" }}
                                                                  />
                                                                  <span style={{ color: "rgba(255,255,255,0.82)", fontFamily: "monospace" }}>{col.toUpperCase()}</span>
                                                                  <button
                                                                      type="button"
                                                                      onClick={(e) => {
                                                                          e.preventDefault();
                                                                          artMemStore.updateBrandKit(editingKit.id, { colors: editingKit.colors.filter((_, i) => i !== idx) });
                                                                      }}
                                                                      style={{ border: 0, background: "transparent", color: "rgba(255,255,255,0.45)", padding: 0, cursor: "pointer" }}
                                                                  >
                                                                      <X size={11} />
                                                                  </button>
                                                              </label>
                                                          ))}
                                                      </div>
                                                  ) : null}
                                              </div>

                                              {/* 字体 */}
                                              <div style={{ padding: "14px 0", borderBottom: "1px solid rgba(255,255,255,0.07)", position: "relative" }}>
                                                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                                      <span style={{ fontSize: 12.5, fontWeight: 600, color: "#f4f4f5" }}>字体</span>
                                                      <button
                                                          type="button"
                                                          onClick={() => setFontPickerOpen((v) => !v)}
                                                          style={{ display: "inline-flex", alignItems: "center", gap: 4, border: 0, background: "transparent", color: "rgba(255,255,255,0.68)", fontSize: 12, cursor: "pointer" }}
                                                      >
                                                          <Plus size={13} />
                                                          <span>添加</span>
                                                      </button>
                                                  </div>
                                                  {fontPickerOpen ? (
                                                      <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 6, padding: 8, borderRadius: 10, background: "#161619", border: "1px solid rgba(255,255,255,0.1)" }}>
                                                          {["PingFang SC", "Songti SC", "Helvetica Neue", "Georgia", "Playfair Display", "Inter"].map((fn) => (
                                                              <button
                                                                  key={fn}
                                                                  type="button"
                                                                  onClick={() => {
                                                                      const nextFonts = Array.from(new Set([...kitFonts, fn]));
                                                                      artMemStore.updateBrandKit(editingKit.id, { fonts: nextFonts, headingFont: nextFonts[0] || fn });
                                                                      setFontPickerOpen(false);
                                                                  }}
                                                                  className="art-tiny-btn"
                                                              >
                                                                  {fn}
                                                              </button>
                                                          ))}
                                                      </div>
                                                  ) : null}
                                                  {kitFonts.length > 0 ? (
                                                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                                                          {kitFonts.map((fn) => (
                                                              <span
                                                                  key={fn}
                                                                  style={{
                                                                      display: "inline-flex",
                                                                      alignItems: "center",
                                                                      gap: 6,
                                                                      padding: "4px 9px",
                                                                      borderRadius: 7,
                                                                      background: "rgba(255,255,255,0.05)",
                                                                      border: "1px solid rgba(255,255,255,0.09)",
                                                                      fontSize: 12,
                                                                  }}
                                                              >
                                                                  <span>{fn}</span>
                                                                  <button
                                                                      type="button"
                                                                      onClick={() => {
                                                                          const nextFonts = kitFonts.filter((item) => item !== fn);
                                                                          artMemStore.updateBrandKit(editingKit.id, { fonts: nextFonts, headingFont: nextFonts[0] || "" });
                                                                      }}
                                                                      style={{ border: 0, background: "transparent", color: "rgba(255,255,255,0.45)", padding: 0, cursor: "pointer" }}
                                                                  >
                                                                      <X size={11} />
                                                                  </button>
                                                              </span>
                                                          ))}
                                                      </div>
                                                  ) : null}
                                              </div>

                                              {/* 照片 */}
                                              <div style={{ padding: "14px 0", flex: 1 }}>
                                                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                                      <span style={{ fontSize: 12.5, fontWeight: 600, color: "#f4f4f5" }}>照片</span>
                                                      <button
                                                          type="button"
                                                          onClick={() => kitPhotoInputRef.current?.click()}
                                                          style={{ display: "inline-flex", alignItems: "center", gap: 4, border: 0, background: "transparent", color: "rgba(255,255,255,0.68)", fontSize: 12, cursor: "pointer" }}
                                                      >
                                                          <Plus size={13} />
                                                          <span>添加</span>
                                                      </button>
                                                  </div>
                                                  {kitPhotos.length > 0 ? (
                                                      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginTop: 10 }}>
                                                          {kitPhotos.map((ph, idx) => (
                                                              <div key={idx} style={{ position: "relative", aspectRatio: "1", borderRadius: 8, overflow: "hidden", border: "1px solid rgba(255,255,255,0.1)" }}>
                                                                  <img src={ph} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                                                                  <button
                                                                      type="button"
                                                                      onClick={() => artMemStore.updateBrandKit(editingKit.id, { photos: kitPhotos.filter((_, i) => i !== idx) })}
                                                                      style={{
                                                                          position: "absolute",
                                                                          top: 3,
                                                                          right: 3,
                                                                          width: 16,
                                                                          height: 16,
                                                                          borderRadius: 999,
                                                                          border: 0,
                                                                          background: "rgba(0,0,0,0.7)",
                                                                          color: "#fff",
                                                                          display: "grid",
                                                                          placeItems: "center",
                                                                          cursor: "pointer",
                                                                      }}
                                                                  >
                                                                      <X size={10} />
                                                                  </button>
                                                              </div>
                                                          ))}
                                                      </div>
                                                  ) : null}
                                              </div>

                                              {/* Sticky Bottom White CTA: `添加到对话` (1:1 Image 3) */}
                                              <div style={{ paddingTop: 12, borderTop: "1px solid rgba(255,255,255,0.08)", marginTop: "auto" }}>
                                                  <button
                                                      type="button"
                                                      onClick={() => {
                                                          const summary = `请遵循品牌套件「${editingKit.name || "未命名"}」：${editingKit.tagline ? `${editingKit.tagline}；` : ""}${editingKit.colors.length ? `品牌色 ${editingKit.colors.join(" / ")}；` : ""}${kitFonts.length ? `标准字体 ${kitFonts.join("、")}。` : ""}`;
                                                          const imgs = [
                                                              ...kitLogos.map((url, i) => ({ url, name: `${editingKit.name || "品牌"}-Logo${i + 1}` })),
                                                              ...kitPhotos.slice(0, 3).map((url, i) => ({ url, name: `${editingKit.name || "品牌"}-参考${i + 1}` })),
                                                          ];
                                                          props.onInjectAssetContext?.(summary, imgs);
                                                      }}
                                                      style={{
                                                          width: "100%",
                                                          height: 36,
                                                          borderRadius: 10,
                                                          border: 0,
                                                          background: "#ffffff",
                                                          color: "#111113",
                                                          fontSize: 13,
                                                          fontWeight: 600,
                                                          cursor: "pointer",
                                                      }}
                                                  >
                                                      添加到对话
                                                  </button>
                                              </div>
                                          </div>
                                      );
                                  }

                                  return (
                                      <div className="art-drawer-stack">
                                          <button
                                              type="button"
                                              className="lovart-dashed-create-btn"
                                              onClick={() => {
                                                  const created = artMemStore.addBrandKit({
                                                      name: "未命名",
                                                      tagline: "",
                                                      colors: [],
                                                      headingFont: "",
                                                      bodyFont: "",
                                                      logos: [],
                                                      fonts: [],
                                                      photos: [],
                                                  });
                                                  setEditingBrandKitId(created.id);
                                              }}
                                          >
                                              <Plus size={14} />
                                              <span>创建品牌套件</span>
                                          </button>

                                          {artMemStore.brandKits.map((kit) => (
                                              <div key={kit.id} onClick={() => setEditingBrandKitId(kit.id)} style={{ padding: 12, borderRadius: 12, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", cursor: "pointer" }}>
                                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                                                      <strong style={{ fontSize: 13 }}>{kit.name || "未命名"}</strong>
                                                      <ChevronRight size={14} style={{ opacity: 0.5 }} />
                                                  </div>
                                                  {kit.tagline ? <p style={{ fontSize: 11.5, color: "rgba(255,255,255,0.5)", margin: "0 0 8px" }}>{kit.tagline}</p> : null}
                                                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                                      <div style={{ display: "flex", gap: 5 }}>
                                                          {kit.colors.map((c, idx) => (
                                                              <span key={idx} style={{ width: 18, height: 18, borderRadius: 5, background: c, border: "1px solid rgba(255,255,255,0.2)" }} />
                                                          ))}
                                                      </div>
                                                      <button
                                                          type="button"
                                                          className="art-tiny-btn"
                                                          onClick={(e) => {
                                                              e.stopPropagation();
                                                              const summary = `请遵循品牌套件「${kit.name || "未命名"}」${kit.colors.length ? `（品牌色 ${kit.colors.join(" / ")}）` : ""}进行创作：`;
                                                              const imgs = [...(kit.logos || []).map((url) => ({ url, name: `${kit.name}-Logo` })), ...(kit.photos || []).slice(0, 2).map((url) => ({ url, name: `${kit.name}-视觉` }))];
                                                              props.onInjectAssetContext?.(summary, imgs);
                                                          }}
                                                      >
                                                          添加到对话
                                                      </button>
                                                  </div>
                                              </div>
                                          ))}
                                      </div>
                                  );
                              })()
                            : (() => {
                                  const catLabel = assetSubTab === "character" ? "角色" : assetSubTab === "product" ? "产品" : "自定义素材";
                                  const editingAsset = editingCatAssetId ? artMemStore.categorizedAssets.find((a) => a.id === editingCatAssetId) || null : null;
                                  if (editingAsset) {
                                      const imgs = editingAsset.images || (editingAsset.url ? [editingAsset.url] : []);
                                      return (
                                          <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 400 }}>
                                              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 0 12px" }}>
                                                  <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1 }}>
                                                      <button type="button" className="art-drawer-icon-btn" onClick={() => setEditingCatAssetId(null)}>
                                                          <ChevronRight size={15} style={{ transform: "rotate(180deg)" }} />
                                                      </button>
                                                      <input
                                                          value={editingAsset.name}
                                                          onChange={(e) => artMemStore.updateCategorizedAsset(editingAsset.id, { name: e.target.value })}
                                                          placeholder="未命名"
                                                          style={{ flex: 1, background: "transparent", border: 0, outline: "none", color: "#fff", fontSize: 13.5, fontWeight: 600 }}
                                                      />
                                                  </div>
                                                  <button
                                                      type="button"
                                                      className="art-drawer-icon-btn"
                                                      title="删除素材"
                                                      onClick={() => {
                                                          artMemStore.removeCategorizedAsset(editingAsset.id);
                                                          setEditingCatAssetId(null);
                                                      }}
                                                  >
                                                      <Trash2 size={13} />
                                                  </button>
                                              </div>

                                              <div style={{ paddingBottom: 14, borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
                                                  <div style={{ fontSize: 12.5, fontWeight: 600, color: "#f4f4f5", marginBottom: 8 }}>描述</div>
                                                  <input
                                                      value={editingAsset.note || ""}
                                                      onChange={(e) => artMemStore.updateCategorizedAsset(editingAsset.id, { note: e.target.value })}
                                                      placeholder={`添加${catLabel}特征或外观说明...`}
                                                      style={{
                                                          width: "100%",
                                                          height: 36,
                                                          borderRadius: 9,
                                                          border: "1px solid rgba(255,255,255,0.06)",
                                                          background: "rgba(255,255,255,0.05)",
                                                          color: "#f4f4f5",
                                                          padding: "0 11px",
                                                          fontSize: 12.5,
                                                          outline: "none",
                                                      }}
                                                  />
                                              </div>

                                              <div style={{ padding: "14px 0", flex: 1 }}>
                                                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                                      <span style={{ fontSize: 12.5, fontWeight: 600, color: "#f4f4f5" }}>参考照片</span>
                                                      <button
                                                          type="button"
                                                          onClick={() => catAssetImgInputRef.current?.click()}
                                                          style={{ display: "inline-flex", alignItems: "center", gap: 4, border: 0, background: "transparent", color: "rgba(255,255,255,0.68)", fontSize: 12, cursor: "pointer" }}
                                                      >
                                                          <Plus size={13} />
                                                          <span>添加</span>
                                                      </button>
                                                  </div>
                                                  {imgs.length > 0 ? (
                                                      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginTop: 10 }}>
                                                          {imgs.map((imgUrl, idx) => (
                                                              <div key={idx} style={{ position: "relative", aspectRatio: "1", borderRadius: 8, overflow: "hidden", border: "1px solid rgba(255,255,255,0.12)" }}>
                                                                  <img src={imgUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                                                                  <button
                                                                      type="button"
                                                                      onClick={() => {
                                                                          const nextImgs = imgs.filter((_, i) => i !== idx);
                                                                          artMemStore.updateCategorizedAsset(editingAsset.id, { images: nextImgs, url: nextImgs[0] || "" });
                                                                      }}
                                                                      style={{
                                                                          position: "absolute",
                                                                          top: 3,
                                                                          right: 3,
                                                                          width: 16,
                                                                          height: 16,
                                                                          borderRadius: 999,
                                                                          border: 0,
                                                                          background: "rgba(0,0,0,0.7)",
                                                                          color: "#fff",
                                                                          display: "grid",
                                                                          placeItems: "center",
                                                                          cursor: "pointer",
                                                                      }}
                                                                  >
                                                                      <X size={10} />
                                                                  </button>
                                                              </div>
                                                          ))}
                                                      </div>
                                                  ) : (
                                                      <p style={{ fontSize: 12, color: "rgba(255,255,255,0.42)", marginTop: 12 }}>点击右上角「+ 添加」上传多角度参考图，保持生成一致性。</p>
                                                  )}
                                              </div>

                                              <div style={{ paddingTop: 12, borderTop: "1px solid rgba(255,255,255,0.08)", marginTop: "auto" }}>
                                                  <button
                                                      type="button"
                                                      onClick={() => {
                                                          const summary = `请严格保持${catLabel}「${editingAsset.name || "未命名"}」外观特征一致${editingAsset.note ? `（${editingAsset.note}）` : ""}：`;
                                                          props.onInjectAssetContext?.(
                                                              summary,
                                                              imgs.slice(0, 4).map((url, i) => ({ url, name: `${editingAsset.name || catLabel}-${i + 1}` })),
                                                          );
                                                      }}
                                                      style={{ width: "100%", height: 36, borderRadius: 10, border: 0, background: "#ffffff", color: "#111113", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
                                                  >
                                                      添加到对话
                                                  </button>
                                              </div>
                                          </div>
                                      );
                                  }

                                  const items = artMemStore.categorizedAssets.filter((a) => a.category === assetSubTab);
                                  return (
                                      <div className="art-drawer-stack">
                                          <button
                                              type="button"
                                              className="lovart-dashed-create-btn"
                                              onClick={() => {
                                                  const created = artMemStore.addCategorizedAsset({
                                                      category: assetSubTab,
                                                      name: "未命名",
                                                      url: "",
                                                      images: [],
                                                      note: "",
                                                  });
                                                  setEditingCatAssetId(created.id);
                                              }}
                                          >
                                              <Plus size={14} />
                                              <span>创建{catLabel}</span>
                                          </button>

                                          {items.length > 0 ? (
                                              <div className="art-asset-grid">
                                                  {items.map((item) => (
                                                      <div key={item.id} className="art-asset-tile" onClick={() => setEditingCatAssetId(item.id)} style={{ cursor: "pointer", textAlign: "left" }}>
                                                          <div className="art-asset-thumb">{item.url ? <img src={item.url} alt={item.name} /> : <ImageIcon size={20} style={{ opacity: 0.45 }} />}</div>
                                                          <span>{item.name || "未命名"}</span>
                                                      </div>
                                                  ))}
                                              </div>
                                          ) : null}

                                          {assetSubTab === "custom" ? (
                                              <>
                                                  <div className="art-search-box" style={{ marginTop: 4 }}>
                                                      <Search size={14} />
                                                      <input value={props.assetSearch} onChange={(e) => props.onAssetSearchChange(e.target.value)} placeholder="搜索影策云端资产库..." />
                                                  </div>
                                                  <button type="button" className="art-pill-btn" onClick={props.onOpenAssetPicker}>
                                                      <FolderOpen size={14} />
                                                      打开完整资产库
                                                  </button>
                                                  {props.assets.length ? (
                                                      <div className="art-asset-grid">
                                                          {props.assets.slice(0, 12).map((asset) => {
                                                              const assetStorageKey = asset.data.storageKey || extractDrawerStorageKey(asset.coverUrl || asset.data.dataUrl);
                                                              const assetFallbackSrc = resolveResourceUrl(asset.data.storageKey, asset.coverUrl || asset.data.dataUrl || "");
                                                              return (
                                                                  <button key={asset.id} type="button" className="art-asset-tile" title={asset.title} onClick={() => props.onInsertAsset(asset)}>
                                                                      <div className="art-asset-thumb">
                                                                          <CachedResourceImage
                                                                              storageKey={assetStorageKey}
                                                                              src={assetFallbackSrc}
                                                                              variant="thumbnail"
                                                                              alt={asset.title}
                                                                              fallback={
                                                                                  <div className="art-ref-doc-icon">
                                                                                      <ImageIcon size={20} />
                                                                                  </div>
                                                                              }
                                                                          />
                                                                      </div>
                                                                      <span>{asset.title}</span>
                                                                  </button>
                                                              );
                                                          })}
                                                      </div>
                                                  ) : null}
                                              </>
                                          ) : null}
                                      </div>
                                  );
                              })()}
                    </div>
                ) : null}

                {/* 3. Pinterest (`14_top_3_pinterest.png`) */}
                {tab === "pinterest" ? (
                    <div className="art-drawer-stack">
                        <div className="lovart-drawer-text-tabs">
                            <button type="button" className={pinterestSubTab === "pins" ? "is-active" : ""} onClick={() => setPinterestSubTab("pins")}>
                                Pins
                            </button>
                            <button type="button" className={pinterestSubTab === "boards" ? "is-active" : ""} onClick={() => setPinterestSubTab("boards")}>
                                Boards
                            </button>
                        </div>

                        {pinterestToolsOpen || pinterestSubTab === "boards" ? (
                            <div className="art-drawer-stack" style={{ paddingBottom: 6, borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
                                <div className="art-field">
                                    <span>连接 Pinterest 账号 / 画板</span>
                                    <input
                                        value={pinterestInput}
                                        onChange={(event) => setPinterestInput(event.target.value)}
                                        placeholder="用户名、pinterest.com/... 或 pin.it/..."
                                        onKeyDown={(event) => {
                                            if (event.key === "Enter") void connectPinterest();
                                        }}
                                    />
                                </div>
                                <div className="art-row-btns">
                                    <button type="button" className="art-mini-btn art-select-grow" disabled={!pinterestInput.trim() || pinterestLoading} onClick={() => void connectPinterest()}>
                                        <Link2 size={13} />
                                        {pinterestLoading ? "正在连接…" : "连接并拉取"}
                                    </button>
                                </div>
                                {pinterestConnections.length ? (
                                    <div className="art-tag-wrap" aria-label="已连接的 Pinterest 画板">
                                        {pinterestConnections.map((connection) => (
                                            <button key={connection.input} type="button" className="art-tiny-btn" title={`刷新 ${connection.title}`} disabled={pinterestLoading} onClick={() => void connectPinterest(connection.input)}>
                                                {connection.title} · {connection.count}
                                            </button>
                                        ))}
                                    </div>
                                ) : null}
                                <form
                                    className="art-search-box"
                                    onSubmit={(event) => {
                                        event.preventDefault();
                                        void searchPinterest();
                                    }}
                                >
                                    <Search size={14} />
                                    <input ref={pinterestSearchRef} value={inspoQuery} onChange={(event) => setInspoQuery(event.target.value)} placeholder="搜索 Pinterest 灵感…" />
                                    <button type="submit" aria-label="搜索 Pinterest" disabled={!inspoQuery.trim() || pinterestLoading}>
                                        <Search size={14} />
                                    </button>
                                </form>
                                <div className="art-tag-wrap" aria-label="热门设计灵感">
                                    {["极简海报", "包装设计", "时尚人像", "建筑空间", "UI 界面", "字体排版", "3D 材质"].map((query) => (
                                        <button
                                            key={query}
                                            type="button"
                                            className="art-tiny-btn"
                                            onClick={() => {
                                                setInspoQuery(query);
                                                void searchPinterest(query);
                                            }}
                                        >
                                            {query}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ) : null}

                        <p className="art-muted-copy" style={{ margin: "-2px 0 4px", fontSize: 11.5 }}>
                            来自你的 Pinterest 收藏 · 版权归原作者所有
                        </p>

                        {pinterestError && pinterestToolsOpen ? (
                            <p className="art-err-text" role="alert">
                                {pinterestError}
                            </p>
                        ) : null}

                        {pinterestPins.length > 0 ? (
                            <div className="lovart-masonry-2col">
                                {pinterestPins.map((pin, index) => (
                                    <article key={pin.id} className="lovart-masonry-pin" onClick={() => props.onClipImage(pin.proxyImageUrl || pin.proxyThumbUrl, pin.title || "Pinterest 灵感", true, pin.width, pin.height)}>
                                        <img
                                            src={pin.proxyThumbUrl || pin.proxyImageUrl}
                                            alt={pin.title || "Pinterest 灵感"}
                                            loading={index < 8 ? "eager" : "lazy"}
                                            decoding="async"
                                            onError={(event) => {
                                                const card = event.currentTarget.closest<HTMLElement>(".lovart-masonry-pin");
                                                if (card) card.style.display = "none";
                                            }}
                                        />
                                        <div className="lovart-masonry-pin-hover">
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    props.onClipImage(pin.proxyThumbUrl || pin.proxyImageUrl, pin.title || "Pinterest 灵感", false, pin.width, pin.height);
                                                }}
                                            >
                                                引用
                                            </button>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    props.onClipImage(pin.proxyImageUrl || pin.proxyThumbUrl, pin.title || "Pinterest 灵感", true, pin.width, pin.height);
                                                }}
                                            >
                                                入画布
                                            </button>
                                        </div>
                                    </article>
                                ))}
                            </div>
                        ) : (
                            <div className="lovart-masonry-2col">
                                {LOVART_SHOWCASE_ITEMS.slice(0, 12).map((item) => (
                                    <article key={item.id} className="lovart-masonry-pin" onClick={() => props.onClipImage(item.coverUrl, item.title, true)}>
                                        <img src={item.coverUrl} alt={item.title} loading="lazy" decoding="async" />
                                        <div className="lovart-masonry-pin-hover">
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    props.onClipImage(item.coverUrl, item.title, false);
                                                }}
                                            >
                                                引用
                                            </button>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    props.onClipImage(item.coverUrl, item.title, true);
                                                }}
                                            >
                                                入画布
                                            </button>
                                        </div>
                                    </article>
                                ))}
                            </div>
                        )}

                        {pinterestBookmark ? (
                            <button type="button" className="art-pill-btn" disabled={pinterestLoading} onClick={() => void searchPinterest(inspoQuery, pinterestBookmark)}>
                                {pinterestLoading ? "正在加载…" : "加载更多"}
                            </button>
                        ) : null}
                    </div>
                ) : null}

                {/* 4. 网页图片抓取插件 / 小影剪藏 (`media_1795684470630_1237f9c2.png`) */}
                {tab === "clipper" ? (
                    <div
                        className="art-drawer-stack"
                        onPaste={(e) => {
                            const text = e.clipboardData.getData("text/plain").trim();
                            if (/^https?:\/\//i.test(text) && document.activeElement?.tagName !== "INPUT") {
                                setClipUrlInput(text);
                                void fetchClip(text);
                            }
                        }}
                    >
                        {/* Always-visible Web Image Scraper Bar -> Extract Webpage HTML OR Direct Image URLs into Reference Assets */}
                        <div className="art-drawer-stack" style={{ padding: 10, borderRadius: 12, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                <strong style={{ fontSize: 12.5, color: "#f4f4f5" }}>抓取网页图片工具</strong>
                                <button type="button" className="art-tiny-btn" onClick={props.onClipClipboard} title="读取剪贴板图片或网址">
                                    <ClipboardPaste size={11} /> 剪贴板
                                </button>
                            </div>
                            <div style={{ display: "flex", gap: 6 }}>
                                <input
                                    value={clipUrlInput}
                                    onChange={(e) => setClipUrlInput(e.target.value)}
                                    placeholder="粘贴网页链接或图片直链抓取..."
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && clipUrlInput.trim()) {
                                            e.preventDefault();
                                            void fetchClip();
                                        }
                                    }}
                                    style={{
                                        flex: 1,
                                        minWidth: 0,
                                        height: 32,
                                        borderRadius: 8,
                                        border: "1px solid rgba(255,255,255,0.12)",
                                        background: "#131316",
                                        color: "#fff",
                                        padding: "0 10px",
                                        fontSize: 12,
                                        outline: "none",
                                    }}
                                />
                                <button
                                    type="button"
                                    disabled={!clipUrlInput.trim() || clipLoading}
                                    onClick={() => void fetchClip()}
                                    style={{
                                        height: 32,
                                        padding: "0 12px",
                                        borderRadius: 8,
                                        border: 0,
                                        background: "#ffffff",
                                        color: "#111113",
                                        fontSize: 12,
                                        fontWeight: 600,
                                        cursor: "pointer",
                                        opacity: !clipUrlInput.trim() || clipLoading ? 0.5 : 1,
                                        flexShrink: 0,
                                    }}
                                >
                                    {clipLoading ? "抓取中…" : "抓取"}
                                </button>
                            </div>
                            <span style={{ fontSize: 11, color: "rgba(255,255,255,0.46)", lineHeight: 1.4 }}>支持任意网页 URL 批量提图、单张图片直链或 ⌘V 直接贴图</span>
                            {clipError ? (
                                <p className="art-err-text" role="alert">
                                    {clipError}
                                </p>
                            ) : null}
                        </div>

                        {clippedPage ? (
                            <article className="art-clip-result">
                                <div className="art-inspo-body">
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                                        <strong style={{ fontSize: 12.5 }}>{clippedPage.title || clippedPage.siteName || clippedPage.url}</strong>
                                        <span style={{ fontSize: 11, color: "rgba(255,255,255,0.5)", flexShrink: 0 }}>共 {clippedPage.images.length} 张</span>
                                    </div>
                                    {clippedPage.images.length > 0 ? (
                                        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                                            <button
                                                type="button"
                                                className="art-tiny-btn is-active"
                                                style={{ flex: 1, justifyContent: "center" }}
                                                onClick={() => {
                                                    const targets = selectedClipUrls.length ? clippedPage.images.filter((img) => selectedClipUrls.includes(img.proxyUrl || img.url)) : clippedPage.images.slice(0, 12);
                                                    targets.forEach((img, idx) => {
                                                        const u = img.proxyUrl || img.url;
                                                        if (!u) return;
                                                        artMemStore.addClippedImage({ url: u, title: img.alt || `${clippedPage.title || "网页图片"} ${idx + 1}`, sourceUrl: clippedPage.url });
                                                        props.onClipImage(u, img.alt || clippedPage.title || `网页图片 ${idx + 1}`, false);
                                                    });
                                                    setSelectedClipUrls([]);
                                                }}
                                            >
                                                传入参考素材（{selectedClipUrls.length || Math.min(12, clippedPage.images.length)} 张）
                                            </button>
                                            <button
                                                type="button"
                                                className="art-tiny-btn"
                                                onClick={() => {
                                                    if (selectedClipUrls.length === clippedPage.images.length) setSelectedClipUrls([]);
                                                    else setSelectedClipUrls(clippedPage.images.map((i) => i.proxyUrl || i.url).filter(Boolean));
                                                }}
                                            >
                                                {selectedClipUrls.length === clippedPage.images.length ? "取消全选" : "全选"}
                                            </button>
                                        </div>
                                    ) : null}
                                </div>
                                {clippedPage.images.length ? (
                                    <div className="art-clip-image-grid">
                                        {clippedPage.images.map((image, index) => {
                                            const imgUrl = image.proxyUrl || image.url;
                                            const checked = selectedClipUrls.includes(imgUrl);
                                            return (
                                                <article key={`${image.url}-${index}`} className="art-clip-thumb-card lovart-masonry-pin" style={{ borderColor: checked ? "#ffffff" : undefined, position: "relative" }}>
                                                    <div style={{ position: "relative", cursor: "pointer" }} onClick={() => setSelectedClipUrls((prev) => (prev.includes(imgUrl) ? prev.filter((u) => u !== imgUrl) : [...prev, imgUrl]))}>
                                                        <img src={imgUrl} alt={image.alt || `网页图片 ${index + 1}`} loading="lazy" />
                                                        <div className="lovart-masonry-pin-hover" style={{ pointerEvents: "none" }}>
                                                            <span style={{ padding: "3px 10px", borderRadius: 999, background: "rgba(17,17,20,0.88)", color: "#fff", fontSize: 11, fontWeight: 600 }}>{checked ? "已选中 ✓" : "点击框选"}</span>
                                                        </div>
                                                        <span
                                                            style={{
                                                                position: "absolute",
                                                                top: 5,
                                                                left: 5,
                                                                width: 16,
                                                                height: 16,
                                                                borderRadius: 4,
                                                                background: checked ? "#fff" : "rgba(0,0,0,0.55)",
                                                                color: "#111",
                                                                border: "1px solid rgba(255,255,255,0.45)",
                                                                display: "grid",
                                                                placeItems: "center",
                                                            }}
                                                        >
                                                            {checked ? <Check size={11} /> : null}
                                                        </span>
                                                    </div>
                                                    <div className="art-row-btns">
                                                        <button
                                                            type="button"
                                                            className="art-tiny-btn"
                                                            title="传入参考素材并加入当前对话"
                                                            onClick={() => {
                                                                artMemStore.addClippedImage({ url: imgUrl, title: image.alt || clippedPage.title || "网页图片", sourceUrl: clippedPage.url });
                                                                props.onClipImage(imgUrl, image.alt || clippedPage.title || "网页图片", false);
                                                            }}
                                                        >
                                                            传入参考
                                                        </button>
                                                        <button type="button" className="art-tiny-btn" onClick={() => props.onClipImage(imgUrl, image.alt || clippedPage.title || "网页图片", true)}>
                                                            入画布
                                                        </button>
                                                    </div>
                                                </article>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p className="art-muted-copy">该页面未检测到可直接提取的图片元素。</p>
                                )}
                            </article>
                        ) : null}

                        {/* 1:1 Lovart Clipper Plugin Promo Card (`media_1795684470630_1237f9c2.png`) */}
                        {!clippedPage && artMemStore.clippedImages.length === 0 ? (
                            <div
                                style={{
                                    borderRadius: 14,
                                    background: "#1c1c20",
                                    border: "1px solid rgba(255,255,255,0.07)",
                                    padding: "14px 12px 16px",
                                    textAlign: "center",
                                }}
                            >
                                <div style={{ borderRadius: 10, overflow: "hidden", marginBottom: 14 }}>
                                    <img src={CLIPPER_PROMO_URL} alt="随处收藏灵感" style={{ width: "100%", height: "auto", display: "block" }} />
                                </div>
                                <strong style={{ display: "block", fontSize: 14, color: "#ffffff", marginBottom: 6 }}>{clipperExtStatus.installed ? "采集插件已就绪 · 随处悬停收藏" : "随处收藏灵感"}</strong>
                                <p style={{ fontSize: 12, color: "rgba(255,255,255,0.56)", lineHeight: 1.5, margin: "0 0 14px" }}>
                                    {clipperExtStatus.installed ? "悬停网页图片点左下角「Save to 影策」按钮，或右键图片「存进影策画板」（不遮挡点击查看大图）" : "一键把网页图片收藏进创意画板，随时在参考素材与画布中使用"}
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setClipperPluginModalOpen(true)}
                                    style={{
                                        height: 32,
                                        padding: "0 16px",
                                        borderRadius: 999,
                                        border: clipperExtStatus.installed ? "1px solid rgba(34,197,94,0.4)" : 0,
                                        background: clipperExtStatus.installed ? "rgba(34,197,94,0.16)" : "#ffffff",
                                        color: clipperExtStatus.installed ? "#86efac" : "#111113",
                                        fontSize: 12.5,
                                        fontWeight: 600,
                                        cursor: "pointer",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 6,
                                    }}
                                >
                                    {clipperExtStatus.installed ? (
                                        <>
                                            <Check size={13} />
                                            <span>{clipperExtStatus.autoDetected ? `扩展运行中 (v${clipperExtStatus.version}) · 用法/更新` : "采集插件已就绪 · 用法/更新"}</span>
                                        </>
                                    ) : (
                                        "安装网页采集插件"
                                    )}
                                </button>
                            </div>
                        ) : null}

                        <ArtClipperInstallModal open={clipperPluginModalOpen} onClose={() => setClipperPluginModalOpen(false)} onPasteClipboard={props.onClipClipboard} />

                        {artMemStore.clippedImages.length > 0 ? (
                            <>
                                <div className="lovart-clipper-subhead" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                                    <span style={{ fontSize: 12, fontWeight: 600, color: "rgba(255,255,255,0.75)" }}>已采集参考图片（{artMemStore.clippedImages.length}）</span>
                                    <button
                                        type="button"
                                        className="art-tiny-btn is-active"
                                        onClick={() => {
                                            artMemStore.clippedImages.slice(0, 4).forEach((item) => {
                                                props.onClipImage(item.url, item.title || "网页采集参考", false);
                                            });
                                        }}
                                    >
                                        全部传入参考
                                    </button>
                                </div>
                                <div className="lovart-masonry-2col">
                                    {artMemStore.clippedImages.map((item) => (
                                        <article key={item.id} className="lovart-masonry-pin" onClick={() => props.onClipImage(item.url, item.title, true)}>
                                            <img src={item.url} alt={item.title} loading="lazy" decoding="async" />
                                            <div className="lovart-masonry-pin-hover">
                                                <button
                                                    type="button"
                                                    title="加入本轮参考素材"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        props.onClipImage(item.url, item.title, false);
                                                    }}
                                                >
                                                    加参考
                                                </button>
                                                <button
                                                    type="button"
                                                    title="直接插入画布"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        props.onClipImage(item.url, item.title, true);
                                                    }}
                                                >
                                                    入画布
                                                </button>
                                            </div>
                                        </article>
                                    ))}
                                </div>
                            </>
                        ) : null}
                    </div>
                ) : null}

                {/* 5. 文件 (19 exact items) */}
                {tab === "files" ? (
                    <div className="art-file-menu">
                        {(
                            [
                                { id: "remix", label: "Remix 当前工程", icon: Copy },
                                { id: "font-gen", label: "字体生成", icon: Type },
                                { id: "studio-3d", label: "3D 工作室", icon: Box },
                                { id: "font-library", label: "字体库", icon: Type },
                                { id: "object-versions", label: "对象版本", icon: Layers },
                                { id: "new-project", label: "新建工程", icon: Plus },
                                { id: "add-asset", label: "添加素材", icon: Upload },
                                { id: "import-pdf", label: "导入 PDF…", icon: FileText },
                                { id: "open-project", label: "打开工程", icon: FolderOpen },
                                { id: "cloud-project", label: "云工程", icon: Cloud },
                                { id: "comments", label: "协作评论", icon: MessageSquare },
                                { id: "share", label: "分享工程", icon: Share2 },
                                { id: "publish", label: "作品发布与浏览", icon: LayoutGrid },
                                { id: "local-projects", label: "本机工程", icon: FolderOpen },
                                { id: "save-copy", label: "保存副本", icon: FilePlus2 },
                                { id: "close-project", label: "关闭当前工程", icon: X },
                                { id: "mockup", label: "样机", icon: FileImage },
                                { id: "web-layout", label: "网页布局", icon: FileCode2 },
                                { id: "speaker-notes", label: "讲者备注", icon: StickyNote },
                            ] as const
                        ).map((item) => {
                            const Icon = item.icon;
                            return (
                                <button key={item.id} type="button" className="art-file-menu-row" onClick={() => props.onFileAction(item.id)}>
                                    <Icon size={15} />
                                    <span>{item.label}</span>
                                </button>
                            );
                        })}
                    </div>
                ) : null}

                {/* 6. 任务 */}
                {tab === "tasks" ? (
                    <div className="art-drawer-stack">
                        {props.tasks.length ? (
                            props.tasks.map((task) => (
                                <article key={task.id} className="art-task-card">
                                    <div className="art-row-between">
                                        <strong className={`art-task-status is-${task.status}`}>{task.status === "succeeded" ? "生成完成" : task.status === "failed" ? "生成失败" : task.status === "cancelled" ? "已取消" : "生成中"}</strong>
                                        <span>{task.previewKind === "video" ? "视频" : "图像"}</span>
                                    </div>
                                    <p>{task.prompt}</p>
                                    {task.progress != null && (task.status === "running" || task.status === "queued") ? <progress max={100} value={task.progress} /> : null}
                                    {task.error ? <small className="art-err-text">{task.error}</small> : null}
                                    <div className="art-row-btns">
                                        {task.status === "succeeded" ? (
                                            <button type="button" className="art-tiny-btn is-active" onClick={() => props.onInsertTask(task)}>
                                                插入画布
                                            </button>
                                        ) : null}
                                        {task.status === "failed" || task.status === "cancelled" ? (
                                            <button type="button" className="art-tiny-btn" onClick={() => props.onEditTask(task)}>
                                                重新编辑
                                            </button>
                                        ) : null}
                                    </div>
                                </article>
                            ))
                        ) : (
                            <p className="art-muted-copy">当前工程的图像/视频生成任务会实时显示在这里。</p>
                        )}
                    </div>
                ) : null}

                {/* 7. 图层 */}
                {tab === "layers" ? (
                    <div className="art-drawer-stack">
                        <button type="button" className="art-outline-block-btn" onClick={() => props.onOpenModal("object-versions")}>
                            对象版本
                        </button>
                        <div className="art-layer-ops-grid">
                            <button type="button" className="art-layer-op-btn" onClick={props.onCopyObjects}>
                                <Copy size={14} />
                                复制对象
                            </button>
                            <button type="button" className="art-layer-op-btn" onClick={props.onPasteObjects}>
                                <Clipboard size={14} />
                                粘贴对象
                            </button>
                            <button type="button" className="art-layer-op-btn" onClick={props.onCopyToClipboard}>
                                <Copy size={14} />
                                复制到剪贴板
                            </button>
                            <button type="button" className="art-layer-op-btn" onClick={props.onPasteFromClipboard}>
                                <ClipboardPaste size={14} />
                                从剪贴板粘贴
                            </button>
                        </div>
                        <button type="button" className="art-layer-delete-btn" disabled={!props.selected.length && !props.hasVisibleArtboard} onClick={props.onDeleteSelectedOrArtboard}>
                            <Trash2 size={14} />
                            删除所选对象 ({props.selected.length || (props.hasVisibleArtboard ? 1 : 0)})
                        </button>

                        <div className="art-layer-section-head">
                            <span>画布对象层序</span>
                            <HelpCircle size={13} className="art-help-icon" />
                        </div>
                        <div className="art-layer-order-grid">
                            <button type="button" className="art-outline-btn" onClick={() => props.store.getState().reorderSelected("front")}>
                                <ArrowUpToLine size={13} />
                                置顶
                            </button>
                            <button type="button" className="art-outline-btn" onClick={() => props.store.getState().reorderSelected("up")}>
                                <ArrowUp size={13} />
                                上移一层
                            </button>
                            <button type="button" className="art-outline-btn" onClick={() => props.store.getState().reorderSelected("down")}>
                                <ArrowDown size={13} />
                                下移一层
                            </button>
                            <button type="button" className="art-outline-btn" onClick={() => props.store.getState().reorderSelected("back")}>
                                <ArrowDownToLine size={13} />
                                置底
                            </button>
                        </div>

                        <div className="art-layer-tree">
                            {props.hasVisibleArtboard ? (
                                props.allPages.map((artPage, pIdx) => (
                                    <div key={artPage.id} className="art-layer-group">
                                        <div
                                            className={`art-layer-row is-artboard ${pIdx === props.pageIndex && props.selected.length === 0 ? "is-selected" : ""}`}
                                            onClick={() => {
                                                props.store.getState().setPageIndex(pIdx);
                                                props.store.getState().clearSelection();
                                            }}
                                        >
                                            <Layers size={14} className="art-layer-kind-icon" />
                                            <span className="art-layer-name">{artPage.name || props.activeTitle}</span>
                                            <span className="art-layer-dims">
                                                {artPage.width} × {artPage.height}
                                            </span>
                                            <Eye size={13} className="art-layer-eye" />
                                        </div>
                                        {artPage.elements
                                            .slice()
                                            .sort((a, b) => b.zIndex - a.zIndex)
                                            .map((element) => {
                                                const isHidden = Boolean((element as DesignElement & { hidden?: boolean }).hidden);
                                                const isSel = pIdx === props.pageIndex && props.selected.some((s) => s.id === element.id);
                                                return (
                                                    <div
                                                        key={element.id}
                                                        className={`art-layer-row is-child ${isSel ? "is-selected" : ""}`}
                                                        draggable
                                                        onDragStart={(event) => {
                                                            draggedLayerId.current = element.id;
                                                            event.dataTransfer.effectAllowed = "move";
                                                            event.dataTransfer.setData("text/plain", element.id);
                                                        }}
                                                        onDragOver={(e) => e.preventDefault()}
                                                        onDrop={(event) => {
                                                            event.preventDefault();
                                                            const sourceId = draggedLayerId.current || event.dataTransfer.getData("text/plain");
                                                            if (sourceId && sourceId !== element.id) {
                                                                props.store.getState().setPageIndex(pIdx);
                                                                props.store.getState().reorderElement(sourceId, element.id);
                                                            }
                                                            draggedLayerId.current = null;
                                                        }}
                                                        onClick={() => {
                                                            props.store.getState().setPageIndex(pIdx);
                                                            props.store.getState().select(element.id);
                                                        }}
                                                    >
                                                        {element.kind === "text" ? (
                                                            <Type size={13} className="art-layer-kind-icon" />
                                                        ) : element.kind === "image" ? (
                                                            <ImageIcon size={13} className="art-layer-kind-icon" />
                                                        ) : element.kind === "video" ? (
                                                            <Film size={13} className="art-layer-kind-icon" />
                                                        ) : (
                                                            <Square size={13} className="art-layer-kind-icon" />
                                                        )}
                                                        <span className="art-layer-name">{element.name || (element.kind === "text" ? element.text : element.kind === "image" ? "图片图层" : element.kind === "video" ? "视频图层" : "形状图层")}</span>
                                                        <span className="art-layer-dims">
                                                            {Math.round(element.width)} × {Math.round(element.height)}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className="art-layer-mini-btn"
                                                            aria-label={isHidden ? "显示图层" : "隐藏图层"}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                props.store.getState().updateElement(element.id, { hidden: !isHidden } as Partial<DesignElement>);
                                                            }}
                                                        >
                                                            {isHidden ? <EyeOff size={13} /> : <Eye size={13} />}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="art-layer-mini-btn"
                                                            aria-label={element.locked ? "解锁图层" : "锁定图层"}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                props.store.getState().updateElement(element.id, { locked: !element.locked });
                                                            }}
                                                        >
                                                            {element.locked ? <Lock size={12} /> : <LockOpen size={12} />}
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                    </div>
                                ))
                            ) : (
                                <p className="art-muted-copy">画布当前为空，点击顶部「+」添加画板或上传素材即可创建对象。</p>
                            )}
                        </div>
                    </div>
                ) : null}

                {/* 8. 属性 (4 sub-tabs) */}
                {tab === "properties" && props.propSubTab === "props" ? (
                    <div className="art-drawer-stack art-props-stack">
                        {selectedElement || (props.hasVisibleArtboard && props.page) ? (
                            <>
                                <div className="art-props-summary">
                                    <strong>{selectedElement ? (selectedElement.kind === "text" ? "文字" : selectedElement.kind === "image" ? "图片" : selectedElement.kind === "video" ? "视频" : "形状") : "画板"}</strong>
                                    <span>原始分辨率 · {selectedElement ? `${Math.round(selectedElement.width)} × ${Math.round(selectedElement.height)} px` : `${props.page?.width ?? 1024} × ${props.page?.height ?? 1024} px`}</span>
                                </div>

                                {/* 位置 */}
                                <section className="art-accordion">
                                    <button type="button" className="art-accordion-head" onClick={() => toggleSection("pos")}>
                                        <span>位置</span>
                                        {openSections.pos ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                    </button>
                                    {openSections.pos ? (
                                        <div className="art-accordion-body">
                                            <label className="art-field">
                                                <span>名称</span>
                                                <input
                                                    value={selectedElement ? selectedElement.name || "" : props.page?.name || props.activeTitle}
                                                    onChange={(e) => {
                                                        if (selectedElement) props.store.getState().updateElement(selectedElement.id, { name: e.target.value });
                                                        else props.store.getState().updatePage(props.pageIndex, { name: e.target.value });
                                                    }}
                                                />
                                            </label>
                                            <div className="art-modal-grid-2">
                                                <label className="art-field">
                                                    <span>X</span>
                                                    <input
                                                        type="number"
                                                        value={selectedElement ? Math.round(selectedElement.x) : 0}
                                                        disabled={!selectedElement}
                                                        onChange={(e) => selectedElement && props.store.getState().updateElement(selectedElement.id, { x: Number(e.target.value) || 0 })}
                                                    />
                                                </label>
                                                <label className="art-field">
                                                    <span>Y</span>
                                                    <input
                                                        type="number"
                                                        value={selectedElement ? Math.round(selectedElement.y) : 0}
                                                        disabled={!selectedElement}
                                                        onChange={(e) => selectedElement && props.store.getState().updateElement(selectedElement.id, { y: Number(e.target.value) || 0 })}
                                                    />
                                                </label>
                                            </div>
                                        </div>
                                    ) : null}
                                </section>

                                {/* 尺寸 */}
                                <section className="art-accordion">
                                    <button type="button" className="art-accordion-head" onClick={() => toggleSection("size")}>
                                        <span>尺寸</span>
                                        {openSections.size ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                    </button>
                                    {openSections.size ? (
                                        <div className="art-accordion-body">
                                            <div className="art-modal-grid-2">
                                                <label className="art-field">
                                                    <span>宽</span>
                                                    <input
                                                        type="number"
                                                        value={selectedElement ? Math.round(selectedElement.width) : (props.page?.width ?? 1024)}
                                                        onChange={(e) => {
                                                            const val = Math.max(16, Number(e.target.value) || 100);
                                                            if (selectedElement) props.store.getState().updateElement(selectedElement.id, { width: val });
                                                            else props.store.getState().updatePage(props.pageIndex, { width: val });
                                                        }}
                                                    />
                                                </label>
                                                <label className="art-field">
                                                    <span>高</span>
                                                    <input
                                                        type="number"
                                                        value={selectedElement ? Math.round(selectedElement.height) : (props.page?.height ?? 1024)}
                                                        onChange={(e) => {
                                                            const val = Math.max(16, Number(e.target.value) || 100);
                                                            if (selectedElement) props.store.getState().updateElement(selectedElement.id, { height: val });
                                                            else props.store.getState().updatePage(props.pageIndex, { height: val });
                                                        }}
                                                    />
                                                </label>
                                            </div>
                                            {!selectedElement ? (
                                                <div className="art-preset-chips">
                                                    {ARTBOARD_QUICK_PRESETS.map((p) => (
                                                        <button key={p.label} type="button" className="art-tiny-btn" onClick={() => props.store.getState().updatePage(props.pageIndex, { width: p.width, height: p.height })}>
                                                            {p.label}
                                                        </button>
                                                    ))}
                                                </div>
                                            ) : null}
                                        </div>
                                    ) : null}
                                </section>

                                {/* 文本 / 形状特定属性 */}
                                {selectedElement?.kind === "text" ? (
                                    <section className="art-accordion">
                                        <div className="art-accordion-head">
                                            <span>文字排版</span>
                                        </div>
                                        <div className="art-accordion-body">
                                            <label className="art-field">
                                                <span>文字内容</span>
                                                <textarea rows={2} value={selectedElement.text} onChange={(e) => props.store.getState().updateElement(selectedElement.id, { text: e.target.value })} />
                                            </label>
                                            <div className="art-modal-grid-2">
                                                <label className="art-field">
                                                    <span>字号</span>
                                                    <input type="number" value={selectedElement.fontSize} onChange={(e) => props.store.getState().updateElement(selectedElement.id, { fontSize: Math.max(8, Number(e.target.value) || 24) })} />
                                                </label>
                                                <label className="art-field">
                                                    <span>颜色</span>
                                                    <input type="color" value={selectedElement.color} onChange={(e) => props.store.getState().updateElement(selectedElement.id, { color: e.target.value })} />
                                                </label>
                                            </div>
                                            <label className="art-field">
                                                <span>字体</span>
                                                <select value={selectedElement.fontFamily} onChange={(e) => props.store.getState().updateElement(selectedElement.id, { fontFamily: e.target.value })}>
                                                    <option value="'Source Han Sans SC', 'Noto Sans SC', system-ui, sans-serif">思源黑体 / 默认无衬线</option>
                                                    <option value="'Source Han Serif SC', Georgia, serif">思源宋体 / 衬线</option>
                                                    <option value="ui-monospace, SFMono-Regular, Menlo, monospace">等宽代码体</option>
                                                    {props.customFonts
                                                        .filter((f) => !f.removed)
                                                        .map((f) => (
                                                            <option key={f.id} value={f.family}>
                                                                {f.family}
                                                            </option>
                                                        ))}
                                                </select>
                                            </label>
                                        </div>
                                    </section>
                                ) : null}

                                {/* 布局 */}
                                <section className="art-accordion">
                                    <button type="button" className="art-accordion-head" onClick={() => toggleSection("layout")}>
                                        <span>布局</span>
                                        {openSections.layout ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                    </button>
                                    {openSections.layout ? (
                                        <div className="art-accordion-body">
                                            <div className="art-row-between">
                                                <span className="art-label-sm">整体缩放与旋转</span>
                                                <HelpCircle size={13} className="art-help-icon" />
                                            </div>
                                            <div className="art-modal-grid-2">
                                                <label className="art-field">
                                                    <span>缩放 (%)</span>
                                                    <input type="number" value={scalePct} onChange={(e) => setScalePct(Number(e.target.value) || 100)} />
                                                </label>
                                                <label className="art-field">
                                                    <span>旋转增量 (°)</span>
                                                    <input type="number" value={rotDelta} onChange={(e) => setRotDelta(Number(e.target.value) || 0)} />
                                                </label>
                                            </div>
                                            <div className="art-pivot-meta">
                                                X: {selectedElement ? Math.round(selectedElement.x + selectedElement.width / 2) : Math.round((props.page?.width ?? 1024) / 2)} · Y:{" "}
                                                {selectedElement ? Math.round(selectedElement.y + selectedElement.height / 2) : Math.round((props.page?.height ?? 1024) / 2)}
                                            </div>
                                            <button
                                                type="button"
                                                className="art-outline-block-btn"
                                                disabled={!selectedElement}
                                                onClick={() => {
                                                    props.store.getState().transformSelected({ scalePct, rotationDelta: rotDelta });
                                                    setScalePct(100);
                                                    setRotDelta(0);
                                                }}
                                            >
                                                应用变换
                                            </button>
                                            <div className="art-distribute-row">
                                                <button type="button" className="art-tiny-btn art-select-grow" onClick={() => props.store.getState().distributeSelected("horizontal")}>
                                                    水平均分
                                                </button>
                                                <button type="button" className="art-tiny-btn art-select-grow" onClick={() => props.store.getState().distributeSelected("vertical")}>
                                                    垂直均分
                                                </button>
                                            </div>
                                            <div className="art-align-bar">
                                                <button type="button" title="左对齐" onClick={() => props.store.getState().alignSelected("left")}>
                                                    <AlignStartVertical size={14} />
                                                </button>
                                                <button type="button" title="水平居中" onClick={() => props.store.getState().alignSelected("center-x")}>
                                                    <AlignCenterVertical size={14} />
                                                </button>
                                                <button type="button" title="右对齐" onClick={() => props.store.getState().alignSelected("right")}>
                                                    <AlignEndVertical size={14} />
                                                </button>
                                                <button type="button" title="顶对齐" onClick={() => props.store.getState().alignSelected("top")}>
                                                    <AlignStartHorizontal size={14} />
                                                </button>
                                                <button type="button" title="垂直居中" onClick={() => props.store.getState().alignSelected("center-y")}>
                                                    <AlignCenterHorizontal size={14} />
                                                </button>
                                                <button type="button" title="底对齐" onClick={() => props.store.getState().alignSelected("bottom")}>
                                                    <AlignEndHorizontal size={14} />
                                                </button>
                                            </div>
                                        </div>
                                    ) : null}
                                </section>

                                {/* 对象操作 */}
                                <section className="art-accordion">
                                    <button type="button" className="art-accordion-head" onClick={() => toggleSection("ops")}>
                                        <span>对象操作</span>
                                        {openSections.ops ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                    </button>
                                    {openSections.ops ? (
                                        <div className="art-accordion-body">
                                            {selectedElement ? (
                                                <label className="art-field">
                                                    <span>不透明度 ({Math.round(selectedElement.opacity * 100)}%)</span>
                                                    <input type="range" min={0} max={1} step={0.05} value={selectedElement.opacity} onChange={(e) => props.store.getState().updateElement(selectedElement.id, { opacity: Number(e.target.value) })} />
                                                </label>
                                            ) : null}
                                            {selectedElement?.kind === "image" ? (
                                                <div className="art-layer-order-grid">
                                                    <button type="button" className="art-outline-btn" onClick={() => props.onShareElement("enhance", selectedElement)}>
                                                        高清增强
                                                    </button>
                                                    <button type="button" className="art-outline-btn" onClick={() => props.onShareElement("layers", selectedElement)}>
                                                        图片分层
                                                    </button>
                                                    <button type="button" className="art-outline-btn" onClick={() => props.onShareElement("suite/color", selectedElement)}>
                                                        专业调色
                                                    </button>
                                                    <button type="button" className="art-outline-btn" onClick={() => props.onShareElement("tv", selectedElement)}>
                                                        短剧影视
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className="art-layer-order-grid">
                                                    <button type="button" className="art-outline-btn" onClick={props.onCopyObjects}>
                                                        复制对象
                                                    </button>
                                                    <button type="button" className="art-outline-btn" onClick={props.onDeleteSelectedOrArtboard}>
                                                        删除对象
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    ) : null}
                                </section>
                            </>
                        ) : (
                            <p className="art-muted-copy">选择画板或素材即可编辑</p>
                        )}

                        {/* 画框与编组 */}
                        <section className="art-accordion">
                            <button type="button" className="art-accordion-head" onClick={() => toggleSection("frame")}>
                                <span>画框与编组</span>
                                {openSections.frame ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                            {openSections.frame ? (
                                <div className="art-accordion-body">
                                    <button type="button" className="art-outline-block-btn" onClick={() => props.onOpenModal("add-artboard")}>
                                        <Frame size={14} />
                                        新建画板画框
                                    </button>
                                </div>
                            ) : null}
                        </section>

                        {/* Quick insert bar: [T 文字] [形状] [画笔] */}
                        <div className="art-props-quick-tools">
                            <button type="button" onClick={props.onAddText}>
                                <Type size={13} />
                                文字
                            </button>
                            <button type="button" onClick={() => props.onAddShape("rect")}>
                                <Shapes size={13} />
                                形状
                            </button>
                            <button type="button" className={props.activeTool === "draw" ? "is-active" : ""} onClick={() => props.onSetActiveTool(props.activeTool === "draw" ? "select" : "draw")}>
                                <Pencil size={13} />
                                画笔
                            </button>
                        </div>
                    </div>
                ) : null}

                {/* 属性 -> 工具 */}
                {tab === "properties" && props.propSubTab === "tools" ? (
                    <div className="art-drawer-stack">
                        <span className="art-label-sm">创建元素</span>
                        <div className="art-layer-order-grid">
                            <button type="button" className="art-outline-btn" onClick={props.onAddText}>
                                <Type size={14} />
                                添加文字
                            </button>
                            <button type="button" className="art-outline-btn" onClick={() => props.onAddShape("rect")}>
                                <Square size={14} />
                                矩形形状
                            </button>
                            <button type="button" className="art-outline-btn" onClick={() => props.onAddShape("ellipse")}>
                                <Shapes size={14} />
                                圆形形状
                            </button>
                            <button type="button" className="art-outline-btn" onClick={() => props.onAddShape("line")}>
                                <Pencil size={14} />
                                直线段
                            </button>
                        </div>
                        <span className="art-label-sm">涂鸦画笔设置</span>
                        <button type="button" className={`art-outline-block-btn ${props.activeTool === "draw" ? "is-active" : ""}`} onClick={() => props.onSetActiveTool(props.activeTool === "draw" ? "select" : "draw")}>
                            <Paintbrush size={14} />
                            {props.activeTool === "draw" ? "涂鸦画笔已开启" : "启用涂鸦画笔"}
                        </button>
                        <label className="art-field">
                            <span>笔刷粗细 ({props.brushWidth} px)</span>
                            <input type="range" min={1} max={24} value={props.brushWidth} onChange={(e) => props.onBrushWidthChange(Number(e.target.value))} />
                        </label>
                        <label className="art-field">
                            <span>笔刷颜色</span>
                            <input type="color" value={props.brushColor} onChange={(e) => props.onBrushColorChange(e.target.value)} />
                        </label>
                    </div>
                ) : null}

                {/* 属性 -> 颜色 */}
                {tab === "properties" && props.propSubTab === "color" ? (
                    <div className="art-drawer-stack">
                        <span className="art-label-sm">{selectedElement ? "选中对象填充色" : "画板背景填充色"}</span>
                        <div className="art-swatch-grid">
                            {COLOR_SWATCHES.map((hex) => (
                                <button
                                    key={hex}
                                    type="button"
                                    className={`art-swatch-btn ${hex === "transparent" ? "is-transparent" : ""}`}
                                    style={hex === "transparent" ? undefined : { background: hex }}
                                    title={hex}
                                    onClick={() => {
                                        if (selectedElement) {
                                            if (selectedElement.kind === "text") props.store.getState().updateElement(selectedElement.id, { color: hex === "transparent" ? "#ffffff" : hex });
                                            else props.store.getState().updateElement(selectedElement.id, { fill: hex });
                                        } else {
                                            props.store.getState().setBackground(hex);
                                        }
                                    }}
                                />
                            ))}
                        </div>
                        <label className="art-field">
                            <span>自定义颜色</span>
                            <input
                                type="color"
                                value={
                                    selectedElement
                                        ? selectedElement.kind === "text"
                                            ? selectedElement.color
                                            : selectedElement.fill.startsWith("#")
                                              ? selectedElement.fill
                                              : "#3b82f6"
                                        : props.page?.background?.startsWith("#")
                                          ? props.page.background
                                          : "#18181b"
                                }
                                onChange={(e) => {
                                    if (selectedElement) {
                                        if (selectedElement.kind === "text") props.store.getState().updateElement(selectedElement.id, { color: e.target.value });
                                        else props.store.getState().updateElement(selectedElement.id, { fill: e.target.value });
                                    } else {
                                        props.store.getState().setBackground(e.target.value);
                                    }
                                }}
                            />
                        </label>
                    </div>
                ) : null}

                {/* 属性 -> 视图 */}
                {tab === "properties" && props.propSubTab === "view" ? (
                    <div className="art-drawer-stack">
                        <span className="art-label-sm">视图</span>
                        <button type="button" className={`art-outline-block-btn ${props.snapEnabled ? "is-active" : ""}`} onClick={props.onToggleSnap}>
                            {props.snapEnabled ? <Check size={14} /> : null}
                            智能参考线
                        </button>
                        <button type="button" className={`art-outline-block-btn ${props.stageGrid ? "is-active" : ""}`} onClick={props.onToggleStageGrid}>
                            {props.stageGrid ? <Check size={14} /> : null}
                            画布参考网格
                        </button>
                        <button type="button" className={`art-outline-block-btn ${props.showMinimap ? "is-active" : ""}`} onClick={props.onToggleMinimap}>
                            {props.showMinimap ? <Check size={14} /> : null}
                            显示缩略地图
                        </button>
                        <span className="art-label-sm">工作区背景色</span>
                        <div className="art-stage-bg-row">
                            {STAGE_BG_SWATCHES.map((sw) => (
                                <button key={sw.id} type="button" className={`art-stage-bg-chip ${props.stageBg === sw.value ? "is-active" : ""}`} onClick={() => props.onStageBgChange(sw.value)}>
                                    <span style={{ background: sw.value }} />
                                    {sw.label}
                                </button>
                            ))}
                        </div>
                    </div>
                ) : null}

                {/* 9. 工具与设置 */}
                {tab === "tools" ? (
                    <div className="art-drawer-stack">
                        <section className="art-accordion">
                            <button type="button" className="art-accordion-head" onClick={() => toggleSection("workflows")}>
                                <span>创作工作流</span>
                                {openSections.workflows ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                            {openSections.workflows ? (
                                <div className="art-workflow-grid">
                                    {ART_WORKFLOW_ITEMS.map((wf) => (
                                        <button key={wf.id} type="button" className="art-workflow-item" onClick={() => props.onRunWorkflow(wf.prompt)}>
                                            <BookOpen size={13} />
                                            <span>{wf.label}</span>
                                        </button>
                                    ))}
                                </div>
                            ) : null}
                        </section>

                        <section className="art-accordion">
                            <button type="button" className="art-accordion-head" onClick={() => toggleSection("modelStyle")}>
                                <span>模型与风格</span>
                                {openSections.modelStyle ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                            {openSections.modelStyle ? (
                                <div className="art-accordion-body">
                                    <label className="art-field">
                                        <span>Agent 对话模型</span>
                                        <select value={props.selectedAgentModel} onChange={(e) => props.onAgentModelChange(e.target.value)}>
                                            {props.agentModels.map((m) => (
                                                <option key={m} value={m}>
                                                    {designModelOptionLabel(props.config, m)}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className="art-field">
                                        <span>默认生图模型</span>
                                        <select value={props.selectedImageModel} onChange={(e) => props.onImageModelChange(e.target.value)}>
                                            {props.imageModels.map((m) => (
                                                <option key={m} value={m}>
                                                    {designModelOptionLabel(props.config, m)}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className="art-field">
                                        <span>默认视频模型</span>
                                        <select value={props.selectedVideoModel} onChange={(e) => props.onVideoModelChange(e.target.value)}>
                                            {props.videoModels.map((m) => (
                                                <option key={m} value={m}>
                                                    {designModelOptionLabel(props.config, m)}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className="art-field">
                                        <span>工程默认风格</span>
                                        <textarea rows={3} aria-label="工程默认风格" value={props.defaultStyle} onChange={(e) => props.onDefaultStyleChange(e.target.value)} placeholder="例如：清透自然光、克制留白、低饱和胶片质感..." />
                                    </label>
                                </div>
                            ) : null}
                        </section>

                        <section className="art-accordion">
                            <button type="button" className="art-accordion-head" onClick={() => toggleSection("refSel")}>
                                <span>参考与选区</span>
                                {openSections.refSel ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                            {openSections.refSel ? (
                                <div className="art-accordion-body">
                                    <label className="art-checkbox-row">
                                        <input type="checkbox" checked={props.autoAttachSelection} onChange={props.onToggleAutoAttachSelection} />
                                        <span>自动附带画布当前选中图层作为参考</span>
                                    </label>
                                    <label className="art-checkbox-row">
                                        <input type="checkbox" checked={props.autoAttachRefs} onChange={props.onToggleAutoAttachRefs} />
                                        <span>自动附带「参考」面板已选素材 ({props.references.filter((r) => r.selectedForRound).length})</span>
                                    </label>
                                </div>
                            ) : null}
                        </section>

                        <button type="button" className="art-drawer-collapse-link" onClick={onClose}>
                            收起工具与设置
                        </button>
                    </div>
                ) : null}

                {/* 10. 更多工具 (4 sub-tabs) */}
                {tab === "more-tools" && props.moreToolsSubTab === "image" ? (
                    <div className="art-drawer-stack">
                        <label className="art-field">
                            <span>画面提示词</span>
                            <textarea rows={4} value={quickImgPrompt} onChange={(e) => setQuickImgPrompt(e.target.value)} placeholder="描述想生成的图像主体、构图、光线与风格..." />
                        </label>
                        <label className="art-field">
                            <span>画幅比例</span>
                            <select value={quickImgRatio} onChange={(e) => setQuickImgRatio(e.target.value)}>
                                {["1:1", "3:4", "4:5", "9:16", "16:9"].map((r) => (
                                    <option key={r} value={r}>
                                        {r}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <button
                            type="button"
                            className="art-btn-primary art-btn-block"
                            disabled={!quickImgPrompt.trim()}
                            onClick={() => {
                                props.onQuickGenerate("image", quickImgPrompt.trim(), quickImgRatio);
                                setQuickImgPrompt("");
                            }}
                        >
                            <Sparkles size={14} />
                            生成图像并插入画布
                        </button>
                    </div>
                ) : null}

                {tab === "more-tools" && props.moreToolsSubTab === "video" ? (
                    <div className="art-drawer-stack">
                        <label className="art-field">
                            <span>视频画面与运镜描述</span>
                            <textarea rows={4} value={quickVidPrompt} onChange={(e) => setQuickVidPrompt(e.target.value)} placeholder="描述镜头运动、光影变化与主体动作..." />
                        </label>
                        <label className="art-field">
                            <span>视频时长</span>
                            <select value={quickVidDuration} onChange={(e) => setQuickVidDuration(e.target.value)}>
                                <option value="5">5 秒</option>
                                <option value="10">10 秒</option>
                                <option value="15">15 秒</option>
                            </select>
                        </label>
                        <button
                            type="button"
                            className="art-btn-primary art-btn-block"
                            disabled={!quickVidPrompt.trim()}
                            onClick={() => {
                                props.onQuickGenerate("video", quickVidPrompt.trim(), "16:9", quickVidDuration);
                                setQuickVidPrompt("");
                            }}
                        >
                            <Film size={14} />
                            生成视频并插入画布
                        </button>
                    </div>
                ) : null}

                {tab === "more-tools" && props.moreToolsSubTab === "document" ? (
                    <div className="art-drawer-stack">
                        <p className="art-muted-copy">将当前画板导出为多格式文件，或前往影策 Craft 套件继续编辑。</p>
                        <button type="button" className="art-outline-block-btn" onClick={() => props.onExportAction("html")}>
                            <FileCode2 size={14} />
                            生成 HTML 网页文件
                        </button>
                        <button type="button" className="art-outline-block-btn" onClick={() => props.onExportAction("pptx-all")}>
                            <Presentation size={14} />
                            生成 PPTX 演示文稿
                        </button>
                        <button type="button" className="art-outline-block-btn" onClick={() => props.onExportAction("psd")}>
                            <Layers size={14} />
                            导出可编辑 PSD 分层文件 (.psd)
                        </button>
                        <button type="button" className="art-outline-block-btn" onClick={props.onNavigateSuiteCraft}>
                            <FileText size={14} />在 Craft 办公套件中编辑
                        </button>
                    </div>
                ) : null}

                {tab === "more-tools" && props.moreToolsSubTab === "more" ? (
                    <div className="art-drawer-stack">
                        <div className="art-file-menu">
                            <button type="button" className="art-file-menu-row" onClick={() => props.onSelectTab("properties")}>
                                <SlidersHorizontal size={14} />
                                <span>属性</span>
                            </button>
                            <button type="button" className="art-file-menu-row" onClick={() => props.onSelectTab("layers")}>
                                <Layers size={14} />
                                <span>图层</span>
                            </button>
                            <button type="button" className="art-file-menu-row" onClick={() => props.onSelectTab("tasks")}>
                                <ListTodo size={14} />
                                <span>任务</span>
                            </button>
                            <button
                                type="button"
                                className="art-file-menu-row"
                                onClick={() => {
                                    props.onPropSubTabChange("view");
                                    props.onSelectTab("properties");
                                }}
                            >
                                <Palette size={14} />
                                <span>工作区背景色</span>
                            </button>
                            <button type="button" className="art-file-menu-row" onClick={() => props.onOpenModal("toolbar-settings")}>
                                <SlidersHorizontal size={14} />
                                <span>工具栏设置</span>
                            </button>
                            <button type="button" className="art-file-menu-row" onClick={() => props.onOpenModal("add-artboard")}>
                                <Frame size={14} />
                                <span>添加画板</span>
                            </button>
                            <button type="button" className="art-file-menu-row" onClick={props.onUploadFileClick}>
                                <ImagePlus size={14} />
                                <span>添加素材</span>
                            </button>
                            <button type="button" className="art-file-menu-row" onClick={() => props.onMoreToolsSubTabChange("video")}>
                                <Film size={14} />
                                <span>视频创作</span>
                            </button>
                            <button type="button" className="art-file-menu-row" onClick={() => props.onMoreToolsSubTabChange("document")}>
                                <FileText size={14} />
                                <span>生成文件</span>
                            </button>
                            <button type="button" className="art-file-menu-row" onClick={() => props.onSelectTab("layers")}>
                                <Layers size={14} />
                                <span>对象操作</span>
                            </button>
                        </div>

                        <div className="art-more-tool-cards">
                            <button type="button" className="art-outline-block-btn" onClick={() => props.onOpenModal("voice-podcast")}>
                                <Mic size={14} />
                                文本配音与播客
                            </button>
                            <button type="button" className="art-outline-block-btn" onClick={() => props.onOpenModal("font-gen")}>
                                <Type size={14} />
                                字体生成
                            </button>
                            <button type="button" className="art-outline-block-btn" onClick={() => props.onOpenModal("studio-3d")}>
                                <Box size={14} />
                                3D 工作室
                            </button>
                            <button type="button" className="art-outline-block-btn" onClick={() => props.onRunWorkflow("请为当前品牌或主题设计一套现代极简 Logo 视觉方案，包含图形标志概念、配色规范与版式展示。")}>
                                <Sparkles size={14} />
                                Logo 设计
                            </button>
                        </div>

                        <section className="art-accordion">
                            <button type="button" className="art-accordion-head" onClick={() => toggleSection("seq")}>
                                <span>图片序列</span>
                                {openSections.seq ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                            {openSections.seq ? (
                                <div className="art-accordion-body">
                                    <button type="button" className="art-outline-block-btn" onClick={props.onSpawnImageSequence}>
                                        新建图片序列
                                    </button>
                                </div>
                            ) : null}
                        </section>
                    </div>
                ) : null}
            </div>
        </aside>
    );
}
