import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ChangeEvent, type PointerEvent as ReactPointerEvent, type SyntheticEvent as ReactSyntheticEvent, type WheelEvent } from "react";
import { useNavigate, useOutletContext, useParams, useSearchParams } from "react-router";
import { Alert, Button, Dropdown, Input } from "antd";
import { AppModal } from "@/components/ui/product/app-modal";
import { zipSync } from "fflate";
import {
    ArrowUp,
    Blocks,
    Bot,
    Box,
    Check,
    ChevronDown,
    Cloud,
    Copy,
    Download,
    Ellipsis,
    ExternalLink,
    Film,
    FolderOpen,
    Hand,
    History,
    Image as ImageIcon,
    ImagePlus,
    LayoutGrid,
    Maximize2,
    MessageCircle,
    MessageSquarePlus,
    Minimize2,
    MousePointer2,
    PanelLeft,
    PanelRightClose,
    Pencil,
    Pin,
    Plus,
    Presentation,
    RotateCcw,
    Scissors,
    Share2,
    SlidersHorizontal,
    Sparkles,
    Trash2,
    Type,
    Upload,
    X,
    Zap,
} from "lucide-react";

import { CachedResourceImage } from "@/components/cached-resource-image";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { AgentWelcome } from "@/components/canvas/canvas-agent-welcome";
import { CanvasImagePreview } from "@/components/canvas/canvas-image-preview";
import type { CloudAgentChatAttachment } from "@/components/canvas/canvas-cloud-agent-attachments";
import { AgentChatComposer, AgentPlanBar, AgentQuestionBar, parseCloudAgentFormAnswer } from "@/components/canvas/canvas-cloud-agent-chat-ui";
import { AgentContextRing, ComposerControls } from "@/components/canvas/canvas-cloud-agent-panel-parts";
import "@/components/canvas/canvas-cloud-agent.css";
import { ModelPicker } from "@/components/model-picker";
import { emptyAgentContextUsage, presentAgentContextUsage } from "@/lib/canvas/agent-context-usage";
import { AGENT_PROMPT_MAX_CHARS } from "@/lib/canvas/agent-outbox";
import { experimentalLayerPrompt } from "@/lib/canvas/canvas-image-layers";
import { captureVideoFrames } from "@/lib/canvas/canvas-video-frame";
import { resolveCropPixels } from "@/lib/canvas/image-operation-plan";
import type { MaskStroke } from "@/lib/canvas/image-mask-document";
import { encodeLayersToPsdBlob, shouldStackSplitLayersForPsd, type PsdLayerInput } from "@/lib/canvas/psd-export";
import { parseImageParameters } from "@/lib/image-parameters";
import { modelCapabilityConfigFor } from "@/lib/model-capabilities";
import type { CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { enhanceImageConfig } from "@/pages/design/modules/enhance/enhance-model";
import { canvasThemes } from "@/lib/canvas-theme";
import { useDesignGeneration } from "@/pages/design/shared/use-design-generation";
import { useDesignHandoffStore } from "@/pages/design/shared/use-design-handoff-store";
import { uploadDesignAgentImageUrl, useDesignXiaoying } from "@/pages/design/shared/use-design-xiaoying";
import { DesignXiaoyingThread, extractActiveCreationAgentPlanItems, extractActiveCreationAgentQuestion, useDesignCreationAgent, type DesignXiaoyingMediaItem } from "@/pages/design/shared/design-xiaoying-thread";
import type { AgentCreationAttachment, AgentSession } from "@/services/api/agent";
import { listAgentSessions } from "@/services/api/agent";
import { createBlankDesignDocument, currentDesignPage } from "@/lib/design/store";
import { DesignStoreProvider, useDesignStore, useDesignStoreApi } from "@/lib/design/store-context";
import { type DesignDocument, type DesignElement, type DesignPage } from "@/lib/design/contracts";
import { createDesignDocument, createDesignId } from "@/lib/design/document";
import { createDesignDocument as createRemoteDesignDocument, deleteDesignDocument, getDesignDocument, listDesignDocuments, saveDesignDocument, type DesignDocumentSummary } from "@/services/api/design";
import { designMediaProxyUrl } from "@/services/api/design-integrations";
import { emitDesignDocumentsChanged, onDesignDocumentsChanged } from "@/pages/design/shared/design-events";
import { getResourceBlob, resolveResourceUrl, resourceFileUrl, resourceIdFromStorageKey, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import { resolveImageUrl } from "@/services/image-storage";
import { resolveSkillMentions } from "@/services/skill-runtime";
import { useEffectiveCanvasAppearance } from "@/stores/use-appearance-preferences-store";
import { useActiveTheme } from "@/stores/canvas/use-canvas-theme-store";
import { useAssetStore, type ImageAsset } from "@/stores/use-asset-store";
import { useConfigStore } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";
import { designModelOptionLabel, pickDefaultDesignModel } from "@/pages/design/shared/capabilities";
import { listAddedSkills, listSkills, type Skill } from "@/services/api/skills";
import { listGenerationTasks, type GenerationTask } from "@/services/api/task-center";
import type { DesignLayoutOption } from "@/lib/design/agent";
import { loadAssetLibraryPage } from "@/services/user-data-sync";
import { useMonaShell } from "@/pages/design/shell/mona-shell-context";
import { buildXiaoyingMemoryPromptPrefix, useArtXiaoyingStore } from "@/pages/art/art-xiaoying-memory-store";
import { IconBentoRef, IconClipperBox, IconPinterestCircle, IconThreeShapes, LovartCircleMark, MountainSunPlaceholder } from "@/pages/art/art-lovart-visuals";
import {
    applyArtDefaultStyle,
    artboardFitZoom,
    artboardPointFromClient,
    artExportExtension,
    artGenerationDraftFromTask,
    artPageFromLayersHandoff,
    createArtSaveInput,
    isArtSnapshotCurrent,
    partitionArtHandoffItems,
    safeArtExportName,
    snapArtElementPosition,
    ART_DESCRIPTION,
    type ArtAlignmentGuides,
    type ArtAssistantLogEntry,
    type ArtComment,
    type ArtDoodle,
} from "./design-art-persistence";
import type { PendingArtApproval } from "./design-art-approval";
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
    type ArtRightPanelTab,
    type ArtTouchPin,
    type ArtWebLayoutConfig,
} from "./design-art-types";
import { DesignArtDrawer } from "./design-art-drawer";
import {
    BUILTIN_MOCKUP_PRESETS,
    applyColorGradeCanvas,
    aspectRatioFromDimensions,
    buildLayerSplitPlan,
    computeSmoothTaskProgress,
    convertSvgToWireframe,
    decodeSvgDataUrl,
    encodeAnimatedGifFromImage,
    encodeAnimatedGifFromKeyframePair,
    extractTransparentForegroundAlpha,
    hasGifMagicHeader,
    inpaintMaskRegionCanvas,
    renderEraseMaskGuide,
    renderOutpaintGuideCanvas,
    splitForegroundBackgroundCanvas,
    splitSvgIntoLayerSvgs,
    traceImageToVectorSvgAsync,
    upscaleImageCanvas,
} from "./art-image-tools-engine";
import { DesignArtModals, LocalProjectsSlideOver } from "./design-art-modals";
import { ArtImageSpecPopover, ArtModelPrefsPopover, normalizeBackendAspect } from "./design-art-gen-popover";
import { ArtBottomRightBar, ArtRightDockedPanel } from "./design-art-right-panel";
import { ArtCanvasContextMenu, ArtCropOverlay, ArtEraseMaskOverlay, ArtSelectedElementFloatingBar, ArtTouchEditOverlay, type ColorGradeState, type ImageInlineAction, type SubPanelKind } from "./design-art-selection-bar";
import "./design-art-module.css";

const AssetPickerModal = lazy(() => import("@/components/canvas/asset-picker-modal").then((module) => ({ default: module.AssetPickerModal })));

type StudioAssetContext = {
    assets?: InsertAssetPayload[];
    removeAsset?: (index: number) => void;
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

const DOODLE_SWATCHES = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#3b82f6", "#a855f7", "#ffffff"] as const;

function extractArtResourceStorageKey(src?: string, assetId?: string): string | undefined {
    const idTrimmed = assetId?.trim();
    if (idTrimmed && (idTrimmed.startsWith("resource:") || idTrimmed.startsWith("image:"))) return idTrimmed;
    const srcTrimmed = src?.trim();
    if (!srcTrimmed) return undefined;
    if (srcTrimmed.startsWith("resource:") || srcTrimmed.startsWith("image:")) return srcTrimmed;
    const match = srcTrimmed.match(/\/resources\/([^/?#]+)\/file(?:$|[?#])/i);
    if (!match) return undefined;
    try {
        const decoded = decodeURIComponent(match[1]!);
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

function findNonOverlappingRightSlot(
    elements: ReadonlyArray<{ id: string; x: number; y: number; width: number; height: number }>,
    targetEl: { id: string; x: number; y: number; width: number; height: number },
    slotWidth: number,
    slotHeight: number,
    offsetIndex = 0,
): { x: number; y: number; width: number; height: number } {
    const gap = 24;
    let x = Math.round(targetEl.x + targetEl.width + gap + offsetIndex * (slotWidth + gap));
    const y = Math.round(targetEl.y);
    for (let guard = 0; guard < 24; guard++) {
        const hit = elements.find((el) => el.id !== targetEl.id && x < el.x + el.width + 8 && x + slotWidth + 8 > el.x && y < el.y + el.height + 8 && y + slotHeight + 8 > el.y);
        if (!hit) break;
        x = Math.round(hit.x + hit.width + gap);
    }
    return { x, y, width: Math.round(slotWidth), height: Math.round(slotHeight) };
}

function dimensionsFromAspectBox(baseWidth: number, baseHeight: number, aspect: string): { width: number; height: number } {
    const [rw, rh] = aspect.split(":").map(Number);
    if (!rw || !rh) return { width: Math.round(baseWidth), height: Math.round(baseHeight) };
    const area = Math.max(4096, baseWidth * baseHeight);
    const ratio = rw / rh;
    const width = Math.max(48, Math.round(Math.sqrt(area * ratio)));
    const height = Math.max(48, Math.round(width / ratio));
    return { width, height };
}

async function loadHtmlImage(src: string, assetId?: string): Promise<HTMLImageElement> {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const storageKey = extractArtResourceStorageKey(src, assetId);
    let tempUrl = "";
    try {
        if (storageKey?.startsWith("resource:")) {
            const blob = await getResourceBlob(storageKey, { purpose: "browser-process" });
            if (blob) {
                tempUrl = URL.createObjectURL(blob);
                img.src = tempUrl;
            } else {
                img.src = resolveResourceUrl(storageKey, src);
            }
        } else if (storageKey?.startsWith("image:")) {
            img.src = (await resolveImageUrl(storageKey, src)) || src;
        } else {
            img.src = resolveResourceUrl(src, src);
        }
        await img.decode();
        return img;
    } finally {
        if (tempUrl) window.setTimeout(() => URL.revokeObjectURL(tempUrl), 4000);
    }
}

export function DesignArtModule() {
    return (
        <DesignStoreProvider>
            <DesignArtWorkspace />
        </DesignStoreProvider>
    );
}

function DesignArtWorkspace() {
    const uiTheme = useActiveTheme();
    const { documentId } = useParams<{ documentId?: string }>();
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();
    const context = useOutletContext<StudioAssetContext | null>();
    const monaShell = useMonaShell();
    const user = useUserStore((s) => s.user);
    const artMemStore = useArtXiaoyingStore();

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

    // Canvas background overrides belong to the document; editor chrome follows the workspace theme.
    const [agentOpen, setAgentOpen] = useState(true);
    const [agentMaximized, setAgentMaximized] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [drawerTab, setDrawerTab] = useState<ArtDrawerTab>("references");
    const [rightPanel, setRightPanel] = useState<ArtRightPanelTab>(null);
    const [propSubTab, setPropSubTab] = useState<ArtPropertySubTab>("props");
    const [moreToolsSubTab, setMoreToolsSubTab] = useState<ArtMoreToolsSubTab>("more");
    const [hasVisibleArtboard, setHasVisibleArtboard] = useState(true);
    const [stageBg, setStageBg] = useState("");
    const [standaloneAssetPickerOpen, setStandaloneAssetPickerOpen] = useState(false);
    const [inspectDismissed, setInspectDismissed] = useState(false);
    const [thinkingTipDismissed, setThinkingTipDismissed] = useState(false);

    // Menus & Popovers
    const [logoMenuOpen, setLogoMenuOpen] = useState(false);
    const [shareMenuOpen, setShareMenuOpen] = useState(false);
    const [shareTab, setShareTab] = useState<"share" | "publish">("share");
    const [shareVisibility, setShareVisibility] = useState("仅我可见");
    const [activeModal, setActiveModal] = useState<ArtModalKind>(null);
    const [historyMenuOpen, setHistoryMenuOpen] = useState(false);
    const [composerPlusOpen, setComposerPlusOpen] = useState(false);
    const [composerModeMenuOpen, setComposerModeMenuOpen] = useState(false);
    const [composerCubeOpen, setComposerCubeOpen] = useState(false);
    const [composerSpecOpen, setComposerSpecOpen] = useState(false);
    const [openGenSpecNodeId, setOpenGenSpecNodeId] = useState<string | null>(null);
    const [dockGenMenuOpen, setDockGenMenuOpen] = useState(false);
    const [dockGenMode, setDockGenMode] = useState<"image" | "video" | "font">("image");
    const [showMinimap, setShowMinimap] = useState(false);
    const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
    const [imagePreview, setImagePreview] = useState<Extract<DesignElement, { kind: "image" }> | null>(null);
    const [editingPageTabIdx, setEditingPageTabIdx] = useState<number | null>(null);

    // Touch Edit (精准编辑), Erase Mask, Interactive Crop & In-Place Image Processing states
    const [touchEditTargetId, setTouchEditTargetId] = useState<string | null>(null);
    const [touchPins, setTouchPins] = useState<ArtTouchPin[]>([]);
    const [eraseTargetId, setEraseTargetId] = useState<string | null>(null);
    const [cropTargetId, setCropTargetId] = useState<string | null>(null);
    const [floatingSubPanelRequest, setFloatingSubPanelRequest] = useState<SubPanelKind>(null);
    const preserveSubPanelForIdRef = useRef<string | null>(null);
    const [colorPreviewFilter, setColorPreviewFilter] = useState<{ id: string; filter: string } | null>(null);
    const [colorPreviewState, setColorPreviewState] = useState<{ id: string; state: ColorGradeState } | null>(null);
    const pendingHomeToolRef = useRef<string | null>(null);
    const [imageToolBusy, setImageToolBusy] = useState("");
    const [exportingPsd, setExportingPsd] = useState(false);
    const [liveToolTasks, setLiveToolTasks] = useState<
        Array<{
            id: string;
            title: string;
            modelLabel: string;
            x: number;
            y: number;
            width: number;
            height: number;
            previewSrc?: string;
            startedAt: number;
            progress: number;
            stageText: string;
            status: "running" | "error";
            error?: string;
            retryAction?: () => void;
        }>
    >([]);
    const [liveTaskNow, setLiveTaskNow] = useState(() => Date.now());
    const liveToolAbortRef = useRef<Map<string, AbortController>>(new Map());
    const [detachedSelectionIds, setDetachedSelectionIds] = useState<string[]>([]);

    // Project list
    const [projectList, setProjectList] = useState<DesignDocumentSummary[]>([]);
    const [localProjectsOpen, setLocalProjectsOpen] = useState(false);

    // Agent & 4-Mode Composer states
    const [composerMode, setComposerMode] = useState<ArtComposerMode>("agent");
    const [selectedAgentModel, setSelectedAgentModel] = useState("");
    const [assistantText, setAssistantText] = useState("");
    const [, setAssistantLog] = useState<ArtAssistantLogEntry[]>([]);
    const [agentSessions, setAgentSessions] = useState<AgentSession[]>([]);
    const [activeAgentSessionId, setActiveAgentSessionId] = useState("");
    const [pendingApproval, setPendingApproval] = useState<PendingArtApproval | null>(null);
    const [approvalSubmitting, setApprovalSubmitting] = useState(false);
    const [layoutOptions, setLayoutOptions] = useState<DesignLayoutOption[]>([]);
    const [composerRefImage, setComposerRefImage] = useState("");
    const [composerRefName, setComposerRefName] = useState("");
    const [composerTailImage, setComposerTailImage] = useState("");
    const [composerQuality, setComposerQuality] = useState<"自动" | "高" | "中" | "低">("中");
    const [composerWidth, setComposerWidth] = useState(1024);
    const [composerHeight, setComposerHeight] = useState(1024);
    const [composerAspect, setComposerAspect] = useState("1:1");
    const [composerCount, setComposerCount] = useState(1);
    const [composerVideoSpec, setComposerVideoSpec] = useState("首尾帧 · 16:9 · 5s");
    const [videoSoundOn, setVideoSoundOn] = useState(false);
    const [voiceListening, setVoiceListening] = useState(false);

    // Canvas Tools & Data
    const [activeTool, setActiveTool] = useState<ArtCanvasTool>("select");
    const [brushColor, setBrushColor] = useState("#ffffff");
    const [brushWidth, setBrushWidth] = useState(10);
    const [doodleColorOpen, setDoodleColorOpen] = useState(false);
    const [doodleWidthOpen, setDoodleWidthOpen] = useState(false);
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
    const [autoAttachRefs, setAutoAttachRefs] = useState(false);
    const [queuedPrompts, setQueuedPrompts] = useState<Array<{ id: string; text: string }>>([]);
    const [initialClipUrl, setInitialClipUrl] = useState("");
    const [toolbarVisibility, setToolbarVisibility] = useState<Record<string, boolean>>({});
    const [dragOverComposer, setDragOverComposer] = useState(false);

    useEffect(() => {
        const hasActive = liveToolTasks.some((t) => t.status === "running") || generatorNodes.some((n) => n.status === "running");
        if (!hasActive) return;
        setLiveTaskNow(Date.now());
        const timer = window.setInterval(() => setLiveTaskNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [liveToolTasks, generatorNodes]);

    // Skills, Built-in Agent UI States, Assets, Status
    const [skills, setSkills] = useState<Skill[]>([]);
    const [pinnedSkillIds, setPinnedSkillIds] = useState<string[]>([]);
    const [composerAttachments, setComposerAttachments] = useState<CloudAgentChatAttachment[]>([]);
    const [selectionExcluded, setSelectionExcluded] = useState(false);
    const [agentPlanMinimized, setAgentPlanMinimized] = useState(false);
    const [agentSkillsModalOpen, setAgentSkillsModalOpen] = useState(false);
    const [skillModalQuery, setSkillModalQuery] = useState("");
    const [agentView, setAgentView] = useState<"chat" | "history">("chat");
    const autoInsertedMediaRef = useRef<Set<string>>(new Set());
    const agentAppearance = useEffectiveCanvasAppearance();
    const agentTheme = canvasThemes[uiTheme];
    const [stageThemeColor, setStageThemeColor] = useState("");
    const stageColorInput = stageBg || stageThemeColor;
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
    const handledQueryInitRef = useRef(false);
    const stageRef = useRef<HTMLDivElement>(null);
    const pageTrackRef = useRef<HTMLDivElement>(null);
    const centerFrame = useRef<number | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const pdfFileRef = useRef<HTMLInputElement>(null);
    const composerRefInput = useRef<HTMLInputElement>(null);
    const composerTailInput = useRef<HTMLInputElement>(null);
    const genNodeRefInput = useRef<HTMLInputElement>(null);
    const genNodeTailInput = useRef<HTMLInputElement>(null);
    const genNodeUploadTargetId = useRef<string | null>(null);
    const dragRef = useRef<ElementDrag | null>(null);
    const genDragRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
    const panRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
    const spaceDown = useRef(false);

    useEffect(() => {
        const stage = stageRef.current;
        if (stage) setStageThemeColor(getComputedStyle(stage).getPropertyValue("--art-stage-bg").trim());
    }, [uiTheme]);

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

    const insertXiaoyingMedia = useCallback(
        (item: DesignXiaoyingMediaItem) => {
            const src = resolveResourceUrl(item.storageKey, item.url) || item.url;
            if (!src) return;
            setHasVisibleArtboard(true);
            if (item.kind === "video") store.getState().addVideo({ src, assetId: item.storageKey });
            else store.getState().addImage({ src, assetId: item.storageKey });
        },
        [store],
    );

    const generation = useDesignGeneration("art", { projectId: documentId, standalone: true });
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

    // Reset detached selection chips when selection changes
    useEffect(() => {
        setDetachedSelectionIds([]);
        setSelectionExcluded(false);
        setColorPreviewFilter(null);
        setColorPreviewState(null);
        const keepId = preserveSubPanelForIdRef.current;
        if (keepId && selectedIds.includes(keepId)) {
            preserveSubPanelForIdRef.current = null;
        } else if (!pendingHomeToolRef.current) {
            setFloatingSubPanelRequest(null);
        }
        if (touchEditTargetId && !selectedIds.includes(touchEditTargetId)) {
            setTouchEditTargetId(null);
            setTouchPins([]);
        }
        if (eraseTargetId && !selectedIds.includes(eraseTargetId)) {
            setEraseTargetId(null);
        }
        if (cropTargetId && !selectedIds.includes(cropTargetId)) {
            setCropTargetId(null);
        }
    }, [cropTargetId, eraseTargetId, selectedIds, touchEditTargetId]);

    // Auto-insert newly generated Agent media onto the canvas once per unique media key
    useEffect(() => {
        if (!creationAgent.mediaItems.length) return;
        let insertedAny = false;
        for (const item of creationAgent.mediaItems) {
            const key = item.storageKey || item.url;
            if (!key || autoInsertedMediaRef.current.has(key)) continue;
            autoInsertedMediaRef.current.add(key);
            insertXiaoyingMedia(item);
            insertedAny = true;
        }
        if (insertedAny) {
            flashNotice("小影已将新生成的作品置入画布");
        }
    }, [creationAgent.mediaItems, flashNotice, insertXiaoyingMedia]);

    // Native @ mention references for AgentChatComposer & DesignXiaoyingThread
    const canvasMentionReferences = useMemo<CanvasResourceReference[]>(() => {
        const list: CanvasResourceReference[] = [];
        for (const [idx, el] of (page?.elements || []).entries()) {
            const kind = el.kind === "video" ? "video" : el.kind === "text" ? "text" : "image";
            const label = el.name || (el.kind === "text" ? el.text.slice(0, 14) || `文本${idx + 1}` : `${el.kind === "video" ? "视频" : "图片"}${idx + 1}`);
            list.push({
                id: `node:${el.id}`,
                nodeId: el.id,
                kind,
                label,
                title: label,
                previewUrl: el.kind === "image" ? resolveResourceUrl(el.src, el.src) : undefined,
                storageKey: el.kind === "image" || el.kind === "video" ? el.assetId : undefined,
                text: el.kind === "text" ? el.text : undefined,
                active: selectedIds.includes(el.id),
                mentionToken: `@[node:${el.id}]`,
            });
        }
        for (const [idx, ref] of references.entries()) {
            const url = ref.url || ref.src;
            if (!url) continue;
            const label = ref.name || `参考${idx + 1}`;
            list.push({
                id: `ref:${ref.id}`,
                nodeId: ref.id,
                kind: ref.kind === "video" ? "video" : ref.kind === "audio" ? "audio" : "image",
                label,
                title: label,
                previewUrl: ref.kind === "image" ? resolveResourceUrl(url, url) : undefined,
                active: Boolean(ref.selectedForRound),
                mentionToken: `@[asset:${ref.id}]`,
                assetId: ref.id,
            });
        }
        return list;
    }, [page?.elements, references, selectedIds]);

    const activePlanItems = useMemo(() => extractActiveCreationAgentPlanItems(creationAgent.conversation), [creationAgent.conversation]);
    const activeQuestion = useMemo(() => extractActiveCreationAgentQuestion(creationAgent.conversation), [creationAgent.conversation]);
    const agentContextView = useMemo(() => presentAgentContextUsage(creationAgent.conversation?.agentContextUsage ?? emptyAgentContextUsage(effectiveAgentModel || "")), [creationAgent.conversation?.agentContextUsage, effectiveAgentModel]);

    const attachImageToComposer = useCallback(
        (rawUrl: string, name = "参考图") => {
            const url = resolveResourceUrl(rawUrl, rawUrl) || rawUrl;
            if (!url) return;
            setAgentOpen(true);
            setAgentView("chat");
            if (composerMode === "image") {
                setComposerRefImage(url);
                setComposerRefName(name);
                flashNotice(`已设为图像参考图「${name}」`);
                return;
            }
            if (composerMode === "video") {
                if (!composerRefImage) {
                    setComposerRefImage(url);
                    setComposerRefName(name);
                    flashNotice(`已设为视频首帧「${name}」`);
                } else {
                    setComposerTailImage(url);
                    flashNotice(`已设为视频尾帧「${name}」`);
                }
                return;
            }
            setComposerAttachments((prev) => {
                if (prev.some((item) => item.url === url)) return prev;
                return [
                    ...prev,
                    {
                        id: createDesignId("att"),
                        name,
                        url,
                        mimeType: "image/png",
                        kind: "image",
                        status: "ready",
                    },
                ];
            });
            flashNotice(`已将「${name}」加入当前对话参考`);
        },
        [composerMode, composerRefImage, flashNotice],
    );

    const focusCanvasNode = useCallback(
        (nodeId: string) => {
            const cleanId = nodeId.replace(/^node:/, "");
            const target = page?.elements.find((el) => el.id === cleanId);
            if (target) {
                store.getState().select(target.id);
                flashNotice(`已定位到画布图层「${target.name || "元素"}」`);
            }
        },
        [flashNotice, page?.elements, store],
    );

    const handleAddComposerFiles = async (fileList: FileList | File[] | null) => {
        const files = Array.from(fileList || []).filter((file) => file.type.startsWith("image/"));
        if (!files.length) return;
        for (const file of files) {
            const dataUrl = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ""));
                reader.onerror = () => reject(new Error("读取图片失败"));
                reader.readAsDataURL(file);
            });
            const id = createDesignId("att");
            setComposerAttachments((prev) => [
                ...prev,
                {
                    id,
                    name: file.name,
                    url: dataUrl,
                    mimeType: file.type || "image/png",
                    kind: "image",
                    status: "ready",
                },
            ]);
        }
    };

    // Close open popovers on outside click / Escape
    useEffect(() => {
        const closeAll = () => {
            setLogoMenuOpen(false);
            setShareMenuOpen(false);
            setHistoryMenuOpen(false);
            setComposerPlusOpen(false);
            setComposerModeMenuOpen(false);
            setComposerCubeOpen(false);
            setComposerSpecOpen(false);
            setOpenGenSpecNodeId(null);
            setDockGenMenuOpen(false);
            setDoodleColorOpen(false);
            setContextMenu(null);
        };
        const handleOutside = (event: MouseEvent) => {
            const target = event.target as HTMLElement | null;
            if (!target) return;
            if (!target.closest(".art-popover-anchor, .art-popover-menu, .lovart-spec-popover, .lovart-model-prefs-popover, .lovart-slash-popover, .lovart-context-menu, .lovart-logo-dropdown, .lovart-share-popover")) {
                closeAll();
            }
        };
        const handleKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                closeAll();
                setTouchEditTargetId(null);
                setTouchPins([]);
            }
        };
        window.addEventListener("mousedown", handleOutside);
        window.addEventListener("keydown", handleKey);
        return () => {
            window.removeEventListener("mousedown", handleOutside);
            window.removeEventListener("keydown", handleKey);
        };
    }, []);

    const fitStageToPage = useCallback(() => {
        const stage = stageRef.current;
        const state = store.getState();
        const activePage = currentDesignPage(state);
        if (!stage || !activePage || !stage.clientWidth || !stage.clientHeight) return false;
        stage.scrollLeft = 0;
        stage.scrollTop = 0;
        const visibleEls = activePage.elements.filter((el) => !(el as DesignElement & { hidden?: boolean }).hidden);
        if (visibleEls.length > 0) {
            const minX = Math.min(...visibleEls.map((el) => el.x));
            const minY = Math.min(...visibleEls.map((el) => el.y));
            const maxX = Math.max(...visibleEls.map((el) => el.x + el.width));
            const maxY = Math.max(...visibleEls.map((el) => el.y + el.height));
            const boxW = Math.max(120, maxX - minX);
            const boxH = Math.max(120, maxY - minY);
            const fit = Math.max(0.12, Math.min(1, (stage.clientWidth - 112) / boxW, (stage.clientHeight - 112) / boxH));
            const cx = (minX + maxX) / 2;
            const cy = (minY + maxY) / 2;
            const pageCx = activePage.width / 2;
            const pageCy = activePage.height / 2;
            state.setViewport({
                zoom: fit,
                panX: Math.round((pageCx - cx) * fit),
                panY: Math.round((pageCy - cy) * fit),
            });
            return true;
        }
        const fit = artboardFitZoom({ width: stage.clientWidth, height: stage.clientHeight }, activePage);
        state.setViewport({ zoom: fit, panX: 0, panY: 0 });
        return true;
    }, [store]);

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

    const loadProjects = useCallback(async () => {
        try {
            const result = await listDesignDocuments();
            setProjectList(result.items.filter((item) => !item.subModule || item.subModule === "art"));
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "项目列表读取失败");
        }
    }, []);

    useEffect(() => onDesignDocumentsChanged(() => void loadProjects()), [loadProjects]);

    useEffect(() => {
        void loadProjects();
        const refreshCanvasSkills = () => {
            void Promise.allSettled([
                listAddedSkills(),
                listSkills({ scope: "created", pageSize: 200, sort: "updated" }),
                listSkills({ scope: "mine", pageSize: 200, sort: "updated" }),
                listSkills({ scope: "public", pageSize: 200, sort: "popular" }),
            ]).then(([addedRes, createdRes, mineRes, publicRes]) => {
                const merged: Skill[] = [];
                const seen = new Set<string>();
                const pushFrom = (res: PromiseSettledResult<{ skills: Skill[] }>) => {
                    if (res.status !== "fulfilled") return;
                    for (const sk of res.value.skills || []) {
                        if (seen.has(sk.skillId)) continue;
                        seen.add(sk.skillId);
                        merged.push(sk);
                    }
                };
                pushFrom(addedRes);
                pushFrom(createdRes);
                pushFrom(mineRes);
                pushFrom(publicRes);
                if (merged.length > 0) setSkills(merged);
            });
        };
        refreshCanvasSkills();
        window.addEventListener("canvas-skills-changed", refreshCanvasSkills);
        window.addEventListener("focus", refreshCanvasSkills);
        return () => {
            window.removeEventListener("canvas-skills-changed", refreshCanvasSkills);
            window.removeEventListener("focus", refreshCanvasSkills);
        };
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
        handledQueryInitRef.current = false;
        if (!documentId) {
            const blank = createBlankDesignDocument("Untitled");
            blank.pages[0] = { ...blank.pages[0]!, name: "页面 1", width: 1024, height: 1024, background: "transparent" };
            blank.metadata = { subModule: "art", comments: [], doodles: [] };
            store.getState().loadDocument(blank);
            store.getState().setViewport({ zoom: 1, panX: 0, panY: 0 });
            readyDocumentId.current = documentId;
            setHasVisibleArtboard(true);
            setComments([]);
            setDoodles([]);
            setDefaultStyle("");
            setStageBg("");
            setGeneratorNodes([]);
            return () => {
                disposed = true;
            };
        }
        store.getState().setLoading(true);
        void getDesignDocument(documentId)
            .then((result) => {
                if (disposed) return;
                const normalizedPages = result.doc.pages.map((p, idx) => ({
                    ...p,
                    name: p.name === "第 1 页" || p.name === "未命名工程" ? `页面 ${idx + 1}` : p.name,
                }));
                store.getState().loadDocument({ ...result.doc, pages: normalizedPages }, { remoteId: result.id, revision: result.revision });
                readyDocumentId.current = documentId;
                setHasVisibleArtboard(true);
                setComments((result.doc.metadata?.comments || []) as ArtComment[]);
                setDoodles((result.doc.metadata?.doodles || []) as Doodle[]);
                setDefaultStyle(String(result.doc.metadata?.defaultStyle || ""));
                setStageBg(typeof result.doc.metadata?.stageBg === "string" ? result.doc.metadata.stageBg : "");
                if (result.doc.metadata?.speakerNotes && typeof result.doc.metadata.speakerNotes === "object") {
                    setSpeakerNotesByPage(result.doc.metadata.speakerNotes as Record<string, string>);
                }
                if (result.doc.metadata?.webLayout && typeof result.doc.metadata.webLayout === "object") {
                    setWebLayout(result.doc.metadata.webLayout as ArtWebLayoutConfig);
                }
                const savedSessionId = result.doc.metadata?.agentSessionId;
                if (typeof savedSessionId === "string" && savedSessionId) {
                    void restoreAgentSession(savedSessionId);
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
                stageBg,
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
            if (sameRoute && !saveRouteId) navigate(`/art/canvas/${result.id}`, { replace: true });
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
    }, [defaultStyle, hasVisibleArtboard, loadProjects, navigate, speakerNotesByPage, stageBg, store, webLayout]);
    persistRef.current = persist;

    useEffect(() => {
        if (!dirty || !document) return;
        const timer = window.setTimeout(() => void persist(), 1800);
        return () => window.clearTimeout(timer);
    }, [dirty, document, persist]);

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
            const insertedImageIds: string[] = [];
            for (const item of insertable) {
                try {
                    let src = (item.storageKey ? resourceFileUrl(resourceIdFromStorageKey(item.storageKey)) : "") || item.dataUrl || item.url || "";
                    let assetId = item.id || resourceIdFromStorageKey(item.storageKey) || undefined;
                    if (item.file && (item.kind === "image" || item.kind === "video")) {
                        try {
                            const uploaded = await uploadResourceFile(item.file, item.kind, {
                                fileName: item.file.name,
                                width: item.width,
                                height: item.height,
                            });
                            src = resourceFileUrl(uploaded.id);
                            assetId = uploaded.id;
                        } catch {
                            if (item.dataUrl) {
                                src = item.dataUrl;
                                assetId = undefined;
                            } else if (item.kind === "image") {
                                src = await new Promise<string>((resolve) => {
                                    const reader = new FileReader();
                                    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : item.url || "");
                                    reader.onerror = () => resolve(item.url || "");
                                    reader.readAsDataURL(item.file!);
                                });
                                assetId = undefined;
                            }
                        }
                    }
                    if (disposed) return;
                    if (item.kind === "image") {
                        setHasVisibleArtboard(true);
                        const beforeIds = new Set((currentDesignPage(store.getState())?.elements || []).map((e) => e.id));
                        if (!src || !store.getState().addImage({ src, assetId, naturalWidth: item.width, naturalHeight: item.height })) {
                            preserve.push(item);
                        } else {
                            const addedEl = (currentDesignPage(store.getState())?.elements || []).find((e) => !beforeIds.has(e.id));
                            if (addedEl) insertedImageIds.push(addedEl.id);
                        }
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
            const urlToolParam = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("tool") : null;
            const pendingTool = pendingHomeToolRef.current || urlToolParam;
            if (pendingTool && insertedImageIds.length > 0) {
                pendingHomeToolRef.current = null;
                const firstId = insertedImageIds[insertedImageIds.length - 1]!;
                preserveSubPanelForIdRef.current = firstId;
                store.getState().select(firstId);
                const curPage = currentDesignPage(store.getState());
                const rectStage = stageRef.current?.getBoundingClientRect();
                if (curPage && rectStage && rectStage.width > 120 && rectStage.height > 120) {
                    const fitZ = Math.min(0.9, Math.max(0.45, artboardFitZoom({ width: rectStage.width, height: rectStage.height }, { width: curPage.width, height: curPage.height })));
                    store.getState().setViewport({ zoom: fitZ, panX: 0, panY: 0 });
                }
                const targetImgEl = (curPage?.elements || []).find((e): e is Extract<DesignElement, { kind: "image" }> => e.id === firstId && e.kind === "image");
                if (pendingTool === "touch-edit") {
                    setTouchEditTargetId(firstId);
                    setTouchPins([]);
                } else if (pendingTool === "erase") {
                    setEraseTargetId(firstId);
                } else if (pendingTool === "crop") {
                    setCropTargetId(firstId);
                } else if (pendingTool === "mockup") {
                    setActiveModal("mockup");
                } else if (pendingTool === "color" || pendingTool === "outpaint" || pendingTool === "edit-text" || pendingTool === "multi-angle" || pendingTool === "move-subject" || pendingTool === "flip-rotate" || pendingTool === "quick-edit") {
                    setFloatingSubPanelRequest(pendingTool as SubPanelKind);
                } else if (targetImgEl && (pendingTool === "remove-bg" || pendingTool === "upscale" || pendingTool === "vectorize" || pendingTool === "split-layers" || pendingTool === "gif")) {
                    const hasAiImage = Boolean(effectiveImageModel);
                    const hasAiVideo = Boolean(effectiveVideoModel);
                    if (pendingTool === "remove-bg") {
                        if (hasAiImage) {
                            void handleRunImageInlineAction(targetImgEl, { kind: "remove-bg", engine: "ai" }).catch(() => {
                                setFloatingSubPanelRequest("remove-bg");
                            });
                        } else {
                            setFloatingSubPanelRequest("remove-bg");
                        }
                    } else if (pendingTool === "upscale") {
                        void handleRunImageInlineAction(targetImgEl, { kind: "upscale", engine: hasAiImage ? "ai" : "local", scale: 2 }).catch(() => {
                            setFloatingSubPanelRequest("upscale");
                        });
                    } else if (pendingTool === "vectorize") {
                        void handleRunImageInlineAction(targetImgEl, { kind: "vectorize", mode: hasAiImage ? "ai" : "vtracer", preset: "poster", colors: 10 }).catch(() => {
                            setFloatingSubPanelRequest("vectorize");
                        });
                    } else if (pendingTool === "split-layers") {
                        void handleRunImageInlineAction(targetImgEl, { kind: "split-layers", engine: hasAiImage ? "ai" : "local" }).catch(() => {
                            setFloatingSubPanelRequest("split-layers");
                        });
                    } else if (pendingTool === "gif") {
                        if (hasAiVideo) {
                            void handleRunImageInlineAction(targetImgEl, { kind: "gif", mode: "video" }).catch(() => {
                                setFloatingSubPanelRequest("gif");
                            });
                        } else {
                            setFloatingSubPanelRequest("gif");
                        }
                    }
                }
            }
            if (preserve.length) {
                sendHandoff("art", preserve, "art");
                preserve.length = 0;
            }
        })();
        return () => {
            disposed = true;
            if (remaining.length || preserve.length) sendHandoff("art", [...preserve, ...remaining], "art");
        };
    }, [consumeHandoff, documentId, documentLoading, documentReady, sendHandoff, store]);

    // Outlet / standalone asset picker insertion
    const insertAssets = useCallback(
        (assets: InsertAssetPayload[]) => {
            if (!assets.length) return;
            setHasVisibleArtboard(true);
            assets.forEach((asset) => {
                const src = imageSource(asset);
                if (src) {
                    const addedId = store.getState().addImage({
                        src,
                        assetId: asset.kind === "image" ? asset.storageKey || asset.assetId : undefined,
                        naturalWidth: asset.kind === "image" ? asset.width : undefined,
                        naturalHeight: asset.kind === "image" ? asset.height : undefined,
                    });
                    const rawAssetName = (asset.title || "素材").trim();
                    const formattedOrig = /^原图(?:[_·\s]|$)/.test(rawAssetName) ? rawAssetName : `原图_${rawAssetName}`;
                    if (addedId) store.getState().updateElement(addedId, { name: formattedOrig });
                    setReferences((prev) => [
                        {
                            id: createDesignId("ref"),
                            name: asset.title || "资产库图片",
                            kind: "image",
                            src: (asset.kind === "image" && asset.storageKey) || src,
                            selectedForRound: false,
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
        if (!context?.assets?.length) return;
        insertAssets(context.assets);
        if (context.clearAssets) context.clearAssets();
        else if (context.removeAsset) {
            for (let index = context.assets.length - 1; index >= 0; index--) context.removeAsset(index);
        }
    }, [context, insertAssets]);

    // File uploads
    const importFilesToCanvas = async (files: File[]) => {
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
                    const rawFileName = file.name.replace(/\.[^.]+$/, "") || "上传图片";
                    const formattedOrigName = /^原图(?:[_·\s]|$)/.test(rawFileName) ? rawFileName : `原图_${rawFileName}`;
                    const addedId = store.getState().addImage({ src, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight });
                    if (addedId) store.getState().updateElement(addedId, { name: formattedOrigName });
                    setReferences((prev) => [
                        {
                            id: createDesignId("ref"),
                            name: file.name.replace(/\.[^.]+$/, ""),
                            kind: "image",
                            src,
                            selectedForRound: false,
                            createdAt: new Date().toISOString(),
                        },
                        ...prev,
                    ]);
                    flashNotice("图片上传成功");
                } else {
                    setReferences((prev) => [
                        {
                            id: createDesignId("ref"),
                            name: file.name,
                            kind: file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "document",
                            src: "",
                            selectedForRound: false,
                            createdAt: new Date().toISOString(),
                        },
                        ...prev,
                    ]);
                    flashNotice(`已将「${file.name}」加入参考面板`);
                }
            }
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "文件导入未完成");
        }
    };

    const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files || []);
        event.target.value = "";
        await importFilesToCanvas(files);
    };

    const onPdfUpload = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setHasVisibleArtboard(true);
        store.getState().addPage({ name: file.name.replace(/\.pdf$/i, ""), width: 1240, height: 1754, background: "#ffffff" });
        store.getState().addText({ text: `已导入 PDF：${file.name}`, x: 80, y: 120, width: 1080, fontSize: 36, color: "#111827" });
        flashNotice(`已导入 PDF「${file.name}」`);
        event.target.value = "";
    };

    const onComposerRefFile = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file || !file.type.startsWith("image/")) return;
        const reader = new FileReader();
        reader.onload = () => {
            setComposerRefImage(String(reader.result || ""));
            setComposerRefName(file.name);
        };
        reader.readAsDataURL(file);
        event.target.value = "";
    };

    const onComposerTailFile = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file || !file.type.startsWith("image/")) return;
        const reader = new FileReader();
        reader.onload = () => setComposerTailImage(String(reader.result || ""));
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

    const onGenNodeTailFile = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        const targetId = genNodeUploadTargetId.current;
        if (!file || !targetId || !file.type.startsWith("image/")) return;
        const reader = new FileReader();
        reader.onload = () => {
            const url = String(reader.result || "");
            setGeneratorNodes((prev) => prev.map((n) => (n.id === targetId ? { ...n, tailRefImage: url } : n)));
        };
        reader.readAsDataURL(file);
        event.target.value = "";
    };

    // Canvas pointer interactions
    const startElementDrag = (event: ReactPointerEvent<HTMLDivElement>, element: DesignElement) => {
        event.stopPropagation();
        if (event.button === 2) return;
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
        if (genDragRef.current) {
            const gd = genDragRef.current;
            const nx = Math.round(gd.origX + (event.clientX - gd.startX));
            const ny = Math.round(gd.origY + (event.clientY - gd.startY));
            setGeneratorNodes((prev) => prev.map((n) => (n.id === gd.id ? { ...n, x: nx, y: ny } : n)));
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
        genDragRef.current = null;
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
        if (event.button === 2) return;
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
        if (target.closest(".art-gen-node-card, .lovart-floating-pill-wrap, .lovart-touch-edit-layer, .lovart-context-menu")) return;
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
            setRightPanel("comments");
            setComments((items) => {
                const next = [...items, { id: createDesignId("comment"), pageId: page.id, x: point.x, y: point.y, text: "此处需要优化细节", createdAt: new Date().toISOString() }];
                commentsRef.current = next;
                return next;
            });
            store.getState().setState({ dirty: true });
            setActiveTool("select");
            return;
        }
        if (target.classList.contains("art-stage") || target.classList.contains("art-stage-track") || target.classList.contains("art-board-surface")) {
            store.getState().clearSelection();
        }
    };

    const onWheel = (event: WheelEvent<HTMLDivElement>) => {
        if (event.ctrlKey || event.metaKey) {
            event.preventDefault();
            store.getState().zoomBy(event.deltaY < 0 ? 1.08 : 0.92);
        } else {
            const cur = store.getState().viewport;
            store.getState().setViewport({ panX: cur.panX - event.deltaX, panY: cur.panY - event.deltaY });
        }
    };

    // Spawn on-canvas generator card (Lovart 2.0 `Image Generator` / `Video Generator` / `Font Generator`)
    const spawnGeneratorNode = useCallback(
        (mode: "image" | "video" | "font", initialPrompt = "", refImage = "") => {
            setDockGenMenuOpen(false);
            setDockGenMode(mode);
            const offset = generatorNodes.length * 36;
            const node: ArtCanvasGeneratorNode = {
                id: createDesignId("gen"),
                mode,
                x: offset,
                y: offset,
                width: 1024,
                height: mode === "video" ? 576 : 1024,
                prompt: initialPrompt || (mode === "font" ? "现代极简立体金属艺术字标题：" : ""),
                quality: "中",
                count: 1,
                aspect: mode === "video" ? "16:9" : "auto",
                duration: "5",
                resolution: "720p",
                model: mode === "video" ? effectiveVideoModel : effectiveImageModel,
                refImage,
                status: "idle",
            };
            setGeneratorNodes((prev) => [...prev, node]);
        },
        [effectiveImageModel, effectiveVideoModel, generatorNodes.length],
    );

    // Agent run (100% native Yingce built-in Agent contract + strict explicit reference attachment)
    const runAssistant = useCallback(
        async (promptOverride?: string, skillIdsOverride?: string[], extraImageUrls?: Array<{ url: string; name: string }>, options?: { retryFailedRunId?: string }) => {
            const rawInput = (promptOverride ?? assistantText).trim();
            if (!rawInput && composerAttachments.length === 0 && !(extraImageUrls && extraImageUrls.length > 0)) return;
            if (!page || !document) return;
            const isFormAnswer = Boolean(parseCloudAgentFormAnswer(rawInput));
            const basePrompt = rawInput || "请结合上传的参考图进行设计创作";
            let launchSkillPrefix = "";
            try {
                const rawSkillPayload = sessionStorage.getItem("yingce:art:skill-launch-payload");
                if (rawSkillPayload) {
                    sessionStorage.removeItem("yingce:art:skill-launch-payload");
                    const parsedSkill = JSON.parse(rawSkillPayload) as { title?: string; workflowBrief?: string };
                    if (parsedSkill?.title) {
                        launchSkillPrefix = `【已调用设计 Skill：${parsedSkill.title}】\n${parsedSkill.workflowBrief ? `执行准则与工作流：\n${parsedSkill.workflowBrief}\n` : ""}`;
                    }
                }
            } catch {
                /* ignore */
            }
            const memoryPrefix = buildXiaoyingMemoryPromptPrefix(artMemStore);
            const plusPrefix = composerMode === "agent-plus" ? "【Agent Plus 增强模式】支持多页演示文稿、网页视觉规范与成套交付规划。\n" : "";
            const stylePrefix = defaultStyle.trim() ? `【画布默认视觉风格】${defaultStyle.trim()}\n` : "";
            const systemContextPrefix = `${launchSkillPrefix}${plusPrefix}${stylePrefix}${memoryPrefix}`;

            const consumedComposerAttachments = !promptOverride ? [...composerAttachments] : [];
            if (!promptOverride) {
                setAssistantText("");
                setComposerAttachments([]);
                setComposerRefImage("");
                setComposerRefName("");
            }
            if (!isFormAnswer && artMemStore.capabilities.autoMemory && basePrompt.includes("不要") && basePrompt.length >= 6) {
                artMemStore.addMemory(`对话偏好：${basePrompt.slice(0, 60)}`, "chat");
            }
            setAgentOpen(true);
            setAgentView("chat");
            setLayoutOptions([]);
            setPendingApproval(null);
            try {
                const imageUrls: Array<{ url: string; name: string; role: AgentCreationAttachment["role"] }> = [];
                // 1) Explicit extra images (e.g. Skill Pre-flight Modal uploads)
                for (const item of extraImageUrls || []) {
                    if (item.url) imageUrls.push({ url: item.url, name: item.name || "参考图", role: "reference" });
                }
                // 2) Explicit composer attachment strip images
                for (const att of consumedComposerAttachments) {
                    if (att.url) imageUrls.push({ url: att.url, name: att.name || "参考图", role: "reference" });
                }
                if (!promptOverride && composerRefImage) {
                    imageUrls.push({ url: composerRefImage, name: composerRefName || "参考图", role: "reference" });
                }
                // 3) Explicit @-mentioned nodes or reference assets in the prompt text
                const mentionedNodeIds = new Set(Array.from(basePrompt.matchAll(/@\[node:([^\]]+)\]/gu)).map((m) => m[1]!));
                const mentionedAssetIds = new Set(Array.from(basePrompt.matchAll(/@\[asset:([^\]]+)\]/gu)).map((m) => m[1]!));
                for (const el of page.elements) {
                    if (el.kind === "image" && mentionedNodeIds.has(el.id) && (el.assetId || el.src)) {
                        imageUrls.push({ url: el.assetId || el.src, name: el.name || "提及图层", role: "source" });
                    }
                }
                for (const r of references) {
                    if (mentionedAssetIds.has(r.id) && (r.url || r.src)) {
                        imageUrls.push({ url: (r.url || r.src)!, name: r.name || "提及参考", role: "reference" });
                    }
                }
                // 4) Explicitly round-checked items in the References drawer (consumed after this turn so unselected/historical refs never leak!)
                const roundRefs = references.filter((r) => r.selectedForRound && (r.url || r.src));
                if (roundRefs.length > 0) {
                    for (const r of roundRefs) {
                        imageUrls.push({ url: (r.url || r.src)!, name: r.name || "参考图", role: "reference" });
                    }
                    setReferences((prev) => prev.map((r) => (r.selectedForRound ? { ...r, selectedForRound: false } : r)));
                }
                // 5) ONLY currently selected canvas elements (NEVER unselected canvas images!)
                if (autoAttachSelection && !selectionExcluded && selectedIds.length > 0 && !isFormAnswer) {
                    const activeSelectedImages = page.elements.filter((el) => el.kind === "image" && selectedIds.includes(el.id) && !detachedSelectionIds.includes(el.id) && (el.assetId || el.src));
                    for (const el of activeSelectedImages) {
                        if (el.kind === "image" && (el.assetId || el.src)) {
                            imageUrls.push({ url: el.assetId || el.src, name: el.name || "选中图层", role: "source" });
                        }
                    }
                }
                const attachments: AgentCreationAttachment[] = [];
                const seen = new Set<string>();
                for (const entry of imageUrls) {
                    if (attachments.length >= 5) break;
                    const attachment = await uploadDesignAgentImageUrl(entry.url, entry.name, entry.role);
                    if (!attachment || seen.has(attachment.storageKey)) continue;
                    seen.add(attachment.storageKey);
                    attachments.push(attachment);
                }
                const mentionedSkillIds = resolveSkillMentions(basePrompt, skills).map((sk) => sk.skillId);
                const effectiveSkillIds = Array.from(new Set([...(skillIdsOverride ?? pinnedSkillIds), ...mentionedSkillIds]));

                const result = await creationAgent.sendMessage({
                    prompt: basePrompt,
                    systemContextPrefix: isFormAnswer ? undefined : systemContextPrefix || undefined,
                    selectedTextModel: effectiveAgentModel || undefined,
                    selectedImageModel: effectiveImageModel || undefined,
                    selectedVideoModel: effectiveVideoModel || undefined,
                    attachments,
                    pinnedSkillIds: effectiveSkillIds.length ? effectiveSkillIds : undefined,
                    allowMediaTasks: true,
                    sessionIdOverride: activeAgentSessionId || undefined,
                    ...(options?.retryFailedRunId ? { retry: { runId: options.retryFailedRunId } } : {}),
                });
                if (result?.sessionId && result.sessionId !== activeAgentSessionId) {
                    setActiveAgentSessionId(result.sessionId);
                }
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : "小影运行失败");
            }
        },
        [
            activeAgentSessionId,
            artMemStore,
            assistantText,
            autoAttachSelection,
            composerAttachments,
            composerMode,
            composerRefImage,
            composerRefName,
            creationAgent,
            defaultStyle,
            detachedSelectionIds,
            document,
            effectiveAgentModel,
            effectiveImageModel,
            effectiveVideoModel,
            page,
            pinnedSkillIds,
            references,
            selectedIds,
            selectionExcluded,
            skills,
        ],
    );

    // Auto-dispatch next queued prompt once active Agent run finishes
    useEffect(() => {
        if (creationAgent.running || creationAgent.submitting || activeQuestion || queuedPrompts.length === 0) return;
        const [next, ...rest] = queuedPrompts;
        if (!next) return;
        setQueuedPrompts(rest);
        void runAssistant(next.text);
    }, [activeQuestion, creationAgent.running, creationAgent.submitting, queuedPrompts, runAssistant]);

    // Live Chrome Extension push listener (`yingce:clipper-push`) so multiple hover-saves stream directly into the open canvas without opening duplicate tabs
    useEffect(() => {
        const onClipPush = (event: MessageEvent) => {
            const data = event.data as { type?: string; items?: Array<{ url?: string; name?: string }>; pageTitle?: string; pageUrl?: string } | null;
            if (!data || data.type !== "yingce:clipper-push" || !Array.isArray(data.items) || !data.items.length) return;
            const storeMem = useArtXiaoyingStore.getState();
            let added = 0;
            data.items.slice(0, 12).forEach((entry, idx) => {
                const rawUrl = entry.url?.trim();
                if (!rawUrl) return;
                const safeUrl = (typeof window !== "undefined" && rawUrl.startsWith(window.location.origin)) || rawUrl.startsWith("data:") || rawUrl.startsWith("/api/") ? rawUrl : designMediaProxyUrl(rawUrl);
                const label = entry.name?.trim() || `${data.pageTitle || "网页采集"} ${idx + 1}`;
                storeMem.addClippedImage({ url: safeUrl, title: label, sourceUrl: data.pageUrl || rawUrl });
                setReferences((prev) => [{ id: createDesignId("ref"), name: label, kind: "image", src: safeUrl, url: safeUrl, selectedForRound: false, createdAt: new Date().toISOString() }, ...prev.filter((r) => r.src !== safeUrl)]);
                added += 1;
            });
            if (added > 0) {
                setDrawerTab("clipper");
                setDrawerOpen(true);
                flashNotice(`已从网页悬停保存 ${added} 张高清图片到小影剪藏`);
            }
        };
        window.addEventListener("message", onClipPush);
        return () => window.removeEventListener("message", onClipPush);
    }, []);

    // Handle initial query params (?prompt=..., ?tool=..., ?skill=..., ?clipUrl=..., ?clipImg=..., ?clipImgs=...) from `/art` Hub or Chrome Extension Clipper
    useEffect(() => {
        if (handledQueryInitRef.current || !documentReady || documentLoading) return;
        const qPrompt = searchParams.get("prompt");
        const qTool = searchParams.get("tool");
        const qSkill = searchParams.get("skill");
        const qClipUrl = searchParams.get("clipUrl");
        const qClipImg = searchParams.get("clipImg");
        const qClipImgs = searchParams.get("clipImgs");
        const qClipTitle = searchParams.get("clipTitle") || "网页采集参考";
        const qClipPage = searchParams.get("clipPage") || "";
        if (!qPrompt && !qTool && !qClipUrl && !qClipImg && !qClipImgs) return;
        handledQueryInitRef.current = true;
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete("prompt");
        nextParams.delete("tool");
        nextParams.delete("skill");
        nextParams.delete("clipUrl");
        nextParams.delete("clipImg");
        nextParams.delete("clipImgs");
        nextParams.delete("clipTitle");
        nextParams.delete("clipPage");
        nextParams.delete("new");
        setSearchParams(nextParams, { replace: true });

        if (qClipImg?.trim() || qClipImgs?.trim()) {
            const incoming: Array<{ url: string; name: string }> = [];
            if (qClipImg?.trim()) {
                incoming.push({ url: qClipImg.trim(), name: qClipTitle });
            }
            if (qClipImgs?.trim()) {
                try {
                    const parsed = JSON.parse(qClipImgs) as Array<{ url?: string; name?: string } | string>;
                    if (Array.isArray(parsed)) {
                        parsed.forEach((entry, idx) => {
                            if (typeof entry === "string" && entry.trim()) incoming.push({ url: entry.trim(), name: `${qClipTitle} ${idx + 1}` });
                            else if (entry && typeof entry === "object" && entry.url?.trim()) incoming.push({ url: entry.url.trim(), name: entry.name?.trim() || `${qClipTitle} ${idx + 1}` });
                        });
                    }
                } catch {
                    /* ignore malformed clipImgs */
                }
            }
            if (incoming.length > 0) {
                const storeMem = useArtXiaoyingStore.getState();
                incoming.slice(0, 12).forEach((item) => {
                    const isSameOrigin = typeof window !== "undefined" && item.url.startsWith(window.location.origin);
                    const safeUrl = isSameOrigin || item.url.startsWith("data:") || item.url.startsWith("/api/") ? item.url : designMediaProxyUrl(item.url);
                    storeMem.addClippedImage({ url: safeUrl, title: item.name, sourceUrl: qClipPage || item.url });
                    setReferences((prev) => [{ id: createDesignId("ref"), name: item.name, kind: "image", src: safeUrl, url: safeUrl, selectedForRound: false, createdAt: new Date().toISOString() }, ...prev.filter((r) => r.src !== safeUrl)]);
                });
                setDrawerTab("clipper");
                setDrawerOpen(true);
                flashNotice(`已从网页采集 ${Math.min(12, incoming.length)} 张图片到小影剪藏`);
            }
        } else if (qClipUrl?.trim()) {
            setInitialClipUrl(qClipUrl.trim());
            setDrawerTab("clipper");
            setDrawerOpen(true);
        } else if (qTool === "clipper" || qTool === "pinterest" || qTool === "assets" || qTool === "references") {
            setDrawerTab(qTool);
            setDrawerOpen(true);
        } else if (qTool === "video") {
            spawnGeneratorNode("video");
        } else if (qTool === "extend-video") {
            let extFrame = "";
            let extName = "";
            try {
                const rawExt = sessionStorage.getItem("yingce:art:extend-video-handoff");
                if (rawExt) {
                    sessionStorage.removeItem("yingce:art:extend-video-handoff");
                    const parsedExt = JSON.parse(rawExt) as { lastFrameDataUrl?: string; fileName?: string };
                    extFrame = parsedExt.lastFrameDataUrl || "";
                    extName = parsedExt.fileName || "";
                }
            } catch {
                /* ignore */
            }
            spawnGeneratorNode("video", extName ? `严格延续视频「${extName}」尾帧画面的运动态势、人物姿态、光影氛围与运镜方向，自然流畅地向后延长拍摄` : "严格延续首帧画面的运动态势、人物姿态与光影氛围，自然平滑延长视频动作镜头", extFrame);
            if (extFrame) flashNotice("已抽取原视频最后一帧作为延长视频首帧");
        } else if (qTool === "comment") {
            setRightPanel("comments");
        } else if (qTool === "mockup") {
            const firstImg = (currentDesignPage(store.getState())?.elements || []).find((e): e is Extract<DesignElement, { kind: "image" }> => e.kind === "image");
            if (firstImg) {
                pendingHomeToolRef.current = null;
                preserveSubPanelForIdRef.current = firstImg.id;
                store.getState().select(firstImg.id);
                setFloatingSubPanelRequest("mockup");
            } else {
                pendingHomeToolRef.current = "mockup";
            }
        } else if (qTool && ["remove-bg", "upscale", "touch-edit", "erase", "crop", "color", "outpaint", "edit-text", "multi-angle", "vectorize", "move-subject", "flip-rotate", "split-layers", "gif", "quick-edit"].includes(qTool)) {
            pendingHomeToolRef.current = qTool;
            const firstImg = (currentDesignPage(store.getState())?.elements || []).find((e): e is Extract<DesignElement, { kind: "image" }> => e.kind === "image");
            if (firstImg) {
                pendingHomeToolRef.current = null;
                preserveSubPanelForIdRef.current = firstImg.id;
                store.getState().select(firstImg.id);
                if (qTool === "touch-edit") {
                    setTouchEditTargetId(firstImg.id);
                    setTouchPins([]);
                } else if (qTool === "erase") {
                    setEraseTargetId(firstImg.id);
                } else if (qTool === "crop") {
                    setCropTargetId(firstImg.id);
                } else if (qTool === "color" || qTool === "outpaint" || qTool === "edit-text" || qTool === "multi-angle" || qTool === "move-subject" || qTool === "flip-rotate" || qTool === "quick-edit") {
                    setFloatingSubPanelRequest(qTool as SubPanelKind);
                } else if (qTool === "remove-bg" || qTool === "upscale" || qTool === "vectorize" || qTool === "split-layers" || qTool === "gif") {
                    const hasAiImage = Boolean(effectiveImageModel);
                    const hasAiVideo = Boolean(effectiveVideoModel);
                    if (qTool === "remove-bg") {
                        if (hasAiImage) {
                            void handleRunImageInlineAction(firstImg, { kind: "remove-bg", engine: "ai" }).catch(() => {
                                setFloatingSubPanelRequest("remove-bg");
                            });
                        } else {
                            setFloatingSubPanelRequest("remove-bg");
                        }
                    } else if (qTool === "upscale") {
                        void handleRunImageInlineAction(firstImg, { kind: "upscale", engine: hasAiImage ? "ai" : "local", scale: 2 }).catch(() => {
                            setFloatingSubPanelRequest("upscale");
                        });
                    } else if (qTool === "vectorize") {
                        void handleRunImageInlineAction(firstImg, { kind: "vectorize", mode: hasAiImage ? "ai" : "vtracer", preset: "poster", colors: 10 }).catch(() => {
                            setFloatingSubPanelRequest("vectorize");
                        });
                    } else if (qTool === "split-layers") {
                        void handleRunImageInlineAction(firstImg, { kind: "split-layers", engine: hasAiImage ? "ai" : "local" }).catch(() => {
                            setFloatingSubPanelRequest("split-layers");
                        });
                    } else if (qTool === "gif") {
                        if (hasAiVideo) {
                            void handleRunImageInlineAction(firstImg, { kind: "gif", mode: "video" }).catch(() => {
                                setFloatingSubPanelRequest("gif");
                            });
                        } else {
                            setFloatingSubPanelRequest("gif");
                        }
                    }
                }
            }
        }
        if (qSkill?.trim()) {
            const matched = skills.find((s) => s.skillId === qSkill || s.skillName === qSkill);
            if (matched) setPinnedSkillIds([matched.skillId]);
        }
        if (qPrompt?.trim()) {
            let pendingRefs: Array<{ url: string; name: string }> | undefined;
            try {
                const raw = sessionStorage.getItem("yingce:art:skill-launch-refs");
                if (raw) {
                    sessionStorage.removeItem("yingce:art:skill-launch-refs");
                    pendingRefs = JSON.parse(raw) as Array<{ url: string; name: string }>;
                }
            } catch {
                /* ignore */
            }
            const matchedSkill = qSkill ? skills.find((s) => s.skillId === qSkill || s.skillName === qSkill)?.skillId : undefined;
            void runAssistant(qPrompt.trim(), matchedSkill ? [matchedSkill] : undefined, pendingRefs);
        }
    }, [documentLoading, documentReady, runAssistant, searchParams, setSearchParams, spawnGeneratorNode]);

    // Direct Media Generation (supports ordered refImageUrls, configOverridesExtra, in-place replacement, live canvas card & alpha post-processing)
    const executeMediaGeneration = async (opts: {
        mode: "image" | "video" | "font";
        prompt: string;
        aspect?: string;
        duration?: string;
        count?: number;
        model?: string;
        refImageUrl?: string;
        refImageUrls?: string[];
        tailImageUrl?: string;
        onNodeId?: string;
        replaceElementId?: string;
        preserveAspectOnReplace?: boolean;
        configOverridesExtra?: Record<string, string>;
        skipSelectionAutoAttach?: boolean;
        insertedLayerName?: string;
        insertPosition?: { x: number; y: number; width: number; height: number };
        liveTask?: {
            targetEl: Extract<DesignElement, { kind: "image" }>;
            title: string;
            stageText?: string;
            offsetIndex?: number;
        };
        postProcessImage?: (img: { src: string; assetId?: string; width?: number; height?: number }, updateStage: (text: string, progress?: number) => void) => Promise<{ src: string; assetId?: string; width?: number; height?: number }>;
    }): Promise<{ src: string; assetId?: string; width?: number; height?: number } | null> => {
        const cleanPrompt = opts.prompt.trim();
        if (!cleanPrompt) return null;
        const actualMode = opts.mode === "video" ? "video" : "image";
        const finalPrompt = opts.mode === "font" ? `高分辨率创意字体与版式设计（透明纯净背景）：${cleanPrompt}` : cleanPrompt;
        const candidates = generation.models[actualMode];
        const wantsTransparent = opts.configOverridesExtra?.transparentBackground === "true";
        const transparentCapableModel = wantsTransparent && actualMode === "image" ? candidates.find((m) => Boolean(modelCapabilityConfigFor(generation.config, m).image?.transparentBackground.supported)) : undefined;
        const chosen = opts.model && candidates.includes(opts.model) ? opts.model : actualMode === "image" ? effectiveImageModel || transparentCapableModel || "" : effectiveVideoModel;
        const replaceEl = opts.replaceElementId ? currentDesignPage(store.getState())?.elements.find((e): e is Extract<DesignElement, { kind: "image" }> => e.id === opts.replaceElementId && e.kind === "image") : undefined;
        const inferredAspect = opts.aspect || (replaceEl ? aspectRatioFromDimensions(replaceEl.naturalWidth || replaceEl.width, replaceEl.naturalHeight || replaceEl.height) : undefined);

        const liveTaskId = opts.liveTask ? createDesignId("livetask") : "";
        const taskAbort = liveTaskId ? new AbortController() : undefined;
        const liveSlotDims = opts.liveTask
            ? opts.aspect && opts.liveTask.title.includes("扩图")
                ? dimensionsFromAspectBox(opts.liveTask.targetEl.width, opts.liveTask.targetEl.height, opts.aspect)
                : { width: opts.liveTask.targetEl.width, height: opts.liveTask.targetEl.height }
            : null;
        const liveTaskRect =
            opts.liveTask && liveSlotDims ? opts.insertPosition || findNonOverlappingRightSlot(currentDesignPage(store.getState())?.elements || [], opts.liveTask.targetEl, liveSlotDims.width, liveSlotDims.height, opts.liveTask.offsetIndex ?? 0) : null;
        const updateLiveStage = (stageText: string, progress?: number) => {
            if (!liveTaskId) return;
            setLiveToolTasks((prev) =>
                prev.map((t) =>
                    t.id === liveTaskId
                        ? {
                              ...t,
                              stageText,
                              ...(typeof progress === "number" ? { progress: Math.max(t.progress, Math.min(99, progress)) } : {}),
                          }
                        : t,
                ),
            );
        };
        if (opts.liveTask && liveTaskId && liveTaskRect && taskAbort) {
            liveToolAbortRef.current.set(liveTaskId, taskAbort);
            setLiveToolTasks((prev) => [
                ...prev.filter((t) => !(t.status === "running" && t.title === opts.liveTask!.title && t.x === liveTaskRect.x && t.y === liveTaskRect.y)),
                {
                    id: liveTaskId,
                    title: opts.liveTask!.title,
                    modelLabel: chosen ? designModelOptionLabel(generation.config, chosen) : actualMode === "video" ? "视频引擎" : "图像引擎",
                    ...liveTaskRect,
                    previewSrc: opts.liveTask!.targetEl.src,
                    startedAt: Date.now(),
                    progress: 8,
                    stageText: opts.liveTask!.stageText || "正在提交至远端算法队列...",
                    status: "running",
                    retryAction: () => {
                        setLiveToolTasks((cur) => cur.filter((t) => t.id !== liveTaskId));
                        void executeMediaGeneration(opts);
                    },
                },
            ]);
        }
        const selectedRefs =
            autoAttachSelection && !opts.skipSelectionAutoAttach
                ? selected
                      .filter((element): element is Extract<DesignElement, { kind: "image" }> => element.kind === "image")
                      .slice(0, 4)
                      .map((img) => ({
                          id: img.assetId || img.id,
                          name: img.name || "画布选区参考",
                          type: "image/png",
                          dataUrl: img.src,
                          storageKey: img.src.startsWith("resource:") ? img.src : undefined,
                      }))
                : [];
        const extraRefs: Array<{ id: string; name: string; type: string; dataUrl: string; storageKey?: string }> = [];
        if (opts.refImageUrls?.length) {
            opts.refImageUrls.forEach((u, idx) => {
                if (u) {
                    const sk = extractArtResourceStorageKey(u);
                    extraRefs.push({ id: createDesignId("ref"), name: `参考图 ${idx + 1}`, type: "image/png", dataUrl: sk ? "" : u, storageKey: sk });
                }
            });
        } else if (opts.refImageUrl) {
            const sk = extractArtResourceStorageKey(opts.refImageUrl);
            extraRefs.push({ id: createDesignId("ref"), name: "首帧/参考图", type: "image/png", dataUrl: sk ? "" : opts.refImageUrl, storageKey: sk });
        }
        if (opts.tailImageUrl) extraRefs.push({ id: createDesignId("tail"), name: "尾帧参考图", type: "image/png", dataUrl: opts.tailImageUrl });
        const refs = [...extraRefs, ...selectedRefs];

        if (opts.onNodeId) {
            setGeneratorNodes((prev) => prev.map((n) => (n.id === opts.onNodeId ? { ...n, status: "running", progressText: "生成中...", error: "" } : n)));
        }

        try {
            const normAspect = normalizeBackendAspect(inferredAspect || "1:1");
            const ratio = normAspect !== "auto" ? normAspect : "1:1";
            const [rw, rh] = ratio.split(":").map(Number);
            const targetDims = {
                width: rw && rh ? Math.round((rw / Math.max(rw, rh)) * 1024) : 1024,
                height: rw && rh ? Math.round((rh / Math.max(rw, rh)) * 1024) : 1024,
            };
            const mappedImageOverrides = actualMode === "image" && chosen ? (enhanceImageConfig(generation.config, chosen, targetDims) as Record<string, string>) : { size: ratio };
            const finalImageOverrides: Record<string, string> = {
                ...mappedImageOverrides,
                count: String(opts.count || 1),
                ...(opts.configOverridesExtra || {}),
            };
            const result = await generation.run({
                mode: actualMode,
                model: chosen || undefined,
                prompt: actualMode === "image" ? applyArtDefaultStyle(finalPrompt, defaultStyle) : finalPrompt,
                ...(actualMode === "image" ? { referenceImages: refs, configOverrides: finalImageOverrides } : { referenceImages: refs, configOverrides: { videoSeconds: opts.duration || "5", ...(opts.configOverridesExtra || {}) } }),
                signal: taskAbort?.signal,
                metadata: { documentId: documentId || undefined },
                onTaskUpdate: (task) => {
                    setGeneratedTasks((items) => [task, ...items.filter((item) => item.id !== task.id)].slice(0, 30));
                    if (opts.onNodeId && task.progress != null) {
                        setGeneratorNodes((prev) => prev.map((n) => (n.id === opts.onNodeId ? { ...n, progressText: `生成中 ${task.progress}%` } : n)));
                    }
                    if (liveTaskId) {
                        const pct = typeof task.progress === "number" ? Math.max(12, Math.min(95, task.progress)) : undefined;
                        const label = task.status === "queued" ? "已入队 · 等待算力调度..." : task.status === "running" ? "远端 AI 正在推理生成..." : "即将完成...";
                        updateLiveStage(label, pct);
                    }
                },
            });

            if (actualMode === "image") {
                const images = (result as { images?: Array<{ dataUrl?: string; storageKey?: string; width?: number; height?: number }> }).images || [];
                const usable = images.filter((i) => i.dataUrl || i.storageKey);
                if (!usable.length) throw new Error("图片任务已完成，但未返回可用文件地址");
                setHasVisibleArtboard(true);
                let firstOut: { src: string; assetId?: string; width?: number; height?: number } | null = null;
                for (let idx = 0; idx < usable.length; idx++) {
                    const img = usable[idx]!;
                    let resolved: { src: string; assetId?: string; width?: number; height?: number } = {
                        src: img.dataUrl || resolveResourceUrl(img.storageKey) || img.storageKey || "",
                        assetId: img.storageKey,
                        width: img.width,
                        height: img.height,
                    };
                    if (opts.postProcessImage) {
                        updateLiveStage("正在进行本地高精度后处理...", 96);
                        resolved = await opts.postProcessImage(resolved, updateLiveStage);
                    }
                    if (!firstOut) firstOut = resolved;
                    if (idx === 0 && opts.replaceElementId) {
                        const curEl = currentDesignPage(store.getState())?.elements.find((e): e is Extract<DesignElement, { kind: "image" }> => e.id === opts.replaceElementId && e.kind === "image");
                        const nw = resolved.width || curEl?.naturalWidth || 1024;
                        const nh = resolved.height || curEl?.naturalHeight || 1024;
                        let nextW = curEl?.width || nw;
                        let nextH = curEl?.height || nh;
                        if (opts.preserveAspectOnReplace && nw > 0 && nh > 0 && curEl) {
                            nextH = Math.max(24, Math.round((curEl.width * nh) / nw));
                        }
                        store.getState().updateElement(opts.replaceElementId, {
                            src: resolved.src,
                            assetId: resolved.assetId,
                            naturalWidth: nw,
                            naturalHeight: nh,
                            width: nextW,
                            height: nextH,
                        } as Partial<DesignElement>);
                    } else {
                        const insertedId = store.getState().addImage({ src: resolved.src, assetId: resolved.assetId, naturalWidth: resolved.width, naturalHeight: resolved.height });
                        if (insertedId) {
                            const rawPlacement =
                                opts.insertPosition ||
                                (opts.liveTask && liveSlotDims
                                    ? findNonOverlappingRightSlot(currentDesignPage(store.getState())?.elements.filter((e) => e.id !== insertedId) || [], opts.liveTask.targetEl, liveSlotDims.width, liveSlotDims.height)
                                    : liveTaskRect);
                            let placement = rawPlacement;
                            if (placement && resolved.width && resolved.height) {
                                const realRatio = resolved.width / Math.max(1, resolved.height);
                                const fitH = Math.max(24, Math.round(placement.width / realRatio));
                                const fitW = fitH > placement.height * 1.35 ? Math.max(24, Math.round(placement.height * realRatio)) : placement.width;
                                const finalH = fitW !== placement.width ? placement.height : fitH;
                                placement = opts.liveTask
                                    ? findNonOverlappingRightSlot(currentDesignPage(store.getState())?.elements.filter((e) => e.id !== insertedId) || [], opts.liveTask.targetEl, fitW, finalH)
                                    : { ...placement, width: fitW, height: finalH };
                            }
                            const autoGeneratedName = opts.insertedLayerName || (opts.mode === "font" ? `AI字体_${cleanPrompt.slice(0, 14)}` : `AI生成_${cleanPrompt.slice(0, 14)}`);
                            const patch: Partial<DesignElement> = {
                                name: autoGeneratedName,
                                ...(idx === 0 && placement ? { x: placement.x, y: placement.y, width: placement.width, height: placement.height } : {}),
                            };
                            if (Object.keys(patch).length) store.getState().updateElement(insertedId, patch);
                            if (resolved.src.startsWith("data:image/") && !resolved.src.startsWith("data:image/svg+xml")) {
                                const fileExt = resolved.src.startsWith("data:image/gif") ? "gif" : "png";
                                void persistLargeRasterElementInBackground(insertedId, resolved.src, `${autoGeneratedName}.${fileExt}`, resolved.width, resolved.height);
                            }
                        }
                    }
                }
                if (liveTaskId) setLiveToolTasks((prev) => prev.filter((t) => t.id !== liveTaskId));
                if (opts.onNodeId && firstOut) {
                    setGeneratorNodes((prev) => prev.map((n) => (n.id === opts.onNodeId ? { ...n, status: "done", resultUrl: firstOut!.assetId || firstOut!.src, progressText: "已完成" } : n)));
                }
                flashNotice(opts.replaceElementId ? "已完成原地替换（可在历史版本中还原原图）" : "生成完成并已放置于画布");
                return firstOut;
            } else {
                const video = result.video;
                const src = video?.dataUrl || resolveResourceUrl(video?.storageKey) || "";
                if (!video || !src) throw new Error("视频任务已完成，但未返回可用文件地址");
                setHasVisibleArtboard(true);
                const videoId = store.getState().addVideo({ src, assetId: video.storageKey, naturalWidth: video.width, naturalHeight: video.height });
                if (videoId) {
                    const placement = opts.insertPosition || liveTaskRect;
                    store.getState().updateElement(videoId, {
                        name: `AI视频_${cleanPrompt.slice(0, 14)}`,
                        ...(placement ? { x: placement.x, y: placement.y, width: placement.width, height: placement.height } : {}),
                    });
                }
                if (liveTaskId) setLiveToolTasks((prev) => prev.filter((t) => t.id !== liveTaskId));
                if (opts.onNodeId) {
                    setGeneratorNodes((prev) => prev.map((n) => (n.id === opts.onNodeId ? { ...n, status: "done", resultUrl: src, progressText: "已完成" } : n)));
                }
                flashNotice("视频生成完成并已插入画布");
                return { src, assetId: video.storageKey, width: video.width, height: video.height };
            }
        } catch (cause) {
            if (taskAbort?.signal.aborted || (cause instanceof Error && cause.name === "AbortError")) {
                if (liveTaskId) setLiveToolTasks((prev) => prev.filter((t) => t.id !== liveTaskId));
                if (opts.onNodeId) {
                    setGeneratorNodes((prev) => prev.map((n) => (n.id === opts.onNodeId ? { ...n, status: "idle", progressText: "" } : n)));
                }
                flashNotice("已取消本次处理任务");
                return null;
            }
            const msg = cause instanceof Error ? cause.message : "生成未完成";
            setError(msg);
            if (liveTaskId) {
                setLiveToolTasks((prev) => prev.map((t) => (t.id === liveTaskId ? { ...t, status: "error", error: msg, stageText: msg } : t)));
            }
            if (opts.onNodeId) {
                setGeneratorNodes((prev) => prev.map((n) => (n.id === opts.onNodeId ? { ...n, status: "error", error: msg } : n)));
            }
            throw cause;
        } finally {
            if (liveTaskId) liveToolAbortRef.current.delete(liveTaskId);
        }
    };

    // Offload large local PNG/GIF data URLs into `/api/resources/<id>/file` so saving doc_json stays lightweight (<8MB)
    const persistLargeRasterElementInBackground = (elementId: string, dataUrl: string, fileName: string, width?: number, height?: number) => {
        if (!dataUrl.startsWith("data:image/") || dataUrl.startsWith("data:image/svg+xml") || dataUrl.length < 48_000) return;
        const mimeMatch = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);/i);
        const ext = mimeMatch?.[1]?.includes("gif") ? "gif" : "png";
        const safeFile = fileName.replace(/\.[a-z0-9]+$/i, "") + `.${ext}`;
        void (async () => {
            try {
                const res = await fetch(dataUrl);
                const blob = await res.blob();
                const uploaded = await uploadResourceFile(blob, "image", { fileName: safeFile, width, height });
                const storageKey = resourceStorageKey(uploaded.id);
                store.getState().updateElement(elementId, {
                    src: resourceFileUrl(uploaded.id),
                    assetId: storageKey,
                } as Partial<DesignElement>);
            } catch {
                /* keep inline dataUrl fallback if upload fails */
            }
        })();
    };

    // Place any locally or AI-processed image side-by-side so original artwork is always preserved
    const cleanSourceLayerLabel = (raw?: string) => (raw || "").trim().replace(/^原(?:图|视频)[_·\s]?/, "") || "图像";

    const insertProcessedImageBeside = (targetEl: Extract<DesignElement, { kind: "image" }>, payload: { src: string; assetId?: string; naturalWidth: number; naturalHeight: number; width?: number; height?: number; nameSuffix: string }) => {
        const outW = payload.width ?? targetEl.width;
        const outH = payload.height ?? targetEl.height;
        const slot = findNonOverlappingRightSlot(currentDesignPage(store.getState())?.elements || [], targetEl, outW, outH);
        const createdId = store.getState().addImage({
            src: payload.src,
            assetId: payload.assetId,
            naturalWidth: payload.naturalWidth,
            naturalHeight: payload.naturalHeight,
        });
        if (createdId) {
            const layerName = `${cleanSourceLayerLabel(targetEl.name)}_${payload.nameSuffix}`;
            store.getState().updateElement(createdId, {
                name: layerName,
                x: slot.x,
                y: slot.y,
                width: slot.width,
                height: slot.height,
            });
            store.getState().select(createdId);
            persistLargeRasterElementInBackground(createdId, payload.src, layerName, payload.naturalWidth, payload.naturalHeight);
        }
        return createdId;
    };

    // In-Place Selected Image AI & Canvas Tools (16 Lovart 2.0 Tools + Touch Edit!)
    const handleRunImageInlineAction = async (targetEl: Extract<DesignElement, { kind: "image" }>, action: ImageInlineAction) => {
        const targetCleanName = cleanSourceLayerLabel(targetEl.name);
        if (action.kind === "quick-edit") {
            if (action.instruction?.trim()) {
                setImageToolBusy("快捷改图中...");
                try {
                    await executeMediaGeneration({
                        mode: "image",
                        model: action.model,
                        prompt: `严格保留原图主体与整体质感，执行如下精准改图要求：${action.instruction.trim()}`,
                        refImageUrl: targetEl.src,
                        aspect: aspectRatioFromDimensions(targetEl.naturalWidth || targetEl.width, targetEl.naturalHeight || targetEl.height),
                        skipSelectionAutoAttach: true,
                        insertedLayerName: `${targetCleanName}_快捷改图`,
                        liveTask: { targetEl, title: "快捷改图", stageText: "AI 正在按指令重绘..." },
                    });
                } finally {
                    setImageToolBusy("");
                }
                return;
            }
            setAgentOpen(true);
            setComposerMode("agent");
            setDetachedSelectionIds((ids) => ids.filter((id) => id !== targetEl.id));
            flashNotice("已挂载选中图片，直接在左下角输入修改要求即可");
            return;
        }
        if (action.kind === "mockup") {
            if (action.mode !== "ai-scene") {
                setActiveModal("mockup");
                return;
            }
            const chosenPreset = BUILTIN_MOCKUP_PRESETS.find((p) => p.id === action.presetId) || BUILTIN_MOCKUP_PRESETS[1]!;
            const baseEl = action.baseElementId ? (page?.elements || []).find((el): el is Extract<DesignElement, { kind: "image" }> => el.id === action.baseElementId && el.kind === "image") : undefined;
            const customNote = action.customNote?.trim();
            const promptText = baseEl
                ? `商业实物样机高真实感融合：第 1 张参考图是实物载体底图，第 2 张参考图是平面设计图案/Logo。请将第 2 张图案自然透视贴合印刷到第 1 张载体的核心主视觉区，严格跟随实物表面${chosenPreset.surfaceWarp === "cylinder" ? "圆柱弧度透视" : chosenPreset.surfaceWarp === "fabric" ? "织物起伏褶皱" : "材质纹理"}与环境光影反光，保持载体背景与图案主体细节 100% 忠实不走形。${customNote ? `额外要求：${customNote}` : ""}`
                : `${chosenPreset.aiScenePrompt}${customNote ? ` 额外材质与场景定制：${customNote}。` : ""}`;
            const label = baseEl ? "自定义载体" : chosenPreset.label;
            await executeMediaGeneration({
                mode: "image",
                model: action.model,
                prompt: promptText,
                refImageUrls: baseEl ? [baseEl.src, targetEl.src] : [targetEl.src],
                aspect: "1:1",
                insertedLayerName: `AI实物_${label}_${targetCleanName}`,
                skipSelectionAutoAttach: true,
                liveTask: {
                    targetEl,
                    title: `实物效果 · ${label}`,
                    stageText: "AI 融合材质纹理与真实摄影光影...",
                },
            });
            return;
        }

        // Save snapshot to history before mutating
        if (page) {
            setObjectVersions((prev) => [
                {
                    id: createDesignId("ver"),
                    targetName: targetEl.name || "图像编辑前快照",
                    pageId: page.id,
                    createdAt: new Date().toISOString(),
                    snapshot: JSON.parse(JSON.stringify(page)) as DesignPage,
                },
                ...prev,
            ]);
        }

        try {
            if (action.kind === "flip-rotate") {
                const img = await loadHtmlImage(targetEl.src, targetEl.assetId);
                const isRot = action.op === "rot-l" || action.op === "rot-r";
                const c = globalThis.document.createElement("canvas");
                c.width = isRot ? img.naturalHeight : img.naturalWidth;
                c.height = isRot ? img.naturalWidth : img.naturalHeight;
                const ctx = c.getContext("2d")!;
                ctx.save();
                if (action.op === "flip-h") {
                    ctx.translate(c.width, 0);
                    ctx.scale(-1, 1);
                    ctx.drawImage(img, 0, 0);
                } else if (action.op === "flip-v") {
                    ctx.translate(0, c.height);
                    ctx.scale(1, -1);
                    ctx.drawImage(img, 0, 0);
                } else if (action.op === "rot-r") {
                    ctx.translate(c.width, 0);
                    ctx.rotate(Math.PI / 2);
                    ctx.drawImage(img, 0, 0);
                } else {
                    ctx.translate(0, c.height);
                    ctx.rotate(-Math.PI / 2);
                    ctx.drawImage(img, 0, 0);
                }
                ctx.restore();
                insertProcessedImageBeside(targetEl, {
                    src: c.toDataURL("image/png"),
                    naturalWidth: c.width,
                    naturalHeight: c.height,
                    width: isRot ? targetEl.height : targetEl.width,
                    height: isRot ? targetEl.width : targetEl.height,
                    nameSuffix: "旋转翻转",
                });
                flashNotice("已保留原图，并在右侧生成翻转/旋转图");
                return;
            }

            if (action.kind === "crop") {
                const img = await loadHtmlImage(targetEl.src, targetEl.assetId);
                let sx = 0;
                let sy = 0;
                let sw = img.naturalWidth;
                let sh = img.naturalHeight;
                if (action.rect) {
                    const resolved = resolveCropPixels({ width: img.naturalWidth, height: img.naturalHeight }, action.rect);
                    sx = resolved.x;
                    sy = resolved.y;
                    sw = resolved.width;
                    sh = resolved.height;
                } else {
                    const [rw, rh] = (action.aspect === "free" ? "1:1" : action.aspect).split(":").map(Number);
                    const targetRatio = (rw || 1) / (rh || 1);
                    const srcRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
                    if (srcRatio > targetRatio) sw = Math.round(sh * targetRatio);
                    else sh = Math.round(sw / targetRatio);
                    sx = Math.round((img.naturalWidth - sw) / 2);
                    sy = Math.round((img.naturalHeight - sh) / 2);
                }
                const c = globalThis.document.createElement("canvas");
                c.width = sw;
                c.height = sh;
                c.getContext("2d")!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
                const newW = Math.max(24, Math.round(targetEl.width * (sw / Math.max(1, img.naturalWidth))));
                const newH = Math.max(24, Math.round(targetEl.height * (sh / Math.max(1, img.naturalHeight))));
                insertProcessedImageBeside(targetEl, {
                    src: c.toDataURL("image/png"),
                    naturalWidth: sw,
                    naturalHeight: sh,
                    width: newW,
                    height: newH,
                    nameSuffix: `裁剪_${sw}x${sh}`,
                });
                setCropTargetId(null);
                flashNotice(`已保留原图，并在右侧生成裁剪图（${sw}×${sh}px）`);
                return;
            }

            if (action.kind === "color") {
                const img = await loadHtmlImage(targetEl.src, targetEl.assetId);
                const graded = applyColorGradeCanvas(img, action);
                insertProcessedImageBeside(targetEl, {
                    src: graded.dataUrl,
                    naturalWidth: img.naturalWidth || targetEl.naturalWidth || targetEl.width,
                    naturalHeight: img.naturalHeight || targetEl.naturalHeight || targetEl.height,
                    nameSuffix: "调色",
                });
                setColorPreviewFilter(null);
                setColorPreviewState(null);
                flashNotice("已保留原图，并在右侧生成调色结果");
                return;
            }

            if (action.kind === "vectorize") {
                const preset = action.preset ?? ((action.colors ?? 8) <= 2 ? "bw" : (action.colors ?? 8) >= 16 ? "photo" : "poster");
                const resolvedMode = action.mode ?? (effectiveImageModel ? "ai" : "vtracer");
                const chosenVecModel = action.model || effectiveImageModel;
                const isAiFlat = resolvedMode === "ai" && Boolean(chosenVecModel);
                setImageToolBusy(isAiFlat ? "AI 扁平转绘并生成 VTracer 矢量 SVG..." : "Rust VTracer 矢量路径拟合中...");
                try {
                    if (isAiFlat) {
                        let outPaths = 0;
                        const generated = await executeMediaGeneration({
                            mode: "image",
                            model: action.model,
                            prompt: "将参考图重绘为干净利落的商业扁平矢量插画（Flat Vector Art）：纯白背景（#FFFFFF），清晰锐利的几何色块与平滑闭合轮廓，去掉摄影噪点、杂乱光影微粒与细碎纹理，完整保留主体造型、特征细节与配色。",
                            refImageUrls: [targetEl.src],
                            aspect: aspectRatioFromDimensions(targetEl.naturalWidth || targetEl.width, targetEl.naturalHeight || targetEl.height),
                            skipSelectionAutoAttach: true,
                            insertedLayerName: `${targetCleanName}_SVG`,
                            liveTask: { targetEl, title: "AI 扁平转矢量", stageText: "AI 提炼扁平色块与轮廓中..." },
                            postProcessImage: async (out, updateStage) => {
                                updateStage("VTracer WASM 拟合 SVG 贝塞尔路径中...", 96);
                                const flatImg = await loadHtmlImage(out.src, out.assetId);
                                const traced = await traceImageToVectorSvgAsync(flatImg, {
                                    preset: "poster",
                                    colors: action.colors ?? 10,
                                    maxEdge: 960,
                                    stripWhiteBg: true,
                                });
                                outPaths = traced.pathCount;
                                return {
                                    src: traced.svgDataUrl,
                                    assetId: undefined,
                                    width: targetEl.naturalWidth || targetEl.width,
                                    height: targetEl.naturalHeight || targetEl.height,
                                };
                            },
                        });
                        if (generated) {
                            flashNotice(`已完成 AI 扁平转矢量 → SVG（${outPaths} 条样条路径），选中 SVG 可「按色拆线/层」或导出 .SVG`);
                        }
                    } else {
                        const img = await loadHtmlImage(targetEl.src, targetEl.assetId);
                        const traced = await traceImageToVectorSvgAsync(img, {
                            preset,
                            colors: action.colors,
                            maxEdge: 960,
                            stripWhiteBg: preset !== "photo",
                        });
                        insertProcessedImageBeside(targetEl, {
                            src: traced.svgDataUrl,
                            naturalWidth: targetEl.naturalWidth || targetEl.width,
                            naturalHeight: targetEl.naturalHeight || targetEl.height,
                            nameSuffix: preset === "lineart" ? "线稿SVG" : "SVG",
                        });
                        flashNotice(
                            preset === "lineart"
                                ? `已提取纯净矢量线稿 SVG（${traced.pathCount} 条轮廓路径），可点击「拆路径」进一步拆散线条`
                                : `已通过 VTracer WASM 生成镂空分色 SVG（${traced.pathCount} 条样条路径），选中可点击「按色拆线/层」分离线条与色块`,
                        );
                    }
                } finally {
                    setImageToolBusy("");
                }
                return;
            }

            if (action.kind === "split-svg") {
                const svgText = decodeSvgDataUrl(targetEl.src);
                if (!svgText) {
                    flashNotice("当前选中图层不是矢量 SVG，请先执行「矢量化」");
                    return;
                }
                const baseName = (targetEl.name || "SVG").replace(/_(?:SVG|线稿SVG)$/u, "");
                if (action.splitMode === "wireframe") {
                    const wire = convertSvgToWireframe(svgText);
                    if (!wire.pathCount) {
                        flashNotice("未检测到可转线框的几何路径");
                        return;
                    }
                    const wireId = store.getState().addImage({
                        src: wire.svgDataUrl,
                        naturalWidth: targetEl.naturalWidth || targetEl.width,
                        naturalHeight: targetEl.naturalHeight || targetEl.height,
                    });
                    if (wireId) {
                        store.getState().updateElement(wireId, {
                            name: `${baseName}_线框描边`,
                            x: targetEl.x + targetEl.width + 24,
                            y: targetEl.y,
                            width: targetEl.width,
                            height: targetEl.height,
                        });
                    }
                    flashNotice(`已转换纯线条轮廓线框（${wire.pathCount} 条路径）`);
                    return;
                }
                const layers = splitSvgIntoLayerSvgs(svgText, action.splitMode, 20);
                if (!layers.length) {
                    flashNotice("未检测到可分离的 SVG 路径");
                    return;
                }
                const baseX = targetEl.x + targetEl.width + 24;
                let lastLineId: string | null = null;
                let lastId: string | null = null;
                for (const layer of layers) {
                    const lid = store.getState().addImage({
                        src: layer.svgDataUrl,
                        naturalWidth: targetEl.naturalWidth || targetEl.width,
                        naturalHeight: targetEl.naturalHeight || targetEl.height,
                    });
                    if (lid) {
                        store.getState().updateElement(lid, {
                            name: `${baseName}_${layer.name}`,
                            x: baseX,
                            y: targetEl.y,
                            width: targetEl.width,
                            height: targetEl.height,
                        });
                        lastId = lid;
                        if (layer.isLineLayer) lastLineId = lid;
                    }
                }
                const focusId = lastLineId || lastId;
                if (focusId) store.getState().select(focusId);
                setRightPanel("layers");
                flashNotice(`已拆分为 ${layers.length} 个独立矢量图层（线条层与色块层已在右侧对齐叠放，可在图层栏单独显隐或拖拽分离）`);
                return;
            }

            if (action.kind === "remove-bg") {
                const tol = action.tolerance ?? 36;
                const resolvedEngine = action.engine ?? (effectiveImageModel ? "ai" : "local");
                const useAi = resolvedEngine === "ai" && Boolean(action.model || effectiveImageModel);
                setImageToolBusy(useAi ? "AI 深度发丝抠图中..." : "纯底快速抠图中...");
                try {
                    if (!useAi) {
                        const img = await loadHtmlImage(targetEl.src, targetEl.assetId);
                        const matted = extractTransparentForegroundAlpha(img, tol);
                        insertProcessedImageBeside(targetEl, {
                            src: matted.pngDataUrl,
                            naturalWidth: matted.width,
                            naturalHeight: matted.height,
                            nameSuffix: "去背",
                        });
                        flashNotice(`已保留原图，并在右侧生成纯底透明抠图（容差 ${tol}）`);
                    } else {
                        const postAlpha = async (out: { src: string; assetId?: string; width?: number; height?: number }, updateStage: (t: string, p?: number) => void) => {
                            try {
                                updateStage("正在提取透明 Alpha 边缘与发丝蒙版...", 96);
                                const outImg = await loadHtmlImage(out.src, out.assetId);
                                const matted = extractTransparentForegroundAlpha(outImg, 32);
                                if (matted.alreadyTransparent) return { src: out.src, assetId: out.assetId, width: matted.width, height: matted.height };
                                return { src: matted.pngDataUrl, assetId: undefined, width: matted.width, height: matted.height };
                            } catch {
                                return out;
                            }
                        };
                        await executeMediaGeneration({
                            mode: "image",
                            model: action.model,
                            prompt: "严格保留原图主体外观、色彩与发丝级边缘细节，彻底去除所有背景元素，输出干净透明背景前景主体。",
                            refImageUrls: [targetEl.src],
                            insertedLayerName: `${targetCleanName}_去背`,
                            skipSelectionAutoAttach: true,
                            configOverridesExtra: { transparentBackground: "true" },
                            liveTask: { targetEl, title: "AI 发丝深度抠图", stageText: "AI 识别主体边界与发丝细节..." },
                            postProcessImage: postAlpha,
                        });
                    }
                } finally {
                    setImageToolBusy("");
                }
                return;
            }

            if (action.kind === "split-layers") {
                if (action.engine === "studio") {
                    sendHandoff(
                        "layers",
                        [
                            {
                                kind: "image",
                                name: targetEl.name || "画布图层",
                                url: resolveResourceUrl(targetEl.src, targetEl.src),
                                storageKey: extractArtResourceStorageKey(targetEl.src, targetEl.assetId),
                                width: targetEl.naturalWidth || targetEl.width,
                                height: targetEl.naturalHeight || targetEl.height,
                            },
                        ],
                        "art",
                    );
                    navigate("/plugins/design/layers");
                    return;
                }
                const splitEngine = action.engine ?? (effectiveImageModel ? "ai" : "local");
                const useAiSplit = splitEngine === "ai" && Boolean(action.model || effectiveImageModel);
                const splitMode = action.mode ?? "auto";
                setImageToolBusy(useAiSplit ? (splitMode === "custom" ? "AI 自定义拆层准备中..." : "AI 自动识别拆层中...") : "本地快速拆层中...");
                try {
                    const img = await loadHtmlImage(targetEl.src, targetEl.assetId);
                    if (!useAiSplit) {
                        const layers = await splitForegroundBackgroundCanvas(img);
                        insertProcessedImageBeside(targetEl, {
                            src: layers.backgroundDataUrl,
                            naturalWidth: layers.width,
                            naturalHeight: layers.height,
                            nameSuffix: "背景底图层",
                        });
                        insertProcessedImageBeside(targetEl, {
                            src: layers.foregroundDataUrl,
                            naturalWidth: layers.width,
                            naturalHeight: layers.height,
                            nameSuffix: "前景透明层",
                        });
                        setRightPanel("layers");
                        flashNotice("已保留原图，并在右侧拆分为「背景底图层」与「前景透明层」");
                    } else {
                        let plannerText = "";
                        if (splitMode === "auto" && action.count !== "2") {
                            const visionPlanner = generation.models.text.find((m) => (modelCapabilityConfigFor(generation.config, m).text?.references.maxImages || 0) >= 1);
                            if (visionPlanner) {
                                try {
                                    setImageToolBusy("AI 视觉识图规划拆层结构...");
                                    const planCountDesc = !action.count || action.count === "auto" ? "3 到 5 个最核心的独立视觉图层" : `恰好 ${action.count} 个独立图层`;
                                    const includeBg = action.includeBackground ?? true;
                                    const refKey = extractArtResourceStorageKey(targetEl.src, targetEl.assetId);
                                    const planRes = await generation.run({
                                        mode: "text",
                                        model: visionPlanner,
                                        prompt: `请分析参考画面结构，将其拆分为 ${planCountDesc}。只返回合法 JSON（不要 markdown 说明）：{"layers":[{"name":"简短图层名","role":"background或subject","prompt":"精确提取该层或修补背景的完整提示词"}]}。${includeBg ? "第 1 项必须为 role=background（移除所有前景并自然补全背景）；其余" : "所有"}项均为 role=subject（严格只保留该具体元素，其余全部背景和物体换成纯净纯白 #FFFFFF 以便抠图）。各层目标互不重叠，保留原坐标比例。${action.note ? `用户补充要求：${action.note}` : ""}`,
                                        referenceImages: [
                                            {
                                                id: targetEl.assetId || targetEl.id,
                                                name: targetEl.name || "拆层分析原图",
                                                type: "image/png",
                                                dataUrl: refKey ? "" : targetEl.src,
                                                storageKey: refKey,
                                            },
                                        ],
                                        metadata: { stage: "art-auto-split-plan", projectId: documentId },
                                    });
                                    plannerText = (planRes as { text?: string }).text || "";
                                } catch {
                                    plannerText = "";
                                }
                            }
                        }

                        const layerSpecs = buildLayerSplitPlan({
                            mode: splitMode,
                            count: action.count,
                            targets: action.targets,
                            includeBackground: action.includeBackground,
                            note: action.note,
                            plannerText,
                        });
                        const layerAspect = aspectRatioFromDimensions(img.naturalWidth || targetEl.width, img.naturalHeight || targetEl.height);
                        for (let idx = 0; idx < layerSpecs.length; idx++) {
                            const spec = layerSpecs[idx]!;
                            setImageToolBusy(`拆层 ${idx + 1}/${layerSpecs.length} · ${spec.name}...`);
                            await executeMediaGeneration({
                                mode: "image",
                                model: action.model,
                                prompt: spec.prompt,
                                refImageUrls: [targetEl.src],
                                aspect: layerAspect,
                                skipSelectionAutoAttach: true,
                                insertedLayerName: `拆层_${spec.name}_${targetCleanName}`,
                                configOverridesExtra: { transparentBackground: spec.background === "transparent" ? "true" : "false" },
                                liveTask: {
                                    targetEl,
                                    title: `拆层 ${idx + 1}/${layerSpecs.length} · ${spec.name}`,
                                    stageText: spec.background === "opaque" ? "AI 修补移除对象后的纯净底图..." : `AI 正在提取「${spec.name}」并抠除透明背景...`,
                                    offsetIndex: 0,
                                },
                                postProcessImage:
                                    spec.background === "transparent"
                                        ? async (out, updateStage) => {
                                              updateStage(`正在提取「${spec.name}」Alpha 透明通道...`, 96);
                                              const fgImg = await loadHtmlImage(out.src, out.assetId);
                                              const matted = extractTransparentForegroundAlpha(fgImg, 28);
                                              return matted.alreadyTransparent ? out : { src: matted.pngDataUrl, width: matted.width, height: matted.height };
                                          }
                                        : undefined,
                            });
                        }
                        setRightPanel("layers");
                        flashNotice(`已按「${splitMode === "custom" ? "自定义拆分" : "自动拆分"}」生成 ${layerSpecs.length} 个独立图层：${layerSpecs.map((s) => s.name).join(" / ")}`);
                    }
                } finally {
                    setImageToolBusy("");
                }
                return;
            }

            // AI In-place image enhancement & spatial edits
            setImageToolBusy("处理中...");
            if (action.kind === "gif") {
                const gifMode = action.mode ?? (effectiveImageModel ? "ai-gif" : effectiveVideoModel ? "video" : "gif-pulse");
                if (gifMode === "gif-pulse" || gifMode === "gif-shimmer" || gifMode === "gif-pan") {
                    const img = await loadHtmlImage(targetEl.src, targetEl.assetId);
                    const preset = gifMode === "gif-shimmer" ? "shimmer" : gifMode === "gif-pan" ? "pan" : "pulse";
                    const animated = encodeAnimatedGifFromImage(img, preset);
                    insertProcessedImageBeside(targetEl, {
                        src: animated.gifDataUrl,
                        naturalWidth: targetEl.width,
                        naturalHeight: targetEl.height,
                        nameSuffix: "GIF动图",
                    });
                    flashNotice("已保留原图，并在右侧生成本地循环动态 .GIF 图层");
                } else if (gifMode === "video") {
                    await executeMediaGeneration({
                        mode: "video",
                        model: action.model,
                        prompt: action.prompt?.trim() || "让画面主体产生自然流畅的微动态呼吸与光影流动效果，循环动图质感",
                        refImageUrls: [targetEl.src],
                        aspect: aspectRatioFromDimensions(targetEl.naturalWidth || targetEl.width, targetEl.naturalHeight || targetEl.height),
                        skipSelectionAutoAttach: true,
                        duration: "5",
                        liveTask: { targetEl, title: "AI 5s 动态视频", stageText: "视频模型正在渲染动态帧..." },
                    });
                } else {
                    const chosenGifModel = action.model || effectiveImageModel || generation.models.image[0] || "";
                    if (!chosenGifModel) {
                        throw new Error("未配置可用的图片模型，请切换为「本地极速动效」或先在设置中配置 Image 模型");
                    }
                    const origImg = await loadHtmlImage(targetEl.src, targetEl.assetId);
                    const imgCaps = modelCapabilityConfigFor(generation.config, chosenGifModel).image;
                    const outFmtField = imgCaps?.parameters?.find((p) => p.name === "outputFormat" && p.enabled !== false);
                    const acceptsGifParam = Boolean(outFmtField && (!outFmtField.values?.length || outFmtField.values.includes("gif")));
                    const baseParams = parseImageParameters(generation.config.imageParameters);
                    const gifConfigOverrides: Record<string, string> = acceptsGifParam ? { imageParameters: JSON.stringify({ ...baseParams, outputFormat: "gif" }) } : {};
                    const motionDesc = action.prompt?.trim() || (action.motionPreset ? `${action.motionPreset}，主体产生自然流畅的表情/姿态与光影循环动态` : "主角自然眨眼微动与光影流转的无缝循环动图");
                    let returnedNativeGif = false;
                    await executeMediaGeneration({
                        mode: "image",
                        model: chosenGifModel,
                        prompt: `基于参考图创作无缝循环动态 GIF 动图：严格保持原画构图、主体造型、文字排版与色彩风格 100% 一致，输出轮廓清晰干净的逐帧循环动态，避免画面重影或边缘拖影：${motionDesc}`,
                        refImageUrls: [targetEl.src],
                        aspect: aspectRatioFromDimensions(origImg.naturalWidth || targetEl.width, origImg.naturalHeight || targetEl.height),
                        insertedLayerName: `${targetCleanName}_GIF动图`,
                        skipSelectionAutoAttach: true,
                        configOverridesExtra: gifConfigOverrides,
                        liveTask: { targetEl, title: "AI Image · GIF 动图", stageText: "Image 模型正在生成动态帧 / .GIF..." },
                        postProcessImage: async (out, updateStage) => {
                            let isNativeGif = out.src.startsWith("data:image/gif");
                            if (!isNativeGif) {
                                try {
                                    const sk = extractArtResourceStorageKey(out.src, out.assetId);
                                    const blob = sk ? await getResourceBlob(sk, { purpose: "browser-process" }) : await fetch(resolveResourceUrl(out.src, out.src)).then((r) => (r.ok ? r.blob() : null));
                                    if (blob) {
                                        if (blob.type === "image/gif") {
                                            isNativeGif = true;
                                        } else {
                                            const head = new Uint8Array(await blob.slice(0, 6).arrayBuffer());
                                            isNativeGif = hasGifMagicHeader(head);
                                        }
                                    }
                                } catch {
                                    isNativeGif = false;
                                }
                            }
                            if (isNativeGif) {
                                returnedNativeGif = true;
                                return out;
                            }
                            updateStage("Image 模型已生成动作关键帧，正在合成循环 GIF89a 动图...", 97);
                            const keyframeImg = await loadHtmlImage(out.src, out.assetId);
                            const animated = encodeAnimatedGifFromKeyframePair(origImg, keyframeImg, "pulse");
                            return {
                                src: animated.gifDataUrl,
                                assetId: undefined,
                                width: animated.width,
                                height: animated.height,
                            };
                        },
                    });
                    flashNotice(returnedNativeGif ? "AI Image 模型已直接生成循环动态 .GIF 图层" : "已结合 AI Image 关键帧与原图生成循环动态 .GIF 图层");
                }
            } else if (action.kind === "upscale") {
                const img = await loadHtmlImage(targetEl.src, targetEl.assetId);
                const scale = action.scale ?? 2;
                const upEngine = action.engine ?? (effectiveImageModel ? "ai" : "local");
                const chosenImgModel = action.model || effectiveImageModel || generation.models.image[0] || "";
                if (upEngine !== "ai" || !chosenImgModel) {
                    const up = upscaleImageCanvas(img, scale);
                    insertProcessedImageBeside(targetEl, {
                        src: up.dataUrl,
                        naturalWidth: up.width,
                        naturalHeight: up.height,
                        nameSuffix: `超清${scale}x`,
                    });
                    flashNotice(`已保留原图，并在右侧生成 ${scale}x 高清超分图（${up.width}×${up.height}）`);
                } else {
                    const targetSize = { width: Math.min(4096, img.naturalWidth * scale), height: Math.min(4096, img.naturalHeight * scale) };
                    const enhCfg = chosenImgModel ? enhanceImageConfig(generation.config, chosenImgModel, targetSize) : {};
                    await executeMediaGeneration({
                        mode: "image",
                        model: chosenImgModel,
                        prompt: `严格保持原图构图、人物五官、文字内容与色彩 100% 一致，超分辨率 ${scale}x 放大，智能重建高频材质细节、清晰边缘纹理并去除模糊噪点。`,
                        refImageUrls: [targetEl.src],
                        aspect: aspectRatioFromDimensions(img.naturalWidth, img.naturalHeight),
                        insertedLayerName: `${targetCleanName}_超清${scale}x`,
                        skipSelectionAutoAttach: true,
                        configOverridesExtra: enhCfg as Record<string, string>,
                        liveTask: { targetEl, title: `AI 超清重绘 ${scale}x`, stageText: `正在重建 ${scale}x 高频纹理细节...` },
                    });
                }
            } else if (action.kind === "outpaint") {
                const img = await loadHtmlImage(targetEl.src, targetEl.assetId);
                const outGuide = renderOutpaintGuideCanvas(img, action.aspect, action.anchor ?? "center");
                const outpaintPrompt =
                    outGuide.backdropMode === "solid"
                        ? `严格扩图至 ${action.aspect} 画幅：完整保持居中原画的主体造型、轮廓、文字与颜色 100% 不变。向外延展的所有空白区必须严格填充与原图完全一致的纯净纯色背景（${outGuide.solidHex}），严禁生成任何渐变、暗角、阴影、云雾、纹理、桌面或额外景物元素，边缘必须保持绝对干净纯色。`
                        : outGuide.backdropMode === "transparent"
                          ? `严格扩图至 ${action.aspect} 画幅：完整保持原画主体造型与细节 100% 不变，仅在四周做干净留白并保持纯净透明/纯白隔离背景，不要生成任何阴影、渐变或多余背景纹理。`
                          : `基于参考图（已预设好 ${action.aspect} 画幅），完整保持居中原画的主体造型、文字与画面内容不变，自然平滑延展周边环境场景、材质与柔和光照过渡，铺满整张 ${action.aspect} 画面，不要在顶部或四周产生暗灰模糊条纹或黑边。`;
                await executeMediaGeneration({
                    mode: "image",
                    model: action.model,
                    prompt: outpaintPrompt,
                    refImageUrls: [outGuide.guideDataUrl],
                    aspect: action.aspect,
                    insertedLayerName: `AI扩图_${action.aspect}_${targetCleanName}`,
                    skipSelectionAutoAttach: true,
                    configOverridesExtra: outGuide.backdropMode === "transparent" ? { transparentBackground: "true" } : undefined,
                    liveTask: { targetEl, title: `扩图改比例 · ${action.aspect}`, stageText: outGuide.backdropMode === "solid" ? "保持纯色洁净画布延展中..." : "AI 延展周边画面与光影..." },
                });
            } else {
                const promptMap: Record<string, string> = {
                    erase: `保持画面其余部分完全不变，智能无痕消除并自然修补背景材质：${action.kind === "erase" ? action.instruction : ""}`,
                    "multi-angle": `保持原图同一主体、材质与服装特征完全一致，切换摄影机机位重新拍摄「${action.kind === "multi-angle" ? action.angle : "侧面"}」视角。`,
                    "edit-text": `仅修改图片中的文字内容：必须将图中原本显示的文字${action.kind === "edit-text" && action.fromText ? `「${action.fromText}」` : ""}彻底擦除并重绘替换为新文字「${action.kind === "edit-text" ? action.toText : ""}」，保持原文字的粗体排版、字体风格、配色与黑色外描边完全一致，绝不可保留旧文字${action.kind === "edit-text" && action.fromText ? `「${action.fromText}」` : ""}，画面其余部分 100% 不变。`,
                    "move-subject": `保持主体外观一致，按要求调整主体在画面中的位置并自然补全原位置背景：${action.kind === "move-subject" ? action.instruction : ""}`,
                };
                const titleMap: Record<string, string> = {
                    erase: "AI 智能消除",
                    "multi-angle": `多角度 · ${action.kind === "multi-angle" ? action.angle : ""}`,
                    "edit-text": "AI 改文字",
                    "move-subject": "AI 移动位置",
                };
                await executeMediaGeneration({
                    mode: "image",
                    model: "model" in action ? action.model : undefined,
                    prompt: promptMap[action.kind] || "优化图像细节",
                    refImageUrls: [targetEl.src],
                    insertedLayerName: `${targetCleanName}_${titleMap[action.kind] || "生成图"}`,
                    skipSelectionAutoAttach: true,
                    liveTask: { targetEl, title: titleMap[action.kind] || "AI 图像处理" },
                });
            }
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "图片处理未完成");
        } finally {
            setImageToolBusy("");
        }
    };

    // Submit Touch Edit (精准编辑打点局部重绘：第一张传入干净原图，第二张传入编号坐标标注图，并保留原图在右侧生成结果图)
    const handleSubmitTouchEdit = async (modelOverride?: string) => {
        if (!touchEditTargetId || !page) return;
        const targetEl = page.elements.find((e): e is Extract<DesignElement, { kind: "image" }> => e.id === touchEditTargetId && e.kind === "image");
        if (!targetEl) return;
        const validPins = touchPins.filter((p) => p.instruction.trim().length > 0);
        if (validPins.length === 0) {
            flashNotice("请先在标记点输入修改说明");
            return;
        }
        setObjectVersions((prev) => [
            {
                id: createDesignId("ver"),
                targetName: `${targetEl.name || "精准编辑"} 前快照`,
                pageId: page.id,
                createdAt: new Date().toISOString(),
                snapshot: JSON.parse(JSON.stringify(page)) as DesignPage,
            },
            ...prev,
        ]);
        setImageToolBusy("精准局部重绘中...");
        try {
            const img = await loadHtmlImage(targetEl.src, targetEl.assetId);
            const cleanCanvas = globalThis.document.createElement("canvas");
            cleanCanvas.width = img.naturalWidth;
            cleanCanvas.height = img.naturalHeight;
            cleanCanvas.getContext("2d")!.drawImage(img, 0, 0);
            const cleanDataUrl = cleanCanvas.toDataURL("image/png");

            const c = globalThis.document.createElement("canvas");
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            const ctx = c.getContext("2d")!;
            ctx.drawImage(img, 0, 0);
            const r = Math.max(16, Math.round(Math.min(c.width, c.height) * 0.028));
            for (const pin of validPins) {
                const px = (pin.xPct / 100) * c.width;
                const py = (pin.yPct / 100) * c.height;
                ctx.beginPath();
                ctx.arc(px, py, r, 0, Math.PI * 2);
                ctx.fillStyle = "#4f46e5";
                ctx.fill();
                ctx.lineWidth = 3;
                ctx.strokeStyle = "#ffffff";
                ctx.stroke();
                ctx.fillStyle = "#ffffff";
                ctx.font = `bold ${r}px sans-serif`;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText(String(pin.index), px, py);
            }
            const annotatedUrl = c.toDataURL("image/png");
            const instructionsText = validPins.map((p) => `标记点 #${p.index}（坐标 ${p.xPct}%, ${p.yPct}%）：${p.instruction.trim()}`).join("；");
            setTouchEditTargetId(null);
            setTouchPins([]);
            await executeMediaGeneration({
                mode: "image",
                model: modelOverride,
                prompt: `图片精准局部编辑。第一张参考图是干净原图；第二张参考图上的蓝色数字圆点仅作位置指示。请以第一张原图为基础严格保持未标记区域不变，仅针对标注位置执行如下修改（最终成图绝不可出现蓝色圆圈或数字）：${instructionsText}`,
                refImageUrls: [cleanDataUrl, annotatedUrl],
                aspect: aspectRatioFromDimensions(img.naturalWidth, img.naturalHeight),
                insertedLayerName: `AI精准编辑_${cleanSourceLayerLabel(targetEl.name)}`,
                skipSelectionAutoAttach: true,
                liveTask: { targetEl, title: `精准编辑 (${validPins.length} 处)`, stageText: "AI 正在重绘指定标注区域..." },
            });
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "精准编辑提交失败");
        } finally {
            setImageToolBusy("");
        }
    };

    // Submit Interactive Paint-Brush Erase Mask (智能涂抹消除：保留原图，在右侧生成消除修补结果)
    const handleSubmitEraseMask = async (strokes: MaskStroke[], note: string, displayW: number, displayH: number, engine: "local" | "ai" = "ai", modelOverride?: string) => {
        if (!eraseTargetId || !page) return;
        const targetEl = page.elements.find((e): e is Extract<DesignElement, { kind: "image" }> => e.id === eraseTargetId && e.kind === "image");
        if (!targetEl) return;
        const useAi = engine === "ai" && Boolean(modelOverride || effectiveImageModel);
        setObjectVersions((prev) => [
            {
                id: createDesignId("ver"),
                targetName: `${targetEl.name || "涂抹消除"} 前快照`,
                pageId: page.id,
                createdAt: new Date().toISOString(),
                snapshot: JSON.parse(JSON.stringify(page)) as DesignPage,
            },
            ...prev,
        ]);
        setImageToolBusy(useAi ? "AI 语义消除修补中..." : "区域智能消除修补中...");
        try {
            const img = await loadHtmlImage(targetEl.src, targetEl.assetId);
            if (!useAi) {
                const inpainted = inpaintMaskRegionCanvas(img, strokes, displayW, displayH);
                insertProcessedImageBeside(targetEl, {
                    src: inpainted.dataUrl,
                    naturalWidth: img.naturalWidth || targetEl.naturalWidth || targetEl.width,
                    naturalHeight: img.naturalHeight || targetEl.naturalHeight || targetEl.height,
                    nameSuffix: "消除修补",
                });
                setEraseTargetId(null);
                flashNotice("已保留原图，并在右侧生成选区无痕消除图");
                return;
            }
            const { cleanDataUrl, maskedGuideDataUrl } = renderEraseMaskGuide(img, strokes, displayW, displayH);
            setEraseTargetId(null);
            await executeMediaGeneration({
                mode: "image",
                model: modelOverride,
                prompt: `图片局部无痕消除。第一张参考图是原始干净图片；第二张参考图上红色半透明笔触涂抹的区域是需要消除的位置${note ? `（消除目标：${note}）` : ""}。请彻底移除红色涂抹覆盖的物体并自然连续地修补原有背景材质与光影，未涂抹区域必须 100% 保持原样，禁止保留红色笔触。`,
                refImageUrls: [cleanDataUrl, maskedGuideDataUrl],
                aspect: aspectRatioFromDimensions(img.naturalWidth, img.naturalHeight),
                insertedLayerName: `AI消除_${cleanSourceLayerLabel(targetEl.name)}`,
                skipSelectionAutoAttach: true,
                liveTask: { targetEl, title: "AI 语义消除", stageText: "正在清除涂抹区域并补全背景..." },
            });
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "涂抹消除提交失败");
        } finally {
            setImageToolBusy("");
        }
    };

    // Extract last frame from selected canvas video & spawn continuation generator node
    const handleExtendVideoElement = async (videoEl: Extract<DesignElement, { kind: "video" }>) => {
        setImageToolBusy("正在提取视频尾帧...");
        try {
            const src = resolveResourceUrl(videoEl.src, videoEl.src);
            const { frames } = await captureVideoFrames(src, [999_999_999]);
            const last = frames[0];
            let frameUrl = "";
            if (last?.blob) {
                frameUrl = await new Promise<string>((resolve) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
                    reader.readAsDataURL(last.blob);
                });
            }
            spawnGeneratorNode("video", "严格延续最后一帧画面的主体动作、构图透视与环境光影，自然流畅延长视频镜头", frameUrl);
            flashNotice(frameUrl ? "已提取当前视频最后一帧，点击生成即可续写延长视频" : "已打开视频延长节点");
        } catch (cause) {
            spawnGeneratorNode("video", "延续当前视频风格与动作趋势，生成下一段连续视频画面");
            flashNotice(cause instanceof Error ? `尾帧提取受限（${cause.message}），已创建视频续写节点` : "已创建视频续写节点");
        } finally {
            setImageToolBusy("");
        }
    };

    // Context Menu & Keyboard 17 Actions (复制/剪切/粘贴/副本/层级/编组/解组/自动整理/合并图层/显隐/锁定/导出/删除)
    const handleCanvasCommand = async (cmd: string) => {
        setContextMenu(null);
        if (!page) return;
        const selIds = store.getState().selectedIds;
        const selEls = page.elements.filter((e) => selIds.includes(e.id));

        switch (cmd) {
            case "copy":
                if (selEls.length) {
                    setClipboardBuffer(selEls.map((e) => ({ ...e })));
                    flashNotice(`已复制 ${selEls.length} 个对象`);
                }
                break;
            case "cut":
                if (selEls.length) {
                    setClipboardBuffer(selEls.map((e) => ({ ...e })));
                    store.getState().removeSelected();
                    flashNotice("已剪切所选对象");
                }
                break;
            case "paste":
                await handlePasteFromClipboard();
                break;
            case "duplicate":
                store.getState().duplicateSelected();
                break;
            case "bring-forward":
                for (const el of selEls) store.getState().updateElement(el.id, { zIndex: el.zIndex + 1 });
                break;
            case "send-backward":
                for (const el of selEls) store.getState().updateElement(el.id, { zIndex: Math.max(0, el.zIndex - 1) });
                break;
            case "bring-front": {
                const maxZ = Math.max(1, ...page.elements.map((e) => e.zIndex));
                for (const el of selEls) store.getState().updateElement(el.id, { zIndex: maxZ + 1 });
                break;
            }
            case "send-back":
                for (const el of selEls) store.getState().updateElement(el.id, { zIndex: 0 });
                break;
            case "group": {
                if (selEls.length < 1) break;
                const gid = createDesignId("grp");
                for (const el of selEls) store.getState().updateElement(el.id, { name: `[编组] ${el.name || "图层"}`, groupId: gid } as Partial<DesignElement>);
                flashNotice(`已将 ${selEls.length} 个对象创建编组`);
                break;
            }
            case "ungroup":
                for (const el of selEls) {
                    store.getState().updateElement(el.id, { name: (el.name || "").replace(/^\[编组\]\s*/, ""), groupId: undefined } as Partial<DesignElement>);
                }
                flashNotice("已解除编组");
                break;
            case "auto-arrange": {
                const ordered = [...page.elements].sort((a, b) => Math.round(a.y / 80) - Math.round(b.y / 80) || a.x - b.x);
                const cols = Math.max(1, Math.ceil(Math.sqrt(ordered.length)));
                const colGap = 44;
                const rowGap = 84;
                let curX = 60;
                let curY = 60;
                let rowH = 0;
                ordered.forEach((el, idx) => {
                    if (idx > 0 && idx % cols === 0) {
                        curX = 60;
                        curY += rowH + rowGap;
                        rowH = 0;
                    }
                    store.getState().updateElement(el.id, { x: curX, y: curY });
                    curX += el.width + colGap;
                    rowH = Math.max(rowH, el.height);
                });
                window.requestAnimationFrame(() => {
                    fitStageToPage();
                });
                flashNotice("已自动整理画布并居中适配视野");
                break;
            }
            case "merge-layers": {
                const targets = selEls.length >= 2 ? selEls : page.elements;
                if (targets.length < 2) {
                    flashNotice("请至少选择 2 个图层进行合并");
                    return;
                }
                const minX = Math.min(...targets.map((e) => e.x));
                const minY = Math.min(...targets.map((e) => e.y));
                const maxX = Math.max(...targets.map((e) => e.x + e.width));
                const maxY = Math.max(...targets.map((e) => e.y + e.height));
                const tempPage: DesignPage = {
                    id: "merge",
                    name: "合并图层",
                    width: Math.max(64, maxX - minX),
                    height: Math.max(64, maxY - minY),
                    background: "transparent",
                    elements: targets.map((e) => ({ ...e, x: e.x - minX, y: e.y - minY })),
                };
                const blob = await renderDesignPage(tempPage, 1, "image/png", []);
                const dataUrl = await new Promise<string>((res) => {
                    const r = new FileReader();
                    r.onload = () => res(String(r.result));
                    r.readAsDataURL(blob);
                });
                store.getState().setState({ selectedIds: targets.map((t) => t.id) });
                store.getState().removeSelected();
                store.getState().addImage({ src: dataUrl, naturalWidth: tempPage.width, naturalHeight: tempPage.height });
                flashNotice("已合并所选图层");
                break;
            }
            case "toggle-visible":
                for (const el of selEls) {
                    const hidden = Boolean((el as DesignElement & { hidden?: boolean }).hidden);
                    store.getState().updateElement(el.id, { hidden: !hidden } as Partial<DesignElement>);
                }
                break;
            case "toggle-lock":
                for (const el of selEls) store.getState().updateElement(el.id, { locked: !el.locked });
                break;
            case "export-png":
                await handleExportAction("png");
                break;
            case "export-jpeg":
                await handleExportAction("jpeg");
                break;
            case "export-webp":
                await exportDesignPage(page, document?.title || "Untitled", 2, "image/webp", doodlesRef.current);
                flashNotice("已导出 WEBP");
                break;
            case "export-svg":
                if (selEls[0]?.kind === "image") await handleRunImageInlineAction(selEls[0], { kind: "vectorize" });
                break;
            case "export-psd":
                await exportCanvasLayersToPsd(selEls.length >= 2 ? selEls : page.elements, safeArtExportName(document?.title || "Untitled"));
                break;
            case "delete":
                store.getState().removeSelected();
                break;
            default:
                break;
        }
    };

    // Keyboard shortcuts (V, H, C, B, A, S, Cmd+Z/Shift+Z/C/X/V/D/G/E, ], [, Shift+1, Shift+A, Delete)
    useEffect(() => {
        const down = (event: KeyboardEvent) => {
            const isEditing = event.target instanceof HTMLElement && Boolean(event.target.closest("input, textarea, select, [contenteditable=true]"));
            if (isEditing || event.altKey) return;
            if (event.code === "Space") {
                spaceDown.current = true;
                event.preventDefault();
                return;
            }
            const mod = event.metaKey || event.ctrlKey;
            const k = event.key.toLowerCase();
            if (mod && k === "z") {
                event.preventDefault();
                if (event.shiftKey) store.getState().redo();
                else store.getState().undo();
                return;
            }
            if (mod && k === "d") {
                event.preventDefault();
                store.getState().duplicateSelected();
                return;
            }
            if (mod && k === "g") {
                event.preventDefault();
                void handleCanvasCommand(event.shiftKey ? "ungroup" : "group");
                return;
            }
            if (mod && k === "e") {
                event.preventDefault();
                void handleCanvasCommand("merge-layers");
                return;
            }
            if (mod && (event.key === "=" || event.key === "+")) {
                event.preventDefault();
                store.getState().zoomBy(1.15);
                return;
            }
            if (mod && event.key === "-") {
                event.preventDefault();
                store.getState().zoomBy(0.85);
                return;
            }
            if (event.shiftKey && event.key === "1") {
                event.preventDefault();
                fitStageToPage();
                return;
            }
            if (event.shiftKey && k === "a") {
                event.preventDefault();
                void handleCanvasCommand("auto-arrange");
                return;
            }
            if (!mod && event.key === "]") {
                event.preventDefault();
                void handleCanvasCommand("bring-front");
                return;
            }
            if (!mod && event.key === "[") {
                event.preventDefault();
                void handleCanvasCommand("send-back");
                return;
            }
            if (!mod && k === "a") {
                event.preventDefault();
                spawnGeneratorNode("image");
                return;
            }
            if (!mod && k === "s") {
                event.preventDefault();
                spawnGeneratorNode("video");
                return;
            }
            if (event.key === "Delete" || event.key === "Backspace") {
                if (store.getState().selectedIds.length) {
                    event.preventDefault();
                    store.getState().removeSelected();
                }
                return;
            }
            if (!mod) {
                const map: Record<string, ArtCanvasTool> = { v: "select", h: "pan", c: "comment", b: "draw" };
                const next = map[k];
                if (next) {
                    event.preventDefault();
                    setActiveTool(next);
                }
            }
        };
        const up = (event: KeyboardEvent) => {
            if (event.code === "Space") spaceDown.current = false;
        };
        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        return () => {
            window.removeEventListener("keydown", down);
            window.removeEventListener("keyup", up);
        };
    });

    const handleComposerSubmit = () => {
        if (composerMode === "agent" || composerMode === "agent-plus") {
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
            count: composerCount,
            duration: durationMatch?.[1] || "5",
            refImageUrl: composerRefImage || undefined,
            tailImageUrl: composerMode === "video" ? composerTailImage || undefined : undefined,
        });
    };

    // Web Speech API Voice Input (Lovart 2.0 empty composer voice button!)
    const toggleVoiceInput = () => {
        const SpeechRec = (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition || (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
        if (!SpeechRec) {
            flashNotice("当前浏览器环境不支持本地语音识别，请直接键入设计需求");
            return;
        }
        if (voiceListening) {
            setVoiceListening(false);
            return;
        }
        try {
            const rec = new SpeechRec();
            rec.lang = "zh-CN";
            rec.interimResults = false;
            setVoiceListening(true);
            rec.onresult = (ev: any) => {
                const transcript = ev.results?.[0]?.[0]?.transcript || "";
                if (transcript) setAssistantText((prev) => `${prev}${transcript}`);
                setVoiceListening(false);
            };
            rec.onerror = () => setVoiceListening(false);
            rec.onend = () => setVoiceListening(false);
            rec.start();
            flashNotice("正在聆听你的设计想法...");
        } catch {
            setVoiceListening(false);
        }
    };

    const handleAddArtboard = (width: number, height: number) => {
        store.getState().addPage({ name: `页面 ${(document?.pages.length ?? 0) + 1}`, width, height, background: "transparent" });
        setHasVisibleArtboard(true);
        flashNotice(`已新建页面 (${width} × ${height})`);
    };

    const createProject = async () => {
        try {
            const doc = createDesignDocument("Untitled", "1:1");
            doc.pages[0] = { ...doc.pages[0]!, name: "页面 1", width: 1024, height: 1024, background: "transparent" };
            doc.metadata = { subModule: "art", comments: [], doodles: [] };
            const result = await createRemoteDesignDocument({ title: "Untitled", description: ART_DESCRIPTION, coverUrl: "", pageCount: 1, doc });
            creationAgent.reset();
            setActiveAgentSessionId("");
            setReferences([]);
            setGeneratorNodes([]);
            monaShell?.closeGlobalView();
            emitDesignDocumentsChanged();
            navigate(`/art/canvas/${result.id}`);
            flashNotice("已新建项目");
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "新建工程未完成");
        }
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
            if (isOpenDocument) {
                creationAgent.reset();
                navigate("/art", { replace: true });
            } else deletingIdRef.current = "";
        } catch (cause) {
            deletingIdRef.current = "";
            setError(cause instanceof Error ? cause.message : "删除工程失败");
        } finally {
            setDeletingProject(false);
        }
    };

    const exportCanvasLayersToPsd = async (rawElements: ReadonlyArray<DesignElement>, fileNameBase: string) => {
        const candidates = rawElements.filter((el): el is Extract<DesignElement, { kind: "image" | "text" }> => el.kind === "image" || el.kind === "text");
        if (!candidates.length) {
            flashNotice("当前没有可导出为 .PSD 的图像或文字图层");
            return;
        }
        setExportingPsd(true);
        try {
            const ordered = [...candidates].sort((a, b) => a.zIndex - b.zIndex);
            const stackAligned = shouldStackSplitLayersForPsd(ordered);
            const hasSplitBgLayer = ordered.some((el) => /_(?:背景底图|纯净背景底图)$/u.test(el.name || ""));

            if (stackAligned) {
                const imgEls = ordered.filter((el): el is Extract<DesignElement, { kind: "image" }> => el.kind === "image");
                const loadedImgs = await Promise.all(imgEls.map((el) => loadHtmlImage(el.src, el.assetId)));
                const refImg = loadedImgs[0]!;
                const baseNatW = Math.max(1, refImg.naturalWidth || Math.round(imgEls[0]!.width));
                const baseNatH = Math.max(1, refImg.naturalHeight || Math.round(imgEls[0]!.height));
                const scale = Math.min(1, 2048 / Math.max(baseNatW, baseNatH));
                const docW = Math.max(1, Math.round(baseNatW * scale));
                const docH = Math.max(1, Math.round(baseNatH * scale));

                const psdLayers: PsdLayerInput[] = imgEls.map((el, idx) => {
                    const c = globalThis.document.createElement("canvas");
                    c.width = docW;
                    c.height = docH;
                    const ctx = c.getContext("2d", { willReadFrequently: true })!;
                    ctx.drawImage(loadedImgs[idx]!, 0, 0, docW, docH);
                    const imgData = ctx.getImageData(0, 0, docW, docH);
                    const elName = el.name || `图层 ${idx + 1}`;
                    const isSplitPlate = /_(?:背景底图|纯净背景底图)$/u.test(elName) || /_/.test(elName);
                    const hideOriginalRef = selectedIds.length < 2 && hasSplitBgLayer && !isSplitPlate;
                    return {
                        name: hideOriginalRef ? `${elName} (原图参考)` : elName,
                        left: 0,
                        top: 0,
                        opacity: el.opacity ?? 1,
                        hidden: Boolean((el as DesignElement & { hidden?: boolean }).hidden) || hideOriginalRef,
                        imageData: { width: docW, height: docH, data: imgData.data },
                    };
                });
                psdLayers.sort((a, b) => {
                    const rank = (l: PsdLayerInput) => {
                        if (l.hidden && l.name.includes("原图参考")) return 0;
                        if (/(?:背景底图|纯净背景底图)/u.test(l.name)) return 1;
                        return 2;
                    };
                    return rank(a) - rank(b);
                });

                const psdBlob = encodeLayersToPsdBlob({ width: docW, height: docH, layers: psdLayers });
                downloadBlob(psdBlob, `${fileNameBase}.psd`);
                flashNotice(`已对齐 ${psdLayers.length} 个图层并导出 Photoshop .PSD 文件（${docW}×${docH}px）`);
                return;
            }

            const minX = Math.min(...ordered.map((el) => el.x));
            const minY = Math.min(...ordered.map((el) => el.y));
            const maxX = Math.max(...ordered.map((el) => el.x + el.width));
            const maxY = Math.max(...ordered.map((el) => el.y + el.height));
            const rawW = Math.max(1, Math.ceil(maxX - minX));
            const rawH = Math.max(1, Math.ceil(maxY - minY));
            const scale = Math.min(2, 2048 / Math.max(rawW, rawH));
            const docW = Math.max(1, Math.round(rawW * scale));
            const docH = Math.max(1, Math.round(rawH * scale));

            const psdLayers: PsdLayerInput[] = [];
            for (let idx = 0; idx < ordered.length; idx++) {
                const el = ordered[idx]!;
                const lw = Math.max(1, Math.round(el.width * scale));
                const lh = Math.max(1, Math.round(el.height * scale));
                const left = Math.round((el.x - minX) * scale);
                const top = Math.round((el.y - minY) * scale);
                const c = globalThis.document.createElement("canvas");
                c.width = lw;
                c.height = lh;
                const ctx = c.getContext("2d", { willReadFrequently: true })!;
                if (el.kind === "image") {
                    const img = await loadHtmlImage(el.src, el.assetId);
                    ctx.drawImage(img, 0, 0, lw, lh);
                } else {
                    const pxSize = Math.max(10, Math.round((el.fontSize || 28) * scale));
                    ctx.font = `${el.fontWeight >= 600 ? "bold " : ""}${pxSize}px "${el.fontFamily || "PingFang SC"}", sans-serif`;
                    ctx.fillStyle = el.color || "#ffffff";
                    ctx.textBaseline = "top";
                    ctx.textAlign = el.align === "center" ? "center" : el.align === "right" ? "right" : "left";
                    const textX = el.align === "center" ? lw / 2 : el.align === "right" ? lw : 0;
                    const lines = (el.text || "").split(/\r?\n/);
                    lines.forEach((line, lineIdx) => ctx.fillText(line, textX, lineIdx * pxSize * 1.28));
                }
                const imgData = ctx.getImageData(0, 0, lw, lh);
                psdLayers.push({
                    name: el.name || (el.kind === "text" ? el.text.slice(0, 24) || `文字 ${idx + 1}` : `图层 ${idx + 1}`),
                    left,
                    top,
                    opacity: el.opacity ?? 1,
                    hidden: Boolean((el as DesignElement & { hidden?: boolean }).hidden),
                    imageData: { width: lw, height: lh, data: imgData.data },
                });
            }

            const psdBlob = encodeLayersToPsdBlob({ width: docW, height: docH, layers: psdLayers });
            downloadBlob(psdBlob, `${fileNameBase}.psd`);
            flashNotice(`已导出包含 ${psdLayers.length} 个独立图层的 Photoshop .PSD 文件`);
        } catch (cause) {
            setError(cause instanceof Error ? `PSD 导出未完成：${cause.message}` : "PSD 导出未完成");
        } finally {
            setExportingPsd(false);
        }
    };

    const handleExportAction = async (action: string) => {
        setShareMenuOpen(false);
        if (!document || !page) return;
        const safeName = safeArtExportName(document.title || "Untitled");
        try {
            if (action === "png") {
                await exportDesignPage(page, document.title || "Untitled", 2, "image/png", doodlesRef.current);
                flashNotice("已导出 PNG");
            } else if (action === "jpeg") {
                await exportDesignPage(page, document.title || "Untitled", 2, "image/jpeg", doodlesRef.current);
                flashNotice("已导出 JPEG");
            } else if (action === "batch") {
                const entries: Record<string, Uint8Array> = {};
                for (const [idx, item] of document.pages.entries()) {
                    const blob = await renderDesignPage(item, 2, "image/png", doodlesRef.current);
                    entries[`${safeName}-${idx + 1}.png`] = new Uint8Array(await blob.arrayBuffer());
                }
                downloadBlob(new Blob([zipSync(entries)], { type: "application/zip" }), `${safeName}-批量导出.zip`);
                flashNotice(`已批量导出 ${document.pages.length} 个页面`);
            } else if (action === "workspace") {
                const payload = JSON.stringify({ ...document, metadata: { ...document.metadata, comments: commentsRef.current, doodles: doodlesRef.current, speakerNotes: speakerNotesByPage, webLayout } }, null, 2);
                downloadBlob(new Blob([payload], { type: "application/json" }), `${safeName}.yingce-art.json`);
                flashNotice("已导出工程文件");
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
                        return `<section class="board"><h2>${p.name}</h2><img src="${dataUrl}" width="${p.width}" height="${p.height}" alt="${p.name}" /></section>`;
                    }),
                );
                const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title><style>body{margin:0;background:#111113;color:#f4f4f6;font-family:system-ui,sans-serif;padding:32px;display:grid;gap:32px;justify-items:center}.board img{max-width:100%;height:auto;border-radius:10px}</style></head><body>${slidesHtml.join("")}</body></html>`;
                downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), `${safeName}.html`);
                flashNotice("已导出 HTML 网站");
            } else if (action === "pptx-all" || action === "pptx-editable") {
                const entries: Record<string, Uint8Array> = {};
                for (const [idx, item] of document.pages.entries()) {
                    const blob = await renderDesignPage(item, 2, "image/png", doodlesRef.current);
                    entries[`slide-${idx + 1}.png`] = new Uint8Array(await blob.arrayBuffer());
                }
                downloadBlob(new Blob([zipSync(entries)], { type: "application/zip" }), `${safeName}-PPTX演示包.zip`);
                flashNotice("已导出 PPTX 演示包");
            } else if (action === "psd") {
                const exportEls = selected.length >= 2 ? selected : page.elements;
                await exportCanvasLayersToPsd(exportEls, safeName);
            } else if (action === "to-assets") {
                const blob = await renderDesignPage(page, 2, "image/png", doodlesRef.current);
                const uploaded = await uploadResourceFile(blob, "image", { fileName: `${safeName}.png`, width: page.width * 2, height: page.height * 2 });
                const storageKey = resourceStorageKey(uploaded.id);
                const url = resourceFileUrl(uploaded.id);
                useAssetStore.getState().addAsset({
                    kind: "image",
                    title: document.title || "Untitled",
                    coverUrl: url,
                    tags: ["创意画板"],
                    source: "design-studio",
                    status: "draft",
                    metadata: { source: "art", documentId },
                    data: { dataUrl: url, storageKey, width: uploaded.width || page.width * 2, height: uploaded.height || page.height * 2, bytes: uploaded.size, mimeType: uploaded.mimeType || "image/png" },
                });
                flashNotice("已保存到影策资产中心");
            }
        } catch (cause) {
            setError(cause instanceof Error ? `导出未完成：${cause.message}` : "导出未完成");
        }
    };

    const handleFileAction = (action: string) => {
        switch (action) {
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
            case "object-versions":
                setRightPanel("layers");
                break;
            case "mockup":
                setActiveModal("mockup");
                break;
            case "font-gen":
                spawnGeneratorNode("font");
                break;
            case "studio-3d":
                setActiveModal("studio-3d");
                break;
            case "font-library":
                setActiveModal("font-library");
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

    const handleCopyObjects = () => {
        if (!selected.length) return;
        setClipboardBuffer(selected.map((el) => ({ ...el })));
        flashNotice(`已复制 ${selected.length} 个对象`);
    };

    const handlePasteObjects = () => {
        if (!clipboardBuffer.length) return;
        setHasVisibleArtboard(true);
        store.getState().pasteElements(clipboardBuffer);
    };

    const handleCopyToClipboard = async () => {
        if (!selected.length) return;
        const payload: ArtClipboardPayload = { source: "yingce-design-art", elements: selected };
        try {
            await navigator.clipboard.writeText(JSON.stringify(payload));
        } catch {
            // ignore
        }
        setClipboardBuffer(selected.map((el) => ({ ...el })));
        flashNotice("已复制对象");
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
            // fallback
        }
        handlePasteObjects();
    };

    const handleDeleteSelectedOrArtboard = () => {
        if (selected.length) store.getState().removeSelected();
    };

    const handoffCurrentImage = async (target: "enhance" | "layers" | "suite/color" | "tv", element?: Extract<DesignElement, { kind: "image" }>) => {
        const img = element || page?.elements.find((e): e is Extract<DesignElement, { kind: "image" }> => e.kind === "image");
        if (img) {
            sendHandoff(target, [{ kind: "image", id: img.assetId || img.id, storageKey: img.assetId ? resourceStorageKey(img.assetId) : undefined, url: img.src, width: img.naturalWidth, height: img.naturalHeight }], "art");
        }
        navigate(`/plugins/design/${target}`);
    };

    const toggleDrawerTab = (next: ArtDrawerTab) => {
        if (drawerOpen && drawerTab === next) setDrawerOpen(false);
        else {
            setDrawerTab(next);
            setDrawerOpen(true);
        }
    };

    const decideApproval = async (decision: "approve" | "reject") => {
        if (!pendingApproval || !pendingApproval.runId || approvalSubmitting) return;
        setApprovalSubmitting(true);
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
                if (target) {
                    store.getState().updateElement(target.id, {
                        x: item.x ?? target.x,
                        y: item.y ?? target.y,
                        width: item.width ?? target.width,
                        height: item.height ?? target.height,
                    } as Partial<DesignElement>);
                }
            } else if (item.kind === "text" && item.text) {
                store.getState().addText({ text: item.text, x: item.x, y: item.y, width: item.width, height: item.height, fontSize: item.fontSize, color: item.color, align: item.align });
            }
        }
        setLayoutOptions([]);
    };

    const activeTitle = document?.title || "Untitled";
    const allPages = document?.pages ?? [];
    const displayName = user?.displayName || user?.username || "创作者";
    const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/art/canvas/${documentId || store.getState().remoteId || "draft"}` : "";
    const activeTasksCount = generatedTasks.filter((t) => t.status === "running" || t.status === "queued").length;

    // Auto-attached selection chips in Agent composer (1:1 33_imported_image_on_canvas.png)
    const attachedCanvasSelection = useMemo(() => selected.filter((el) => !detachedSelectionIds.includes(el.id)), [selected, detachedSelectionIds]);

    const primarySelected = selected.length === 1 ? selected[0]! : null;
    const touchTargetEl = touchEditTargetId && page ? page.elements.find((e) => e.id === touchEditTargetId) || null : null;
    const eraseTargetEl = eraseTargetId && page ? page.elements.find((e) => e.id === eraseTargetId) || null : null;
    const cropTargetEl = cropTargetId && page ? page.elements.find((e): e is Extract<DesignElement, { kind: "image" }> => e.id === cropTargetId && e.kind === "image") || null : null;

    const renderLogoMenuDropdown = () =>
        logoMenuOpen ? (
            <div className="lovart-logo-dropdown" role="menu" aria-label="创意画板主菜单" onClick={(e) => e.stopPropagation()}>
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        navigate("/art");
                    }}
                >
                    <span>主页</span>
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        navigate("/art/projects");
                    }}
                >
                    <span>项目库</span>
                </button>
                <div className="art-popover-divider" />
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        void createProject();
                    }}
                >
                    <span>新建项目</span>
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        const cur = projectList.find((p) => p.id === documentId);
                        if (cur) void removeProject(cur);
                        else navigate("/art");
                    }}
                >
                    <span>删除当前项目</span>
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        setRightPanel("layers");
                    }}
                >
                    <span>画布历史</span>
                </button>
                <div className="art-popover-divider" />
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        fileRef.current?.click();
                    }}
                >
                    <span>导入图片</span>
                </button>
                <div className="art-popover-divider" />
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        store.getState().undo();
                    }}
                >
                    <span>撤销</span>
                    <kbd>⌘Z</kbd>
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        store.getState().redo();
                    }}
                >
                    <span>重做</span>
                    <kbd>⌘⇧Z</kbd>
                </button>
                <button
                    type="button"
                    disabled={!selected.length}
                    onClick={() => {
                        setLogoMenuOpen(false);
                        store.getState().duplicateSelected();
                    }}
                >
                    <span>复制对象</span>
                    <kbd>⌘D</kbd>
                </button>
                <div className="art-popover-divider" />
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        fitStageToPage();
                    }}
                >
                    <span>显示画布所有元素</span>
                    <kbd>⇧1</kbd>
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        store.getState().zoomBy(1.2);
                    }}
                >
                    <span>放大</span>
                    <kbd>⌘+</kbd>
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        store.getState().zoomBy(0.8);
                    }}
                >
                    <span>缩小</span>
                    <kbd>⌘-</kbd>
                </button>
                <div className="art-popover-divider" />
                <button
                    type="button"
                    onClick={() => {
                        setLogoMenuOpen(false);
                        window.dispatchEvent(new Event("design-studio:toggle-host-sidebar"));
                    }}
                >
                    <span>展开/收起影策导航</span>
                </button>
            </div>
        ) : null;

    const renderComposerModeSwitcher = (isAgentMode: boolean) => (
        <div className="relative shrink-0 art-popover-anchor">
            <button
                type="button"
                aria-label="切换 Agent / 图像 / 视频模式"
                title="切换 Agent / 图像 / 视频模式"
                onClick={(e) => {
                    e.stopPropagation();
                    setComposerModeMenuOpen((v) => !v);
                }}
                className={
                    isAgentMode
                        ? "inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[var(--art-border)] bg-[var(--art-card-bg)] px-2 text-[11.5px] font-medium text-[var(--art-ink)] hover:bg-[var(--art-card-hover)]"
                        : "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-[var(--art-border)] bg-[var(--art-card-bg)] px-2.5 text-xs font-medium text-[var(--art-ink)] hover:bg-[var(--art-card-hover)]"
                }
            >
                {composerMode === "image" ? <ImagePlus size={13} /> : composerMode === "video" ? <Film size={13} /> : <Bot className="size-3 text-sky-400" />}
                <span>{composerMode === "agent-plus" ? "Plus" : composerMode === "image" ? "图像" : composerMode === "video" ? "视频" : "Agent"}</span>
                <ChevronDown size={isAgentMode ? 12 : 12} className="opacity-65" />
            </button>
            {composerModeMenuOpen ? (
                <div
                    className="art-popover-menu art-popover-up"
                    role="menu"
                    aria-label="切换创作模式"
                    style={{
                        position: "absolute",
                        top: "auto",
                        left: 0,
                        bottom: "calc(100% + 8px)",
                        width: 224,
                        zIndex: 1310,
                        padding: 6,
                        borderRadius: 14,
                        background: "var(--art-popover-bg)",
                        border: "1px solid var(--art-border-strong)",
                        boxShadow: "var(--art-shadow)",
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    {(
                        [
                            { id: "agent", label: "Agent", desc: "", icon: Bot },
                            { id: "agent-plus", label: "Agent Plus", desc: "包含 Agent 全部能力，并支持 PPT、网页等", icon: Sparkles },
                            { id: "image", label: "图像", desc: "", icon: ImagePlus },
                            { id: "video", label: "视频", desc: "", icon: Film },
                        ] as const
                    ).map((m, idx) => {
                        const Icon = m.icon;
                        const active = composerMode === m.id;
                        return (
                            <div key={m.id}>
                                {idx === 2 ? <div className="art-popover-divider" style={{ margin: "4px 0" }} /> : null}
                                <button
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={active}
                                    onClick={() => {
                                        setComposerMode(m.id);
                                        setComposerModeMenuOpen(false);
                                    }}
                                    style={{
                                        width: "100%",
                                        display: "flex",
                                        alignItems: m.desc ? "flex-start" : "center",
                                        gap: 9,
                                        padding: m.desc ? "8px 10px" : "7px 10px",
                                        borderRadius: 9,
                                        border: 0,
                                        background: active ? "var(--art-pill-active-bg)" : "transparent",
                                        color: "var(--art-ink)",
                                        textAlign: "left",
                                        cursor: "pointer",
                                    }}
                                >
                                    <Icon size={15} style={{ marginTop: m.desc ? 2 : 0, flexShrink: 0, opacity: 0.88 }} />
                                    <span style={{ flex: 1, minWidth: 0 }}>
                                        <span style={{ display: "block", fontSize: 13, fontWeight: active ? 600 : 500 }}>{m.label}</span>
                                        {m.desc ? <span style={{ display: "block", fontSize: 11, color: "var(--art-muted)", lineHeight: 1.35, marginTop: 2 }}>{m.desc}</span> : null}
                                    </span>
                                    {active ? <Check size={14} style={{ marginTop: m.desc ? 2 : 0, flexShrink: 0 }} /> : null}
                                </button>
                            </div>
                        );
                    })}
                </div>
            ) : null}
        </div>
    );

    return (
        <div className="art-studio-root is-lovart2" data-testid="lovart-canvas-editor">
            {/* Hidden file inputs */}
            <input ref={fileRef} type="file" accept="image/*,video/*,audio/*,.pdf" multiple hidden onChange={onFile} />
            <input ref={pdfFileRef} type="file" accept=".pdf" hidden onChange={onPdfUpload} />
            <input ref={composerRefInput} type="file" accept="image/*" hidden onChange={onComposerRefFile} />
            <input ref={composerTailInput} type="file" accept="image/*" hidden onChange={onComposerTailFile} />
            <input ref={genNodeRefInput} type="file" accept="image/*" hidden onChange={onGenNodeRefFile} />
            <input ref={genNodeTailInput} type="file" accept="image/*" hidden onChange={onGenNodeTailFile} />

            {/* ================= LEFT ZONE: BUILT-IN YINGCE AGENT PANEL ================= */}
            {agentOpen ? (
                <section
                    className={`art-agent-col canvas-agent-panel is-docked flex min-w-0 flex-col overflow-hidden ${agentMaximized ? "is-maximized" : ""}`}
                    style={
                        {
                            "--agent-surface-base": agentTheme.node.panel,
                            "--agent-ink": agentTheme.node.text,
                            "--agent-accent": agentTheme.accent.primary,
                            "--agent-shadow-color": agentTheme.spatial.shadow,
                        } as CSSProperties & Record<`--${string}`, string>
                    }
                    aria-label="小影创意助手"
                    data-popover-anchor-container
                    data-canvas-no-zoom
                    data-canvas-wheel-scroll
                    onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverComposer(true);
                    }}
                    onDragLeave={() => setDragOverComposer(false)}
                    onDrop={(e) => {
                        e.preventDefault();
                        setDragOverComposer(false);
                        const files = Array.from(e.dataTransfer.files || []);
                        if (files.length) void handleAddComposerFiles(files);
                    }}
                >
                    {dragOverComposer ? (
                        <div className="agent-drop-overlay" aria-hidden="true">
                            <ImagePlus className="size-5" />
                            <span>松开以添加参考图片给小影</span>
                        </div>
                    ) : null}

                    {/* Native Yingce Agent Header + Creative Board Project Switcher */}
                    <header className="agent-panel-header art-agent-header flex shrink-0 items-center gap-2">
                        <div className="art-agent-title-wrap" style={{ position: "relative" }}>
                            <button
                                type="button"
                                className="lovart-canvas-logo-btn"
                                aria-label="打开创意画板菜单"
                                aria-expanded={logoMenuOpen}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setLogoMenuOpen((v) => !v);
                                }}
                            >
                                <LovartCircleMark size={24} />
                            </button>
                            {renderLogoMenuDropdown()}

                            <input className="art-agent-title-input" aria-label="工程名称" value={activeTitle} onChange={(e) => store.getState().setTitle(e.target.value)} />
                            <span className="lovart-cloud-status" title={saveInFlight ? "正在同步云端..." : dirty ? "待自动保存" : "云端已同步"}>
                                <Cloud size={13} style={{ opacity: saveInFlight ? 1 : 0.45 }} />
                            </span>
                        </div>

                        <span className="agent-panel-status" role="status">
                            <span
                                className="agent-panel-status-dot"
                                style={{
                                    color: activeQuestion || creationAgent.conversation?.agentApproval ? "var(--status-warning)" : creationAgent.running || creationAgent.submitting ? agentTheme.accent.primary : "var(--status-success)",
                                }}
                                data-live={creationAgent.running || creationAgent.submitting ? "" : undefined}
                                aria-hidden="true"
                            />
                            {activeQuestion ? "待确认" : creationAgent.conversation?.agentApproval ? "待审批" : creationAgent.running || creationAgent.submitting ? "运行中" : "就绪"}
                        </span>

                        <div className="agent-header-actions flex items-center gap-0.5" style={{ color: agentTheme.node.muted }}>
                            <Button
                                type="text"
                                shape="circle"
                                size="small"
                                icon={<MessageSquarePlus className="size-4" />}
                                aria-label="新建对话"
                                title="新建对话"
                                onClick={() => {
                                    setActiveAgentSessionId("");
                                    setAssistantLog([]);
                                    setLayoutOptions([]);
                                    setPendingApproval(null);
                                    setAgentView("chat");
                                    creationAgent.reset();
                                    xiaoying.stop();
                                }}
                            />
                            <Button type="text" shape="circle" size="small" icon={<History className="size-4" />} aria-label="历史对话" title="切换历史对话" onClick={() => setAgentView((v) => (v === "history" ? "chat" : "history"))} />
                            <Dropdown
                                trigger={["click"]}
                                placement="bottomRight"
                                menu={{
                                    items: [
                                        {
                                            key: "media-models",
                                            icon: <SlidersHorizontal className="size-3.5" />,
                                            label: "生图 / 视频模型偏好",
                                            onClick: () => setComposerCubeOpen((v) => !v),
                                        },
                                        {
                                            key: "output-mode",
                                            icon: <Sparkles className="size-3.5" />,
                                            label: creationAgent.outputPreference === "concise" ? "切换为详细方案输出" : "切换为简洁回复输出",
                                            onClick: () => creationAgent.setOutputPreference(creationAgent.outputPreference === "concise" ? "detailed" : "concise"),
                                        },
                                        {
                                            key: "memory-center",
                                            icon: <Bot className="size-3.5" />,
                                            label: "小影审美与记忆中心",
                                            onClick: () => navigate("/art/xiaoying"),
                                        },
                                        { type: "divider" },
                                        {
                                            key: "maximize",
                                            icon: agentMaximized ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />,
                                            label: agentMaximized ? "还原对话面板宽度" : "最大化对话面板",
                                            onClick: () => setAgentMaximized((v) => !v),
                                        },
                                    ],
                                }}
                            >
                                <Button type="text" shape="circle" size="small" icon={<Ellipsis className="size-4" />} aria-label="更多设置" title="更多设置" />
                            </Dropdown>
                            <Button
                                type="text"
                                shape="circle"
                                size="small"
                                icon={<PanelRightClose className="size-4" />}
                                aria-label="收起对话区"
                                title="收起对话区"
                                onClick={() => {
                                    setAgentMaximized(false);
                                    setAgentOpen(false);
                                }}
                            />
                        </div>
                    </header>

                    {agentView === "history" ? (
                        <div className="canvas-agent-history-root flex min-h-0 flex-1 flex-col">
                            <div className="flex items-center justify-between px-4 py-3">
                                <div className="flex items-center gap-2">
                                    <h3 className="canvas-agent-history-heading">历史对话</h3>
                                    <span className="canvas-agent-history-count">{agentSessions.length}</span>
                                </div>
                                <Button size="small" type="text" onClick={() => setAgentView("chat")}>
                                    返回当前对话
                                </Button>
                            </div>
                            <div className="canvas-agent-history-scroll thin-scrollbar flex-1 overflow-y-auto">
                                {agentSessions.length ? (
                                    <div className="canvas-agent-history-group">
                                        <ul>
                                            {agentSessions.map((s) => (
                                                <li key={s.id} className="canvas-agent-history-item" data-current={s.id === activeAgentSessionId ? "" : undefined}>
                                                    <button
                                                        type="button"
                                                        className="canvas-agent-history-open border-0"
                                                        onClick={() => {
                                                            setAgentView("chat");
                                                            void restoreAgentSession(s.id);
                                                        }}
                                                    >
                                                        <span className="canvas-agent-history-headline">
                                                            <span className="canvas-agent-history-title">{s.title || "未命名对话"}</span>
                                                            {s.id === activeAgentSessionId ? <span className="canvas-agent-history-current">当前</span> : null}
                                                        </span>
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                ) : (
                                    <p className="px-4 py-8 text-center text-xs opacity-50">暂无历史对话记录</p>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className={`flex min-h-0 flex-1 flex-col${activeQuestion ? " overflow-y-auto overscroll-contain" : ""}`}>
                            {/* Proactive 画布巡检 card when enabled in 小影中心 */}
                            {artMemStore.capabilities.canvasInspect && !inspectDismissed && (page?.elements.length ?? 0) >= 2 ? (
                                <div className="lovart-inspect-banner">
                                    <span>小影画布巡检：检测到 {page?.elements.length} 个图层，可检查版式留白与对齐层级</span>
                                    <div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setInspectDismissed(true);
                                                void runAssistant("请对当前画布执行版式巡检：检查视觉重心、留白呼吸感、文字对比度与对齐关系，并给出优化方案。");
                                            }}
                                        >
                                            巡检
                                        </button>
                                        <button type="button" onClick={() => setInspectDismissed(true)} aria-label="关闭巡检提示">
                                            <X size={12} />
                                        </button>
                                    </div>
                                </div>
                            ) : null}

                            {pendingApproval ? (
                                <div className="art-approval-box" role="status" aria-label="小影操作审批">
                                    <strong>小影请求执行确认</strong>
                                    <p>{pendingApproval.value.reason || pendingApproval.value.preview?.description || "请确认是否继续执行此步骤。"}</p>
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

                            {/* Native Yingce Agent Conversation Frame */}
                            <div className="agent-conversation-frame">
                                <div className="agent-conversation thin-scrollbar min-h-0 flex-1 overflow-y-auto">
                                    <DesignXiaoyingThread
                                        conversation={creationAgent.conversation}
                                        theme={agentTheme}
                                        references={canvasMentionReferences}
                                        outputPreference={creationAgent.outputPreference}
                                        hideDockedBars
                                        submitting={creationAgent.running || creationAgent.submitting}
                                        approvalSubmitting={creationAgent.approvalSubmitting}
                                        approvalReason={creationAgent.approvalReason}
                                        onApprovalReasonChange={creationAgent.setApprovalReason}
                                        onApprove={(settings) => void creationAgent.decideApproval("approve", settings)}
                                        onReject={() => void creationAgent.decideApproval("reject")}
                                        onFocusNode={focusCanvasNode}
                                        onWithdrawInterjection={(msgId) => void creationAgent.withdrawInterjection(msgId)}
                                        withdrawingInterjectionId={creationAgent.withdrawingInterjectionId}
                                        onRequeueInterjection={(_msgId, mode, text) => {
                                            if (mode === "edit") {
                                                setAssistantText(text);
                                            } else {
                                                setQueuedPrompts((prev) => [...prev, { id: createDesignId("q"), text }]);
                                            }
                                        }}
                                        onRetryFailedPrompt={(failedPrompt, meta) => void runAssistant(failedPrompt, undefined, meta?.attachments, meta?.failedRunId ? { retryFailedRunId: meta.failedRunId } : undefined)}
                                        onAnswerQuestion={(answer) => void runAssistant(answer)}
                                        onInsertMedia={insertXiaoyingMedia}
                                        onHandoffMedia={(target, item) => {
                                            sendHandoff(target, [{ id: item.id, kind: item.kind, url: item.url, storageKey: item.storageKey }], "art");
                                            navigate(target === "art" ? "/art/canvas" : `/plugins/design/${target}`);
                                        }}
                                        emptySlot={
                                            <AgentWelcome
                                                appearance={agentAppearance}
                                                nodeCount={page?.elements.length ?? 0}
                                                installedSkillCount={skills.length}
                                                onChooseSkill={() => setAgentSkillsModalOpen(true)}
                                                onDraftPrompt={(draft) => setAssistantText((cur) => (cur.trim() ? `${cur}\n\n${draft}` : draft))}
                                            />
                                        }
                                    />
                                    {layoutOptions.length ? (
                                        <div className="art-chat-messages px-3 pb-3">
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
                            </div>

                            {/* Docked Plan Bar & Question Bar — 1:1 Built-in Yingce CanvasCloudAgentPanel Layout */}
                            {activePlanItems.length > 0 ? (
                                <AgentPlanBar
                                    items={activePlanItems}
                                    theme={agentTheme}
                                    minimized={agentPlanMinimized}
                                    terminal={!creationAgent.running && !creationAgent.submitting && !activeQuestion}
                                    waitingUser={Boolean(activeQuestion)}
                                    onToggle={() => setAgentPlanMinimized((v) => !v)}
                                />
                            ) : null}

                            {activeQuestion ? (
                                <AgentQuestionBar
                                    question={activeQuestion}
                                    theme={agentTheme}
                                    disabled={creationAgent.running || creationAgent.submitting || creationAgent.approvalSubmitting}
                                    onAnswer={(answer) => void runAssistant(answer)}
                                    onRecordDecision={(record) => {
                                        setHasVisibleArtboard(true);
                                        store.getState().addText({
                                            text: `${record.title}\n\n${record.markdown}`,
                                            x: 48,
                                            y: 48,
                                            width: 460,
                                            fontSize: 16,
                                            color: "#f4f4f5",
                                        });
                                        return undefined;
                                    }}
                                />
                            ) : null}

                            {creationAgent.error || xiaoying.error ? (
                                <div className="mx-3 mb-2 rounded-xl border border-status-error/30 bg-status-error/10 px-3 py-2 text-xs leading-5 text-status-error" role="alert">
                                    {creationAgent.error || xiaoying.error}
                                </div>
                            ) : null}

                            {composerMode === "agent" || composerMode === "agent-plus" ? (
                                /* 100% Built-in Yingce AgentChatComposer + Real-time Interjection & Queue + Image/Video Model Picker */
                                <AgentChatComposer
                                    prompt={assistantText}
                                    attachments={composerAttachments}
                                    sending={creationAgent.submitting}
                                    running={creationAgent.running || xiaoying.busy}
                                    submitMode={creationAgent.running ? "queue" : "send"}
                                    placeholder={creationAgent.running ? "正在运行：Enter 排队下一轮，⌘+Enter 或点「插话」立即补充…" : "说说你的创作想法，@ 引用节点，/ 或 、 引用技能"}
                                    theme={agentTheme}
                                    onPromptChange={setAssistantText}
                                    onSubmit={({ alternate }) => {
                                        const trimmed = assistantText.trim();
                                        if (creationAgent.running && trimmed) {
                                            setAssistantText("");
                                            if (alternate) {
                                                void creationAgent.interjectMessage(trimmed);
                                            } else {
                                                setQueuedPrompts((prev) => [...prev, { id: createDesignId("q"), text: trimmed }]);
                                            }
                                            return;
                                        }
                                        void runAssistant();
                                    }}
                                    onEscape={() => {
                                        if (creationAgent.running) creationAgent.stop();
                                    }}
                                    tray={
                                        queuedPrompts.length > 0 ? (
                                            <div className="px-3 py-2 text-xs" style={{ borderBottom: "1px solid var(--art-border)" }}>
                                                <div className="mb-1.5 flex items-center justify-between text-[11px] opacity-65">
                                                    <span>已排队 {queuedPrompts.length} 条 · 本轮结束后自动发送</span>
                                                    <button type="button" className="border-0 bg-transparent p-0 text-[11px] text-[var(--art-muted)] hover:text-[var(--art-ink)]" onClick={() => setQueuedPrompts([])}>
                                                        清空
                                                    </button>
                                                </div>
                                                <div className="space-y-1">
                                                    {queuedPrompts.map((q, idx) => (
                                                        <div key={q.id} className="flex items-center gap-2 rounded-lg bg-[var(--art-card-bg)] px-2.5 py-1.5">
                                                            <span className="opacity-50">{idx + 1}.</span>
                                                            <span className="min-w-0 flex-1 truncate">{q.text}</span>
                                                            {creationAgent.running ? (
                                                                <button
                                                                    type="button"
                                                                    className="shrink-0 rounded-md bg-[var(--control-selected-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--control-selected-fg)] hover:bg-[var(--control-selected-hover-bg)]"
                                                                    onClick={() => {
                                                                        setQueuedPrompts((prev) => prev.filter((item) => item.id !== q.id));
                                                                        void creationAgent.interjectMessage(q.text);
                                                                    }}
                                                                >
                                                                    ⚡ 立即插话
                                                                </button>
                                                            ) : null}
                                                            <button
                                                                type="button"
                                                                className="shrink-0 border-0 bg-transparent p-0.5 text-[var(--art-muted)] hover:text-[var(--art-ink)]"
                                                                aria-label="移除排队消息"
                                                                onClick={() => setQueuedPrompts((prev) => prev.filter((item) => item.id !== q.id))}
                                                            >
                                                                <X size={12} />
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : null
                                    }
                                    onStop={
                                        creationAgent.running || xiaoying.busy
                                            ? () => {
                                                  creationAgent.stop();
                                                  xiaoying.stop();
                                              }
                                            : undefined
                                    }
                                    onAddFiles={handleAddComposerFiles}
                                    onRemoveAttachment={(id) => setComposerAttachments((prev) => prev.filter((item) => item.id !== id))}
                                    addMenu={{
                                        onPickAssets: () => {
                                            if (context?.openAssetPicker) context.openAssetPicker();
                                            else setStandaloneAssetPickerOpen(true);
                                        },
                                        selectionCount: selected.length,
                                        onReferenceSelection: () => {
                                            setSelectionExcluded(false);
                                            const tokens = selected.map((el) => `@[node:${el.id}]`).join(" ");
                                            if (tokens) setAssistantText((cur) => (cur.trim() ? `${cur.trimEnd()} ${tokens} ` : `${tokens} `));
                                        },
                                    }}
                                    canvasSelection={{
                                        count: selected.length,
                                        excluded: selectionExcluded,
                                        onToggle: () => setSelectionExcluded((v) => !v),
                                    }}
                                    contextBar={
                                        <div className="art-agent-model-controls">
                                            <div className="art-agent-text-model-row">
                                                <span className="art-agent-text-model-label">文本模型</span>
                                                <ModelPicker
                                                    config={xiaoying.config}
                                                    value={effectiveAgentModel}
                                                    capability="text"
                                                    onChange={handleAgentModelChange}
                                                    variant="creation"
                                                    compactTriggerLabel
                                                    className="art-agent-text-model-trigger"
                                                    popoverClassName="agent-model-picker-popover"
                                                    showSelectedPrice={false}
                                                    showOptionPrices
                                                    placeholder="选择文本模型"
                                                />
                                            </div>
                                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                                                <div className="relative shrink-0 art-popover-anchor">
                                                    <button
                                                        type="button"
                                                        aria-label="选择生图与视频模型"
                                                        title={`切换生图/视频默认模型（当前图像：${effectiveImageModel ? designModelOptionLabel(generation.config, effectiveImageModel) : "自动"}）`}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setComposerCubeOpen((v) => !v);
                                                        }}
                                                        className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] transition ${composerCubeOpen ? "border-[var(--art-border-strong)] bg-[var(--art-pill-active-bg)] text-[var(--art-ink)]" : "border-[var(--art-border)] bg-[var(--art-card-bg)] text-[var(--art-muted)] hover:bg-[var(--art-card-hover)] hover:text-[var(--art-ink)]"}`}
                                                    >
                                                        <Box className="size-3" />
                                                        <span>{effectiveImageModel ? `生图: ${designModelOptionLabel(generation.config, effectiveImageModel)}` : "生图/视频模型"}</span>
                                                    </button>
                                                    {composerCubeOpen ? (
                                                        <ArtModelPrefsPopover
                                                            config={generation.config}
                                                            imageModels={generation.models.image}
                                                            videoModels={generation.models.video}
                                                            selectedImageModel={effectiveImageModel}
                                                            selectedVideoModel={effectiveVideoModel}
                                                            onSelectImageModel={handleImageModelChange}
                                                            onSelectVideoModel={handleVideoModelChange}
                                                        />
                                                    ) : null}
                                                </div>
                                                {creationAgent.running && assistantText.trim() ? (
                                                    <button
                                                        type="button"
                                                        title="直接插话到当前正在运行的轮次（⌘+Enter）"
                                                        onClick={() => {
                                                            const t = assistantText.trim();
                                                            if (!t) return;
                                                            setAssistantText("");
                                                            void creationAgent.interjectMessage(t);
                                                        }}
                                                        className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-status-warning/35 bg-status-warning/15 px-2.5 text-[11px] font-semibold text-status-warning hover:bg-status-warning/25"
                                                    >
                                                        <Zap className="size-3" />
                                                        <span>直接插话 (⌘↵)</span>
                                                    </button>
                                                ) : null}
                                            </div>
                                        </div>
                                    }
                                    charLimit={AGENT_PROMPT_MAX_CHARS}
                                    references={canvasMentionReferences}
                                    slashSkills={skills}
                                    includeAssetLibrary={false}
                                    left={
                                        <div className="flex min-w-0 items-center gap-1">
                                            {renderComposerModeSwitcher(true)}
                                            <ComposerControls
                                                config={xiaoying.config}
                                                selectedModel={effectiveAgentModel}
                                                permissionMode={creationAgent.permissionMode}
                                                theme={agentTheme}
                                                onPermissionChange={creationAgent.setPermissionMode}
                                                skillsOpen={agentSkillsModalOpen}
                                                onSkillsOpenChange={setAgentSkillsModalOpen}
                                                selectedSkillCount={pinnedSkillIds.length}
                                                reasoningMode={creationAgent.reasoningMode}
                                                onReasoningModeChange={creationAgent.setReasoningMode}
                                            />
                                        </div>
                                    }
                                    submitAccessory={<AgentContextRing view={agentContextView} theme={agentTheme} iconOnly />}
                                />
                            ) : (
                                /* Direct Image / Video Composer Mode (1:1 Lovart Clean 2-Row Footer with Uncrushed System ModelPicker) */
                                <div className="agent-composer-wrap min-w-0 shrink-0" onClick={(e) => e.stopPropagation()}>
                                    <div className="agent-composer-surface relative rounded-[20px] border border-[var(--art-border)] bg-[var(--art-card-bg)] p-3 text-[var(--art-ink)] shadow-lg">
                                        <div className="mb-2.5 flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => composerRefInput.current?.click()}
                                                className="relative flex h-12 w-12 shrink-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-xl border border-dashed border-[var(--art-border-strong)] bg-[var(--art-card-bg)] text-[10px] text-[var(--art-muted)] hover:border-[var(--art-muted)] hover:text-[var(--art-ink)]"
                                            >
                                                {composerRefImage ? (
                                                    <>
                                                        <img src={composerRefImage} alt="" className="size-full object-cover" />
                                                        <span
                                                            role="button"
                                                            tabIndex={0}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setComposerRefImage("");
                                                                setComposerRefName("");
                                                            }}
                                                            className="absolute right-0.5 top-0.5 rounded-full bg-black/70 p-0.5 text-white"
                                                        >
                                                            <X size={10} />
                                                        </span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <ImagePlus size={14} />
                                                        <span>{composerMode === "video" ? "首帧" : "参考图"}</span>
                                                    </>
                                                )}
                                            </button>
                                            {composerMode === "video" ? (
                                                <button
                                                    type="button"
                                                    onClick={() => composerTailInput.current?.click()}
                                                    className="relative flex h-12 w-12 shrink-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-xl border border-dashed border-[var(--art-border-strong)] bg-[var(--art-card-bg)] text-[10px] text-[var(--art-muted)] hover:border-[var(--art-muted)] hover:text-[var(--art-ink)]"
                                                >
                                                    {composerTailImage ? (
                                                        <>
                                                            <img src={composerTailImage} alt="" className="size-full object-cover" />
                                                            <span
                                                                role="button"
                                                                tabIndex={0}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setComposerTailImage("");
                                                                }}
                                                                className="absolute right-0.5 top-0.5 rounded-full bg-black/70 p-0.5 text-white"
                                                            >
                                                                <X size={10} />
                                                            </span>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <ImagePlus size={14} />
                                                            <span>尾帧</span>
                                                        </>
                                                    )}
                                                </button>
                                            ) : null}
                                        </div>

                                        <textarea
                                            rows={2}
                                            value={assistantText}
                                            onChange={(e) => setAssistantText(e.target.value)}
                                            placeholder={composerMode === "image" ? "描述画面主体、光影与构图，直接生成图片到画布…" : "描述镜头运镜、动作节奏与氛围，直接生成视频到画布…"}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter" && !e.shiftKey) {
                                                    e.preventDefault();
                                                    handleComposerSubmit();
                                                }
                                            }}
                                            className="w-full resize-none border-0 bg-transparent text-[13px] leading-5 text-[var(--art-ink)] placeholder:text-[var(--art-soft)] focus:outline-none"
                                        />

                                        {composerSpecOpen && composerMode === "image" ? (
                                            <div style={{ position: "relative", zIndex: 96, marginBottom: 8 }}>
                                                <ArtImageSpecPopover
                                                    quality={composerQuality}
                                                    width={composerWidth}
                                                    height={composerHeight}
                                                    aspect={composerAspect}
                                                    count={composerCount}
                                                    onChange={(patch) => {
                                                        if (patch.quality) setComposerQuality(patch.quality);
                                                        if (patch.width) setComposerWidth(patch.width);
                                                        if (patch.height) setComposerHeight(patch.height);
                                                        if (patch.aspect) setComposerAspect(patch.aspect);
                                                        if (patch.count) setComposerCount(patch.count);
                                                    }}
                                                />
                                            </div>
                                        ) : null}

                                        {composerSpecOpen && composerMode === "video" ? (
                                            <div className="mb-2 flex flex-wrap gap-1.5 rounded-xl border border-[var(--art-border)] bg-[var(--art-popover-bg)] p-2">
                                                {["首尾帧 · 16:9 · 5s", "首尾帧 · 9:16 · 5s", "首尾帧 · 1:1 · 5s", "首尾帧 · 16:9 · 10s", "首尾帧 · 9:16 · 10s"].map((spec) => (
                                                    <button
                                                        key={spec}
                                                        type="button"
                                                        onClick={() => {
                                                            setComposerVideoSpec(spec);
                                                            const m = spec.match(/(16:9|9:16|1:1)/);
                                                            if (m?.[1]) setComposerAspect(m[1]);
                                                            setComposerSpecOpen(false);
                                                        }}
                                                        className={`rounded-lg px-2 py-1 text-[11px] ${composerVideoSpec === spec ? "bg-[var(--control-selected-bg)] text-[var(--control-selected-fg)] font-semibold" : "bg-[var(--art-card-bg)] text-[var(--art-muted)]"}`}
                                                    >
                                                        {spec}
                                                    </button>
                                                ))}
                                            </div>
                                        ) : null}

                                        {/* Row 1: Full-width System ModelPicker + Spec / Ratio Chip */}
                                        <div className="mt-2 flex items-center gap-2 border-t border-[var(--art-border)] pt-2">
                                            <div className="min-w-0 flex-1">
                                                <ModelPicker
                                                    config={generation.config}
                                                    value={composerMode === "image" ? effectiveImageModel : effectiveVideoModel}
                                                    capability={composerMode}
                                                    onChange={composerMode === "image" ? handleImageModelChange : handleVideoModelChange}
                                                    variant="creation"
                                                    fullWidth
                                                    compactTriggerLabel
                                                    className="!h-7 !w-full !justify-between !rounded-lg !border !border-[var(--art-border)] !bg-[var(--art-card-bg)] !px-2.5 !text-xs !text-[var(--art-ink)] hover:!bg-[var(--art-card-hover)] !shadow-none"
                                                    popoverClassName="agent-model-picker-popover"
                                                    showSelectedPrice={false}
                                                    showOptionPrices
                                                    placeholder={composerMode === "image" ? "选择图像模型" : "选择视频模型"}
                                                />
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setComposerSpecOpen((v) => !v)}
                                                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-[var(--art-border)] bg-[var(--art-card-bg)] px-2.5 text-[11.5px] text-[var(--art-muted)] hover:bg-[var(--art-card-hover)]"
                                            >
                                                <span>{composerMode === "image" ? `${composerQuality} · ${composerAspect} · ${composerCount}张` : composerVideoSpec}</span>
                                                <ChevronDown size={11} className="opacity-60" />
                                            </button>
                                        </div>

                                        {/* Mode switcher and submit action */}
                                        <div className="mt-2 flex items-center justify-between gap-2">
                                            {renderComposerModeSwitcher(false)}
                                            <button
                                                type="button"
                                                disabled={!assistantText.trim() || generation.status === "submitting" || generation.status === "running"}
                                                onClick={handleComposerSubmit}
                                                aria-label={composerMode === "image" ? "立即生成图像" : "立即生成视频"}
                                                className="inline-flex h-7 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition disabled:bg-[var(--art-pill-active-bg)] disabled:text-[var(--art-soft)]"
                                            >
                                                <Zap size={12} fill="currentColor" />
                                                <span>{composerMode === "image" ? "生成图像" : "生成视频"}</span>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Built-in Skill Pinning Modal for this Conversation */}
                    {agentSkillsModalOpen ? (
                        <AppModal open title="固定本轮创作技能（Skills）" onCancel={() => setAgentSkillsModalOpen(false)} footer={null} width={520}>
                            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                                <div style={{ display: "flex", gap: 8 }}>
                                    <Input allowClear value={skillModalQuery} onChange={(e) => setSkillModalQuery(e.target.value)} placeholder="搜索已安装的技能名称或描述…" />
                                    <Button
                                        onClick={() => {
                                            setAgentSkillsModalOpen(false);
                                            navigate("/art/skills");
                                        }}
                                    >
                                        前往技能库
                                    </Button>
                                </div>
                                <div style={{ maxHeight: 340, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
                                    {skills
                                        .filter((sk) => !skillModalQuery.trim() || `${sk.skillName} ${sk.description || ""}`.toLowerCase().includes(skillModalQuery.trim().toLowerCase()))
                                        .map((sk) => {
                                            const pinned = pinnedSkillIds.includes(sk.skillId);
                                            return (
                                                <div
                                                    key={sk.skillId}
                                                    style={{
                                                        display: "flex",
                                                        alignItems: "center",
                                                        justifyContent: "space-between",
                                                        gap: 12,
                                                        padding: "10px 12px",
                                                        borderRadius: 10,
                                                        border: "1px solid var(--border)",
                                                        background: pinned ? "var(--control-selected-bg)" : "var(--card-surface)",
                                                    }}
                                                >
                                                    <div style={{ minWidth: 0, flex: 1 }}>
                                                        <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, fontSize: 13.5 }}>
                                                            <Blocks size={14} />
                                                            <span className="truncate">{sk.skillName}</span>
                                                        </div>
                                                        {sk.description ? <div style={{ fontSize: 12, opacity: 0.65, marginTop: 3 }}>{sk.description}</div> : null}
                                                    </div>
                                                    <Button size="small" type={pinned ? "primary" : "default"} onClick={() => setPinnedSkillIds((ids) => (pinned ? ids.filter((id) => id !== sk.skillId) : [...ids, sk.skillId]))}>
                                                        {pinned ? "已固定" : "固定"}
                                                    </Button>
                                                </div>
                                            );
                                        })}
                                    {!skills.length ? <p style={{ padding: "24px 0", textAlign: "center", opacity: 0.55, margin: 0 }}>当前尚未安装技能，可前往技能库选用预设设计技能。</p> : null}
                                </div>
                            </div>
                        </AppModal>
                    ) : null}
                </section>
            ) : null}

            {/* ================= RIGHT ZONE: LOVART 2.0 INFINITE CANVAS ================= */}
            {!agentMaximized ? (
                <div className="art-workspace-right">
                    {/* Slim 40px Top Canvas Bar: 4 Resource Icons + Browser Page Tabs + Share */}
                    <header className="lovart-canvas-topbar">
                        <div className="lovart-topbar-left">
                            {!agentOpen ? (
                                <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginRight: 8, position: "relative" }}>
                                    <button type="button" className="lovart-canvas-logo-btn" onClick={() => setLogoMenuOpen((v) => !v)} aria-label="打开菜单">
                                        <LovartCircleMark size={24} />
                                    </button>
                                    {renderLogoMenuDropdown()}
                                    <button type="button" className="art-tool-icon" title="展开对话区" aria-label="展开对话区" onClick={() => setAgentOpen(true)}>
                                        <PanelLeft size={15} />
                                    </button>
                                </div>
                            ) : null}

                            {/* Exact 4 Left Drawer Icons: 参考 | 我的素材 | Pinterest | 小影剪藏 */}
                            {(
                                [
                                    { id: "references", label: "参考" },
                                    { id: "assets", label: "我的素材" },
                                    { id: "pinterest", label: "Pinterest" },
                                    { id: "clipper", label: "小影剪藏" },
                                ] as const
                            ).map((item) => {
                                const active = drawerOpen && drawerTab === item.id;
                                return (
                                    <button key={item.id} type="button" className={`lovart-top-icon-btn is-${item.id} ${active ? "is-active" : ""}`} aria-label={item.label} aria-pressed={active} title={item.label} onClick={() => toggleDrawerTab(item.id)}>
                                        {item.id === "references" ? (
                                            <IconBentoRef size={15} />
                                        ) : item.id === "assets" ? (
                                            <IconThreeShapes size={15} />
                                        ) : item.id === "pinterest" ? (
                                            <IconPinterestCircle size={15} filled={active} />
                                        ) : (
                                            <IconClipperBox size={15} />
                                        )}
                                    </button>
                                );
                            })}

                            <span className="lovart-topbar-sep" />

                            {/* Browser-Style Canvas Page Tabs (`[⊞ 页面 1 ×] [+]`) */}
                            <div className="lovart-page-tabs" role="tablist" aria-label="画布标签">
                                {allPages.map((p, idx) => {
                                    const active = idx === pageIndex;
                                    return (
                                        <div key={p.id} role="tab" aria-selected={active} className={`lovart-page-tab ${active ? "is-active" : ""}`} onClick={() => store.getState().setPageIndex(idx)} onDoubleClick={() => setEditingPageTabIdx(idx)}>
                                            <LayoutGrid size={12} style={{ opacity: 0.72, flexShrink: 0 }} />
                                            {editingPageTabIdx === idx ? (
                                                <input
                                                    autoFocus
                                                    value={p.name}
                                                    onChange={(e) => store.getState().updatePage(idx, { name: e.target.value })}
                                                    onBlur={() => setEditingPageTabIdx(null)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === "Enter") setEditingPageTabIdx(null);
                                                    }}
                                                    style={{ width: 64, background: "transparent", border: 0, outline: "none", color: "var(--art-ink)", fontSize: 12 }}
                                                />
                                            ) : (
                                                <span>{p.name || `页面 ${idx + 1}`}</span>
                                            )}
                                            {allPages.length > 1 ? (
                                                <button
                                                    type="button"
                                                    className="lovart-page-tab-close"
                                                    aria-label="关闭标签页"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        store.getState().removePage(idx);
                                                    }}
                                                >
                                                    <X size={11} />
                                                </button>
                                            ) : null}
                                        </div>
                                    );
                                })}

                                <button
                                    type="button"
                                    className="lovart-new-tab-btn"
                                    aria-label="新建标签页"
                                    title="新建标签页"
                                    onClick={() => store.getState().addPage({ name: `页面 ${allPages.length + 1}`, width: 1024, height: 1024, background: "transparent" })}
                                >
                                    <Plus size={14} />
                                </button>
                            </div>
                        </div>

                        {/* Top-Right: Credits + Task Status + Avatar + Share Button (`01_lovart_logo_menu.png`, `05_lovart_gen_spec_popover.png`) */}
                        <div className="lovart-topbar-right">
                            {(() => {
                                const onCanvasCount = liveToolTasks.filter((t) => t.status === "running").length + generatorNodes.filter((n) => n.status === "running").length;
                                const bgCount = Math.max(0, activeTasksCount - onCanvasCount);
                                return bgCount > 0 ? <span className="lovart-task-badge">后台生成 {bgCount}</span> : null;
                            })()}
                            <span className="lovart-credits-chip" title="影策系统可用通道算力">
                                <Zap size={12} fill="currentColor" />
                                <span>99</span>
                            </span>
                            <span className="lovart-top-avatar" title={displayName} onClick={() => navigate("/art/profile")} style={{ cursor: "pointer" }}>
                                {displayName.slice(0, 1).toUpperCase()}
                            </span>
                            <div style={{ position: "relative" }}>
                                <button
                                    type="button"
                                    className="lovart-share-btn"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setShareMenuOpen((v) => !v);
                                    }}
                                >
                                    分享
                                </button>

                                {shareMenuOpen ? (
                                    <div className="lovart-share-popover" role="dialog" aria-label="分享与导出" onClick={(e) => e.stopPropagation()}>
                                        <div className="lovart-share-tabs">
                                            <button type="button" className={shareTab === "share" ? "is-active" : ""} onClick={() => setShareTab("share")}>
                                                分享
                                            </button>
                                            <button type="button" className={shareTab === "publish" ? "is-active" : ""} onClick={() => setShareTab("publish")}>
                                                发布
                                            </button>
                                        </div>

                                        {shareTab === "share" ? (
                                            <>
                                                <div className="lovart-share-url-box">{shareUrl}</div>
                                                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
                                                    <select value={shareVisibility} onChange={(e) => setShareVisibility(e.target.value)} style={{ background: "transparent", border: 0, color: "var(--art-ink)", fontSize: 12.5, outline: "none" }}>
                                                        <option value="仅我可见" style={{ background: "var(--art-popover-bg)" }}>
                                                            仅我可见
                                                        </option>
                                                        <option value="团队可查看" style={{ background: "var(--art-popover-bg)" }}>
                                                            团队可查看
                                                        </option>
                                                    </select>
                                                    <button
                                                        type="button"
                                                        className="lovart-copy-link-btn"
                                                        onClick={async () => {
                                                            await persist();
                                                            try {
                                                                await navigator.clipboard.writeText(shareUrl);
                                                            } catch {
                                                                // ignore
                                                            }
                                                            flashNotice("已复制画板链接");
                                                            setShareMenuOpen(false);
                                                        }}
                                                    >
                                                        复制链接
                                                    </button>
                                                </div>
                                            </>
                                        ) : (
                                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
                                                <button type="button" className="lovart-export-chip" onClick={() => void handleExportAction("png")}>
                                                    <Download size={13} /> 导出 PNG
                                                </button>
                                                <button type="button" className="lovart-export-chip" onClick={() => void handleExportAction("jpeg")}>
                                                    <Download size={13} /> 导出 JPG
                                                </button>
                                                <button type="button" className="lovart-export-chip" onClick={() => void handleExportAction("psd")}>
                                                    <Share2 size={13} /> 导出 PSD
                                                </button>
                                                <button type="button" className="lovart-export-chip" onClick={() => void handleExportAction("pptx-all")}>
                                                    <Presentation size={13} /> 导出 PPTX
                                                </button>
                                                <button type="button" className="lovart-export-chip" onClick={() => void handleExportAction("html")}>
                                                    <ExternalLink size={13} /> 导出网页
                                                </button>
                                                <button type="button" className="lovart-export-chip" onClick={() => void handleExportAction("to-assets")}>
                                                    <FolderOpen size={13} /> 存入资产库
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                ) : null}
                            </div>
                        </div>
                    </header>

                    {/* Body: Optional Left Slide-Over Resource Drawer + Infinite Canvas + Optional Right Docked Panel */}
                    <div className="art-workspace-body">
                        {drawerOpen ? (
                            <DesignArtDrawer
                                tab={drawerTab}
                                onSelectTab={(next) => setDrawerTab(next)}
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
                                onOpenAssetPicker={() => {
                                    if (context?.openAssetPicker) context.openAssetPicker();
                                    else setStandaloneAssetPickerOpen(true);
                                }}
                                onOpenModal={(m) => setActiveModal(m)}
                                onOpenLocalProjects={() => setLocalProjectsOpen(true)}
                                onToggleRefForRound={(id) => setReferences((prev) => prev.map((r) => (r.id === id ? { ...r, selectedForRound: !r.selectedForRound } : r)))}
                                onRemoveReference={(id) => setReferences((prev) => prev.filter((r) => r.id !== id))}
                                onInsertReferenceToCanvas={(item) => {
                                    if (item.kind === "image" && item.src) {
                                        const resolved = resolveResourceUrl(item.src, item.src);
                                        setHasVisibleArtboard(true);
                                        store.getState().addImage({ src: resolved, assetId: item.src.startsWith("resource:") ? item.src : undefined });
                                    }
                                }}
                                onClipUrl={(url, label) => {
                                    const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
                                    setReferences((prev) => [{ id: createDesignId("ref"), name: label || normalized, kind: "document", src: "", url: normalized, selectedForRound: false, createdAt: new Date().toISOString() }, ...prev]);
                                    flashNotice("已剪藏到参考面板");
                                }}
                                onClipImage={(src, name, insert, width, height) => {
                                    if (!src) return;
                                    setReferences((prev) => [{ id: createDesignId("ref"), name: name || "外部参考", kind: "image", src, url: src, selectedForRound: false, createdAt: new Date().toISOString() }, ...prev.filter((item) => item.src !== src)]);
                                    if (insert) {
                                        setHasVisibleArtboard(true);
                                        store.getState().addImage({ src, naturalWidth: width, naturalHeight: height });
                                    } else {
                                        attachImageToComposer(src, name || "外部参考");
                                    }
                                }}
                                onAttachToComposer={attachImageToComposer}
                                onInjectAssetContext={(summaryText, images) => {
                                    setAgentOpen(true);
                                    setAgentView("chat");
                                    setAssistantText((cur) => (cur.trim() ? `${cur.trimEnd()}\n${summaryText}` : `${summaryText}\n`));
                                    for (const img of images) attachImageToComposer(img.url, img.name);
                                }}
                                initialClipUrl={initialClipUrl}
                                onClearInitialClipUrl={() => setInitialClipUrl("")}
                                onClipClipboard={() => {
                                    void (async () => {
                                        try {
                                            if (navigator.clipboard?.read) {
                                                const items = await navigator.clipboard.read();
                                                for (const item of items) {
                                                    const imgType = item.types.find((t) => t.startsWith("image/"));
                                                    if (imgType) {
                                                        const blob = await item.getType(imgType);
                                                        const dataUrl = await new Promise<string>((resolve, reject) => {
                                                            const reader = new FileReader();
                                                            reader.onload = () => resolve(String(reader.result));
                                                            reader.onerror = () => reject(new Error("读取剪贴板图片失败"));
                                                            reader.readAsDataURL(blob);
                                                        });
                                                        useArtXiaoyingStore.getState().addClippedImage({ url: dataUrl, title: "剪贴板采集图片", sourceUrl: "clipboard" });
                                                        attachImageToComposer(dataUrl, "剪贴板采集图片");
                                                        flashNotice("已从剪贴板采集图片并加入当前对话");
                                                        return;
                                                    }
                                                }
                                            }
                                            if (navigator.clipboard?.readText) {
                                                const text = (await navigator.clipboard.readText()).trim();
                                                if (/^https?:\/\//i.test(text)) {
                                                    setInitialClipUrl(text);
                                                    setDrawerTab("clipper");
                                                    setDrawerOpen(true);
                                                    return;
                                                }
                                            }
                                        } catch {
                                            /* ignore clipboard permission block and fall back to file picker */
                                        }
                                        fileRef.current?.click();
                                    })();
                                }}
                                assets={imageAssets}
                                assetSearch={assetSearch}
                                onAssetSearchChange={setAssetSearch}
                                assetLoading={assetLoading}
                                onInsertAsset={(asset) => {
                                    const src = resolveResourceUrl(asset.data.storageKey, asset.coverUrl || asset.data.dataUrl || asset.data.storageKey || "");
                                    if (!src && !asset.data.storageKey) return;
                                    setHasVisibleArtboard(true);
                                    store.getState().addImage({ src: src || asset.data.storageKey || "", assetId: asset.data.storageKey, naturalWidth: asset.data.width, naturalHeight: asset.data.height });
                                }}
                                tasks={generatedTasks}
                                onInsertTask={(task) => {
                                    if (!task.previewUrl) return;
                                    const outputId = task.outputs?.find((o) => o.materializedAssetId)?.materializedAssetId;
                                    const src = outputId ? resolveResourceUrl(outputId, resourceFileUrl(outputId)) : task.previewUrl;
                                    if (task.previewKind === "video") store.getState().addVideo({ src, assetId: outputId });
                                    else store.getState().addImage({ src, assetId: outputId });
                                }}
                                onEditTask={(task) => {
                                    const draft = artGenerationDraftFromTask(task, generation.models, { image: generation.config.imageModel, video: generation.config.videoModel });
                                    setComposerMode(draft.mode);
                                    setAssistantText(draft.prompt);
                                    setAgentOpen(true);
                                }}
                                onCopyObjects={handleCopyObjects}
                                onPasteObjects={handlePasteObjects}
                                onCopyToClipboard={() => void handleCopyToClipboard()}
                                onPasteFromClipboard={() => void handlePasteFromClipboard()}
                                onDeleteSelectedOrArtboard={handleDeleteSelectedOrArtboard}
                                onFileAction={handleFileAction}
                                onShareElement={(target, el) => void handoffCurrentImage(target, el)}
                                onAddText={() => store.getState().addText({ text: "双击编辑标题", color: "#f8fafc", fontSize: 56 })}
                                onAddShape={(kind) => store.getState().addShape(kind)}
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
                                stageBg={stageColorInput}
                                onStageBgChange={(hex) => {
                                    setStageBg(hex);
                                    store.getState().setState({ dirty: true });
                                }}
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
                                onQuickGenerate={(mode, prompt, aspect, duration) => void executeMediaGeneration({ mode, prompt, aspect, duration })}
                                onExportAction={(action) => void handleExportAction(action)}
                                onSpawnImageSequence={() => store.getState().addPage({ name: `序列帧 ${allPages.length + 1}`, width: 1024, height: 1024, background: "transparent" })}
                                onNavigateSuiteCraft={() => navigate("/plugins/design/suite/craft-ppt")}
                                onSpawnGeneratorWithPrompt={(mode, prompt) => spawnGeneratorNode(mode, prompt)}
                            />
                        ) : null}

                        {/* INFINITE CANVAS STAGE */}
                        <main
                            className="art-stage-container"
                            style={{ background: stageBg || "var(--art-stage-bg)" }}
                            onContextMenu={(e) => {
                                e.preventDefault();
                                setContextMenu({ x: e.clientX, y: e.clientY });
                            }}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                                e.preventDefault();
                                const files = Array.from(e.dataTransfer.files || []);
                                if (files.length) void importFilesToCanvas(files);
                            }}
                        >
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
                                    {/* Active Infinite Page Surface */}
                                    {page ? (
                                        <div
                                            className="art-board-wrapper is-infinite-page"
                                            style={
                                                page.elements.length === 0 && generatorNodes.length > 0 && doodles.filter((d) => d.pageId === page.id).length === 0 && comments.filter((c) => c.pageId === page.id).length === 0
                                                    ? { position: "absolute", width: 0, height: 0, pointerEvents: "none" }
                                                    : undefined
                                            }
                                        >
                                            <div
                                                className="art-board-surface is-current is-infinite-surface"
                                                style={{
                                                    width: page.width * zoom,
                                                    height: page.height * zoom,
                                                    background: ["#141417", "#1a1a1a", "#ffffff"].includes(page.background.toLowerCase()) ? "transparent" : page.background,
                                                }}
                                            >
                                                {/* Selected Element Floating AI Toolbar (1:1 38_selected_img_more_menu.png) */}
                                                {primarySelected && !touchTargetEl && !eraseTargetEl && !cropTargetEl ? (
                                                    <ArtSelectedElementFloatingBar
                                                        element={primarySelected}
                                                        left={primarySelected.x * zoom}
                                                        top={primarySelected.y * zoom}
                                                        width={primarySelected.width * zoom}
                                                        touchEditActive={touchEditTargetId === primarySelected.id}
                                                        onToggleTouchEdit={() => {
                                                            setEraseTargetId(null);
                                                            setCropTargetId(null);
                                                            if (touchEditTargetId === primarySelected.id) {
                                                                setTouchEditTargetId(null);
                                                                setTouchPins([]);
                                                            } else {
                                                                setTouchEditTargetId(primarySelected.id);
                                                                setTouchPins([]);
                                                            }
                                                        }}
                                                        onStartEraseMask={() => {
                                                            setTouchEditTargetId(null);
                                                            setTouchPins([]);
                                                            setCropTargetId(null);
                                                            setEraseTargetId(primarySelected.id);
                                                        }}
                                                        onStartCrop={() => {
                                                            setTouchEditTargetId(null);
                                                            setTouchPins([]);
                                                            setEraseTargetId(null);
                                                            setCropTargetId(primarySelected.id);
                                                        }}
                                                        onExtendVideo={(videoEl) => void handleExtendVideoElement(videoEl)}
                                                        initialSubPanel={floatingSubPanelRequest}
                                                        onPreviewImage={() => {
                                                            if (primarySelected.kind === "image") setImagePreview(primarySelected);
                                                        }}
                                                        onDownloadImage={() => {
                                                            if (primarySelected.kind === "image") {
                                                                const a = globalThis.document.createElement("a");
                                                                a.href = resolveResourceUrl(primarySelected.src, primarySelected.src);
                                                                const isSvg = primarySelected.src.startsWith("data:image/svg+xml");
                                                                const isGif = primarySelected.src.startsWith("data:image/gif") || /\.gif(?:$|[?#])/i.test(primarySelected.src) || /(?:^|_)GIF|动图/i.test(primarySelected.name || "");
                                                                a.download = `${primarySelected.name || "lovart-image"}.${isGif ? "gif" : isSvg ? "svg" : "png"}`;
                                                                a.click();
                                                            }
                                                        }}
                                                        onCopySvg={() => {
                                                            if (primarySelected.kind === "image" && primarySelected.src.startsWith("data:image/svg+xml")) {
                                                                const svgText = decodeSvgDataUrl(primarySelected.src);
                                                                if (svgText) {
                                                                    void globalThis.navigator.clipboard?.writeText(svgText);
                                                                    flashNotice("已复制完整 SVG 矢量代码到剪贴板");
                                                                }
                                                            }
                                                        }}
                                                        onPreviewColor={(filterCss) => {
                                                            if (filterCss && primarySelected.kind === "image") setColorPreviewFilter({ id: primarySelected.id, filter: filterCss });
                                                            else setColorPreviewFilter(null);
                                                        }}
                                                        onPreviewColorState={(nextState) => {
                                                            if (nextState && primarySelected.kind === "image") setColorPreviewState({ id: primarySelected.id, state: nextState });
                                                            else setColorPreviewState(null);
                                                        }}
                                                        onRunImageAction={(act) => {
                                                            setFloatingSubPanelRequest(null);
                                                            if (primarySelected.kind === "image") void handleRunImageInlineAction(primarySelected, act);
                                                        }}
                                                        onUpdateText={(patch) => store.getState().updateElement(primarySelected.id, patch)}
                                                        onDuplicate={() => store.getState().duplicateSelected()}
                                                        onDelete={() => store.getState().removeSelected()}
                                                        busyLabel={liveToolTasks.some((t) => t.status === "running") ? "" : imageToolBusy}
                                                        config={generation.config}
                                                        imageModels={generation.models.image}
                                                        videoModels={generation.models.video}
                                                        selectedImageModel={effectiveImageModel}
                                                        selectedVideoModel={effectiveVideoModel}
                                                        onSelectImageModel={handleImageModelChange}
                                                        onSelectVideoModel={handleVideoModelChange}
                                                        canvasImages={(page?.elements || []).filter((el): el is Extract<DesignElement, { kind: "image" }> => el.kind === "image")}
                                                    />
                                                ) : null}

                                                {/* SVG Filter for Pixel-Accurate Color Temperature/Exposure Preview */}
                                                {colorPreviewState ? (
                                                    <svg width="0" height="0" style={{ position: "absolute", pointerEvents: "none" }} aria-hidden="true">
                                                        <defs>
                                                            <filter id="art-color-preview-filter">
                                                                {(() => {
                                                                    const b = colorPreviewState.state.brightness / 100;
                                                                    const c = colorPreviewState.state.contrast / 100;
                                                                    const w = (colorPreviewState.state.warmth * 0.9) / 255;
                                                                    const s = colorPreviewState.state.saturation / 100;
                                                                    const sr = (1 - s) * 0.299;
                                                                    const sg = (1 - s) * 0.587;
                                                                    const sb = (1 - s) * 0.114;
                                                                    const scaleR = b * c;
                                                                    const offsetBase = (1 - c) * 0.5;
                                                                    const m = [
                                                                        (sr + s) * scaleR,
                                                                        sg * scaleR,
                                                                        sb * scaleR,
                                                                        0,
                                                                        offsetBase + w,
                                                                        sr * scaleR,
                                                                        (sg + s) * scaleR,
                                                                        sb * scaleR,
                                                                        0,
                                                                        offsetBase + w * 0.15,
                                                                        sr * scaleR,
                                                                        sg * scaleR,
                                                                        (sb + s) * scaleR,
                                                                        0,
                                                                        offsetBase - w,
                                                                        0,
                                                                        0,
                                                                        0,
                                                                        1,
                                                                        0,
                                                                    ];
                                                                    return <feColorMatrix type="matrix" values={m.map((v) => v.toFixed(4)).join(" ")} />;
                                                                })()}
                                                            </filter>
                                                        </defs>
                                                    </svg>
                                                ) : null}

                                                {/* Touch Edit (精准编辑) Pin Overlay */}
                                                {touchTargetEl ? (
                                                    <ArtTouchEditOverlay
                                                        left={touchTargetEl.x * zoom}
                                                        top={touchTargetEl.y * zoom}
                                                        width={touchTargetEl.width * zoom}
                                                        height={touchTargetEl.height * zoom}
                                                        pins={touchPins}
                                                        onAddPin={(xPct, yPct) => setTouchPins((prev) => [...prev, { id: createDesignId("pin"), index: prev.length + 1, xPct, yPct, instruction: "" }])}
                                                        onUpdatePin={(id, instruction) => setTouchPins((prev) => prev.map((p) => (p.id === id ? { ...p, instruction } : p)))}
                                                        onRemovePin={(id) => setTouchPins((prev) => prev.filter((p) => p.id !== id).map((p, idx) => ({ ...p, index: idx + 1 })))}
                                                        onSubmit={(m) => void handleSubmitTouchEdit(m)}
                                                        onCancel={() => {
                                                            setTouchEditTargetId(null);
                                                            setTouchPins([]);
                                                        }}
                                                        submitting={Boolean(imageToolBusy)}
                                                        config={generation.config}
                                                        imageModels={generation.models.image}
                                                        selectedImageModel={effectiveImageModel}
                                                        onSelectImageModel={handleImageModelChange}
                                                    />
                                                ) : null}

                                                {/* Interactive Paint-Brush Erase Mask Overlay */}
                                                {eraseTargetEl ? (
                                                    <ArtEraseMaskOverlay
                                                        left={eraseTargetEl.x * zoom}
                                                        top={eraseTargetEl.y * zoom}
                                                        width={eraseTargetEl.width * zoom}
                                                        height={eraseTargetEl.height * zoom}
                                                        submitting={Boolean(imageToolBusy)}
                                                        onSubmit={(strokes, note, dw, dh, eng, m) => void handleSubmitEraseMask(strokes, note, dw, dh, eng, m)}
                                                        onCancel={() => setEraseTargetId(null)}
                                                        config={generation.config}
                                                        imageModels={generation.models.image}
                                                        selectedImageModel={effectiveImageModel}
                                                        onSelectImageModel={handleImageModelChange}
                                                    />
                                                ) : null}

                                                {/* Interactive Visual Crop Overlay */}
                                                {cropTargetEl ? (
                                                    <ArtCropOverlay
                                                        left={cropTargetEl.x * zoom}
                                                        top={cropTargetEl.y * zoom}
                                                        width={cropTargetEl.width * zoom}
                                                        height={cropTargetEl.height * zoom}
                                                        naturalWidth={cropTargetEl.naturalWidth || cropTargetEl.width}
                                                        naturalHeight={cropTargetEl.naturalHeight || cropTargetEl.height}
                                                        onApply={(rect) => void handleRunImageInlineAction(cropTargetEl, { kind: "crop", aspect: "free", rect })}
                                                        onCancel={() => setCropTargetId(null)}
                                                    />
                                                ) : null}

                                                {page.elements
                                                    .filter((element) => !(element as DesignElement & { hidden?: boolean }).hidden)
                                                    .slice()
                                                    .sort((a, b) => a.zIndex - b.zIndex)
                                                    .map((element) => (
                                                        <ArtElement
                                                            key={element.id}
                                                            element={element}
                                                            zoom={zoom}
                                                            selected={selectedIds.includes(element.id)}
                                                            previewFilter={colorPreviewState?.id === element.id ? "url(#art-color-preview-filter)" : colorPreviewFilter?.id === element.id ? colorPreviewFilter.filter : undefined}
                                                            onPointerDown={startElementDrag}
                                                            onResize={startElementResize}
                                                            onImageNaturalSize={(el, nw, nh) => {
                                                                if (el.kind !== "image" || nw <= 0 || nh <= 0) return;
                                                                const isUnmeasuredPlaceholder = el.naturalWidth === 600 && el.naturalHeight === 600 && Math.abs(el.width - el.height) <= 2;
                                                                if (!isUnmeasuredPlaceholder) return;
                                                                if (Math.abs(nw / nh - el.width / Math.max(1, el.height)) <= 0.03) return;
                                                                const curPage = currentDesignPage(store.getState());
                                                                const maxW = curPage ? curPage.width * 0.6 : 600;
                                                                const maxH = curPage ? curPage.height * 0.6 : 600;
                                                                const scale = Math.min(1, maxW / nw, maxH / nh);
                                                                const nextWidth = Math.max(1, Math.round(nw * scale));
                                                                const nextHeight = Math.max(1, Math.round(nh * scale));
                                                                const cx = el.x + el.width / 2;
                                                                const cy = el.y + el.height / 2;
                                                                store.getState().updateElement(el.id, {
                                                                    naturalWidth: nw,
                                                                    naturalHeight: nh,
                                                                    width: nextWidth,
                                                                    height: nextHeight,
                                                                    x: Math.round(cx - nextWidth / 2),
                                                                    y: Math.round(cy - nextHeight / 2),
                                                                    fit: "contain",
                                                                });
                                                            }}
                                                            onDuplicate={() => {
                                                                store.getState().select(element.id);
                                                                store.getState().duplicateSelected();
                                                            }}
                                                        />
                                                    ))}

                                                {/* Live On-Canvas Processing Placeholder Cards for Practical Tools */}
                                                {liveToolTasks.map((task) => {
                                                    const elapsedSec = Math.max(0, Math.floor((liveTaskNow - task.startedAt) / 1000));
                                                    const displayPct = computeSmoothTaskProgress(task.progress, elapsedSec);
                                                    const displayStage = task.progress >= 95 ? task.stageText : elapsedSec >= 40 ? `${task.stageText}（模型高清推理中，较慢可取消换轻量模型）` : task.stageText;
                                                    const cardW = Math.max(210, task.width * zoom);
                                                    const cardH = Math.max(190, task.height * zoom);
                                                    return (
                                                        <div
                                                            key={task.id}
                                                            className={`art-live-task-card ${task.status === "error" ? "is-error" : ""}`}
                                                            style={{ left: task.x * zoom, top: task.y * zoom, width: cardW, height: cardH }}
                                                            onPointerDown={(e) => e.stopPropagation()}
                                                            onClick={(e) => e.stopPropagation()}
                                                        >
                                                            {task.previewSrc ? <img className="art-live-task-backdrop" src={resolveResourceUrl(task.previewSrc, task.previewSrc)} alt="" /> : null}
                                                            {task.status === "running" ? <div className="art-live-task-shimmer" aria-hidden="true" /> : null}
                                                            <div className="art-live-task-head">
                                                                <span className="art-live-task-badge">
                                                                    <span className="art-live-task-dot" style={task.status === "error" ? { background: "#f87171", boxShadow: "0 0 8px #f87171", animation: "none" } : undefined} />
                                                                    <span>{task.title}</span>
                                                                </span>
                                                                <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                                                    <span className="art-live-task-model" title={task.modelLabel}>
                                                                        {task.modelLabel}
                                                                    </span>
                                                                    {task.status === "error" ? (
                                                                        <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                                                            {task.retryAction ? (
                                                                                <button
                                                                                    type="button"
                                                                                    aria-label="重试失败任务"
                                                                                    onClick={() => task.retryAction?.()}
                                                                                    style={{
                                                                                        background: "rgba(59,130,246,0.22)",
                                                                                        border: "1px solid rgba(96,165,250,0.45)",
                                                                                        color: "#bfdbfe",
                                                                                        borderRadius: 999,
                                                                                        padding: "2px 8px",
                                                                                        fontSize: 10.5,
                                                                                        fontWeight: 500,
                                                                                        display: "inline-flex",
                                                                                        alignItems: "center",
                                                                                        gap: 3,
                                                                                        cursor: "pointer",
                                                                                        whiteSpace: "nowrap",
                                                                                    }}
                                                                                >
                                                                                    <RotateCcw size={10} />
                                                                                    <span>重试</span>
                                                                                </button>
                                                                            ) : null}
                                                                            <button
                                                                                type="button"
                                                                                aria-label="关闭失败任务提示"
                                                                                onClick={() => setLiveToolTasks((prev) => prev.filter((t) => t.id !== task.id))}
                                                                                style={{
                                                                                    background: "rgba(255,255,255,0.1)",
                                                                                    border: 0,
                                                                                    color: "#fff",
                                                                                    borderRadius: 999,
                                                                                    width: 20,
                                                                                    height: 20,
                                                                                    display: "inline-grid",
                                                                                    placeItems: "center",
                                                                                    cursor: "pointer",
                                                                                }}
                                                                            >
                                                                                <X size={12} />
                                                                            </button>
                                                                        </div>
                                                                    ) : (
                                                                        <button
                                                                            type="button"
                                                                            aria-label="取消当前 AI 任务"
                                                                            onClick={() => liveToolAbortRef.current.get(task.id)?.abort()}
                                                                            style={{
                                                                                background: "rgba(239,68,68,0.18)",
                                                                                border: "1px solid rgba(248,113,113,0.45)",
                                                                                color: "#fecaca",
                                                                                borderRadius: 999,
                                                                                padding: "2px 8px",
                                                                                fontSize: 10.5,
                                                                                fontWeight: 500,
                                                                                cursor: "pointer",
                                                                                whiteSpace: "nowrap",
                                                                            }}
                                                                        >
                                                                            取消任务
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            <div className="art-live-task-body">
                                                                <strong style={{ fontSize: 12.5, color: task.status === "error" ? "#fca5a5" : "#f8fafc" }}>{task.status === "error" ? "执行未完成" : displayStage}</strong>
                                                                {task.status === "error" ? (
                                                                    <span style={{ fontSize: 11.5, color: "#fecaca", wordBreak: "break-word" }}>{task.error || task.stageText}</span>
                                                                ) : (
                                                                    <>
                                                                        <div className="art-live-task-progress-track">
                                                                            <div className="art-live-task-progress-fill" style={{ width: `${displayPct}%` }} />
                                                                        </div>
                                                                        <span style={{ fontSize: 11, color: "rgba(255,255,255,0.68)" }}>
                                                                            {displayPct}% · 已耗时 {elapsedSec}s
                                                                        </span>
                                                                    </>
                                                                )}
                                                            </div>
                                                            <div className="art-live-task-foot">
                                                                <span>
                                                                    {Math.round(task.width)} × {Math.round(task.height)}
                                                                </span>
                                                                <span>{task.status === "error" ? "点击重试或关闭" : "正在实时同步云端生成结果"}</span>
                                                            </div>
                                                        </div>
                                                    );
                                                })}

                                                <div className="art-snap-guides" aria-hidden="true">
                                                    {alignmentGuides.vertical.map((x) => (
                                                        <span key={`v-${x}`} className="is-vertical" style={{ left: x * zoom }} />
                                                    ))}
                                                    {alignmentGuides.horizontal.map((y) => (
                                                        <span key={`h-${y}`} className="is-horizontal" style={{ top: y * zoom }} />
                                                    ))}
                                                </div>

                                                {comments
                                                    .filter((item) => item.pageId === page.id)
                                                    .map((comment) => (
                                                        <button
                                                            key={comment.id}
                                                            type="button"
                                                            className="art-comment-pin"
                                                            style={{ left: comment.x * zoom, top: comment.y * zoom }}
                                                            title={comment.text}
                                                            onClick={(event) => {
                                                                event.stopPropagation();
                                                                setRightPanel("comments");
                                                            }}
                                                        >
                                                            <MessageCircle size={11} />
                                                        </button>
                                                    ))}

                                                <svg className="art-doodle-svg" width="100%" height="100%">
                                                    {doodles
                                                        .filter((stroke) => stroke.pageId === page.id)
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
                                                    {currentStroke ? (
                                                        <polyline points={currentStroke.map((pt) => `${pt.x * zoom},${pt.y * zoom}`).join(" ")} fill="none" stroke={brushColor} strokeWidth={brushWidth * zoom} strokeLinecap="round" strokeLinejoin="round" />
                                                    ) : null}
                                                </svg>
                                            </div>
                                        </div>
                                    ) : null}

                                    {/* On-Canvas Generator Frames (Lovart 2.0 `Image Generator` / `Video Generator` / `Font Generator`) */}
                                    {generatorNodes.map((node) => {
                                        const cardW = Math.max(380, Math.min(520, Math.round(node.width * 0.44 * Math.max(0.75, Math.min(1.3, zoom)))));
                                        const cardH = Math.max(260, Math.round((cardW * node.height) / Math.max(1, node.width)));
                                        const specOpen = openGenSpecNodeId === node.id;
                                        return (
                                            <div key={node.id} className="art-gen-node-card is-lovart-gen" style={{ transform: `translate(${node.x}px, ${node.y}px)` }}>
                                                <div
                                                    className="art-gen-node-head"
                                                    style={{ cursor: "grab" }}
                                                    onPointerDown={(e) => {
                                                        e.stopPropagation();
                                                        genDragRef.current = { id: node.id, startX: e.clientX, startY: e.clientY, origX: node.x, origY: node.y };
                                                    }}
                                                >
                                                    <span className="lovart-gen-title">
                                                        {node.mode === "video" ? <Film size={13} /> : node.mode === "font" ? <Type size={13} /> : <ImageIcon size={13} />}
                                                        {node.mode === "video" ? "Video Generator" : node.mode === "font" ? "Font Generator" : "Image Generator"}
                                                    </span>
                                                    <div className="art-gen-node-head-right">
                                                        <span>
                                                            {node.width} × {node.height}
                                                        </span>
                                                        <button type="button" className="lovart-gen-close-btn" aria-label="关闭生成卡片" onClick={() => setGeneratorNodes((prev) => prev.filter((n) => n.id !== node.id))}>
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
                                                        <div className="art-gen-node-empty" style={{ position: "relative", overflow: "hidden" }}>
                                                            {node.status === "running" ? <div className="art-live-task-shimmer" aria-hidden="true" /> : null}
                                                            {node.mode === "video" ? <Film size={54} /> : node.mode === "font" ? <Type size={54} /> : <MountainSunPlaceholder size={78} />}
                                                            {node.status === "running" ? <span>{node.progressText || "正在生成..."}</span> : null}
                                                            {node.error ? (
                                                                <>
                                                                    <small className="art-err-text">{node.error}</small>
                                                                    <button
                                                                        type="button"
                                                                        aria-label="重试生成"
                                                                        disabled={!node.prompt.trim()}
                                                                        onClick={() => {
                                                                            setGeneratorNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, error: undefined, status: "running", progressText: "正在重试..." } : n)));
                                                                            void executeMediaGeneration({
                                                                                mode: node.mode,
                                                                                prompt: node.prompt,
                                                                                aspect: node.aspect,
                                                                                count: node.count,
                                                                                duration: node.duration,
                                                                                model: node.model,
                                                                                refImageUrl: node.refImage,
                                                                                tailImageUrl: node.tailRefImage,
                                                                                onNodeId: node.id,
                                                                            });
                                                                        }}
                                                                        style={{
                                                                            marginTop: 6,
                                                                            display: "inline-flex",
                                                                            alignItems: "center",
                                                                            gap: 4,
                                                                            padding: "4px 12px",
                                                                            borderRadius: 999,
                                                                            border: "1px solid rgba(96,165,250,0.45)",
                                                                            background: "rgba(59,130,246,0.22)",
                                                                            color: "#dbeafe",
                                                                            fontSize: 11.5,
                                                                            fontWeight: 500,
                                                                            cursor: "pointer",
                                                                        }}
                                                                    >
                                                                        <RotateCcw size={12} />
                                                                        <span>重试生成</span>
                                                                    </button>
                                                                </>
                                                            ) : null}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Detached Lovart 2.0 Dark Composer Card directly below frame */}
                                                <div className="art-gen-node-composer" style={{ width: cardW, position: "relative" }}>
                                                    {specOpen && node.mode !== "video" ? (
                                                        <div style={{ position: "absolute", bottom: "calc(100% + 10px)", left: 0, zIndex: 95 }}>
                                                            <ArtImageSpecPopover
                                                                quality={node.quality || "中"}
                                                                width={node.width}
                                                                height={node.height}
                                                                aspect={node.aspect}
                                                                count={node.count || 1}
                                                                onChange={(patch) =>
                                                                    setGeneratorNodes((prev) =>
                                                                        prev.map((n) =>
                                                                            n.id === node.id
                                                                                ? {
                                                                                      ...n,
                                                                                      ...(patch.quality ? { quality: patch.quality } : {}),
                                                                                      ...(patch.width ? { width: patch.width } : {}),
                                                                                      ...(patch.height ? { height: patch.height } : {}),
                                                                                      ...(patch.aspect ? { aspect: patch.aspect } : {}),
                                                                                      ...(patch.count ? { count: patch.count } : {}),
                                                                                  }
                                                                                : n,
                                                                        ),
                                                                    )
                                                                }
                                                            />
                                                        </div>
                                                    ) : null}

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
                                                                    <span>{node.mode === "video" ? "首帧" : "参考图"}</span>
                                                                </>
                                                            )}
                                                        </button>
                                                        {node.mode === "video" ? (
                                                            <button
                                                                type="button"
                                                                className="art-ref-slot"
                                                                onClick={() => {
                                                                    genNodeUploadTargetId.current = node.id;
                                                                    genNodeTailInput.current?.click();
                                                                }}
                                                            >
                                                                {node.tailRefImage ? (
                                                                    <img src={node.tailRefImage} alt="" />
                                                                ) : (
                                                                    <>
                                                                        <ImagePlus size={14} />
                                                                        <span>尾帧</span>
                                                                    </>
                                                                )}
                                                            </button>
                                                        ) : null}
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
                                                                    count: node.count,
                                                                    duration: node.duration,
                                                                    model: node.model,
                                                                    refImageUrl: node.refImage,
                                                                    tailImageUrl: node.tailRefImage,
                                                                    onNodeId: node.id,
                                                                });
                                                            }
                                                        }}
                                                    />

                                                    <div className="art-gen-node-footer">
                                                        <div className="art-row-btns">
                                                            {node.mode !== "video" ? (
                                                                <button
                                                                    type="button"
                                                                    className="lovart-spec-trigger"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setOpenGenSpecNodeId((curr) => (curr === node.id ? null : node.id));
                                                                    }}
                                                                >
                                                                    <span>
                                                                        {node.quality || "中"} · {node.aspect} · {node.count || 1} 张
                                                                    </span>
                                                                    <ChevronDown size={12} />
                                                                </button>
                                                            ) : (
                                                                <select className="art-inline-select" value={node.duration} onChange={(e) => setGeneratorNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, duration: e.target.value } : n)))}>
                                                                    <option value="5">16:9 · 5s</option>
                                                                    <option value="10">16:9 · 10s</option>
                                                                </select>
                                                            )}
                                                        </div>

                                                        <div className="art-row-btns">
                                                            <select className="art-inline-select art-model-select" value={node.model} onChange={(e) => setGeneratorNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, model: e.target.value } : n)))}>
                                                                {(node.mode === "video" ? generation.models.video : generation.models.image).length === 0 ? <option value="">小影自动选模</option> : null}
                                                                {(node.mode === "video" ? generation.models.video : generation.models.image).map((m) => (
                                                                    <option key={m} value={m}>
                                                                        {designModelOptionLabel(generation.config, m)}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                            <button
                                                                type="button"
                                                                className={`lovart-gen-submit-pill ${node.prompt.trim() ? "is-ready" : ""}`}
                                                                disabled={!node.prompt.trim() || node.status === "running"}
                                                                aria-label="开始生成"
                                                                onClick={() =>
                                                                    void executeMediaGeneration({
                                                                        mode: node.mode,
                                                                        prompt: node.prompt,
                                                                        aspect: node.aspect,
                                                                        count: node.count,
                                                                        duration: node.duration,
                                                                        model: node.model,
                                                                        refImageUrl: node.refImage,
                                                                        tailImageUrl: node.tailRefImage,
                                                                        onNodeId: node.id,
                                                                    })
                                                                }
                                                            >
                                                                <Zap size={11} fill="currentColor" />
                                                                <span>{node.prompt.trim() ? "生成" : "15"}</span>
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Floating Doodle Sub-Pill when 涂鸦 is active (`15_dock_doodle.png`) */}
                            {activeTool === "draw" ? (
                                <div className="lovart-doodle-subbar">
                                    <button type="button" className="lovart-doodle-swatch-trigger" onClick={() => setDoodleColorOpen((v) => !v)} aria-label="画笔颜色">
                                        <span style={{ background: brushColor }} />
                                    </button>
                                    {doodleColorOpen ? (
                                        <div className="lovart-doodle-palette">
                                            {DOODLE_SWATCHES.map((sw) => (
                                                <button
                                                    key={sw}
                                                    type="button"
                                                    style={{ background: sw }}
                                                    onClick={() => {
                                                        setBrushColor(sw);
                                                        setDoodleColorOpen(false);
                                                    }}
                                                />
                                            ))}
                                        </div>
                                    ) : null}
                                    <span className="lovart-pill-sep" />
                                    <button type="button" className="lovart-doodle-thickness-btn" onClick={() => setDoodleWidthOpen((v) => !v)} aria-label="画笔粗细面板" title="点击拖动滑杆">
                                        <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                                            <path d="M2 3.5H12" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
                                            <path d="M2 7H12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                                            <path d="M2 10.8H12" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
                                        </svg>
                                    </button>
                                    <input type="number" min={1} max={64} value={brushWidth} onChange={(e) => setBrushWidth(Math.max(1, Math.min(64, Number(e.target.value) || 1)))} className="lovart-doodle-px-input" aria-label="画笔粗细像素" />
                                    <span style={{ fontSize: 12, color: "var(--art-muted)" }}>Px</span>
                                    {doodleWidthOpen ? (
                                        <div className="lovart-doodle-palette" style={{ left: 32, padding: "8px 12px" }}>
                                            <input type="range" min={1} max={64} value={brushWidth} onChange={(e) => setBrushWidth(Number(e.target.value))} style={{ width: 92 }} aria-label="画笔粗细滑杆" />
                                        </div>
                                    ) : null}
                                </div>
                            ) : null}

                            {/* Bottom-Center Floating Dock (`选择 | 评论 | 涂鸦 | 图像生成 v`) */}
                            <div className="art-bottom-dock is-lovart-dock" role="toolbar" aria-label="画布工具栏">
                                <button type="button" className={`art-dock-btn ${activeTool === "select" || activeTool === "pan" ? "is-active" : ""}`} onClick={() => setActiveTool(activeTool === "select" ? "pan" : "select")}>
                                    {activeTool === "pan" ? <Hand size={15} /> : <MousePointer2 size={15} />}
                                    <span>{activeTool === "pan" ? "平移" : "选择"}</span>
                                </button>

                                <button
                                    type="button"
                                    className={`art-dock-btn ${activeTool === "comment" ? "is-active" : ""}`}
                                    aria-pressed={activeTool === "comment"}
                                    onClick={() => {
                                        if (activeTool === "comment") {
                                            setActiveTool("select");
                                        } else {
                                            setActiveTool("comment");
                                            setRightPanel("comments");
                                        }
                                    }}
                                >
                                    <MessageCircle size={15} />
                                    <span>评论</span>
                                </button>

                                <button type="button" className={`art-dock-btn ${activeTool === "draw" ? "is-active" : ""}`} aria-pressed={activeTool === "draw"} onClick={() => setActiveTool(activeTool === "draw" ? "select" : "draw")}>
                                    <Pencil size={15} />
                                    <span>涂鸦</span>
                                </button>

                                <span className="art-dock-divider" />

                                <div className="art-dock-split art-popover-anchor">
                                    <button type="button" className="art-dock-btn" onClick={() => spawnGeneratorNode(dockGenMode)}>
                                        {dockGenMode === "video" ? <Film size={15} /> : dockGenMode === "font" ? <Type size={15} /> : <ImagePlus size={15} />}
                                        <span>{dockGenMode === "video" ? "视频生成" : dockGenMode === "font" ? "字体生成" : "图像生成"}</span>
                                    </button>
                                    <button type="button" className="art-dock-chevron" aria-label="生图画布菜单" aria-expanded={dockGenMenuOpen} onClick={() => setDockGenMenuOpen((v) => !v)}>
                                        <ChevronDown size={13} />
                                    </button>
                                    {dockGenMenuOpen ? (
                                        <div className="art-popover-menu art-popover-up art-popover-right" style={{ minWidth: 168 }}>
                                            <button type="button" className="art-popover-item" onClick={() => spawnGeneratorNode("image")}>
                                                <ImagePlus size={14} />
                                                <span style={{ flex: 1 }}>图像生成</span>
                                                <kbd>A</kbd>
                                            </button>
                                            <button type="button" className="art-popover-item" onClick={() => spawnGeneratorNode("video")}>
                                                <Film size={14} />
                                                <span style={{ flex: 1 }}>视频生成</span>
                                                <kbd>S</kbd>
                                            </button>
                                            <button type="button" className="art-popover-item" onClick={() => spawnGeneratorNode("font")}>
                                                <Type size={14} />
                                                <span style={{ flex: 1 }}>字体生成</span>
                                            </button>
                                        </div>
                                    ) : null}
                                </div>
                            </div>

                            {/* Bottom-Right 5-Control Utility Bar (`画布背景 / 图层 / 生成文件 / 小地图 | 100%`) */}
                            <ArtBottomRightBar
                                stageBg={stageColorInput}
                                onStageBgChange={(hex) => {
                                    setStageBg(hex);
                                    store.getState().setState({ dirty: true });
                                }}
                                rightPanel={rightPanel}
                                onToggleRightPanel={(tab) => setRightPanel((curr) => (curr === tab ? null : tab))}
                                showMinimap={showMinimap}
                                onToggleMinimap={() => setShowMinimap((v) => !v)}
                                zoom={zoom}
                                onZoomChange={(nextZoom) => store.getState().setViewport({ zoom: nextZoom })}
                                onFitAll={fitStageToPage}
                                onAutoArrange={() => void handleCanvasCommand("auto-arrange")}
                                allPages={allPages}
                                pageIndex={pageIndex}
                                generatorNodes={generatorNodes}
                            />

                            {/* 17-Item Right-Click Context Menu (`27_canvas_context_menu.png`) */}
                            {contextMenu ? <ArtCanvasContextMenu x={contextMenu.x} y={contextMenu.y} hasSelection={selected.length > 0} onAction={(cmd) => void handleCanvasCommand(cmd)} /> : null}

                            {/* Toast (`图片上传成功` etc.) */}
                            {notice ? (
                                <div className="lovart-top-toast" role="status">
                                    <span className="lovart-toast-check">✓</span>
                                    <span>{notice}</span>
                                </div>
                            ) : null}
                        </main>

                        {/* Right-Side 280px Docked Panel (`图层 + 历史记录` / `生成文件` / `评论`) */}
                        {rightPanel ? (
                            <ArtRightDockedPanel
                                tab={rightPanel}
                                onClose={() => setRightPanel(null)}
                                store={store}
                                page={page}
                                selectedIds={selectedIds}
                                generatorNodes={generatorNodes}
                                onSelectGeneratorNode={(id) => {
                                    const target = generatorNodes.find((n) => n.id === id);
                                    if (target) store.getState().setViewport({ panX: -target.x, panY: -target.y });
                                }}
                                onRemoveGeneratorNode={(id) => setGeneratorNodes((prev) => prev.filter((n) => n.id !== id))}
                                objectVersions={objectVersions}
                                onSaveVersion={() => {
                                    if (!page) return;
                                    setObjectVersions((prev) => [
                                        { id: createDesignId("ver"), targetName: page.name || activeTitle, pageId: page.id, createdAt: new Date().toISOString(), snapshot: JSON.parse(JSON.stringify(page)) as DesignPage },
                                        ...prev,
                                    ]);
                                    flashNotice("已保存历史记录快照");
                                }}
                                onRestoreVersion={(ver) => {
                                    if (!document) return;
                                    const idx = document.pages.findIndex((p) => p.id === ver.pageId);
                                    if (idx >= 0) {
                                        const nextPages = document.pages.map((p, i) => (i === idx ? (JSON.parse(JSON.stringify(ver.snapshot)) as DesignPage) : p));
                                        store.getState().loadDocument({ ...document, pages: nextPages }, { remoteId: store.getState().remoteId, revision: store.getState().revision });
                                        store.getState().setState({ dirty: true });
                                        flashNotice("已恢复历史版本");
                                    }
                                }}
                                tasks={generatedTasks}
                                onInsertTask={(task) => {
                                    if (!task.previewUrl) return;
                                    const outputId = task.outputs?.find((o) => o.materializedAssetId)?.materializedAssetId;
                                    const src = outputId ? resolveResourceUrl(outputId, resourceFileUrl(outputId)) : task.previewUrl;
                                    if (task.previewKind === "video") store.getState().addVideo({ src, assetId: outputId });
                                    else store.getState().addImage({ src, assetId: outputId });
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
                                onSendCommentsToXiaoying={() => {
                                    if (!comments.length) return;
                                    const summary = comments.map((c, i) => `批注 ${i + 1}：${c.text}`).join("；");
                                    void runAssistant(`请根据画布上的反馈批注直接优化改稿：${summary}`);
                                }}
                                exportingPsd={exportingPsd}
                                onExportPsd={() => {
                                    const targetEls = selected.length >= 2 ? selected : page?.elements || [];
                                    void exportCanvasLayersToPsd(targetEls, safeArtExportName(document?.title || "Untitled"));
                                }}
                            />
                        ) : null}
                    </div>
                </div>
            ) : null}

            {/* Standalone Asset Picker Modal */}
            {standaloneAssetPickerOpen ? (
                <Suspense fallback={null}>
                    <AssetPickerModal
                        open
                        onClose={() => setStandaloneAssetPickerOpen(false)}
                        onInsert={(assets) => {
                            insertAssets(assets);
                            setStandaloneAssetPickerOpen(false);
                        }}
                    />
                </Suspense>
            ) : null}

            {/* Modals */}
            <DesignArtModals
                modal={activeModal}
                onClose={() => setActiveModal(null)}
                activeTitle={activeTitle}
                activePage={page}
                allPages={allPages}
                documentId={documentId}
                onAddArtboard={handleAddArtboard}
                onAddWebReference={(url, title, selectForRound) => {
                    setReferences((prev) => [{ id: createDesignId("ref"), name: title, kind: "document", src: "", url, selectedForRound: selectForRound, createdAt: new Date().toISOString() }, ...prev]);
                    setDrawerTab("references");
                    setDrawerOpen(true);
                }}
                onClipImage={(src, name, insert, width, height) => {
                    if (!src) return;
                    setReferences((prev) => [{ id: createDesignId("ref"), name: name || "网页图片", kind: "image", src, url: src, selectedForRound: true, createdAt: new Date().toISOString() }, ...prev.filter((item) => item.src !== src)]);
                    if (insert) store.getState().addImage({ src, naturalWidth: width, naturalHeight: height });
                }}
                customFonts={customFonts}
                onImportFont={async (file) => {
                    const family = file.name.replace(/\.(ttf|otf|woff2?)$/i, "");
                    const buf = await file.arrayBuffer();
                    const face = new FontFace(family, buf);
                    await face.load();
                    globalThis.document?.fonts?.add(face);
                    setCustomFonts((prev) => [{ id: createDesignId("font"), family, fileName: file.name, addedAt: new Date().toISOString() }, ...prev]);
                    flashNotice(`字体「${family}」已加载`);
                }}
                onToggleRemoveFont={(id) => setCustomFonts((prev) => prev.map((f) => (f.id === id ? { ...f, removed: !f.removed } : f)))}
                objectVersions={objectVersions}
                onSaveObjectVersion={() => {
                    if (!page) return;
                    setObjectVersions((prev) => [{ id: createDesignId("ver"), targetName: page.name || activeTitle, pageId: page.id, createdAt: new Date().toISOString(), snapshot: JSON.parse(JSON.stringify(page)) as DesignPage }, ...prev]);
                }}
                onRestoreObjectVersion={(ver) => {
                    if (!document) return;
                    const idx = document.pages.findIndex((p) => p.id === ver.pageId);
                    if (idx >= 0) {
                        const nextPages = document.pages.map((p, i) => (i === idx ? (JSON.parse(JSON.stringify(ver.snapshot)) as DesignPage) : p));
                        store.getState().loadDocument({ ...document, pages: nextPages }, { remoteId: store.getState().remoteId, revision: store.getState().revision });
                        store.getState().setState({ dirty: true });
                    }
                }}
                onDeleteObjectVersion={(id) => setObjectVersions((prev) => prev.filter((v) => v.id !== id))}
                onInsertImageDataUrl={(dataUrl, width, height, name) => {
                    const anchor = primarySelected || selected[0] || (page?.elements[0] ?? null);
                    const displayW = anchor ? Math.round(anchor.width) : Math.min(520, width);
                    const displayH = Math.max(48, Math.round((displayW * height) / Math.max(1, width)));
                    const slot = anchor ? findNonOverlappingRightSlot(page?.elements || [], anchor, displayW, displayH) : { x: 40, y: 40, width: displayW, height: displayH };
                    const mId = store.getState().addImage({ src: dataUrl, naturalWidth: width, naturalHeight: height });
                    if (mId) {
                        store.getState().updateElement(mId, {
                            name: name || "样机合成",
                            x: slot.x,
                            y: slot.y,
                            width: slot.width,
                            height: slot.height,
                        });
                        store.getState().select(mId);
                        persistLargeRasterElementInBackground(mId, dataUrl, name || "样机合成", width, height);
                    }
                    flashNotice("样机合成已放置在原图右侧");
                }}
                onRunAiMockup={async (baseUrl, designUrl, surfaceWarp) => {
                    const anchorImg = primarySelected?.kind === "image" ? primarySelected : (page?.elements || []).find((el): el is Extract<DesignElement, { kind: "image" }> => el.kind === "image");
                    await executeMediaGeneration({
                        mode: "image",
                        model: effectiveImageModel || undefined,
                        prompt: `商业实物样机高真实感合成。第 1 张参考图是实物载体底图，第 2 张参考图是需要贴合的平面设计图案。请将第 2 张图案自然透视弯曲、沿着第 1 张实物表面${surfaceWarp === "cylinder" ? "圆柱曲面弧度" : surfaceWarp === "fabric" ? "织物起伏褶皱" : "材质纹理"}精准融合并匹配真实环境高光阴影，保持载体其余部分与背景完全不变。`,
                        refImageUrls: [baseUrl, designUrl],
                        skipSelectionAutoAttach: true,
                        insertedLayerName: `${anchorImg?.name || "设计"}_AI实物样机`,
                        ...(anchorImg ? { liveTask: { targetEl: anchorImg, title: "AI 实物样机融合", stageText: "AI 融合材质纹理与曲面光影..." } } : {}),
                    });
                }}
                webLayout={webLayout}
                onSaveWebLayout={(cfg) => {
                    setWebLayout(cfg);
                    store.getState().setState({ dirty: true });
                }}
                speakerNote={page ? speakerNotesByPage[page.id] || "" : ""}
                onSaveSpeakerNote={(note) => {
                    if (!page) return;
                    setSpeakerNotesByPage((prev) => ({ ...prev, [page.id]: note }));
                    store.getState().setState({ dirty: true });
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
                onGenerateTypographyImage={(prompt) => void executeMediaGeneration({ mode: "font", prompt, aspect: "1:1" })}
                onAddStyledText={(text, fontFamily, color, fontSize) => store.getState().addText({ text, fontFamily, color, fontSize })}
                onNavigateAudio={() => navigate("/plugins/design/audio/tts")}
                skills={skills}
                pinnedSkillIds={pinnedSkillIds}
                onToggleSkill={(skillId) => setPinnedSkillIds((ids) => (ids.includes(skillId) ? ids.filter((id) => id !== skillId) : [...ids, skillId]))}
                toolbarVisibility={toolbarVisibility}
                onToggleToolbarItem={(key) => setToolbarVisibility((prev) => ({ ...prev, [key]: prev[key] === false ? true : false }))}
            />

            {imagePreview ? (
                <CanvasImagePreview
                    src={resolveResourceUrl(imagePreview.src, imagePreview.src)}
                    storageKey={extractArtResourceStorageKey(imagePreview.src, imagePreview.assetId)}
                    alt={imagePreview.name || "画布图片"}
                    onClose={() => setImagePreview(null)}
                />
            ) : null}

            <LocalProjectsSlideOver
                open={localProjectsOpen}
                onClose={() => setLocalProjectsOpen(false)}
                projects={projectList}
                activeDocumentId={documentId}
                onOpenProject={(id) => navigate(`/art/canvas/${id}`)}
                onRefresh={() => void loadProjects()}
                onDeleteProject={(project) => void removeProject(project)}
            />

            <AppModal title="删除项目" open={Boolean(confirmDeleteProject)} onCancel={() => setConfirmDeleteProject(null)} okText="删除项目" okButtonProps={{ danger: true }} confirmLoading={deletingProject} onOk={() => void confirmRemoveProject()}>
                <p>确认删除「{confirmDeleteProject?.title}」？此操作不可撤销。</p>
            </AppModal>
            <AppModal title="重命名项目" open={Boolean(renameTarget)} onCancel={() => setRenameTarget(null)} okText="保存" okButtonProps={{ disabled: !renameInput.trim() }} onOk={() => void commitRenameProject()}>
                <Input autoFocus value={renameInput} maxLength={80} placeholder="项目名称" onChange={(event) => setRenameInput(event.target.value)} onPressEnter={() => void commitRenameProject()} />
            </AppModal>

            {error ? <Alert className="art-alert" type="warning" showIcon title={error} closable onClose={() => setError("")} /> : null}
        </div>
    );
}

function deriveArtElementOriginBadge(element: DesignElement): { kind: "original" | "generated" | "tool"; tag: string; label: string } {
    const raw = (element.name || "").trim();
    if (!raw) {
        return { kind: "original", tag: "原图", label: element.kind === "video" ? "原视频" : element.kind === "text" ? "文字" : "原图" };
    }
    const stripped = raw.replace(/^原(?:图|视频)[_·\s]?/, "");
    // Check generated & processed markers FIRST so derived layers (even if named after an original) are never mislabeled as 原图
    if (/^(?:AI|Agent生成)|_AI实物|AI扩图|AI实物|AI生成|AI视频|AI字体|AI精准编辑|AI消除/i.test(stripped)) {
        return {
            kind: "generated",
            tag: "AI 生成",
            label: stripped,
        };
    }
    if (/(?:_去背|_扩图|_超清|_消除|_多角度|_改字|_移位|_GIF|_矢量化|_拆层|^拆层_|_实物|_样机|样机合成|_快捷改图|精准编辑|消除修补|调色|裁剪|旋转翻转|SVG|文字标题|主角|背景底图|前景透明层|点缀装饰|拆层|图层\d+)/i.test(stripped)) {
        return {
            kind: "tool",
            tag: "工具产物",
            label: stripped,
        };
    }
    if (/^原(?:图|视频)(?:[_·\s]|$)/.test(raw)) {
        return { kind: "original", tag: "原图", label: stripped || "原图" };
    }
    return { kind: "original", tag: "原图", label: raw };
}

function ArtElement({
    element,
    zoom,
    selected,
    previewFilter,
    onPointerDown,
    onResize,
    onImageNaturalSize,
    onDuplicate,
}: {
    element: DesignElement;
    zoom: number;
    selected: boolean;
    previewFilter?: string;
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>, element: DesignElement) => void;
    onResize: (event: ReactPointerEvent<HTMLButtonElement>, element: DesignElement) => void;
    onImageNaturalSize?: (element: DesignElement, naturalWidth: number, naturalHeight: number) => void;
    onDuplicate: () => void;
}) {
    const style = {
        left: element.x * zoom,
        top: element.y * zoom,
        width: element.width * zoom,
        height: element.height * zoom,
        transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
        opacity: element.opacity,
        filter: previewFilter,
        zIndex: element.zIndex,
    };

    const originInfo = element.kind === "image" || element.kind === "video" ? deriveArtElementOriginBadge(element) : null;
    const badgeToneClass = originInfo?.kind === "generated" ? "is-generated" : originInfo?.kind === "tool" ? "is-tool" : "is-original";

    const metaStrip = selected ? (
        <div className="lovart-el-meta-strip" onPointerDown={(e) => e.stopPropagation()}>
            <span className="lovart-el-meta-left">
                {originInfo ? <span className={`lovart-el-origin-pill ${badgeToneClass}`}>{originInfo.tag}</span> : <ImageIcon size={11} />}
                <span className="lovart-el-origin-name" title={element.name || ""}>
                    {originInfo ? originInfo.label : element.name || (element.kind === "text" ? "Text" : "Image")}
                </span>
                <button type="button" onClick={onDuplicate} title="复制对象">
                    <Copy size={11} />
                </button>
            </span>
            <span className="lovart-el-meta-dim">
                {Math.round(element.width)} × {Math.round(element.height)}
            </span>
        </div>
    ) : originInfo ? (
        <div className="lovart-el-always-label" aria-hidden="true">
            <span className={`lovart-el-origin-pill ${badgeToneClass}`}>{originInfo.tag}</span>
            <span className="lovart-el-origin-name">{originInfo.label}</span>
        </div>
    ) : null;

    const cornerHandles =
        selected && !element.locked ? (
            <>
                <span className="lovart-corner-dot is-tl" />
                <span className="lovart-corner-dot is-tr" />
                <span className="lovart-corner-dot is-bl" />
                <button type="button" className="art-resize-handle lovart-corner-dot is-br" aria-label="调整图层尺寸" onPointerDown={(event) => onResize(event, element)} />
            </>
        ) : null;

    if (element.kind === "image") {
        const storageKey = extractArtResourceStorageKey(element.src, element.assetId);
        const src = resolveResourceUrl(element.src, element.src);
        const handleImgLoad = (event: ReactSyntheticEvent<HTMLImageElement>) => {
            const nw = event.currentTarget.naturalWidth;
            const nh = event.currentTarget.naturalHeight;
            if (nw > 0 && nh > 0) onImageNaturalSize?.(element, nw, nh);
        };
        const isSvgEl = element.src.startsWith("data:image/svg+xml");
        const isLineartSvg = isSvgEl && /(?:线稿|线框|描边)/.test(element.name || "");
        return (
            <div className={`art-element is-image ${isSvgEl ? "is-svg-element" : ""} ${isLineartSvg ? "is-svg-lineart" : ""} ${selected ? "is-selected" : ""}`} style={style} onPointerDown={(event) => onPointerDown(event, element)}>
                {metaStrip}
                {storageKey ? (
                    <CachedResourceImage storageKey={storageKey} src={src} alt="" style={{ objectFit: element.fit }} draggable={false} eager onLoad={handleImgLoad} />
                ) : (
                    <img src={src} alt="" style={{ objectFit: element.fit }} draggable={false} onLoad={handleImgLoad} />
                )}
                {cornerHandles}
            </div>
        );
    }
    if (element.kind === "video") {
        const src = resolveResourceUrl(element.src, element.src);
        return (
            <div className={`art-element is-video ${selected ? "is-selected" : ""}`} style={style} onPointerDown={(event) => onPointerDown(event, element)}>
                {metaStrip}
                <video src={src} controls playsInline style={{ width: "100%", height: "100%", objectFit: element.fit }} />
                {cornerHandles}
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
                {cornerHandles}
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
            {cornerHandles}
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
        context.moveTo(stroke.points[0]!.x, stroke.points[0]!.y);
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
