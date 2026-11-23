import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Button, Input, InputNumber, Slider } from "antd";
import { AppModal } from "@/components/ui/product/app-modal";
import {
    Brush,
    Camera,
    Circle,
    Columns2,
    Dices,
    Eraser,
    FolderOpen,
    Hand,
    History,
    ImagePlus,
    Layers,
    Loader2,
    LockKeyhole,
    MousePointer2,
    PaintBucket,
    Play,
    Plus,
    Redo2,
    RefreshCw,
    Save,
    Search,
    Shapes,
    SlidersHorizontal,
    Sparkles,
    Square,
    Trash2,
    Undo2,
    Video,
    WandSparkles,
    X,
} from "lucide-react";
import { useNavigate, useOutletContext } from "react-router";
import { saveAs } from "file-saver";
import { ModelPicker } from "@/components/model-picker";
import { loadRasterImage } from "@/lib/image-raster";
import { modelCapabilityConfigFor } from "@/lib/model-capabilities";
import { modelCompatibilityError } from "@/lib/model-selection";
import type { StudioAssetContext } from "../../shell/design-studio-shell";
import { useDesignGeneration } from "../../shared/use-design-generation";
import { useDesignHandoffStore } from "../../shared/use-design-handoff-store";
import { useDesignProject } from "../../shared/use-design-project";
import { drawRealtimeCanvas, realtimeCanvasBlob, realtimeHit, realtimeModelParameters } from "./realtime-canvas";
import {
    createRealtimeScheduler,
    newRealtimeProject,
    nextRealtimeSeed,
    readRealtimeProject,
    REALTIME_EXAMPLES,
    REALTIME_RATIOS,
    REALTIME_STYLES,
    realtimePrompt,
    realtimeSize,
    validateRealtimeParams,
    type RealtimePoint,
    type RealtimeProject,
    type RealtimeShape,
} from "./realtime-model";
import { importSuiteAsset, saveSuiteAsset, suiteError, suiteGeneratedMedia, suiteMediaUrl, uploadSuiteMedia, type SuiteMedia } from "./suite-media";
import { SuiteOutput } from "./suite-runner";
import "./realtime.css";

type Tool = RealtimeShape["type"] | "select" | "pan";
type Sketch = Pick<RealtimeProject, "background" | "shapes" | "base">;
type GenerationSnapshot = { state: RealtimeProject; model: string; seed: number; sessionKey: number };
type GenerationPreview = { results: SuiteMedia[]; sessionKey: number };
type Gesture = { pointerId: number; start: RealtimePoint; client: RealtimePoint; offset: RealtimePoint; shape?: RealtimeShape; moved?: string; shapes: RealtimeShape[] };
type PopoverKey = null | "recent" | "brush" | "bg" | "shapes" | "magic" | "ratio" | "examples" | "seed" | "model" | "layers" | "history";

const href = (id: string) => `/plugins/design/suite/realtime${id ? `/${encodeURIComponent(id)}` : ""}`;
const sketchOf = ({ background, shapes, base }: RealtimeProject): Sketch => ({ background, shapes, base });

export function RealtimeStudio({ projectId }: { projectId?: string }) {
    const [busy, setBusy] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
    const [deleting, setDeleting] = useState(false);
    const project = useDesignProject({
        autoSavePaused: busy,
        subModule: "suite-realtime",
        projectId,
        title: "未命名实时绘制",
        createState: newRealtimeProject,
        parseState: readRealtimeProject,
        storageKeys: (state) => [state.base, ...state.results].filter((media): media is SuiteMedia => Boolean(media)).map((media) => media.storageKey),
        projectHref: href,
    });
    const { state, setState } = project;
    const editorBlocked = project.loading || Boolean(project.loadError);
    const generation = useDesignGeneration("suite", { toolId: "realtime", projectId: project.id, maxConcurrent: 1 });
    const shell = useOutletContext<StudioAssetContext>();
    const navigate = useNavigate();

    const [tool, setTool] = useState<Tool>("brush");
    const [color, setColor] = useState("#2563eb");
    const [width, setWidth] = useState(14);
    const [zoom, setZoom] = useState(1);
    const [offset, setOffset] = useState<RealtimePoint>({ x: 0, y: 0 });
    const [selected, setSelected] = useState<string>();
    const [resultOnly, setResultOnly] = useState(false);
    const [resultIndex, setResultIndex] = useState(0);
    const [baseImage, setBaseImage] = useState<HTMLImageElement>();
    const [resultImage, setResultImage] = useState<HTMLImageElement>();
    const [history, setHistory] = useState<{ undo: Sketch[]; redo: Sketch[] }>({ undo: [], redo: [] });
    const [uploading, setUploading] = useState(false);
    const [savingAsset, setSavingAsset] = useState(false);
    const [assetChoice, setAssetChoice] = useState(false);
    const [recording, setRecording] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [elapsedSec, setElapsedSec] = useState(0);
    const [openPop, setOpenPop] = useState<PopoverKey>(null);

    const canvas = useRef<HTMLCanvasElement>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const nextSessionNotice = useRef("");
    const gesture = useRef<Gesture | undefined>(undefined);
    const operation = useRef<AbortController | undefined>(undefined);
    const assetOperation = useRef<AbortController | undefined>(undefined);
    const recorder = useRef<{ media: MediaRecorder; stream: MediaStream; frame: number } | undefined>(undefined);
    const mounted = useRef(true);
    const latest = useRef({ state, baseImage, resultImage, selected, setState, sessionKey: project.sessionKey });
    latest.current = { state, baseImage, resultImage, selected, setState, sessionKey: project.sessionKey };

    const render = (next = state, draft?: RealtimeShape, selectedId = selected) => {
        if (canvas.current) drawRealtimeCanvas(canvas.current, next, baseImage, draft, selectedId);
    };

    const runner = useRef<((input: GenerationSnapshot, signal: AbortSignal) => Promise<GenerationPreview>) | undefined>(undefined);
    const scheduler = useMemo(
        () =>
            createRealtimeScheduler<GenerationSnapshot, GenerationPreview>(
                (input, signal) => {
                    if (!runner.current) throw new Error("实时绘制执行器尚未初始化。");
                    return runner.current(input, signal);
                },
                ({ results, sessionKey }) => {
                    if (latest.current.sessionKey !== sessionKey) return;
                    latest.current.setState((current) => ({ ...current, results: [...results, ...current.results].slice(0, 100) }));
                    setResultIndex(0);
                    setNotice("预览已更新");
                },
                (cause) => setError(suiteError(cause)),
            ),
        [],
    );

    const modelAllowed = (m: string) =>
        generation.models.image.includes(m) &&
        !modelCompatibilityError(generation.config, m, { capability: "image", input: { textCount: 1, imageCount: 1, audioCount: 0, videoCount: 0, characterCount: 0 } });
    const model = modelAllowed(state.params.model) ? state.params.model : generation.models.image.find(modelAllowed) || "";
    const parameters = model ? modelCapabilityConfigFor(generation.config, model).image?.parameters || [] : [];
    const parameterSupport = {
        seedSupported: parameters.some((field) => field.enabled !== false && /^(seed|random_seed)$/i.test(field.name)),
        strengthSupported: parameters.some((field) => field.enabled !== false && /^(strength|denoising_strength|denoise)$/i.test(field.name)),
    };
    const output = state.results[resultIndex] || state.results[0];

    useEffect(() => {
        const onDown = (e: MouseEvent) => {
            if (!(e.target as HTMLElement | null)?.closest(".rt-pop-anchor")) setOpenPop(null);
        };
        window.addEventListener("mousedown", onDown);
        return () => window.removeEventListener("mousedown", onDown);
    }, []);

    useEffect(() => {
        if (!busy) {
            setElapsedSec(0);
            return;
        }
        const started = Date.now();
        setElapsedSec(0);
        const timer = window.setInterval(() => {
            setElapsedSec(Math.floor((Date.now() - started) / 1000));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [busy]);

    runner.current = async (snapshot, signal) => {
        signal.throwIfAborted();
        validateRealtimeParams(snapshot.state.params);
        const typedPrompt = snapshot.state.params.prompt.trim();
        const effectivePrompt =
            typedPrompt ||
            (snapshot.state.shapes.length > 0 || snapshot.state.base
                ? "根据左侧草图的构图、线条和色彩，生成细节丰富的完整高清画面"
                : "");
        if (!effectivePrompt) throw new Error("请先在左侧绘画或填写想看到的画面，再开始预览。");
        if (!snapshot.model) throw new Error("当前没有可用于图生图的系统模型，请先在后台配置图片能力。");
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const raster = document.createElement("canvas");
            let base: HTMLImageElement | undefined;
            if (snapshot.state.base) base = await loadRasterImage(suiteMediaUrl(snapshot.state.base), signal);
            signal.throwIfAborted();
            drawRealtimeCanvas(raster, snapshot.state, base);
            const source = await uploadSuiteMedia(await realtimeCanvasBlob(raster, signal), "image", "实时绘制参考.png", signal);
            const fields = modelCapabilityConfigFor(generation.config, snapshot.model).image?.parameters || [];
            const controls = realtimeModelParameters(snapshot.state.params, fields, snapshot.seed);
            const result = await generation.run({
                mode: "image",
                model: snapshot.model,
                prompt: realtimePrompt({ ...snapshot.state.params, prompt: effectivePrompt }),
                signal,
                referenceImages: [{ id: source.storageKey, name: source.name, type: source.mimeType || "image/png", storageKey: source.storageKey, dataUrl: suiteMediaUrl(source), width: source.width, height: source.height }],
                configOverrides: { size: snapshot.state.params.ratio, count: "1", imageParameters: JSON.stringify(controls.values) },
                metadata: { realtimeMode: snapshot.state.params.mode, ...(controls.seedSupported ? { seed: snapshot.seed } : {}), ...(controls.strengthSupported ? { strength: snapshot.state.params.strength } : {}) },
            });
            return { results: await suiteGeneratedMedia(result, "实时绘制预览", signal), sessionKey: snapshot.sessionKey };
        } finally {
            if (mounted.current && latest.current.sessionKey === snapshot.sessionKey) setBusy(false);
        }
    };

    useEffect(() => {
        mounted.current = true;
        scheduler.activate();
        return () => {
            mounted.current = false;
            scheduler.dispose();
            operation.current?.abort();
            assetOperation.current?.abort();
            if (recorder.current) {
                cancelAnimationFrame(recorder.current.frame);
                if (recorder.current.media.state !== "inactive") recorder.current.media.stop();
                recorder.current.stream.getTracks().forEach((track) => track.stop());
                recorder.current = undefined;
            }
        };
    }, [scheduler]);

    useEffect(() => {
        scheduler.invalidate();
        operation.current?.abort();
        assetOperation.current?.abort();
        operation.current = undefined;
        assetOperation.current = undefined;
        gesture.current = undefined;
        setRecording(false);
        setBusy(false);
        setUploading(false);
        setSavingAsset(false);
        setAssetChoice(false);
        setHistory({ undo: [], redo: [] });
        setSelected(undefined);
        setResultIndex(0);
        setZoom(1);
        setOffset({ x: 0, y: 0 });
        setError("");
        setNotice(nextSessionNotice.current);
        nextSessionNotice.current = "";
    }, [project.sessionKey, scheduler]);

    useEffect(() => {
        const controller = new AbortController();
        setBaseImage(undefined);
        if (state.base)
            void loadRasterImage(suiteMediaUrl(state.base), controller.signal)
                .then((image) => {
                    if (!controller.signal.aborted) setBaseImage(image);
                })
                .catch((cause) => {
                    if (!controller.signal.aborted) setError(suiteError(cause));
                });
        return () => controller.abort();
    }, [state.base]);

    useEffect(() => {
        const controller = new AbortController();
        setResultImage(undefined);
        if (output)
            void loadRasterImage(suiteMediaUrl(output), controller.signal)
                .then((image) => {
                    if (!controller.signal.aborted) setResultImage(image);
                })
                .catch((cause) => {
                    if (!controller.signal.aborted) setError(suiteError(cause));
                });
        return () => controller.abort();
    }, [output]);

    useEffect(() => {
        try {
            render();
        } catch (cause) {
            setError(suiteError(cause));
        }
    }, [state.background, state.shapes, state.params.ratio, baseImage, selected]);

    const prevAutoRef = useRef(state.params.auto);
    useEffect(() => {
        const wasAuto = prevAutoRef.current;
        prevAutoRef.current = state.params.auto;
        if (!state.params.auto) {
            if (wasAuto) scheduler.invalidate();
            return;
        }
        if (project.loading || project.loadError || uploading || gesture.current) {
            scheduler.invalidate();
            return;
        }
        if ((!state.params.prompt.trim() && state.shapes.length === 0 && !state.base) || !model) {
            scheduler.invalidate();
            return;
        }
        scheduler.update({ state, model, seed: nextRealtimeSeed(state.params), sessionKey: project.sessionKey });
    }, [state.params, state.background, state.shapes, state.base, model, scheduler, project.sessionKey, project.loading, project.loadError, uploading]);

    const commit = (sketch: Sketch) => {
        if (editorBlocked) return;
        setHistory((current) => ({ undo: [...current.undo, sketchOf(state)].slice(-50), redo: [] }));
        setState((current) => ({ ...current, ...sketch }));
    };

    const undo = (redo = false) => {
        if (editorBlocked) return;
        scheduler.invalidate();
        const stack = redo ? history.redo : history.undo;
        const next = stack[stack.length - 1];
        if (!next) return;
        setHistory((current) =>
            redo
                ? { undo: [...current.undo, sketchOf(state)], redo: current.redo.slice(0, -1) }
                : { undo: current.undo.slice(0, -1), redo: [...current.redo, sketchOf(state)] },
        );
        setState((current) => ({ ...current, ...next }));
        setSelected(undefined);
    };

    const point = (event: PointerEvent<HTMLCanvasElement>): RealtimePoint => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const clamp = (value: number) => Math.max(-10_000, Math.min(10_000, value));
        return {
            x: clamp(((event.clientX - bounds.left) * event.currentTarget.width) / bounds.width),
            y: clamp(((event.clientY - bounds.top) * event.currentTarget.height) / bounds.height),
        };
    };

    const pointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
        if (event.button !== 0 || project.loading || project.loadError) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        if (state.params.auto) scheduler.invalidate();
        setError("");
        const start = point(event);
        const moved = tool === "select" ? realtimeHit(state.shapes, start) : undefined;
        setSelected(moved);
        gesture.current = {
            pointerId: event.pointerId,
            start,
            client: { x: event.clientX, y: event.clientY },
            offset,
            shapes: state.shapes,
            moved,
            ...(tool !== "pan" && tool !== "select" ? { shape: { id: crypto.randomUUID(), type: tool, points: [start], color, width } } : {}),
        };
        if (gesture.current.shape) render(state, gesture.current.shape, undefined);
    };

    const pointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
        const current = gesture.current;
        if (!current || current.pointerId !== event.pointerId) return;
        const next = point(event);
        if (tool === "pan") {
            setOffset({ x: current.offset.x + event.clientX - current.client.x, y: current.offset.y + event.clientY - current.client.y });
            return;
        }
        if (current.shape) {
            current.shape = {
                ...current.shape,
                points: current.shape.type === "brush" || current.shape.type === "eraser" ? [...current.shape.points, next] : [current.start, next],
            };
            render(state, current.shape, undefined);
        } else if (current.moved) {
            const moving = state.shapes.find((shape) => shape.id === current.moved);
            let dx = next.x - current.start.x;
            let dy = next.y - current.start.y;
            for (const entry of moving?.points || []) {
                dx = Math.max(-10_000 - entry.x, Math.min(10_000 - entry.x, dx));
                dy = Math.max(-10_000 - entry.y, Math.min(10_000 - entry.y, dy));
            }
            current.shapes = state.shapes.map((shape) =>
                shape.id === current.moved ? { ...shape, points: shape.points.map((entry) => ({ x: entry.x + dx, y: entry.y + dy })) } : shape,
            );
            render({ ...state, shapes: current.shapes }, undefined, current.moved);
        }
    };

    const pointerUp = (event: PointerEvent<HTMLCanvasElement>, cancelled = false) => {
        const current = gesture.current;
        if (!current || current.pointerId !== event.pointerId) return;
        gesture.current = undefined;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        if (!cancelled && (current.shape || (current.moved && current.shapes !== state.shapes))) {
            commit({ ...sketchOf(state), shapes: current.shape ? [...state.shapes, current.shape] : current.shapes });
        } else render();
    };

    const params = (patch: Partial<RealtimeProject["params"]>) => {
        if (editorBlocked) return;
        setState((current) => ({ ...current, params: { ...current.params, ...patch } }));
    };

    const importMedia = async (read: (signal: AbortSignal) => Promise<SuiteMedia>) => {
        if (editorBlocked) return false;
        operation.current?.abort();
        const controller = new AbortController();
        operation.current = controller;
        scheduler.invalidate();
        setUploading(true);
        setError("");
        try {
            const base = await read(controller.signal);
            controller.signal.throwIfAborted();
            commit({ ...sketchOf(state), base });
            setAssetChoice(false);
            return true;
        } catch (cause) {
            if (!controller.signal.aborted) setError(suiteError(cause));
            return false;
        } finally {
            if (operation.current === controller) {
                operation.current = undefined;
                if (mounted.current) setUploading(false);
            }
        }
    };

    const handoff = async (target: "enhance" | "art" | "tv") => {
        if (!output) return;
        try {
            await project.save();
            if (latest.current.sessionKey !== project.sessionKey) return;
            useDesignHandoffStore.getState().send(target, [{ ...output, url: suiteMediaUrl(output) }], "suite");
            navigate(`/plugins/design/${target}`);
        } catch (cause) {
            if (latest.current.sessionKey === project.sessionKey) setError(suiteError(cause));
        }
    };

    const saveSketch = async () => {
        assetOperation.current?.abort();
        const controller = new AbortController();
        assetOperation.current = controller;
        setSavingAsset(true);
        setError("");
        try {
            const raster = document.createElement("canvas");
            const base = state.base ? baseImage || (await loadRasterImage(suiteMediaUrl(state.base), controller.signal)) : undefined;
            drawRealtimeCanvas(raster, state, base);
            const media = await uploadSuiteMedia(await realtimeCanvasBlob(raster, controller.signal), "image", `${project.title}.png`, controller.signal);
            controller.signal.throwIfAborted();
            await saveSuiteAsset(media);
            if (mounted.current && !controller.signal.aborted) setNotice("画布快照已保存到资产库");
        } catch (cause) {
            if (!controller.signal.aborted) setError(suiteError(cause));
        } finally {
            if (assetOperation.current === controller) {
                assetOperation.current = undefined;
                if (mounted.current) setSavingAsset(false);
            }
        }
    };

    const toggleRecording = () => {
        if (recorder.current) {
            recorder.current.media.stop();
            return;
        }
        if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
            setError("当前浏览器不支持画布录制");
            return;
        }
        try {
            const surface = document.createElement("canvas");
            surface.width = 1280;
            surface.height = 640;
            const ctx = surface.getContext("2d");
            if (!ctx) throw new Error("无法创建录制画布");
            const stream = surface.captureStream(30);
            const chunks: Blob[] = [];
            const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"].find((mime) => MediaRecorder.isTypeSupported(mime));
            if (!type) {
                stream.getTracks().forEach((track) => track.stop());
                throw new Error("此浏览器没有可用的视频录制编码器");
            }
            const media = new MediaRecorder(stream, { mimeType: type });
            const entry = { media, stream, frame: 0 };
            recorder.current = entry;
            media.ondataavailable = (event) => {
                if (event.data.size) chunks.push(event.data);
            };
            media.onstop = () => {
                cancelAnimationFrame(entry.frame);
                stream.getTracks().forEach((track) => track.stop());
                if (recorder.current === entry) recorder.current = undefined;
                if (mounted.current) {
                    setRecording(false);
                    if (chunks.length) saveAs(new Blob(chunks, { type }), `${project.title}-演变.${type.startsWith("video/mp4") ? "mp4" : "webm"}`);
                }
            };
            const draw = () => {
                ctx.fillStyle = latest.current.state.background;
                ctx.fillRect(0, 0, 1280, 640);
                const source = canvas.current;
                if (source) {
                    const scale = Math.min(640 / source.width, 640 / source.height);
                    ctx.drawImage(source, (640 - source.width * scale) / 2, (640 - source.height * scale) / 2, source.width * scale, source.height * scale);
                }
                const result = latest.current.resultImage;
                if (result) {
                    const scale = Math.min(640 / result.naturalWidth, 640 / result.naturalHeight);
                    ctx.drawImage(result, 640 + (640 - result.naturalWidth * scale) / 2, (640 - result.naturalHeight * scale) / 2, result.naturalWidth * scale, result.naturalHeight * scale);
                }
                entry.frame = requestAnimationFrame(draw);
            };
            draw();
            media.start(500);
            setRecording(true);
        } catch (cause) {
            setError(suiteError(cause));
        }
    };

    const size = realtimeSize(state.params.ratio);
    const togglePop = (key: PopoverKey) => setOpenPop((curr) => (curr === key ? null : key));

    return (
        <div className="rt-studio">
            <input
                ref={fileInput}
                type="file"
                hidden
                accept="image/*"
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void importMedia((signal) => uploadSuiteMedia(file, "image", file.name, signal));
                }}
            />

            {/* Top-left floating pills: [+ 新建创作] [最近项目] */}
            <div className="rt-top-left-bar">
                <button
                    type="button"
                    className="rt-float-pill"
                    onClick={() => {
                        nextSessionNotice.current = "已新建实时绘制画布";
                        project.reset();
                    }}
                >
                    <Plus size={14} />
                    <span>新建创作</span>
                </button>
                <div className="rt-pop-anchor">
                    <button type="button" className={`rt-float-pill ${openPop === "recent" ? "is-active" : ""}`} onClick={() => togglePop("recent")}>
                        <History size={14} />
                        <span>最近项目</span>
                    </button>
                    {openPop === "recent" ? (
                        <div className="rt-popover rt-pop-down">
                            <div className="rt-pop-field">
                                <label>当前工程名</label>
                                <Input
                                    size="small"
                                    value={project.title}
                                    maxLength={120}
                                    disabled={editorBlocked}
                                    onChange={(e) => project.setTitle(e.target.value)}
                                />
                            </div>
                            <div className="rt-pop-caption">最近项目 ({project.projects.length})</div>
                            {project.projects.length ? (
                                project.projects.map((item) => (
                                    <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                                        <button
                                            style={{ flex: 1 }}
                                            type="button"
                                            className={`rt-pop-item ${item.id === projectId ? "is-selected" : ""}`}
                                            onClick={() => {
                                                setOpenPop(null);
                                                navigate(href(item.id));
                                            }}
                                        >
                                            <span>{item.title}</span>
                                        </button>
                                        <button
                                            type="button"
                                            aria-label={`删除工程 ${item.title}`}
                                            title="删除工程"
                                            disabled={deleting}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setDeleteTarget(item);
                                            }}
                                            style={{
                                                flexShrink: 0,
                                                width: 24,
                                                height: 24,
                                                display: "inline-flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                border: 0,
                                                borderRadius: 6,
                                                background: "transparent",
                                                color: "#a1a1aa",
                                                cursor: "pointer",
                                            }}
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    </div>
                                ))
                            ) : (
                                <p className="rt-pop-empty">保存后将显示在这里</p>
                            )}
                        </div>
                    ) : null}
                </div>
            </div>

            {/* Status Banners */}
            {error || project.error || project.historyError ? (
                <div className="rt-floating-alert is-error" role="alert">
                    <span>{error || project.error || project.historyError}</span>
                    <button type="button" onClick={() => setError("")}>
                        <X size={13} />
                    </button>
                </div>
            ) : notice ? (
                <div className="rt-floating-alert" role="status">
                    <span>{notice}</span>
                </div>
            ) : null}

            {/* 50/50 Full-Bleed Split Stage */}
            <div className={`rt-split-stage ${resultOnly ? "is-result-only" : ""}`} inert={editorBlocked} aria-busy={project.loading}>
                {/* Left Drawing Pane */}
                <section className="rt-draw-pane" hidden={resultOnly} aria-label="绘图画布">
                    <div className="rt-canvas-viewport">
                        <canvas
                            ref={canvas}
                            width={size.width}
                            height={size.height}
                            aria-label="可绘制和选择的参考画布"
                            tabIndex={0}
                            style={{
                                aspectRatio: `${size.width} / ${size.height}`,
                                transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
                                cursor: tool === "pan" ? "grab" : tool === "select" ? "default" : "crosshair",
                            }}
                            onPointerDown={pointerDown}
                            onPointerMove={pointerMove}
                            onPointerUp={pointerUp}
                            onPointerCancel={(event) => pointerUp(event, true)}
                            onKeyDown={(event) => {
                                if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
                                    event.preventDefault();
                                    undo(event.shiftKey);
                                } else if ((event.key === "Delete" || event.key === "Backspace") && selected) {
                                    event.preventDefault();
                                    commit({ ...sketchOf(state), shapes: state.shapes.filter((shape) => shape.id !== selected) });
                                    setSelected(undefined);
                                }
                            }}
                        />
                    </div>

                    {assetChoice && shell.assets.some((asset) => asset.kind === "image") ? (
                        <div className="rt-asset-banner">
                            {shell.assets.map((asset, index) =>
                                asset.kind === "image" ? (
                                    <button
                                        key={index}
                                        type="button"
                                        className="rt-chip"
                                        onClick={() =>
                                            void importMedia((signal) => importSuiteAsset(asset, "image", signal)).then((ok) => {
                                                if (ok) shell.removeAsset(index);
                                            })
                                        }
                                    >
                                        采用：{asset.title || "图片"}
                                    </button>
                                ) : null,
                            )}
                            <button type="button" className="rt-chip" onClick={() => setAssetChoice(false)}>
                                收起
                            </button>
                        </div>
                    ) : null}
                </section>

                {/* Right Real-Time AI Preview Pane */}
                <section className="rt-preview-pane" aria-label="AI 预览结果" aria-busy={busy}>
                    {output ? (
                        <div className={`rt-preview-output ${busy ? "is-generating" : ""}`}>
                            <SuiteOutput key={output.storageKey} media={output} onError={setError} />
                        </div>
                    ) : !busy ? (
                        <div className="rt-preview-empty">
                            <WandSparkles size={24} className="rt-empty-icon" />
                            <h2>让想法实时呈现</h2>
                            <p>在左侧绘画或描述你的想法，按回车或点击「开始预览」。</p>
                        </div>
                    ) : null}
                    {busy ? (
                        <div className="rt-preview-loading" role="status" aria-live="polite">
                            <Loader2 size={26} className="rt-spin" />
                            <h3>正在实时渲染画面…</h3>
                            <p>
                                已用时 {elapsedSec}s{model ? ` · ${model}` : ""}
                            </p>
                            <span className="rt-loading-hint">已提交左侧草图与描述，完成后将自动呈现在此</span>
                        </div>
                    ) : null}
                </section>
            </div>

            {/* Far-Right Vertical Floating Icon Pill */}
            <div className="rt-right-rail">
                <button
                    type="button"
                    title="适应画布"
                    aria-label="适应画布"
                    onClick={() => {
                        setZoom(1);
                        setOffset({ x: 0, y: 0 });
                    }}
                >
                    <Search size={16} />
                </button>
                <button
                    type="button"
                    title="打开资产库"
                    aria-label="打开资产库"
                    onClick={() => {
                        setAssetChoice(true);
                        shell.openAssetPicker();
                    }}
                >
                    <FolderOpen size={16} />
                </button>
                <div className="rt-pop-anchor">
                    <button
                        type="button"
                        className={openPop === "layers" ? "is-active" : ""}
                        title="画布图层与笔触"
                        aria-label="画布图层与笔触"
                        onClick={() => togglePop("layers")}
                    >
                        <Layers size={16} />
                    </button>
                    {openPop === "layers" ? (
                        <div className="rt-popover rt-pop-left">
                            <div className="rt-pop-caption">画布元素 ({state.shapes.length + (state.base ? 1 : 0)})</div>
                            {state.base ? (
                                <div className="rt-pop-item">
                                    <span>底图 · {state.base.name}</span>
                                    <button type="button" className="rt-mini-x" onClick={() => commit({ ...sketchOf(state), base: undefined })}>
                                        <X size={12} />
                                    </button>
                                </div>
                            ) : null}
                            <div className="rt-pop-item">
                                <span>绘制笔触与图形：{state.shapes.length} 个</span>
                            </div>
                            <button
                                type="button"
                                className="rt-pop-item"
                                onClick={() => {
                                    commit({ ...sketchOf(state), shapes: [] });
                                    setSelected(undefined);
                                }}
                            >
                                <Trash2 size={13} />
                                <span>清空所有笔触</span>
                            </button>
                        </div>
                    ) : null}
                </div>
                <div className="rt-pop-anchor">
                    <button
                        type="button"
                        className={openPop === "history" ? "is-active" : ""}
                        title="预览历史"
                        aria-label="预览历史"
                        onClick={() => togglePop("history")}
                    >
                        <History size={16} />
                    </button>
                    {openPop === "history" ? (
                        <div className="rt-popover rt-pop-left rt-history-pop">
                            <div className="rt-pop-caption">预览历史 ({state.results.length})</div>
                            {state.results.length ? (
                                <div className="rt-history-grid">
                                    {state.results.map((media, idx) => (
                                        <button
                                            key={`${media.storageKey}:${idx}`}
                                            type="button"
                                            className={`rt-history-thumb ${idx === resultIndex ? "is-selected" : ""}`}
                                            onClick={() => setResultIndex(idx)}
                                        >
                                            <img src={suiteMediaUrl(media)} alt="" />
                                        </button>
                                    ))}
                                </div>
                            ) : (
                                <p className="rt-pop-empty">开始预览后历史记录将显示在这里</p>
                            )}
                        </div>
                    ) : null}
                </div>
            </div>

            {/* Center Floating Tool Pill + Prompt Box (matching Mona Real time 1:1!) */}
            <div className="rt-center-dock-stack">
                {/* Floating dark 10-icon tool pill */}
                <div className="rt-tool-pill" role="toolbar" aria-label="绘图工具">
                    <button type="button" className={tool === "pan" ? "is-active" : ""} title="平移视图" aria-label="平移视图" onClick={() => setTool("pan")}>
                        <Hand size={16} />
                    </button>
                    <button type="button" className={tool === "select" ? "is-active" : ""} title="选择对象" aria-label="选择对象" onClick={() => setTool("select")}>
                        <MousePointer2 size={16} />
                    </button>
                    <div className="rt-pop-anchor">
                        <button
                            type="button"
                            className={tool === "brush" ? "is-brush-active" : ""}
                            title="画笔"
                            aria-label="画笔"
                            onClick={() => {
                                if (tool === "brush") togglePop("brush");
                                else setTool("brush");
                            }}
                        >
                            <Brush size={16} />
                        </button>
                        {openPop === "brush" ? (
                            <div className="rt-popover rt-pop-up">
                                <div className="rt-pop-field">
                                    <label>画笔颜色</label>
                                    <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
                                </div>
                                <div className="rt-pop-field">
                                    <label>笔宽 ({width}px)</label>
                                    <Slider min={2} max={80} value={width} onChange={setWidth} />
                                </div>
                            </div>
                        ) : null}
                    </div>
                    <button type="button" className={tool === "eraser" ? "is-active" : ""} title="橡皮擦" aria-label="橡皮擦" onClick={() => setTool("eraser")}>
                        <Eraser size={16} />
                    </button>
                    <div className="rt-pop-anchor">
                        <button
                            type="button"
                            className="rt-bg-swatch-btn"
                            title="画布背景色"
                            aria-label="画布背景色"
                            onClick={() => togglePop("bg")}
                        >
                            <PaintBucket size={15} />
                        </button>
                        {openPop === "bg" ? (
                            <div className="rt-popover rt-pop-up">
                                <div className="rt-pop-field">
                                    <label>画布背景色</label>
                                    <input
                                        type="color"
                                        value={state.background}
                                        onChange={(e) => commit({ ...sketchOf(state), background: e.target.value })}
                                    />
                                </div>
                            </div>
                        ) : null}
                    </div>
                    <div className="rt-pop-anchor">
                        <button
                            type="button"
                            className={tool === "rect" || tool === "circle" || tool === "line" ? "is-active" : ""}
                            title="几何形状"
                            aria-label="几何形状"
                            onClick={() => togglePop("shapes")}
                        >
                            <Shapes size={16} />
                        </button>
                        {openPop === "shapes" ? (
                            <div className="rt-popover rt-pop-up">
                                <button
                                    type="button"
                                    className={`rt-pop-item ${tool === "rect" ? "is-selected" : ""}`}
                                    onClick={() => {
                                        setTool("rect");
                                        setOpenPop(null);
                                    }}
                                >
                                    <Square size={14} />
                                    <span>矩形</span>
                                </button>
                                <button
                                    type="button"
                                    className={`rt-pop-item ${tool === "circle" ? "is-selected" : ""}`}
                                    onClick={() => {
                                        setTool("circle");
                                        setOpenPop(null);
                                    }}
                                >
                                    <Circle size={14} />
                                    <span>圆形</span>
                                </button>
                                <button
                                    type="button"
                                    className={`rt-pop-item ${tool === "line" ? "is-selected" : ""}`}
                                    onClick={() => {
                                        setTool("line");
                                        setOpenPop(null);
                                    }}
                                >
                                    <Plus size={14} />
                                    <span>直线</span>
                                </button>
                            </div>
                        ) : null}
                    </div>
                    <button type="button" title="上传底图" aria-label="上传底图" onClick={() => fileInput.current?.click()}>
                        <ImagePlus size={16} />
                    </button>
                    <button
                        type="button"
                        title="从资产库导入"
                        aria-label="从资产库导入"
                        onClick={() => {
                            setAssetChoice(true);
                            shell.openAssetPicker();
                        }}
                    >
                        <FolderOpen size={16} />
                    </button>
                    <div className="rt-pop-anchor">
                        <button type="button" title="撤销 / 清理" aria-label="撤销或清理画布" onClick={() => togglePop("magic")}>
                            <Sparkles size={16} />
                        </button>
                        {openPop === "magic" ? (
                            <div className="rt-popover rt-pop-up">
                                <button type="button" className="rt-pop-item" disabled={!history.undo.length} onClick={() => undo(false)}>
                                    <Undo2 size={14} />
                                    <span>撤销</span>
                                </button>
                                <button type="button" className="rt-pop-item" disabled={!history.redo.length} onClick={() => undo(true)}>
                                    <Redo2 size={14} />
                                    <span>重做</span>
                                </button>
                                <button
                                    type="button"
                                    className="rt-pop-item"
                                    onClick={() => {
                                        commit({ ...sketchOf(state), shapes: [] });
                                        setSelected(undefined);
                                        setOpenPop(null);
                                    }}
                                >
                                    <Trash2 size={14} />
                                    <span>清空笔触</span>
                                </button>
                            </div>
                        ) : null}
                    </div>
                    <button
                        type="button"
                        title="保存当前画布快照到资产库"
                        aria-label="保存当前画布快照到资产库"
                        disabled={savingAsset || uploading}
                        onClick={() => void saveSketch()}
                    >
                        <Camera size={16} />
                    </button>
                </div>

                {/* Centered Floating Prompt Card */}
                <div className="rt-prompt-card">
                    <textarea
                        rows={2}
                        aria-label="实时绘制画面描述"
                        value={state.params.prompt}
                        maxLength={24_000}
                        placeholder="描述你想看到的画面，按回车或点击「开始预览」..."
                        onChange={(e) => params({ prompt: e.target.value })}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                if (busy || !model || uploading || editorBlocked) return;
                                setError("");
                                void scheduler.start({ state, model, seed: nextRealtimeSeed(state.params), sessionKey: project.sessionKey });
                            }
                        }}
                    />
                    <div className="rt-prompt-chips">
                        <button
                            type="button"
                            className={`rt-chip ${state.params.mode === "edit" ? "is-active" : ""}`}
                            onClick={() => params({ mode: "edit" })}
                        >
                            <WandSparkles size={12} />
                            <span>实时编辑</span>
                        </button>
                        <button
                            type="button"
                            className={`rt-chip ${state.params.mode === "draw" ? "is-active" : ""}`}
                            onClick={() => params({ mode: "draw" })}
                        >
                            <Brush size={12} />
                            <span>绘画</span>
                        </button>
                        <div className="rt-pop-anchor">
                            <button type="button" className="rt-chip" onClick={() => togglePop("ratio")}>
                                <Square size={11} />
                                <span>{state.params.ratio}</span>
                            </button>
                            {openPop === "ratio" ? (
                                <div className="rt-popover rt-pop-up">
                                    {REALTIME_RATIOS.map((r) => (
                                        <button
                                            key={r}
                                            type="button"
                                            className={`rt-pop-item ${state.params.ratio === r ? "is-selected" : ""}`}
                                            onClick={() => {
                                                params({ ratio: r });
                                                setOpenPop(null);
                                            }}
                                        >
                                            <span>{r}</span>
                                        </button>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                        <div className="rt-pop-anchor">
                            <button type="button" className="rt-chip" onClick={() => togglePop("examples")}>
                                <Layers size={12} />
                                <span>示例</span>
                            </button>
                            {openPop === "examples" ? (
                                <div className="rt-popover rt-pop-up">
                                    {REALTIME_EXAMPLES.map((example, idx) => (
                                        <button
                                            key={example.label}
                                            type="button"
                                            className="rt-pop-item"
                                            onClick={() => {
                                                commit({
                                                    background: "#ffffff",
                                                    base: undefined,
                                                    shapes: example.shapes.map((shape) => ({
                                                        ...shape,
                                                        id: crypto.randomUUID(),
                                                        points: shape.points.map((entry) => ({
                                                            x: (entry.x * size.width) / 1024,
                                                            y: (entry.y * size.height) / 1024,
                                                        })),
                                                    })),
                                                });
                                                params({ prompt: example.prompt });
                                                setOpenPop(null);
                                            }}
                                        >
                                            <span>
                                                {idx + 1}. {example.label}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                        <div className="rt-pop-anchor">
                            <button type="button" className="rt-chip" onClick={() => togglePop("seed")}>
                                <Dices size={12} />
                                <span>种子</span>
                            </button>
                            {openPop === "seed" ? (
                                <div className="rt-popover rt-pop-up rt-seed-pop">
                                    <div className="rt-pop-field">
                                        <label>随机种子</label>
                                        <div className="rt-seed-row">
                                            <InputNumber
                                                size="small"
                                                min={0}
                                                max={2_147_483_647}
                                                value={state.params.seed}
                                                disabled={!parameterSupport.seedSupported}
                                                onChange={(value) => value !== null && params({ seed: value })}
                                            />
                                            <button
                                                type="button"
                                                className={`rt-chip ${state.params.seedLocked ? "is-active" : ""}`}
                                                onClick={() => params({ seedLocked: !state.params.seedLocked })}
                                            >
                                                <LockKeyhole size={12} />
                                                <span>{state.params.seedLocked ? "已锁定" : "随机"}</span>
                                            </button>
                                        </div>
                                    </div>
                                    <div className="rt-pop-field">
                                        <label>画面风格</label>
                                        <div className="rt-style-chips">
                                            {REALTIME_STYLES.map((st) => (
                                                <button
                                                    key={st}
                                                    type="button"
                                                    className={`rt-chip ${state.params.style === st ? "is-active" : ""}`}
                                                    onClick={() => params({ style: st })}
                                                >
                                                    {{ none: "原始", cinematic: "电影感", illustration: "插画", watercolor: "水彩", "product-photo": "产品摄影" }[st]}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            ) : null}
                        </div>
                    </div>
                </div>
            </div>

            {/* Bottom-Left Controls: [100%] [自动更新] [▷ 开始预览] */}
            <div className="rt-bottom-left-bar">
                <button
                    type="button"
                    className="rt-float-pill"
                    title="点击切换缩放"
                    onClick={() => setZoom((z) => (z >= 1.5 ? 0.5 : Number((z + 0.25).toFixed(2))))}
                >
                    <span>{Math.round(zoom * 100)}%</span>
                </button>
                <button
                    type="button"
                    className={`rt-float-pill ${state.params.auto ? "is-active" : ""}`}
                    aria-pressed={state.params.auto}
                    onClick={() => params({ auto: !state.params.auto })}
                >
                    <RefreshCw size={13} />
                    <span>自动更新</span>
                </button>
                {busy ? (
                    <button
                        type="button"
                        className="rt-float-pill is-danger"
                        onClick={() => {
                            scheduler.invalidate();
                            generation.cancel();
                        }}
                    >
                        <X size={14} />
                        <span>停止预览</span>
                    </button>
                ) : (
                    <button
                        type="button"
                        className="rt-float-pill is-primary"
                        disabled={!model || uploading || editorBlocked}
                        onClick={() => {
                            if (editorBlocked) return;
                            setError("");
                            void scheduler.start({ state, model, seed: nextRealtimeSeed(state.params), sessionKey: project.sessionKey });
                        }}
                    >
                        <Play size={13} />
                        <span>开始预览</span>
                    </button>
                )}
            </div>

            {/* Bottom-Right Controls: [分屏] [模型] [增强] [录制] [保存] */}
            <div className="rt-bottom-right-bar">
                <button
                    type="button"
                    className={`rt-float-pill rt-icon-only ${resultOnly ? "is-active" : ""}`}
                    title={resultOnly ? "恢复双栏分屏" : "只看结果"}
                    aria-label={resultOnly ? "恢复双栏分屏" : "只看结果"}
                    onClick={() => setResultOnly((v) => !v)}
                >
                    <Columns2 size={15} />
                </button>
                <div className="rt-pop-anchor">
                    <button
                        type="button"
                        className={`rt-float-pill ${openPop === "model" ? "is-active" : ""}`}
                        onClick={() => togglePop("model")}
                    >
                        <SlidersHorizontal size={14} />
                        <span>模型</span>
                    </button>
                    {openPop === "model" ? (
                        <div className="rt-popover rt-pop-up rt-pop-align-right rt-model-pop">
                            <div className="rt-pop-field">
                                <label>系统图生图模型</label>
                                <ModelPicker
                                    config={generation.config}
                                    value={model}
                                    onChange={(value) => params({ model: value })}
                                    capability="image"
                                    modelFilter={modelAllowed}
                                    popoverClassName="mona-model-picker-popover"
                                    showSelectedPrice={false}
                                    showOptionPrices={false}
                                    fullWidth
                                />
                            </div>
                            <div className="rt-pop-field">
                                <label>重绘强度 ({state.params.strength}%)</label>
                                <Slider
                                    min={0}
                                    max={100}
                                    value={state.params.strength}
                                    disabled={!parameterSupport.strengthSupported}
                                    onChange={(strength) => params({ strength })}
                                />
                            </div>
                        </div>
                    ) : null}
                </div>
                <button
                    type="button"
                    className="rt-float-pill rt-icon-only"
                    title="高清增强"
                    aria-label="高清增强"
                    disabled={!output}
                    onClick={() => void handoff("enhance")}
                >
                    <Sparkles size={15} />
                </button>
                <button
                    type="button"
                    className={`rt-float-pill ${recording ? "is-danger" : ""}`}
                    aria-pressed={recording}
                    onClick={toggleRecording}
                >
                    <Video size={14} />
                    <span>{recording ? "停止录制" : "录制"}</span>
                </button>
                <button
                    type="button"
                    className="rt-float-pill"
                    disabled={project.saving || editorBlocked}
                    onClick={() => void project.save().catch((cause) => setError(suiteError(cause)))}
                >
                    <Save size={14} />
                    <span>保存</span>
                </button>
            </div>
            <AppModal
                open={Boolean(deleteTarget)}
                title="删除实时绘制工程？"
                onCancel={() => !deleting && setDeleteTarget(null)}
                footer={
                    <>
                        <Button disabled={deleting} onClick={() => setDeleteTarget(null)}>
                            取消
                        </Button>
                        <Button
                            danger
                            type="primary"
                            loading={deleting}
                            onClick={async () => {
                                if (!deleteTarget) return;
                                setDeleting(true);
                                try {
                                    await project.removeById(deleteTarget.id);
                                    setDeleteTarget(null);
                                } catch (cause) {
                                    setError(suiteError(cause));
                                } finally {
                                    setDeleting(false);
                                }
                            }}
                        >
                            删除
                        </Button>
                    </>
                }
            >
                <p>删除「{deleteTarget?.title || "未命名实时绘制"}」后无法恢复。</p>
            </AppModal>
        </div>
    );
}
