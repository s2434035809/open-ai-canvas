import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router";
import { Alert, Button, Input, Progress, Segmented, Space, Tag } from "antd";
import { ArrowUpRight, Columns2, Download, Eye, FolderOpen, Image as ImageIcon, ImagePlus, Maximize, Minus, Palette, Plus, Redo2, RotateCcw, Save, SlidersHorizontal, Sparkles, Trash2, Undo2, Upload } from "lucide-react";
import { saveAs } from "file-saver";
import { AppModal } from "@/components/ui/product/app-modal";
import { getActiveUserScope } from "@/lib/user-scope";
import { useAssetStore } from "@/stores/use-asset-store";
import { getResourceBlob, resourceFileUrl, resourceIdFromStorageKey, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import type { AgentCreationAttachment } from "@/services/api/agent";
import { saveRemoteAssetsNow } from "@/services/user-data-sync";
import { useDesignCapabilities } from "@/pages/design/shared/capabilities";
import { useDesignHandoffStore, type DesignHandoffItem } from "@/pages/design/shared/use-design-handoff-store";
import { useDesignProject } from "@/pages/design/shared/use-design-project";
import { uploadDesignAgentAttachment, useDesignXiaoying } from "@/pages/design/shared/use-design-xiaoying";
import type { StudioAssetContext } from "@/pages/design/shell/design-studio-shell";
import { ColorControls } from "./color-controls";
import { buildColorCube, buildColorTransform, cropGeometry, DEFAULT_COLOR_GRADING, encodeCube, LUT_PRESETS, parseColorGradingResponse, parseCube, type ColorCube, type ColorGradingParams } from "./color-grading";
import { colorAssetInput, colorFileInput, colorVideoMimeType, importColorMedia, newColorProject, readColorProject, recordGradedVideo, restoreColorMedia, type ColorMedia, type ColorMediaInput, type ColorProject } from "./color-media";
import { mediaSize, renderColorImage } from "./color-renderer";
import { ColorStage } from "./color-stage";
import "./color-studio.css";

const colorHref = (id: string) => `/plugins/design/suite/color${id ? `/${encodeURIComponent(id)}` : ""}`;
const colorError = (cause: unknown) => (cause instanceof Error ? cause.message : "调色操作失败");
const imageFormats = { PNG: "image/png", JPEG: "image/jpeg", WebP: "image/webp" } as const;
type Format = keyof typeof imageFormats;
type Adjustment = Pick<ColorProject, "params" | "customLut">;
type History = { undo: Adjustment[]; redo: Adjustment[] };
type Operation = "source" | "lut" | "agent" | "output";
type SavedMedia = { key: string; media: ColorMedia };
type SavedLut = { key: string; cube: ColorCube };
type IncomingMedia = DesignHandoffItem & { inboxId: string };

function saveName(name: string, suffix: string) {
    const title = name.trim() || "调色工程";
    return `${title.replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")}.${suffix}`;
}

export default function ColorStudio({ projectId }: { projectId?: string }) {
    const navigate = useNavigate();
    const assetContext = useOutletContext<StudioAssetContext>();
    const agent = useDesignXiaoying();
    const { available } = useDesignCapabilities();
    const project = useDesignProject({
        subModule: "suite-color",
        projectId,
        title: "未命名调色",
        createState: newColorProject,
        parseState: readColorProject,
        projectHref: colorHref,
        storageKeys: ({ source, customLut }) => [source?.storageKey, customLut?.storageKey].filter((key): key is string => Boolean(key)),
    });
    const { state, setState, loadError, loading } = project;
    const sourceInput = useRef<HTMLInputElement>(null);
    const lutInput = useRef<HTMLInputElement>(null);
    const agentInput = useRef<HTMLInputElement>(null);
    const loadedMedia = useRef<SavedMedia | undefined>(undefined);
    const loadedLut = useRef<SavedLut | undefined>(undefined);
    const operation = useRef<AbortController | undefined>(undefined);
    const adjustment = useRef<Adjustment>({ params: state.params, customLut: state.customLut });
    adjustment.current = { params: state.params, customLut: state.customLut };
    const gesture = useRef<{ captured: boolean } | undefined>(undefined);
    const [history, setHistory] = useState<History>({ undo: [], redo: [] });
    const [mediaEntry, setMediaEntry] = useState<SavedMedia>();
    const [lutEntry, setLutEntry] = useState<SavedLut>();
    const [phase, setPhase] = useState<Operation>();
    const [restoringMedia, setRestoringMedia] = useState(false);
    const [error, setError] = useState("");
    const [mediaError, setMediaError] = useState("");
    const [lutError, setLutError] = useState("");
    const [notice, setNotice] = useState("");
    const [historyOpen, setHistoryOpen] = useState(false);
    const [exportOpen, setExportOpen] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [deleteRowTarget, setDeleteRowTarget] = useState<{ id: string; title: string } | null>(null);
    const [deletingRow, setDeletingRow] = useState(false);
    const [agentOpen, setAgentOpen] = useState(false);
    const [look, setLook] = useState("");
    const [lookFile, setLookFile] = useState<File>();
    const [format, setFormat] = useState<Format>("PNG");
    const [backend, setBackend] = useState<"webgl2" | "canvas2d">();
    const [mobilePane, setMobilePane] = useState<"preview" | "params">("preview");
    const [previewMode, setPreviewMode] = useState<"original" | "graded" | "split">("graded");
    const [previewZoom, setPreviewZoom] = useState(100);
    const [progress, setProgress] = useState(0);
    const [handoff, setHandoff] = useState<IncomingMedia[]>([]);
    const incoming = useRef<IncomingMedia[]>([]);
    const scope = getActiveUserScope();
    const shellAssets = assetContext?.assets;
    const busy = Boolean(phase) || loading || restoringMedia;

    function replaceMedia(entry?: SavedMedia) {
        if (loadedMedia.current === entry) return;
        loadedMedia.current?.media.release();
        loadedMedia.current = entry;
        setMediaEntry(entry);
        setBackend(undefined);
    }

    function clearHistory() {
        gesture.current = undefined;
        setHistory({ undo: [], redo: [] });
    }

    useEffect(
        () => () => {
            operation.current?.abort();
            operation.current = undefined;
            loadedMedia.current?.media.release();
            loadedMedia.current = undefined;
        },
        [],
    );

    useEffect(() => {
        clearHistory();
        setNotice("");
        setError("");
        setLookFile(undefined);
        setLook("");
        setHistoryOpen(false);
        return () => {
            operation.current?.abort();
            operation.current = undefined;
            setPhase(undefined);
        };
    }, [project.sessionKey]);

    const source = state.source;
    useEffect(() => {
        const controller = new AbortController();
        setMediaError("");
        setRestoringMedia(false);
        if (source?.storageKey !== loadedMedia.current?.key) replaceMedia();
        if (source && !loadedMedia.current) {
            setRestoringMedia(true);
            void restoreColorMedia(source, controller.signal)
                .then((media) => {
                    if (controller.signal.aborted) media.release();
                    else replaceMedia({ key: source.storageKey, media });
                })
                .catch((cause: unknown) => {
                    if (!controller.signal.aborted) setMediaError(colorError(cause));
                })
                .finally(() => {
                    if (!controller.signal.aborted) setRestoringMedia(false);
                });
        }
        return () => controller.abort();
    }, [source]);

    const customKey = state.customLut?.storageKey;
    const customSelected = state.params.lut.preset === "custom";
    useEffect(() => {
        setLutError("");
        if (!customKey || !customSelected || loadedLut.current?.key === customKey) return;
        const controller = new AbortController();
        void getResourceBlob(customKey, { signal: controller.signal })
            .then(async (blob) => {
                if (!blob) throw new Error("自定义 LUT 在资产库中已不可用");
                const parsed = parseCube(await blob.text());
                controller.signal.throwIfAborted();
                const entry = { key: customKey, cube: parsed };
                loadedLut.current = entry;
                setLutEntry(entry);
            })
            .catch((cause: unknown) => {
                if (!controller.signal.aborted) setLutError(colorError(cause));
            });
        return () => controller.abort();
    }, [customKey, customSelected]);

    useEffect(() => {
        const drain = () => {
            const items = useDesignHandoffStore.getState().consume("suite/color");
            if (!items.length) return;
            incoming.current = [...incoming.current, ...items.map((item) => ({ ...item, inboxId: crypto.randomUUID() }))];
            setHandoff(incoming.current);
        };
        drain();
        const unsubscribe = useDesignHandoffStore.subscribe((current, previous) => {
            if (current.pending["suite/color"] !== previous.pending["suite/color"]) drain();
        });
        return () => {
            unsubscribe();
            const unused = incoming.current;
            incoming.current = [];
            if (getActiveUserScope() === scope && unused.length) {
                useDesignHandoffStore.getState().send(
                    "suite/color",
                    unused.map(({ inboxId: _inboxId, ...item }) => item),
                    "suite",
                );
            }
        };
    }, [scope]);

    function removeHandoff(id: string) {
        incoming.current = incoming.current.filter((item) => item.inboxId !== id);
        setHandoff(incoming.current);
    }

    const media = mediaEntry?.key === source?.storageKey ? mediaEntry?.media : undefined;
    const customLut = lutEntry?.key === customKey ? lutEntry?.cube : undefined;
    const { basic, wheels, curves, hsl, lut } = useDeferredValue(state.params);
    const cube = useMemo(() => (lut.preset === "custom" && !customLut ? undefined : buildColorCube(buildColorTransform({ basic, wheels, curves, hsl, lut, crop: DEFAULT_COLOR_GRADING.crop }, customLut), 25)), [basic, curves, customLut, hsl, lut, wheels]);

    function commit(next: Adjustment) {
        const previous = adjustment.current;
        if (previous.params === next.params && previous.customLut === next.customLut) return;
        if (!gesture.current?.captured) {
            setHistory((current) => ({ undo: [...current.undo.slice(-47), previous], redo: [] }));
            if (gesture.current) gesture.current.captured = true;
        }
        adjustment.current = next;
        setState((current) => ({ ...current, ...next }));
    }

    function stepHistory(direction: keyof History) {
        const next = history[direction].at(-1);
        if (!next) return;
        const previous = adjustment.current;
        const opposite = direction === "undo" ? "redo" : "undo";
        gesture.current = undefined;
        adjustment.current = next;
        setHistory({ ...history, [direction]: history[direction].slice(0, -1), [opposite]: [...history[opposite], previous] });
        setState((current) => ({ ...current, ...next }));
    }

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || busy || agentOpen || exportOpen || historyOpen || confirmOpen || event.altKey || (!event.metaKey && !event.ctrlKey)) return;
            const target = event.target;
            if (target instanceof Element && target.closest('input, textarea, [contenteditable="true"], [role="textbox"]')) return;
            const key = event.key.toLowerCase();
            const direction = key === "z" ? (event.shiftKey ? "redo" : "undo") : key === "y" ? "redo" : undefined;
            if (!direction || !history[direction].length) return;
            event.preventDefault();
            stepHistory(direction);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [agentOpen, busy, confirmOpen, exportOpen, history, historyOpen]);

    async function run(phase: Operation, job: (signal: AbortSignal) => Promise<void>) {
        if (operation.current || loading || loadError) return;
        const controller = new AbortController();
        operation.current = controller;
        setPhase(phase);
        setError("");
        setNotice("");
        try {
            await job(controller.signal);
        } catch (cause) {
            if (!controller.signal.aborted) setError(colorError(cause));
        } finally {
            if (operation.current === controller) {
                operation.current = undefined;
                setPhase(undefined);
            }
        }
    }

    function importSource(input: ColorMediaInput, done?: () => void) {
        void run("source", async (signal) => {
            const imported = await importColorMedia(input, signal);
            if (signal.aborted) {
                imported.media.release();
                return;
            }
            replaceMedia({ key: imported.source.storageKey, media: imported.media });
            setState((current) => ({ ...current, source: imported.source }));
            done?.();
        });
    }

    useEffect(() => {
        if (loading || loadError || source || operation.current || restoringMedia || handoff.length !== 1) return;
        // Incoming images that cannot be opened stay available for manual retry.
        if (error) return;
        const item = handoff[0]!;
        const input = colorAssetInput(item)[0];
        if (input) importSource(input, () => removeHandoff(item.inboxId));
    }, [error, handoff, loadError, loading, restoringMedia, source]);

    const importLut = (file: File) =>
        void run("lut", async (signal) => {
            const parsed = parseCube(await file.text());
            const saved = await uploadResourceFile(file, "file", { fileName: file.name, signal });
            signal.throwIfAborted();
            const customLut = { name: parsed.title || file.name, storageKey: resourceStorageKey(saved.id) };
            const entry = { key: customLut.storageKey, cube: parsed };
            loadedLut.current = entry;
            setLutEntry(entry);
            commit({ params: { ...adjustment.current.params, lut: { preset: "custom", strength: 100 } }, customLut });
            setNotice(`已导入 ${customLut.name}`);
        });

    function applyXiaoying() {
        void run("agent", async (signal) => {
            const attachments: AgentCreationAttachment[] = [];
            if (source?.kind === "image") {
                const resourceId = resourceIdFromStorageKey(source.storageKey)!;
                attachments.push({ resourceId, storageKey: resourceStorageKey(resourceId) as `resource:${string}`, kind: "image", role: "source", name: source.name });
            } else if (media && cube) {
                const frame = await renderColorImage(
                    media.element,
                    DEFAULT_COLOR_GRADING.crop,
                    buildColorCube((value) => value, 2),
                    "image/jpeg",
                    0.8,
                    1280,
                );
                attachments.push(await uploadDesignAgentAttachment(new File([frame], "原片当前帧.jpg", { type: frame.type }), "source", signal));
            }
            if (lookFile) attachments.push(await uploadDesignAgentAttachment(lookFile, "style", signal));
            const prompt = [
                "你是影策调色师，请只返回一个 JSON 对象，不调用生成工具。根据用户风格及附件拟定非破坏性 sRGB 调色参数。",
                `字段和值的参考结构：${JSON.stringify(DEFAULT_COLOR_GRADING)}。必须提供结构中全部字段，不要添加字段。`,
                `曝光是 EV，范围 -5 到 5；其余基础、色轮、HSL 饱和度及明度范围 -100 到 100；HSL 色相 -180 到 180；曲线点从 x=0 到 x=1 递增并至少相差 0.004，每组 2–16 点。LUT 强度为 0 到 100，允许预设 ${Object.keys(LUT_PRESETS)
                    .filter((key) => key !== "custom")
                    .join("、")}。不要修改裁剪。`,
                `用户风格：${look.trim() || "以参考色调图为准"}`,
            ].join("\n");
            const result = await agent.run({ surface: "creation", prompt, signal, attachments });
            signal.throwIfAborted();
            if (result.status !== "completed") throw new Error(result.failureMessage || "小影未完成此次调色建议");
            const params = parseColorGradingResponse(result.assistantText || result.summary);
            commit({ params: { ...params, crop: adjustment.current.params.crop }, customLut: adjustment.current.customLut });
            setAgentOpen(false);
            setNotice("已应用小影的调色建议，可在检查器继续微调。");
        });
    }

    function exportCube() {
        try {
            const output = buildColorCube(buildColorTransform(state.params, customLut), 33, project.title);
            saveAs(new Blob([encodeCube(output)], { type: "text/plain" }), saveName(project.title, "cube"));
            setNotice("已导出 3D LUT，空间裁剪和旋转单独保存在项目中。");
        } catch (cause) {
            setError(colorError(cause));
        }
    }

    function output(destination: "download" | "asset" | "art") {
        if (!media || !source) return;
        const { params } = state;
        void run("output", async (signal) => {
            setProgress(0);
            const isVideo = source.kind === "video";
            const video = media.element instanceof HTMLVideoElement ? media.element : undefined;
            if (isVideo && destination === "art") return;
            video?.pause();
            const exportedCube = buildColorCube(buildColorTransform(params, customLut), 33);
            const blob = isVideo ? await recordGradedVideo(media.url, params.crop, exportedCube, signal, setProgress) : await renderColorImage(media.element, params.crop, exportedCube, imageFormats[format], 0.96);
            signal.throwIfAborted();
            const suffix = isVideo ? (blob.type.startsWith("video/mp4") ? "mp4" : "webm") : format === "JPEG" ? "jpg" : format.toLowerCase();
            const file = new File([blob], saveName(project.title, suffix), { type: blob.type });
            if (destination === "download") {
                saveAs(file);
                setNotice("已导出调色结果。");
                return;
            }
            const sourceSize = mediaSize(media.element);
            const { outputWidth, outputHeight } = cropGeometry(sourceSize.width, sourceSize.height, params.crop);
            const scale = isVideo ? Math.min(1, 1920 / Math.max(outputWidth, outputHeight)) : 1;
            const width = Math.max(1, Math.round(outputWidth * scale));
            const height = Math.max(1, Math.round(outputHeight * scale));
            const durationMs = video ? Math.round(video.duration * 1000) : undefined;
            const result = await uploadResourceFile(file, source.kind, { fileName: file.name, width, height, durationMs, signal });
            signal.throwIfAborted();
            const storageKey = resourceStorageKey(result.id);
            const url = resourceFileUrl(result.id);
            if (destination === "art") {
                if (project.dirty) await project.save();
                signal.throwIfAborted();
                useDesignHandoffStore.getState().send("art", [{ kind: "image", name: file.name, file, storageKey, width, height, mimeType: blob.type }], "suite");
                navigate("/plugins/design/art");
                return;
            }
            const common = { title: file.name, source: "design-studio", tags: ["设计工作台", "专业调色"], status: "draft" as const, metadata: { pluginId: "design-studio", subModule: "suite-color", projectId: project.id } };
            const data = { storageKey, width, height, bytes: file.size, mimeType: blob.type };
            useAssetStore.getState().addAsset(isVideo ? { ...common, kind: "video", coverUrl: "", data: { ...data, url, durationMs } } : { ...common, kind: "image", coverUrl: url, data: { ...data, dataUrl: url } });
            await saveRemoteAssetsNow();
            setNotice("已保存到资产库。");
        });
    }

    const videoExported = source?.kind === "video";
    const canRender = Boolean(media && cube) && !busy && !loadError && (!videoExported || Boolean(colorVideoMimeType()));
    const alert = error || project.error || mediaError || lutError;
    const inputDisabled = busy || Boolean(loadError);
    const references = shellAssets?.flatMap((asset, index) => colorAssetInput(asset).map((input) => ({ input, index }))) ?? [];

    return (
        <section className="design-color-studio" aria-label="专业调色" data-design-tool="color" data-mobile-pane={mobilePane}>
            <input
                ref={sourceInput}
                hidden
                type="file"
                accept="image/*,video/*"
                onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (!file) return;
                    try {
                        importSource(colorFileInput(file));
                    } catch (cause) {
                        setError(colorError(cause));
                    }
                }}
            />
            <input
                ref={lutInput}
                hidden
                type="file"
                accept=".cube"
                onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) importLut(file);
                }}
            />
            <div className="design-color-mobile-navigation">
                <Segmented<"preview" | "params">
                    block
                    aria-label="调色工作区"
                    value={mobilePane}
                    options={[
                        { label: "画面预览", value: "preview" },
                        { label: "调色参数", value: "params" },
                    ]}
                    onChange={setMobilePane}
                />
            </div>
            <div className="design-color-layout">
                <main className="design-color-workspace">
                    <div className="design-color-float-top">
                        <Button
                            icon={<Plus size={14} />}
                            disabled={busy || project.saving}
                            onClick={() => {
                                if (project.reset()) clearHistory();
                            }}
                        >
                            新建调色
                        </Button>
                        <Button icon={<FolderOpen size={14} />} onClick={() => setHistoryOpen(true)}>
                            最近项目
                        </Button>
                        {source && (
                            <span className="design-color-source" title={source.name}>
                                {source.name}
                            </span>
                        )}
                    </div>
                    {alert && <Alert className="design-color-alert" message={alert} type="error" showIcon role="alert" />}
                    {notice && <Alert className="design-color-alert" message={notice} type="success" showIcon closable onClose={() => setNotice("")} />}
                    {(handoff.length > 0 || references.length > 0) && (
                        <div className="design-color-media-queue" aria-label="待使用素材">
                            {handoff.map((item) => {
                                const input = colorAssetInput(item)[0];
                                return input ? (
                                    <Button key={item.inboxId} title="使用跨模块发送的素材" size="small" disabled={inputDisabled} onClick={() => importSource(input, () => removeHandoff(item.inboxId))}>
                                        接收 · {input.name}
                                    </Button>
                                ) : (
                                    <Tag key={item.inboxId} closable onClose={() => removeHandoff(item.inboxId)}>
                                        {item.name || "收到素材"} · 调色仅支持图片或视频
                                    </Tag>
                                );
                            })}
                            {references.map(({ input, index }) => (
                                <Button key={`asset-${index}`} title="使用资产库素材" size="small" disabled={inputDisabled} onClick={() => importSource(input, () => assetContext?.removeAsset(index))}>
                                    使用 · {input.name}
                                </Button>
                            ))}
                        </div>
                    )}
                    {media ? (
                        <ColorStage
                            key={media.url}
                            source={media.element}
                            crop={state.params.crop}
                            cube={cube}
                            mode={previewMode}
                            zoom={previewZoom}
                            hideToolbar
                            onFailure={setMediaError}
                            onBackend={setBackend}
                        />
                    ) : (
                        <div className="design-color-empty" role="status">
                            <div className="design-color-empty-icon">
                                <Palette size={24} strokeWidth={1.6} aria-hidden="true" />
                            </div>
                            <h2>{loading ? "正在打开调色工程" : restoringMedia || phase === "source" ? "正在读取素材" : "找到画面的色彩"}</h2>
                            <p>{loadError ? "可通过最近项目重新打开，或新建调色工程。" : "导入图片或视频开始调色，原素材完整保留。"}</p>
                        </div>
                    )}
                    <div className="design-color-float-dock">
                        <button type="button" className="design-color-dock-btn is-plus" title="导入本地图片或视频" aria-label="导入本地" disabled={inputDisabled} onClick={() => sourceInput.current?.click()}>
                            <Plus size={18} />
                        </button>
                        <button type="button" className="design-color-dock-btn" title="从资产库选择" aria-label="从资产库选择" disabled={inputDisabled || !assetContext} onClick={() => assetContext?.openAssetPicker()}>
                            <FolderOpen size={16} />
                        </button>
                    </div>
                </main>
                <aside className="design-color-inspector" aria-label="调色检查器">
                    <div className="design-color-project">
                        <div className="design-color-project-name">
                            <div className="design-color-project-title-row">
                                <Palette size={15} />
                                <Input variant="borderless" aria-label="工程名称" value={project.title} maxLength={100} disabled={inputDisabled} onChange={(event) => project.setTitle(event.target.value)} />
                            </div>
                            <span role="status">{project.status}</span>
                        </div>
                        <div className="design-color-project-actions">
                            <div className="design-color-inline">
                                <Button size="small" type="text" aria-label="撤销" title="撤销" icon={<Undo2 size={15} />} disabled={!history.undo.length || busy} onClick={() => stepHistory("undo")} />
                                <Button size="small" type="text" aria-label="重做" title="重做" icon={<Redo2 size={15} />} disabled={!history.redo.length || busy} onClick={() => stepHistory("redo")} />
                                <Button size="small" type="text" aria-label="删除工程" title="删除工程" icon={<Trash2 size={14} />} disabled={!project.id || busy || project.saving} onClick={() => setConfirmOpen(true)} />
                            </div>
                            <div className="design-color-inline">
                                <Button size="small" icon={<Save size={14} />} loading={project.saving} disabled={inputDisabled} onClick={() => void project.save().catch((cause: unknown) => setError(colorError(cause)))}>
                                    保存
                                </Button>
                                <Button size="small" type="primary" icon={<Download size={14} />} disabled={inputDisabled} onClick={() => setExportOpen(true)}>
                                    导出
                                </Button>
                            </div>
                        </div>
                    </div>
                    <details className="design-color-preview-panel" open>
                        <summary>
                            <span>
                                <Eye size={13} />
                                预览与对比
                            </span>
                        </summary>
                        <div className="design-color-preview-controls">
                            <div className="design-color-mode-pills" role="group" aria-label="预览模式">
                                <button type="button" className={previewMode === "original" ? "is-active" : ""} onClick={() => setPreviewMode("original")}>
                                    <ImageIcon size={13} />
                                    原图
                                </button>
                                <button type="button" className={previewMode === "graded" ? "is-active" : ""} onClick={() => setPreviewMode("graded")}>
                                    <Palette size={13} />
                                    调色后
                                </button>
                                <button type="button" className={previewMode === "split" ? "is-active" : ""} onClick={() => setPreviewMode("split")}>
                                    <Columns2 size={13} />
                                    对比
                                </button>
                            </div>
                            <div className="design-color-zoom-row">
                                <button type="button" className="design-color-fit-btn" onClick={() => setPreviewZoom(100)}>
                                    <Maximize size={13} />
                                    适应画面
                                </button>
                                <div className="design-color-zoom-stepper">
                                    <span>{previewZoom}%</span>
                                    <button type="button" aria-label="缩小" disabled={previewZoom <= 25} onClick={() => setPreviewZoom((z) => Math.max(25, z - 25))}>
                                        <Minus size={13} />
                                    </button>
                                    <button type="button" aria-label="放大" disabled={previewZoom >= 300} onClick={() => setPreviewZoom((z) => Math.min(300, z + 25))}>
                                        <Plus size={13} />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </details>
                    <div className="design-color-adjustments">
                        <div className="design-color-adjustments-heading">
                            <h2>
                                <SlidersHorizontal size={13} />
                                调色参数
                            </h2>
                            <Button type="text" size="small" icon={<RotateCcw size={13} />} disabled={inputDisabled} onClick={() => commit({ params: DEFAULT_COLOR_GRADING, customLut: state.customLut })} aria-label="全部重置" title="全部重置" />
                        </div>
                        <fieldset className="design-color-fieldset" disabled={inputDisabled}>
                            <ColorControls
                                params={state.params}
                                source={media?.element}
                                customLut={state.customLut?.name}
                                importLut={() => lutInput.current?.click()}
                                update={(params) => commit({ params, customLut: adjustment.current.customLut })}
                                gesture={{
                                    begin: () => {
                                        gesture.current = { captured: false };
                                    },
                                    end: () => {
                                        gesture.current = undefined;
                                    },
                                }}
                            />
                        </fieldset>
                    </div>
                    <div className="design-color-inspector-bottom">
                        <div className="design-color-inline">
                            <span className="design-color-badge">sRGB / SDR</span>
                            {backend && <span>{backend === "webgl2" ? "WebGL2" : "Canvas2D"}</span>}
                        </div>
                        <Button icon={<Sparkles size={15} />} disabled={!available.text || inputDisabled} onClick={() => setAgentOpen(true)}>
                            小影 AI 自动调色
                        </Button>
                        {!available.text && <p>小影需要管理员配置文本模型通道。</p>}
                    </div>
                </aside>
            </div>
            <AppModal title="最近调色工程" open={historyOpen} onCancel={() => setHistoryOpen(false)} footer={null}>
                {project.historyError && <Alert message={project.historyError} type="error" action={<Button onClick={() => void project.refreshProjects()}>重试</Button>} />}
                {project.projects.length ? (
                    <div className="design-color-project-list">
                        {project.projects.map((item) => (
                            <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <Link style={{ flex: 1, minWidth: 0 }} to={colorHref(item.id)} onClick={() => setHistoryOpen(false)}>
                                    <span>{item.title}</span>
                                    <time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleString()}</time>
                                </Link>
                                <Button
                                    size="small"
                                    type="text"
                                    danger
                                    icon={<Trash2 size={13} />}
                                    aria-label={`删除调色工程 ${item.title}`}
                                    disabled={deletingRow}
                                    onClick={() => setDeleteRowTarget(item)}
                                />
                            </div>
                        ))}
                    </div>
                ) : (
                    !project.historyError && <p className="design-color-muted">保存第一个调色工程后，它会出现在这里。</p>
                )}
            </AppModal>
            <AppModal
                title="删除调色工程"
                open={confirmOpen}
                onCancel={() => setConfirmOpen(false)}
                okText="删除工程"
                okButtonProps={{ danger: true }}
                confirmLoading={project.saving}
                onOk={() => {
                    void project
                        .remove()
                        .then(() => {
                            clearHistory();
                            setConfirmOpen(false);
                            setNotice("已删除调色工程。");
                        })
                        .catch((cause: unknown) => setError(colorError(cause)));
                }}
            >
                <p>将删除工程参数与素材引用，原文件仍保留在资产库。</p>
            </AppModal>
            <AppModal
                open={Boolean(deleteRowTarget)}
                title="删除调色工程？"
                onCancel={() => !deletingRow && setDeleteRowTarget(null)}
                footer={
                    <>
                        <Button disabled={deletingRow} onClick={() => setDeleteRowTarget(null)}>
                            取消
                        </Button>
                        <Button
                            danger
                            type="primary"
                            loading={deletingRow}
                            onClick={async () => {
                                if (!deleteRowTarget) return;
                                setDeletingRow(true);
                                try {
                                    await project.removeById(deleteRowTarget.id);
                                    setDeleteRowTarget(null);
                                    setNotice("已删除调色工程。");
                                } catch (cause) {
                                    setError(colorError(cause));
                                } finally {
                                    setDeletingRow(false);
                                }
                            }}
                        >
                            删除
                        </Button>
                    </>
                }
            >
                <p>删除「{deleteRowTarget?.title || "未命名调色工程"}」后无法恢复。</p>
            </AppModal>
            <AppModal
                title="小影 AI 自动调色"
                open={agentOpen}
                onCancel={() => {
                    if (phase === "agent") operation.current?.abort();
                    setAgentOpen(false);
                }}
                footer={null}
            >
                <Space direction="vertical" className="design-color-modal-fields">
                    <Input.TextArea aria-label="调色风格描述" placeholder="例如：中间调温暖，高光柔和，保留自然肤色" rows={3} maxLength={800} showCount value={look} onChange={(event) => setLook(event.target.value)} disabled={phase === "agent"} />
                    <input type="file" hidden accept="image/*" ref={agentInput} onChange={(event) => setLookFile(event.target.files?.[0])} />
                    <Space wrap>
                        <Button icon={<ImagePlus size={15} />} disabled={phase === "agent"} onClick={() => agentInput.current?.click()}>
                            选择参考色调图
                        </Button>
                        {lookFile && (
                            <Tag
                                closable={phase !== "agent"}
                                onClose={() => {
                                    setLookFile(undefined);
                                    if (agentInput.current) agentInput.current.value = "";
                                }}
                            >
                                {lookFile.name}
                            </Tag>
                        )}
                    </Space>
                    {error && <Alert type="error" message={error} showIcon />}
                    <Button type="primary" icon={<Sparkles size={15} />} loading={phase === "agent"} disabled={!available.text || (!look.trim() && !lookFile)} onClick={applyXiaoying}>
                        应用小影建议
                    </Button>
                </Space>
            </AppModal>
            <AppModal
                title="导出调色结果"
                open={exportOpen}
                onCancel={() => {
                    if (phase === "output") operation.current?.abort();
                    setExportOpen(false);
                }}
                footer={null}
            >
                <Space direction="vertical" className="design-color-modal-fields">
                    {!videoExported && <Segmented<Format> aria-label="图片导出格式" value={format} options={Object.keys(imageFormats) as Format[]} onChange={setFormat} disabled={busy} />}
                    {videoExported && <p className="design-color-muted">{colorVideoMimeType() ? "按原片时长录制调色后的视频，保留原片声音。" : "当前浏览器不能录制调色视频，可导出 .cube 3D LUT。"}</p>}
                    <Space wrap>
                        <Button icon={<Download size={15} />} type="primary" disabled={!canRender} onClick={() => output("download")}>
                            {videoExported ? "导出视频" : `导出 ${format}`}
                        </Button>
                        <Button disabled={!canRender} icon={<Save size={15} />} onClick={() => output("asset")}>
                            保存资产库
                        </Button>
                        {!videoExported && (
                            <Button disabled={!canRender} icon={<ArrowUpRight size={15} />} onClick={() => output("art")}>
                                发送到创意画板
                            </Button>
                        )}
                        <Button disabled={!cube || busy} onClick={exportCube}>
                            导出 .cube LUT
                        </Button>
                    </Space>
                    {phase === "output" && <Progress percent={Math.round(progress * 100)} status="active" aria-label="正在导出" />}
                    {error && <Alert type="error" message={error} showIcon />}
                    {notice && <Alert type="success" message={notice} showIcon />}
                </Space>
            </AppModal>
        </section>
    );
}
