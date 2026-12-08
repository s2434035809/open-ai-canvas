import { ImageSizePicker } from "@/components/image-size-picker";
import { useCreationPreferencesStore } from "@/stores/use-creation-preferences-store";
import { workspaceTeamId } from "@/lib/workspace-routes";
import { ImageParameterFields } from "@/components/image-parameter-fields";
import { imageResolutionUsesQuality, imageSizePresets } from "@/lib/image-size-presets";
import { aceternityMotion } from "@/lib/aceternity-motion";
import { createPortal } from "react-dom";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Button, Dropdown, message } from "antd";
import { useWorkspaceTopBarMount } from "@/components/layout/workspace-top-bar-extension";
import { Tooltip } from "@/components/ui/base/tooltip";
import { Reorder, LayoutGroup, motion, useReducedMotion } from "motion/react";
import type { Transition } from "motion/react";
import { type ThinkingLevel, type ThinkingRequest } from "@/lib/text-thinking";
import { ThinkingLevelSlider } from "@/components/thinking-level-slider";
import {
    ArrowUp,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Clapperboard,
    Clock3,
    Film,
    History,
    Image as ImageIcon,
    LoaderCircle,
    Maximize2,
    MessageSquareText,
    Minimize2,
    Orbit,
    Paperclip,
    Plus,
    SlidersHorizontal,
    Sparkles,
    Square,
    Trash2,
    WandSparkles,
    Waves,
    X,
} from "lucide-react";

import { WorkingGlow } from "@/components/ai/working-indicator";
import { formatVideoResolutionLabel as videoResolutionLabel } from "@/lib/video-generation-options";
import { CanvasResourceMentionTextarea } from "@/components/canvas/canvas-resource-mention-textarea";
import { VoiceRecordingButton } from "@/components/conversation/voice-recording-button";
import { HoverBorderGradient } from "@/components/ui/aceternity/hover-border-gradient";
import { SpotlightSurface } from "@/components/ui/aceternity/spotlight-surface";
import { ModelPicker } from "@/components/model-picker";
import { useWorkspaceMobileSheet, WorkspaceResponsivePopover } from "@/components/ui/product/workspace-mobile-sheet";
import { AgentContextRing, AgentPermissionControl } from "@/components/canvas/canvas-cloud-agent-panel-parts";
import type { AgentContextUsageView } from "@/lib/canvas/agent-context-usage";
import type { AgentOutputPreference, AgentPermissionMode } from "@/services/api/agent";
import { CreditSymbol, requestCreditCost } from "@/constant/credits";
import { ASSET_CATEGORY_LABELS } from "@/lib/asset-category";
import { formatShotOrdinal } from "@/lib/shot-label";
import { buildImageResolutionOptions, formatImageResolutionSize, supportsImageResolutionPresets } from "@/lib/image-resolution-tiers";
import { videoDurationConfigForResolution, videoDurationOptions, type ImageCapabilityConfig, type VideoCapabilityConfig } from "@/lib/model-capabilities";
import { preserveVideoSettings as normalizeVideoValue } from "@/lib/media-settings";
import { mediaSettingIssues } from "@/lib/media-settings";
import { MediaSettingsNotice } from "@/components/media-settings-notice";
import { mergedImageCapabilityConfig, type ModelRequirements } from "@/lib/model-selection";
import { imageQualityLabel } from "@/lib/image-quality";
import { modelQuoteDescription, modelQuoteRequest } from "@/lib/model-pricing";
import { quoteModel, type LogicalModelQuote } from "@/services/api/logical-models";
import { modelOptionName, resolveModelChannel, type AiConfig } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";
import { useGenerationBatchLimit, batchQuoteTotal } from "@/lib/generation-batch-limit";
import type { PromptOptimizerProvider } from "@/lib/plugins/plugin-types";
import { type CreationReference } from "./creation-references";
import { hasCreationReferenceDrop, readCreationReferenceDrop, type CreationReferenceDrop } from "./creation-reference-drop";
import { creationAttachmentKind, type CreationAttachment, type CreationMode } from "./creation-assets";
import { countOptions, creationComposerModeOptions, creationHasInput, creationModelCapability, modeLabels, qualityOptions, resolutionOptions, type CreationShotRailEntry } from "./creation-types";
import { creationMessageNeedsResultSync } from "./creation-conversations";
import "./creation-product.css";
import "./creation-scrollbars.css";
import "@/components/canvas/canvas-cloud-agent.css";
import { CreationAttachmentThumbnail, CreationMediaPreviewModal } from "./creation-workspace-messages";

export { CreationHistoryDrawer } from "./creation-workspace-history";
export { CreationMessageView } from "./creation-workspace-messages";
export { CreationEmptyBanner, CreationEmptySuggest, CreationFeaturedWorks } from "./creation-workspace-empty";

const CanvasPromptOptimizerDrawer = lazy(() => import("@/components/canvas/canvas-prompt-optimizer-drawer").then((module) => ({ default: module.CanvasPromptOptimizerDrawer })));

export const creationAssetCategoryLabels: Record<string, string> = { all: "全部素材", ...ASSET_CATEGORY_LABELS };

export function CreationWorkspaceToolbar({
    shots,
    onJumpToShot,
    onNewConversation,
    onOpenHistory,
    onContinueCanvas,
    openingCanvas,
}: {
    shots: CreationShotRailEntry[];
    onJumpToShot: (shot: CreationShotRailEntry) => void;
    onNewConversation: () => void;
    onOpenHistory: () => void;
    onContinueCanvas: () => void;
    openingCanvas: boolean;
}) {
    const [railOpen, setRailOpen] = useState(false);
    const railRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!railOpen) return;
        const onPointerDown = (event: MouseEvent) => {
            if (railRef.current && !railRef.current.contains(event.target as Node)) setRailOpen(false);
        };
        window.addEventListener("mousedown", onPointerDown);
        return () => window.removeEventListener("mousedown", onPointerDown);
    }, [railOpen]);
    const mount = useWorkspaceTopBarMount();
    const toolbar = (
        <header className="creation-thread-toolbar">
            <div className="creation-toolbar-shots" ref={railRef}>
                <button type="button" className="creation-rail-trigger" aria-expanded={railOpen} aria-haspopup="listbox" onClick={() => setRailOpen((open) => !open)}>
                    <Clapperboard />
                    镜头时间线{shots.length > 0 ? <em className="creation-rail-count">{shots.length}</em> : null}
                </button>
                {railOpen ? (
                    <div className="creation-rail-pop" role="listbox" aria-label="镜头时间线">
                        <div className="creation-rail-pop-head">
                            <span className="creation-rail-pop-title">
                                镜头时间线<small>{shots.length ? `共 ${shots.length} 镜` : "空轨道"}</small>
                            </span>
                            <button type="button" className="creation-rail-pop-close" aria-label="关闭镜头列表" onClick={() => setRailOpen(false)}>
                                <X />
                            </button>
                        </div>
                        {shots.length ? (
                            <ol className="creation-rail-list">
                                {shots.map((shot) => {
                                    const resultStatus = shot.result?.status;
                                    const resultNeedsSync = Boolean(shot.result && creationMessageNeedsResultSync(shot.result));
                                    const statusLabel = resultStatus === "done" ? "完成" : resultNeedsSync ? "待同步" : resultStatus === "error" ? "生成失败" : resultStatus === "pending" ? "生成中" : resultStatus === "cancelled" ? "已停止" : "待生成";
                                    return (
                                        <li key={shot.key}>
                                            <button
                                                type="button"
                                                role="option"
                                                aria-selected="false"
                                                className="creation-rail-row"
                                                onClick={() => {
                                                    setRailOpen(false);
                                                    onJumpToShot(shot);
                                                }}
                                            >
                                                <span className="creation-rail-row-shot">{formatShotOrdinal(shot.ordinal - 1)}</span>
                                                <span className="creation-rail-row-prompt">{shot.user.content || "视频镜头"}</span>
                                                <span className={`creation-rail-row-state is-${resultNeedsSync ? "sync" : resultStatus || "idle"}`}>{statusLabel}</span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ol>
                        ) : (
                            <p className="creation-rail-empty">在下方发送一条视频消息，就会自动成为第 1 镜。</p>
                        )}
                    </div>
                ) : null}
            </div>
            <div className="creation-toolbar-actions">
                <Button size="small" loading={openingCanvas} onClick={onContinueCanvas}>
                    画布中继续
                </Button>
                <Tooltip title="新建创作">
                    <button type="button" aria-label="新建创作" className="creation-toolbar-action" onClick={onNewConversation}>
                        <Plus />
                    </button>
                </Tooltip>
                <Tooltip title="历史对话">
                    <button type="button" aria-label="查看历史对话" className="creation-toolbar-action" onClick={onOpenHistory}>
                        <History />
                    </button>
                </Tooltip>
            </div>
        </header>
    );
    if (mount) return createPortal(toolbar, mount);
    if (mount === null) return null;
    return toolbar;
}

type ComposerProps = {
    variant: "empty" | "thread";
    mode: CreationMode;
    prompt: string;
    setPrompt: (value: string) => void;
    busy: boolean;
    generationActive: boolean;
    agentInterjectionStatus?: "queued" | "running" | "waiting_approval";
    stopping?: boolean;
    onStop?: () => void;
    referenceReplacementBusy: boolean;
    referenceDropBusy: boolean;
    onReferenceDrop: (drop: CreationReferenceDrop) => void;
    attachments: CreationAttachment[];
    referenceImageSize?: { width: number; height: number };
    maxReferences: number;
    references: CreationReference[];
    onRemoveAttachment: (id: string) => void;
    onClearAttachments: () => void;
    onClearComposer: () => void;
    onReorderAttachments: (attachments: CreationAttachment[]) => void;
    onReplaceAttachment: (targetAttachmentId: string, replacement: CreationAttachment) => void;
    onReplaceReferenceFiles: (targetAttachmentId: string, files: File[]) => void;
    onPasteFiles: (files: File[]) => void;
    onOpenLibrary: () => void;
    onModeChange: (mode: CreationMode) => void;
    model: string;
    modelRequirements: ModelRequirements;
    videoProfile: VideoCapabilityConfig;
    imageProfile: ImageCapabilityConfig;
    config: AiConfig;
    onModelChange: (value: string) => void;
    ratio: string;
    setRatio: (value: string) => void;
    seconds: string;
    setSeconds: (value: string) => void;
    quality: string;
    setQuality: (value: string) => void;
    imageResolution: string;
    setImageResolution: (value: string) => void;
    imageParameters?: string;
    setImageParameters: (value: string) => void;
    setTransparentBackground: (value: string) => void;
    videoQuality: string;
    setVideoQuality: (value: string) => void;
    count: string;
    setCount: (value: string) => void;
    textStreaming: boolean;
    setTextStreaming: (value: boolean) => void;
    /** 当前模型可选的思考档位；为空时不显示思考控件。 */
    textThinkingLevels: ThinkingLevel[];
    /** 当前生效档位；空字符串表示跟随模型默认且模型没有声明默认值。 */
    textThinkingLevel: ThinkingLevel | "";
    textThinkingRequest: ThinkingRequest;
    setTextThinkingLevel: (value: ThinkingRequest) => void;
    promptOptimizerProvider: PromptOptimizerProvider | null;
    smartCreationAvailable: boolean;
    smartCreationActive: boolean;
    smartCreationPlanning: boolean;
    referencePasteBusy: boolean;
    onToggleSmartCreation: () => void;
    composerFocusRef: RefObject<HTMLTextAreaElement | null>;
    onPromptFocus: () => void;
    placeholderOverride?: string;
    onSubmit: () => void;
    agentPermissionMode: AgentPermissionMode;
    onAgentPermissionChange: (mode: AgentPermissionMode) => void;
    agentOutputPreference: AgentOutputPreference;
    onAgentOutputPreferenceChange: (preference: AgentOutputPreference) => void;
    agentContextView: AgentContextUsageView;
    agentInputError?: string;
    agentImageModel: string;
    agentVideoModel: string;
    agentImageSelectionMode: "preferred" | "fixed";
    agentVideoSelectionMode: "preferred" | "fixed";
    onAgentImageSelectionModeChange: (mode: "preferred" | "fixed") => void;
    onAgentVideoSelectionModeChange: (mode: "preferred" | "fixed") => void;
    onAgentImageModelChange: (value: string) => void;
    onAgentVideoModelChange: (value: string) => void;
    agentImageParameterMode: "auto" | "manual";
    agentVideoParameterMode: "auto" | "manual";
    onAgentImageParameterModeChange: (mode: "auto" | "manual") => void;
    onAgentVideoParameterModeChange: (mode: "auto" | "manual") => void;
    agentMaxCredits: number;
    agentMaxGenerationTasks: number;
    agentMaxVideoSeconds: number;
    onAgentBudgetChange: (key: "maxCredits" | "maxGenerationTasks" | "maxVideoSeconds", value: number) => void;
    agentImageSize: string;
    agentImageQuality: string;
    agentImageCount: number;
    agentVideoSize: string;
    agentVideoQuality: string;
    agentVideoSeconds: number;
    onAgentImageSettingChange: (key: "size" | "quality" | "count", value: string | number) => void;
    onAgentVideoSettingChange: (key: "size" | "quality" | "durationSeconds", value: string | number) => void;
};

type CreationReferenceFilter = "all" | "image" | "video" | "audio" | "file";

const CREATION_PROMPT_MIN_HEIGHT = 48;
const CREATION_PROMPT_MAX_HEIGHT = 300;

function clampCreationPromptHeight(height: number) {
    return Math.min(CREATION_PROMPT_MAX_HEIGHT, Math.max(CREATION_PROMPT_MIN_HEIGHT, Math.ceil(height)));
}

export function CreationComposer(props: ComposerProps) {
    const { t } = useTranslation();
    const mobileSheetContainer = useWorkspaceMobileSheet(props.variant === "empty", props.composerFocusRef);
    const [referenceDragOver, setReferenceDragOver] = useState(false);
    const [previewUrl, setPreviewUrl] = useState("");
    const [previewStorageKey, setPreviewStorageKey] = useState<string | undefined>(undefined);
    const [previewType, setPreviewType] = useState<"image" | "video">("image");
    const [promptOptimizerOpen, setPromptOptimizerOpen] = useState(false);
    const [optimizingPrompt, setOptimizingPrompt] = useState(false);
    const [optimizerPopoverOpen, setOptimizerPopoverOpen] = useState(false);
    const [optimizerMode, setOptimizerMode] = useState<"expand" | "refine" | "model-adapt">("expand");
    const [selectedOptimizerModel, setSelectedOptimizerModel] = useState<string>(() => {
        try {
            return window.localStorage.getItem("aklio.promptOptimizerModel") || "";
        } catch {
            return "";
        }
    });
    const effectiveOptimizerModel = selectedOptimizerModel || props.config.textModel || "";
    const handleOptimizerModelChange = useCallback((nextModel: string) => {
        setSelectedOptimizerModel(nextModel);
        try {
            if (nextModel) window.localStorage.setItem("aklio.promptOptimizerModel", nextModel);
            else window.localStorage.removeItem("aklio.promptOptimizerModel");
        } catch {
            // ignore storage errors
        }
    }, []);
    const [promptHeight, setPromptHeight] = useState(CREATION_PROMPT_MIN_HEIGHT);
    const [referenceFilter, setReferenceFilter] = useState<CreationReferenceFilter>("all");
    const [canDragReferences, setCanDragReferences] = useState(false);
    const [dropTargetReferenceId, setDropTargetReferenceId] = useState<string | null>(null);
    const attachmentTrackRef = useRef<HTMLUListElement>(null);
    const cardDragRef = useRef<{ startX: number; startY: number; moved: boolean } | null>(null);
    const suppressAttachmentClickRef = useRef(false);
    const [trackState, setTrackState] = useState({ canScrollLeft: false, canScrollRight: false, isExpanded: true, isDragging: false });
    const previousAttachmentCountRef = useRef(0);
    const interactionBusy = props.busy || props.referenceReplacementBusy || props.referencePasteBusy || props.referenceDropBusy || props.smartCreationPlanning;
    const stopping = props.mode === "agent" && props.stopping;
    const canStop = props.mode === "agent" && props.generationActive && Boolean(props.onStop);
    const interjecting = props.mode === "agent" && Boolean(props.agentInterjectionStatus);
    const interjectionHint = interjecting
        ? props.attachments.length
            ? "运行中的补充说明只支持文字；附件已保留，请等待本轮结束或停止后发送。"
            : props.agentInterjectionStatus === "waiting_approval"
              ? "补充说明会排入本轮，审批结束后送达，不会自动批准当前计划。"
              : "可补充说明，将在本轮下一步生效；修改模型和偏好将在下一轮生效。"
        : "";
    // 创作页张数等于拆单数，上限按账号同时任务数，硬上限仍为 15。
    const imageBatchLimit = Math.min(15, useGenerationBatchLimit());
    const settingsError =
        props.mode === "agent"
            ? ""
            : mediaSettingIssues(props.config, props.mode, props.model)
                  .map((item) => item.message)
                  .join("；");
    const canSubmit =
        (interjecting ? Boolean(props.prompt.trim()) && !props.attachments.length : creationHasInput(props.mode, props.prompt, props.attachments)) &&
        !interactionBusy &&
        !stopping &&
        !settingsError &&
        (!canStop || interjecting) &&
        !(props.mode === "agent" && !interjecting && props.agentInputError);
    const creditsEnabled = useUserStore((state) => state.features.creditsEnabled);
    const userId = useUserStore((state) => state.user?.id);
    const priceChannel = resolveModelChannel(props.config, props.model);
    // 实际提交单数与 index.tsx 的 taskCount 同样 clamp。
    const imageTaskCount = Math.max(1, Math.min(imageBatchLimit, Math.floor(Number(props.count)) || 1));
    // 服务端按单任务报价，图片按每单 1 张询价，显示时再乘实际单数。
    const quoteRequirements = useMemo(() => (props.mode === "image" ? { ...props.modelRequirements, options: { ...props.modelRequirements.options, count: 1 } } : props.modelRequirements), [props.mode, props.modelRequirements]);
    const quoteRequest = useMemo(
        () => (props.smartCreationActive || props.mode === "agent" ? null : modelQuoteRequest(props.config, props.model, creationModelCapability(props.mode), quoteRequirements)),
        [props.config, props.mode, props.model, quoteRequirements, props.smartCreationActive],
    );
    const [routeQuote, setRouteQuote] = useState<LogicalModelQuote | null>(null);
    const canOptimizePrompt = Boolean(props.promptOptimizerProvider) && (props.mode === "image" || props.mode === "video");
    // 图片套图使用专业规划；视频仍使用普通 Composer 和提示词优化。
    const optimizerReferences = props.references.filter((reference) => reference.active && reference.kind !== "skill");
    const handleInlineOptimizePrompt = useCallback(async () => {
        if (!props.promptOptimizerProvider || optimizingPrompt) return;
        const sourcePrompt = props.prompt.trim();
        if (!sourcePrompt) {
            message.info("请先输入一段画面想法，再点击优化");
            props.composerFocusRef.current?.focus();
            return;
        }
        setOptimizingPrompt(true);
        try {
            const targetProtocol = priceChannel.modelCosts?.find((item) => item.model === modelOptionName(props.model))?.protocol || priceChannel.interfaceType;
            const result = await props.promptOptimizerProvider.optimize({
                prompt: sourcePrompt,
                mode: optimizerMode,
                generationMode: props.mode === "video" ? "video" : "image",
                targetModel: modelOptionName(props.model) || props.model,
                targetProtocol,
                optimizerModel: effectiveOptimizerModel || undefined,
            });
            const nextPrompt = result?.optimizedPrompt?.trim();
            if (nextPrompt) {
                props.setPrompt(nextPrompt);
                message.success(`已用 ${modelOptionName(effectiveOptimizerModel) || "默认文本模型"} 优化提示词`);
            } else {
                message.warning("未返回优化后的提示词，请重试");
            }
        } catch (err) {
            const detail = err instanceof Error ? err.message : "提示词优化失败，请重试";
            message.error(detail);
        } finally {
            setOptimizingPrompt(false);
        }
    }, [effectiveOptimizerModel, optimizerMode, optimizingPrompt, priceChannel.interfaceType, priceChannel.modelCosts, props]);
    const credits = requestCreditCost({
        channelMode: priceChannel.scope === "system" ? "remote" : "local",
        modelCosts: priceChannel.modelCosts,
        model: modelOptionName(props.model),
        count: props.mode === "image" ? imageTaskCount : 1,
        seconds: props.mode === "video" ? props.seconds : 1,
        capability: creationModelCapability(props.mode),
        config: props.config,
        requirements: props.modelRequirements,
    });
    useEffect(() => {
        if (!userId || !creditsEnabled || !quoteRequest) {
            setRouteQuote(null);
            return;
        }
        const controller = new AbortController();
        setRouteQuote(null);
        quoteModel(quoteRequest, controller.signal)
            .then(({ quote }) => setRouteQuote(quote))
            .catch(() => {
                if (!controller.signal.aborted) setRouteQuote(null);
            });
        return () => controller.abort();
    }, [creditsEnabled, quoteRequest, userId]);
    const generationCredits = routeQuote ? batchQuoteTotal(routeQuote.amountMicrocredits, props.mode === "image" ? imageTaskCount : 1) : credits;
    const showCost = creditsEnabled && !props.smartCreationActive && !interjecting && generationCredits !== null && generationCredits !== undefined;
    const formattedCredits = generationCredits?.toLocaleString("zh-CN", { maximumFractionDigits: 6 });
    const actionLabel = stopping
        ? "正在停止"
        : props.referencePasteBusy
          ? "正在添加参考图"
          : props.referenceReplacementBusy
            ? "正在替换参考图"
            : props.smartCreationPlanning
              ? "思考中"
              : interactionBusy
                ? interjecting
                    ? "正在发送补充说明"
                    : props.mode === "agent"
                      ? "思考中"
                      : "生成中"
                : interjecting
                  ? "发送补充说明"
                  : showCost
                    ? `${!userId || routeQuote?.estimated ? "预估" : "消耗"} ${formattedCredits} 积分，发送`
                    : "发送";
    // Once the backend task has been accepted, the task row keeps showing its
    // own progress while this composer is immediately available for another
    // prompt. Only work that still blocks submission owns the spinner.
    const showWorkingSpinner = stopping || (interactionBusy && !canStop) || (props.mode !== "agent" && props.generationActive && !canSubmit);
    const showWorkingGlow = (interactionBusy && !canStop) || (props.mode !== "agent" && props.generationActive && !canSubmit);
    const placeholder = props.mode === "text" || props.mode === "agent" ? "描述你的故事、角色或想继续讨论的创意" : props.mode === "image" ? "描述画面、人物、场景、构图与风格" : "描述镜头内容、运动、光线与节奏";
    const emptyPlaceholder = "输入你的镜头、画面或故事。也可以添加参考图开始创作";
    const imageReferencesSupported = props.imageProfile.references.maxImages > 0;
    const referencesSupported = props.mode === "image" ? imageReferencesSupported : props.mode !== "video" || props.maxReferences > 0;
    const canAddMoreReferences = referencesSupported && props.attachments.length < props.maxReferences;
    const addReferenceLabel = interactionBusy
        ? props.referenceReplacementBusy
            ? "正在替换参考图"
            : props.mode === "agent"
              ? "思考中暂不能添加参考内容"
              : "生成中暂不能添加参考内容"
        : canAddMoreReferences
          ? "添加更多参考内容"
          : `已达到当前模型的参考内容上限（${props.maxReferences} 个）`;
    const handlePromptContentSizeChange = useCallback((naturalHeight: number) => {
        const nextHeight = clampCreationPromptHeight(naturalHeight);
        setPromptHeight((currentHeight) => (currentHeight === nextHeight ? currentHeight : nextHeight));
    }, []);
    const referenceCounts = useMemo(
        () =>
            props.attachments.reduce(
                (counts, attachment) => {
                    const kind = creationAttachmentKind(attachment);
                    counts[kind] += 1;
                    return counts;
                },
                { image: 0, video: 0, audio: 0, file: 0 },
            ),
        [props.attachments],
    );
    const visibleAttachments = useMemo(
        () => (mobileSheetContainer || referenceFilter === "all" ? props.attachments : props.attachments.filter((attachment) => creationAttachmentKind(attachment) === referenceFilter)),
        [mobileSheetContainer, props.attachments, referenceFilter],
    );
    const imageSettingsSupported = props.imageProfile.size.parameter !== "none" || props.imageProfile.quality.supported || imageBatchLimit > 1;
    const updateTrackScrollState = useCallback(() => {
        const track = attachmentTrackRef.current;
        if (!track) return;
        setTrackState((current) => ({
            ...current,
            canScrollLeft: track.scrollLeft > 1,
            canScrollRight: track.scrollLeft + track.clientWidth < track.scrollWidth - 1,
        }));
    }, []);
    const setReferencePanelExpanded = useCallback((isExpanded: boolean) => {
        setTrackState((current) => ({ ...current, isExpanded }));
        if (!isExpanded) setReferenceFilter("all");
    }, []);
    useEffect(() => {
        const hadAttachments = previousAttachmentCountRef.current > 0;
        if (!props.attachments.length) setReferencePanelExpanded(false);
        else if (!hadAttachments) setReferencePanelExpanded(true);
        previousAttachmentCountRef.current = props.attachments.length;
        updateTrackScrollState();
    }, [props.attachments.length, setReferencePanelExpanded, updateTrackScrollState]);
    useEffect(() => {
        const query = window.matchMedia("(hover: hover) and (pointer: fine)");
        const update = () => setCanDragReferences(query.matches);
        update();
        query.addEventListener("change", update);
        return () => query.removeEventListener("change", update);
    }, []);
    useEffect(() => {
        const frame = window.requestAnimationFrame(updateTrackScrollState);
        return () => window.cancelAnimationFrame(frame);
    }, [referenceFilter, trackState.isExpanded, updateTrackScrollState, visibleAttachments.length]);
    const beginCardDrag = (event: PointerEvent<HTMLElement>) => {
        if (event.button !== 0 || interactionBusy || !trackState.isExpanded) return;
        if ((event.target as HTMLElement).closest(".creation-reference-card-remove")) return;
        cardDragRef.current = { startX: event.clientX, startY: event.clientY, moved: false };
    };
    const endCardDrag = (event: PointerEvent<HTMLElement>) => {
        const drag = cardDragRef.current;
        if (!drag) return;
        cardDragRef.current = null;
        if (drag.moved) {
            suppressAttachmentClickRef.current = true;
            window.setTimeout(() => {
                suppressAttachmentClickRef.current = false;
            }, 0);
        }
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        setTrackState((current) => ({ ...current, isDragging: false }));
    };
    const moveCardDrag = (event: PointerEvent<HTMLElement>) => {
        const drag = cardDragRef.current;
        if (!drag || drag.moved) return;
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <= 4) return;
        drag.moved = true;
        setTrackState((current) => ({ ...current, isDragging: true, isExpanded: true }));
    };
    const previewAttachment = (type: "image" | "video", url: string, storageKey?: string) => {
        if (suppressAttachmentClickRef.current || cardDragRef.current?.moved) return;
        setPreviewType(type);
        setPreviewStorageKey(storageKey);
        setPreviewUrl(url);
    };
    const reorderVisibleAttachments = useCallback(
        (next: CreationAttachment[]) => {
            if (referenceFilter === "all") {
                props.onReorderAttachments(next);
                return;
            }
            const visibleIds = new Set(visibleAttachments.map((attachment) => attachment.id));
            const reordered = [...next];
            props.onReorderAttachments(props.attachments.map((attachment) => (visibleIds.has(attachment.id) ? reordered.shift() || attachment : attachment)));
        },
        [props.attachments, props.onReorderAttachments, referenceFilter, visibleAttachments],
    );
    useEffect(() => {
        if (!canOptimizePrompt) setPromptOptimizerOpen(false);
    }, [canOptimizePrompt]);
    useEffect(() => {
        if (props.smartCreationActive) setPromptOptimizerOpen(false);
    }, [props.smartCreationActive]);
    const scrollAttachmentTrack = (direction: -1 | 1) => {
        const track = attachmentTrackRef.current;
        if (!track) return;
        track.scrollBy({ left: direction * Math.max(track.clientWidth * 0.72, 120), behavior: "smooth" });
        window.setTimeout(updateTrackScrollState, 180);
    };
    const imageReferenceAtPoint = (x: number, y: number) => {
        for (const element of document.elementsFromPoint(x, y)) {
            const chip = element.closest<HTMLElement>("[data-mention-reference-id]");
            const referenceId = chip?.dataset.mentionReferenceId;
            const reference = referenceId ? props.references.find((item) => item.id === referenceId) : undefined;
            if (reference?.kind === "image" && reference.attachmentId) return reference;
        }
        return undefined;
    };
    const embedded = props.variant === "empty";
    const clearButton =
        props.prompt.trim() || props.attachments.length || props.references.some((reference) => reference.active) ? (
            <Tooltip title="清空提示词和参考内容">
                <button type="button" className="creation-chat-control is-clear" onClick={props.onClearComposer} disabled={interactionBusy} aria-label="清空提示词和参考内容">
                    <Trash2 />
                    <span>清空</span>
                </button>
            </Tooltip>
        ) : null;
    const surface = (
        <SpotlightSurface
            className={`creation-chat-composer is-${props.variant}${referenceDragOver ? " is-reference-drag-over" : ""}`}
            contentClassName="contents"
            spotlightColor={embedded ? "transparent" : "color-mix(in srgb, var(--user-ink) 12%, transparent)"}
            spotlightRadius={280}
            onDragOver={(event) => {
                if (!hasCreationReferenceDrop(event.dataTransfer)) return;
                if (event.defaultPrevented) {
                    setReferenceDragOver(false);
                    return;
                }
                event.preventDefault();
                event.dataTransfer.dropEffect = interactionBusy ? "none" : "copy";
                setReferenceDragOver(!interactionBusy);
            }}
            onDragLeave={(event) => {
                if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setReferenceDragOver(false);
            }}
            onDrop={(event) => {
                setReferenceDragOver(false);
                // 引用标签已处理的文件替换不能再追加一遍。
                if (event.defaultPrevented || !hasCreationReferenceDrop(event.dataTransfer)) return;
                event.preventDefault();
                event.stopPropagation();
                if (interactionBusy) return;
                const drop = readCreationReferenceDrop(event.dataTransfer);
                if (drop) props.onReferenceDrop(drop);
            }}
        >
            {referenceDragOver || props.referenceDropBusy ? (
                <div className="creation-reference-drop-hint" role="status">
                    {props.referenceDropBusy ? "正在添加参考图…" : "松开添加参考图"}
                </div>
            ) : null}
            <div className="creation-chat-writing-surface">
                <div className="creation-chat-editor">
                    <div className="creation-chat-editor-input" style={props.variant === "empty" ? { height: promptHeight } : undefined}>
                        <CanvasResourceMentionTextarea
                            ref={props.composerFocusRef}
                            value={props.prompt}
                            references={props.references}
                            mentionMenuWidth={400}
                            mentionMenuLabels={{ connected: t("create.references.currentTitle") }}
                            sendOnEnter
                            onFocus={props.onPromptFocus}
                            onChange={props.setPrompt}
                            onSubmit={props.onSubmit}
                            onContentSizeChange={props.variant === "empty" ? handlePromptContentSizeChange : undefined}
                            containerClassName={`creation-chat-mention-container${props.variant === "empty" ? " h-full" : ""}`}
                            className="creation-chat-mention-editor creation-scrollbar"
                            style={{ color: "var(--creation-text)", height: "auto", maxHeight: "min(320px, 35dvh)" }}
                            placeholder={props.placeholderOverride || (props.variant === "empty" ? emptyPlaceholder : placeholder)}
                            aria-label="创作提示词，可使用 @ 引用当前参考内容或技能；回车发送，Shift+回车换行"
                            spellCheck
                            disabled={interactionBusy}
                            activeDropReferenceId={dropTargetReferenceId}
                            onPasteFiles={props.onPasteFiles}
                            onReferenceFilesDrop={(reference, files) => {
                                const target = props.references.find((item) => item.id === reference.id);
                                if (target?.attachmentId) props.onReplaceReferenceFiles(target.attachmentId, files);
                            }}
                        />
                    </div>
                    {props.attachments.length || referencesSupported ? (
                        <div className={`creation-reference-panel${trackState.isExpanded ? " is-expanded" : ""}${props.attachments.length ? " has-attachments" : ""}`} aria-busy={interactionBusy}>
                            {trackState.isExpanded ? (
                                <div className="creation-reference-panel-header">
                                    <div className="creation-reference-filter-tabs" role="group" aria-label="筛选参考内容">
                                        {(
                                            [
                                                { id: "all", label: "全部", count: props.attachments.length },
                                                { id: "image", label: "图片", count: referenceCounts.image },
                                                { id: "video", label: "视频", count: referenceCounts.video },
                                                { id: "audio", label: "音频", count: referenceCounts.audio },
                                                { id: "file", label: "文件", count: referenceCounts.file },
                                            ] as const
                                        ).map((filter) => (
                                            <button key={filter.id} type="button" aria-pressed={referenceFilter === filter.id} className={referenceFilter === filter.id ? "is-active" : undefined} onClick={() => setReferenceFilter(filter.id)}>
                                                {filter.label}
                                                {filter.count ? ` (${filter.count})` : ""}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="creation-reference-panel-actions">
                                        {props.attachments.length ? (
                                            <button type="button" onClick={props.onClearAttachments} disabled={interactionBusy}>
                                                清空全部素材
                                            </button>
                                        ) : null}
                                        <Tooltip title="收起素材面板">
                                            <button type="button" className="creation-reference-panel-collapse" onClick={() => setReferencePanelExpanded(false)} aria-label="收起素材面板">
                                                <Minimize2 aria-hidden="true" />
                                            </button>
                                        </Tooltip>
                                    </div>
                                </div>
                            ) : null}
                            <div className="creation-reference-track-wrapper">
                                <div className="creation-reference-stack-shell">
                                    {trackState.canScrollLeft ? (
                                        <button type="button" className="creation-reference-track-button is-left" onClick={() => scrollAttachmentTrack(-1)} aria-label="向左浏览参考内容" title="向左浏览参考内容">
                                            <ChevronLeft aria-hidden="true" />
                                        </button>
                                    ) : null}
                                    <Reorder.Group<CreationAttachment[]>
                                        as="ul"
                                        ref={attachmentTrackRef}
                                        className={`creation-reference-track${trackState.isExpanded ? " is-expanded" : ""}${trackState.isDragging ? " is-dragging" : ""}${visibleAttachments.length ? "" : " is-empty"}`}
                                        axis="x"
                                        values={visibleAttachments}
                                        onReorder={reorderVisibleAttachments}
                                        layoutScroll
                                        role="list"
                                        aria-label="参考内容轨道"
                                        onScroll={updateTrackScrollState}
                                    >
                                        {visibleAttachments.map((item) => (
                                            <Reorder.Item<CreationAttachment>
                                                key={item.id}
                                                value={item}
                                                layout="position"
                                                drag={trackState.isExpanded && canDragReferences && !interactionBusy}
                                                className="creation-reference-stack-card"
                                                onPointerDown={beginCardDrag}
                                                onPointerMove={moveCardDrag}
                                                onPointerUp={endCardDrag}
                                                onPointerCancel={endCardDrag}
                                                onDragStart={() => {
                                                    setDropTargetReferenceId(null);
                                                    setTrackState((current) => ({ ...current, isDragging: true, isExpanded: true }));
                                                }}
                                                onDrag={(_, info) => {
                                                    if (creationAttachmentKind(item) !== "image") return;
                                                    const target = imageReferenceAtPoint(info.point.x, info.point.y);
                                                    setDropTargetReferenceId(target?.attachmentId !== item.id ? target?.id || null : null);
                                                }}
                                                onDragEnd={(_, info) => {
                                                    const target = creationAttachmentKind(item) === "image" ? imageReferenceAtPoint(info.point.x, info.point.y) : undefined;
                                                    setDropTargetReferenceId(null);
                                                    setTrackState((current) => ({ ...current, isDragging: false, isExpanded: true }));
                                                    if (target?.attachmentId && target.attachmentId !== item.id) props.onReplaceAttachment(target.attachmentId, item);
                                                }}
                                            >
                                                <CreationAttachmentThumbnail item={item} onPreview={previewAttachment} onRemove={props.onRemoveAttachment} />
                                            </Reorder.Item>
                                        ))}
                                        {!visibleAttachments.length && props.attachments.length ? <li className="creation-reference-filter-empty">该类型暂无参考内容</li> : null}
                                        {referencesSupported ? (
                                            <li className="creation-reference-add-slot">
                                                <Tooltip title={addReferenceLabel}>
                                                    <button type="button" className="creation-reference-add-button" onClick={props.onOpenLibrary} disabled={interactionBusy || !canAddMoreReferences} aria-label={addReferenceLabel}>
                                                        <Plus aria-hidden="true" />
                                                        <span>参考内容</span>
                                                    </button>
                                                </Tooltip>
                                            </li>
                                        ) : null}
                                    </Reorder.Group>
                                    {trackState.canScrollRight ? (
                                        <button type="button" className="creation-reference-track-button is-right" onClick={() => scrollAttachmentTrack(1)} aria-label="向右浏览参考内容" title="向右浏览参考内容">
                                            <ChevronRight aria-hidden="true" />
                                        </button>
                                    ) : null}
                                    {!trackState.isExpanded && props.attachments.length ? (
                                        <Tooltip title="查看全部">
                                            <button type="button" className="creation-reference-panel-expand" onClick={() => setReferencePanelExpanded(true)} aria-label={`查看全部 ${props.attachments.length} 个参考内容`} aria-expanded="false">
                                                <Maximize2 aria-hidden="true" />
                                            </button>
                                        </Tooltip>
                                    ) : null}
                                </div>
                            </div>
                        </div>
                    ) : null}
                    {interjectionHint ? (
                        <p role="status" style={{ color: "var(--creation-muted)", fontSize: "var(--fs-label)" }}>
                            {interjectionHint}
                        </p>
                    ) : props.mode === "agent" && props.agentInputError ? (
                        <p className="creation-agent-error" role="alert">
                            {props.agentInputError}
                        </p>
                    ) : null}
                </div>
            </div>
            <footer className="creation-chat-dock">
                <div className="creation-chat-controls">
                    {referencesSupported ? (
                        <Tooltip title={addReferenceLabel}>
                            <button type="button" className="creation-chat-control creation-mobile-attach" onClick={props.onOpenLibrary} disabled={interactionBusy || !canAddMoreReferences} aria-label={addReferenceLabel}>
                                <Paperclip aria-hidden="true" />
                            </button>
                        </Tooltip>
                    ) : null}
                    {!workspaceTeamId ? <ModePicker mode={props.mode} variant={props.variant} onModeChange={props.onModeChange} /> : null}
                    {canOptimizePrompt ? (
                        <div className="creation-chat-control creation-prompt-optimizer-control" style={{ padding: 0, gap: 0, overflow: "hidden" }}>
                            <Tooltip title={`直接优化提示词（当前模型：${modelOptionName(effectiveOptimizerModel) || "默认文本模型"}）`}>
                                <button
                                    type="button"
                                    style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 5,
                                        height: "100%",
                                        padding: "0 8px 0 10px",
                                        border: 0,
                                        background: "transparent",
                                        color: "inherit",
                                        font: "inherit",
                                        cursor: "pointer",
                                    }}
                                    onClick={() => void handleInlineOptimizePrompt()}
                                    aria-label="优化提示词"
                                    aria-busy={optimizingPrompt}
                                    disabled={props.smartCreationActive || interactionBusy || optimizingPrompt}
                                >
                                    {optimizingPrompt ? <LoaderCircle size={14} style={{ width: 14, height: 14, flexShrink: 0 }} className="animate-spin" /> : <WandSparkles size={14} style={{ width: 14, height: 14, flexShrink: 0 }} />}
                                    <span>{optimizingPrompt ? "优化中" : "优化"}</span>
                                </button>
                            </Tooltip>
                            <span style={{ width: 1, height: 14, background: "var(--user-border-strong)", opacity: 0.7 }} aria-hidden="true" />
                            <WorkspaceResponsivePopover
                                mobileSheet={props.variant === "empty"}
                                sheetTitle="提示词优化设置"
                                open={optimizerPopoverOpen}
                                onOpenChange={setOptimizerPopoverOpen}
                                trigger="click"
                                placement="topLeft"
                                content={
                                    <div className="creation-optimizer-settings" style={{ width: 268, display: "flex", flexDirection: "column", gap: 10, padding: "2px 0" }}>
                                        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                                            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--user-ink)" }}>优化提示词模型</span>
                                            <ModelPicker
                                                config={props.config}
                                                value={effectiveOptimizerModel}
                                                onChange={handleOptimizerModelChange}
                                                capability="text"
                                                placeholder="选择优化用文本模型"
                                                showSelectedPrice={false}
                                                showOptionPrices={false}
                                                variant="creation"
                                                mobileSheet={props.variant === "empty"}
                                            />
                                        </div>
                                        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                                            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--user-ink)" }}>优化方式</span>
                                            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                                                {(
                                                    [
                                                        { key: "expand", label: "扩展想法" },
                                                        { key: "refine", label: "精炼细节" },
                                                        { key: "model-adapt", label: "适配模型" },
                                                    ] as const
                                                ).map((item) => (
                                                    <button
                                                        key={item.key}
                                                        type="button"
                                                        onClick={() => setOptimizerMode(item.key)}
                                                        style={{
                                                            height: 28,
                                                            borderRadius: 8,
                                                            border: optimizerMode === item.key ? "1px solid var(--miora-brand, #fa7014)" : "1px solid var(--user-border-strong)",
                                                            background: optimizerMode === item.key ? "color-mix(in srgb, var(--miora-brand, #fa7014) 14%, transparent)" : "var(--user-surface-muted)",
                                                            color: optimizerMode === item.key ? "var(--miora-brand, #fa7014)" : "var(--user-ink-muted)",
                                                            fontSize: 12,
                                                            fontWeight: optimizerMode === item.key ? 600 : 500,
                                                            cursor: "pointer",
                                                        }}
                                                    >
                                                        {item.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                }
                            >
                                <button
                                    type="button"
                                    style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        height: "100%",
                                        padding: "0 8px 0 6px",
                                        border: 0,
                                        background: "transparent",
                                        color: "inherit",
                                        cursor: "pointer",
                                    }}
                                    aria-label="设置提示词优化模型与方式"
                                    disabled={props.smartCreationActive || interactionBusy || optimizingPrompt}
                                >
                                    <ChevronDown style={{ width: 13, height: 13 }} />
                                </button>
                            </WorkspaceResponsivePopover>
                        </div>
                    ) : null}
                    <ModelPicker
                        config={props.config}
                        value={props.model}
                        onChange={props.onModelChange}
                        capability={creationModelCapability(props.mode)}
                        requirements={props.modelRequirements}
                        className="creation-model-picker"
                        placeholder={`选择${props.mode === "agent" ? "对话" : modeLabels[props.mode]}模型`}
                        showSelectedPrice={false}
                        showOptionPrices
                        variant="creation"
                        mobileSheet={props.variant === "empty"}
                    />
                    {props.mode === "agent" ? (
                        <>
                            <AgentExecutionSettings {...props} />
                            <AgentPermissionControl mode={props.agentPermissionMode} onChange={props.onAgentPermissionChange} />
                        </>
                    ) : null}
                    {!props.smartCreationActive && (props.mode === "video" || (props.mode === "image" && imageSettingsSupported)) ? (
                        <GenerationSettingsMenu {...props} />
                    ) : props.smartCreationActive ? (
                        <span className="creation-chat-control creation-chat-control-agent-lock" aria-label="智能创作已接管生成参数">
                            Agent 参数已接管
                        </span>
                    ) : null}
                    {props.mode === "video" ? (
                        <DurationMenu profile={props.videoProfile} seconds={props.seconds} resolution={props.videoQuality} protocol={priceChannel.interfaceType} onChange={props.setSeconds} mobileSheet={props.variant === "empty"} />
                    ) : null}
                    {props.mode === "text" ? (
                        <>
                            <Tooltip title={interactionBusy ? "生成中，此开关将在下次发送时生效" : props.textStreaming ? "流式输出已开启" : "流式输出已关闭"}>
                                <button type="button" className="creation-chat-control creation-stream-control" aria-pressed={props.textStreaming} disabled={interactionBusy} onClick={() => props.setTextStreaming(!props.textStreaming)}>
                                    <Waves />
                                    <span>流式</span>
                                    {props.textStreaming ? <span className="size-1.5 rounded-full bg-blue-400 shrink-0 shadow-sm" /> : null}
                                </button>
                            </Tooltip>
                            <ThinkingControl levels={props.textThinkingLevels} value={props.textThinkingRequest} resolvedLevel={props.textThinkingLevel} onChange={props.setTextThinkingLevel} disabled={interactionBusy} />
                        </>
                    ) : null}
                    {clearButton}
                </div>
                <div className="creation-submit-wrap">
                    {showCost ? (
                        <span className="creation-submit-cost" title={routeQuote ? modelQuoteDescription(routeQuote) : undefined}>
                            <CreditSymbol />
                            <span>{routeQuote?.estimated ? `预估:${formattedCredits}` : formattedCredits}</span>
                        </span>
                    ) : null}
                    {props.mode === "agent" ? (
                        <span className={props.variant === "empty" && (props.agentContextView.phase === "idle" || props.agentContextView.phase === "unknown") ? "creation-context-unmeasured" : undefined}>
                            <AgentContextRing view={props.agentContextView} surface="creation" iconOnly />
                        </span>
                    ) : null}
                    <VoiceRecordingButton className="creation-voice-trigger" disabled={interactionBusy} onTranscribed={(text) => props.setPrompt(props.prompt.trim() ? `${props.prompt} ${text}` : text)} />
                    {canStop ? (
                        <Button type="text" className="creation-submit is-icon-only" disabled={stopping || props.busy} onClick={props.onStop} aria-label={stopping ? "正在停止" : "停止生成"} title={stopping ? "正在停止" : "停止生成"}>
                            <span className="creation-submit-action" aria-hidden>
                                {stopping ? <LoaderCircle className="size-4 animate-spin" /> : <Square className="size-4" fill="currentColor" />}
                            </span>
                        </Button>
                    ) : null}
                    <Button
                        type="text"
                        className="creation-submit is-icon-only"
                        disabled={stopping || interactionBusy || !canSubmit}
                        style={
                            {
                                position: "relative",
                                color: "var(--user-ink)",
                            } as CSSProperties
                        }
                        onClick={interactionBusy ? undefined : props.onSubmit}
                        aria-label={actionLabel}
                        title={!canStop && !stopping && !canSubmit && !interactionBusy ? "输入创作想法后即可生成" : actionLabel}
                    >
                        {showWorkingGlow ? <WorkingGlow active color="var(--creation-text)" radius="999px" /> : null}
                        <span className="creation-submit-action" aria-hidden>
                            {showWorkingSpinner ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
                        </span>
                    </Button>
                </div>
            </footer>
            {props.mode === "image" || props.mode === "video" ? (
                <MediaSettingsNotice
                    config={{ ...props.config, model: props.model }}
                    capability={props.mode}
                    onChange={(field, value) => {
                        if (field === "size") props.setRatio(value);
                        else if (field === "quality") props.setQuality(value);
                        else if (field === "imageResolution") props.setImageResolution(value);
                        else if (field === "imageParameters") props.setImageParameters(value);
                        else if (field === "count") props.setCount(value);
                        else if (field === "videoSeconds") props.setSeconds(value);
                        else if (field === "vquality") props.setVideoQuality(value);
                    }}
                />
            ) : null}
            <CreationMediaPreviewModal
                url={previewUrl}
                storageKey={previewStorageKey}
                type={previewType}
                onClose={() => {
                    setPreviewUrl("");
                    setPreviewStorageKey(undefined);
                }}
            />
        </SpotlightSurface>
    );

    const composer = embedded ? (
        surface
    ) : (
        <HoverBorderGradient as="div" duration={2.2} containerClassName="creation-composer-shell" className="creation-composer-shell-inner">
            {surface}
        </HoverBorderGradient>
    );

    if (!promptOptimizerOpen) return composer;

    return (
        <Suspense fallback={composer}>
            <CanvasPromptOptimizerDrawer
                open={promptOptimizerOpen}
                prompt={props.prompt}
                generationMode={props.mode === "video" ? "video" : "image"}
                targetModel={modelOptionName(props.model) || props.model}
                targetProtocol={priceChannel.modelCosts?.find((item) => item.model === modelOptionName(props.model))?.protocol || priceChannel.interfaceType}
                config={props.config}
                optimizerModel={props.config.textModel}
                references={optimizerReferences}
                provider={props.promptOptimizerProvider}
                onClose={() => setPromptOptimizerOpen(false)}
                onApply={props.setPrompt}
            >
                {composer}
            </CanvasPromptOptimizerDrawer>
        </Suspense>
    );
}

function ModePicker({ mode, variant, onModeChange }: { mode: CreationMode; variant: "empty" | "thread"; onModeChange: (mode: CreationMode) => void }) {
    const triggerRef = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const [popupStyle, setPopupStyle] = useState<CSSProperties>();
    const syncPopupStyle = useCallback(() => {
        const trigger = triggerRef.current;
        if (!trigger) return;
        const width = trigger.offsetWidth;
        const style = window.getComputedStyle(trigger);
        setPopupStyle({ width, minWidth: width, fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight, "--creation-mode-font-size": style.fontSize, "--creation-mode-font-weight": style.fontWeight } as CSSProperties);
    }, []);
    useEffect(() => {
        const trigger = triggerRef.current;
        if (!trigger || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(syncPopupStyle);
        observer.observe(trigger);
        return () => observer.disconnect();
    }, [syncPopupStyle]);
    const icons = { agent: <Sparkles />, image: <ImageIcon />, video: <Film /> };
    const modeItems = creationComposerModeOptions.map((item) => ({ ...item, icon: icons[item.key] }));
    const activeItem = modeItems.find((item) => item.key === mode) || modeItems[0];
    const selectMode = (key: string) => {
        if (key === "agent" || key === "image" || key === "video") {
            setOpen(false);
            if (key !== mode) onModeChange(key);
        }
    };
    const menuItems = modeItems.map((item) => ({
        key: item.key,
        icon: item.icon,
        label: <span className="creation-mode-menu-item">{item.label}</span>,
    }));
    return (
        <div className="creation-mode-dropdown" data-active-mode={mode}>
            <Dropdown
                open={open}
                onOpenChange={(nextOpen) => {
                    if (nextOpen) syncPopupStyle();
                    setOpen(nextOpen);
                }}
                trigger={["click"]}
                menu={{ items: menuItems, selectedKeys: [mode], onClick: ({ key }) => selectMode(String(key)) }}
                placement={variant === "thread" ? "topLeft" : "bottomLeft"}
                autoAdjustOverflow
                arrow={false}
                classNames={{ root: "creation-mode-menu" }}
                styles={{ root: popupStyle }}
                getPopupContainer={() => document.body}
            >
                <button ref={triggerRef} type="button" className="creation-mode-select" aria-haspopup="menu" aria-expanded={open} aria-label={`创作方式：${activeItem.label}`}>
                    {activeItem.icon}
                    <span>{activeItem.label}</span>
                    <ChevronDown aria-hidden="true" />
                </button>
            </Dropdown>
        </div>
    );
}

const creationModeItems: { mode: CreationMode; icon: ReactNode; label: string }[] = [
    { mode: "video", icon: <Film />, label: "视频" },
    { mode: "image", icon: <ImageIcon />, label: "图片" },
    { mode: "text", icon: <MessageSquareText />, label: "文本" },
];

type CreationModeKey = CreationMode | "agent";

const homeModeOptions: { mode: CreationModeKey; icon: ReactNode; label: string }[] = workspaceTeamId ? creationModeItems.filter((item) => item.mode === "text") : [...creationModeItems, { mode: "agent", icon: <Orbit />, label: "Agent" }];

const folderTabLeadingSpring = { type: "spring", stiffness: 540, damping: 42, mass: 0.6 } as const;
const folderTabTrailingSpring = { type: "spring", stiffness: 280, damping: 32, mass: 0.8 } as const;

export function CreationModeCard({
    mode,
    agentActive,
    onModeChange,
    onAgentSelect,
    children,
}: {
    mode: CreationMode;
    agentActive: boolean;
    onModeChange: (mode: CreationMode) => void;
    onAgentSelect: () => void;
    headerAction?: ReactNode;
    children: ReactNode;
}) {
    const reducedMotion = useReducedMotion();
    const activeKey: CreationModeKey = agentActive ? "agent" : mode;
    const activeIndex = homeModeOptions.findIndex((item) => item.mode === activeKey);
    const [slide, setSlide] = useState({ index: activeIndex, direction: 0 });
    if (slide.index !== activeIndex) setSlide({ index: activeIndex, direction: Math.sign(activeIndex - slide.index) });
    const step = 100 / homeModeOptions.length;
    const tabTransition: Transition = reducedMotion
        ? { duration: 0 }
        : {
              left: slide.direction < 0 ? folderTabLeadingSpring : folderTabTrailingSpring,
              right: slide.direction > 0 ? folderTabLeadingSpring : folderTabTrailingSpring,
          };
    return (
        <HoverBorderGradient as="div" duration={2.2} containerClassName="creation-mode-card" className="creation-mode-card-inner">
            <div className="creation-mode-folder" role="group" aria-label="创作模式" data-active-mode={activeKey} style={{ "--creation-mode-count": homeModeOptions.length } as CSSProperties}>
                <motion.span className="creation-mode-folder-tab" aria-hidden initial={false} animate={{ left: `${activeIndex * step}%`, right: `${(homeModeOptions.length - 1 - activeIndex) * step}%` }} transition={tabTransition}>
                    <CreationModeFolderWing side="start" />
                    <CreationModeFolderWing side="end" />
                </motion.span>
                {homeModeOptions.map(({ mode: next, icon, label }) => (
                    <button
                        key={next}
                        type="button"
                        className="creation-mode-folder-button"
                        data-mode={next}
                        aria-pressed={activeKey === next}
                        aria-label={next === "agent" ? label : `${label}生成`}
                        onClick={() => {
                            if (next === activeKey) return;
                            if (next === "agent") onAgentSelect();
                            else onModeChange(next);
                        }}
                    >
                        {icon}
                        <span>{label}</span>
                        {next === "agent" && <i className="creation-mode-spark" aria-hidden />}
                    </button>
                ))}
            </div>
            <div className="creation-mode-panel">{children}</div>
        </HoverBorderGradient>
    );
}

function CreationModeFolderWing({ side }: { side: "start" | "end" }) {
    return (
        <svg className={`creation-mode-folder-wing is-${side}`} viewBox="0 0 30 48" preserveAspectRatio="none" aria-hidden focusable="false">
            <path d="M30 0H28C14 0 14 48 0 48H30Z" />
        </svg>
    );
}

function CreationModeTabs({ mode, onModeChange, orientation = "horizontal" }: { mode: CreationMode; onModeChange: (mode: CreationMode) => void; orientation?: "horizontal" | "vertical" }) {
    const reducedMotion = useReducedMotion();
    const indicator = (pressed: boolean) => (pressed ? <motion.span layoutId={`creation-mode-indicator-${orientation}`} className="creation-mode-indicator" aria-hidden transition={reducedMotion ? { duration: 0 } : aceternityMotion.spring.dock} /> : null);
    return (
        <LayoutGroup id={`creation-mode-tabs-${orientation}`}>
            <div className="creation-mode-tabs" role="group" aria-label="创作模式" data-active-mode={mode} data-orientation={orientation} style={{ gridTemplateColumns: orientation === "vertical" ? "minmax(0, 1fr)" : "repeat(3, minmax(0, 1fr))" }}>
                {creationModeItems.map((item) => (
                    <button key={item.mode} type="button" className="creation-mode-button" data-mode={item.mode} aria-pressed={item.mode === mode} aria-label={`${item.label}生成`} onClick={() => onModeChange(item.mode)}>
                        {indicator(item.mode === mode)}
                        {item.icon}
                        <span>{item.label}</span>
                    </button>
                ))}
            </div>
        </LayoutGroup>
    );
}

function AgentExecutionSettings(props: ComposerProps) {
    const [open, setOpen] = useState(false);
    const syncStatus = useCreationPreferencesStore((state) => state.syncStatus);
    const boundedNumber = (value: string, fallback: number, max: number) => Math.max(0, Math.min(max, Number.isFinite(Number(value)) ? Number(value) : fallback));
    return (
        <WorkspaceResponsivePopover
            mobileSheet={props.variant === "empty"}
            sheetTitle="Agent 创作偏好"
            open={open}
            onOpenChange={setOpen}
            trigger="click"
            placement="bottom"
            arrow={false}
            classNames={{ root: "creation-control-popover", container: "creation-control-popover-surface", content: "creation-control-popover-content" }}
            content={
                <div className="creation-agent-settings-menu">
                    <p className="creation-agent-output-help" role="status">
                        {syncStatus === "synced"
                            ? "偏好已保存到当前账号"
                            : syncStatus === "error"
                              ? "偏好已保存在此浏览器，账号同步暂未完成，联网后会重试"
                              : syncStatus === "saving" || syncStatus === "loading"
                                ? "正在同步账号偏好…"
                                : "偏好已保存在此浏览器"}
                    </p>
                    <section>
                        <h3>输出偏好</h3>
                        <div className="creation-agent-parameter-switch" role="group" aria-label="输出偏好">
                            <button type="button" aria-pressed={props.agentOutputPreference === "concise"} onClick={() => props.onAgentOutputPreferenceChange("concise")}>
                                简洁
                            </button>
                            <button type="button" aria-pressed={props.agentOutputPreference === "detailed"} onClick={() => props.onAgentOutputPreferenceChange("detailed")}>
                                详细
                            </button>
                        </div>
                        <p className="creation-agent-output-help">{props.agentOutputPreference === "concise" ? "直接展示图片和主要信息，完整说明可按需展开。" : "展示完整说明、重要信息和逐图方案。"}</p>
                    </section>
                    <section>
                        <h3>默认图片模型</h3>
                        <ModelPicker
                            config={props.config}
                            value={props.agentImageModel}
                            onChange={props.onAgentImageModelChange}
                            capability="image"
                            className="creation-model-picker"
                            placeholder="选择默认图片模型"
                            fullWidth
                            showSelectedPrice={false}
                            showOptionPrices
                            variant="creation"
                            mobileSheet={props.variant === "empty"}
                        />
                    </section>
                    <section>
                        <h3>默认视频模型</h3>
                        <ModelPicker
                            config={props.config}
                            value={props.agentVideoModel}
                            onChange={props.onAgentVideoModelChange}
                            capability="video"
                            className="creation-model-picker"
                            placeholder="选择默认视频模型"
                            fullWidth
                            showSelectedPrice={false}
                            showOptionPrices
                            variant="creation"
                            mobileSheet={props.variant === "empty"}
                        />
                    </section>
                    <section>
                        <h3>模型选择</h3>
                        <p className="creation-agent-output-help">优先使用所选模型；模型不支持当前素材或规格，或服务明确拒绝且未创建任务时，可在已授权费用内尝试兼容模型。</p>
                        {(["image", "video"] as const).map((kind) => {
                            const image = kind === "image";
                            const value = image ? props.agentImageSelectionMode : props.agentVideoSelectionMode;
                            const change = image ? props.onAgentImageSelectionModeChange : props.onAgentVideoSelectionModeChange;
                            return (
                                <div key={kind}>
                                    <span>{image ? "图片" : "视频"}</span>
                                    <div className="creation-agent-parameter-switch" role="group" aria-label={`${image ? "图片" : "视频"}模型选择`}>
                                        <button type="button" aria-pressed={value === "preferred"} onClick={() => change("preferred")}>
                                            优先使用
                                        </button>
                                        <button type="button" aria-pressed={value === "fixed"} onClick={() => change("fixed")}>
                                            固定模型
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </section>
                    <details className="creation-agent-advanced-preferences">
                        <summary>生成偏好与预算</summary>
                        <div>
                            <section>
                                <h3>执行预算</h3>
                                <div className="creation-agent-budget-grid">
                                    <label>
                                        积分上限
                                        <input type="number" min="0" value={props.agentMaxCredits} onChange={(event) => props.onAgentBudgetChange("maxCredits", boundedNumber(event.target.value, 200, 100000))} />
                                    </label>
                                    <label>
                                        任务上限（0 为不限）
                                        <input type="number" min="0" value={props.agentMaxGenerationTasks} onChange={(event) => props.onAgentBudgetChange("maxGenerationTasks", boundedNumber(event.target.value, 0, 100))} />
                                    </label>
                                    <label>
                                        视频总秒数
                                        <input type="number" min="0" value={props.agentMaxVideoSeconds} onChange={(event) => props.onAgentBudgetChange("maxVideoSeconds", boundedNumber(event.target.value, 30, 3600))} />
                                    </label>
                                </div>
                            </section>
                            <section>
                                <h3>图片参数</h3>
                                <div className="creation-agent-parameter-switch">
                                    <button type="button" aria-pressed={props.agentImageParameterMode === "auto"} onClick={() => props.onAgentImageParameterModeChange("auto")}>
                                        自动
                                    </button>
                                    <button type="button" aria-pressed={props.agentImageParameterMode === "manual"} onClick={() => props.onAgentImageParameterModeChange("manual")}>
                                        手动约束
                                    </button>
                                </div>
                                {props.agentImageParameterMode === "manual" ? (
                                    <div className="creation-agent-budget-grid">
                                        <label>
                                            尺寸/比例
                                            <input value={props.agentImageSize} onChange={(event) => props.onAgentImageSettingChange("size", event.target.value)} />
                                        </label>
                                        <label>
                                            质量
                                            <input value={props.agentImageQuality} onChange={(event) => props.onAgentImageSettingChange("quality", event.target.value)} />
                                        </label>
                                        <label>
                                            数量
                                            <input type="number" min="1" value={props.agentImageCount} onChange={(event) => props.onAgentImageSettingChange("count", Math.max(1, Number(event.target.value) || 1))} />
                                        </label>
                                    </div>
                                ) : null}
                            </section>
                            <section>
                                <h3>视频参数</h3>
                                <div className="creation-agent-parameter-switch">
                                    <button type="button" aria-pressed={props.agentVideoParameterMode === "auto"} onClick={() => props.onAgentVideoParameterModeChange("auto")}>
                                        自动
                                    </button>
                                    <button type="button" aria-pressed={props.agentVideoParameterMode === "manual"} onClick={() => props.onAgentVideoParameterModeChange("manual")}>
                                        手动约束
                                    </button>
                                </div>
                                {props.agentVideoParameterMode === "manual" ? (
                                    <div className="creation-agent-budget-grid">
                                        <label>
                                            画幅
                                            <input value={props.agentVideoSize} onChange={(event) => props.onAgentVideoSettingChange("size", event.target.value)} />
                                        </label>
                                        <label>
                                            清晰度
                                            <input value={props.agentVideoQuality} onChange={(event) => props.onAgentVideoSettingChange("quality", event.target.value)} />
                                        </label>
                                        <label>
                                            时长（秒）
                                            <input type="number" min="1" value={props.agentVideoSeconds} onChange={(event) => props.onAgentVideoSettingChange("durationSeconds", Math.max(1, Number(event.target.value) || 1))} />
                                        </label>
                                    </div>
                                ) : null}
                            </section>
                        </div>
                    </details>
                </div>
            }
        >
            <button type="button" className="creation-chat-control creation-preferences-control" aria-label="Agent 创作偏好" aria-expanded={open}>
                <SlidersHorizontal />
                <span>偏好</span>
            </button>
        </WorkspaceResponsivePopover>
    );
}

function GenerationSettingsMenu(props: ComposerProps) {
    const [open, setOpen] = useState(false);
    // 张数上限与发送时的实际单数保持一致。
    const imageBatchLimit = Math.min(15, useGenerationBatchLimit());
    const activeQualityOptions = props.imageProfile.quality.values.map((value) => qualityOptions.find((item) => item.value === value) || { value, label: imageQualityLabel(value), description: "模型支持的质量/分辨率" });
    const qualityLabel = activeQualityOptions.find((item) => item.value === props.quality)?.label || qualityOptions.find((item) => item.value === props.quality)?.label || props.quality || "自动";
    // 尺寸/比例/分辨率选项取同显示名分组内全部模型的并集，路由模型只决定发送参数。
    const mergedProfile = mergedImageCapabilityConfig(props.config, props.model || props.config.imageModel);
    const usesImageResolutionPicker = props.mode === "image" && supportsImageResolutionPresets(mergedProfile.size);
    const imageResolutionOptions = usesImageResolutionPicker ? buildImageResolutionOptions(mergedProfile.size.values) : [];
    const ratios = props.videoProfile.ratios;
    const referenceImageSize = props.mode === "image" && mergedProfile.size.allowCustom ? props.referenceImageSize : undefined;
    const referenceImageSizeValue = referenceImageSize ? String(referenceImageSize.width) + "x" + String(referenceImageSize.height) : "";
    const referenceImageSizeLabel = referenceImageSize ? String(referenceImageSize.width) + " × " + String(referenceImageSize.height) : "";
    const referenceImageSizeSelected = Boolean(referenceImageSizeValue && props.ratio === referenceImageSizeValue);
    const resolutions = props.mode === "video" ? props.videoProfile.resolutions.map((value) => ({ value: value.replace(/p$/i, ""), label: videoResolutionLabel(value) })) : resolutionOptions;
    const selectReferenceImageSize = () => {
        if (!referenceImageSizeValue) return;
        props.setRatio(referenceImageSizeValue);
    };
    const videoResolutionSupported = props.mode === "video" && resolutions.length > 0;
    const imageSummary = [
        ...(mergedProfile.size.parameter !== "none" ? [referenceImageSizeSelected ? referenceImageSizeLabel : usesImageResolutionPicker ? formatImageResolutionSize(props.ratio, imageResolutionOptions) : props.ratio] : []),
        ...(props.imageProfile.quality.supported ? [qualityLabel] : []),
        ...(imageBatchLimit > 1 ? [props.count] : []),
    ].join(" · ");
    const videoRatioSupported = props.mode === "video" && ratios.length > 0;
    const summary = props.mode === "video" ? [...(videoRatioSupported ? [props.ratio] : []), ...(videoResolutionSupported ? [videoResolutionLabel(props.videoQuality)] : [])].join(" · ") : imageSummary;
    const panel =
        props.mode === "image" && props.imageProfile.parameters ? (
            <div className="creation-parameter-menu max-h-[65vh] overflow-y-auto">
                <ImageParameterFields
                    profile={props.imageProfile}
                    countLimit={imageBatchLimit}
                    config={{ size: props.ratio, quality: props.quality, imageResolution: props.imageResolution, imageParameters: props.imageParameters, count: props.count, transparentBackground: props.config.transparentBackground }}
                    onChange={(key, value) => {
                        const setters = {
                            size: props.setRatio,
                            quality: props.setQuality,
                            imageResolution: props.setImageResolution,
                            imageParameters: props.setImageParameters,
                            count: props.setCount,
                            transparentBackground: props.setTransparentBackground,
                        };
                        setters[key](value);
                    }}
                />
            </div>
        ) : (
            <div className="creation-parameter-menu">
                {props.mode === "image" ? (
                    <ImageSizePicker
                        profile={mergedProfile}
                        size={props.ratio}
                        quality={props.quality}
                        imageResolution={props.imageResolution}
                        onChange={(size, quality, resolution) => {
                            props.setRatio(size);
                            if (quality) props.setQuality(quality);
                            if (resolution) props.setImageResolution(resolution);
                        }}
                    />
                ) : videoRatioSupported ? (
                    <SettingSection title="画幅" value={props.ratio}>
                        <div className="creation-choice-grid is-ratio">
                            {ratios.map((value) => (
                                <button key={value} type="button" aria-pressed={value === props.ratio} className={value === props.ratio ? "is-selected" : ""} onClick={() => props.setRatio(value)}>
                                    <span className="creation-ratio-preview">
                                        <span style={ratioPreviewStyle(value)} />
                                    </span>
                                    <span>{value}</span>
                                </button>
                            ))}
                        </div>
                    </SettingSection>
                ) : null}
                {props.mode === "image" && referenceImageSizeValue ? (
                    <button type="button" className="creation-custom-trigger" onClick={selectReferenceImageSize}>
                        使用参考图尺寸 · {referenceImageSizeLabel}
                    </button>
                ) : null}
                {props.mode === "video" ? (
                    videoResolutionSupported ? (
                        <SettingSection title="清晰度" value={videoResolutionLabel(props.videoQuality)}>
                            <div className="creation-choice-grid is-resolution">
                                {resolutions.map((option) => (
                                    <button key={option.value} type="button" aria-pressed={option.value === props.videoQuality} className={option.value === props.videoQuality ? "is-selected" : ""} onClick={() => props.setVideoQuality(option.value)}>
                                        {option.label}
                                    </button>
                                ))}
                            </div>
                        </SettingSection>
                    ) : null
                ) : (
                    <>
                        {props.imageProfile.quality.supported && !imageResolutionUsesQuality(mergedProfile) ? (
                            <SettingSection title={activeQualityOptions.some((item) => item.value === "1k" || item.value === "2k") ? "分辨率" : "图片质量"} value={qualityLabel}>
                                <div className="creation-choice-grid is-quality">
                                    {activeQualityOptions.map((option) => (
                                        <button key={option.value} type="button" aria-pressed={option.value === props.quality} className={option.value === props.quality ? "is-selected" : ""} onClick={() => props.setQuality(option.value)}>
                                            <span>{option.label}</span>
                                            <small>{option.description}</small>
                                        </button>
                                    ))}
                                </div>
                            </SettingSection>
                        ) : null}
                        {imageBatchLimit > 1 ? (
                            <SettingSection title="生成张数" value={`${props.count} 张`}>
                                <div className="creation-parameter-content">
                                    <div className="creation-choice-grid is-count">
                                        {countOptions
                                            .filter((option) => Number(option) <= imageBatchLimit)
                                            .map((option) => (
                                                <button key={option} type="button" aria-pressed={option === props.count} className={option === props.count ? "is-selected" : ""} onClick={() => props.setCount(option)}>
                                                    {option}
                                                </button>
                                            ))}
                                    </div>
                                    <label className="creation-custom-value">
                                        <span>自定义</span>
                                        <input
                                            inputMode="numeric"
                                            pattern="[0-9]*"
                                            value={props.count}
                                            onChange={(event) => props.setCount(String(Math.max(1, Math.min(imageBatchLimit, Number(event.target.value) || 1))))}
                                            aria-label={`生成张数，范围 1 到 ${imageBatchLimit}`}
                                        />
                                        <em>张</em>
                                    </label>
                                </div>
                            </SettingSection>
                        ) : null}
                    </>
                )}
            </div>
        );
    return (
        <WorkspaceResponsivePopover
            mobileSheet={props.variant === "empty"}
            sheetTitle={props.mode === "video" ? "视频参数" : "图片参数"}
            open={open}
            onOpenChange={setOpen}
            trigger="click"
            placement="bottom"
            arrow={false}
            classNames={{ root: "creation-control-popover", container: "creation-control-popover-surface", content: "creation-control-popover-content" }}
            content={panel}
        >
            <button type="button" className="creation-chat-control creation-generation-control" aria-label={`生成设置：${summary}`}>
                <SlidersHorizontal />
                <span>{summary}</span>
                <ChevronDown className={open ? "is-open" : ""} />
            </button>
        </WorkspaceResponsivePopover>
    );
}

function SettingSection({ title, value, children }: { title: string; value?: string; children: ReactNode }) {
    return (
        <section className="creation-parameter-section">
            <header>
                <h3>{title}</h3>
                {value ? <span>{value}</span> : null}
            </header>
            {children}
        </section>
    );
}

// 首页与 Agent 共用离散档位滑条，保留模型默认意图，不把它提前固化为某个档位。
function ThinkingControl({ levels, value, resolvedLevel, onChange, disabled }: { levels: ThinkingLevel[]; value: ThinkingRequest; resolvedLevel: ThinkingLevel | ""; onChange: (value: ThinkingRequest) => void; disabled: boolean }) {
    if (!levels.length) return null;
    return (
        <div className="creation-thinking-inline">
            <span className="creation-thinking-mobile-label">思考强度</span>
            <ThinkingLevelSlider levels={levels} value={value} resolvedLevel={resolvedLevel} onChange={onChange} disabled={disabled} />
        </div>
    );
}

function DurationMenu({ profile, seconds, resolution, onChange, protocol, mobileSheet = false }: { profile: VideoCapabilityConfig; seconds: string; resolution: string; onChange: (value: string) => void; protocol?: string; mobileSheet?: boolean }) {
    const [open, setOpen] = useState(false);
    const duration = videoDurationConfigForResolution(profile, resolution);
    const value = Number(normalizeVideoValue(profile, { seconds, resolution }, protocol).seconds);
    const presets = duration.selection === "enum" ? videoDurationOptions(profile, resolution) : [];
    const fallbackPreset = presets.length ? presets : [duration.default];
    const min = duration.selection === "range" ? duration.min || 1 : Math.min(...fallbackPreset);
    const max = duration.selection === "range" ? Math.max(min, duration.max || min) : Math.max(...fallbackPreset);
    const step = Math.max(1, duration.step || 1);
    const durationControl =
        duration.selection === "range" ? (
            <>
                <input className="h-8 w-full" style={{ accentColor: "var(--creation-text)" }} type="range" min={min} max={max} step={step} value={value} aria-label="视频时长（秒）" onChange={(event) => onChange(event.target.value)} />
                <div className="flex justify-between px-0.5 text-[var(--fs-tiny)] text-[var(--creation-muted)]">
                    <span>{min}s</span>
                    <span>{max}s</span>
                </div>
                <label className="creation-custom-value is-duration">
                    <span>自定义时长</span>
                    <span className="creation-duration-custom-field">
                        <input
                            type="number"
                            min={min}
                            max={max}
                            step={step}
                            inputMode="numeric"
                            value={seconds}
                            onFocus={(event) => event.currentTarget.select()}
                            onBlur={() => onChange(String(value))}
                            onChange={(event) => onChange(event.target.value)}
                            aria-label="自定义视频时长，单位秒"
                        />
                        <em>秒</em>
                    </span>
                </label>
            </>
        ) : (
            <div className="creation-duration-choices">
                {presets.map((item) => (
                    <button key={item} type="button" className={item === value ? "is-selected" : ""} onClick={() => onChange(String(item))}>
                        {item}s
                    </button>
                ))}
            </div>
        );
    return (
        <WorkspaceResponsivePopover
            mobileSheet={mobileSheet}
            sheetTitle="视频时长"
            open={open}
            onOpenChange={setOpen}
            trigger="click"
            placement="bottom"
            arrow={false}
            classNames={{ root: "creation-control-popover", container: "creation-control-popover-surface", content: "creation-control-popover-content" }}
            content={
                <div className="creation-duration-menu">
                    <div className="creation-duration-heading">
                        <span>时长</span>
                        <strong>{value} 秒</strong>
                    </div>
                    {durationControl}
                </div>
            }
        >
            <button type="button" className="creation-chat-control is-duration" aria-label={`视频时长：${value}秒`}>
                <Clock3 />
                <span>{value}s</span>
                <ChevronDown className={open ? "is-open" : ""} />
            </button>
        </WorkspaceResponsivePopover>
    );
}

function ratioPreviewStyle(value: string) {
    const [width, height] = value.replace("x", ":").split(":").map(Number);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return { width: 10, height: 10 };
    // 画幅容器的可用空间是 14×10；同时计算宽高，避免 CSS 的 max-width/max-height 把宽银幕比例压扁。
    const scale = Math.min(14 / width, 10 / height);
    return { width: Math.max(4, Math.round(width * scale)), height: Math.max(4, Math.round(height * scale)) };
}
