import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useOutletContext } from "react-router";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { loadRasterImage } from "@/lib/image-raster";
import { createZip } from "@/lib/zip";
import { assertCurrentUserSession, captureUserSession, getActiveUserScope } from "@/lib/user-scope";
import { pickDefaultDesignModel, useDesignCapabilities } from "@/pages/design/shared/capabilities";
import { canvasBlob, creativeResultBlob } from "@/pages/design/shared/media";
import { useDesignGeneration } from "@/pages/design/shared/use-design-generation";
import { useDesignHandoffStore, type DesignHandoffTarget } from "@/pages/design/shared/use-design-handoff-store";
import { useDesignXiaoying, type DesignXiaoyingResult } from "@/pages/design/shared/use-design-xiaoying";
import { emitDesignDocumentsChanged, onDesignDocumentsChanged } from "@/pages/design/shared/design-events";
import type { StudioAssetContext } from "@/pages/design/shell/design-studio-shell";
import { commerceModelCatalog } from "@/pages/ecommerce/model-catalog";
import { exportEcommerceZip, startEcommerceDownload, type EcommerceExportItem } from "@/pages/ecommerce/export";
import { createDesignDocument, deleteDesignDocument, getDesignDocument, listDesignDocuments, saveDesignDocument, type DesignDocumentSummary } from "@/services/api/design";
import { getAgentRun } from "@/services/api/agent";
import type { EcommercePlanImage } from "@/services/api/ecommerce";
import { resolveResourceUrl, resourceIdFromStorageKey, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import { downloadBrowserMedia } from "@/services/browser-download";
import { saveRemoteAssetsNow } from "@/services/user-data-sync";
import { useAssetStore } from "@/stores/use-asset-store";
import type { ReferenceVideo } from "@/types/media";
import { tryOnFunction, type TryOnSlotKey } from "@/pages/ecommerce/tryon/tryon-kinds";
import { ECOMMERCE_STUDIO_TOOLS, ecommerceToolPath, type EcommerceTool } from "./catalog";
import { buildMeiyeOutputs, defaultMeiyeOptions, meiyeDraft, meiyeOutputCount, meiyeReferences, runMeiyeSchedule, type MeiyeInput } from "./meiye-workflow";
import {
    DEFAULT_ECOMMERCE_LOCAL_OPTIONS,
    ecommerceAssetReference,
    ecommerceOutputUrl,
    ecommerceSourceImage,
    processEcommerceImages,
    readEcommerceImage,
    readEcommerceVideoSize,
    restoreEcommerceMedia,
    storedEcommerceMedia,
    uploadEcommerceMedia,
    type EcommerceLocalOptions,
    type EcommerceMedia,
} from "./ecommerce-media";
import {
    createEcommerceHandoff,
    createEcommerceSlots,
    ecommerceDocumentInput,
    ecommerceModelIdentity,
    MAX_ECOMMERCE_OUTPUTS,
    parseEcommerceAgentSlots,
    readEcommerceBatch,
    resolveEcommerceSlotSize,
    type EcommerceBatch,
    type EcommerceOutput,
    type EcommerceSlot,
} from "./ecommerce-model";
import sampleProductUrl from "./sample-product.svg";

type AgentAction = "recognize" | "slots" | "analyze" | "one-sentence";
const message = (cause: unknown) => (cause instanceof Error ? cause.message : "操作未完成，请重试");
const outputFileName = (output: EcommerceOutput, mimeType = output.mimeType) => {
    const extension = (
        {
            "image/png": "png",
            "image/jpeg": "jpg",
            "image/webp": "webp",
            "image/avif": "avif",
            "image/gif": "gif",
            "image/bmp": "bmp",
            "image/tiff": "tiff",
            "image/svg+xml": "svg",
            "video/mp4": "mp4",
            "video/webm": "webm",
            "video/quicktime": "mov",
        } as Record<string, string>
    )[mimeType?.split(";")[0] || ""];
    if (!extension) throw new Error("结果文件缺少可识别的媒体格式，请重新生成或处理后导出");
    return `${output.name.replace(/[\\/:*?"<>|]/g, "-").replace(/\.(png|jpe?g|webp|avif|gif|bmp|tiff?|svg|mp4|webm|mov)$/i, "")}.${extension}`;
};

export function useEcommerceWorkspace(tool: EcommerceTool) {
    const navigate = useNavigate();
    const assetContext = useOutletContext<StudioAssetContext>();
    const generation = useDesignGeneration("ecommerce", { maxConcurrent: 3 });
    const xiaoying = useDesignXiaoying();
    const capabilities = useDesignCapabilities();
    const [product, setProduct] = useState<EcommerceMedia>();
    const [references, setReferences] = useState<EcommerceMedia[]>([]);
    const [meiyeInputs, setMeiyeInputs] = useState<MeiyeInput[]>([]);
    const [meiyeOptions, setMeiyeOptions] = useState(defaultMeiyeOptions);
    const [sourceVideo, setSourceVideo] = useState<ReferenceVideo>();
    const [instruction, setInstruction] = useState("");
    const [slots, setSlots] = useState(() => createEcommerceSlots(tool));
    const [model, setModel] = useState("");
    const [ratio, setRatio] = useState(() => (tool.meiyeFunction ? tryOnFunction(tool.meiyeFunction).defaultRatio : "1:1"));
    const [resolution, setResolution] = useState("2K");
    const [videoSeconds, setVideoSeconds] = useState("6");
    const [modelPreset, setModelPreset] = useState(commerceModelCatalog[0]!.id);
    const [pose, setPose] = useState("");
    const [outputLanguage, setOutputLanguage] = useState("中文");
    const [background, setBackground] = useState("自然摄影棚");
    const [quality, setQuality] = useState("商品细节优先");
    const [localOptions, setLocalOptions] = useState<EcommerceLocalOptions>({ ...DEFAULT_ECOMMERCE_LOCAL_OPTIONS });
    const [outputs, setOutputs] = useState<EcommerceOutput[]>([]);
    const [analysis, setAnalysis] = useState("");
    const [planned, setPlanned] = useState(false);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState("");
    const [error, setError] = useState("");
    const [saveError, setSaveError] = useState("");
    const [backgroundSaving, setBackgroundSaving] = useState(false);
    const [backgroundSaveError, setBackgroundSaveError] = useState("");
    const [notice, setNotice] = useState("");
    const [history, setHistory] = useState<DesignDocumentSummary[]>([]);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [historyError, setHistoryError] = useState("");
    const [favorites, setFavorites] = useState<string[]>([]);
    const [favoritesLoaded, setFavoritesLoaded] = useState(false);
    const [approval, setApproval] = useState<{ result: DesignXiaoyingResult; action: AgentAction }>();
    const [documentId, setDocumentId] = useState<string>();
    const documentRef = useRef<string | undefined>(undefined);
    const favoriteDocument = useRef<string | undefined>(undefined);
    const favoriteWrites = useRef<Promise<void>>(Promise.resolve());
    const operation = useRef<AbortController | null>(null);
    const localSave = useRef<AbortController | null>(null);
    const localSaveDone = useRef<Promise<void>>(Promise.resolve());
    const localBlobs = useRef(new Map<string, Blob>());
    const outputRef = useRef(outputs);
    const videoRef = useRef(sourceVideo);
    const sourceInputs = useRef<InsertAssetPayload[]>([]);
    const assetReferenceMode = useRef(false);
    const mounted = useRef(true);
    const previousTool = useRef(tool.id);
    const historyLoad = useRef<AbortController | null>(null);
    const historyNavigation = useRef<{ pathname: string; documentId: string } | undefined>(undefined);
    outputRef.current = outputs;
    videoRef.current = sourceVideo;
    const mode = tool.archetype === "ecommerce-video" ? "video" : "image";
    const models = generation.models[mode];
    const workflowDraft = tool.meiyeFunction ? meiyeDraft(tool.meiyeFunction, meiyeOptions, meiyeInputs, instruction, ratio, resolution) : undefined;
    if (workflowDraft) workflowDraft.count = meiyeOutputCount(workflowDraft);
    const outputCount = workflowDraft?.count || slots.length;

    const updateOutputs = (next: EcommerceOutput[]) => {
        outputRef.current = next;
        if (mounted.current) setOutputs(next);
    };
    const releaseOutputs = () => {
        outputRef.current.forEach((output) => {
            if (output.url?.startsWith("blob:")) URL.revokeObjectURL(output.url);
        });
        localBlobs.current.clear();
    };
    const stopLocalSave = useCallback(() => {
        localSave.current?.abort();
        localSave.current = null;
        if (mounted.current) setBackgroundSaving(false);
    }, []);
    const clearTask = useCallback(() => {
        if (operation.current) return;
        stopLocalSave();
        outputRef.current.forEach((output) => {
            if (output.url?.startsWith("blob:")) URL.revokeObjectURL(output.url);
        });
        localBlobs.current.clear();
        if (videoRef.current?.url.startsWith("blob:")) URL.revokeObjectURL(videoRef.current.url);
        setProduct(undefined);
        setReferences([]);
        setMeiyeInputs([]);
        setMeiyeOptions(defaultMeiyeOptions());
        setSourceVideo(undefined);
        setInstruction("");
        const configured = mode === "video" ? generation.config.videoModel : generation.config.imageModel;
        setModel(pickDefaultDesignModel(generation.config, models, "", configured));
        setRatio(tool.meiyeFunction ? tryOnFunction(tool.meiyeFunction).defaultRatio : "1:1");
        setResolution("2K");
        setVideoSeconds("6");
        setModelPreset(commerceModelCatalog[0]!.id);
        setPose("");
        setOutputLanguage("中文");
        setBackground("自然摄影棚");
        setQuality("商品细节优先");
        setLocalOptions({ ...DEFAULT_ECOMMERCE_LOCAL_OPTIONS });
        outputRef.current = [];
        setOutputs([]);
        setSlots(createEcommerceSlots(tool));
        setAnalysis("");
        setPlanned(false);
        setApproval(undefined);
        setError("");
        setSaveError("");
        setBackgroundSaveError("");
        setNotice("");
        documentRef.current = undefined;
        setDocumentId(undefined);
    }, [tool, models, mode, generation.config, stopLocalSave]);
    useEffect(() => {
        if (previousTool.current !== tool.id) {
            operation.current?.abort();
            localSave.current?.abort();
            previousTool.current = tool.id;
            clearTask();
        }
    }, [tool.id, clearTask]);
    useEffect(() => {
        const configured = mode === "video" ? generation.config.videoModel : generation.config.imageModel;
        setModel(pickDefaultDesignModel(generation.config, models, model, configured));
    }, [models, model, mode, generation.config]);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            operation.current?.abort();
            localSave.current?.abort();
            historyLoad.current?.abort();
            outputRef.current.forEach((output) => {
                if (output.url?.startsWith("blob:")) URL.revokeObjectURL(output.url);
            });
            if (videoRef.current?.url.startsWith("blob:")) URL.revokeObjectURL(videoRef.current.url);
        };
    }, []);
    useEffect(() => {
        const owner = getActiveUserScope();
        const failed = (event: Event) => {
            const detail = (event as CustomEvent<{ owner: string; message: string }>).detail;
            if (detail?.owner !== owner || getActiveUserScope() !== owner) return;
            setNotice("");
            setError(detail.message);
        };
        window.addEventListener("commerce-download-error", failed);
        return () => window.removeEventListener("commerce-download-error", failed);
    }, []);

    const refreshHistory = useCallback(async () => {
        historyLoad.current?.abort();
        const controller = new AbortController();
        historyLoad.current = controller;
        setHistoryLoading(true);
        setHistoryError("");
        try {
            const response = await listDesignDocuments(controller.signal);
            const records = response.items.filter((item) => item.subModule === "ecommerce");
            if (controller.signal.aborted) return;
            setHistory(records.filter((item) => item.description !== "ecommerce-preferences"));
            const preference = records.find((item) => item.description === "ecommerce-preferences");
            if (!favoritesLoaded && preference) {
                const saved = await getDesignDocument(preference.id, controller.signal);
                const values = saved.doc.metadata?.ecommerceFavorites;
                if (!Array.isArray(values) || values.some((value) => typeof value !== "string")) throw new Error("常用工具记录格式无效");
                setFavorites(values.filter((id) => ECOMMERCE_STUDIO_TOOLS.some((entry) => entry.id === id)));
                favoriteDocument.current = preference.id;
            }
            setFavoritesLoaded(true);
        } catch (cause) {
            if (!controller.signal.aborted) setHistoryError(message(cause));
        } finally {
            if (!controller.signal.aborted) setHistoryLoading(false);
        }
    }, [favoritesLoaded]);
    useEffect(() => {
        void refreshHistory();
    }, []); // Initial document inventory, refreshed explicitly thereafter.
    useEffect(() => onDesignDocumentsChanged(() => void refreshHistory()), [refreshHistory]);

    const deleteHistory = useCallback(
        async (id: string) => {
            await deleteDesignDocument(id);
            setHistory((current) => current.filter((item) => item.id !== id));
            emitDesignDocumentsChanged();
            if (documentId === id) setDocumentId(undefined);
        },
        [documentId],
    );

    const toggleFavorite = (id: string) => {
        if (!favoritesLoaded) return;
        const next = favorites.includes(id) ? favorites.filter((value) => value !== id) : [...favorites, id];
        setFavorites(next);
        setSaveError("");
        favoriteWrites.current = favoriteWrites.current
            .catch(() => undefined)
            .then(async () => {
                const input = {
                    title: "电商视觉 · 常用工具",
                    description: "ecommerce-preferences",
                    coverUrl: "",
                    pageCount: 0,
                    doc: { schemaVersion: 1, title: "电商视觉 · 常用工具", preset: "ecommerce", pages: [], metadata: { subModule: "ecommerce", ecommerceFavorites: next } },
                };
                const saved = favoriteDocument.current ? await saveDesignDocument(favoriteDocument.current, input) : await createDesignDocument(input);
                favoriteDocument.current = saved.id;
            })
            .catch((cause) => {
                if (mounted.current) setSaveError(`收藏尚未保存到服务器：${message(cause)}`);
            });
    };

    const work = async (fn: (signal: AbortSignal) => Promise<void>) => {
        if (operation.current) return false;
        const controller = new AbortController();
        operation.current = controller;
        setBusy(true);
        setError("");
        setNotice("");
        setSaveError("");
        try {
            await fn(controller.signal);
            return true;
        } catch (cause) {
            if (mounted.current) setError(controller.signal.aborted ? "已停止当前操作。已提交的任务取消状态请查看任务中心。" : message(cause));
            return false;
        } finally {
            if (operation.current === controller) {
                operation.current = null;
                if (mounted.current) {
                    setBusy(false);
                    setProgress("");
                }
            }
        }
    };
    const cancel = () => {
        operation.current?.abort();
        generation.cancel();
        xiaoying.stop();
    };

    const importFiles = async (files: File[], asReference = false) =>
        work(async (signal) => {
            const imported: EcommerceMedia[] = [];
            for (const file of files) {
                signal.throwIfAborted();
                imported.push(await readEcommerceImage(file));
            }
            signal.throwIfAborted();
            if (asReference) setReferences((current) => [...current, ...imported].slice(0, 12));
            else {
                setProduct(imported[0]);
                if (tool.archetype === "local-utility") setReferences(imported.slice(1));
            }
        });
    const importMeiyeFiles = (slot: TryOnSlotKey, files: File[]) =>
        work(async (signal) => {
            const config = tool.meiyeFunction && tryOnFunction(tool.meiyeFunction).slots.find((entry) => entry.key === slot);
            if (!config) throw new Error("此工作流没有这个素材位置");
            const current = meiyeInputs.filter((input) => input.slot === slot);
            if (current.length + files.length > config.max) throw new Error(`${config.label}最多上传 ${config.max} 张，请先移除多余素材`);
            const imported: MeiyeInput[] = [];
            for (const file of files) {
                signal.throwIfAborted();
                imported.push({ slot, media: await readEcommerceImage(file) });
            }
            signal.throwIfAborted();
            setMeiyeInputs((inputs) => [...inputs, ...imported]);
        });
    const importAssets = useCallback(
        async (items: InsertAssetPayload[]) => {
            const asReference = assetReferenceMode.current;
            return work(async (signal) => {
                const imported = await Promise.all(items.map((item) => ecommerceAssetReference(item, signal)));
                signal.throwIfAborted();
                if (tool.meiyeFunction) {
                    const slot = tryOnFunction(tool.meiyeFunction).slots[0]!;
                    if (imported.length > slot.max) throw new Error(`${slot.label}最多选择 ${slot.max} 张素材`);
                    setMeiyeInputs((current) => [...current.filter((input) => input.slot !== slot.key), ...imported.map((media) => ({ slot: slot.key, media }))]);
                    return;
                }
                if (asReference) setReferences((current) => [...current, ...imported].slice(0, 12));
                else {
                    setProduct(imported[0]);
                    if (imported.length > 1) setReferences(imported.slice(1, 13));
                }
            });
        },
        [tool.meiyeFunction],
    );
    useEffect(() => {
        if (!assetContext?.assets.length || busy || sourceInputs.current === assetContext.assets) return;
        sourceInputs.current = assetContext.assets;
        const images = assetContext.assets.filter((item) => item.kind === "image");
        if (!images.length) {
            setError("电商视觉当前工具需要图片素材");
            return;
        }
        void importAssets(images).then((success) => {
            if (success)
                images
                    .map((item) => assetContext.assets.indexOf(item))
                    .sort((a, b) => b - a)
                    .forEach(assetContext.removeAsset);
        });
    }, [assetContext?.assets, busy, importAssets]);

    const useExample = () =>
        work(async (signal) => {
            const image = await loadRasterImage(sampleProductUrl, signal);
            const canvas = document.createElement("canvas");
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            try {
                const context = canvas.getContext("2d");
                if (!context) throw new Error("浏览器不支持读取示例图片");
                context.drawImage(image, 0, 0);
                const media = await readEcommerceImage(new File([await canvasBlob(canvas)], "植物润肤乳-绘制样品.png", { type: "image/png" }));
                signal.throwIfAborted();
                setProduct(media);
                setInstruction("为这款植物润肤乳制作商品视觉，保留瓶身、包装配色、标签结构与容量标识。整体自然克制，展示使用场景和包装细节，不添加未经证实的功效。");
                setNotice("已加载绘制样品。点击生成后由系统模型创建真实结果。");
            } finally {
                canvas.width = canvas.height = 0;
            }
        });

    const importVideo = (file: File) =>
        work(async (signal) => {
            if (!["video/mp4", "video/webm"].includes(file.type) || file.size > 128 * 1024 * 1024) throw new Error("参考视频支持 MP4、WebM，不能超过 128 MB");
            const uploaded = await uploadResourceFile(file, "video", { fileName: file.name, signal });
            signal.throwIfAborted();
            if (videoRef.current?.url.startsWith("blob:")) URL.revokeObjectURL(videoRef.current.url);
            setSourceVideo({ id: uploaded.id, name: file.name, type: file.type, url: URL.createObjectURL(file), storageKey: resourceStorageKey(uploaded.id), bytes: file.size });
        });

    const prepareInputs = async (signal: AbortSignal) => {
        if (tool.meiyeFunction) {
            const uploaded = await Promise.all(meiyeInputs.map(async (input) => ({ ...input, media: await uploadEcommerceMedia(input.media, signal) })));
            signal.throwIfAborted();
            if (mounted.current) setMeiyeInputs(uploaded);
            return { product: uploaded[0]?.media, references: uploaded.slice(1).map((input) => input.media), meiyeInputs: uploaded };
        }
        const uploaded = product ? await uploadEcommerceMedia(product, signal) : undefined;
        const others = await Promise.all(references.map((reference) => uploadEcommerceMedia(reference, signal)));
        signal.throwIfAborted();
        if (mounted.current) {
            setProduct(uploaded);
            setReferences(others);
        }
        return { product: uploaded, references: others, meiyeInputs: undefined };
    };
    const snapshot = (prepared: { product?: EcommerceMedia; references: EcommerceMedia[] }, batchOutputs = outputRef.current): EcommerceBatch => ({
        version: 1,
        toolId: tool.id,
        instruction,
        product: prepared.product ? storedEcommerceMedia(prepared.product) : undefined,
        references: prepared.references.map(storedEcommerceMedia),
        model,
        ratio,
        resolution,
        slots,
        outputs: batchOutputs,
        analysis,
        ...(tool.meiyeFunction ? { meiye: { options: meiyeOptions, slots: meiyeInputs.map((input) => input.slot) } } : {}),
        settings: { outputLanguage, background, quality, modelPreset, pose, videoSeconds, localOptions },
        sourceVideo: sourceVideo?.storageKey ? { storageKey: sourceVideo.storageKey, name: sourceVideo.name, mimeType: sourceVideo.type, bytes: sourceVideo.bytes } : undefined,
        createdAt: new Date().toISOString(),
    });
    const persist = async (batch: EcommerceBatch, title = `${tool.name} · ${new Date().toLocaleDateString("zh-CN")}`) => {
        // A superseded background save may already be in flight. Keep document
        // writes in order so it cannot overwrite a newer foreground batch.
        await localSaveDone.current;
        const input = ecommerceDocumentInput(title, batch);
        const saved = documentRef.current ? await saveDesignDocument(documentRef.current, input) : await createDesignDocument(input);
        documentRef.current = saved.id;
        if (mounted.current) {
            setDocumentId(saved.id);
            setHistory((current) => [saved, ...current.filter((record) => record.id !== saved.id)]);
        }
    };

    const handleAgentResult = async (result: DesignXiaoyingResult, action: AgentAction) => {
        if (result.status === "waiting_approval") {
            setApproval({ result, action });
            setNotice("小影需要你的确认，请在结果区查看操作预览。");
            return;
        }
        if (result.status !== "completed") throw new Error(result.failureMessage || (result.status === "cancelled" ? "小影已停止" : "小影尚未完成，请在任务中心检查运行状态"));
        const text = result.assistantText.trim() || result.summary.trim();
        if (!text) throw new Error("小影没有返回内容，请调整要求后重试");
        let nextSlots: EcommerceSlot[] | undefined;
        if (action === "slots" || action === "one-sentence") {
            nextSlots = parseEcommerceAgentSlots(text);
            setSlots(nextSlots);
            setPlanned(true);
            setNotice("小影已规划用途与提示词，可检查后开始生成。");
        } else if (action === "recognize") {
            setInstruction((current) => `${current}${current ? "\n\n" : ""}${text}`);
            setNotice("已补充小影识别的商品信息，请核对后生成。");
        } else {
            setAnalysis(text);
            setNotice("小影分析已完成");
        }
        setApproval(undefined);
        return { text, nextSlots };
    };
    const askAgent = (action: AgentAction) =>
        work(async (signal) => {
            stopLocalSave();
            if (!capabilities.available.text) throw new Error("当前系统未配置可用文本模型，请联系管理员配置小影通道");
            if (!product && !tool.isLearning) throw new Error("请先上传商品图片");
            if (action !== "recognize" && !instruction.trim() && !tool.isLearning) throw new Error("请先填写商品信息与创作要求");
            const prepared = await prepareInputs(signal);
            const attachments = [prepared.product, ...prepared.references]
                .filter((media): media is EcommerceMedia => Boolean(media))
                .map((media) => ({ resourceId: resourceIdFromStorageKey(media.storageKey!)!, storageKey: media.storageKey! as `resource:${string}`, kind: "image" as const, role: "reference" as const, name: media.name }));
            const task =
                action === "recognize"
                    ? "识别图中可见的商品材质、配色、结构、文字和可确认卖点。区分事实与不确定项，不编造功效、认证或规格。返回简洁中文。"
                    : action === "slots" || action === "one-sentence"
                      ? `策划${tool.name}的图片用途与可执行提示词。只输出 JSON {"slots":[{"purpose":"用途","prompt":"完整生图提示词","ratio":"1:1"}]}。期望 ${slots.length} 张，每张只做一个用途，保持商品一致，最多 20 张。只规划，不调用任何生图、视频、修改、删除或对外发布工具。`
                      : tool.isLearning
                        ? `为用户提供「${tool.name}」的电商创作教程或可复制的提示词。解释影策工作台中可执行的操作，避免虚构平台限制。`
                        : `执行「${tool.name}」：输出 ${outputLanguage} 的结构化分析或文案。用标题、要点、行动建议组织内容。点击率预测只能输出基于视觉的相对判断及不确定性，未经实测不可伪造 CTR 数值；合规判断注明需要核查的证据。不要调用生图、视频、修改、删除或对外发布工具。`;
            setProgress("小影正在分析商品与需求");
            const result = await xiaoying.run({
                prompt: `${task}\n商品信息与需求：${instruction || "请从此工具的基本用法开始"}\n背景倾向：${background}\n文字语言：${outputLanguage}`,
                attachments,
                surface: "creation",
                documentId: documentRef.current,
                signal,
                onProgress: setProgress,
            });
            signal.throwIfAborted();
            const handled = await handleAgentResult(result, action);
            if (result.status === "completed") {
                try {
                    const batch = snapshot(prepared);
                    if (action === "analyze") batch.analysis = handled!.text;
                    if (action === "recognize") batch.instruction = `${instruction}${instruction ? "\n\n" : ""}${handled!.text}`;
                    if (handled?.nextSlots) batch.slots = handled.nextSlots;
                    await persist(batch);
                } catch (cause) {
                    setSaveError(`结果已返回，但记录尚未保存：${message(cause)}`);
                }
            }
        });
    const decideApproval = (decision: "approve" | "reject") =>
        work(async (signal) => {
            stopLocalSave();
            if (!approval?.result.runId || !approval.result.approval) return;
            const pending = approval;
            const decisionResult = await xiaoying.decideApproval(pending.result.runId!, pending.result.approval!.approvalId, decision);
            if (!decisionResult.accepted) throw new Error("小影审批尚未接受，请刷新任务状态后重试");
            if (decision === "reject") {
                setApproval(undefined);
                setNotice("已拒绝此操作");
                return;
            }
            const { run } = await getAgentRun(pending.result.runId!, signal);
            const result = await xiaoying.resume(run, { signal });
            const handled = await handleAgentResult(result, pending.action);
            if (handled) {
                const prepared = await prepareInputs(signal);
                const batch = snapshot(prepared);
                if (handled.nextSlots) batch.slots = handled.nextSlots;
                if (pending.action === "analyze") batch.analysis = handled.text;
                if (pending.action === "recognize") batch.instruction = `${instruction}${instruction ? "\n\n" : ""}${handled.text}`;
                try {
                    await persist(batch);
                } catch (cause) {
                    setSaveError(`小影结果已返回，记录保存失败：${message(cause)}`);
                }
            }
        });

    const runBatch = (only?: EcommerceOutput) =>
        work(async (signal) => {
            stopLocalSave();
            if (tool.archetype === "local-utility") throw new Error("此工具仅执行本地图片处理，请使用“开始本地处理”");
            if (!tool.meiyeFunction && !product) throw new Error("请先上传商品图片");
            if (!model || !models.includes(model)) throw new Error("请选择当前系统可用的生成模型");
            if (!tool.meiyeFunction && !instruction.trim()) throw new Error("请填写商品卖点或创作要求");
            const prepared = await prepareInputs(signal);
            const preset = commerceModelCatalog.find((entry) => entry.id === modelPreset);
            const selected = only ? [slots.find((slot) => slot.id === only.slotId) || { id: only.slotId, purpose: only.name, prompt: only.prompt, ratio: only.ratio, resolution: only.resolution }] : slots;
            if (selected.length < 1 || selected.length > MAX_ECOMMERCE_OUTPUTS) throw new Error("每批生成数量必须为 1–20");
            const generated: EcommerceOutput[] =
                tool.meiyeFunction && workflowDraft && prepared.meiyeInputs
                    ? only
                        ? [{ ...only, id: crypto.randomUUID(), status: "queued", storageKey: undefined, url: undefined, taskId: undefined, assetId: undefined, error: undefined }]
                        : buildMeiyeOutputs({ ...meiyeDraft(tool.meiyeFunction, meiyeOptions, prepared.meiyeInputs, instruction, ratio, resolution), count: workflowDraft.count }, prepared.meiyeInputs)
                    : selected.map((slot) => {
                          if (!slot.purpose.trim()) throw new Error("请补全每张图片的用途");
                          const size = resolveEcommerceSlotSize(slot, { ratio, resolution });
                          return {
                              id: crypto.randomUUID(),
                              slotId: slot.id,
                              name: slot.purpose,
                              kind: mode,
                              status: "queued",
                              prompt: [
                                  tool.name,
                                  `用途：${slot.purpose}`,
                                  instruction,
                                  slot.prompt,
                                  `背景：${background}；质量要求：${quality}；画面文字：${outputLanguage}。`,
                                  tool.archetype === "model-tryon" ? `${preset ? ecommerceModelIdentity(preset) : "模特形象以用户上传的参考图为准。"}\n姿势与场景：${pose || "自然站姿，完整展示商品"}` : "",
                                  "严格保持参考商品的形状、颜色、商标、材质与细节，不擅自添加未经证实的产品声明。",
                              ]
                                  .filter(Boolean)
                                  .join("\n"),
                              ratio: size.ratio,
                              resolution: size.resolution,
                              sources: [ecommerceSourceImage(prepared.product!)],
                          };
                      });
            if (!only) releaseOutputs();
            const combined = only ? outputRef.current.map((output) => (output.id === only.id ? generated[0]! : output)) : generated;
            updateOutputs(combined);
            const batch = snapshot(prepared, combined);
            await persist(batch);
            const patchOutput = (id: string, patch: Partial<EcommerceOutput>) => {
                const index = combined.findIndex((output) => output.id === id);
                combined[index] = { ...combined[index]!, ...patch };
                updateOutputs([...combined]);
            };
            let completed = 0;
            const runOutput = async (output: EcommerceOutput) => {
                patchOutput(output.id, { status: "running" });
                try {
                    const referenceImages = tool.meiyeFunction
                        ? meiyeReferences(
                              output,
                              [prepared.product, ...prepared.references].filter((media): media is EcommerceMedia => Boolean(media)),
                              combined,
                          )
                        : [prepared.product!, ...prepared.references];
                    const result = await generation.run({
                        mode,
                        model,
                        toolId: tool.id,
                        prompt: output.prompt,
                        referenceImages,
                        referenceVideos: sourceVideo ? [sourceVideo] : undefined,
                        signal,
                        configOverrides: { size: output.ratio, imageResolution: output.resolution, count: "1", videoSeconds },
                        metadata: { designDocumentId: documentRef.current, slotId: output.slotId, purpose: output.name },
                        onTaskUpdate: (task) => patchOutput(output.id, { taskId: task.id }),
                    });
                    const media = mode === "video" ? result.video : result.images?.[0];
                    if (!media) throw new Error(`模型未返回${mode === "video" ? "视频" : "图片"}结果`);
                    if (mode === "image" && result.images?.length !== 1) throw new Error("该用途应返回一张图片，模型返回数量不匹配，请重试");
                    signal.throwIfAborted();
                    let storageKey = media.storageKey;
                    let width = media.width,
                        height = media.height,
                        bytes = media.bytes,
                        mimeType = media.mimeType;
                    if (!storageKey || !width || !height || !mimeType || bytes == null) {
                        const blob = await creativeResultBlob(media, signal);
                        if (!blob.type.startsWith(`${mode}/`)) throw new Error("通道返回了无法识别的媒体类型");
                        bytes = blob.size;
                        mimeType = blob.type;
                        if (mode === "image" && (!width || !height)) {
                            const url = URL.createObjectURL(blob);
                            try {
                                const image = await loadRasterImage(url, signal);
                                width = image.naturalWidth;
                                height = image.naturalHeight;
                            } finally {
                                URL.revokeObjectURL(url);
                            }
                        }
                        if (mode === "video" && (!width || !height)) {
                            const size = await readEcommerceVideoSize(blob, signal);
                            width = size.width;
                            height = size.height;
                        }
                        if (!storageKey) storageKey = resourceStorageKey((await uploadResourceFile(blob, mode, { fileName: output.name, width, height, signal })).id);
                    }
                    patchOutput(output.id, { status: "completed", storageKey, width, height, mimeType, bytes, url: resolveResourceUrl(storageKey) });
                } catch (cause) {
                    patchOutput(output.id, { status: signal.aborted ? "cancelled" : "error", error: message(cause) });
                }
                completed++;
                if (mounted.current) setProgress(`${completed} / ${generated.length} 已处理`);
            };
            if (tool.meiyeFunction) await runMeiyeSchedule(generated, runOutput, signal);
            else {
                let next = 0;
                await Promise.all(
                    Array.from({ length: Math.min(3, generated.length) }, async () => {
                        while (next < generated.length && !signal.aborted) {
                            await runOutput(generated[next++]!);
                        }
                    }),
                );
            }
            if (signal.aborted)
                for (const output of combined)
                    if (output.status === "queued") {
                        output.status = "cancelled";
                        output.error = "已取消排队";
                    }
            updateOutputs([...combined]);
            try {
                await persist({ ...batch, outputs: [...combined] });
            } catch (cause) {
                if (mounted.current) setSaveError(`生成结果已保留在当前页面，记录保存失败：${message(cause)}`);
            }
            const failures = combined.filter((output) => output.status === "error").length;
            if (mounted.current) {
                if (signal.aborted) setNotice("已停止本批任务。已完成结果可继续导出。");
                else if (failures) setError(`${failures} 个用途生成失败，可在对应卡片单独重试。`);
                else setNotice(`已生成 ${generated.length} 个结果`);
            }
        });

    const runLocal = () =>
        work(async (signal) => {
            stopLocalSave();
            setBackgroundSaveError("");
            const sourceProduct = product;
            const sourceReferences = [...references];
            const result = await processEcommerceImages(
                tool.name,
                [sourceProduct, ...sourceReferences].filter((media): media is EcommerceMedia => Boolean(media)),
                localOptions,
                signal,
            );
            signal.throwIfAborted();
            releaseOutputs();
            result.forEach(({ output, blob }) => localBlobs.current.set(output.id, blob));
            updateOutputs(result.map(({ output }) => output));
            setNotice(`已在本地完成 ${result.length} 张图片处理，可直接下载。`);

            const session = captureUserSession();
            const controller = new AbortController();
            const previousSave = localSaveDone.current;
            const savedDocumentId = documentRef.current;
            const title = `${tool.name} · ${new Date().toLocaleDateString("zh-CN")}`;
            localSave.current = controller;
            setBackgroundSaving(true);
            const abort = () => controller.abort();
            session.signal.addEventListener("abort", abort, { once: true });
            const assertActive = () => {
                controller.signal.throwIfAborted();
                assertCurrentUserSession(session);
                if (!mounted.current || localSave.current !== controller) throw new DOMException("此批次已离开当前工作台", "AbortError");
            };
            localSaveDone.current = (async () => {
                try {
                    assertActive();
                    const prepared = {
                        product: sourceProduct ? await uploadEcommerceMedia(sourceProduct, controller.signal) : undefined,
                        references: await Promise.all(sourceReferences.map((reference) => uploadEcommerceMedia(reference, controller.signal))),
                    };
                    assertActive();
                    const uploadedSources = new Map([prepared.product, ...prepared.references].filter((media): media is EcommerceMedia => Boolean(media)).map((media) => [media.id, ecommerceSourceImage(media)]));
                    setProduct((current) => (current && current.id === sourceProduct?.id && prepared.product ? { ...current, storageKey: prepared.product.storageKey } : current));
                    setReferences((current) => current.map((reference) => ({ ...reference, storageKey: uploadedSources.get(reference.id)?.storageKey || reference.storageKey })));
                    const stored: EcommerceOutput[] = [];
                    for (const { output, blob } of result) {
                        assertActive();
                        const current = outputRef.current.find((item) => item.id === output.id);
                        const storageKey =
                            current?.storageKey ||
                            resourceStorageKey((await uploadResourceFile(blob, "image", { width: output.width, height: output.height, fileName: output.name, idempotencyKey: `design-ecommerce-output:${output.id}`, signal: controller.signal })).id);
                        assertActive();
                        stored.push({ ...output, ...current, storageKey, sources: output.sources?.map((source) => uploadedSources.get(source.id) || source) });
                    }
                    const storedById = new Map(stored.map((output) => [output.id, output]));
                    updateOutputs(
                        outputRef.current.map((output) =>
                            storedById.has(output.id) ? { ...storedById.get(output.id)!, ...output, storageKey: output.storageKey || storedById.get(output.id)!.storageKey, sources: storedById.get(output.id)!.sources } : output,
                        ),
                    );
                    await previousSave;
                    assertActive();
                    const batch = snapshot(
                        prepared,
                        stored.map((output) => ({ ...output, ...outputRef.current.find((current) => current.id === output.id) })),
                    );
                    const input = ecommerceDocumentInput(title, batch);
                    const saved = savedDocumentId ? await saveDesignDocument(savedDocumentId, input) : await createDesignDocument(input);
                    assertActive();
                    documentRef.current = saved.id;
                    setDocumentId(saved.id);
                    setHistory((current) => [saved, ...current.filter((record) => record.id !== saved.id)]);
                } catch (cause) {
                    if (mounted.current && localSave.current === controller && !controller.signal.aborted) setBackgroundSaveError(`本地处理成功，云端记录尚未保存：${message(cause)}。图片仍可下载，也可单独存入资产库。`);
                } finally {
                    session.signal.removeEventListener("abort", abort);
                    if (localSave.current === controller) {
                        localSave.current = null;
                        if (mounted.current) setBackgroundSaving(false);
                    }
                }
            })();
        });

    const saveAssetInternal = async (output: EcommerceOutput, signal?: AbortSignal) => {
        if (output.assetId) {
            await saveRemoteAssetsNow();
            return output.assetId;
        }
        if (output.status !== "completed") throw new Error("此结果尚未完成");
        if (!output.width || !output.height || !output.mimeType || output.bytes == null) throw new Error("结果媒体信息不完整，请重新生成后保存");
        let storageKey = output.storageKey;
        if (!storageKey) {
            const blob = localBlobs.current.get(output.id) || (await creativeResultBlob({ dataUrl: ecommerceOutputUrl(output) }, signal));
            const uploaded = await uploadResourceFile(blob, output.kind, { fileName: output.name, width: output.width, height: output.height, idempotencyKey: `design-ecommerce-output:${output.id}`, signal });
            storageKey = resourceStorageKey(uploaded.id);
        }
        const url = resolveResourceUrl(storageKey);
        const common = {
            title: output.name,
            coverUrl: output.kind === "image" ? url : "",
            source: "design-studio",
            tags: ["设计工作台", "电商视觉", tool.name],
            metadata: { pluginId: "design-studio", subModule: "ecommerce", toolId: tool.id, slotId: output.slotId },
        };
        const data = { storageKey, width: output.width, height: output.height, bytes: output.bytes, mimeType: output.mimeType };
        const assetId = await useAssetStore
            .getState()
            .addGenerationAsset(`design-ecommerce:${output.id}`, output.kind === "image" ? { ...common, kind: "image", data: { ...data, dataUrl: url } } : { ...common, kind: "video", data: { ...data, url } }, signal);
        updateOutputs(outputRef.current.map((item) => (item.id === output.id ? { ...item, storageKey, assetId } : item)));
        await saveRemoteAssetsNow();
        return assetId;
    };
    const saveAsset = (output: EcommerceOutput) =>
        work(async (signal) => {
            await saveAssetInternal(output, signal);
            setNotice("结果已保存到资产库与服务器");
        });
    const download = (output: EcommerceOutput) =>
        work(async () => {
            await downloadBrowserMedia({ fileName: outputFileName(output), storageKey: output.storageKey, url: ecommerceOutputUrl(output) });
        });
    const downloadZip = () =>
        work(async (signal) => {
            const ready = outputRef.current.filter((output) => output.status === "completed");
            if (!ready.length) throw new Error("请先生成结果");
            const planImage = (output: EcommerceOutput): EcommercePlanImage => ({
                id: output.id,
                imageType: output.name,
                platform: "",
                language: outputLanguage,
                goal: "",
                theme: "",
                composition: "",
                mainVisual: "",
                verifiedClaims: "",
                copy: "",
                lighting: "",
                fidelity: "",
                prompt: output.prompt,
                negativePrompt: "",
                imageModel: model,
                ratio: output.ratio,
                resolution: output.resolution,
                taskId: output.taskId,
            });
            const serverItems = ready.map((output, index) => ({ image: planImage(output), assetId: output.assetId || "", index, resourceId: resourceIdFromStorageKey(output.storageKey || "") || undefined }));
            if (ready.length > 1 && ready.every((output) => output.kind === "image") && startEcommerceDownload(serverItems)) {
                setNotice("已交给浏览器打包下载");
                return;
            }
            if (ready.length > 1 && ready.every((output) => output.kind === "image" && !localBlobs.current.has(output.id))) {
                const items: EcommerceExportItem[] = [];
                for (const [index, output] of ready.entries()) {
                    signal.throwIfAborted();
                    const assetId = await saveAssetInternal(output, signal);
                    items.push({ assetId, index, image: planImage(output) });
                }
                await exportEcommerceZip(tool.name, items);
            } else {
                const files = [];
                for (const [index, output] of ready.entries()) {
                    signal.throwIfAborted();
                    const blob = localBlobs.current.get(output.id) || (await creativeResultBlob({ dataUrl: ecommerceOutputUrl(output), storageKey: output.storageKey }, signal));
                    files.push({ name: `${String(index + 1).padStart(2, "0")}-${outputFileName(output, blob.type || output.mimeType)}`, data: blob });
                }
                const blob = await createZip(files);
                const url = URL.createObjectURL(blob);
                try {
                    await downloadBrowserMedia({ fileName: `${tool.name}.zip`, url });
                } finally {
                    setTimeout(() => URL.revokeObjectURL(url), 30_000);
                }
            }
            setNotice("ZIP 文件已导出");
        });
    const handoff = (output: EcommerceOutput, target: DesignHandoffTarget) => {
        if (busy) return;
        try {
            const item = createEcommerceHandoff({ ...output, url: ecommerceOutputUrl(output) }, target);
            const blob = localBlobs.current.get(output.id);
            if (blob && !output.storageKey) {
                item.file = new File([blob], output.name, { type: blob.type });
                item.url = undefined;
            }
            useDesignHandoffStore.getState().send(target, [item], "ecommerce");
            navigate(`/plugins/design/${target}`);
        } catch (cause) {
            setError(message(cause));
        }
    };
    const restoreHistory = (id: string) =>
        work(async (signal) => {
            stopLocalSave();
            setBackgroundSaveError("");
            await localSaveDone.current;
            signal.throwIfAborted();
            const record = await getDesignDocument(id, signal);
            const batch = readEcommerceBatch(record.doc);
            const target = ECOMMERCE_STUDIO_TOOLS.find((entry) => entry.id === batch.toolId);
            if (!target) throw new Error("此记录对应的工具已不存在");
            if (target.id !== tool.id) {
                const pathname = ecommerceToolPath(target);
                historyNavigation.current = { pathname, documentId: id };
                navigate(pathname, { state: { ecommerceHistoryId: id } });
                return;
            }
            const restoredProduct = batch.product ? await restoreEcommerceMedia(batch.product, signal) : undefined;
            const restoredReferences = await Promise.all((batch.references || []).map((entry) => restoreEcommerceMedia(entry, signal)));
            signal.throwIfAborted();
            releaseOutputs();
            previousTool.current = target.id;
            setProduct(restoredProduct);
            setReferences(restoredReferences);
            if (target.meiyeFunction) {
                if (!batch.meiye) throw new Error("此梅野记录缺少素材位置，请重新创建批次");
                const media = [restoredProduct, ...restoredReferences].filter((entry): entry is EcommerceMedia => Boolean(entry));
                if (media.length !== batch.meiye.slots.length) throw new Error("梅野记录的素材数量与位置不一致");
                setMeiyeInputs(media.map((entry, index) => ({ slot: batch.meiye!.slots[index]!, media: entry })));
                setMeiyeOptions(batch.meiye.options);
            }
            setInstruction(batch.instruction);
            setSlots(batch.slots);
            setModel(batch.model);
            setRatio(batch.ratio);
            setResolution(batch.resolution);
            setAnalysis(batch.analysis || "");
            setPlanned(batch.slots.some((slot) => Boolean(slot.prompt)));
            if (batch.settings) {
                setOutputLanguage(batch.settings.outputLanguage);
                setBackground(batch.settings.background);
                setQuality(batch.settings.quality);
                setModelPreset(batch.settings.modelPreset);
                setPose(batch.settings.pose);
                setVideoSeconds(batch.settings.videoSeconds);
                setLocalOptions(batch.settings.localOptions || { ...DEFAULT_ECOMMERCE_LOCAL_OPTIONS });
            }
            if (videoRef.current?.url.startsWith("blob:")) URL.revokeObjectURL(videoRef.current.url);
            setSourceVideo(
                batch.sourceVideo
                    ? {
                          id: resourceIdFromStorageKey(batch.sourceVideo.storageKey) || batch.sourceVideo.storageKey,
                          name: batch.sourceVideo.name,
                          type: batch.sourceVideo.mimeType,
                          storageKey: batch.sourceVideo.storageKey,
                          url: resolveResourceUrl(batch.sourceVideo.storageKey),
                          bytes: batch.sourceVideo.bytes,
                      }
                    : undefined,
            );
            updateOutputs(
                batch.outputs.map((output) => ({
                    ...output,
                    sources: output.sources?.length ? output.sources : batch.product && (target.archetype !== "local-utility" || !batch.references?.length) ? [{ id: `history-product:${id}`, ...batch.product }] : undefined,
                    ...(["queued", "running"].includes(output.status) ? { status: "error" as const, error: "此记录的任务状态尚未同步，请在任务中心查看后再决定是否重试。" } : { url: output.storageKey ? resolveResourceUrl(output.storageKey) : undefined }),
                })),
            );
            documentRef.current = id;
            setDocumentId(id);
            setNotice("已恢复生成记录");
        });
    const isHistoryNavigation = (next: { pathname: string; state: unknown }) => next.pathname === historyNavigation.current?.pathname && (next.state as { ecommerceHistoryId?: string } | null)?.ecommerceHistoryId === historyNavigation.current?.documentId;
    const copyAnalysis = async () => {
        setError("");
        setNotice("");
        try {
            await navigator.clipboard.writeText(analysis);
            setNotice("文案已复制");
        } catch (cause) {
            setError(`文案复制失败：${message(cause)}。可手动选择结果区文字复制。`);
        }
    };
    const primary = () => (tool.archetype === "local-utility" ? runLocal() : tool.archetype === "text-and-listing" ? askAgent("analyze") : tool.archetype === "one-sentence-agent" && !planned ? askAgent("one-sentence") : runBatch());

    return {
        tool,
        product,
        references,
        meiyeInputs,
        meiyeOptions,
        setMeiyeOptions,
        workflowDraft,
        outputCount,
        importMeiyeFiles,
        removeMeiyeInput: (id: string) => setMeiyeInputs((inputs) => inputs.filter((input) => input.media.id !== id)),
        sourceVideo,
        instruction,
        setInstruction,
        slots,
        setSlots,
        model,
        setModel,
        models,
        ratio,
        setRatio,
        resolution,
        setResolution,
        videoSeconds,
        setVideoSeconds,
        modelPreset,
        setModelPreset,
        pose,
        setPose,
        outputLanguage,
        setOutputLanguage,
        background,
        setBackground,
        quality,
        setQuality,
        localOptions,
        setLocalOptions,
        outputs,
        analysis,
        planned,
        busy,
        progress,
        error,
        saveError,
        backgroundSaving,
        backgroundSaveError,
        notice,
        history,
        historyLoading,
        historyError,
        favorites,
        favoritesLoaded,
        approval,
        documentId,
        generation,
        xiaoying,
        capabilities,
        assetContext,
        openAssets: (asReference = false) => {
            assetReferenceMode.current = asReference;
            assetContext.openAssetPicker();
        },
        clearTask,
        refreshHistory,
        deleteHistory,
        toggleFavorite,
        importFiles,
        importVideo,
        useExample,
        askAgent,
        decideApproval,
        runBatch,
        cancel,
        saveAsset,
        download,
        downloadZip,
        handoff,
        restoreHistory,
        isHistoryNavigation,
        copyAnalysis,
        primary,
        removeReference: (id: string) => setReferences((current) => current.filter((item) => item.id !== id)),
        removeProduct: () => setProduct(undefined),
        removeVideo: () => {
            if (videoRef.current?.url.startsWith("blob:")) URL.revokeObjectURL(videoRef.current.url);
            setSourceVideo(undefined);
        },
    };
}

export type EcommerceWorkspace = ReturnType<typeof useEcommerceWorkspace>;
