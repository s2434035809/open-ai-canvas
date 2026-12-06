import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { layerDecompositionConfig, parseExperimentalLayerTargets, supportsExperimentalLayerExtraction, supportsLayerDecomposition } from "@/lib/canvas/canvas-image-layers";
import { imageLayerPlannerError } from "@/lib/canvas/canvas-image-layer-plan";
import { useDesignGeneration } from "@/pages/design/shared/use-design-generation";
import { useDesignCapabilities } from "@/pages/design/shared/capabilities";
import { useDesignHandoffStore, type DesignHandoffItem } from "@/pages/design/shared/use-design-handoff-store";
import { creativeResultBlob, readCreativeImage, readCreativeLayers, releaseCreativeLayers, type CreativeLayer } from "@/pages/design/shared/media";
import { createDesignDocument, deleteDesignDocument, getDesignDocument, listDesignDocuments, saveDesignDocument, type DesignDocumentSummary } from "@/services/api/design";
import { emitDesignDocumentsChanged, onDesignDocumentsChanged } from "@/pages/design/shared/design-events";
import { getResourceBlob, resourceFileUrl, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import type { BackendGenerationResult } from "@/services/api/generation-task";
import { useAssetStore } from "@/stores/use-asset-store";
import {
    assertLayersPixelBudget,
    buildLayersHandoff,
    createLayersSaveInput,
    DEFAULT_LAYERS_SETTINGS,
    defaultLayersPlan,
    experimentalLayersRequest,
    moveLayer,
    parseLayersPlan,
    readLayersProject,
    resetLayerPositions,
    safeLayersName,
    validateLayersCandidate,
    type LayersEntry,
    type LayersPlanEntry,
    type LayersProject,
    type LayersSettings,
    type LayersSource,
} from "./layers-model";
import { compositeLayersBlob, downloadLayersBlob, layersPsdBlob, layersZipBlob, prepareLayersRasters, releaseLayersRasters, type LayersRaster } from "./layers-media";

type SourceRuntime = LayersSource & { dataUrl: string };
type Snapshot = { source: SourceRuntime | null; layers: LayersRaster[]; settings: LayersSettings; title: string; documentId?: string };
const entryData = ({ id, name, storageKey, width, height, visible, opacity, x, y, deleted }: LayersEntry): LayersEntry => ({ id, name, storageKey, width, height, visible, opacity, x, y, ...(deleted ? { deleted } : {}) });
function projectFromSnapshot(snapshot: Snapshot): LayersProject | null {
    if (!snapshot.source) return null;
    const { dataUrl: _preview, ...source } = snapshot.source;
    return { version: 1, source, settings: snapshot.settings, layers: snapshot.layers.map(entryData) };
}
function errorMessage(cause: unknown) {
    return cause instanceof Error ? cause.message : "操作未完成，请重试";
}

export function useLayersWorkspace() {
    const navigate = useNavigate();
    const { projectId } = useParams<{ projectId?: string }>();
    const generation = useDesignGeneration("layers", { projectId });
    const capabilities = useDesignCapabilities();
    const [source, setSource] = useState<SourceRuntime | null>(null);
    const [layers, setLayers] = useState<LayersRaster[]>([]);
    const [settings, setSettings] = useState<LayersSettings>(DEFAULT_LAYERS_SETTINGS);
    const [title, setTitle] = useState("未命名分层项目");
    const [documentId, setDocumentId] = useState<string>();
    const [history, setHistory] = useState<DesignDocumentSummary[]>([]);
    const [historyError, setHistoryError] = useState("");
    const [error, setLocalError] = useState("");
    const resetGenerationError = generation.resetError;
    const setError = useCallback(
        (message: string) => {
            setLocalError(message);
            if (!message) resetGenerationError();
        },
        [resetGenerationError],
    );
    const [notice, setNotice] = useState("");
    const [operation, setOperation] = useState("");
    const [saving, setSaving] = useState(false);
    const [savedSignature, setSavedSignature] = useState("");
    const [selectedId, setSelectedId] = useState("");
    const [preview, setPreview] = useState<"original" | "composite" | "single">("original");
    const current = useRef<Snapshot>({ source, layers, settings, title, documentId });
    current.current = { source, layers, settings, title, documentId };
    const mounted = useRef(true);
    const taskController = useRef<AbortController | null>(null);
    const savingPromise = useRef<Promise<boolean> | null>(null);
    const lastAutoAttempt = useRef("");
    const projectEpoch = useRef(0);
    const allowNavigation = useRef(false);
    const pendingCount = useDesignHandoffStore((state) => (state.pending.layers || []).reduce((count, batch) => count + batch.items.length, 0));
    const project = useMemo(() => projectFromSnapshot(current.current), [source, layers, settings, title]);
    const signature = project ? JSON.stringify([title, project]) : "";
    const dirty = Boolean(source && signature !== savedSignature);
    const specialistModels = capabilities.specialistModels["image-tools-layer-decomposition"] || [];
    const genericModels = generation.models.image.filter((model) => !specialistModels.includes(model) && supportsExperimentalLayerExtraction(generation.config, model));
    const effectiveModel = [...specialistModels, ...(settings.experimental ? genericModels : [])].includes(settings.model) ? settings.model : specialistModels[0] || (settings.experimental ? genericModels[0] : "") || "";
    const isSpecialist = supportsLayerDecomposition(generation.config, effectiveModel);
    const plannerModels = generation.models.text.filter((model) => !imageLayerPlannerError(generation.config, model));

    const genericModelKey = genericModels.join("\n");
    useEffect(() => {
        if (specialistModels.length || !genericModelKey) return;
        const available = genericModelKey.split("\n");
        setSettings((previous) => (previous.experimental && available.includes(previous.model) ? previous : { ...previous, experimental: true, model: available.includes(previous.model) ? previous.model : available[0]! }));
    }, [specialistModels.length, genericModelKey]);

    const finishOperation = useCallback((controller: AbortController) => {
        if (taskController.current !== controller) return;
        taskController.current = null;
        if (mounted.current) setOperation("");
    }, []);

    const navigateSaved = useCallback(
        (path: string, replace = false) => {
            allowNavigation.current = true;
            navigate(path, { replace });
            queueMicrotask(() => {
                allowNavigation.current = false;
            });
        },
        [navigate],
    );

    const refreshHistory = useCallback(async (signal?: AbortSignal) => {
        try {
            const response = await listDesignDocuments(signal);
            if (signal?.aborted || !mounted.current) return;
            setHistory(response.items.filter((item) => item.subModule === "layers"));
            setHistoryError("");
        } catch (cause) {
            if (!signal?.aborted && mounted.current) setHistoryError(`历史分层读取失败：${errorMessage(cause)}`);
        }
    }, []);

    useEffect(() => onDesignDocumentsChanged(() => void refreshHistory()), [refreshHistory]);

    const persist = useCallback(async (): Promise<boolean> => {
        while (savingPromise.current) {
            const success = await savingPromise.current;
            if (!success) return false;
        }
        const snapshot = current.current,
            durable = projectFromSnapshot(snapshot);
        if (!durable) return true;
        const epoch = projectEpoch.current;
        const exactSignature = JSON.stringify([snapshot.title, durable]);
        setSaving(true);
        const pending = (async () => {
            try {
                const input = createLayersSaveInput(durable, snapshot.title.trim() || "未命名分层项目");
                const result = snapshot.documentId ? await saveDesignDocument(snapshot.documentId, input) : await createDesignDocument(input);
                if (!mounted.current) return true;
                // A save may finish after a different history project has opened.
                if (projectEpoch.current === epoch && current.current.source === snapshot.source) {
                    current.current.documentId = result.id;
                    setDocumentId(result.id);
                    setSavedSignature(exactSignature);
                    setNotice("已保存到服务端");
                    if (!snapshot.documentId) navigateSaved(`/plugins/design/layers/${result.id}`, true);
                }
                await refreshHistory();
                return true;
            } catch (cause) {
                if (mounted.current && projectEpoch.current === epoch) setError(`项目保存失败：${errorMessage(cause)}。当前修改仍保留在此页面。`);
                return false;
            } finally {
                if (mounted.current) setSaving(false);
                savingPromise.current = null;
            }
        })();
        savingPromise.current = pending;
        return pending;
    }, [refreshHistory, navigateSaved]);

    useEffect(() => {
        if (!dirty || saving || operation || lastAutoAttempt.current === signature) return;
        const timer = window.setTimeout(() => {
            lastAutoAttempt.current = signature;
            void persist();
        }, 1500);
        return () => window.clearTimeout(timer);
    }, [dirty, saving, operation, signature, persist]);

    useEffect(() => {
        mounted.current = true;
        const controller = new AbortController();
        void refreshHistory(controller.signal);
        return () => {
            mounted.current = false;
            controller.abort();
            taskController.current?.abort();
            releaseLayersRasters(current.current.layers);
        };
    }, [refreshHistory]);

    const replaceLayers = useCallback((next: LayersRaster[]) => {
        releaseLayersRasters(current.current.layers);
        current.current.layers = next;
        setLayers(next);
        setSelectedId(next.at(-1)?.id || "");
    }, []);

    const deleteHistoryProject = useCallback(
        async (id: string) => {
            await deleteDesignDocument(id);
            if (!mounted.current) return;
            setHistory((prev) => prev.filter((item) => item.id !== id));
            emitDesignDocumentsChanged();
            if (id === current.current.documentId) {
                projectEpoch.current += 1;
                taskController.current?.abort();
                generation.cancel();
                replaceLayers([]);
                current.current.source = null;
                current.current.title = "未命名分层项目";
                current.current.documentId = undefined;
                setSource(null);
                setTitle("未命名分层项目");
                setDocumentId(undefined);
                setSavedSignature("");
                setSelectedId("");
                setPreview("original");
                navigateSaved("/plugins/design/layers", true);
            }
        },
        [generation, navigateSaved, replaceLayers],
    );

    const importSource = useCallback(
        async (resolve: (signal: AbortSignal) => Promise<{ file: File; storageKey?: string }>): Promise<boolean> => {
            if (taskController.current) {
                setError("请等待当前操作完成或先取消");
                return false;
            }
            const controller = new AbortController();
            taskController.current = controller;
            setOperation("正在导入原图");
            setError("");
            setNotice("");
            try {
                if (current.current.source && !(await persist())) return false;
                controller.signal.throwIfAborted();
                const { file, storageKey } = await resolve(controller.signal);
                const image = await readCreativeImage(file);
                controller.signal.throwIfAborted();
                const key = storageKey || resourceStorageKey((await uploadResourceFile(file, "image", { fileName: file.name, width: image.width, height: image.height, signal: controller.signal })).id);
                controller.signal.throwIfAborted();
                const next: SourceRuntime = { ...image, storageKey: key };
                projectEpoch.current += 1;
                replaceLayers([]);
                current.current.source = next;
                current.current.title = safeLayersName(file.name);
                current.current.documentId = undefined;
                setSource(next);
                setTitle(current.current.title);
                setDocumentId(undefined);
                setSavedSignature("");
                setPreview("original");
                setNotice("原图已导入，可选择模型开始分层");
                return true;
            } catch (cause) {
                if (!controller.signal.aborted && mounted.current) setError(`导入未完成：${errorMessage(cause)}`);
                return false;
            } finally {
                finishOperation(controller);
            }
        },
        [persist, replaceLayers, finishOperation],
    );

    const importFile = useCallback((file: File, storageKey?: string) => importSource(async () => ({ file, storageKey })), [importSource]);

    const importHandoff = useCallback(
        async (item: DesignHandoffItem): Promise<boolean> => {
            if (item.kind !== "image") {
                setError("图片分层只接收图片，请选择 PNG、JPEG 或 WebP；该素材仍在待接收队列中");
                return false;
            }
            return importSource(async (signal) => {
                if (item.file) return { file: item.file, storageKey: item.storageKey };
                const blob = await creativeResultBlob({ dataUrl: item.dataUrl || item.url || "", storageKey: item.storageKey }, signal);
                return { file: new File([blob], item.name || "来自工作台的图片", { type: blob.type || item.mimeType || "image/png" }), storageKey: item.storageKey };
            });
        },
        [importSource],
    );

    const receiveItems = useCallback(
        async (items: DesignHandoffItem[]) => {
            if (!items.length) return;
            const success = await importHandoff(items[0]!);
            const remaining = success ? items.slice(1) : items;
            if (remaining.length) useDesignHandoffStore.getState().send("layers", remaining, "layers");
            if (success && remaining.length && mounted.current) setNotice(`原图已导入；另有 ${remaining.length} 项素材待接收，可点击“接收下一张”继续`);
        },
        [importHandoff],
    );

    const receivePending = useCallback(async () => {
        if (taskController.current) return;
        await receiveItems(useDesignHandoffStore.getState().consume("layers"));
    }, [receiveItems]);

    useEffect(() => {
        let active = true;
        // StrictMode's first setup is cleaned up before committing an import.
        queueMicrotask(() => {
            if (active) void receivePending();
        });
        return () => {
            active = false;
        };
    }, [receivePending]);

    useEffect(() => {
        if (!projectId || projectId === current.current.documentId) return;
        const controller = new AbortController();
        projectEpoch.current += 1;
        taskController.current?.abort();
        generation.cancel();
        taskController.current = controller;
        setOperation("正在恢复分层项目");
        setError("");
        let decoded: CreativeLayer[] = [];
        let prepared: LayersRaster[] = [];
        void (async () => {
            try {
                const result = await getDesignDocument(projectId, controller.signal),
                    saved = readLayersProject(result.doc);
                const blob = await getResourceBlob(saved.source.storageKey, { signal: controller.signal });
                if (!blob) throw new Error("原图资源已不可用");
                const original = await readCreativeImage(new File([blob], saved.source.name, { type: blob.type || saved.source.type }));
                if (original.width !== saved.source.width || original.height !== saved.source.height) throw new Error("原图尺寸与项目记录不一致");
                if (saved.layers.length) {
                    decoded = await readCreativeLayers(
                        saved.layers.map((layer) => ({ dataUrl: "", storageKey: layer.storageKey })),
                        controller.signal,
                    );
                    const unmatched = [...decoded];
                    const restored = saved.layers.map((entry) => {
                        const index = unmatched.findIndex((layer) => layer.storageKey === entry.storageKey);
                        const match = index >= 0 ? unmatched.splice(index, 1)[0] : undefined;
                        if (!match) throw new Error("图层资源与记录不一致");
                        return match;
                    });
                    prepared = await prepareLayersRasters(restored, saved.layers, controller.signal);
                    validateLayersCandidate(
                        prepared.map((layer) => layer.alpha),
                        saved.source,
                    );
                }
                controller.signal.throwIfAborted();
                replaceLayers(prepared);
                prepared = [];
                decoded = [];
                const nextSource = { ...saved.source, dataUrl: original.dataUrl };
                current.current = { source: nextSource, layers: current.current.layers, settings: saved.settings, title: result.title, documentId: result.id };
                setSource(nextSource);
                setSettings(saved.settings);
                setTitle(result.title);
                setDocumentId(result.id);
                setSavedSignature(JSON.stringify([result.title, saved]));
                setPreview(saved.layers.length ? "composite" : "original");
                setNotice("已恢复原图、图层和布局参数");
            } catch (cause) {
                if (!controller.signal.aborted) setError(`项目恢复失败：${errorMessage(cause)}`);
            } finally {
                releaseLayersRasters(prepared);
                releaseCreativeLayers(decoded);
                finishOperation(controller);
            }
        })();
        return () => controller.abort();
        // The route owns this load; editing settings must not restart it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [projectId, replaceLayers, finishOperation]);

    const generate = async () => {
        if (!source || !effectiveModel || taskController.current) return;
        const controller = new AbortController();
        taskController.current = controller;
        setSettings((previous) => ({ ...previous, model: effectiveModel }));
        setError("");
        setNotice("");
        setOperation(isSpecialist ? "正在生成独立图层" : "正在规划实验性分层");
        let decoded: CreativeLayer[] = [],
            prepared: LayersRaster[] = [];
        try {
            if (settings.count !== "auto") assertLayersPixelBudget(source.width, source.height, Number(settings.count));
            const referenceImages = [{ id: source.id, name: source.name, type: source.type, dataUrl: source.dataUrl, storageKey: source.storageKey, width: source.width, height: source.height }];
            let outputs: NonNullable<BackendGenerationResult["images"]> = [],
                plan: LayersPlanEntry[] = [];
            if (isSpecialist) {
                const config = layerDecompositionConfig(generation.config, effectiveModel, { size: `${source.width}x${source.height}` });
                const result = await generation.run({
                    mode: "image",
                    model: effectiveModel,
                    projectId: documentId,
                    prompt: `将参考图拆分为${settings.count === "auto" ? "由内容决定数量的" : settings.count + "张"}独立可编辑图层，保持 ${source.width} × ${source.height} 原始画布、对象坐标与真实透明通道，背景置底。不要拼版或绘制棋盘格。${settings.instructions}`,
                    referenceImages,
                    configOverrides: { size: config.size, count: config.count, quality: config.quality },
                    metadata: { edit: "layer-decomposition", layerDecomposition: true, layerCount: settings.count },
                    signal: controller.signal,
                });
                outputs = result.images || [];
            } else {
                if (!settings.experimental || !supportsExperimentalLayerExtraction(generation.config, effectiveModel)) throw new Error("请明确开启实验性提取并选择支持参考图的系统图片模型");
                const planner = plannerModels.includes(generation.config.textModel) ? generation.config.textModel : plannerModels[0];
                if (planner) {
                    const result = await generation.run({
                        mode: "text",
                        model: planner,
                        projectId: documentId,
                        referenceImages,
                        prompt: `规划参考图的图层提取。只返回 JSON {"layers":[{"name":"背景层","prompt":"移除所有前景并补全背景的详细任务","background":"opaque"},{"name":"对象名","prompt":"只保留该对象的精确任务","background":"transparent"}]}。${settings.count === "auto" ? "依据图片内容决定 2–8 层。" : `必须恰好 ${settings.count} 层。`}背景必须是第1层且移除随后各层对象，前景各层目标不能重复，保持原画布和精确位置。用户补充：${settings.instructions || "按独立对象和背景拆分"}`,
                        metadata: { stage: "layer-plan", experimental: true },
                        signal: controller.signal,
                    });
                    plan = parseLayersPlan(result.text || "", settings.count);
                } else {
                    const lines = settings.instructions
                        .split(/\r?\n/)
                        .map((line) => line.trim())
                        .filter(Boolean);
                    if (lines.length >= 2 && lines.length <= 8) {
                        const targets = parseExperimentalLayerTargets(settings.instructions);
                        if (settings.count !== "auto" && targets.length !== Number(settings.count)) throw new Error("每行图层说明的数量必须与所选图层数一致");
                        plan = targets.map((prompt, index) => ({ name: index === 0 ? "背景层" : `图层 ${index + 1}`, prompt, background: index === 0 ? "opaque" : "transparent" }));
                    } else {
                        const textModel = generation.models.text.includes(generation.config.textModel) ? generation.config.textModel : generation.models.text[0];
                        if (textModel) {
                            try {
                                const result = await generation.run({
                                    mode: "text",
                                    model: textModel,
                                    projectId: documentId,
                                    prompt: `根据文件名和用户说明规划图层。你没有看到原图，不要声称识别了画面。文件名：${source.name}。用户说明：${settings.instructions || "背景与前景主体分开"}。只返回 JSON {"layers":[{"name":"背景层","prompt":"移除前景并补全背景","background":"opaque"},{"name":"前景主体","prompt":"仅保留前景主体，其他区域完全透明","background":"transparent"}]}。${settings.count === "auto" ? "规划 2–8 层" : `必须恰好 ${settings.count} 层`}，第1层为完整背景，其他层对象不能重复，保持原画布与对象位置。`,
                                    metadata: { stage: "layer-plan-text", experimental: true },
                                    signal: controller.signal,
                                });
                                plan = parseLayersPlan(result.text || "", settings.count);
                            } catch (cause) {
                                controller.signal.throwIfAborted();
                                generation.resetError();
                                setNotice(`文本规划未完成（${errorMessage(cause)}），已使用默认分层方案`);
                            }
                        }
                        if (!plan.length) plan = defaultLayersPlan(settings.count, settings.instructions);
                    }
                }
                assertLayersPixelBudget(source.width, source.height, plan.length);
                for (const [index, item] of plan.entries()) {
                    controller.signal.throwIfAborted();
                    setOperation(`正在提取图层 ${index + 1} / ${plan.length}`);
                    const result = await generation.run({ ...experimentalLayersRequest(generation.config, effectiveModel, item, index, plan.length, source), projectId: documentId, referenceImages, signal: controller.signal });
                    if (result.images?.length !== 1) throw new Error(`第 ${index + 1} 层未返回单张独立图层，已停止后续请求`);
                    outputs.push(result.images[0]!);
                }
            }
            setOperation("正在校验透明通道与画布尺寸");
            decoded = await readCreativeLayers(outputs, controller.signal);
            const entries: LayersEntry[] = [];
            for (const [index, layer] of decoded.entries()) {
                controller.signal.throwIfAborted();
                const storageKey =
                    layer.storageKey || resourceStorageKey((await uploadResourceFile(layer.blob, "image", { fileName: `${safeLayersName(source.name)}-${index + 1}.png`, width: layer.width, height: layer.height, signal: controller.signal })).id);
                const originalIndex = layer.outputIndex ?? outputs.findIndex((output) => output.storageKey && output.storageKey === layer.storageKey);
                entries.push({
                    id: layer.id,
                    storageKey,
                    name: (originalIndex >= 0 ? plan[originalIndex]?.name : undefined) || (index === 0 ? "背景层" : index === decoded.length - 1 ? "前景层" : `图层 ${index + 1}`),
                    width: layer.width,
                    height: layer.height,
                    visible: true,
                    opacity: 1,
                    x: 0,
                    y: 0,
                });
            }
            prepared = await prepareLayersRasters(decoded, entries, controller.signal);
            validateLayersCandidate(
                prepared.map((layer) => layer.alpha),
                source,
            );
            controller.signal.throwIfAborted();
            replaceLayers(prepared);
            prepared = [];
            decoded = [];
            setPreview("composite");
            setNotice("独立图层已通过透明通道校验，可拖动图层检查边缘");
        } catch (cause) {
            if (taskController.current === controller && mounted.current) {
                if (!controller.signal.aborted) setError(`分层未完成：${errorMessage(cause)}。原图与已有结果已保留。`);
                else setNotice("已停止等待，原图与已有结果已保留");
            }
        } finally {
            releaseLayersRasters(prepared);
            releaseCreativeLayers(decoded);
            finishOperation(controller);
        }
    };

    const updateLayer = (id: string, patch: Partial<Pick<LayersEntry, "name" | "visible" | "opacity" | "x" | "y" | "deleted">>) => setLayers((currentLayers) => currentLayers.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)));
    const newProject = async () => {
        if (taskController.current || !(await persist())) return;
        projectEpoch.current += 1;
        replaceLayers([]);
        current.current = { source: null, layers: [], settings, title: "未命名分层项目" };
        setSource(null);
        setTitle("未命名分层项目");
        setDocumentId(undefined);
        setSavedSignature("");
        setError("");
        setNotice("");
        setPreview("original");
        navigateSaved("/plugins/design/layers");
    };
    const performExport = async (kind: "composite" | "zip" | "psd" | "asset") => {
        if (!project || !layers.some((layer) => !layer.deleted) || operation) return;
        const controller = new AbortController();
        taskController.current = controller;
        setOperation(kind === "asset" ? "正在保存合成图到资产库" : kind === "psd" ? "正在打包 .PSD 多图层文件" : "正在导出");
        setError("");
        try {
            if (kind === "psd") {
                const blob = layersPsdBlob(layers, source!.width, source!.height);
                controller.signal.throwIfAborted();
                downloadLayersBlob(blob, `${safeLayersName(title)}.psd`);
                setNotice("已导出可编辑 .PSD 分层文件");
                return;
            }
            if (kind === "zip") {
                const blob = await layersZipBlob(project, layers, controller.signal);
                controller.signal.throwIfAborted();
                downloadLayersBlob(blob, `${safeLayersName(title)}.zip`);
                return;
            }
            const blob = await compositeLayersBlob(layers, source!.width, source!.height);
            controller.signal.throwIfAborted();
            if (kind === "composite") {
                downloadLayersBlob(blob, `${safeLayersName(title)}-合成.png`);
                return;
            }
            const uploaded = await uploadResourceFile(blob, "image", { fileName: `${safeLayersName(title)}-合成.png`, width: source!.width, height: source!.height, signal: controller.signal });
            controller.signal.throwIfAborted();
            const url = resourceFileUrl(uploaded.id);
            useAssetStore.getState().addAsset({
                kind: "image",
                title: `${title} · 合成图`,
                coverUrl: url,
                tags: ["设计工作台", "图片分层"],
                source: "design-studio",
                status: "draft",
                metadata: { source: "design-studio", subModule: "layers", documentId },
                data: { dataUrl: url, storageKey: resourceStorageKey(uploaded.id), width: source!.width, height: source!.height, bytes: uploaded.size, mimeType: "image/png" },
            });
            setNotice("合成图已保存到资产库");
        } catch (cause) {
            if (!controller.signal.aborted && mounted.current) setError(`导出未完成：${errorMessage(cause)}`);
        } finally {
            finishOperation(controller);
        }
    };
    const sendToArt = async () => {
        if (!project || !(await persist())) return;
        const saved = projectFromSnapshot(current.current);
        if (!saved) return;
        useDesignHandoffStore.getState().send("art", [buildLayersHandoff(saved, current.current.documentId)], "layers");
        navigateSaved("/art/canvas");
    };
    const sendLayerToEnhance = async (layer: LayersRaster) => {
        if (!(await persist())) return;
        useDesignHandoffStore
            .getState()
            .send(
                "enhance",
                [{ kind: "image", name: layer.name, storageKey: layer.storageKey, width: layer.width, height: layer.height, mimeType: "image/png", metadata: { sourceProjectId: current.current.documentId, sourceLayerId: layer.id } }],
                "layers",
            );
        navigateSaved("/plugins/design/enhance");
    };

    return {
        config: generation.config,
        deleteHistoryProject,
        source,
        layers,
        settings,
        setSettings,
        title,
        setTitle,
        documentId,
        history,
        historyError,
        refreshHistory,
        error: error || generation.error,
        setError,
        notice,
        operation,
        saving,
        dirty,
        allowNavigation,
        selectedId,
        setSelectedId,
        preview,
        setPreview,
        specialistModels,
        genericModels,
        effectiveModel,
        isSpecialist,
        capabilities,
        hasTextPlanner: Boolean(plannerModels.length),
        importFile,
        importHandoff,
        receiveItems,
        receivePending,
        pendingCount,
        generate,
        persist,
        newProject,
        updateLayer,
        reorderLayer: (id: string, direction: "up" | "down") => setLayers((items) => moveLayer(items, id, direction)),
        resetPositions: () => setLayers(resetLayerPositions),
        performExport,
        sendToArt,
        sendLayerToEnhance,
        cancel: () => {
            taskController.current?.abort();
            generation.cancel();
        },
    };
}
