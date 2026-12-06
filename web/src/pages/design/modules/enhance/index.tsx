import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker, useLocation, useNavigate, useOutletContext } from "react-router";
import { Button, Select } from "antd";
import { ArrowDownToLine, ArrowRight, Check, ChevronDown, CircleAlert, Film, Images, LoaderCircle, Lock, Maximize, Plus, RefreshCw, ScanLine, Sparkles, Square, Trash2, Unlock } from "lucide-react";

import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { IconButton } from "@/components/ui/base/buttons";
import { Switch } from "@/components/ui/base/switch";
import { ModelIcon } from "@/components/model-picker";
import { SegmentedControl } from "@/components/ui/base/segmented-control";
import { AppModal } from "@/components/ui/product/app-modal";
import { videoEnhanceProfile, videoEnhanceProviderOptions, videoEnhanceResolutionShortEdge } from "@/lib/canvas/canvas-video-enhance";
import { designModelOptionLabel, pickDefaultDesignModel, useDesignCapabilities } from "@/pages/design/shared/capabilities";
import { CapabilityBanner } from "@/pages/design/shared/capability-banner";
import { emitDesignDocumentsChanged, onDesignDocumentsChanged } from "@/pages/design/shared/design-events";
import { useDesignGeneration } from "@/pages/design/shared/use-design-generation";
import { useDesignHandoffStore, type DesignHandoffItem, type DesignHandoffTarget } from "@/pages/design/shared/use-design-handoff-store";
import type { StudioAssetContext } from "@/pages/design/shell/design-studio-shell";
import { StudioSideRail } from "@/pages/design/shell/studio-side-rail";
import { createDesignDocument, deleteDesignDocument, getDesignDocument, listDesignDocuments, type DesignDocumentSummary } from "@/services/api/design";
import { resourceFileUrl, resourceIdFromStorageKey } from "@/services/api/resources";
import { downloadBrowserMedia } from "@/services/browser-download";
import { useAssetStore } from "@/stores/use-asset-store";
import { EnhanceComparator, type EnhanceComparatorHandle } from "./enhance-comparator";
import { interpolateEnhanceImage, readEnhanceImageResult, readEnhanceReference, readEnhanceSource, readEnhanceVideoResult, releaseEnhanceMedia, restoreEnhanceMedia, uploadEnhanceMedia, type EnhanceMedia } from "./enhance-media";
import {
    DEFAULT_ENHANCE_SETTINGS,
    ENHANCE_PRESETS,
    LOCAL_ENHANCE_LABEL,
    enhanceBytes,
    enhanceDocumentInput,
    enhancePrompt,
    enhanceImageConfig,
    enhanceTargetSize,
    enhanceVideoTargetSize,
    readEnhanceProject,
    storedEnhanceMedia,
    validateEnhanceSource,
    validateEnhanceTarget,
    type EnhanceCompareMode,
    type EnhanceKind,
    type EnhanceSettings,
} from "./enhance-model";

import "./enhance.css";

type PendingSource = { id: string; name: string; file?: File; item?: DesignHandoffItem | InsertAssetPayload };
type Completion = { settings: EnhanceSettings; method: "ai" | "local"; completedAt: string };
type WorkPhase = "idle" | "import" | "generate" | "history" | "asset";

function errorMessage(cause: unknown, fallback: string) {
    return cause instanceof Error ? cause.message : fallback;
}
function shortDate(value: string) {
    return new Date(value).toLocaleDateString("zh-CN", { month: "short", day: "numeric" });
}

export function DesignEnhanceModule() {
    const navigate = useNavigate();
    const location = useLocation();
    const assetContext = useOutletContext<StudioAssetContext>();
    const generation = useDesignGeneration("enhance");
    const capabilities = useDesignCapabilities();
    const consumeHandoff = useDesignHandoffStore((state) => state.consume);
    const [mode, setMode] = useState<EnhanceKind>("image");
    const [settings, setSettings] = useState<EnhanceSettings>({ ...DEFAULT_ENHANCE_SETTINGS });
    const [source, setSource] = useState<EnhanceMedia>();
    const [result, setResult] = useState<EnhanceMedia>();
    const sourceRef = useRef<EnhanceMedia | undefined>(undefined);
    const resultRef = useRef<EnhanceMedia | undefined>(undefined);
    const [completion, setCompletion] = useState<Completion>();
    const [savedId, setSavedId] = useState<string>();
    const [assetSaved, setAssetSaved] = useState(false);
    const [phase, setPhase] = useState<WorkPhase>("idle");
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");
    const [saveError, setSaveError] = useState("");
    const [history, setHistory] = useState<DesignDocumentSummary[]>([]);
    const [historyError, setHistoryError] = useState("");
    const [deleteTarget, setDeleteTarget] = useState<DesignDocumentSummary | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [widthDraft, setWidthDraft] = useState<string | null>(null);
    const [heightDraft, setHeightDraft] = useState<string | null>(null);
    const historyRouteRestored = useRef(false);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [railCollapsed, setRailCollapsed] = useState(false);
    const [compareMode, setCompareMode] = useState<EnhanceCompareMode>("split");
    const [refreshKey, setRefreshKey] = useState(0);
    const [dragOver, setDragOver] = useState(false);
    const [pendingSources, setPendingSources] = useState<PendingSource[]>([]);
    const pendingSourcesRef = useRef<PendingSource[]>([]);
    const [discardDialog, setDiscardDialog] = useState(false);
    const pendingAction = useRef<(() => void) | null>(null);
    const allowNavigation = useRef(false);
    const [mobilePane, setMobilePane] = useState<"stage" | "settings" | "history">("stage");
    const comparator = useRef<EnhanceComparatorHandle>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const operation = useRef<AbortController | null>(null);
    const historyOperation = useRef<AbortController | null>(null);
    const handoffConsumed = useRef(false);
    const autoImportAttempt = useRef<string | undefined>(undefined);
    const busy = phase !== "idle";
    const unsaved = Boolean(completion && !savedId);
    const unsavedRef = useRef(unsaved);
    unsavedRef.current = unsaved;
    const blocker = useBlocker(({ currentLocation, nextLocation }) => unsaved && !allowNavigation.current && currentLocation.pathname !== nextLocation.pathname);
    const updatePendingSources = useCallback((update: (current: PendingSource[]) => PendingSource[]) => {
        const next = update(pendingSourcesRef.current);
        pendingSourcesRef.current = next;
        setPendingSources(next);
    }, []);
    const guardChange = useCallback((action: () => void) => {
        if (operation.current) return;
        if (unsavedRef.current) {
            pendingAction.current = action;
            setDiscardDialog(true);
        } else action();
    }, []);

    const replaceSource = useCallback((next?: EnhanceMedia) => {
        if (sourceRef.current?.url !== next?.url) releaseEnhanceMedia(sourceRef.current);
        sourceRef.current = next;
        setSource(next);
    }, []);
    const replaceResult = useCallback((next?: EnhanceMedia) => {
        if (resultRef.current?.url !== next?.url) releaseEnhanceMedia(resultRef.current);
        resultRef.current = next;
        setResult(next);
    }, []);
    useEffect(
        () => () => {
            operation.current?.abort();
            operation.current = null;
            historyOperation.current?.abort();
            releaseEnhanceMedia(sourceRef.current);
            releaseEnhanceMedia(resultRef.current);
            sourceRef.current = undefined;
            resultRef.current = undefined;
            const pending = pendingSourcesRef.current;
            pendingSourcesRef.current = [];
            if (pending.length)
                useDesignHandoffStore.getState().send(
                    "enhance",
                    pending.flatMap((entry): DesignHandoffItem[] => {
                        if (entry.file) return [{ kind: entry.file.type.startsWith("video/") ? "video" : "image", name: entry.name, file: entry.file, mimeType: entry.file.type }];
                        const item = entry.item;
                        if (!item || (item.kind !== "image" && item.kind !== "video")) return [];
                        return [
                            {
                                kind: item.kind,
                                name: entry.name,
                                storageKey: item.storageKey,
                                dataUrl: "dataUrl" in item ? item.dataUrl : undefined,
                                url: item.url,
                                file: "file" in item ? item.file : undefined,
                                mimeType: item.mimeType,
                                width: item.width,
                                height: item.height,
                            },
                        ];
                    }),
                    "enhance",
                );
            handoffConsumed.current = false;
            autoImportAttempt.current = undefined;
        },
        [],
    );
    useEffect(() => {
        const beforeUnload = (event: BeforeUnloadEvent) => {
            if (unsaved) {
                event.preventDefault();
                event.returnValue = "";
            }
        };
        window.addEventListener("beforeunload", beforeUnload);
        return () => window.removeEventListener("beforeunload", beforeUnload);
    }, [unsaved]);
    useEffect(() => {
        if (!unsaved && blocker.state === "blocked") blocker.proceed();
    }, [unsaved, blocker]);

    const refreshHistory = useCallback(async () => {
        historyOperation.current?.abort();
        const controller = new AbortController();
        historyOperation.current = controller;
        setHistoryLoading(true);
        setHistoryError("");
        try {
            const response = await listDesignDocuments(controller.signal);
            if (!controller.signal.aborted) setHistory(response.items.filter((item) => item.subModule === "enhance").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
        } catch (cause) {
            if (!controller.signal.aborted) setHistoryError(errorMessage(cause, "最近记录读取失败"));
        } finally {
            if (!controller.signal.aborted) setHistoryLoading(false);
        }
    }, []);
    useEffect(() => {
        void refreshHistory();
        return () => historyOperation.current?.abort();
    }, [refreshHistory]);
    useEffect(() => onDesignDocumentsChanged(() => void refreshHistory()), [refreshHistory]);

    const modelOptions = mode === "image" ? generation.models.image : generation.models.video;
    const runningHubWorkflows = useMemo(() => {
        if (!capabilities.available.runninghub) return [];
        return (generation.config.runningHub.workflows || []).filter((w) => {
            const cap = w.capability || generation.config.runningHub.capability || "image";
            return Boolean(w.workflowId?.trim()) && (mode === "image" ? cap === "image" : cap === "video");
        });
    }, [capabilities.available.runninghub, generation.config.runningHub, mode]);
    useEffect(() => {
        setSettings((current) => {
            if (mode === "image" && current.engine === "local") return current;
            if (modelOptions.includes(current.model) || (current.model.startsWith("rh::") && runningHubWorkflows.some((w) => `rh::${w.kind === "app" ? "app" : "workflow"}::${w.workflowId.trim()}` === current.model))) return current;
            const configured = mode === "image" ? generation.config.imageModel : generation.config.videoModel;
            return { ...current, engine: "ai", model: pickDefaultDesignModel(generation.config, modelOptions, "", configured) };
        });
    }, [mode, modelOptions]);
    const videoProfile = useMemo(() => videoEnhanceProfile(generation.config, settings.model), [generation.config, settings.model]);
    useEffect(() => {
        if (mode !== "video") return;
        setSettings((current) => ({
            ...current,
            engine: "ai",
            videoResolution: videoProfile.resolutions.includes(current.videoResolution) ? current.videoResolution : videoProfile.defaultResolution,
            fps: videoProfile.processing.fpsPolicy === "user_select" ? (videoProfile.processing.fpsOptions?.includes(current.fps || 0) ? current.fps : videoProfile.processing.fpsOptions?.[0]) : undefined,
        }));
    }, [mode, videoProfile]);

    const clearResult = useCallback(() => {
        replaceResult();
        setCompletion(undefined);
        setSavedId(undefined);
        setSaveError("");
        setAssetSaved(false);
    }, [replaceResult]);
    const newEnhancement = () => {
        guardChange(() => {
            replaceSource();
            clearResult();
            generation.resetError();
            setError("");
            setNotice("");
            setMobilePane("stage");
        });
    };
    const importSource = useCallback(
        async (pending: PendingSource) => {
            if (operation.current) return;
            const controller = new AbortController();
            operation.current = controller;
            setPhase("import");
            setError("");
            setNotice("");
            generation.resetError();
            let media: EnhanceMedia | undefined;
            try {
                media = pending.file ? await readEnhanceSource(pending.file, controller.signal) : pending.item ? await readEnhanceReference(pending.item, controller.signal) : undefined;
                if (!media) throw new Error("没有可读取的素材");
                controller.signal.throwIfAborted();
                replaceSource(media);
                clearResult();
                setMode(media.kind);
                setMobilePane("stage");
                updatePendingSources((current) => current.filter((item) => item.id !== pending.id));
            } catch (cause) {
                if (media && media !== sourceRef.current) releaseEnhanceMedia(media);
                if (!controller.signal.aborted) setError(errorMessage(cause, "素材导入失败"));
            } finally {
                if (operation.current === controller) {
                    operation.current = null;
                    setPhase("idle");
                }
            }
        },
        [clearResult, replaceSource, generation.resetError, updatePendingSources],
    );
    const enqueueSources = useCallback(
        (items: PendingSource[]) => {
            if (!items.length) return;
            updatePendingSources((current) => [...current, ...items]);
        },
        [updatePendingSources],
    );
    useEffect(() => {
        const pending = pendingSources[0];
        if (source || !pending || operation.current || autoImportAttempt.current === pending.id) return;
        autoImportAttempt.current = pending.id;
        void importSource(pending);
    }, [pendingSources, source, phase, importSource]);
    const importFiles = (files: FileList | File[]) => {
        const list = Array.from(files);
        const supported = list.filter((file) => file.type.startsWith("image/") || file.type.startsWith("video/"));
        const items = supported.map((file) => ({ id: crypto.randomUUID(), name: file.name, file }));
        enqueueSources(items);
        if (sourceRef.current && items.length) guardChange(() => void importSource(items[0]!));
        if (supported.length !== list.length) setError("仅接收图片和视频，其余文件未导入");
    };
    useEffect(() => {
        if (handoffConsumed.current) return;
        handoffConsumed.current = true;
        const items = consumeHandoff("enhance");
        const accepted = items.filter((item) => item.kind === "image" || item.kind === "video");
        updatePendingSources(() => []);
        enqueueSources(accepted.map((item) => ({ id: crypto.randomUUID(), name: item.name || (item.kind === "video" ? "传入视频" : "传入图片"), item })));
        if (accepted.length !== items.length) setError("高清增强接收图片或视频，请先在图片分层中选择单层发送");
    }, [consumeHandoff, enqueueSources, updatePendingSources]);
    useEffect(() => {
        if (!assetContext.assets.length || busy) return;
        const accepted = assetContext.assets.filter((item) => item.kind === "image" || item.kind === "video");
        const items = accepted.map((item) => ({ id: crypto.randomUUID(), name: item.title || "资产库素材", item }));
        assetContext.clearAssets();
        enqueueSources(items);
        if (sourceRef.current && items.length) guardChange(() => void importSource(items[0]!));
        if (accepted.length !== assetContext.assets.length) setError("高清增强仅接收资产库中的图片或视频");
    }, [assetContext, busy, enqueueSources, guardChange, importSource]);

    const target = useMemo(
        () =>
            !source
                ? { width: 0, height: 0 }
                : mode === "image"
                  ? enhanceTargetSize(source.width, source.height, settings.preset, { width: settings.customWidth, height: settings.customHeight })
                  : enhanceVideoTargetSize(source.width, source.height, videoEnhanceResolutionShortEdge(settings.videoResolution)),
        [source, mode, settings.preset, settings.customWidth, settings.customHeight, settings.videoResolution],
    );
    const sourceErrors = source ? validateEnhanceSource(source) : [];
    const videoErrors: string[] = [];
    if (mode === "video" && source && generation.models.video.length) {
        const short = Math.min(source.width, source.height),
            long = Math.max(source.width, source.height);
        if (short < 360 || short > 1080 || long > 1920) videoErrors.push(`当前处理通道要求短边 360–1080 px、长边不超过 1920 px，源片为 ${source.width} × ${source.height}`);
        if ((source.durationMs || 0) > videoProfile.maxSourceSeconds * 1000) videoErrors.push(`当前模型最多支持 ${videoProfile.maxSourceSeconds} 秒源片`);
        if (videoEnhanceResolutionShortEdge(settings.videoResolution) < short) videoErrors.push("目标分辨率不能低于源视频，请选择更高档位");
        if (videoProfile.processing.fpsPolicy === "user_select" && !videoProfile.processing.fpsOptions?.includes(settings.fps || 0)) videoErrors.push("请为该通道选择有效的输出帧率");
    }
    const targetError = source ? validateEnhanceTarget(target, settings.engine === "local") : "";
    const validationErrors = [...sourceErrors, ...videoErrors, ...(targetError ? [targetError] : [])];
    const canGenerate = Boolean(source && !busy && !validationErrors.length && ((mode === "image" && settings.engine === "local") || modelOptions.includes(settings.model)));

    const persistCompletion = async (input: EnhanceMedia, output: EnhanceMedia, completed: Completion, controller: AbortController) => {
        setPhase("history");
        setSaveError("");
        const uploadedSource = await uploadEnhanceMedia(input, controller.signal);
        controller.signal.throwIfAborted();
        replaceSource(uploadedSource);
        const uploadedResult = await uploadEnhanceMedia(output, controller.signal);
        controller.signal.throwIfAborted();
        replaceResult(uploadedResult);
        const saved = await createDesignDocument(enhanceDocumentInput({ version: 1, source: storedEnhanceMedia(uploadedSource), result: storedEnhanceMedia(uploadedResult), ...completed }));
        controller.signal.throwIfAborted();
        setSavedId(saved.id);
        setNotice("增强已完成，记录已保存");
        void refreshHistory();
    };
    const startEnhancement = async () => {
        if (!canGenerate || !source || operation.current) return;
        const controller = new AbortController();
        operation.current = controller;
        setPhase("generate");
        setError("");
        setNotice("");
        clearResult();
        generation.resetError();
        const input = source,
            selected = { ...settings };
        let output: EnhanceMedia | undefined;
        let resultAccepted = false;
        try {
            if (selected.engine === "local" && input.kind === "image") output = await interpolateEnhanceImage(input, target, selected.format, controller.signal);
            else {
                const uploaded = await uploadEnhanceMedia(input, controller.signal);
                controller.signal.throwIfAborted();
                replaceSource(uploaded);
                const isRh = selected.model.startsWith("rh::");
                const [, rhKind, rhId] = isRh ? selected.model.split("::") : ["", "", ""];
                const rhReq = isRh && rhId ? { kind: (rhKind === "app" ? "app" : "workflow") as "app" | "workflow", workflowId: rhId, values: {} } : undefined;
                const mediaResult = await generation.run(
                    input.kind === "image"
                        ? {
                              mode: "image",
                              ...(rhReq ? { runningHub: rhReq } : { model: selected.model, configOverrides: enhanceImageConfig(generation.config, selected.model, target) }),
                              prompt: enhancePrompt(selected, target),
                              referenceImages: [{ id: uploaded.id, name: uploaded.name, type: uploaded.mimeType, dataUrl: uploaded.url, storageKey: uploaded.storageKey, width: uploaded.width, height: uploaded.height, bytes: uploaded.bytes }],
                              metadata: { enhancement: { ...selected, target } },
                              signal: controller.signal,
                          }
                        : {
                              mode: "video",
                              ...(rhReq ? { runningHub: rhReq } : { model: selected.model, configOverrides: { vquality: selected.videoResolution, videoSeconds: String(Math.ceil((uploaded.durationMs || 0) / 1000)) } }),
                              prompt: `视频画质增强（${selected.videoResolution}）`,
                              referenceVideos: [
                                  {
                                      id: uploaded.id,
                                      name: uploaded.name,
                                      type: uploaded.mimeType,
                                      url: uploaded.url,
                                      storageKey: uploaded.storageKey,
                                      width: uploaded.width,
                                      height: uploaded.height,
                                      bytes: uploaded.bytes,
                                      durationMs: uploaded.durationMs,
                                  },
                              ],
                              metadata: {
                                  videoEditOperation: "enhance",
                                  ...(rhReq ? {} : { providerOptions: videoEnhanceProviderOptions(generation.config, { model: selected.model, resolution: selected.videoResolution, fps: selected.fps }) }),
                                  enhancement: { ...selected, target },
                              },
                              signal: controller.signal,
                          },
                );
                if (input.kind === "image") {
                    if (!mediaResult.images?.[0]) throw new Error("系统模型没有返回增强图片，请在任务中心检查通道结果");
                    output = await readEnhanceImageResult(mediaResult.images[0], input.name, selected.format, controller.signal);
                } else {
                    if (!mediaResult.video) throw new Error("系统模型没有返回增强视频，请在任务中心检查通道结果");
                    output = await readEnhanceVideoResult(mediaResult.video, input.name, controller.signal);
                }
            }
            controller.signal.throwIfAborted();
            replaceResult(output);
            resultAccepted = true;
            setCompareMode("split");
            const completed: Completion = { settings: selected, method: selected.engine, completedAt: new Date().toISOString() };
            setCompletion(completed);
            try {
                await persistCompletion(sourceRef.current!, output, completed, controller);
            } catch (cause) {
                if (!controller.signal.aborted) setSaveError(`增强已完成，历史保存失败：${errorMessage(cause, "请重试保存")}`);
            }
        } catch (cause) {
            if (output && !resultAccepted) releaseEnhanceMedia(output);
            if (controller.signal.aborted) setNotice(selected.engine === "local" ? "已停止本机插值" : "已停止当前等待，后台任务取消状态以系统提示为准");
            else setError(errorMessage(cause, "增强失败，请重试"));
        } finally {
            if (operation.current === controller) {
                operation.current = null;
                setPhase("idle");
            }
        }
    };
    const retrySave = async () => {
        if (!source || !result || !completion || operation.current) return false;
        const controller = new AbortController();
        operation.current = controller;
        try {
            await persistCompletion(source, result, completion, controller);
            return true;
        } catch (cause) {
            if (!controller.signal.aborted) setSaveError(`历史保存失败：${errorMessage(cause, "请重试")}`);
            return false;
        } finally {
            if (operation.current === controller) {
                operation.current = null;
                setPhase("idle");
            }
        }
    };
    const confirmDeleteHistory = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await deleteDesignDocument(deleteTarget.id);
            emitDesignDocumentsChanged();
            setHistory((prev) => prev.filter((row) => row.id !== deleteTarget.id));
            if (savedId === deleteTarget.id) {
                replaceSource();
                clearResult();
            }
            setDeleteTarget(null);
        } catch (cause) {
            setHistoryError(errorMessage(cause, "删除增强记录失败"));
        } finally {
            setDeleting(false);
        }
    };
    const openHistory = async (id: string) => {
        if (operation.current) return;
        const controller = new AbortController();
        operation.current = controller;
        setPhase("import");
        setError("");
        setNotice("");
        let original: EnhanceMedia | undefined, enhanced: EnhanceMedia | undefined;
        try {
            const document = await getDesignDocument(id, controller.signal);
            const project = readEnhanceProject(document.doc);
            original = await restoreEnhanceMedia(project.source, controller.signal);
            enhanced = await restoreEnhanceMedia(project.result, controller.signal);
            controller.signal.throwIfAborted();
            replaceSource(original);
            replaceResult(enhanced);
            setMode(project.source.kind);
            setSettings(project.settings);
            setCompletion({ settings: project.settings, method: project.method, completedAt: project.completedAt });
            setSavedId(id);
            setSaveError("");
            setAssetSaved(false);
            setCompareMode("split");
            setMobilePane("stage");
        } catch (cause) {
            if (original && original !== sourceRef.current) releaseEnhanceMedia(original);
            if (enhanced && enhanced !== resultRef.current) releaseEnhanceMedia(enhanced);
            if (!controller.signal.aborted) setError(errorMessage(cause, "历史记录读取失败"));
        } finally {
            if (operation.current === controller) {
                operation.current = null;
                setPhase("idle");
            }
        }
    };
    useEffect(() => {
        const id = (location.state as { enhanceHistoryId?: string } | null)?.enhanceHistoryId;
        if (!id || historyRouteRestored.current) return;
        historyRouteRestored.current = true;
        navigate(location.pathname, { replace: true, state: null });
        void openHistory(id);
    }, [location.pathname, location.state, navigate, openHistory]);
    const saveAsset = async () => {
        if (!result || operation.current || assetSaved) return;
        const controller = new AbortController();
        operation.current = controller;
        setPhase("asset");
        setError("");
        try {
            const uploaded = await uploadEnhanceMedia(result, controller.signal);
            controller.signal.throwIfAborted();
            replaceResult(uploaded);
            const resourceId = resourceIdFromStorageKey(uploaded.storageKey!);
            if (!resourceId) throw new Error("生成资源引用无效");
            const url = resourceFileUrl(resourceId);
            const common = {
                title: uploaded.name,
                coverUrl: uploaded.kind === "image" ? url : "",
                source: "design-studio",
                tags: ["设计工作台", "高清增强"],
                status: "draft" as const,
                metadata: { pluginId: "design-studio", subModule: "enhance", method: completion?.method },
            };
            useAssetStore
                .getState()
                .addAsset(
                    uploaded.kind === "image"
                        ? { ...common, kind: "image", data: { dataUrl: url, storageKey: uploaded.storageKey, width: uploaded.width, height: uploaded.height, bytes: uploaded.bytes, mimeType: uploaded.mimeType } }
                        : { ...common, kind: "video", data: { url, storageKey: uploaded.storageKey, width: uploaded.width, height: uploaded.height, bytes: uploaded.bytes, mimeType: uploaded.mimeType, durationMs: uploaded.durationMs } },
                );
            setAssetSaved(true);
            setNotice("结果已添加到资产库");
        } catch (cause) {
            if (!controller.signal.aborted) setError(errorMessage(cause, "保存到资产库失败"));
        } finally {
            if (operation.current === controller) {
                operation.current = null;
                setPhase("idle");
            }
        }
    };
    const sendResult = (destination: DesignHandoffTarget) => {
        if (!result || busy) return;
        guardChange(() => {
            useDesignHandoffStore.getState().send(
                destination,
                [
                    {
                        kind: result.kind,
                        name: result.name,
                        file: new File([result.blob], result.name, { type: result.mimeType }),
                        storageKey: result.storageKey,
                        width: result.width,
                        height: result.height,
                        mimeType: result.mimeType,
                        metadata: { method: completion?.method, durationMs: result.durationMs },
                    },
                ],
                "enhance",
            );
            allowNavigation.current = true;
            navigate(destination === "art" ? "/art/canvas" : `/plugins/design/${destination}`);
        });
    };
    const selectMode = (next: EnhanceKind) => {
        if (next === mode || busy) return;
        guardChange(() => {
            replaceSource();
            clearResult();
            generation.resetError();
            setMode(next);
            setError("");
            setNotice("");
        });
    };
    const selectModel = (value: string) => setSettings((current) => (value === "__local__" ? { ...current, engine: "local" } : { ...current, engine: "ai", model: value }));
    const phaseLabel = phase === "import" ? "正在读取素材" : phase === "generate" ? (settings.engine === "local" ? "正在本机插值" : "系统模型处理中") : phase === "history" ? "正在保存增强记录" : "正在添加到资产库";
    const continueChange = () => {
        setDiscardDialog(false);
        const action = pendingAction.current;
        pendingAction.current = null;
        if (action) action();
        else if (blocker.state === "blocked") blocker.proceed();
    };
    const stay = () => {
        setDiscardDialog(false);
        pendingAction.current = null;
        if (blocker.state === "blocked") blocker.reset();
    };

    return (
        <div className={`design-enhance is-mobile-${mobilePane}`} aria-label="高清增强工作台">
            <div className="enhance-mobile-navigation">
                <SegmentedControl
                    value={mobilePane}
                    onChange={setMobilePane}
                    options={[
                        { value: "stage", label: "对比舞台" },
                        { value: "settings", label: "增强参数" },
                        { value: "history", label: "最近记录" },
                    ]}
                    block
                    ariaLabel="高清增强面板"
                />
            </div>
            <StudioSideRail title="高清增强" collapsed={railCollapsed} onCollapsedChange={setRailCollapsed} className="enhance-history">
                <div className="enhance-rail-section-label">创作</div>
                <div className="enhance-current-record">
                    <ScanLine size={15} strokeWidth={1.75} />
                    <span>{source?.name || "高清增强"}</span>
                    {result ? <Check size={14} strokeWidth={1.75} /> : null}
                </div>
                <button type="button" className="enhance-rail-new-btn" onClick={newEnhancement} disabled={busy}>
                    <Plus size={14} strokeWidth={1.75} />
                    <span>新建增强</span>
                </button>
                <div className="enhance-section-heading enhance-rail-history-head">
                    <h3>最近记录</h3>
                    <IconButton icon={RefreshCw} size="xs" aria-label="刷新最近增强记录" loading={historyLoading} onClick={() => void refreshHistory()} />
                </div>
                {historyError ? (
                    <p className="enhance-inline-error" role="alert">
                        {historyError}
                    </p>
                ) : null}
                {!historyLoading && !history.length && !historyError ? <p className="enhance-muted">完成增强后，记录会保存在这里</p> : null}
                <div className="enhance-history-list">
                    {history.map((item) => (
                        <div key={item.id} className={`enhance-history-item${savedId === item.id ? " is-active" : ""}`}>
                            <button type="button" className="enhance-history-open" aria-current={savedId === item.id ? "true" : undefined} disabled={busy} onClick={() => guardChange(() => void openHistory(item.id))}>
                                <span>{item.title}</span>
                                <small>
                                    {shortDate(item.updatedAt)} · {item.description}
                                </small>
                            </button>
                            <button type="button" className="enhance-history-delete" aria-label={`删除增强记录 ${item.title}`} title="删除记录" disabled={busy || deleting} onClick={() => setDeleteTarget(item)}>
                                <Trash2 size={13} />
                            </button>
                        </div>
                    ))}
                </div>
            </StudioSideRail>

            <main
                className={`enhance-stage${dragOver ? " is-drag-over" : ""}`}
                onDragOver={(event) => {
                    event.preventDefault();
                    if (!busy) setDragOver(true);
                }}
                onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragOver(false);
                }}
                onDrop={(event) => {
                    event.preventDefault();
                    setDragOver(false);
                    if (!busy) importFiles(event.dataTransfer.files);
                }}
            >
                <header className="enhance-stage-toolbar">
                    <div className="enhance-model-capsule">
                        {settings.engine === "local" && mode === "image" ? <ScanLine size={14} strokeWidth={1.75} /> : <ModelIcon config={generation.config} model={settings.model} />}
                        <span className="enhance-model-label">模型</span>
                        <Select<string>
                            aria-label={mode === "image" ? "选择图片增强引擎与模型" : "选择视频超分模型"}
                            value={settings.engine === "local" && mode === "image" ? "__local__" : settings.model || undefined}
                            placeholder={mode === "image" ? "暂无可用模型" : "暂无视频超分模型"}
                            disabled={busy || (!modelOptions.length && mode === "video")}
                            onChange={selectModel}
                            variant="borderless"
                            popupMatchSelectWidth={320}
                            options={
                                mode === "image"
                                    ? [
                                          ...(runningHubWorkflows.length
                                              ? [
                                                    {
                                                        label: "SeedVR2 / RunningHub 超分工作流",
                                                        options: runningHubWorkflows.map((w) => ({ value: `rh::${w.kind === "app" ? "app" : "workflow"}::${w.workflowId.trim()}`, label: w.title?.trim() || w.workflowId })),
                                                    },
                                                ]
                                              : []),
                                          { label: "系统 AI 图片模型", options: modelOptions.map((model) => ({ value: model, label: designModelOptionLabel(generation.config, model) })) },
                                          { label: "本机处理 · 无 AI 重建", options: [{ value: "__local__", label: "本机快速插值（无 AI 重建）" }] },
                                      ]
                                    : [
                                          ...(runningHubWorkflows.length
                                              ? [
                                                    {
                                                        label: "SeedVR2 / RunningHub 视频超分",
                                                        options: runningHubWorkflows.map((w) => ({ value: `rh::${w.kind === "app" ? "app" : "workflow"}::${w.workflowId.trim()}`, label: w.title?.trim() || w.workflowId })),
                                                    },
                                                ]
                                              : []),
                                          ...modelOptions.map((model) => ({ value: model, label: designModelOptionLabel(generation.config, model) })),
                                      ]
                            }
                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                        />
                    </div>
                    {result ? (
                        <SegmentedControl
                            value={compareMode}
                            onChange={setCompareMode}
                            size="sm"
                            ariaLabel="增强结果比较模式"
                            options={[
                                { value: "split", label: "分屏对比" },
                                { value: "side", label: "并排对比" },
                                { value: "result", label: "仅看增强后" },
                            ]}
                        />
                    ) : null}
                </header>

                <div className="enhance-stage-body">
                    {source ? (
                        <EnhanceComparator ref={comparator} source={source} result={result} mode={compareMode} refreshKey={refreshKey} onPlaybackError={setError} />
                    ) : (
                        <div className="enhance-mona-empty">
                            <div className="enhance-empty-badge" aria-hidden>
                                {mode === "image" ? <Images size={22} strokeWidth={1.7} /> : <Film size={22} strokeWidth={1.7} />}
                            </div>
                            <h2>导入图片或视频</h2>
                            <p className="enhance-empty-sub">从本地或素材库选择素材，开始高清增强。</p>
                            <div className="enhance-import-actions">
                                <button type="button" className="enhance-btn-cobalt" disabled={busy} onClick={() => fileInput.current?.click()}>
                                    <Plus size={15} strokeWidth={2} />
                                    <span>导入本地</span>
                                </button>
                                <button type="button" className="enhance-btn-dark" disabled={busy} onClick={assetContext.openAssetPicker}>
                                    <Images size={15} strokeWidth={1.75} />
                                    <span>素材库</span>
                                </button>
                            </div>
                            <p className="enhance-empty-specs">
                                {mode === "image" ? "JPG、PNG、WebP；最长边 4096 像素，最大 20 MiB。原图宽、高均需至少 128 像素，保留原图随时对比。" : "MP4、WebM；时长不超过 60 秒，源视频短边 360–1080 像素，使用系统视频超分通道。"}
                            </p>
                        </div>
                    )}
                    {phase === "generate" || phase === "import" ? (
                        <div className="enhance-processing" role="status">
                            <LoaderCircle className="enhance-spinner" size={22} strokeWidth={1.75} />
                            <span>{phaseLabel}</span>
                            <small>{phase === "import" ? "正在读取文件的真实尺寸与格式" : settings.engine === "local" ? "高质量阶梯缩放 · 未调用 AI" : "请保持页面打开，系统任务处理中；需要时可取消"}</small>
                        </div>
                    ) : null}
                </div>

                <div className="enhance-stage-footer">
                    {result ? (
                        <div className="enhance-result-status">
                            <span className={`enhance-method-badge${completion?.method === "local" ? " is-local" : ""}`}>
                                {completion?.method === "local" ? LOCAL_ENHANCE_LABEL : `AI 增强 · ${designModelOptionLabel(generation.config, completion?.settings.model || "")}`}
                            </span>
                            <span>
                                实际输出 {result.width} × {result.height} · {enhanceBytes(result.bytes)}
                            </span>
                            {result.width !== target.width || result.height !== target.height ? (
                                <span>
                                    当前目标 {target.width} × {target.height}；显示的是实际返回尺寸
                                </span>
                            ) : null}
                        </div>
                    ) : null}
                    {pendingSources.length ? (
                        <div className="enhance-import-queue">
                            <span>待增强素材（{pendingSources.length}）</span>
                            {pendingSources.map((item) => (
                                <div key={item.id}>
                                    <button type="button" disabled={busy} onClick={() => guardChange(() => void importSource(item))} title={item.name}>
                                        {item.name}
                                    </button>
                                    <IconButton icon={Trash2} size="xs" aria-label={`移除待增强素材 ${item.name}`} disabled={busy} onClick={() => updatePendingSources((current) => current.filter((pending) => pending.id !== item.id))} />
                                </div>
                            ))}
                        </div>
                    ) : null}
                    {source ? (
                        <div className="enhance-dock" aria-label="预览快捷工具">
                            <IconButton icon={Plus} aria-label="替换素材或添加更多素材" title="替换素材" disabled={busy} onClick={() => fileInput.current?.click()} />
                            <Button type="text" size="small" icon={<Images size={15} strokeWidth={1.75} />} disabled={busy} onClick={assetContext.openAssetPicker}>
                                素材库
                            </Button>
                            <span className="enhance-dock-divider" />
                            <IconButton icon={Maximize} aria-label="适应舞台" title="适应舞台" disabled={!source} onClick={() => comparator.current?.fit()} />
                            <Button type="text" size="small" disabled={!source} onClick={() => comparator.current?.actualSize()}>
                                100%
                            </Button>
                            <IconButton
                                icon={RefreshCw}
                                aria-label="刷新预览和最近记录"
                                title="刷新"
                                disabled={busy}
                                onClick={() => {
                                    setError("");
                                    setRefreshKey((current) => current + 1);
                                    void refreshHistory();
                                }}
                            />
                        </div>
                    ) : (
                        <div className="enhance-plus-dock-shell" aria-label="快速导入">
                            <button type="button" className="enhance-plus-dock" aria-label="导入本地图片或视频" title="导入本地" disabled={busy} onClick={() => fileInput.current?.click()}>
                                <Plus size={20} strokeWidth={1.75} />
                            </button>
                        </div>
                    )}
                </div>
                <input
                    ref={fileInput}
                    className="sr-only"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                    multiple
                    onChange={(event) => {
                        if (event.target.files) importFiles(event.target.files);
                        event.target.value = "";
                    }}
                />
            </main>

            <aside className="enhance-inspector" aria-label="增强参数检查器">
                <div className="enhance-inspector-scroll">
                    <div className="enhance-mode-switch" role="group" aria-label="增强素材类型">
                        <button type="button" className={mode === "image" ? "is-active" : ""} aria-pressed={mode === "image"} disabled={busy} onClick={() => selectMode("image")}>
                            <Images size={14} strokeWidth={1.75} />
                            <span>图片</span>
                        </button>
                        <button type="button" className={mode === "video" ? "is-active" : ""} aria-pressed={mode === "video"} disabled={busy} onClick={() => selectMode("video")}>
                            <Film size={14} strokeWidth={1.75} />
                            <span>视频</span>
                        </button>
                    </div>
                    <section className="enhance-inspector-section">
                        {source ? (
                            <>
                                <div className="enhance-section-heading">
                                    <h2>原素材</h2>
                                    <IconButton icon={Trash2} size="xs" aria-label="移除当前原素材" disabled={busy} onClick={newEnhancement} />
                                </div>
                                <div className="enhance-source-card">
                                    {source.kind === "image" ? <img src={source.url} alt="原素材缩略图" /> : <video src={source.url} preload="metadata" muted playsInline />}
                                    <div>
                                        <strong title={source.name}>{source.name}</strong>
                                        <span>
                                            {source.width} × {source.height}
                                        </span>
                                        <span>
                                            {enhanceBytes(source.bytes)}
                                            {source.durationMs ? ` · ${(source.durationMs / 1000).toFixed(1)} 秒` : ""}
                                        </span>
                                        {source.kind === "video" ? <small>{source.fps ? `${source.fps} fps` : "源帧率由处理通道读取"}</small> : null}
                                    </div>
                                </div>
                            </>
                        ) : (
                            <button className="enhance-source-placeholder" type="button" disabled={busy} onClick={() => fileInput.current?.click()}>
                                {mode === "image" ? <Images size={18} strokeWidth={1.6} /> : <Film size={18} strokeWidth={1.6} />}
                                <span>原素材</span>
                            </button>
                        )}
                    </section>
                    {mode === "image" ? (
                        <CapabilityBanner capability="image" compact>
                            尚无系统图片模型。可在左上角选择「本机快速插值（无 AI 重建）」。
                        </CapabilityBanner>
                    ) : (
                        <>
                            <CapabilityBanner capability="video-upscale" compact>
                                尚未配置视频超分通道。请联系管理员配置，或切换到图片增强。
                            </CapabilityBanner>
                            {!capabilities.available["video-upscale"] ? (
                                <Button block size="small" onClick={() => selectMode("image")} disabled={busy}>
                                    切换到图片增强
                                </Button>
                            ) : null}
                        </>
                    )}

                    <section className="enhance-inspector-section">
                        <h2>参数</h2>
                        <div className="enhance-dim-boxes" aria-label="目标输出像素">
                            <div className="enhance-dim-box">
                                <span>W</span>
                                {mode === "image" && source ? (
                                    <input
                                        type="number"
                                        min={128}
                                        max={8192}
                                        aria-label="目标宽度"
                                        disabled={busy}
                                        value={widthDraft ?? (target.width ? String(target.width) : "")}
                                        onChange={(event) => {
                                            const raw = event.target.value;
                                            setWidthDraft(raw);
                                            const n = Math.round(Number(raw));
                                            if (Number.isFinite(n) && n >= 128 && n <= 8192) {
                                                const locked = settings.lockAspect !== false;
                                                const h = locked ? Math.max(128, Math.min(8192, Math.round((n * source.height) / source.width))) : settings.customHeight || target.height;
                                                setSettings((current) => ({ ...current, customWidth: n, customHeight: h }));
                                            }
                                        }}
                                        onBlur={() => {
                                            if (widthDraft !== null) {
                                                const n = Math.round(Number(widthDraft));
                                                if (Number.isFinite(n) && n > 0) {
                                                    const w = Math.max(128, Math.min(8192, n));
                                                    const locked = settings.lockAspect !== false;
                                                    const h = locked ? Math.max(128, Math.min(8192, Math.round((w * source.height) / source.width))) : settings.customHeight || target.height;
                                                    setSettings((current) => ({ ...current, customWidth: w, customHeight: h }));
                                                }
                                                setWidthDraft(null);
                                            }
                                        }}
                                        style={{ width: 64, background: "transparent", border: 0, color: "inherit", fontWeight: 600, fontSize: "inherit", outline: "none" }}
                                    />
                                ) : (
                                    <strong>{target.width || "—"}</strong>
                                )}
                            </div>
                            <button
                                type="button"
                                aria-label={settings.lockAspect !== false ? "已锁定宽高比，点击解锁" : "未锁定宽高比，点击锁定"}
                                title={settings.lockAspect !== false ? "锁定宽高比" : "自由宽高比"}
                                disabled={busy || mode !== "image"}
                                onClick={() => setSettings((current) => ({ ...current, lockAspect: current.lockAspect === false }))}
                                style={{ border: 0, background: "transparent", color: "var(--user-ink-muted)", cursor: "pointer", padding: 2, display: "inline-flex", alignItems: "center" }}
                            >
                                {settings.lockAspect !== false ? <Lock size={12} /> : <Unlock size={12} />}
                            </button>
                            <div className="enhance-dim-box">
                                <span>H</span>
                                {mode === "image" && source ? (
                                    <input
                                        type="number"
                                        min={128}
                                        max={8192}
                                        aria-label="目标高度"
                                        disabled={busy}
                                        value={heightDraft ?? (target.height ? String(target.height) : "")}
                                        onChange={(event) => {
                                            const raw = event.target.value;
                                            setHeightDraft(raw);
                                            const n = Math.round(Number(raw));
                                            if (Number.isFinite(n) && n >= 128 && n <= 8192) {
                                                const locked = settings.lockAspect !== false;
                                                const w = locked ? Math.max(128, Math.min(8192, Math.round((n * source.width) / source.height))) : settings.customWidth || target.width;
                                                setSettings((current) => ({ ...current, customWidth: w, customHeight: n }));
                                            }
                                        }}
                                        onBlur={() => {
                                            if (heightDraft !== null) {
                                                const n = Math.round(Number(heightDraft));
                                                if (Number.isFinite(n) && n > 0) {
                                                    const h = Math.max(128, Math.min(8192, n));
                                                    const locked = settings.lockAspect !== false;
                                                    const w = locked ? Math.max(128, Math.min(8192, Math.round((h * source.width) / source.height))) : settings.customWidth || target.width;
                                                    setSettings((current) => ({ ...current, customWidth: w, customHeight: h }));
                                                }
                                                setHeightDraft(null);
                                            }
                                        }}
                                        style={{ width: 64, background: "transparent", border: 0, color: "inherit", fontWeight: 600, fontSize: "inherit", outline: "none" }}
                                    />
                                ) : (
                                    <strong>{target.height || "—"}</strong>
                                )}
                            </div>
                        </div>
                        {mode === "image" ? (
                            <>
                                <div className="enhance-presets" aria-label="增强倍率与分辨率">
                                    {ENHANCE_PRESETS.map((preset) => (
                                        <button
                                            key={preset}
                                            type="button"
                                            aria-pressed={!settings.customWidth && settings.preset === preset}
                                            disabled={busy}
                                            onClick={() => setSettings((current) => ({ ...current, preset, customWidth: undefined, customHeight: undefined }))}
                                        >
                                            {preset}
                                        </button>
                                    ))}
                                </div>
                                <p className="enhance-muted" style={{ marginTop: 6 }}>
                                    SeedVR2 / 高清模型要求原图宽高 ≥ 128px（视频建议短边 ≥ 360px）。
                                </p>
                            </>
                        ) : (
                            <Select
                                className="enhance-full-width"
                                aria-label="视频超分目标分辨率"
                                disabled={busy || !generation.models.video.length}
                                value={settings.videoResolution || undefined}
                                onChange={(videoResolution) => setSettings((current) => ({ ...current, videoResolution }))}
                                options={videoProfile.resolutions.map((resolution) => ({
                                    value: resolution,
                                    label: `${resolution.toUpperCase()} · 短边 ${videoEnhanceResolutionShortEdge(resolution)} px`,
                                    disabled: Boolean(source && videoEnhanceResolutionShortEdge(resolution) < Math.min(source.width, source.height)),
                                }))}
                                classNames={{ popup: { root: "mona-dark-select-popup" } }}
                            />
                        )}
                    </section>

                    {mode === "image" && settings.engine === "ai" ? (
                        <section className="enhance-inspector-section">
                            <h2>细节重建强度</h2>
                            <SegmentedControl
                                value={settings.strength}
                                onChange={(strength) => setSettings((current) => ({ ...current, strength }))}
                                disabled={busy}
                                block
                                size="sm"
                                ariaLabel="AI 细节重建强度"
                                options={[
                                    { value: "faithful", label: "轻度保真" },
                                    { value: "balanced", label: "均衡" },
                                    { value: "detail", label: "强细节" },
                                ]}
                            />
                            <div className="enhance-switch-row">
                                <label htmlFor="enhance-denoise">去噪</label>
                                <Switch id="enhance-denoise" size="sm" checked={settings.denoise} disabled={busy} onChange={(denoise) => setSettings((current) => ({ ...current, denoise }))} />
                            </div>
                            <div className="enhance-switch-row">
                                <label htmlFor="enhance-face">面部修复</label>
                                <Switch id="enhance-face" size="sm" checked={settings.faceRestore} disabled={busy} onChange={(faceRestore) => setSettings((current) => ({ ...current, faceRestore }))} />
                            </div>
                            <p className="enhance-muted">作为保真约束与增强提示传给系统模型。</p>
                        </section>
                    ) : null}

                    <section className="enhance-inspector-section">
                        <h2>{mode === "image" ? "输出格式" : "输出设置"}</h2>
                        {mode === "image" ? (
                            <SegmentedControl
                                value={settings.format}
                                onChange={(format) => setSettings((current) => ({ ...current, format }))}
                                disabled={busy}
                                block
                                size="sm"
                                ariaLabel="图片输出格式"
                                options={[
                                    { value: "png", label: "PNG" },
                                    { value: "webp", label: "WebP" },
                                    { value: "jpeg", label: "JPEG" },
                                ]}
                            />
                        ) : (
                            <>
                                <p className="enhance-muted">MP4 / WebM，以处理通道的实际文件格式为准。</p>
                                {videoProfile.processing.fpsPolicy === "user_select" ? (
                                    <label className="enhance-field-label">
                                        输出帧率
                                        <Select
                                            className="enhance-full-width"
                                            aria-label="视频增强输出帧率"
                                            value={settings.fps}
                                            disabled={busy}
                                            options={videoProfile.processing.fpsOptions?.map((fps) => ({ value: fps, label: `${fps} fps` }))}
                                            onChange={(fps) => setSettings((current) => ({ ...current, fps }))}
                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                        />
                                    </label>
                                ) : (
                                    <p className="enhance-muted">保留源帧率；对比播放器可分别试听原片与结果音轨。</p>
                                )}
                            </>
                        )}
                    </section>

                    <details className="enhance-requirements">
                        <summary>
                            格式与尺寸要求
                            <ChevronDown size={14} strokeWidth={1.75} />
                        </summary>
                        {mode === "image" ? (
                            <p>支持 JPG / PNG / WebP；每边 128–4096 px；文件不超过 20 MiB。本机插值输出最多 1600 万像素。</p>
                        ) : (
                            <>
                                <p>支持 MP4 / WebM；时长不超过 60 秒；源视频不超过 4K、128 MiB。帧率范围 1–60 fps，由处理通道校验。</p>
                                {generation.models.video.length ? <p>当前通道：源片短边 360–1080 px，长边不超过 1920 px，时长还须符合模型限制。</p> : null}
                            </>
                        )}
                    </details>
                    {validationErrors.length ? (
                        <ul className="enhance-validation" role="alert">
                            {validationErrors.map((message) => (
                                <li key={message}>
                                    <CircleAlert size={13} strokeWidth={1.75} />
                                    {message}
                                </li>
                            ))}
                        </ul>
                    ) : null}
                    {error || generation.error ? (
                        <p className="enhance-inline-error" role="alert">
                            {error || generation.error}
                        </p>
                    ) : null}
                    {saveError ? (
                        <div className="enhance-save-error" role="alert">
                            <p>{saveError}</p>
                            <Button size="small" disabled={busy} onClick={() => void retrySave()}>
                                重试保存记录
                            </Button>
                        </div>
                    ) : null}
                    {notice ? (
                        <p className="enhance-notice" role="status">
                            {notice}
                        </p>
                    ) : null}
                </div>
                <footer className="enhance-inspector-footer">
                    {completion ? (
                        <div className="enhance-save-status">
                            <span role="status">{phase === "history" ? "记录保存中…" : savedId ? "记录已保存" : "记录未保存"}</span>
                            <Button size="small" disabled={busy || Boolean(savedId)} onClick={() => void retrySave()}>
                                保存记录
                            </Button>
                        </div>
                    ) : null}
                    <div className="enhance-result-actions">
                        <Button
                            type="primary"
                            block
                            className="enhance-cobalt-cta"
                            icon={phase === "generate" ? <LoaderCircle className="enhance-spinner" size={15} strokeWidth={1.75} /> : <Sparkles size={15} strokeWidth={1.75} />}
                            disabled={!canGenerate}
                            onClick={() => guardChange(() => void startEnhancement())}
                        >
                            {busy ? phaseLabel : "增强"}
                        </Button>
                        <Button
                            className="enhance-download-cta"
                            icon={<ArrowDownToLine size={14} strokeWidth={1.75} />}
                            disabled={!result || busy}
                            onClick={() => result && void downloadBrowserMedia({ storageKey: result.storageKey, url: result.url, fileName: result.name }).catch((cause) => setError(errorMessage(cause, "下载失败")))}
                        >
                            下载结果
                        </Button>
                    </div>
                    {phase === "generate" ? (
                        <Button
                            block
                            icon={<Square size={13} strokeWidth={1.75} />}
                            onClick={() => {
                                operation.current?.abort();
                                generation.cancel();
                            }}
                        >
                            取消增强
                        </Button>
                    ) : null}
                    {result ? (
                        <>
                            <div className="enhance-result-actions">
                                <Button block icon={assetSaved ? <Check size={14} strokeWidth={1.75} /> : <Plus size={14} strokeWidth={1.75} />} disabled={busy || assetSaved} onClick={() => void saveAsset()}>
                                    {assetSaved ? "已保存到资产库" : "保存到资产库"}
                                </Button>
                                <Button block disabled={busy} onClick={() => sendResult("art")}>
                                    创意画板
                                    <ArrowRight size={14} strokeWidth={1.75} />
                                </Button>
                            </div>
                            {result.kind === "image" ? (
                                <div className="enhance-result-actions">
                                    <Button disabled={busy} onClick={() => sendResult("layers")}>
                                        发送到图片分层
                                    </Button>
                                    <Button disabled={busy} onClick={() => sendResult("suite/color")}>
                                        去专业调色
                                    </Button>
                                </div>
                            ) : null}
                        </>
                    ) : null}
                </footer>
            </aside>
            <AppModal
                open={discardDialog || blocker.state === "blocked"}
                title="先保存这次增强？"
                onCancel={stay}
                footer={
                    <>
                        <Button onClick={stay}>留在当前增强</Button>
                        <Button danger disabled={busy} onClick={continueChange}>
                            放弃记录并继续
                        </Button>
                        <Button
                            type="primary"
                            loading={phase === "history"}
                            disabled={busy}
                            onClick={async () => {
                                if (await retrySave()) continueChange();
                            }}
                        >
                            保存并继续
                        </Button>
                    </>
                }
            >
                <p>源素材与增强结果尚未保存到历史记录。保存失败时会保留在当前页面，可重试保存或下载结果。</p>
                {saveError ? (
                    <p className="enhance-inline-error" role="alert">
                        {saveError}
                    </p>
                ) : null}
            </AppModal>
            <AppModal
                open={Boolean(deleteTarget)}
                title="删除增强记录？"
                onCancel={() => !deleting && setDeleteTarget(null)}
                footer={
                    <>
                        <Button disabled={deleting} onClick={() => setDeleteTarget(null)}>
                            取消
                        </Button>
                        <Button danger type="primary" loading={deleting} onClick={() => void confirmDeleteHistory()}>
                            删除
                        </Button>
                    </>
                }
            >
                <p>删除「{deleteTarget?.title || "未命名记录"}」后无法恢复。</p>
            </AppModal>
        </div>
    );
}
