import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent, type WheelEvent } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useOutletContext, useParams } from "react-router";
import { Alert, Input } from "antd";
import { AppModal } from "@/components/ui/product/app-modal";
import { zipSync } from "fflate";
import {
    ArrowUp,
    Bot,
    Box,
    Check,
    ChevronDown,
    Clapperboard,
    Copy,
    Download,
    Eraser,
    FileCode2,
    FileText,
    Film,
    FolderOpen,
    Frame,
    Globe,
    Hand,
    HelpCircle,
    Home,
    Image as ImageIcon,
    ImagePlus,
    Layers,
    LayoutGrid,
    Link2,
    ListTodo,
    Map as MapIcon,
    Maximize2,
    MessageCircle,
    Minimize2,
    Minus,
    MoreHorizontal,
    MousePointer2,
    PanelLeftClose,
    PanelLeftOpen,
    PanelRightClose,
    Pencil,
    Pin,
    Plus,
    Presentation,
    Save,
    Scan,
    Scissors,
    Settings2,
    SlidersHorizontal,
    Sparkles,
    Square,
    Trash2,
    Type,
    Upload,
    WandSparkles,
    X,
} from "lucide-react";

import { CachedResourceImage } from "@/components/cached-resource-image";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { ModelPicker } from "@/components/model-picker";
import { useDesignGeneration } from "@/pages/design/shared/use-design-generation";
import { useDesignHandoffStore } from "@/pages/design/shared/use-design-handoff-store";
import { useDesignXiaoying } from "@/pages/design/shared/use-design-xiaoying";
import { DesignXiaoyingThread, useDesignCreationAgent, type DesignXiaoyingMediaItem } from "@/pages/design/shared/design-xiaoying-thread";
import { uploadDesignAgentImageUrl } from "@/pages/design/shared/use-design-xiaoying";
import { ThinkingLevelSlider } from "@/components/thinking-level-slider";
import { modelCapabilityConfigFor } from "@/lib/model-capabilities";
import { LEGACY_TEXT_THINKING_CONFIG, thinkingLevelsFor } from "@/lib/text-thinking";
import type { AgentCreationAttachment } from "@/services/api/agent";
import { createBlankDesignDocument, currentDesignPage } from "@/lib/design/store";
import { DesignStoreProvider, useDesignStore, useDesignStoreApi } from "@/lib/design/store-context";
import { type DesignElement, type DesignDocument, type DesignPage } from "@/lib/design/contracts";
import { createDesignDocument, createDesignId } from "@/lib/design/document";
import { getDesignDocument, listDesignDocuments, createDesignDocument as createRemoteDesignDocument, saveDesignDocument, deleteDesignDocument, type DesignDocumentSummary } from "@/services/api/design";
import { emitDesignDocumentsChanged, onDesignDocumentsChanged } from "@/pages/design/shared/design-events";
import { getResourceBlob, resolveResourceUrl, resourceFileUrl, resourceIdFromStorageKey, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import { resolveImageUrl } from "@/services/image-storage";
import { useAssetStore, type ImageAsset } from "@/stores/use-asset-store";
import { useConfigStore } from "@/stores/use-config-store";
import { designModelOptionLabel, pickDefaultDesignModel } from "@/pages/design/shared/capabilities";
import { artMediaGenerationIntent } from "./art-media-intent";
import { listAddedSkills, type AddedSkillReference } from "@/services/api/skills";
import { listGenerationTasks, type GenerationTask } from "@/services/api/task-center";
import { designShellCanvasId, type DesignLayoutOption } from "@/lib/design/agent";
import { getAgentSession, listAgentSessions, type AgentApproval, type AgentSession } from "@/services/api/agent";
import { loadAssetLibraryPage } from "@/services/user-data-sync";
import { useMonaShell } from "@/pages/design/shell/mona-shell-context";
import { StudioSideRail } from "@/pages/design/shell/studio-side-rail";
import {
    applyArtAssistantEvent,
    applyArtDefaultStyle,
    artboardPointFromClient,
    artboardFitZoom,
    artExportExtension,
    artGenerationDraftFromTask,
    artPageFromLayersHandoff,
    createArtSaveInput,
    isArtSnapshotCurrent,
    partitionArtHandoffItems,
    safeArtExportName,
    snapArtElementPosition,
    ART_DESCRIPTION,
    type ArtAssistantLogEntry,
    type ArtAlignmentGuides,
    type ArtComment,
    type ArtDoodle,
} from "./design-art-persistence";
import { resolvePendingArtApproval, type PendingArtApproval } from "./design-art-approval";
import {
    type ArtCanvasGeneratorNode,
    type ArtCanvasTool,
    type ArtClipboardPayload,
    type ArtComposerMode,
    type ArtCustomFont,
    type ArtDrawerTab,
    type ArtModalKind,
    type ArtMoreToolsSubTab,
    type ArtObjectVersion,
    type ArtPropertySubTab,
    type ArtReferenceItem,
    type ArtWebLayoutConfig,
} from "./design-art-types";
import { DesignArtDrawer } from "./design-art-drawer";
import { DesignArtModals, LocalProjectsSlideOver } from "./design-art-modals";
import "./design-art-module.css";

type StudioAssetContext = {
    assets: InsertAssetPayload[];
    removeAsset: (index: number) => void;
    clearAssets?: () => void;
    openAssetPicker?: () => void;
};

type ArtExportFormat = "png" | "jpeg" | "webp";
type Doodle = ArtDoodle;
type ElementDrag = {
    id: string;
    x: number;
    y: number;
    startX: number;
    startY: number;
} & ({ mode: "move" } | { mode: "resize"; width: number; height: number; aspect: number; lockAspect: boolean });

function extractArtResourceStorageKey(src?: string, assetId?: string): string | undefined {
    const idTrimmed = assetId?.trim();
    if (idTrimmed && (idTrimmed.startsWith("resource:") || idTrimmed.startsWith("image:"))) return idTrimmed;
    const srcTrimmed = src?.trim();
    if (!srcTrimmed) return undefined;
    if (srcTrimmed.startsWith("resource:") || srcTrimmed.startsWith("image:")) return srcTrimmed;
    const match = srcTrimmed.match(/\/resources\/([^/?#]+)\/file(?:$|[?#])/i);
    if (!match) return undefined;
    try {
        const decoded = decodeURIComponent(match[1]);
        if (decoded.startsWith("resource:")) return decoded;
        return decoded ? resourceStorageKey(decoded) : undefined;
    } catch {
        return undefined;
    }
}

function imageSource(asset: InsertAssetPayload) {
    if (asset.kind !== "image") return "";
    return asset.dataUrl || asset.url || resolveResourceUrl(asset.storageKey) || asset.storageKey || "";
}

function downloadBlob(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function documentMetadata(doc: DesignDocument) {
    return { ...(doc.metadata || {}), subModule: "art" };
}

export function DesignArtModule() {
    return (
        <DesignStoreProvider>
            <DesignArtWorkspace />
        </DesignStoreProvider>
    );
}

function DesignArtWorkspace() {
    const { documentId } = useParams<{ documentId?: string }>();
    const navigate = useNavigate();
    const context = useOutletContext<StudioAssetContext>();
    const monaShell = useMonaShell();
    const store = useDesignStoreApi();
    const document = useDesignStore((state) => state.document);
    const documentReady = Boolean(document);
    const documentLoading = useDesignStore((state) => state.loading);
    const pageIndex = useDesignStore((state) => state.pageIndex);
    const selectedIds = useDesignStore((state) => state.selectedIds);
    const dirty = useDesignStore((state) => state.dirty);
    const snapEnabled = useDesignStore((state) => state.snapEnabled);
    const zoom = useDesignStore((state) => state.viewport.zoom);
    const panX = useDesignStore((state) => state.viewport.panX);
    const panY = useDesignStore((state) => state.viewport.panY);
    const page = useDesignStore((state) => currentDesignPage(state));
    const selected = useMemo(() => (page ? page.elements.filter((element) => selectedIds.includes(element.id)) : []), [page, selectedIds]);

    // Column & panel layout states (Mona Art 1:1 defaults)
    const [agentOpen, setAgentOpen] = useState(true);
    const [agentMaximized, setAgentMaximized] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(true);
    const [drawerTab, setDrawerTab] = useState<ArtDrawerTab>("references");
    const [propSubTab, setPropSubTab] = useState<ArtPropertySubTab>("props");
    const [moreToolsSubTab, setMoreToolsSubTab] = useState<ArtMoreToolsSubTab>("more");
    const [hasVisibleArtboard, setHasVisibleArtboard] = useState(false);
    const [stageWidth, setStageWidth] = useState(900);
    const [stageBg, setStageBg] = useState("");

    // Project list & menus
    const [projectList, setProjectList] = useState<DesignDocumentSummary[]>([]);
    const [openProjectMenu, setOpenProjectMenu] = useState<{ id: string; top: number; left: number } | null>(null);
    const [localProjectsOpen, setLocalProjectsOpen] = useState(false);

    // Popovers & Modals
    const [activeModal, setActiveModal] = useState<ArtModalKind>(null);
    const [exportMenuOpen, setExportMenuOpen] = useState(false);
    const [pageMenuOpen, setPageMenuOpen] = useState(false);
    const [historyMenuOpen, setHistoryMenuOpen] = useState(false);
    const [composerPlusOpen, setComposerPlusOpen] = useState(false);
    const [composerModeMenuOpen, setComposerModeMenuOpen] = useState(false);
    const [dockSelectMenuOpen, setDockSelectMenuOpen] = useState(false);
    const [dockGenMenuOpen, setDockGenMenuOpen] = useState(false);
    const [objectMenuOpen, setObjectMenuOpen] = useState(false);
    const [showMinimap, setShowMinimap] = useState(false);

    // Agent & Composer states (3 modes: agent / image / video)
    const [composerMode, setComposerMode] = useState<ArtComposerMode>("agent");
    const [selectedAgentModel, setSelectedAgentModel] = useState("");
    const [assistantText, setAssistantText] = useState("");
    const [assistantLog, setAssistantLog] = useState<ArtAssistantLogEntry[]>([]);
    const [agentSessions, setAgentSessions] = useState<AgentSession[]>([]);
    const [activeAgentSessionId, setActiveAgentSessionId] = useState("");
    const [pendingApproval, setPendingApproval] = useState<PendingArtApproval | null>(null);
    const [approvalSubmitting, setApprovalSubmitting] = useState(false);
    const [layoutOptions, setLayoutOptions] = useState<DesignLayoutOption[]>([]);
    const [composerRefImage, setComposerRefImage] = useState("");
    const [composerRefName, setComposerRefName] = useState("");
    const [composerAspect, setComposerAspect] = useState("auto");
    const [composerVideoSpec, setComposerVideoSpec] = useState("adaptive · 5s · 720p");

    // Generation, References, Canvas Tools, Metadata
    const [activeTool, setActiveTool] = useState<ArtCanvasTool>("select");
    const [brushColor, setBrushColor] = useState("#60a5fa");
    const [brushWidth, setBrushWidth] = useState(3);
    const [defaultStyle, setDefaultStyle] = useState("");
    const [selectedImageModel, setSelectedImageModel] = useState("");
    const [selectedVideoModel, setSelectedVideoModel] = useState("");
    const [generatedTasks, setGeneratedTasks] = useState<GenerationTask[]>([]);
    const [comments, setComments] = useState<ArtComment[]>([]);
    const [doodles, setDoodles] = useState<Doodle[]>([]);
    const [currentStroke, setCurrentStroke] = useState<Array<{ x: number; y: number }> | null>(null);
    const [references, setReferences] = useState<ArtReferenceItem[]>([]);
    const [objectVersions, setObjectVersions] = useState<ArtObjectVersion[]>([]);
    const [customFonts, setCustomFonts] = useState<ArtCustomFont[]>([]);
    const [speakerNotesByPage, setSpeakerNotesByPage] = useState<Record<string, string>>({});
    const [webLayout, setWebLayout] = useState<ArtWebLayoutConfig>({ layoutMode: "fixed", pageTitle: "", pageLang: "zh-CN", links: [] });
    const [generatorNodes, setGeneratorNodes] = useState<ArtCanvasGeneratorNode[]>([]);
    const [clipboardBuffer, setClipboardBuffer] = useState<DesignElement[]>([]);
    const [autoAttachSelection, setAutoAttachSelection] = useState(true);
    const [autoAttachRefs, setAutoAttachRefs] = useState(true);
    const [toolbarVisibility, setToolbarVisibility] = useState<Record<string, boolean>>({});

    // Skills, Assets, Status
    const [skills, setSkills] = useState<AddedSkillReference[]>([]);
    const [skillsError, setSkillsError] = useState("");
    const [pinnedSkillIds, setPinnedSkillIds] = useState<string[]>([]);
    const [assetSearch, setAssetSearch] = useState("");
    const [remoteImageAssets, setRemoteImageAssets] = useState<ImageAsset[]>([]);
    const [assetLoading, setAssetLoading] = useState(false);
    const [stageGrid, setStageGrid] = useState(false);
    const [alignmentGuides, setAlignmentGuides] = useState<ArtAlignmentGuides>({ vertical: [], horizontal: [] });
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");
    const [saveInFlight, setSaveInFlight] = useState(false);

    // Refs
    const saveLock = useRef(false);
    const activeSave = useRef<Promise<void> | null>(null);
    const saveQueued = useRef(false);
    const saveAgain = useRef(false);
    const deletingIdRef = useRef("");
    const [confirmDeleteProject, setConfirmDeleteProject] = useState<DesignDocumentSummary | null>(null);
    const [deletingProject, setDeletingProject] = useState(false);
    const [renameTarget, setRenameTarget] = useState<DesignDocumentSummary | null>(null);
    const [renameInput, setRenameInput] = useState("");
    const persistRef = useRef<() => Promise<void>>(async () => undefined);
    const commentsRef = useRef(comments);
    const doodlesRef = useRef(doodles);
    commentsRef.current = comments;
    doodlesRef.current = doodles;
    const loadedId = useRef<string | undefined>(undefined);
    const readyDocumentId = useRef<string | undefined>(undefined);
    const consumedHandoff = useRef(false);
    const stageRef = useRef<HTMLDivElement>(null);
    const pageTrackRef = useRef<HTMLDivElement>(null);
    const fittedPageIds = useRef(new Set<string>());
    const centerFrame = useRef<number | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const pdfFileRef = useRef<HTMLInputElement>(null);
    const composerRefInput = useRef<HTMLInputElement>(null);
    const genNodeRefInput = useRef<HTMLInputElement>(null);
    const genNodeUploadTargetId = useRef<string | null>(null);
    const dragRef = useRef<ElementDrag | null>(null);
    const panRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
    const spaceDown = useRef(false);

    const sendHandoff = useDesignHandoffStore((state) => state.send);
    const consumeHandoff = useDesignHandoffStore((state) => state.consume);
    const xiaoying = useDesignXiaoying();
    const creationAgent = useDesignCreationAgent({
        defaultReasoningMode: "off",
        defaultOutputPreference: "concise",
        defaultPermissionMode: "auto",
        onSessionCreated: (created) => {
            setAgentSessions((prev) => [created, ...prev.filter((row) => row.id !== created.id)]);
            setActiveAgentSessionId(created.id);
            const doc = store.getState().document;
            if (doc) {
                store.getState().setState({
                    document: { ...doc, metadata: { ...(doc.metadata || {}), agentSessionId: created.id } },
                    dirty: true,
                });
            }
        },
    });
    const insertXiaoyingMedia = useCallback((item: DesignXiaoyingMediaItem) => {
        const src = resolveResourceUrl(item.storageKey, item.url) || item.url;
        if (!src) return;
        setHasVisibleArtboard(true);
        if (item.kind === "video") store.getState().addVideo({ src, assetId: item.storageKey });
        else store.getState().addImage({ src, assetId: item.storageKey });
    }, [store]);
    const generation = useDesignGeneration("art", { projectId: documentId });
    const libraryAssets = useAssetStore((state) => state.assets);

    const localImageAssets = useMemo(() => libraryAssets.filter((asset): asset is ImageAsset => asset.kind === "image" && (!assetSearch || asset.title.toLowerCase().includes(assetSearch.toLowerCase()))), [libraryAssets, assetSearch]);
    const imageAssets = useMemo(() => {
        const merged = new Map<string, ImageAsset>();
        for (const asset of [...remoteImageAssets, ...localImageAssets]) merged.set(asset.id, asset);
        return [...merged.values()];
    }, [localImageAssets, remoteImageAssets]);

    const effectiveImageModel = pickDefaultDesignModel(generation.config, generation.models.image, selectedImageModel, generation.config.imageModel);
    const effectiveVideoModel = pickDefaultDesignModel(generation.config, generation.models.video, selectedVideoModel, generation.config.videoModel);
    const effectiveAgentModel = pickDefaultDesignModel(xiaoying.config, xiaoying.models, selectedAgentModel, xiaoying.config.textModel);
    const agentThinkingLevels = useMemo(
        () => thinkingLevelsFor(modelCapabilityConfigFor(xiaoying.config, effectiveAgentModel).text?.thinking || LEGACY_TEXT_THINKING_CONFIG),
        [xiaoying.config, effectiveAgentModel],
    );

    /** 选择即写回后台配置，刷新或切换子模块后仍沿用所选系统模型。 */
    const handleAgentModelChange = useCallback((next: string) => {
        setSelectedAgentModel(next);
        useConfigStore.getState().updateConfig("textModel", next);
    }, []);
    const handleImageModelChange = useCallback((next: string) => {
        setSelectedImageModel(next);
        useConfigStore.getState().updateConfig("imageModel", next);
    }, []);
    const handleVideoModelChange = useCallback((next: string) => {
        setSelectedVideoModel(next);
        useConfigStore.getState().updateConfig("videoModel", next);
    }, []);

    const flashNotice = useCallback((msg: string) => {
        setNotice(msg);
        window.setTimeout(() => setNotice((curr) => (curr === msg ? "" : curr)), 2800);
    }, []);

    // Close open popovers on outside click / Escape
    useEffect(() => {
        const closeAll = () => {
            setExportMenuOpen(false);
            setPageMenuOpen(false);
            setHistoryMenuOpen(false);
            setComposerPlusOpen(false);
            setComposerModeMenuOpen(false);
            setDockSelectMenuOpen(false);
            setDockGenMenuOpen(false);
            setObjectMenuOpen(false);
            setOpenProjectMenu(null);
        };
        const handleOutside = (event: MouseEvent) => {
            const target = event.target as HTMLElement | null;
            if (!target) return;
            if (!target.closest(".art-popover-anchor, .art-popover-menu")) closeAll();
        };
        const handleKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") closeAll();
        };
        window.addEventListener("mousedown", handleOutside);
        window.addEventListener("keydown", handleKey);
        return () => {
            window.removeEventListener("mousedown", handleOutside);
            window.removeEventListener("keydown", handleKey);
        };
    }, []);

    // Measure stage width for responsive Zoom bar placement (bottom-right on wide, top-right on narrow)
    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const measure = () => setStageWidth(stage.clientWidth || 900);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(stage);
        return () => observer.disconnect();
    }, []);

    const fitStageToPage = useCallback(() => {
        const stage = stageRef.current;
        const state = store.getState();
        const activePage = currentDesignPage(state);
        if (!stage || !activePage || !stage.clientWidth || !stage.clientHeight) return false;
        const fit = artboardFitZoom({ width: stage.clientWidth, height: stage.clientHeight }, activePage);
        state.setViewport({ zoom: fit, panX: 0, panY: 0 });
        if (centerFrame.current !== null) window.cancelAnimationFrame(centerFrame.current);
        centerFrame.current = window.requestAnimationFrame(() => {
            centerFrame.current = null;
            const board = pageTrackRef.current?.children.item(state.pageIndex) as HTMLElement | null;
            if (!board) return;
            stage.scrollLeft = Math.max(0, board.offsetLeft + board.offsetWidth / 2 - stage.clientWidth / 2);
            stage.scrollTop = Math.max(0, board.offsetTop + board.offsetHeight / 2 - stage.clientHeight / 2);
        });
        return true;
    }, [store]);

    useEffect(() => {
        if (!hasVisibleArtboard) return;
        const pageId = page?.id;
        const stage = stageRef.current;
        if (!pageId || !stage || fittedPageIds.current.has(pageId)) return;
        const fitWhenMeasured = () => {
            if (!fittedPageIds.current.has(pageId) && fitStageToPage()) fittedPageIds.current.add(pageId);
        };
        fitWhenMeasured();
        const observer = new ResizeObserver(fitWhenMeasured);
        observer.observe(stage);
        return () => observer.disconnect();
    }, [page?.id, hasVisibleArtboard, fitStageToPage]);

    useEffect(
        () => () => {
            if (centerFrame.current !== null) window.cancelAnimationFrame(centerFrame.current);
        },
        [],
    );

    // Load remote assets
    useEffect(() => {
        let disposed = false;
        const timer = window.setTimeout(() => {
            setAssetLoading(true);
            void loadAssetLibraryPage({ page: 1, pageSize: 60, kind: "image", query: assetSearch || undefined })
                .then((result) => {
                    if (!disposed) setRemoteImageAssets(result.assets.filter((asset): asset is ImageAsset => asset.kind === "image"));
                })
                .catch(() => undefined)
                .finally(() => {
                    if (!disposed) setAssetLoading(false);
                });
        }, 250);
        return () => {
            disposed = true;
            window.clearTimeout(timer);
        };
    }, [assetSearch]);

    // Load projects & skills
    const loadProjects = useCallback(async () => {
        try {
            const result = await listDesignDocuments();
            setProjectList(result.items.filter((item) => item.subModule === "art"));
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "项目列表读取失败");
        }
    }, []);

    useEffect(() => onDesignDocumentsChanged(() => void loadProjects()), [loadProjects]);

    useEffect(() => {
        void loadProjects();
        void listAddedSkills()
            .then((result) => {
                setSkills(result.skills);
                setSkillsError("");
            })
            .catch((cause) => setSkillsError(cause instanceof Error ? `技能列表读取失败：${cause.message}` : "技能列表读取失败"));
    }, [loadProjects]);

    // Poll generation tasks for current project
    useEffect(() => {
        if (!documentId) {
            setGeneratedTasks([]);
            return;
        }
        let disposed = false;
        const controller = new AbortController();
        const refresh = async () => {
            try {
                const tasks = await listGenerationTasks(100, { projectId: documentId }, undefined, controller.signal);
                if (disposed) return false;
                setGeneratedTasks((current) => {
                    const merged = new Map(current.map((task) => [task.id, task]));
                    for (const task of tasks) merged.set(task.id, task);
                    return [...merged.values()].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).slice(0, 100);
                });
                return tasks.some((task) => task.status === "queued" || task.status === "running");
            } catch {
                return false;
            }
        };
        let timer = 0;
        const poll = async () => {
            const active = await refresh();
            if (!disposed && active) timer = window.setTimeout(() => void poll(), 2500);
        };
        void poll();
        return () => {
            disposed = true;
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [documentId]);

    // Load Agent sessions
    useEffect(() => {
        if (!documentId) {
            setAgentSessions([]);
            setActiveAgentSessionId("");
            return;
        }
        let disposed = false;
        void listAgentSessions({ surface: "creation", limit: 30 })
            .then((result) => {
                if (disposed) return;
                setAgentSessions(result.sessions);
                const savedId = store.getState().document?.metadata?.agentSessionId;
                if (typeof savedId === "string" && savedId) {
                    if (savedId !== creationAgent.sessionId) void restoreAgentSession(savedId);
                } else if (creationAgent.sessionId) {
                    creationAgent.reset();
                    setActiveAgentSessionId("");
                }
            })
            .catch(() => undefined);
        return () => {
            disposed = true;
        };
    }, [documentId]);

    async function restoreAgentSession(sessionId: string) {
        setActiveAgentSessionId(sessionId);
        setAssistantLog([]);
        setPendingApproval(null);
        if (!sessionId) return;
        try {
            await creationAgent.restoreSession(sessionId);
        } catch (cause) {
            setError(cause instanceof Error ? `会话恢复失败：${cause.message}` : "会话恢复失败");
        }
    }

    // Load document on route change
    useEffect(() => {
        let disposed = false;
        loadedId.current = documentId;
        readyDocumentId.current = undefined;
        if (!documentId) {
            const blank = createBlankDesignDocument("未命名工程");
            blank.pages[0] = { ...blank.pages[0], name: "未命名工程", width: 1024, height: 1024, background: "#141417" };
            blank.metadata = { subModule: "art", comments: [], doodles: [] };
            store.getState().loadDocument(blank);
            store.getState().setViewport({ zoom: 1, panX: 0, panY: 0 });
            readyDocumentId.current = documentId;
            setHasVisibleArtboard(false);
            setComments([]);
            setDoodles([]);
            setDefaultStyle("");
            setGeneratorNodes([]);
            return () => {
                disposed = true;
            };
        }
        store.getState().setLoading(true);
        void getDesignDocument(documentId)
            .then((result) => {
                if (disposed) return;
                store.getState().loadDocument(result.doc, { remoteId: result.id, revision: result.revision });
                readyDocumentId.current = documentId;
                const hasContent = result.doc.pages.length > 1 || result.doc.pages.some((p) => p.elements.length > 0) || Boolean(result.doc.metadata?.artboardCreated);
                setHasVisibleArtboard(hasContent);
                setComments((result.doc.metadata?.comments || []) as ArtComment[]);
                setDoodles((result.doc.metadata?.doodles || []) as Doodle[]);
                setDefaultStyle(String(result.doc.metadata?.defaultStyle || ""));
                if (result.doc.metadata?.speakerNotes && typeof result.doc.metadata.speakerNotes === "object") {
                    setSpeakerNotesByPage(result.doc.metadata.speakerNotes as Record<string, string>);
                }
                if (result.doc.metadata?.webLayout && typeof result.doc.metadata.webLayout === "object") {
                    setWebLayout(result.doc.metadata.webLayout as ArtWebLayoutConfig);
                }
            })
            .catch((cause) => {
                if (!disposed) setError(cause instanceof Error ? cause.message : "项目读取失败");
            })
            .finally(() => {
                if (!disposed) store.getState().setLoading(false);
            });
        return () => {
            disposed = true;
        };
    }, [documentId, store]);

    // Persistence
    const persist = useCallback(async () => {
        const state = store.getState();
        if (!state.document) return;
        if (deletingIdRef.current && deletingIdRef.current === state.remoteId) return;
        if (saveLock.current) {
            saveQueued.current = true;
            return activeSave.current || undefined;
        }
        saveLock.current = true;
        setSaveInFlight(true);
        setError("");
        const savedDocument: DesignDocument = {
            ...state.document,
            metadata: {
                ...(state.document.metadata || {}),
                subModule: "art",
                artboardCreated: hasVisibleArtboard,
                defaultStyle,
                speakerNotes: speakerNotesByPage,
                webLayout,
            },
        };
        const savedComments = commentsRef.current;
        const savedDoodles = doodlesRef.current;
        const saveRouteId = loadedId.current;
        const input = createArtSaveInput(savedDocument, savedComments, savedDoodles);
        let resolveActiveSave!: () => void;
        activeSave.current = new Promise<void>((resolve) => {
            resolveActiveSave = resolve;
        });
        try {
            const result = state.remoteId ? await saveDesignDocument(state.remoteId, input) : await createRemoteDesignDocument(input);
            const latest = store.getState();
            const sameRoute = loadedId.current === saveRouteId;
            const sameDocument = sameRoute && latest.document === state.document;
            const unchanged =
                sameDocument &&
                isArtSnapshotCurrent(state.document, savedComments, savedDoodles, {
                    document: latest.document,
                    comments: commentsRef.current,
                    doodles: doodlesRef.current,
                });
            if (unchanged) {
                latest.loadDocument({ ...result.doc, metadata: { ...documentMetadata(result.doc), comments: savedComments, doodles: savedDoodles } }, { remoteId: result.id, revision: result.revision });
            } else if (sameDocument) {
                latest.setState({ remoteId: result.id, revision: result.revision, dirty: true });
                saveAgain.current = true;
            }
            await loadProjects();
            if (sameRoute && (!saveRouteId || saveRouteId === result.id)) navigate(`/plugins/design/art/${result.id}`, { replace: true });
        } catch (cause) {
            setError(cause instanceof Error ? `保存未完成：${cause.message}` : "保存未完成，请检查网络后重试");
        } finally {
            saveLock.current = false;
            setSaveInFlight(false);
            activeSave.current = null;
            resolveActiveSave();
            const shouldSaveAgain = saveQueued.current || saveAgain.current;
            saveQueued.current = false;
            saveAgain.current = false;
            if (shouldSaveAgain) window.setTimeout(() => void persistRef.current(), 0);
        }
    }, [defaultStyle, hasVisibleArtboard, loadProjects, navigate, speakerNotesByPage, store, webLayout]);
    persistRef.current = persist;

    useEffect(() => {
        if (!dirty || !document) return;
        const timer = window.setTimeout(() => void persist(), 1800);
        return () => window.clearTimeout(timer);
    }, [dirty, document, persist]);

    useEffect(() => {
        const beforeUnload = (event: BeforeUnloadEvent) => {
            if (!dirty) return;
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", beforeUnload);
        return () => window.removeEventListener("beforeunload", beforeUnload);
    }, [dirty]);

    // Cross-module handoff
    useEffect(() => {
        consumedHandoff.current = false;
    }, [documentId]);

    useEffect(() => {
        if (consumedHandoff.current) return;
        if (documentLoading || !documentReady || readyDocumentId.current !== documentId) return;
        consumedHandoff.current = true;
        const items = consumeHandoff("art");
        const { insertable, deferred } = partitionArtHandoffItems(items);
        const preserve = [...deferred];
        const remaining = [...insertable];
        let disposed = false;
        void (async () => {
            for (const item of insertable) {
                try {
                    let src = (item.storageKey ? resourceFileUrl(resourceIdFromStorageKey(item.storageKey)) : "") || item.url || item.dataUrl || "";
                    let assetId = item.id || resourceIdFromStorageKey(item.storageKey) || undefined;
                    if (item.file && (item.kind === "image" || item.kind === "video")) {
                        const uploaded = await uploadResourceFile(item.file, item.kind, {
                            fileName: item.file.name,
                            width: item.width,
                            height: item.height,
                        });
                        src = resourceFileUrl(uploaded.id);
                        assetId = uploaded.id;
                    }
                    if (disposed) return;
                    if (item.kind === "image") {
                        setHasVisibleArtboard(true);
                        if (!src || !store.getState().addImage({ src, assetId, naturalWidth: item.width, naturalHeight: item.height })) preserve.push(item);
                    } else if (item.kind === "video") {
                        setHasVisibleArtboard(true);
                        if (!src || !store.getState().addVideo({ src, assetId, naturalWidth: item.width, naturalHeight: item.height })) preserve.push(item);
                    } else if (item.kind === "layers") {
                        setHasVisibleArtboard(true);
                        const newPage = artPageFromLayersHandoff(item);
                        if (!store.getState().addLayerPage(newPage)) preserve.push(item);
                    }
                    remaining.shift();
                } catch (cause) {
                    if (disposed) return;
                    preserve.push(item);
                    remaining.shift();
                    setError(cause instanceof Error ? `传入素材暂未插入：${cause.message}` : "传入素材暂未插入，请检查资源后重试。");
                }
            }
            if (disposed) return;
            if (preserve.length) {
                sendHandoff("art", preserve, "art");
                preserve.length = 0;
                flashNotice("部分素材暂未能插入，已保留在传递队列中。");
            }
        })();
        return () => {
            disposed = true;
            if (remaining.length || preserve.length) sendHandoff("art", [...preserve, ...remaining], "art");
        };
    }, [consumeHandoff, documentId, documentLoading, documentReady, flashNotice, sendHandoff, store]);

    // Outlet asset picker insertion
    const insertAssets = useCallback(
        (assets: InsertAssetPayload[]) => {
            if (!assets.length) return;
            setHasVisibleArtboard(true);
            assets.forEach((asset) => {
                const src = imageSource(asset);
                if (src) {
                    store.getState().addImage({
                        src,
                        assetId: asset.kind === "image" ? asset.storageKey || asset.assetId : undefined,
                        naturalWidth: asset.kind === "image" ? asset.width : undefined,
                        naturalHeight: asset.kind === "image" ? asset.height : undefined,
                    });
                    setReferences((prev) => [
                        {
                            id: createDesignId("ref"),
                            name: asset.title || "资产库图片",
                            kind: "image",
                            src: (asset.kind === "image" && asset.storageKey) || src,
                            selectedForRound: true,
                            createdAt: new Date().toISOString(),
                        },
                        ...prev,
                    ]);
                }
            });
        },
        [store],
    );

    useEffect(() => {
        if (!context.assets.length) return;
        insertAssets(context.assets);
        if (context.clearAssets) context.clearAssets();
        else for (let index = context.assets.length - 1; index >= 0; index--) context.removeAsset(index);
    }, [context.assets, context.clearAssets, context.removeAsset, insertAssets]);

    // File uploads
    const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files || []);
        try {
            for (const file of files) {
                if (file.type.startsWith("image/")) {
                    const src = await new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(String(reader.result));
                        reader.onerror = () => reject(new Error("文件读取失败"));
                        reader.readAsDataURL(file);
                    });
                    const image = new Image();
                    image.src = src;
                    await image.decode();
                    setHasVisibleArtboard(true);
                    store.getState().addImage({ src, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight });
                    setReferences((prev) => [
                        {
                            id: createDesignId("ref"),
                            name: file.name,
                            kind: "image",
                            src,
                            selectedForRound: true,
                            createdAt: new Date().toISOString(),
                        },
                        ...prev,
                    ]);
                } else {
                    setReferences((prev) => [
                        {
                            id: createDesignId("ref"),
                            name: file.name,
                            kind: file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "document",
                            src: "",
                            selectedForRound: true,
                            createdAt: new Date().toISOString(),
                        },
                        ...prev,
                    ]);
                    flashNotice(`已将「${file.name}」加入参考面板`);
                }
            }
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "文件导入未完成");
        } finally {
            event.target.value = "";
        }
    };

    const onPdfUpload = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setHasVisibleArtboard(true);
        store.getState().addPage({ name: file.name.replace(/\.pdf$/i, ""), width: 1240, height: 1754, background: "#ffffff" });
        store.getState().addText({ text: `已导入 PDF：${file.name}`, x: 80, y: 120, width: 1080, fontSize: 36, color: "#111827" });
        setReferences((prev) => [
            {
                id: createDesignId("ref"),
                name: file.name,
                kind: "document",
                src: "",
                selectedForRound: true,
                createdAt: new Date().toISOString(),
            },
            ...prev,
        ]);
        flashNotice(`已导入 PDF「${file.name}」并创建对应画板`);
        event.target.value = "";
    };

    const onComposerRefFile = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file || !file.type.startsWith("image/")) return;
        const reader = new FileReader();
        reader.onload = () => {
            const url = String(reader.result || "");
            setComposerRefImage(url);
            setComposerRefName(file.name);
        };
        reader.readAsDataURL(file);
        event.target.value = "";
    };

    const onGenNodeRefFile = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        const targetId = genNodeUploadTargetId.current;
        if (!file || !targetId || !file.type.startsWith("image/")) return;
        const reader = new FileReader();
        reader.onload = () => {
            const url = String(reader.result || "");
            setGeneratorNodes((prev) => prev.map((n) => (n.id === targetId ? { ...n, refImage: url, refName: file.name } : n)));
        };
        reader.readAsDataURL(file);
        event.target.value = "";
    };

    // Canvas pointer interactions
    const startElementDrag = (event: ReactPointerEvent<HTMLDivElement>, element: DesignElement) => {
        event.stopPropagation();
        store.getState().select(element.id);
        if (activeTool !== "select" || element.locked) return;
        dragRef.current = { mode: "move", id: element.id, x: element.x, y: element.y, startX: event.clientX, startY: event.clientY };
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    };

    const startElementResize = (event: ReactPointerEvent<HTMLButtonElement>, element: DesignElement) => {
        event.preventDefault();
        event.stopPropagation();
        if (element.locked) return;
        store.getState().select(element.id);
        dragRef.current = {
            mode: "resize",
            id: element.id,
            x: element.x,
            y: element.y,
            width: element.width,
            height: element.height,
            startX: event.clientX,
            startY: event.clientY,
            aspect: element.width / Math.max(1, element.height),
            lockAspect: element.kind === "image" || element.kind === "video",
        };
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const boardRectFor = (target: EventTarget | null) => {
        const board = target instanceof Element ? target.closest<HTMLElement>(".art-board-surface") : null;
        const activeBoard = stageRef.current?.querySelector<HTMLElement>(".art-board-surface.is-current");
        return (board || activeBoard)?.getBoundingClientRect() || stageRef.current?.getBoundingClientRect();
    };

    const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (drag && page) {
            if (drag.mode === "move") {
                const moving = page.elements.find((element) => element.id === drag.id);
                if (moving) {
                    const rawX = drag.x + (event.clientX - drag.startX) / zoom;
                    const rawY = drag.y + (event.clientY - drag.startY) / zoom;
                    if (snapEnabled) {
                        const snapped = snapArtElementPosition(
                            {
                                x: rawX,
                                y: rawY,
                                width: moving.width,
                                height: moving.height,
                                pageWidth: page.width,
                                pageHeight: page.height,
                                elementId: drag.id,
                            },
                            page.elements as Array<DesignElement & { hidden?: boolean }>,
                        );
                        store.getState().updateElement(drag.id, { x: snapped.x, y: snapped.y });
                        setAlignmentGuides(snapped.guides);
                    } else {
                        store.getState().updateElement(drag.id, { x: Math.round(rawX), y: Math.round(rawY) });
                        setAlignmentGuides({ vertical: [], horizontal: [] });
                    }
                }
            } else {
                const dx = (event.clientX - drag.startX) / zoom;
                const dy = (event.clientY - drag.startY) / zoom;
                const widthDelta = Math.abs(dx) >= Math.abs(dy) ? dx : dy * drag.aspect;
                const width = Math.max(24, Math.round(drag.width + widthDelta));
                const height = drag.lockAspect ? Math.max(24, Math.round(width / drag.aspect)) : Math.max(24, Math.round(drag.height + dy));
                store.getState().updateElement(drag.id, { width, height });
            }
        }
        if (currentStroke && page) {
            const rect = boardRectFor(event.target);
            if (rect) {
                const point = artboardPointFromClient({ x: event.clientX, y: event.clientY }, rect, zoom);
                setCurrentStroke((points) => (points ? [...points, point] : points));
            }
        }
        if (panRef.current) {
            store.getState().setViewport({
                panX: panRef.current.panX + event.clientX - panRef.current.x,
                panY: panRef.current.panY + event.clientY - panRef.current.y,
            });
        }
    };

    const onPointerUp = () => {
        dragRef.current = null;
        panRef.current = null;
        setAlignmentGuides({ vertical: [], horizontal: [] });
        if (currentStroke && page) {
            setDoodles((items) => {
                const next = [...items, { id: createDesignId("stroke"), pageId: page.id, points: currentStroke, color: brushColor, width: brushWidth }];
                doodlesRef.current = next;
                return next;
            });
            setCurrentStroke(null);
            store.getState().setState({ dirty: true });
        }
    };

    const onStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (spaceDown.current || event.button === 1 || activeTool === "pan") {
            panRef.current = { x: event.clientX, y: event.clientY, panX: store.getState().viewport.panX, panY: store.getState().viewport.panY };
            event.currentTarget.setPointerCapture(event.pointerId);
            return;
        }
        if (activeTool === "draw" && page) {
            setHasVisibleArtboard(true);
            const rect = boardRectFor(event.target);
            if (!rect) return;
            setCurrentStroke([artboardPointFromClient({ x: event.clientX, y: event.clientY }, rect, zoom)]);
            event.currentTarget.setPointerCapture(event.pointerId);
        }
    };

    const onStageClick = (event: React.MouseEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement;
        if (target.closest(".art-gen-node-card, .art-floating-selection-bar")) return;
        if (activeTool === "frame") {
            setActiveModal("add-artboard");
            setActiveTool("select");
            return;
        }
        if (activeTool === "comment" && page) {
            setHasVisibleArtboard(true);
            const rect = boardRectFor(event.target);
            if (!rect) return;
            const point = artboardPointFromClient({ x: event.clientX, y: event.clientY }, rect, zoom);
            const text = window.prompt("添加画布批注");
            if (text?.trim()) {
                setComments((items) => {
                    const next = [...items, { id: createDesignId("comment"), pageId: page.id, x: point.x, y: point.y, text: text.trim(), createdAt: new Date().toISOString() }];
                    commentsRef.current = next;
                    return next;
                });
                store.getState().setState({ dirty: true });
            }
            return;
        }
        if (target.classList.contains("art-stage") || target.classList.contains("art-stage-track")) {
            store.getState().clearSelection();
        }
    };

    const onWheel = (event: WheelEvent<HTMLDivElement>) => {
        if (event.ctrlKey || event.metaKey) {
            event.preventDefault();
            store.getState().zoomBy(event.deltaY < 0 ? 1.08 : 0.92);
        }
    };

    // Keyboard shortcuts (V, H, C, B, Cmd+Z/Y/D, Delete/Backspace, Space pan)
    useEffect(() => {
        const down = (event: KeyboardEvent) => {
            const isEditing = event.target instanceof HTMLElement && Boolean(event.target.closest("input, textarea, select, [contenteditable=true]"));
            if (isEditing || event.altKey) return;
            if (event.code === "Space") {
                spaceDown.current = true;
                event.preventDefault();
                return;
            }
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
                event.preventDefault();
                if (event.shiftKey) store.getState().redo();
                else store.getState().undo();
                return;
            }
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y") {
                event.preventDefault();
                store.getState().redo();
                return;
            }
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "d") {
                event.preventDefault();
                store.getState().duplicateSelected();
                return;
            }
            if (event.key === "Delete" || event.key === "Backspace") {
                if (store.getState().selectedIds.length) {
                    event.preventDefault();
                    store.getState().removeSelected();
                }
                return;
            }
            const map: Record<string, ArtCanvasTool> = { v: "select", h: "pan", c: "comment", b: "draw" };
            const next = map[event.key.toLowerCase()];
            if (next) {
                event.preventDefault();
                setActiveTool(next);
            }
        };
        const up = (event: KeyboardEvent) => {
            if (event.code === "Space") spaceDown.current = false;
        };
        const clear = () => {
            spaceDown.current = false;
        };
        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        window.addEventListener("blur", clear);
        return () => {
            window.removeEventListener("keydown", down);
            window.removeEventListener("keyup", up);
            window.removeEventListener("blur", clear);
        };
    }, [store]);

    // Agent run
    const runAssistant = async (promptOverride?: string, skillIdsOverride?: string[]) => {
        const basePrompt = promptOverride ?? assistantText;
        const prompt = applyArtDefaultStyle(basePrompt.trim(), defaultStyle);
        if (!prompt || !page || !document) return;
        if (!promptOverride) setAssistantText("");
        setAgentOpen(true);
        setLayoutOptions([]);
        setPendingApproval(null);
        try {
            const imageUrls: Array<{ url: string; name: string; role: AgentCreationAttachment["role"] }> = [];
            if (composerRefImage) imageUrls.push({ url: composerRefImage, name: composerRefName || "参考图", role: "reference" });
            if (autoAttachRefs) {
                for (const r of references) if (r.selectedForRound && r.url) imageUrls.push({ url: r.url, name: r.name || "参考图", role: "reference" });
            }
            const selectedImages = page.elements.filter((el) => el.kind === "image" && selectedIds.includes(el.id) && (el.assetId || el.src));
            const canvasImages = selectedImages.length
                ? selectedImages
                : page.elements.filter((el) => el.kind === "image" && !el.hidden && (el.assetId || el.src)).slice(0, 2);
            for (const el of canvasImages) {
                if (el.kind === "image" && (el.assetId || el.src)) {
                    imageUrls.push({ url: el.assetId || el.src, name: el.name || "画板图片", role: "source" });
                }
            }
            const attachments: AgentCreationAttachment[] = [];
            const seen = new Set<string>();
            for (const entry of imageUrls) {
                if (attachments.length >= 4) break;
                const attachment = await uploadDesignAgentImageUrl(entry.url, entry.name, entry.role);
                if (!attachment || seen.has(attachment.storageKey)) continue;
                seen.add(attachment.storageKey);
                attachments.push(attachment);
            }
            const result = await creationAgent.sendMessage({
                prompt,
                selectedTextModel: effectiveAgentModel || undefined,
                selectedImageModel: effectiveImageModel || undefined,
                selectedVideoModel: effectiveVideoModel || undefined,
                attachments,
                pinnedSkillIds: skillIdsOverride ?? pinnedSkillIds,
                allowMediaTasks: true,
                sessionIdOverride: activeAgentSessionId || undefined,
            });
            if (result?.sessionId && result.sessionId !== activeAgentSessionId) {
                setActiveAgentSessionId(result.sessionId);
            }
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "小影运行失败");
        }
    };

    const decideApproval = async (decision: "approve" | "reject") => {
        if (!pendingApproval || !pendingApproval.runId || approvalSubmitting) return;
        setApprovalSubmitting(true);
        setError("");
        try {
            await xiaoying.decideApproval(pendingApproval.runId, pendingApproval.value.approvalId, decision);
            setPendingApproval(null);
            if (activeAgentSessionId) await restoreAgentSession(activeAgentSessionId);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "审批提交失败");
        } finally {
            setApprovalSubmitting(false);
        }
    };

    const applyLayout = (option: DesignLayoutOption) => {
        setHasVisibleArtboard(true);
        for (const item of option.elements) {
            if (item.elementId) {
                const target = page?.elements.find((element) => element.id === item.elementId);
                if (target)
                    store.getState().updateElement(target.id, {
                        x: item.x ?? target.x,
                        y: item.y ?? target.y,
                        width: item.width ?? target.width,
                        height: item.height ?? target.height,
                        ...(target.kind === "text" ? { fontSize: item.fontSize ?? target.fontSize, color: item.color ?? target.color, align: item.align ?? target.align } : {}),
                    } as Partial<DesignElement>);
            } else if (item.kind === "text" && item.text) {
                store.getState().addText({
                    text: item.text,
                    x: item.x,
                    y: item.y,
                    width: item.width,
                    height: item.height,
                    fontSize: item.fontSize,
                    color: item.color,
                    align: item.align,
                });
            }
        }
        setLayoutOptions([]);
    };

    // Direct generation (used by composer Image/Video modes, on-canvas generator cards, and More Tools drawer)
    const executeMediaGeneration = async (opts: { mode: "image" | "video"; prompt: string; aspect?: string; duration?: string; model?: string; refImageUrl?: string; onNodeId?: string }) => {
        const cleanPrompt = opts.prompt.trim();
        if (!cleanPrompt) return;
        const mode = opts.mode;
        const candidates = generation.models[mode];
        const chosen = opts.model && candidates.includes(opts.model) ? opts.model : mode === "image" ? effectiveImageModel : effectiveVideoModel;
        const selectedRefs = autoAttachSelection
            ? selected
                  .filter((element): element is Extract<DesignElement, { kind: "image" }> => element.kind === "image")
                  .slice(0, 6)
                  .map((img) => ({
                      id: img.assetId || img.id,
                      name: img.name || "画布选区参考",
                      type: "image/png",
                      dataUrl: img.src,
                      storageKey: img.src.startsWith("resource:") ? img.src : undefined,
                  }))
            : [];
        const refs = opts.refImageUrl ? [{ id: createDesignId("ref"), name: "指定参考图", type: "image/png", dataUrl: opts.refImageUrl }, ...selectedRefs] : selectedRefs;

        if (opts.onNodeId) {
            setGeneratorNodes((prev) => prev.map((n) => (n.id === opts.onNodeId ? { ...n, status: "running", progressText: "生成中...", error: "" } : n)));
        }

        try {
            const ratio = opts.aspect && opts.aspect !== "auto" ? opts.aspect : "1:1";
            const result = await generation.run({
                mode,
                model: chosen || undefined,
                prompt: mode === "image" ? applyArtDefaultStyle(cleanPrompt, defaultStyle) : cleanPrompt,
                ...(mode === "image" ? { referenceImages: refs, configOverrides: { size: ratio, count: "1" } } : { referenceImages: refs, configOverrides: { videoSeconds: opts.duration || "5" } }),
                metadata: { documentId: documentId || undefined },
                onTaskUpdate: (task) => {
                    setGeneratedTasks((items) => [task, ...items.filter((item) => item.id !== task.id)].slice(0, 30));
                    if (opts.onNodeId && task.progress != null) {
                        setGeneratorNodes((prev) => prev.map((n) => (n.id === opts.onNodeId ? { ...n, progressText: `生成中 ${task.progress}%` } : n)));
                    }
                },
            });

            if (mode === "image") {
                const images = (result as { images?: Array<{ dataUrl?: string; storageKey?: string; width?: number; height?: number }> }).images || [];
                const usable = images.filter((i) => i.dataUrl || i.storageKey);
                if (!usable.length) throw new Error("图片任务已完成，但未返回可用文件地址");
                setHasVisibleArtboard(true);
                let firstUrl = "";
                for (const img of usable) {
                    const src = img.dataUrl || resolveResourceUrl(img.storageKey) || img.storageKey || "";
                    if (!firstUrl) firstUrl = img.storageKey || src;
                    store.getState().addImage({ src, assetId: img.storageKey, naturalWidth: img.width, naturalHeight: img.height });
                }
                if (opts.onNodeId) {
                    setGeneratorNodes((prev) => prev.map((n) => (n.id === opts.onNodeId ? { ...n, status: "done", resultUrl: firstUrl, progressText: "已完成" } : n)));
                }
                flashNotice("图像生成完成并已插入画布");
            } else {
                const video = result.video;
                const src = video?.dataUrl || resolveResourceUrl(video?.storageKey) || "";
                if (!video || !src) throw new Error("视频任务已完成，但未返回可用文件地址");
                setHasVisibleArtboard(true);
                store.getState().addVideo({ src, assetId: video.storageKey, naturalWidth: video.width, naturalHeight: video.height });
                if (opts.onNodeId) {
                    setGeneratorNodes((prev) => prev.map((n) => (n.id === opts.onNodeId ? { ...n, status: "done", resultUrl: src, progressText: "已完成" } : n)));
                }
                flashNotice("视频生成完成并已插入画布");
            }
        } catch (cause) {
            const msg = cause instanceof Error ? cause.message : "生成未完成";
            setError(msg);
            if (opts.onNodeId) {
                setGeneratorNodes((prev) => prev.map((n) => (n.id === opts.onNodeId ? { ...n, status: "error", error: msg } : n)));
            }
        }
    };

    // Spawn on-canvas generator card (Mona Art 1:1 signature feature!)
    const spawnGeneratorNode = (mode: "image" | "video", initialPrompt = "", refImage = "") => {
        setExportMenuOpen(false);
        setPageMenuOpen(false);
        setDockGenMenuOpen(false);
        setDockSelectMenuOpen(false);
        const node: ArtCanvasGeneratorNode = {
            id: createDesignId("gen"),
            mode,
            x: 0,
            y: 0,
            width: 1024,
            height: 1024,
            prompt: initialPrompt,
            aspect: "auto",
            duration: "5",
            resolution: "720p",
            model: mode === "image" ? effectiveImageModel : effectiveVideoModel,
            refImage,
            status: "idle",
        };
        setGeneratorNodes((prev) => [...prev, node]);
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                const stage = stageRef.current;
                const cards = stage?.querySelectorAll<HTMLElement>(".art-gen-node-card");
                const lastCard = cards?.[cards.length - 1];
                if (!stage || !lastCard) return;
                const stageRect = stage.getBoundingClientRect();
                const cardRect = lastCard.getBoundingClientRect();
                const cur = store.getState().viewport;
                const deltaX = stageRect.left + stageRect.width / 2 - (cardRect.left + cardRect.width / 2);
                const deltaY = stageRect.top + (stageRect.height - 68) / 2 - (cardRect.top + cardRect.height / 2);
                store.getState().setViewport({ panX: Math.round(cur.panX + deltaX), panY: Math.round(cur.panY + deltaY) });
            });
        });
    };

    const handleComposerSubmit = () => {
        if (composerMode === "agent") {
            void runAssistant();
            return;
        }
        const prompt = assistantText.trim();
        if (!prompt) return;
        setAssistantText("");
        const durationMatch = composerVideoSpec.match(/(\d+)s/);
        void executeMediaGeneration({
            mode: composerMode,
            prompt,
            aspect: composerAspect,
            duration: durationMatch?.[1] || "5",
            refImageUrl: composerRefImage || undefined,
        });
    };

    // Add Artboard from Modal
    const handleAddArtboard = (width: number, height: number) => {
        if (!hasVisibleArtboard && document && document.pages.length === 1 && document.pages[0].elements.length === 0) {
            store.getState().updatePage(0, { name: document.title || "未命名工程", width, height, background: "#141417" });
            setHasVisibleArtboard(true);
            fittedPageIds.current.clear();
            window.requestAnimationFrame(() => fitStageToPage());
        } else {
            store.getState().addPage({ name: `画板 ${(document?.pages.length ?? 0) + 1}`, width, height, background: "#141417" });
            setHasVisibleArtboard(true);
        }
        flashNotice(`已添加 ${width} × ${height} 画板`);
    };

    // Project CRUD
    const createProject = async () => {
        try {
            const used = new Set(projectList.map((p) => p.title));
            let seq = projectList.length + 1;
            let nextTitle = `未命名工程 ${seq}`;
            while (used.has(nextTitle)) {
                seq += 1;
                nextTitle = `未命名工程 ${seq}`;
            }
            const doc = createDesignDocument(nextTitle, "1:1");
            doc.pages[0] = { ...doc.pages[0], name: nextTitle, width: 1024, height: 1024, background: "#141417" };
            doc.metadata = { subModule: "art", comments: [], doodles: [], artboardCreated: false };
            const result = await createRemoteDesignDocument({ title: doc.title, description: ART_DESCRIPTION, coverUrl: "", pageCount: 1, doc });
            creationAgent.reset();
            setActiveAgentSessionId("");
            setAssistantLog([]);
            setReferences([]);
            setComposerRefImage("");
            setComposerRefName("");
            setHasVisibleArtboard(false);
            monaShell?.closeGlobalView();
            setProjectList((prev) => [{ ...result, subModule: result.subModule || "art" }, ...prev.filter((p) => p.id !== result.id)]);
            emitDesignDocumentsChanged();
            navigate(`/plugins/design/art/${result.id}`);
            flashNotice(`已新建「${nextTitle}」`);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "新建工程未完成");
        }
    };

    const renameProject = async (project: DesignDocumentSummary) => {
        setRenameTarget(project);
        setRenameInput(project.title);
    };

    const commitRenameProject = async () => {
        const project = renameTarget;
        const title = renameInput.trim();
        if (!project || !title) return;
        try {
            const loaded = await getDesignDocument(project.id);
            await saveDesignDocument(project.id, {
                title,
                description: ART_DESCRIPTION,
                coverUrl: loaded.coverUrl,
                pageCount: loaded.pageCount,
                doc: { ...loaded.doc, title },
            });
            await loadProjects();
            if (project.id === documentId) store.getState().setTitle(title);
            setRenameTarget(null);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "重命名失败");
        }
    };

    const duplicateProject = async (project: DesignDocumentSummary) => {
        try {
            const loaded = await getDesignDocument(project.id);
            const doc = {
                ...loaded.doc,
                title: `${loaded.title} 副本`,
                pages: loaded.doc.pages.map((item) => ({
                    ...item,
                    id: createDesignId("page"),
                    elements: item.elements.map((element) => ({ ...element, id: createDesignId("el") })),
                })),
            };
            const result = await createRemoteDesignDocument({ title: doc.title, description: ART_DESCRIPTION, coverUrl: loaded.coverUrl, pageCount: doc.pages.length, doc });
            await loadProjects();
            navigate(`/plugins/design/art/${result.id}`);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "复制工程失败");
        }
    };

    const removeProject = async (project: DesignDocumentSummary) => {
        setConfirmDeleteProject(project);
    };

    const confirmRemoveProject = async () => {
        const project = confirmDeleteProject;
        if (!project) return;
        const isOpenDocument = project.id === documentId || project.id === store.getState().remoteId;
        deletingIdRef.current = project.id;
        setDeletingProject(true);
        if (isOpenDocument) {
            saveQueued.current = false;
            saveAgain.current = false;
            store.getState().setState({ dirty: false });
        }
        try {
            await deleteDesignDocument(project.id);
            setProjectList((prev) => prev.filter((item) => item.id !== project.id));
            emitDesignDocumentsChanged();
            setConfirmDeleteProject(null);
            flashNotice(`已删除「${project.title || "未命名工程"}」`);
            if (isOpenDocument) {
                creationAgent.reset();
                setActiveAgentSessionId("");
                navigate("/plugins/design/art", { replace: true });
            } else deletingIdRef.current = "";
        } catch (cause) {
            deletingIdRef.current = "";
            setError(cause instanceof Error ? cause.message : "删除工程失败");
        } finally {
            setDeletingProject(false);
        }
    };

    // Export handlers (ALL 9 exact MONA export items + Save to Asset Library)
    const handleExportAction = async (action: string) => {
        setExportMenuOpen(false);
        if (!document || !page) return;
        const safeName = safeArtExportName(document.title || "未命名工程");
        try {
            if (action === "png") {
                await exportDesignPage(page, document.title || "未命名工程", 2, "image/png", doodlesRef.current);
                flashNotice("已导出选中画板为 PNG");
            } else if (action === "jpeg") {
                await exportDesignPage(page, document.title || "未命名工程", 2, "image/jpeg", doodlesRef.current);
                flashNotice("已导出选中画板为 JPEG");
            } else if (action === "batch") {
                const entries: Record<string, Uint8Array> = {};
                for (const [idx, item] of document.pages.entries()) {
                    const blob = await renderDesignPage(item, 2, "image/png", doodlesRef.current);
                    entries[`${safeName}-${idx + 1}.png`] = new Uint8Array(await blob.arrayBuffer());
                }
                downloadBlob(new Blob([zipSync(entries)], { type: "application/zip" }), `${safeName}-批量导出.zip`);
                flashNotice(`已批量导出 ${document.pages.length} 个画板`);
            } else if (action === "workspace") {
                const payload = JSON.stringify({ ...document, metadata: { ...document.metadata, comments: commentsRef.current, doodles: doodlesRef.current, speakerNotes: speakerNotesByPage, webLayout } }, null, 2);
                downloadBlob(new Blob([payload], { type: "application/json" }), `${safeName}.yingce-art.json`);
                flashNotice("已导出完整工作空间文件");
            } else if (action === "html") {
                const title = webLayout.pageTitle || document.title || "影策作品";
                const slidesHtml = await Promise.all(
                    document.pages.map(async (p) => {
                        const blob = await renderDesignPage(p, 1, "image/png", doodlesRef.current);
                        const dataUrl = await new Promise<string>((res) => {
                            const r = new FileReader();
                            r.onload = () => res(String(r.result));
                            r.readAsDataURL(blob);
                        });
                        const note = speakerNotesByPage[p.id] ? `<p class="note">${speakerNotesByPage[p.id]}</p>` : "";
                        return `<section class="board"><h2>${p.name}</h2><img src="${dataUrl}" width="${p.width}" height="${p.height}" alt="${p.name}" />${note}</section>`;
                    }),
                );
                const linksHtml = webLayout.links.map((l) => `<a href="${l.href}" target="_blank" rel="noreferrer">${l.label}</a>`).join("");
                const html = `<!doctype html><html lang="${webLayout.pageLang || "zh-CN"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{margin:0;background:#111113;color:#f4f4f6;font-family:system-ui,sans-serif;padding:32px;display:grid;gap:32px;justify-items:center}nav{display:flex;gap:14px}nav a{color:#93c5fd}.board{max-width:${webLayout.layoutMode === "responsive" ? "100%" : "none"};text-align:center}.board img{max-width:100%;height:auto;border-radius:10px;box-shadow:0 16px 40px rgba(0,0,0,.45)}.note{color:#a1a1aa;font-size:14px}</style></head><body><nav>${linksHtml}</nav>${slidesHtml.join("")}</body></html>`;
                downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), `${safeName}.html`);
                flashNotice("已导出 HTML 网站");
            } else if (action === "pptx-all" || action === "pptx-editable") {
                const entries: Record<string, Uint8Array> = {};
                const encoder = new TextEncoder();
                const manifest = {
                    format: action === "pptx-editable" ? "editable-slides-package" : "raster-slides-package",
                    title: document.title,
                    slides: document.pages.map((p, idx) => ({
                        index: idx + 1,
                        name: p.name,
                        width: p.width,
                        height: p.height,
                        speakerNote: speakerNotesByPage[p.id] || "",
                        texts: p.elements.filter((e) => e.kind === "text"),
                    })),
                };
                entries["slides-manifest.json"] = encoder.encode(JSON.stringify(manifest, null, 2));
                for (const [idx, item] of document.pages.entries()) {
                    const blob = await renderDesignPage(item, 2, "image/png", doodlesRef.current);
                    entries[`slide-${idx + 1}.png`] = new Uint8Array(await blob.arrayBuffer());
                }
                downloadBlob(new Blob([zipSync(entries)], { type: "application/zip" }), `${safeName}-PPTX演示包.zip`);
                flashNotice(action === "pptx-editable" ? "已导出可编辑文字演示包" : "已导出全部画板演示包");
            } else if (action === "psd") {
                const entries: Record<string, Uint8Array> = {};
                const encoder = new TextEncoder();
                entries["layers-manifest.json"] = encoder.encode(JSON.stringify({ width: page.width, height: page.height, layers: page.elements }, null, 2));
                const flat = await renderDesignPage(page, 2, "image/png", doodlesRef.current);
                entries["composite.png"] = new Uint8Array(await flat.arrayBuffer());
                downloadBlob(new Blob([zipSync(entries)], { type: "application/zip" }), `${safeName}-分层图层包.zip`);
                flashNotice("已导出分层图层包");
            } else if (action === "mp4") {
                const videoEl = page.elements.find((e) => e.kind === "video");
                if (videoEl && videoEl.kind === "video") {
                    const anchor = globalThis.document.createElement("a");
                    anchor.href = videoEl.src;
                    anchor.download = `${safeName}.mp4`;
                    anchor.click();
                    flashNotice("已导出画板视频");
                } else {
                    const blob = await renderDesignPage(page, 1, "image/png", doodlesRef.current);
                    downloadBlob(blob, `${safeName}-帧画面.png`);
                    flashNotice("当前画板暂无视频图层，已导出静帧画面；可在底部「视频生成」创建动态视频。");
                }
            } else if (action === "to-assets") {
                const blob = await renderDesignPage(page, 2, "image/png", doodlesRef.current);
                const uploaded = await uploadResourceFile(blob, "image", { fileName: `${safeName}.png`, width: page.width * 2, height: page.height * 2 });
                const storageKey = resourceStorageKey(uploaded.id);
                const url = resourceFileUrl(uploaded.id);
                useAssetStore.getState().addAsset({
                    kind: "image",
                    title: document.title || "未命名工程",
                    coverUrl: url,
                    tags: ["创意画板"],
                    source: "design-studio",
                    status: "draft",
                    metadata: { source: "design-studio", documentId },
                    data: { dataUrl: url, storageKey, width: uploaded.width || page.width * 2, height: uploaded.height || page.height * 2, bytes: uploaded.size, mimeType: uploaded.mimeType || "image/png" },
                });
                flashNotice("已保存到影策素材库");
            }
        } catch (cause) {
            setError(cause instanceof Error ? `导出未完成：${cause.message}` : "导出未完成");
        }
    };

    // File menu actions (all 19 items)
    const handleFileAction = (action: string) => {
        switch (action) {
            case "remix":
                if (document) {
                    const activeSummary = projectList.find((p) => p.id === documentId);
                    if (activeSummary) void duplicateProject(activeSummary);
                    else {
                        store.getState().setTitle(`${document.title || "未命名工程"} Remix`);
                        void persist();
                        flashNotice("已创建当前工程的 Remix 分支");
                    }
                }
                break;
            case "font-gen":
                setActiveModal("font-gen");
                break;
            case "studio-3d":
                setActiveModal("studio-3d");
                break;
            case "font-library":
                setActiveModal("font-library");
                break;
            case "object-versions":
                setActiveModal("object-versions");
                break;
            case "new-project":
                void createProject();
                break;
            case "add-asset":
                fileRef.current?.click();
                break;
            case "import-pdf":
                pdfFileRef.current?.click();
                break;
            case "open-project":
            case "local-projects":
                setLocalProjectsOpen(true);
                break;
            case "cloud-project":
            case "share":
            case "publish":
                setActiveModal("share-cloud");
                break;
            case "comments":
                setActiveModal("comments");
                break;
            case "save-copy":
                void (async () => {
                    if (!document) return;
                    const copyDoc = { ...document, title: `${document.title || "未命名工程"} 副本` };
                    const res = await createRemoteDesignDocument({ title: copyDoc.title, description: ART_DESCRIPTION, coverUrl: "", pageCount: copyDoc.pages.length, doc: copyDoc });
                    await loadProjects();
                    flashNotice(`已保存副本「${res.title}」`);
                })();
                break;
            case "close-project":
                navigate("/plugins/design/art");
                setHasVisibleArtboard(false);
                break;
            case "mockup":
                setActiveModal("mockup");
                break;
            case "web-layout":
                setActiveModal("web-layout");
                break;
            case "speaker-notes":
                setActiveModal("speaker-notes");
                break;
            default:
                break;
        }
    };

    // Layer copy/paste/clipboard actions
    const handleCopyObjects = () => {
        if (!selected.length) {
            flashNotice("请先选中一个对象");
            return;
        }
        setClipboardBuffer(selected.map((el) => ({ ...el })));
        flashNotice(`已复制 ${selected.length} 个对象`);
    };

    const handlePasteObjects = () => {
        if (!clipboardBuffer.length) {
            flashNotice("暂无可粘贴的已复制对象");
            return;
        }
        setHasVisibleArtboard(true);
        store.getState().pasteElements(clipboardBuffer);
    };

    const handleCopyToClipboard = async () => {
        if (!selected.length) return;
        const payload: ArtClipboardPayload = { source: "yingce-design-art", elements: selected };
        try {
            await navigator.clipboard.writeText(JSON.stringify(payload));
            setClipboardBuffer(selected.map((el) => ({ ...el })));
            flashNotice("已复制到系统剪贴板");
        } catch {
            setClipboardBuffer(selected.map((el) => ({ ...el })));
            flashNotice("已复制到画布剪贴板");
        }
    };

    const handlePasteFromClipboard = async () => {
        try {
            const text = await navigator.clipboard.readText();
            const parsed = JSON.parse(text) as ArtClipboardPayload;
            if (parsed?.source === "yingce-design-art" && Array.isArray(parsed.elements)) {
                setHasVisibleArtboard(true);
                store.getState().pasteElements(parsed.elements);
                flashNotice(`已粘贴 ${parsed.elements.length} 个对象`);
                return;
            }
        } catch {
            // Fallback to internal buffer
        }
        handlePasteObjects();
    };

    const handleDeleteSelectedOrArtboard = () => {
        if (selected.length) {
            store.getState().removeSelected();
        } else if (hasVisibleArtboard) {
            if (document && document.pages.length > 1) {
                store.getState().removePage(pageIndex);
            } else {
                setHasVisibleArtboard(false);
            }
        }
    };

    // Handoff helpers (floating bar: 图像放大, 去除背景, 调色, 短剧)
    const handoffCurrentImage = async (target: "enhance" | "layers" | "suite/color" | "tv", element?: Extract<DesignElement, { kind: "image" }>) => {
        if (element) {
            sendHandoff(target, [{ kind: "image", id: element.assetId || element.id, storageKey: element.assetId ? resourceStorageKey(element.assetId) : undefined, url: element.src, width: element.naturalWidth, height: element.naturalHeight }], "art");
            navigate(`/plugins/design/${target}`);
            return;
        }
        if (!page) return;
        const firstImg = page.elements.find((e): e is Extract<DesignElement, { kind: "image" }> => e.kind === "image");
        if (firstImg) {
            sendHandoff(
                target,
                [{ kind: "image", id: firstImg.assetId || firstImg.id, storageKey: firstImg.assetId ? resourceStorageKey(firstImg.assetId) : undefined, url: firstImg.src, width: firstImg.naturalWidth, height: firstImg.naturalHeight }],
                "art",
            );
            navigate(`/plugins/design/${target}`);
            return;
        }
        try {
            const blob = await renderDesignPage(page, 1, "image/png", doodlesRef.current);
            const dataUrl = await new Promise<string>((res) => {
                const r = new FileReader();
                r.onload = () => res(String(r.result));
                r.readAsDataURL(blob);
            });
            sendHandoff(target, [{ kind: "image", id: page.id, dataUrl, width: page.width, height: page.height }], "art");
            navigate(`/plugins/design/${target}`);
        } catch {
            navigate(`/plugins/design/${target}`);
        }
    };

    const toggleDrawerTab = (next: ArtDrawerTab) => {
        setExportMenuOpen(false);
        setPageMenuOpen(false);
        if (drawerOpen && drawerTab === next) setDrawerOpen(false);
        else {
            setDrawerTab(next);
            setDrawerOpen(true);
        }
    };

    const activeTitle = document?.title || "未命名工程";
    const allPages = document?.pages ?? [];
    const zoomBarAtBottom = stageWidth >= 900;
    const activeProjectForMenu = openProjectMenu ? projectList.find((item) => item.id === openProjectMenu.id) || null : null;
    const moduleRail = (
        <div className="art-rail-module-content">
            <div className="art-rail-group">
                <div className="art-rail-group-title">创作</div>
                <button type="button" className="art-rail-link is-current" onClick={() => monaShell?.closeGlobalView()}>
                    <ImageIcon size={15} />
                    <span>当前编辑</span>
                </button>
                <button type="button" className="art-rail-link" onClick={() => void createProject()}>
                    <Plus size={15} />
                    <span>新建项目</span>
                </button>
            </div>
            <div className="art-rail-group">
                <div className="art-rail-group-title">最近项目</div>
                {projectList.length ? (
                    projectList.map((project) => (
                        <div key={project.id} className={`art-rail-project-row art-popover-anchor ${project.id === documentId ? "is-current" : ""}`}>
                            <button
                                type="button"
                                className="art-rail-project-open"
                                onClick={() => {
                                    setOpenProjectMenu(null);
                                    monaShell?.closeGlobalView();
                                    navigate(`/plugins/design/art/${project.id}`);
                                }}
                            >
                                <ImageIcon size={14} />
                                <span>{project.title || "未命名项目"}</span>
                            </button>
                            <button
                                type="button"
                                className="art-rail-project-more"
                                aria-label={`项目选项 ${project.title}`}
                                aria-expanded={openProjectMenu?.id === project.id}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    const rect = event.currentTarget.getBoundingClientRect();
                                    const menuHeight = 224;
                                    const menuWidth = 204;
                                    const top = Math.max(12, Math.min(rect.top, window.innerHeight - menuHeight - 12));
                                    const left = Math.min(rect.right + 8, window.innerWidth - menuWidth - 12);
                                    setOpenProjectMenu((current) => (current?.id === project.id ? null : { id: project.id, top, left }));
                                }}
                            >
                                <MoreHorizontal size={14} />
                            </button>
                        </div>
                    ))
                ) : (
                    <button type="button" className="art-rail-empty-btn" onClick={() => void createProject()}>
                        <Plus size={14} />
                        <span>新建第一个项目</span>
                    </button>
                )}
            </div>
        </div>
    );
    const projectMenuPortal =
        openProjectMenu && activeProjectForMenu && typeof window !== "undefined"
            ? createPortal(
                  <div className="art-popover-menu art-project-popover" role="menu" style={{ top: openProjectMenu.top, left: openProjectMenu.left }}>
                      <button
                          type="button"
                          className="art-popover-item"
                          onClick={() => {
                              setOpenProjectMenu(null);
                              monaShell?.closeGlobalView();
                              navigate(`/plugins/design/art/${activeProjectForMenu.id}`);
                          }}
                      >
                          <FolderOpen size={13} />
                          <span>打开</span>
                      </button>
                      <button
                          type="button"
                          className="art-popover-item"
                          onClick={() => {
                              setOpenProjectMenu(null);
                              void renameProject(activeProjectForMenu);
                          }}
                      >
                          <Pencil size={13} />
                          <span>重命名</span>
                      </button>
                      <button
                          type="button"
                          className="art-popover-item"
                          onClick={() => {
                              setOpenProjectMenu(null);
                              void duplicateProject(activeProjectForMenu);
                          }}
                      >
                          <Copy size={13} />
                          <span>复制项目</span>
                      </button>
                      <button
                          type="button"
                          className="art-popover-item is-danger"
                          onClick={() => {
                              setOpenProjectMenu(null);
                              void removeProject(activeProjectForMenu);
                          }}
                      >
                          <Trash2 size={13} />
                          <span>删除项目</span>
                      </button>
                      <div className="art-popover-footer-meta">
                          <strong>{activeProjectForMenu.title || "未命名项目"}</strong>
                          <div>
                              <span>最近更新</span>
                              <span>{activeProjectForMenu.pageCount} 个画板</span>
                          </div>
                      </div>
                  </div>,
                  window.document.body,
              )
            : null;

    return (
        <div className="art-studio-root">
            {/* Hidden file inputs */}
            <input ref={fileRef} type="file" accept="image/*,video/*,audio/*,.pdf" multiple hidden onChange={onFile} />
            <input ref={pdfFileRef} type="file" accept=".pdf" hidden onChange={onPdfUpload} />
            <input ref={composerRefInput} type="file" accept="image/*" hidden onChange={onComposerRefFile} />
            <input ref={genNodeRefInput} type="file" accept="image/*" hidden onChange={onGenNodeRefFile} />

            <StudioSideRail title="创作">{moduleRail}</StudioSideRail>
            {projectMenuPortal}

            {/* ================= COL 2: AGENT CHAT PANEL ================= */}
            {agentOpen ? (
                <section className={`art-agent-col ${agentMaximized ? "is-maximized" : ""}`} aria-label="创意对话助手">
                    <header className="art-agent-header">
                        <div className="art-agent-title-wrap">
                            <span className="art-agent-badge" aria-hidden="true">
                                <Sparkles size={13} />
                            </span>
                            <input className="art-agent-title-input" aria-label="工程名称" value={activeTitle} onChange={(e) => store.getState().setTitle(e.target.value)} />
                            {saveInFlight ? <span className="art-save-pill">保存中</span> : dirty ? <span className="art-save-dot" title="有未保存修改" /> : null}
                        </div>
                        <div className="art-agent-header-btns">
                            <button
                                type="button"
                                className="art-icon-btn"
                                aria-label="新建工程会话"
                                title="新建工程会话"
                                onClick={() => {
                                    setActiveAgentSessionId("");
                                    setAssistantLog([]);
                                    setLayoutOptions([]);
                                    setPendingApproval(null);
                                    creationAgent.reset();
                                    xiaoying.stop();
                                }}
                            >
                                <Plus size={15} />
                            </button>
                            <div className="art-popover-anchor">
                                <button type="button" className="art-icon-btn" aria-label="对话历史" title="对话历史" onClick={() => setHistoryMenuOpen((v) => !v)}>
                                    <ChevronDown size={14} />
                                </button>
                                {historyMenuOpen ? (
                                    <div className="art-popover-menu art-popover-right">
                                        <div className="art-popover-caption">对话历史</div>
                                        {agentSessions.length ? (
                                            agentSessions.map((s) => (
                                                <button
                                                    key={s.id}
                                                    type="button"
                                                    className={`art-popover-item ${s.id === activeAgentSessionId ? "is-selected" : ""}`}
                                                    onClick={() => {
                                                        setHistoryMenuOpen(false);
                                                        void restoreAgentSession(s.id);
                                                    }}
                                                >
                                                    <span>{s.title || "未命名对话"}</span>
                                                </button>
                                            ))
                                        ) : (
                                            <div className="art-popover-empty">暂无历史会话</div>
                                        )}
                                    </div>
                                ) : null}
                            </div>
                            <button type="button" className="art-icon-btn" aria-label={agentMaximized ? "还原对话区" : "最大化对话区"} title={agentMaximized ? "还原对话区" : "最大化对话区"} onClick={() => setAgentMaximized((v) => !v)}>
                                {agentMaximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                            </button>
                            <button
                                type="button"
                                className="art-icon-btn"
                                aria-label="收起对话区"
                                title="收起对话区"
                                onClick={() => {
                                    setAgentMaximized(false);
                                    setAgentOpen(false);
                                }}
                            >
                                <PanelRightClose size={15} />
                            </button>
                        </div>
                    </header>

                    {/* Pending approval banner */}
                    {pendingApproval ? (
                        <div className="art-approval-box" role="status" aria-label="小影操作审批">
                            <strong>小影请求执行确认</strong>
                            <p>{pendingApproval.value.reason || pendingApproval.value.preview?.description || "请确认是否继续执行此步骤。"}</p>
                            {pendingApproval.value.preview?.items.length ? (
                                <ul>
                                    {pendingApproval.value.preview.items.map((item, idx) => (
                                        <li key={`${item.operation}-${idx}`}>{item.summary}</li>
                                    ))}
                                </ul>
                            ) : null}
                            <div className="art-row-btns">
                                <button type="button" className="art-btn-primary" disabled={approvalSubmitting} onClick={() => void decideApproval("approve")}>
                                    批准继续
                                </button>
                                <button type="button" className="art-btn-ghost" disabled={approvalSubmitting} onClick={() => void decideApproval("reject")}>
                                    拒绝
                                </button>
                            </div>
                        </div>
                    ) : null}

                    {/* Center feed / empty state */}
                    <div className="art-agent-feed">
                        <DesignXiaoyingThread
                            conversation={creationAgent.conversation}
                            outputPreference={creationAgent.outputPreference}
                            compact
                            submitting={creationAgent.running || creationAgent.submitting}
                            approvalSubmitting={creationAgent.approvalSubmitting}
                            onApprove={() => void creationAgent.decideApproval("approve")}
                            onReject={() => void creationAgent.decideApproval("reject")}
                            onAnswerQuestion={(answer) => void runAssistant(answer)}
                            onInsertMedia={insertXiaoyingMedia}
                            onHandoffMedia={(target, item) => {
                                sendHandoff(target, [{ id: item.id, kind: item.kind, url: item.url, storageKey: item.storageKey }], "art");
                                navigate(`/plugins/design/${target}`);
                            }}
                            emptySlot={
                                <div className="art-agent-welcome">
                                    <h2>准备怎么开启你的创作？</h2>
                                    <div className="art-welcome-pills">
                                        <button type="button" className="art-welcome-pill" onClick={() => fileRef.current?.click()}>
                                            <LayoutGrid size={15} className="art-c-purple" />
                                            <span>上传本地参考</span>
                                        </button>
                                        <button type="button" className="art-welcome-pill" onClick={() => setActiveModal("skill-book")}>
                                            <Sparkles size={15} className="art-c-blue" />
                                            <span>选择 Skill 开始创作</span>
                                        </button>
                                        <button type="button" className="art-welcome-pill" onClick={() => context.openAssetPicker?.()}>
                                            <FolderOpen size={15} className="art-c-amber" />
                                            <span>上传品牌素材</span>
                                        </button>
                                        <button
                                            type="button"
                                            className="art-welcome-pill"
                                            onClick={() => {
                                                setDrawerTab("pinterest");
                                                setDrawerOpen(true);
                                            }}
                                        >
                                            <Pin size={15} className="art-c-rose" />
                                            <span>连接灵感 / Pinterest</span>
                                        </button>
                                    </div>
                                </div>
                            }
                        />
                        {layoutOptions.length ? (
                            <div className="art-chat-messages">
                                {layoutOptions.map((option, idx) => (
                                    <article key={`${option.name}-${idx}`} className="art-layout-card">
                                        <strong>{option.name}</strong>
                                        <p>{option.reason}</p>
                                        <button type="button" className="art-btn-secondary art-btn-xs" onClick={() => applyLayout(option)}>
                                            应用方案
                                        </button>
                                    </article>
                                ))}
                            </div>
                        ) : null}
                    </div>

                    {/* Bottom Composer Card (Agent / 图像 / 视频 3 exact modes) */}
                    <div className="art-composer-wrap">
                        {pinnedSkillIds.length ? (
                            <div className="art-pinned-row">
                                {skills
                                    .filter((s) => pinnedSkillIds.includes(s.skillId))
                                    .map((s) => (
                                        <button key={s.skillId} type="button" className="art-pinned-chip" onClick={() => setPinnedSkillIds((ids) => ids.filter((id) => id !== s.skillId))}>
                                            <Sparkles size={11} />
                                            <span>{s.skillName}</span>
                                            <X size={11} />
                                        </button>
                                    ))}
                            </div>
                        ) : null}

                        <div className={`art-composer-card is-${composerMode}`}>
                            {composerMode !== "agent" ? (
                                <div className="art-composer-ref-row">
                                    <button type="button" className="art-ref-slot" onClick={() => composerRefInput.current?.click()} title={composerRefName || "上传参考图"}>
                                        {composerRefImage ? (
                                            <CachedResourceImage storageKey={extractArtResourceStorageKey(composerRefImage)} src={resolveResourceUrl(composerRefImage, composerRefImage)} alt="" />
                                        ) : (
                                            <>
                                                <ImagePlus size={15} />
                                                <span>{composerMode === "video" ? "首帧图" : "参考图"}</span>
                                            </>
                                        )}
                                    </button>
                                    {composerRefImage ? (
                                        <button
                                            type="button"
                                            className="art-ref-clear"
                                            aria-label="清除参考图"
                                            onClick={() => {
                                                setComposerRefImage("");
                                                setComposerRefName("");
                                            }}
                                        >
                                            <X size={12} />
                                        </button>
                                    ) : null}
                                </div>
                            ) : null}

                            <textarea
                                className="art-composer-textarea"
                                aria-label="向创作助手发送消息"
                                rows={composerMode === "agent" ? 3 : 2}
                                value={assistantText}
                                onChange={(e) => setAssistantText(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" && !e.shiftKey) {
                                        e.preventDefault();
                                        handleComposerSubmit();
                                    }
                                }}
                                placeholder={composerMode === "agent" ? "请描述你的设计需求..." : "今天我们要创作什么"}
                            />

                            <div className="art-composer-footer">
                                <div className="art-composer-left">
                                    {composerMode === "agent" ? (
                                        <div className="art-popover-anchor">
                                            <button type="button" className="art-composer-icon-btn" aria-label="添加参考" onClick={() => setComposerPlusOpen((v) => !v)}>
                                                <Plus size={15} />
                                            </button>
                                            {composerPlusOpen ? (
                                                <div className="art-popover-menu art-popover-up">
                                                    <button
                                                        type="button"
                                                        className="art-popover-item"
                                                        onClick={() => {
                                                            setComposerPlusOpen(false);
                                                            fileRef.current?.click();
                                                        }}
                                                    >
                                                        <Upload size={14} />
                                                        <span>上传文件</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="art-popover-item"
                                                        onClick={() => {
                                                            setComposerPlusOpen(false);
                                                            setActiveModal("web-link");
                                                        }}
                                                    >
                                                        <Link2 size={14} />
                                                        <span>链接</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="art-popover-item"
                                                        onClick={() => {
                                                            setComposerPlusOpen(false);
                                                            context.openAssetPicker?.();
                                                        }}
                                                    >
                                                        <Sparkles size={14} />
                                                        <span>选择素材</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="art-popover-item"
                                                        onClick={() => {
                                                            setComposerPlusOpen(false);
                                                            setDrawerTab("assets");
                                                            setDrawerOpen(true);
                                                        }}
                                                    >
                                                        <FolderOpen size={14} />
                                                        <span>上传品牌素材</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="art-popover-item"
                                                        onClick={() => {
                                                            setComposerPlusOpen(false);
                                                            setDrawerTab("pinterest");
                                                            setDrawerOpen(true);
                                                        }}
                                                    >
                                                        <Globe size={14} />
                                                        <span>连接器</span>
                                                    </button>
                                                </div>
                                            ) : null}
                                        </div>
                                    ) : null}

                                    {/* Mode selector pill: Agent / 图像 / 视频 */}
                                    <div className="art-popover-anchor">
                                        <button type="button" className="art-mode-pill" onClick={() => setComposerModeMenuOpen((v) => !v)}>
                                            {composerMode === "agent" ? <Bot size={14} /> : composerMode === "image" ? <ImageIcon size={14} /> : <Film size={14} />}
                                            <span>{composerMode === "agent" ? "Agent" : composerMode === "image" ? "图像" : "视频"}</span>
                                            <ChevronDown size={12} />
                                        </button>
                                        {composerModeMenuOpen ? (
                                            <div className="art-popover-menu art-popover-up">
                                                {(
                                                    [
                                                        { id: "agent", label: "Agent", icon: Bot },
                                                        { id: "image", label: "图像", icon: ImageIcon },
                                                        { id: "video", label: "视频", icon: Film },
                                                    ] as const
                                                ).map((m) => {
                                                    const Icon = m.icon;
                                                    return (
                                                        <button
                                                            key={m.id}
                                                            type="button"
                                                            className={`art-popover-item ${composerMode === m.id ? "is-selected" : ""}`}
                                                            onClick={() => {
                                                                setComposerMode(m.id);
                                                                setComposerModeMenuOpen(false);
                                                            }}
                                                        >
                                                            <Icon size={14} />
                                                            <span>{m.label}</span>
                                                            {composerMode === m.id ? <Check size={13} /> : null}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        ) : null}
                                    </div>

                                    {composerMode === "agent" ? (
                                        <>
                                            <ModelPicker
                                                config={xiaoying.config}
                                                capability="text"
                                                value={effectiveAgentModel}
                                                onChange={handleAgentModelChange}
                                                modelFilter={(model) => xiaoying.models.includes(model)}
                                                placeholder="选择模型"
                                                showSelectedPrice={false}
                                                showOptionPrices={false}
                                                className="art-composer-model-picker"
                                                popoverClassName="mona-model-picker-popover"
                                            />
                                            {agentThinkingLevels.length ? (
                                                <ThinkingLevelSlider
                                                    levels={agentThinkingLevels}
                                                    value={creationAgent.reasoningMode}
                                                    onChange={creationAgent.setReasoningMode}
                                                    disabled={creationAgent.running || creationAgent.submitting}
                                                />
                                            ) : null}
                                        </>
                                    ) : null}

                                    {composerMode === "image" ? (
                                        <>
                                            <select className="art-inline-select" aria-label="图像画幅" value={composerAspect} onChange={(e) => setComposerAspect(e.target.value)}>
                                                <option value="auto">auto</option>
                                                <option value="1:1">1:1</option>
                                                <option value="3:4">3:4</option>
                                                <option value="4:5">4:5</option>
                                                <option value="9:16">9:16</option>
                                                <option value="16:9">16:9</option>
                                            </select>
                                            <ModelPicker
                                                config={generation.config}
                                                capability="image"
                                                value={effectiveImageModel}
                                                onChange={handleImageModelChange}
                                                modelFilter={(model) => generation.models.image.includes(model)}
                                                placeholder="图像模型"
                                                showSelectedPrice={false}
                                                showOptionPrices={false}
                                                className="art-composer-model-picker"
                                                popoverClassName="mona-model-picker-popover"
                                            />
                                        </>
                                    ) : null}

                                    {composerMode === "video" ? (
                                        <>
                                            <select className="art-inline-select" aria-label="视频规格" value={composerVideoSpec} onChange={(e) => setComposerVideoSpec(e.target.value)}>
                                                <option value="adaptive · 5s · 720p">adaptive · 5s · 720p</option>
                                                <option value="adaptive · 10s · 720p">adaptive · 10s · 720p</option>
                                                <option value="16:9 · 5s · 1080p">16:9 · 5s · 1080p</option>
                                                <option value="9:16 · 10s · 1080p">9:16 · 10s · 1080p</option>
                                            </select>
                                            <ModelPicker
                                                config={generation.config}
                                                capability="video"
                                                value={effectiveVideoModel}
                                                onChange={handleVideoModelChange}
                                                modelFilter={(model) => generation.models.video.includes(model)}
                                                placeholder="视频模型"
                                                showSelectedPrice={false}
                                                showOptionPrices={false}
                                                className="art-composer-model-picker"
                                                popoverClassName="mona-model-picker-popover"
                                            />
                                        </>
                                    ) : null}
                                </div>

                                <div className="art-composer-right">
                                    {composerMode === "agent" ? (
                                        <button
                                            type="button"
                                            className={`art-composer-icon-btn ${pinnedSkillIds.length ? "is-active" : ""}`}
                                            aria-label="Skill Book"
                                            title={skillsError || "Skill Book · 挂载技能"}
                                            onClick={() => setActiveModal("skill-book")}
                                        >
                                            <Box size={15} />
                                        </button>
                                    ) : null}
                                    {creationAgent.running || creationAgent.submitting || xiaoying.busy || generation.status === "running" ? (
                                        <button
                                            type="button"
                                            className="art-send-circle is-stop"
                                            aria-label="停止生成"
                                            onClick={() => {
                                                void creationAgent.stop();
                                                xiaoying.stop();
                                                generation.cancel();
                                            }}
                                        >
                                            <X size={14} />
                                        </button>
                                    ) : (
                                        <button type="button" className={`art-send-circle ${assistantText.trim() ? "is-ready" : ""}`} aria-label="发送" disabled={!assistantText.trim()} onClick={handleComposerSubmit}>
                                            <ArrowUp size={15} />
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                        {creationAgent.error || xiaoying.error ? <p className="art-inline-err">{creationAgent.error || xiaoying.error}</p> : null}
                    </div>
                </section>
            ) : null}

            {/* ================= COL 3 + COL 4: UNIFIED CANVAS AREA ================= */}
            {!agentMaximized ? (
                <div className="art-workspace-right">
                    {/* Top Canvas Toolbar (exact 10 toggle tabs + direct actions + 画布 + '+' + 导出 v) */}
                    <header className="art-top-bar">
                        <div className="art-top-bar-group">
                            {(
                                [
                                    { id: "references", label: "参考", icon: LayoutGrid },
                                    { id: "assets", label: "我的素材", icon: FolderOpen },
                                    { id: "pinterest", label: "灵感采集 / Pinterest", icon: Pin },
                                    { id: "clipper", label: "网页剪藏", icon: Scissors },
                                    { id: "files", label: "文件", icon: FileText },
                                    { id: "tasks", label: "任务", icon: ListTodo },
                                    { id: "layers", label: "图层", icon: Layers },
                                    { id: "properties", label: "属性", icon: SlidersHorizontal },
                                ] as const
                            )
                                .filter((item) => toolbarVisibility[item.id] !== false)
                                .map((item) => {
                                    const Icon = item.icon;
                                    const active = drawerOpen && drawerTab === item.id;
                                    return (
                                        <button key={item.id} type="button" className={`art-tool-icon ${active ? "is-active" : ""}`} aria-label={item.label} aria-pressed={active} title={item.label} onClick={() => toggleDrawerTab(item.id)}>
                                            <Icon size={16} />
                                        </button>
                                    );
                                })}

                            {/* #9 Agent Toggle (purple ring matching Mona Art!) */}
                            <button type="button" className={`art-tool-icon is-agent-toggle ${agentOpen ? "is-active" : ""}`} aria-label="切换 Agent 对话面板" aria-pressed={agentOpen} title="Agent" onClick={() => setAgentOpen((v) => !v)}>
                                <Bot size={16} />
                            </button>

                            {/* #10 工具与设置 */}
                            {toolbarVisibility.tools !== false ? (
                                <button
                                    type="button"
                                    className={`art-tool-icon ${drawerOpen && drawerTab === "tools" ? "is-active" : ""}`}
                                    aria-label="工具与设置"
                                    aria-pressed={drawerOpen && drawerTab === "tools"}
                                    title="工具与设置"
                                    onClick={() => toggleDrawerTab("tools")}
                                >
                                    <Settings2 size={16} />
                                </button>
                            ) : null}

                            <span className="art-top-divider" />

                            {/* 输入素材 */}
                            <button type="button" className="art-tool-icon" aria-label="输入素材" title="输入素材" onClick={() => fileRef.current?.click()}>
                                <Upload size={16} />
                            </button>

                            {/* 保存 */}
                            <button type="button" className={`art-tool-icon ${dirty ? "has-dot" : ""}`} aria-label="保存工程" title={saveInFlight ? "保存中..." : dirty ? "保存修改" : "已保存"} disabled={saveInFlight} onClick={() => void persist()}>
                                <Save size={16} />
                            </button>

                            {/* 画布 page pill */}
                            <div className="art-popover-anchor">
                                <button type="button" className="art-canvas-pill" onClick={() => setPageMenuOpen((v) => !v)}>
                                    <LayoutGrid size={14} />
                                    <span>画布{allPages.length > 1 ? ` (${allPages.length})` : ""}</span>
                                </button>
                                {pageMenuOpen ? (
                                    <div className="art-popover-menu">
                                        <div className="art-popover-caption">画布页列表</div>
                                        {allPages.map((p, idx) => (
                                            <button
                                                key={p.id}
                                                type="button"
                                                className={`art-popover-item ${idx === pageIndex ? "is-selected" : ""}`}
                                                onClick={() => {
                                                    store.getState().setPageIndex(idx);
                                                    setHasVisibleArtboard(true);
                                                    setPageMenuOpen(false);
                                                }}
                                            >
                                                <span>{p.name || `画板 ${idx + 1}`}</span>
                                                <small>
                                                    {p.width}×{p.height}
                                                </small>
                                            </button>
                                        ))}
                                    </div>
                                ) : null}
                            </div>

                            {/* '+' 添加画板 */}
                            <button type="button" className="art-tool-icon" aria-label="添加画板" title="添加画板" onClick={() => setActiveModal("add-artboard")}>
                                <Plus size={16} />
                            </button>

                            {/* 导出 v dropdown (9 exact MONA items + asset library) */}
                            <div className="art-popover-anchor">
                                <button type="button" className="art-export-pill" aria-expanded={exportMenuOpen} onClick={() => setExportMenuOpen((v) => !v)}>
                                    <span>导出</span>
                                    <ChevronDown size={13} />
                                </button>
                                {exportMenuOpen ? (
                                    <div className="art-popover-menu art-export-menu">
                                        <button type="button" className="art-popover-item" onClick={() => void handleExportAction("html")}>
                                            <Download size={14} />
                                            <span>导出 HTML 网站</span>
                                        </button>
                                        <button type="button" className="art-popover-item" onClick={() => void handleExportAction("pptx-all")}>
                                            <Presentation size={14} />
                                            <span>全部画板导出为 PPTX...</span>
                                        </button>
                                        <button type="button" className="art-popover-item" onClick={() => void handleExportAction("pptx-editable")}>
                                            <Download size={14} />
                                            <span>导出画板为可编辑文字 PPTX...</span>
                                        </button>
                                        <button type="button" className="art-popover-item" onClick={() => void handleExportAction("psd")}>
                                            <Layers size={14} />
                                            <span>导出 PSD / PSB 图层</span>
                                        </button>
                                        <button type="button" className="art-popover-item" onClick={() => void handleExportAction("mp4")}>
                                            <Film size={14} />
                                            <span>导出 MP4</span>
                                        </button>
                                        <button type="button" className="art-popover-item" onClick={() => void handleExportAction("workspace")}>
                                            <FileCode2 size={14} />
                                            <span>导出工作空间</span>
                                        </button>
                                        <button type="button" className="art-popover-item" onClick={() => void handleExportAction("batch")}>
                                            <Download size={14} />
                                            <span>批量导出所选对象...</span>
                                        </button>
                                        <button type="button" className="art-popover-item" onClick={() => void handleExportAction("png")}>
                                            <Download size={14} />
                                            <span>导出选中项为 PNG</span>
                                        </button>
                                        <button type="button" className="art-popover-item" onClick={() => void handleExportAction("jpeg")}>
                                            <Download size={14} />
                                            <span>导出选中项为 JPEG...</span>
                                        </button>
                                        <div className="art-popover-divider" />
                                        <button type="button" className="art-popover-item" onClick={() => void handleExportAction("to-assets")}>
                                            <FolderOpen size={14} />
                                            <span>保存到影策素材库</span>
                                        </button>
                                    </div>
                                ) : null}
                            </div>
                        </div>
                    </header>

                    {/* Middle Drawer + Infinite Stage Row */}
                    <div className="art-body-split">
                        {/* COL 3: MIDDLE-LEFT DOCKABLE DRAWER */}
                        {drawerOpen ? (
                            <DesignArtDrawer
                                tab={drawerTab}
                                onSelectTab={(next) => {
                                    setDrawerTab(next);
                                    setDrawerOpen(true);
                                }}
                                onClose={() => setDrawerOpen(false)}
                                propSubTab={propSubTab}
                                onPropSubTabChange={setPropSubTab}
                                moreToolsSubTab={moreToolsSubTab}
                                onMoreToolsSubTabChange={setMoreToolsSubTab}
                                store={store}
                                activeTitle={activeTitle}
                                page={page}
                                allPages={allPages}
                                pageIndex={pageIndex}
                                hasVisibleArtboard={hasVisibleArtboard}
                                selected={selected}
                                references={references}
                                onUploadFileClick={() => fileRef.current?.click()}
                                onUploadPdfClick={() => pdfFileRef.current?.click()}
                                onOpenAssetPicker={() => context.openAssetPicker?.()}
                                onOpenModal={(m) => setActiveModal(m)}
                                onOpenLocalProjects={() => setLocalProjectsOpen(true)}
                                onToggleRefForRound={(id) => setReferences((prev) => prev.map((r) => (r.id === id ? { ...r, selectedForRound: !r.selectedForRound } : r)))}
                                onRemoveReference={(id) => setReferences((prev) => prev.filter((r) => r.id !== id))}
                                onInsertReferenceToCanvas={(item) => {
                                    if (item.kind === "image" && item.src) {
                                        setHasVisibleArtboard(true);
                                        store.getState().addImage({ src: item.src });
                                    } else {
                                        void runAssistant(`请参考素材「${item.name}」${item.url ? `(${item.url})` : ""} 为当前画布制定设计方案。`);
                                    }
                                }}
                                onClipUrl={(url, label) => {
                                    const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
                                    const isImage = /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(normalized);
                                    setReferences((prev) => [
                                        {
                                            id: createDesignId("ref"),
                                            name: label || normalized,
                                            kind: isImage ? "image" : "document",
                                            src: isImage ? normalized : "",
                                            url: normalized,
                                            selectedForRound: true,
                                            createdAt: new Date().toISOString(),
                                        },
                                        ...prev,
                                    ]);
                                    if (isImage) {
                                        setHasVisibleArtboard(true);
                                        store.getState().addImage({ src: normalized });
                                    }
                                    setDrawerTab("references");
                                    flashNotice("已剪藏到参考面板");
                                }}
                                onClipImage={(src, name, insert, width, height) => {
                                    if (!src) return;
                                    setReferences((prev) => [
                                        {
                                            id: createDesignId("ref"),
                                            name: name || "外部灵感参考",
                                            kind: "image",
                                            src,
                                            url: src,
                                            selectedForRound: true,
                                            createdAt: new Date().toISOString(),
                                        },
                                        ...prev.filter((item) => item.src !== src),
                                    ]);
                                    if (insert) {
                                        setHasVisibleArtboard(true);
                                        store.getState().addImage({ src, naturalWidth: width, naturalHeight: height });
                                        flashNotice(`已插入画布：${name || "灵感图"}`);
                                    } else {
                                        flashNotice(`已加入参考：${name || "灵感图"}`);
                                    }
                                }}
                                onClipClipboard={async () => {
                                    try {
                                        const text = await navigator.clipboard.readText();
                                        if (text.trim().startsWith("http")) {
                                            setReferences((prev) => [
                                                {
                                                    id: createDesignId("ref"),
                                                    name: text.trim(),
                                                    kind: "document",
                                                    src: "",
                                                    url: text.trim(),
                                                    selectedForRound: true,
                                                    createdAt: new Date().toISOString(),
                                                },
                                                ...prev,
                                            ]);
                                            setDrawerTab("references");
                                            flashNotice("已从剪贴板导入链接参考");
                                            return;
                                        }
                                    } catch {
                                        // ignore
                                    }
                                    fileRef.current?.click();
                                }}
                                assets={imageAssets}
                                assetSearch={assetSearch}
                                onAssetSearchChange={setAssetSearch}
                                assetLoading={assetLoading}
                                onInsertAsset={(asset) => {
                                    const src = resolveResourceUrl(asset.data.storageKey, asset.coverUrl || asset.data.dataUrl || asset.data.storageKey || "");
                                    if (!src && !asset.data.storageKey) return;
                                    setHasVisibleArtboard(true);
                                    store.getState().addImage({
                                        src: src || asset.data.storageKey || "",
                                        assetId: asset.data.storageKey,
                                        naturalWidth: asset.data.width,
                                        naturalHeight: asset.data.height,
                                    });
                                }}
                                tasks={generatedTasks}
                                onInsertTask={(task) => {
                                    if (task.status !== "succeeded" || !task.previewUrl) return;
                                    const outputId = task.outputs?.find((o) => o.materializedAssetId)?.materializedAssetId;
                                    const src = outputId ? resolveResourceUrl(outputId, resourceFileUrl(outputId)) : task.previewUrl;
                                    setHasVisibleArtboard(true);
                                    if (task.previewKind === "video") store.getState().addVideo({ src, assetId: outputId });
                                    else store.getState().addImage({ src, assetId: outputId });
                                }}
                                onEditTask={(task) => {
                                    const draft = artGenerationDraftFromTask(task, generation.models, {
                                        image: generation.config.imageModel,
                                        video: generation.config.videoModel,
                                    });
                                    setComposerMode(draft.mode);
                                    setAssistantText(draft.prompt);
                                    if (draft.mode === "image") setSelectedImageModel(draft.model);
                                    else setSelectedVideoModel(draft.model);
                                    setAgentOpen(true);
                                }}
                                onCopyObjects={handleCopyObjects}
                                onPasteObjects={handlePasteObjects}
                                onCopyToClipboard={() => void handleCopyToClipboard()}
                                onPasteFromClipboard={() => void handlePasteFromClipboard()}
                                onDeleteSelectedOrArtboard={handleDeleteSelectedOrArtboard}
                                onFileAction={handleFileAction}
                                onShareElement={(target, el) => void handoffCurrentImage(target, el)}
                                onAddText={() => {
                                    setHasVisibleArtboard(true);
                                    store.getState().addText({ text: "双击或右侧编辑标题", color: "#f8fafc", fontSize: 56 });
                                }}
                                onAddShape={(kind) => {
                                    setHasVisibleArtboard(true);
                                    store.getState().addShape(kind);
                                }}
                                activeTool={activeTool}
                                onSetActiveTool={setActiveTool}
                                brushColor={brushColor}
                                onBrushColorChange={setBrushColor}
                                brushWidth={brushWidth}
                                onBrushWidthChange={setBrushWidth}
                                snapEnabled={snapEnabled}
                                onToggleSnap={() => store.getState().toggleSnap()}
                                stageGrid={stageGrid}
                                onToggleStageGrid={() => setStageGrid((v) => !v)}
                                stageBg={stageBg}
                                onStageBgChange={setStageBg}
                                showMinimap={showMinimap}
                                onToggleMinimap={() => setShowMinimap((v) => !v)}
                                customFonts={customFonts}
                                onRunWorkflow={(prompt) => void runAssistant(prompt)}
                                config={generation.config}
                                agentModels={xiaoying.models}
                                selectedAgentModel={effectiveAgentModel}
                                onAgentModelChange={handleAgentModelChange}
                                imageModels={generation.models.image}
                                selectedImageModel={effectiveImageModel}
                                onImageModelChange={handleImageModelChange}
                                videoModels={generation.models.video}
                                selectedVideoModel={effectiveVideoModel}
                                onVideoModelChange={handleVideoModelChange}
                                defaultStyle={defaultStyle}
                                onDefaultStyleChange={(style) => {
                                    setDefaultStyle(style);
                                    store.getState().setState({ dirty: true });
                                }}
                                autoAttachSelection={autoAttachSelection}
                                onToggleAutoAttachSelection={() => setAutoAttachSelection((v) => !v)}
                                autoAttachRefs={autoAttachRefs}
                                onToggleAutoAttachRefs={() => setAutoAttachRefs((v) => !v)}
                                onQuickGenerate={(mode, prompt, aspect, duration) => {
                                    void executeMediaGeneration({ mode, prompt, aspect, duration });
                                }}
                                onExportAction={(action) => void handleExportAction(action)}
                                onSpawnImageSequence={() => {
                                    setHasVisibleArtboard(true);
                                    store.getState().addPage({ name: `序列帧 ${allPages.length + 1}`, width: 1024, height: 1024, background: "#141417" });
                                    flashNotice("已创建图片序列画板");
                                }}
                                onNavigateSuiteCraft={() => navigate("/plugins/design/suite/craft-ppt")}
                                onSpawnGeneratorWithPrompt={(mode, prompt) => spawnGeneratorNode(mode, prompt)}
                            />
                        ) : null}

                        {/* COL 4: INFINITE CANVAS STAGE */}
                        <main className="art-stage-container" style={stageBg ? { background: stageBg } : undefined}>
                            {/* Responsive Zoom & Minimap Bar (bottom-right when wide, top-right when narrow) */}
                            <div className={`art-zoom-cluster ${zoomBarAtBottom ? "is-bottom-right" : "is-top-right"}`}>
                                {showMinimap ? (
                                    <div className="art-minimap-card" aria-label="缩略地图">
                                        <div className="art-minimap-head">
                                            <span>缩略地图</span>
                                            <HelpCircle size={13} className="art-help-icon" />
                                        </div>
                                        <div
                                            className="art-minimap-viewport"
                                            onClick={() => {
                                                store.getState().setViewport({ panX: 0, panY: 0 });
                                                fitStageToPage();
                                            }}
                                            title="点击居中画布"
                                        >
                                            {hasVisibleArtboard
                                                ? allPages.map((p, idx) => (
                                                      <div
                                                          key={p.id}
                                                          className={`art-minimap-board ${idx === pageIndex ? "is-current" : ""}`}
                                                          style={{
                                                              left: `${18 + idx * 24}%`,
                                                              top: "24%",
                                                              width: `${Math.min(54, Math.max(22, (p.width / 2048) * 54))}%`,
                                                              height: `${Math.min(56, Math.max(24, (p.height / 2048) * 56))}%`,
                                                          }}
                                                      />
                                                  ))
                                                : null}
                                            {generatorNodes.map((n, idx) => (
                                                <div key={n.id} className="art-minimap-board is-gen" style={{ left: `${30 + idx * 14}%`, top: "30%", width: "34%", height: "42%" }} />
                                            ))}
                                            <div className="art-minimap-camera" />
                                        </div>
                                    </div>
                                ) : null}

                                <div className="art-zoom-bar" aria-label="画布缩放与视图控制">
                                    <button type="button" aria-label="缩小" title="缩小" onClick={() => store.getState().zoomBy(0.9)}>
                                        <Minus size={14} />
                                    </button>
                                    <button type="button" className="art-zoom-pct" aria-label="重置缩放" title="重置为 100%" onClick={() => store.getState().setViewport({ zoom: 1, panX: 0, panY: 0 })}>
                                        {Math.round(zoom * 100)}%
                                    </button>
                                    <button type="button" aria-label="放大" title="放大" onClick={() => store.getState().zoomBy(1.1)}>
                                        <Plus size={14} />
                                    </button>
                                    <button type="button" aria-label="适应全部" title="适应全部" onClick={fitStageToPage}>
                                        <Scan size={14} />
                                    </button>
                                    <button type="button" className={activeTool === "frame" ? "is-active" : ""} aria-label="绘制画框" title="绘制画框 / 添加画板" onClick={() => setActiveModal("add-artboard")}>
                                        <Frame size={14} />
                                    </button>
                                    <button type="button" className={showMinimap ? "is-active" : ""} aria-label="显示缩略地图" title="显示缩略地图" onClick={() => setShowMinimap((v) => !v)}>
                                        <MapIcon size={14} />
                                    </button>
                                </div>
                            </div>

                            {/* Interactive Infinite Canvas Surface */}
                            <div
                                ref={stageRef}
                                className={`art-stage ${stageGrid ? "has-grid" : ""} is-tool-${activeTool}`}
                                onPointerDown={onStagePointerDown}
                                onPointerMove={onPointerMove}
                                onPointerUp={onPointerUp}
                                onPointerLeave={onPointerUp}
                                onClick={onStageClick}
                                onWheel={onWheel}
                            >
                                <div ref={pageTrackRef} className="art-stage-track" style={{ transform: `translate(${panX}px, ${panY}px)` }}>
                                    {/* Artboards (hidden on clean blank start to match Mona Art 1:1) */}
                                    {hasVisibleArtboard
                                        ? allPages.map((artPage, index) => {
                                              const isCurrent = index === pageIndex;
                                              return (
                                                  <div key={artPage.id} className="art-board-wrapper">
                                                      {/* Floating Contextual Action Pill directly ABOVE active artboard */}
                                                      {isCurrent ? (
                                                          <div className="art-floating-selection-bar">
                                                              <button
                                                                  type="button"
                                                                  onClick={() => {
                                                                      setAgentOpen(true);
                                                                      setComposerMode("agent");
                                                                      setAssistantText(`针对当前画板「${artPage.name}」进行快速视觉优化：`);
                                                                  }}
                                                              >
                                                                  <WandSparkles size={13} />
                                                                  <span>快速编辑</span>
                                                              </button>
                                                              <button type="button" onClick={() => void handoffCurrentImage("enhance")}>
                                                                  <Maximize2 size={13} />
                                                                  <span>图像放大</span>
                                                              </button>
                                                              <button type="button" onClick={() => void handoffCurrentImage("layers")}>
                                                                  <Eraser size={13} />
                                                                  <span>去除背景</span>
                                                              </button>
                                                              <button
                                                                  type="button"
                                                                  onClick={() => {
                                                                      const imgEl = artPage.elements.find((e) => e.kind === "image");
                                                                      spawnGeneratorNode("image", "", imgEl && imgEl.kind === "image" ? imgEl.src : "");
                                                                  }}
                                                              >
                                                                  <Sparkles size={13} />
                                                                  <span>画同款</span>
                                                              </button>
                                                              <button
                                                                  type="button"
                                                                  aria-label="打开属性面板"
                                                                  title="属性"
                                                                  onClick={() => {
                                                                      setDrawerTab("properties");
                                                                      setPropSubTab("props");
                                                                      setDrawerOpen(true);
                                                                  }}
                                                              >
                                                                  <SlidersHorizontal size={13} />
                                                              </button>
                                                              <div className="art-popover-anchor">
                                                                  <button type="button" aria-label="更多对象操作" onClick={() => setObjectMenuOpen((v) => !v)}>
                                                                      <MoreHorizontal size={14} />
                                                                  </button>
                                                                  {objectMenuOpen ? (
                                                                      <div className="art-popover-menu art-popover-right">
                                                                          <button
                                                                              type="button"
                                                                              className="art-popover-item"
                                                                              onClick={() => {
                                                                                  setObjectMenuOpen(false);
                                                                                  handleCopyObjects();
                                                                              }}
                                                                          >
                                                                              <Copy size={13} />
                                                                              <span>复制对象</span>
                                                                          </button>
                                                                          <button
                                                                              type="button"
                                                                              className="art-popover-item"
                                                                              onClick={() => {
                                                                                  setObjectMenuOpen(false);
                                                                                  setActiveModal("object-versions");
                                                                              }}
                                                                          >
                                                                              <Layers size={13} />
                                                                              <span>保存对象版本</span>
                                                                          </button>
                                                                          <button
                                                                              type="button"
                                                                              className="art-popover-item"
                                                                              onClick={() => {
                                                                                  setObjectMenuOpen(false);
                                                                                  void handoffCurrentImage("suite/color");
                                                                              }}
                                                                          >
                                                                              <Sparkles size={13} />
                                                                              <span>发送到专业调色</span>
                                                                          </button>
                                                                          <button
                                                                              type="button"
                                                                              className="art-popover-item"
                                                                              onClick={() => {
                                                                                  setObjectMenuOpen(false);
                                                                                  void handoffCurrentImage("tv");
                                                                              }}
                                                                          >
                                                                              <Film size={13} />
                                                                              <span>发送到短剧影视</span>
                                                                          </button>
                                                                          <div className="art-popover-divider" />
                                                                          <button
                                                                              type="button"
                                                                              className="art-popover-item is-danger"
                                                                              onClick={() => {
                                                                                  setObjectMenuOpen(false);
                                                                                  handleDeleteSelectedOrArtboard();
                                                                              }}
                                                                          >
                                                                              <Trash2 size={13} />
                                                                              <span>删除所选对象</span>
                                                                          </button>
                                                                      </div>
                                                                  ) : null}
                                                              </div>
                                                          </div>
                                                      ) : null}

                                                      {/* Artboard Title & Pixel Dimensions Strip */}
                                                      <div className="art-board-meta">
                                                          <span>{artPage.name || activeTitle}</span>
                                                          <span>
                                                              {artPage.width} × {artPage.height} px
                                                          </span>
                                                      </div>

                                                      {/* Artboard Canvas Surface */}
                                                      <div
                                                          className={`art-board-surface ${isCurrent ? "is-current" : ""}`}
                                                          style={{ width: artPage.width * zoom, height: artPage.height * zoom, background: artPage.background }}
                                                          onPointerDown={(event) => {
                                                              event.stopPropagation();
                                                              store.getState().setPageIndex(index);
                                                          }}
                                                      >
                                                          {artPage.elements
                                                              .filter((element) => !(element as DesignElement & { hidden?: boolean }).hidden)
                                                              .slice()
                                                              .sort((a, b) => a.zIndex - b.zIndex)
                                                              .map((element) => (
                                                                  <ArtElement key={element.id} element={element} zoom={zoom} selected={isCurrent && selectedIds.includes(element.id)} onPointerDown={startElementDrag} onResize={startElementResize} />
                                                              ))}

                                                          {isCurrent ? (
                                                              <div className="art-snap-guides" aria-hidden="true">
                                                                  {alignmentGuides.vertical.map((x) => (
                                                                      <span key={`v-${x}`} className="is-vertical" style={{ left: x * zoom }} />
                                                                  ))}
                                                                  {alignmentGuides.horizontal.map((y) => (
                                                                      <span key={`h-${y}`} className="is-horizontal" style={{ top: y * zoom }} />
                                                                  ))}
                                                              </div>
                                                          ) : null}

                                                          {comments
                                                              .filter((item) => item.pageId === artPage.id)
                                                              .map((comment) => (
                                                                  <button
                                                                      key={comment.id}
                                                                      type="button"
                                                                      className="art-comment-pin"
                                                                      style={{ left: comment.x * zoom, top: comment.y * zoom }}
                                                                      title={comment.text}
                                                                      onClick={(event) => {
                                                                          event.stopPropagation();
                                                                          setActiveModal("comments");
                                                                      }}
                                                                  >
                                                                      <MessageCircle size={11} />
                                                                  </button>
                                                              ))}

                                                          <svg className="art-doodle-svg" width="100%" height="100%">
                                                              {doodles
                                                                  .filter((stroke) => stroke.pageId === artPage.id)
                                                                  .map((stroke) => (
                                                                      <polyline
                                                                          key={stroke.id}
                                                                          points={stroke.points.map((pt) => `${pt.x * zoom},${pt.y * zoom}`).join(" ")}
                                                                          fill="none"
                                                                          stroke={stroke.color}
                                                                          strokeWidth={stroke.width * zoom}
                                                                          strokeLinecap="round"
                                                                          strokeLinejoin="round"
                                                                      />
                                                                  ))}
                                                              {currentStroke && isCurrent ? (
                                                                  <polyline
                                                                      points={currentStroke.map((pt) => `${pt.x * zoom},${pt.y * zoom}`).join(" ")}
                                                                      fill="none"
                                                                      stroke={brushColor}
                                                                      strokeWidth={brushWidth * zoom}
                                                                      strokeLinecap="round"
                                                                      strokeLinejoin="round"
                                                                  />
                                                              ) : null}
                                                          </svg>
                                                      </div>
                                                  </div>
                                              );
                                          })
                                        : null}

                                    {/* On-Canvas Interactive Generator Frames (matching Mona Art `图像生成` card 1:1!) */}
                                    {generatorNodes.map((node) => {
                                        const cardW = Math.max(360, Math.min(460, Math.round(node.width * zoom)));
                                        const cardH = Math.max(300, Math.min(400, Math.round(node.height * zoom)));
                                        return (
                                            <div key={node.id} className="art-gen-node-card">
                                                <div className="art-gen-node-head">
                                                    <span>
                                                        {node.mode === "image" ? <ImageIcon size={13} /> : <Film size={13} />}
                                                        {node.mode === "image" ? "图像生成" : "视频生成"}
                                                    </span>
                                                    <div className="art-gen-node-head-right">
                                                        <span>
                                                            {node.width} × {node.height}
                                                        </span>
                                                        <button type="button" aria-label="关闭生成卡片" onClick={() => setGeneratorNodes((prev) => prev.filter((n) => n.id !== node.id))}>
                                                            <X size={13} />
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className="art-gen-node-preview" style={{ width: cardW, height: cardH }}>
                                                    {node.resultUrl ? (
                                                        node.mode === "video" ? (
                                                            <video src={resolveResourceUrl(node.resultUrl, node.resultUrl)} controls />
                                                        ) : (
                                                            <CachedResourceImage storageKey={extractArtResourceStorageKey(node.resultUrl)} src={resolveResourceUrl(node.resultUrl, node.resultUrl)} alt="" eager />
                                                        )
                                                    ) : (
                                                        <div className="art-gen-node-empty">
                                                            {node.mode === "image" ? <ImageIcon size={44} /> : <Film size={44} />}
                                                            {node.status === "running" ? <span>{node.progressText || "正在生成..."}</span> : null}
                                                            {node.error ? <small className="art-err-text">{node.error}</small> : null}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Attached Floating Composer Bar directly underneath */}
                                                <div className="art-gen-node-composer" style={{ width: cardW }}>
                                                    <div className="art-composer-ref-row">
                                                        <button
                                                            type="button"
                                                            className="art-ref-slot"
                                                            onClick={() => {
                                                                genNodeUploadTargetId.current = node.id;
                                                                genNodeRefInput.current?.click();
                                                            }}
                                                        >
                                                            {node.refImage ? (
                                                                <CachedResourceImage storageKey={extractArtResourceStorageKey(node.refImage)} src={resolveResourceUrl(node.refImage, node.refImage)} alt="" />
                                                            ) : (
                                                                <>
                                                                    <ImagePlus size={14} />
                                                                    <span>参考图</span>
                                                                </>
                                                            )}
                                                        </button>
                                                    </div>
                                                    <textarea
                                                        rows={2}
                                                        value={node.prompt}
                                                        placeholder="今天我们要创作什么"
                                                        onChange={(e) => setGeneratorNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, prompt: e.target.value } : n)))}
                                                        onKeyDown={(e) => {
                                                            if (e.key === "Enter" && !e.shiftKey) {
                                                                e.preventDefault();
                                                                void executeMediaGeneration({
                                                                    mode: node.mode,
                                                                    prompt: node.prompt,
                                                                    aspect: node.aspect,
                                                                    duration: node.duration,
                                                                    model: node.model,
                                                                    refImageUrl: node.refImage,
                                                                    onNodeId: node.id,
                                                                });
                                                            }
                                                        }}
                                                    />
                                                    <div className="art-gen-node-footer">
                                                        <div className="art-row-btns">
                                                            <select className="art-inline-select" value={node.aspect} onChange={(e) => setGeneratorNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, aspect: e.target.value } : n)))}>
                                                                <option value="auto">auto</option>
                                                                <option value="1:1">1:1</option>
                                                                <option value="3:4">3:4</option>
                                                                <option value="4:5">4:5</option>
                                                                <option value="9:16">9:16</option>
                                                                <option value="16:9">16:9</option>
                                                            </select>
                                                            <select className="art-inline-select art-model-select" value={node.model} onChange={(e) => setGeneratorNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, model: e.target.value } : n)))}>
                                                                {(node.mode === "image" ? generation.models.image : generation.models.video).map((m) => (
                                                                    <option key={m} value={m}>
                                                                        {designModelOptionLabel(generation.config, m)}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className={`art-send-circle ${node.prompt.trim() ? "is-ready" : ""}`}
                                                            disabled={!node.prompt.trim() || node.status === "running"}
                                                            aria-label="开始生成"
                                                            onClick={() =>
                                                                void executeMediaGeneration({
                                                                    mode: node.mode,
                                                                    prompt: node.prompt,
                                                                    aspect: node.aspect,
                                                                    duration: node.duration,
                                                                    model: node.model,
                                                                    refImageUrl: node.refImage,
                                                                    onNodeId: node.id,
                                                                })
                                                            }
                                                        >
                                                            <ArrowUp size={15} />
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Bottom-Center Floating Dock (exact Mona Art layout!) */}
                            <div className="art-bottom-dock" role="toolbar" aria-label="画布工具栏">
                                {/* [选择] + popover (选择 V / 平移 H / 智能参考线) */}
                                <div className="art-popover-anchor">
                                    <button
                                        type="button"
                                        className={`art-dock-btn ${activeTool === "select" || activeTool === "pan" ? "is-active" : ""}`}
                                        onClick={() => {
                                            if (activeTool === "select" || activeTool === "pan") setDockSelectMenuOpen((v) => !v);
                                            else setActiveTool("select");
                                        }}
                                    >
                                        {activeTool === "pan" ? <Hand size={15} /> : <MousePointer2 size={15} />}
                                        <span>{activeTool === "pan" ? "平移" : "选择"}</span>
                                    </button>
                                    {dockSelectMenuOpen ? (
                                        <div className="art-popover-menu art-popover-up">
                                            <button
                                                type="button"
                                                className={`art-popover-item ${activeTool === "select" ? "is-selected" : ""}`}
                                                onClick={() => {
                                                    setActiveTool("select");
                                                    setDockSelectMenuOpen(false);
                                                }}
                                            >
                                                <MousePointer2 size={14} />
                                                <span>选择</span>
                                                <kbd>V</kbd>
                                            </button>
                                            <button
                                                type="button"
                                                className={`art-popover-item ${activeTool === "pan" ? "is-selected" : ""}`}
                                                onClick={() => {
                                                    setActiveTool("pan");
                                                    setDockSelectMenuOpen(false);
                                                }}
                                            >
                                                <Hand size={14} />
                                                <span>平移</span>
                                                <kbd>H</kbd>
                                            </button>
                                            <div className="art-popover-divider" />
                                            <button
                                                type="button"
                                                className={`art-popover-item ${snapEnabled ? "is-selected" : ""}`}
                                                onClick={() => {
                                                    store.getState().toggleSnap();
                                                    setDockSelectMenuOpen(false);
                                                }}
                                            >
                                                {snapEnabled ? <Check size={14} /> : <Square size={14} />}
                                                <span>智能参考线</span>
                                            </button>
                                        </div>
                                    ) : null}
                                </div>

                                {/* [评论] */}
                                <button
                                    type="button"
                                    className={`art-dock-btn ${activeTool === "comment" ? "is-active" : ""}`}
                                    aria-pressed={activeTool === "comment"}
                                    onClick={() => {
                                        setHasVisibleArtboard(true);
                                        if (activeTool === "comment") setActiveModal("comments");
                                        else {
                                            setActiveTool("comment");
                                            flashNotice("已切换评论模式，点击画板即可添加评论");
                                        }
                                    }}
                                >
                                    <MessageCircle size={15} />
                                    <span>评论</span>
                                </button>

                                {/* [涂鸦] */}
                                <button
                                    type="button"
                                    className={`art-dock-btn ${activeTool === "draw" ? "is-active" : ""}`}
                                    aria-pressed={activeTool === "draw"}
                                    onClick={() => {
                                        if (activeTool === "draw") {
                                            setActiveTool("select");
                                        } else {
                                            setHasVisibleArtboard(true);
                                            setActiveTool("draw");
                                            flashNotice("已切换涂鸦画笔，在画板上拖动即可绘制");
                                        }
                                    }}
                                >
                                    <Pencil size={15} />
                                    <span>涂鸦</span>
                                </button>

                                <span className="art-dock-divider" />

                                {/* [图像生成] split button + [v] popover */}
                                <div className="art-dock-split art-popover-anchor">
                                    <button type="button" className="art-dock-btn" onClick={() => spawnGeneratorNode("image")}>
                                        <ImagePlus size={15} />
                                        <span>图像生成</span>
                                    </button>
                                    <button type="button" className="art-dock-chevron" aria-label="更多生成工具" aria-expanded={dockGenMenuOpen} onClick={() => setDockGenMenuOpen((v) => !v)}>
                                        <ChevronDown size={13} />
                                    </button>
                                    {dockGenMenuOpen ? (
                                        <div className="art-popover-menu art-popover-up art-popover-right">
                                            <button
                                                type="button"
                                                className="art-popover-item"
                                                onClick={() => {
                                                    setDockGenMenuOpen(false);
                                                    spawnGeneratorNode("image");
                                                }}
                                            >
                                                <ImagePlus size={14} />
                                                <span>图像生成</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="art-popover-item"
                                                onClick={() => {
                                                    setDockGenMenuOpen(false);
                                                    spawnGeneratorNode("video");
                                                }}
                                            >
                                                <Film size={14} />
                                                <span>视频生成</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="art-popover-item"
                                                onClick={() => {
                                                    setDockGenMenuOpen(false);
                                                    setActiveModal("font-gen");
                                                }}
                                            >
                                                <Type size={14} />
                                                <span>字体生成</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="art-popover-item"
                                                onClick={() => {
                                                    setDockGenMenuOpen(false);
                                                    setHasVisibleArtboard(true);
                                                    store.getState().addText({ text: "点击编辑标题", color: "#f8fafc", fontSize: 56 });
                                                }}
                                            >
                                                <Type size={14} />
                                                <span>添加文字</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="art-popover-item"
                                                onClick={() => {
                                                    setDockGenMenuOpen(false);
                                                    setDrawerTab("more-tools");
                                                    setMoreToolsSubTab("more");
                                                    setDrawerOpen(true);
                                                }}
                                            >
                                                <SlidersHorizontal size={14} />
                                                <span>更多工具</span>
                                            </button>
                                        </div>
                                    ) : null}
                                </div>
                            </div>
                            {/* Floating Canvas Stage Toast (never obscures top toolbar) */}
                            {notice ? (
                                <div className="art-toast" role="status">
                                    {notice}
                                </div>
                            ) : null}
                        </main>
                    </div>
                </div>
            ) : null}

            {/* Modals & Right Slide-Over */}
            <DesignArtModals
                modal={activeModal}
                onClose={() => setActiveModal(null)}
                activeTitle={activeTitle}
                activePage={page}
                allPages={allPages}
                documentId={documentId}
                onAddArtboard={handleAddArtboard}
                onAddWebReference={(url, title, selectForRound) => {
                    setReferences((prev) => [
                        {
                            id: createDesignId("ref"),
                            name: title,
                            kind: "document",
                            src: "",
                            url,
                            selectedForRound: selectForRound,
                            createdAt: new Date().toISOString(),
                        },
                        ...prev,
                    ]);
                    setDrawerTab("references");
                    setDrawerOpen(true);
                    flashNotice("已将网页参考选入本轮");
                }}
                onClipImage={(src, name, insert, width, height) => {
                    if (!src) return;
                    setReferences((prev) => [
                        {
                            id: createDesignId("ref"),
                            name: name || "网页图片",
                            kind: "image",
                            src,
                            url: src,
                            selectedForRound: true,
                            createdAt: new Date().toISOString(),
                        },
                        ...prev.filter((item) => item.src !== src),
                    ]);
                    if (insert) {
                        setHasVisibleArtboard(true);
                        store.getState().addImage({ src, naturalWidth: width, naturalHeight: height });
                        flashNotice(`已插入画布：${name || "网页图片"}`);
                    } else {
                        flashNotice(`已加入参考：${name || "网页图片"}`);
                    }
                }}
                customFonts={customFonts}
                onImportFont={async (file) => {
                    const family = file.name.replace(/\.(ttf|otf|woff2?)$/i, "");
                    const buf = await file.arrayBuffer();
                    const face = new FontFace(family, buf);
                    await face.load();
                    document && globalThis.document?.fonts?.add(face);
                    setCustomFonts((prev) => [{ id: createDesignId("font"), family, fileName: file.name, addedAt: new Date().toISOString() }, ...prev]);
                    flashNotice(`字体「${family}」已加载`);
                }}
                onToggleRemoveFont={(id) => setCustomFonts((prev) => prev.map((f) => (f.id === id ? { ...f, removed: !f.removed } : f)))}
                objectVersions={objectVersions}
                onSaveObjectVersion={() => {
                    if (!page) return;
                    setObjectVersions((prev) => [
                        {
                            id: createDesignId("ver"),
                            targetName: page.name || activeTitle,
                            pageId: page.id,
                            createdAt: new Date().toISOString(),
                            snapshot: JSON.parse(JSON.stringify(page)) as DesignPage,
                        },
                        ...prev,
                    ]);
                    flashNotice("已保存当前画板对象版本");
                }}
                onRestoreObjectVersion={(ver) => {
                    if (!document) return;
                    const idx = document.pages.findIndex((p) => p.id === ver.pageId);
                    if (idx >= 0) {
                        const nextPages = document.pages.map((p, i) => (i === idx ? JSON.parse(JSON.stringify(ver.snapshot)) : p));
                        store.getState().loadDocument({ ...document, pages: nextPages }, { remoteId: store.getState().remoteId, revision: store.getState().revision });
                        store.getState().setState({ dirty: true });
                        flashNotice("已恢复到选定对象版本");
                    }
                }}
                onDeleteObjectVersion={(id) => setObjectVersions((prev) => prev.filter((v) => v.id !== id))}
                onInsertImageDataUrl={(dataUrl, width, height) => {
                    setHasVisibleArtboard(true);
                    store.getState().addImage({ src: dataUrl, naturalWidth: width, naturalHeight: height });
                    flashNotice("已插入画布");
                }}
                webLayout={webLayout}
                onSaveWebLayout={(cfg) => {
                    setWebLayout(cfg);
                    store.getState().setState({ dirty: true });
                    flashNotice("网页布局设置已更新");
                }}
                speakerNote={page ? speakerNotesByPage[page.id] || "" : ""}
                onSaveSpeakerNote={(note) => {
                    if (!page) return;
                    setSpeakerNotesByPage((prev) => ({ ...prev, [page.id]: note }));
                    store.getState().setState({ dirty: true });
                    flashNotice("讲者备注已保存");
                }}
                comments={comments}
                onAddComment={(text) => {
                    if (!page) return;
                    setComments((items) => {
                        const next = [...items, { id: createDesignId("comment"), pageId: page.id, x: Math.round(page.width / 2), y: Math.round(page.height / 2), text, createdAt: new Date().toISOString() }];
                        commentsRef.current = next;
                        return next;
                    });
                    store.getState().setState({ dirty: true });
                }}
                onDeleteComment={(id) => {
                    setComments((items) => {
                        const next = items.filter((c) => c.id !== id);
                        commentsRef.current = next;
                        return next;
                    });
                    store.getState().setState({ dirty: true });
                }}
                onSyncCloud={async () => {
                    await persist();
                    flashNotice("已同步到影策云端");
                }}
                onExportWorkspace={() => void handleExportAction("workspace")}
                onRunAgentPrompt={(prompt) => void runAssistant(prompt)}
                onGenerateTypographyImage={(prompt) => void executeMediaGeneration({ mode: "image", prompt, aspect: "1:1" })}
                onAddStyledText={(text, fontFamily, color, fontSize) => {
                    setHasVisibleArtboard(true);
                    store.getState().addText({ text, fontFamily, color, fontSize });
                }}
                onNavigateAudio={() => navigate("/plugins/design/audio/tts")}
                skills={skills}
                pinnedSkillIds={pinnedSkillIds}
                onToggleSkill={(skillId) => setPinnedSkillIds((ids) => (ids.includes(skillId) ? ids.filter((id) => id !== skillId) : [...ids, skillId]))}
                toolbarVisibility={toolbarVisibility}
                onToggleToolbarItem={(key) => setToolbarVisibility((prev) => ({ ...prev, [key]: prev[key] === false ? true : false }))}
            />

            <LocalProjectsSlideOver
                open={localProjectsOpen}
                onClose={() => setLocalProjectsOpen(false)}
                projects={projectList}
                activeDocumentId={documentId}
                onOpenProject={(id) => navigate(`/plugins/design/art/${id}`)}
                onRefresh={() => void loadProjects()}
                onDeleteProject={(project) => void removeProject(project)}
            />

            <AppModal
                title="删除工程"
                open={Boolean(confirmDeleteProject)}
                onCancel={() => setConfirmDeleteProject(null)}
                okText="删除工程"
                okButtonProps={{ danger: true }}
                confirmLoading={deletingProject}
                onOk={() => void confirmRemoveProject()}
            >
                <p>删除「{confirmDeleteProject?.title}」？工程中的画板和图层会一并删除。</p>
            </AppModal>
            <AppModal
                title="重命名工程"
                open={Boolean(renameTarget)}
                onCancel={() => setRenameTarget(null)}
                okText="保存"
                okButtonProps={{ disabled: !renameInput.trim() }}
                onOk={() => void commitRenameProject()}
            >
                <Input autoFocus value={renameInput} maxLength={80} placeholder="工程名称" onChange={(event) => setRenameInput(event.target.value)} onPressEnter={() => void commitRenameProject()} />
            </AppModal>

            {/* Error Banner */}
            {error ? <Alert className="art-alert" type="warning" showIcon title={error} closable onClose={() => setError("")} /> : null}
        </div>
    );
}

function ArtElement({
    element,
    zoom,
    selected,
    onPointerDown,
    onResize,
}: {
    element: DesignElement;
    zoom: number;
    selected: boolean;
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>, element: DesignElement) => void;
    onResize: (event: ReactPointerEvent<HTMLButtonElement>, element: DesignElement) => void;
}) {
    const style = {
        left: element.x * zoom,
        top: element.y * zoom,
        width: element.width * zoom,
        height: element.height * zoom,
        transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
        opacity: element.opacity,
        zIndex: element.zIndex,
    };
    const resizeHandle = selected && !element.locked ? <button type="button" className="art-resize-handle" aria-label="调整图层尺寸" onPointerDown={(event) => onResize(event, element)} /> : null;

    if (element.kind === "image") {
        const storageKey = extractArtResourceStorageKey(element.src, element.assetId);
        const src = resolveResourceUrl(element.src, element.src);
        return (
            <div className={`art-element is-image ${selected ? "is-selected" : ""}`} style={style} onPointerDown={(event) => onPointerDown(event, element)}>
                {storageKey ? <CachedResourceImage storageKey={storageKey} src={src} alt="" style={{ objectFit: element.fit }} draggable={false} eager /> : <img src={src} alt="" style={{ objectFit: element.fit }} draggable={false} />}
                {resizeHandle}
            </div>
        );
    }
    if (element.kind === "video") {
        const src = resolveResourceUrl(element.src, element.src);
        return (
            <div className={`art-element is-video ${selected ? "is-selected" : ""}`} style={style} onPointerDown={(event) => onPointerDown(event, element)}>
                <video src={src} controls playsInline style={{ width: "100%", height: "100%", objectFit: element.fit }} />
                {resizeHandle}
            </div>
        );
    }
    if (element.kind === "text") {
        return (
            <div
                className={`art-element is-text ${selected ? "is-selected" : ""}`}
                style={{
                    ...style,
                    color: element.color,
                    fontSize: element.fontSize * zoom,
                    fontWeight: element.fontWeight,
                    lineHeight: element.lineHeight,
                    textAlign: element.align,
                    fontFamily: element.fontFamily,
                }}
                onPointerDown={(event) => onPointerDown(event, element)}
            >
                {element.text}
                {resizeHandle}
            </div>
        );
    }
    return (
        <div
            className={`art-element is-shape ${element.kind === "ellipse" ? "is-ellipse" : ""} ${selected ? "is-selected" : ""}`}
            style={{
                ...style,
                background: element.kind === "line" ? "transparent" : element.fill,
                border: element.strokeWidth ? `${element.strokeWidth * zoom}px solid ${element.stroke}` : undefined,
                borderBottom: element.kind === "line" ? `${Math.max(2, element.strokeWidth || 2) * zoom}px solid ${element.fill}` : undefined,
                borderRadius: element.kind === "ellipse" ? "50%" : element.cornerRadius * zoom,
            }}
            onPointerDown={(event) => onPointerDown(event, element)}
        >
            {resizeHandle}
        </div>
    );
}

async function renderDesignPage(page: DesignPage, scale: number, mimeType: "image/png" | "image/jpeg" | "image/webp", doodles: Doodle[] = []): Promise<Blob> {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(page.width * scale);
    canvas.height = Math.round(page.height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("浏览器不支持画布导出");
    context.scale(scale, scale);
    if (page.background && page.background !== "transparent") {
        context.fillStyle = page.background;
        context.fillRect(0, 0, page.width, page.height);
    }
    for (const element of page.elements.slice().sort((a, b) => a.zIndex - b.zIndex)) {
        if ((element as DesignElement & { hidden?: boolean }).hidden) continue;
        if (element.kind === "video") continue;
        context.save();
        context.globalAlpha = element.opacity;
        context.translate(element.x + element.width / 2, element.y + element.height / 2);
        context.rotate((element.rotation * Math.PI) / 180);
        context.translate(-element.width / 2, -element.height / 2);
        if (element.kind === "image") {
            const image = new Image();
            image.crossOrigin = "anonymous";
            const storageKey = extractArtResourceStorageKey(element.src, element.assetId);
            let tempBlobUrl = "";
            try {
                if (storageKey?.startsWith("resource:")) {
                    const blob = await getResourceBlob(storageKey, { purpose: "browser-process" });
                    if (blob) {
                        tempBlobUrl = URL.createObjectURL(blob);
                        image.src = tempBlobUrl;
                    } else {
                        image.src = resolveResourceUrl(storageKey, element.src);
                    }
                } else if (storageKey?.startsWith("image:")) {
                    image.src = (await resolveImageUrl(storageKey, element.src)) || element.src;
                } else {
                    image.src = resolveResourceUrl(element.src, element.src);
                }
                await image.decode();
                context.beginPath();
                context.rect(0, 0, element.width, element.height);
                context.clip();
                if (element.fit === "fill") {
                    context.drawImage(image, 0, 0, element.width, element.height);
                } else {
                    const fitScale = element.fit === "cover" ? Math.max(element.width / image.naturalWidth, element.height / image.naturalHeight) : Math.min(element.width / image.naturalWidth, element.height / image.naturalHeight);
                    const width = image.naturalWidth * fitScale;
                    const height = image.naturalHeight * fitScale;
                    context.drawImage(image, (element.width - width) / 2, (element.height - height) / 2, width, height);
                }
            } catch {
                // Skip broken external URLs cleanly
            } finally {
                if (tempBlobUrl) URL.revokeObjectURL(tempBlobUrl);
            }
        } else if (element.kind === "text") {
            context.fillStyle = element.color;
            context.font = `${element.fontWeight} ${element.fontSize}px ${element.fontFamily}`;
            context.textAlign = element.align;
            context.textBaseline = "top";
            const x = element.align === "center" ? element.width / 2 : element.align === "right" ? element.width : 0;
            element.text.split("\n").forEach((line, index) => context.fillText(line, x, index * element.fontSize * element.lineHeight, element.width));
        } else {
            context.fillStyle = element.fill;
            context.strokeStyle = element.stroke;
            context.lineWidth = element.strokeWidth;
            if (element.kind === "ellipse") {
                context.beginPath();
                context.ellipse(element.width / 2, element.height / 2, element.width / 2, element.height / 2, 0, 0, Math.PI * 2);
                context.fill();
                if (element.strokeWidth) context.stroke();
            } else if (element.kind === "line") {
                context.beginPath();
                context.moveTo(0, 0);
                context.lineTo(element.width, element.height);
                context.stroke();
            } else {
                context.fillRect(0, 0, element.width, element.height);
                if (element.strokeWidth) context.strokeRect(0, 0, element.width, element.height);
            }
        }
        context.restore();
    }
    const ink = getComputedStyle(document.documentElement).getPropertyValue("--user-ink").trim() || "#60a5fa";
    for (const stroke of doodles.filter((item) => item.pageId === page.id)) {
        if (stroke.points.length < 2) continue;
        context.save();
        context.strokeStyle = stroke.color.startsWith("var(") ? ink : stroke.color;
        context.lineWidth = stroke.width;
        context.lineCap = "round";
        context.lineJoin = "round";
        context.beginPath();
        context.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (const point of stroke.points.slice(1)) context.lineTo(point.x, point.y);
        context.stroke();
        context.restore();
    }
    return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("导出图片失败"))), mimeType, mimeType === "image/png" ? undefined : 0.92));
}

async function exportDesignPage(page: DesignPage, title: string, scale: number, mimeType: "image/png" | "image/jpeg" | "image/webp", doodles: Doodle[] = []) {
    const blob = await renderDesignPage(page, scale, mimeType, doodles);
    const fmt = (mimeType === "image/jpeg" ? "jpeg" : mimeType.split("/")[1]) as ArtExportFormat;
    downloadBlob(blob, `${safeArtExportName(title)}.${artExportExtension(fmt)}`);
}
