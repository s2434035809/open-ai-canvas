import { App, Button, Input } from "antd";
import { ArrowUpRight, Copy, Eraser, LoaderCircle, Minus, Paintbrush, Plus, Sparkles, Square, Trash2, Wand2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { ModelPicker } from "@/components/model-picker";
import { runBackendGenerationTask, type BackendGenerationResult } from "@/services/api/generation-task";
import { uploadImage } from "@/services/image-storage";
import { uploadMediaFile } from "@/services/file-storage";
import { selectableModelsByCapability, useEffectiveConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";
import type { ReferenceVideo } from "@/types/media";
import { readPreferredToolModel, stageToolImageHandoff, writePreferredToolModel, type ToolModelCapability } from "../tool-handoff-store";
import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";
import { AI_TOOL_PRESETS } from "./ai-tool-presets";

type SlotFile = {
    file: File;
    previewUrl: string;
    width?: number;
    height?: number;
};

const ASPECT_RATIO_OPTIONS = [
    { label: "自动", value: "auto" },
    { label: "1:1", value: "1:1" },
    { label: "3:4", value: "3:4" },
    { label: "4:3", value: "4:3" },
    { label: "9:16", value: "9:16" },
    { label: "16:9", value: "16:9" },
] as const;

const RESOLUTION_OPTIONS = [
    { label: "自动", value: "auto" },
    { label: "1K", value: "1K" },
    { label: "2K", value: "2K" },
    { label: "4K", value: "4K" },
] as const;

const POST_PROCESS_TARGETS: Array<{ id: string; label: string }> = [
    { id: "image-matte", label: "去背" },
    { id: "image-upscale", label: "图像放大" },
    { id: "image-wash", label: "质感增强" },
    { id: "sticker-maker", label: "贴纸工坊" },
    { id: "image-process", label: "裁边描边" },
    { id: "sprite-sheet-adjust", label: "切序列帧" },
    { id: "pixel-optimize", label: "像素优化" },
    { id: "parallax-poster", label: "2.5D 视差" },
];

export function AiPresetToolStudio({ toolId }: { toolId: string }) {
    const preset = AI_TOOL_PRESETS[toolId];
    const navigate = useNavigate();
    const { message } = App.useApp();
    const effectiveConfig = useEffectiveConfig();

    const capability: ToolModelCapability = preset?.mode === "video" ? "video" : preset?.mode === "text" ? "text" : "image";

    const availableModels = useMemo(() => {
        if (!preset) return [];
        return selectableModelsByCapability(effectiveConfig, capability);
    }, [capability, effectiveConfig, preset]);

    const [selectedModel, setSelectedModel] = useState(() => readPreferredToolModel(capability));
    const [aspectRatio, setAspectRatio] = useState<string>("auto");
    const [resolution, setResolution] = useState<string>("auto");
    const [batchCount, setBatchCount] = useState<number>(1);
    const [prompt, setPrompt] = useState("");
    const [slotFiles, setSlotFiles] = useState<Record<string, SlotFile>>({});
    const [running, setRunning] = useState(false);
    const [handoffBusyId, setHandoffBusyId] = useState<string | null>(null);
    const [statusText, setStatusText] = useState("");
    const [errorText, setErrorText] = useState("");
    const [result, setResult] = useState<BackendGenerationResult | null>(null);
    const [activeResultIdx, setActiveResultIdx] = useState(0);
    const abortRef = useRef<AbortController | null>(null);

    // Optional mask brush overlay for supportsMask tools
    const [brushSize, setBrushSize] = useState(28);
    const [hasMaskStrokes, setHasMaskStrokes] = useState(false);
    const maskCanvasRef = useRef<HTMLCanvasElement>(null);
    const drawingRef = useRef(false);

    useEffect(() => {
        if (!availableModels.length) return;
        const remembered = readPreferredToolModel(capability);
        setSelectedModel((prev) => {
            if (prev && availableModels.includes(prev)) return prev;
            if (remembered && availableModels.includes(remembered)) return remembered;
            return availableModels[0] || "";
        });
    }, [availableModels, capability]);

    const handleSelectModel = (model: string) => {
        setSelectedModel(model);
        writePreferredToolModel(capability, model);
    };

    useEffect(() => {
        setPrompt("");
        setSlotFiles({});
        setResult(null);
        setErrorText("");
        setStatusText("");
        setHasMaskStrokes(false);
    }, [toolId]);

    const primarySlotKey = preset?.slots[0]?.key || "";
    const primarySlot = primarySlotKey ? slotFiles[primarySlotKey] : undefined;

    const handleSlotUpload = async (slotKey: string, kind: "image" | "video", files: File[]) => {
        const file = files[0];
        if (!file) return;
        const prev = slotFiles[slotKey];
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);

        if (kind === "image") {
            const loaded = await loadImageFromFile(file);
            setSlotFiles((curr) => ({ ...curr, [slotKey]: { file, previewUrl: loaded.url, width: loaded.width, height: loaded.height } }));
            if (slotKey === primarySlotKey && maskCanvasRef.current) {
                maskCanvasRef.current.width = loaded.width;
                maskCanvasRef.current.height = loaded.height;
                maskCanvasRef.current.getContext("2d")?.clearRect(0, 0, loaded.width, loaded.height);
                setHasMaskStrokes(false);
            }
        } else {
            const url = URL.createObjectURL(file);
            setSlotFiles((curr) => ({ ...curr, [slotKey]: { file, previewUrl: url } }));
        }
    };

    const paintMask = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const canvas = maskCanvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
        const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "rgba(250, 112, 20, 0.72)";
        ctx.beginPath();
        ctx.arc(x, y, (brushSize / rect.width) * canvas.width, 0, Math.PI * 2);
        ctx.fill();
        setHasMaskStrokes(true);
    };

    const clearMask = () => {
        const canvas = maskCanvasRef.current;
        if (!canvas) return;
        canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
        setHasMaskStrokes(false);
    };

    const handleGenerate = async () => {
        if (!preset) return;
        if (!selectedModel) {
            message.warning("请先在模型选择器中配置并选择一个可用模型");
            return;
        }
        for (const slot of preset.slots) {
            if (slot.required && !slotFiles[slot.key]) {
                message.warning(`请先上传「${slot.label}」`);
                return;
            }
        }

        writePreferredToolModel(capability, selectedModel);
        const controller = new AbortController();
        abortRef.current = controller;
        setRunning(true);
        setErrorText("");
        setStatusText("正在上传参考素材…");

        try {
            const referenceImages: ReferenceImage[] = [];
            const referenceVideos: ReferenceVideo[] = [];

            for (const slot of preset.slots) {
                const entry = slotFiles[slot.key];
                if (!entry) continue;
                if (slot.kind === "image") {
                    const uploaded = await uploadImage(entry.file);
                    referenceImages.push({
                        id: `${slot.key}-${Date.now()}`,
                        name: entry.file.name,
                        type: uploaded.mimeType || entry.file.type || "image/png",
                        dataUrl: uploaded.url,
                        storageKey: uploaded.storageKey,
                        width: uploaded.width,
                        height: uploaded.height,
                    });
                } else {
                    const uploaded = await uploadMediaFile(entry.file, "video");
                    referenceVideos.push({
                        id: `${slot.key}-${Date.now()}`,
                        name: entry.file.name,
                        type: uploaded.mimeType || entry.file.type || "video/mp4",
                        url: uploaded.url,
                        storageKey: uploaded.storageKey,
                    });
                }
            }

            let maskRef: ReferenceImage | undefined;
            if (preset.supportsMask && hasMaskStrokes && maskCanvasRef.current) {
                const srcMask = maskCanvasRef.current;
                const bin = document.createElement("canvas");
                bin.width = srcMask.width;
                bin.height = srcMask.height;
                const bctx = bin.getContext("2d");
                const sctx = srcMask.getContext("2d", { willReadFrequently: true });
                if (bctx && sctx) {
                    const sd = sctx.getImageData(0, 0, srcMask.width, srcMask.height);
                    const bd = bctx.createImageData(srcMask.width, srcMask.height);
                    for (let i = 0; i < sd.data.length; i += 4) {
                        const hit = sd.data[i + 3]! > 20 ? 255 : 0;
                        bd.data[i] = hit;
                        bd.data[i + 1] = hit;
                        bd.data[i + 2] = hit;
                        bd.data[i + 3] = 255;
                    }
                    bctx.putImageData(bd, 0, 0);
                    const maskBlob = await canvasToBlob(bin, "image/png");
                    const uploadedMask = await uploadImage(maskBlob);
                    maskRef = {
                        id: `mask-${Date.now()}`,
                        name: "mask.png",
                        type: "image/png",
                        dataUrl: uploadedMask.url,
                        storageKey: uploadedMask.storageKey,
                        width: uploadedMask.width,
                        height: uploadedMask.height,
                    };
                }
            }

            const fullPrompt = [preset.systemInstruction, prompt.trim()].filter(Boolean).join("\n\n用户补充指令：");
            const runConfig = {
                ...effectiveConfig,
                ...(preset.mode === "image"
                    ? {
                          imageModel: selectedModel,
                          size: aspectRatio,
                          imageResolution: resolution,
                          count: String(batchCount),
                      }
                    : {}),
                ...(preset.mode === "video" ? { videoModel: selectedModel } : {}),
                ...(preset.mode === "text" ? { textModel: selectedModel } : {}),
            };

            setStatusText(batchCount > 1 && preset.mode === "image" ? `已提交 ${batchCount} 张生成任务，正在排队处理…` : "已提交生成任务，正在排队处理…");
            const output = await runBackendGenerationTask({
                mode: preset.mode,
                prompt: fullPrompt,
                config: runConfig,
                referenceImages: referenceImages.length ? referenceImages : undefined,
                referenceVideos: referenceVideos.length ? referenceVideos : undefined,
                mask: maskRef,
                signal: controller.signal,
                metadata: { source: "tools-hub", toolId: preset.id, toolTitle: preset.title },
                onTaskUpdate: (task) => {
                    if (task.status === "queued") setStatusText("任务排队中…");
                    else if (task.status === "running") setStatusText("模型生成中…");
                },
            });

            setResult(output);
            setActiveResultIdx(0);
            setStatusText("");
            message.success("生成完成");
        } catch (err) {
            if (controller.signal.aborted) {
                setStatusText("已取消生成");
            } else {
                const msg = err instanceof Error ? err.message : "生成失败，请检查模型配置或稍后重试";
                setErrorText(msg);
                setStatusText("");
            }
        } finally {
            setRunning(false);
            abortRef.current = null;
        }
    };

    const currentImage = result?.images?.[activeResultIdx];
    const currentVideo = result?.video;

    const handleSendToLocalTool = async (targetId: string, targetLabel: string) => {
        if (!currentImage?.dataUrl || !preset) return;
        setHandoffBusyId(targetId);
        try {
            const resp = await fetch(currentImage.dataUrl, { credentials: "include" });
            if (!resp.ok) throw new Error("无法读取生成图片");
            const blob = await resp.blob();
            const ext = blob.type.includes("jpeg") ? "jpg" : blob.type.includes("webp") ? "webp" : "png";
            const file = new File([blob], `${preset.id}-out-${activeResultIdx + 1}.${ext}`, { type: blob.type || "image/png" });
            stageToolImageHandoff(targetId, file);
            message.success(`已送入「${targetLabel}」`);
            navigate(`/tools/${encodeURIComponent(targetId)}`);
        } catch (err) {
            message.error(err instanceof Error ? err.message : "流转失败，请重试");
        } finally {
            setHandoffBusyId(null);
        }
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!preset) return null;
        if (currentImage?.dataUrl) {
            const resp = await fetch(currentImage.dataUrl, { credentials: "include" });
            const blob = await resp.blob();
            return {
                blob,
                filename: `${preset.id}-result-${activeResultIdx + 1}.png`,
                kind: "image",
                width: currentImage.width,
                height: currentImage.height,
            };
        }
        if (currentVideo?.dataUrl) {
            const resp = await fetch(currentVideo.dataUrl, { credentials: "include" });
            const blob = await resp.blob();
            return {
                blob,
                filename: `${preset.id}-result.mp4`,
                kind: "video",
                width: currentVideo.width,
                height: currentVideo.height,
            };
        }
        return null;
    }, [activeResultIdx, currentImage, currentVideo, preset]);

    if (!preset) return null;

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>执行模型</span>
                    <span className="tool-ws-section-hint">自动记住偏好</span>
                </div>
                <ModelPicker config={effectiveConfig} capability={capability} value={selectedModel} onChange={handleSelectModel} fullWidth placeholder="选择已配置的模型" />
            </div>

            {preset.mode === "image" ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>画幅比例与规格</span>
                    </div>
                    <div className="tool-ws-choice-grid">
                        {ASPECT_RATIO_OPTIONS.map((opt) => (
                            <button key={opt.value} type="button" className={`tool-ws-choice-btn${aspectRatio === opt.value ? " is-active" : ""}`} onClick={() => setAspectRatio(opt.value)}>
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))", marginTop: 4 }}>
                        {RESOLUTION_OPTIONS.map((opt) => (
                            <button key={opt.value} type="button" className={`tool-ws-choice-btn${resolution === opt.value ? " is-active" : ""}`} onClick={() => setResolution(opt.value)}>
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    <div className="tool-ws-row" style={{ marginTop: 6 }}>
                        <span className="tool-ws-section-hint">单次出图张数</span>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: 2, borderRadius: 8, background: "var(--user-surface-muted)" }}>
                            <button
                                type="button"
                                aria-label="减少张数"
                                disabled={batchCount <= 1}
                                onClick={() => setBatchCount((c) => Math.max(1, c - 1))}
                                style={{
                                    width: 26,
                                    height: 26,
                                    border: "none",
                                    borderRadius: 6,
                                    background: "transparent",
                                    color: "var(--user-ink)",
                                    cursor: batchCount <= 1 ? "not-allowed" : "pointer",
                                    opacity: batchCount <= 1 ? 0.35 : 1,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                }}
                            >
                                <Minus className="size-3.5" />
                            </button>
                            <span className="tool-ws-mono" style={{ minWidth: 38, textAlign: "center", color: "var(--user-ink)", fontWeight: 600 }}>
                                {batchCount} 张
                            </span>
                            <button
                                type="button"
                                aria-label="增加张数"
                                disabled={batchCount >= 4}
                                onClick={() => setBatchCount((c) => Math.min(4, c + 1))}
                                style={{
                                    width: 26,
                                    height: 26,
                                    border: "none",
                                    borderRadius: 6,
                                    background: "transparent",
                                    color: "var(--user-ink)",
                                    cursor: batchCount >= 4 ? "not-allowed" : "pointer",
                                    opacity: batchCount >= 4 ? 0.35 : 1,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                }}
                            >
                                <Plus className="size-3.5" />
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}

            {preset.slots.map((slot) => {
                const loaded = slotFiles[slot.key];
                return (
                    <div key={slot.key} className="tool-ws-section">
                        <div className="tool-ws-section-label">
                            <span>
                                {slot.label} {slot.required ? "*" : ""}
                            </span>
                            {loaded ? (
                                <Button
                                    size="small"
                                    type="text"
                                    icon={<Trash2 className="size-3.5" />}
                                    onClick={() => {
                                        URL.revokeObjectURL(loaded.previewUrl);
                                        setSlotFiles((curr) => {
                                            const copy = { ...curr };
                                            delete copy[slot.key];
                                            return copy;
                                        });
                                    }}
                                />
                            ) : null}
                        </div>
                        {loaded ? (
                            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: 8, borderRadius: 8, background: "var(--user-surface-muted)" }}>
                                {slot.kind === "image" ? (
                                    <img src={loaded.previewUrl} alt="" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 6 }} />
                                ) : (
                                    <video src={loaded.previewUrl} muted style={{ width: 64, height: 48, objectFit: "cover", borderRadius: 6 }} />
                                )}
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ fontSize: 12, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{loaded.file.name}</div>
                                    {loaded.width && loaded.height ? (
                                        <div className="tool-ws-mono">
                                            {loaded.width}×{loaded.height}
                                        </div>
                                    ) : null}
                                </div>
                            </div>
                        ) : (
                            <ToolUploadDropzone
                                accept={slot.kind === "video" ? "video/*" : "image/*"}
                                label={`上传${slot.label}`}
                                hint={slot.kind === "video" ? "支持 MP4 / WebM / MOV" : "支持 PNG / JPG / WebP"}
                                onFiles={(files) => void handleSlotUpload(slot.key, slot.kind, files)}
                            />
                        )}
                    </div>
                );
            })}

            {preset.supportsMask && primarySlot ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>局部涂抹蒙版</span>
                        <Button size="small" type="text" icon={<Eraser className="size-3.5" />} onClick={clearMask} disabled={!hasMaskStrokes}>
                            清除涂抹
                        </Button>
                    </div>
                    <div className="tool-ws-slider-row">
                        <div className="tool-ws-slider-head">
                            <span>笔刷直径</span>
                            <span className="tool-ws-mono">{brushSize}px</span>
                        </div>
                        <input type="range" className="tool-ws-range" min={8} max={80} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} />
                    </div>
                    <div className="tool-ws-section-hint">在右侧原图上直接按住涂抹，即可限定局部修改区域。</div>
                </div>
            ) : null}

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>创作指令</span>
                </div>
                <Input.TextArea rows={4} value={prompt} placeholder={preset.promptPlaceholder} onChange={(e) => setPrompt(e.target.value)} />
                {preset.quickPrompts.length > 0 ? (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                        {preset.quickPrompts.map((qp) => (
                            <button key={qp} type="button" className="tool-ws-choice-btn" style={{ height: "auto", padding: "4px 8px", textAlign: "left", fontSize: 11 }} onClick={() => setPrompt(qp)}>
                                {qp}
                            </button>
                        ))}
                    </div>
                ) : null}
            </div>

            <div style={{ display: "flex", gap: 8 }}>
                {running ? (
                    <Button danger block icon={<Square className="size-4" />} onClick={() => abortRef.current?.abort()}>
                        停止生成
                    </Button>
                ) : (
                    <Button type="primary" block icon={<Sparkles className="size-4" />} onClick={() => void handleGenerate()}>
                        {preset.mode === "image" && batchCount > 1 ? `开始生成 (${batchCount} 张)` : "开始生成"}
                    </Button>
                )}
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas" style={{ padding: 20, flexDirection: "column", gap: 16 }}>
            {errorText ? <div style={{ width: "100%", maxWidth: 680, padding: "10px 14px", borderRadius: 10, background: "rgba(220,38,38,0.08)", color: "var(--palette-status-error, #dc2626)", fontSize: 13 }}>{errorText}</div> : null}

            {running ? (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, color: "var(--user-ink-muted)" }}>
                    <LoaderCircle className="size-8 animate-spin" />
                    <div style={{ fontSize: 13 }}>{statusText || "正在生成…"}</div>
                </div>
            ) : currentImage ? (
                <>
                    <img src={currentImage.dataUrl} alt="生成结果" style={{ maxWidth: "100%", maxHeight: "calc(100vh - 340px)", objectFit: "contain", borderRadius: 10 }} />

                    {result?.images && result.images.length > 1 ? (
                        <div style={{ display: "flex", gap: 8 }}>
                            {result.images.map((img, i) => (
                                <button
                                    key={i}
                                    type="button"
                                    onClick={() => setActiveResultIdx(i)}
                                    style={{
                                        padding: 2,
                                        borderRadius: 6,
                                        border: i === activeResultIdx ? "2px solid var(--miora-brand, #fa7014)" : "1px solid var(--user-border)",
                                        background: "transparent",
                                        cursor: "pointer",
                                    }}
                                >
                                    <img src={img.dataUrl} alt="" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 4, display: "block" }} />
                                </button>
                            ))}
                        </div>
                    ) : null}

                    {/* 一键流转本地工具后处理条 */}
                    <div
                        style={{
                            width: "100%",
                            maxWidth: 760,
                            padding: "10px 14px",
                            borderRadius: 10,
                            background: "var(--user-surface-muted)",
                            display: "flex",
                            flexWrap: "wrap",
                            alignItems: "center",
                            gap: 8,
                        }}
                    >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 600, color: "var(--user-ink)", marginRight: 4 }}>
                            <Wand2 className="size-3.5" /> 继续本地精修：
                        </span>
                        {POST_PROCESS_TARGETS.map((target) => (
                            <Button key={target.id} size="small" loading={handoffBusyId === target.id} disabled={handoffBusyId !== null && handoffBusyId !== target.id} onClick={() => void handleSendToLocalTool(target.id, target.label)}>
                                {target.label}
                            </Button>
                        ))}
                    </div>
                </>
            ) : currentVideo ? (
                <video src={currentVideo.dataUrl} controls playsInline style={{ maxWidth: "100%", maxHeight: "calc(100vh - 240px)", borderRadius: 10 }} />
            ) : result?.text ? (
                <div style={{ width: "100%", maxWidth: 860, background: "var(--user-surface)", border: "1px solid var(--user-border)", borderRadius: 12, padding: 20 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                        <strong style={{ fontSize: 14 }}>生成结果</strong>
                        <Button
                            size="small"
                            icon={<Copy className="size-3.5" />}
                            onClick={() => {
                                void navigator.clipboard.writeText(result.text || "");
                                message.success("已复制全文");
                            }}
                        >
                            复制文本
                        </Button>
                    </div>
                    <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 13, lineHeight: 1.75, color: "var(--user-ink)", maxHeight: "calc(100vh - 300px)", overflowY: "auto" }}>{result.text}</pre>
                </div>
            ) : preset.supportsMask && primarySlot ? (
                <div style={{ position: "relative", display: "inline-flex", userSelect: "none" }}>
                    <img src={primarySlot.previewUrl} alt="待涂抹原图" style={{ maxWidth: "100%", maxHeight: "calc(100vh - 240px)", objectFit: "contain", borderRadius: 8, display: "block" }} />
                    <canvas
                        ref={maskCanvasRef}
                        width={primarySlot.width || 1024}
                        height={primarySlot.height || 1024}
                        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", cursor: "crosshair", borderRadius: 8 }}
                        onPointerDown={(e) => {
                            drawingRef.current = true;
                            paintMask(e);
                        }}
                        onPointerMove={(e) => {
                            if (drawingRef.current) paintMask(e);
                        }}
                        onPointerUp={() => {
                            drawingRef.current = false;
                        }}
                        onPointerLeave={() => {
                            drawingRef.current = false;
                        }}
                    />
                    <div
                        style={{
                            position: "absolute",
                            left: 12,
                            bottom: 12,
                            padding: "4px 10px",
                            borderRadius: 999,
                            background: "rgba(0,0,0,0.68)",
                            color: "#fff",
                            fontSize: 11,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            pointerEvents: "none",
                        }}
                    >
                        <Paintbrush className="size-3" /> 直接在图上涂抹局部修改选区
                    </div>
                </div>
            ) : (
                <div style={{ textAlign: "center", maxWidth: 420, color: "var(--user-ink-muted)", fontSize: 13, lineHeight: 1.7 }}>
                    <div style={{ fontWeight: 600, color: "var(--user-ink)", marginBottom: 6 }}>{preset.title}</div>
                    <div>{preset.description}</div>
                    <div style={{ marginTop: 8, fontSize: 12, color: "var(--user-ink-soft)" }}>在左侧选择模型（自动记忆）、画幅比例与张数并上传参考图，出图后可直接一键流转到本地去背、放大、切帧或发送到画布。</div>
                </div>
            )}
        </div>
    );

    return (
        <ToolWorkspaceShell
            title={preset.title}
            description={preset.description}
            panel={panel}
            stage={stage}
            getExportPayload={currentImage || currentVideo ? getExportPayload : undefined}
            exportDisabled={!currentImage && !currentVideo}
            extraActions={
                preset.externalStudioLink ? (
                    <Button icon={<ArrowUpRight className="size-4" />} onClick={() => navigate(preset.externalStudioLink!.to)}>
                        {preset.externalStudioLink.label}
                    </Button>
                ) : null
            }
        />
    );
}
