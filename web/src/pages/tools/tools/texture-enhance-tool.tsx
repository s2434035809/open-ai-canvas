import { Button } from "antd";
import { RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useConsumeToolHandoff } from "../tool-handoff-store";
import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

type EnhanceParams = {
    exposure: number; // -50..50
    contrast: number; // -50..50
    saturation: number; // -100..100
    warmth: number; // -50..50
    clarity: number; // 0..100 unsharp detail boost
    grain: number; // 0..40 film grain
    vignette: number; // 0..80
};

const DEFAULT_PARAMS: EnhanceParams = {
    exposure: 4,
    contrast: 10,
    saturation: 8,
    warmth: 0,
    clarity: 28,
    grain: 0,
    vignette: 0,
};

function clampByte(v: number) {
    return v < 0 ? 0 : v > 255 ? 255 : v;
}

function applyTextureEnhance(source: HTMLImageElement, target: HTMLCanvasElement, params: EnhanceParams, maxEdge?: number) {
    const scale = maxEdge ? Math.min(1, maxEdge / Math.max(source.naturalWidth, source.naturalHeight)) : 1;
    const width = Math.max(1, Math.round(source.naturalWidth * scale));
    const height = Math.max(1, Math.round(source.naturalHeight * scale));
    target.width = width;
    target.height = height;
    const ctx = target.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    ctx.drawImage(source, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    const orig = params.clarity > 0 ? new Uint8ClampedArray(data) : null;

    const expFactor = Math.pow(2, params.exposure / 50);
    const contrastFactor = (259 * (params.contrast * 2.55 + 255)) / (255 * (259 - params.contrast * 2.55));
    const satFactor = 1 + params.saturation / 100;
    const warmthShift = params.warmth * 0.7;
    const sharpAmount = (params.clarity / 100) * 1.15;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            let r = data[i]!;
            let g = data[i + 1]!;
            let b = data[i + 2]!;

            // Local detail unsharp kernel (3x3 cross)
            if (orig && sharpAmount > 0 && x > 0 && x < width - 1 && y > 0 && y < height - 1) {
                const up = i - width * 4;
                const down = i + width * 4;
                const left = i - 4;
                const right = i + 4;
                const avgR = (orig[up]! + orig[down]! + orig[left]! + orig[right]!) * 0.25;
                const avgG = (orig[up + 1]! + orig[down + 1]! + orig[left + 1]! + orig[right + 1]!) * 0.25;
                const avgB = (orig[up + 2]! + orig[down + 2]! + orig[left + 2]! + orig[right + 2]!) * 0.25;
                r = r + (r - avgR) * sharpAmount;
                g = g + (g - avgG) * sharpAmount;
                b = b + (b - avgB) * sharpAmount;
            }

            // Exposure & warmth
            r = r * expFactor + warmthShift;
            g = g * expFactor;
            b = b * expFactor - warmthShift * 0.85;

            // Contrast
            r = contrastFactor * (r - 128) + 128;
            g = contrastFactor * (g - 128) + 128;
            b = contrastFactor * (b - 128) + 128;

            // Saturation
            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
            r = luma + (r - luma) * satFactor;
            g = luma + (g - luma) * satFactor;
            b = luma + (b - luma) * satFactor;

            // Subtle deterministic film grain
            if (params.grain > 0) {
                const seed = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
                const noise = (seed - Math.floor(seed) - 0.5) * params.grain * 2.2;
                r += noise;
                g += noise;
                b += noise;
            }

            data[i] = clampByte(r);
            data[i + 1] = clampByte(g);
            data[i + 2] = clampByte(b);
        }
    }

    ctx.putImageData(imgData, 0, 0);

    if (params.vignette > 0) {
        const cx = width / 2;
        const cy = height / 2;
        const radius = Math.hypot(cx, cy);
        const grad = ctx.createRadialGradient(cx, cy, radius * 0.35, cx, cy, radius);
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(1, `rgba(0,0,0,${(params.vignette / 100) * 0.78})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
    }
}

export default function TextureEnhanceTool() {
    const [source, setSource] = useState<{ img: HTMLImageElement; url: string; name: string; width: number; height: number } | null>(null);
    const [params, setParams] = useState<EnhanceParams>(DEFAULT_PARAMS);
    const [splitPercent, setSplitPercent] = useState(50);
    const [compareMode, setCompareMode] = useState<"split" | "result">("split");
    const [format, setFormat] = useState<"image/png" | "image/jpeg" | "image/webp">("image/png");
    const previewCanvasRef = useRef<HTMLCanvasElement>(null);

    useConsumeToolHandoff("image-wash", async (file) => {
        const loaded = await loadImageFromFile(file);
        setSource({ ...loaded, name: file.name });
    });

    useEffect(() => {
        return () => {
            if (source?.url) URL.revokeObjectURL(source.url);
        };
    }, [source]);

    useEffect(() => {
        if (!source || !previewCanvasRef.current) return;
        applyTextureEnhance(source.img, previewCanvasRef.current, params, 1400);
    }, [params, source]);

    const handleFiles = async (files: File[]) => {
        const file = files[0];
        if (!file) return;
        const loaded = await loadImageFromFile(file);
        setSource({ ...loaded, name: file.name });
    };

    const updateParam = (key: keyof EnhanceParams, value: number) => {
        setParams((prev) => ({ ...prev, [key]: value }));
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!source) return null;
        const outCanvas = document.createElement("canvas");
        applyTextureEnhance(source.img, outCanvas, params);
        const blob = await canvasToBlob(outCanvas, format, 0.94);
        const ext = format === "image/jpeg" ? "jpg" : format === "image/webp" ? "webp" : "png";
        const base = source.name.replace(/\.[^/.]+$/, "");
        return {
            blob,
            filename: `${base}-enhanced.${ext}`,
            kind: "image",
            width: outCanvas.width,
            height: outCanvas.height,
        };
    }, [format, params, source]);

    const sliders: Array<{ key: keyof EnhanceParams; label: string; min: number; max: number }> = [
        { key: "clarity", label: "纹理清晰度", min: 0, max: 100 },
        { key: "exposure", label: "曝光", min: -50, max: 50 },
        { key: "contrast", label: "对比度", min: -50, max: 50 },
        { key: "saturation", label: "饱和度", min: -100, max: 100 },
        { key: "warmth", label: "色温偏向", min: -50, max: 50 },
        { key: "grain", label: "胶片颗粒", min: 0, max: 40 },
        { key: "vignette", label: "暗角压边", min: 0, max: 80 },
    ];

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>源图片</span>
                    {source ? (
                        <span className="tool-ws-mono">
                            {source.width} × {source.height}
                        </span>
                    ) : null}
                </div>
                <ToolUploadDropzone label={source ? "替换图片" : "上传需要增强质感的图片"} hint="导出时严格保留原始像素尺寸" onFiles={handleFiles} />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>质感预设</span>
                    <Button size="small" type="text" icon={<RotateCcw className="size-3.5" />} onClick={() => setParams(DEFAULT_PARAMS)}>
                        重置
                    </Button>
                </div>
                <div className="tool-ws-choice-grid">
                    <button type="button" className="tool-ws-choice-btn" onClick={() => setParams({ exposure: 6, contrast: 14, saturation: 10, warmth: 4, clarity: 42, grain: 0, vignette: 8 })}>
                        通透锐利
                    </button>
                    <button type="button" className="tool-ws-choice-btn" onClick={() => setParams({ exposure: -4, contrast: 18, saturation: -14, warmth: -10, clarity: 24, grain: 14, vignette: 26 })}>
                        电影冷调
                    </button>
                    <button type="button" className="tool-ws-choice-btn" onClick={() => setParams({ exposure: 5, contrast: 8, saturation: 12, warmth: 16, clarity: 20, grain: 12, vignette: 18 })}>
                        胶片暖意
                    </button>
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>精调参数</span>
                </div>
                {sliders.map((slider) => (
                    <div key={slider.key} className="tool-ws-slider-row">
                        <div className="tool-ws-slider-head">
                            <span>{slider.label}</span>
                            <span className="tool-ws-mono">{params[slider.key]}</span>
                        </div>
                        <input type="range" className="tool-ws-range" min={slider.min} max={slider.max} value={params[slider.key]} onChange={(e) => updateParam(slider.key, Number(e.target.value))} />
                    </div>
                ))}
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>视图与导出格式</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    <button type="button" className={`tool-ws-choice-btn${compareMode === "split" ? " is-active" : ""}`} onClick={() => setCompareMode("split")}>
                        分屏对比
                    </button>
                    <button type="button" className={`tool-ws-choice-btn${compareMode === "result" ? " is-active" : ""}`} onClick={() => setCompareMode("result")}>
                        仅看效果
                    </button>
                </div>
                <div className="tool-ws-choice-grid">
                    {(
                        [
                            { label: "PNG", val: "image/png" },
                            { label: "JPG", val: "image/jpeg" },
                            { label: "WebP", val: "image/webp" },
                        ] as const
                    ).map((opt) => (
                        <button key={opt.val} type="button" className={`tool-ws-choice-btn${format === opt.val ? " is-active" : ""}`} onClick={() => setFormat(opt.val)}>
                            {opt.label}
                        </button>
                    ))}
                </div>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas" style={{ padding: 20 }}>
            {!source ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone label="拖入一张图片开始质感增强" hint="实时调整色调、清晰度、颗粒与暗角，保留原图尺寸导出" onFiles={handleFiles} />
                </div>
            ) : (
                <div style={{ position: "relative", maxWidth: "100%", maxHeight: "100%", display: "inline-flex", userSelect: "none" }}>
                    <canvas ref={previewCanvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain", display: "block", borderRadius: 8 }} />
                    {compareMode === "split" ? (
                        <>
                            <img
                                src={source.url}
                                alt="原图"
                                style={{
                                    position: "absolute",
                                    inset: 0,
                                    width: "100%",
                                    height: "100%",
                                    objectFit: "contain",
                                    clipPath: `inset(0 ${100 - splitPercent}% 0 0)`,
                                    borderRadius: 8,
                                    pointerEvents: "none",
                                }}
                            />
                            <div
                                style={{
                                    position: "absolute",
                                    top: 0,
                                    bottom: 0,
                                    left: `${splitPercent}%`,
                                    width: 2,
                                    background: "#ffffff",
                                    boxShadow: "0 0 8px rgba(0,0,0,0.45)",
                                    pointerEvents: "none",
                                }}
                            />
                            <input
                                type="range"
                                min={0}
                                max={100}
                                value={splitPercent}
                                aria-label="原图与增强分屏比例"
                                onChange={(e) => setSplitPercent(Number(e.target.value))}
                                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "ew-resize" }}
                            />
                        </>
                    ) : null}
                </div>
            )}
        </div>
    );

    return <ToolWorkspaceShell title="质感增强" description="调整色调与细节质感，保留原尺寸导出。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!source} />;
}
