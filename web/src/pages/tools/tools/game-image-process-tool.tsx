import { useCallback, useEffect, useRef, useState } from "react";

import { useConsumeToolHandoff } from "../tool-handoff-store";
import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

function processGameSprite(img: HTMLImageElement, target: HTMLCanvasElement, opts: { autoTrim: boolean; pad: number; outlinePx: number; outlineColor: string; targetSize: number }) {
    const tmp = document.createElement("canvas");
    tmp.width = img.naturalWidth;
    tmp.height = img.naturalHeight;
    const tctx = tmp.getContext("2d", { willReadFrequently: true });
    if (!tctx) return;
    tctx.drawImage(img, 0, 0);

    let minX = 0;
    let minY = 0;
    let maxX = tmp.width - 1;
    let maxY = tmp.height - 1;

    if (opts.autoTrim) {
        const d = tctx.getImageData(0, 0, tmp.width, tmp.height).data;
        minX = tmp.width;
        minY = tmp.height;
        maxX = 0;
        maxY = 0;
        for (let y = 0; y < tmp.height; y++) {
            for (let x = 0; x < tmp.width; x++) {
                if (d[(y * tmp.width + x) * 4 + 3]! > 10) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
        if (minX > maxX || minY > maxY) {
            minX = 0;
            minY = 0;
            maxX = tmp.width - 1;
            maxY = tmp.height - 1;
        }
    }

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    const margin = opts.pad + opts.outlinePx;
    const baseW = cropW + margin * 2;
    const baseH = cropH + margin * 2;
    const finalW = opts.targetSize > 0 ? opts.targetSize : baseW;
    const finalH = opts.targetSize > 0 ? opts.targetSize : baseH;
    const scale = opts.targetSize > 0 ? Math.min((finalW - margin * 2) / cropW, (finalH - margin * 2) / cropH) : 1;
    const dw = Math.round(cropW * scale);
    const dh = Math.round(cropH * scale);
    const dx = Math.round((finalW - dw) / 2);
    const dy = Math.round((finalH - dh) / 2);

    target.width = finalW;
    target.height = finalH;
    const ctx = target.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, finalW, finalH);

    if (opts.outlinePx > 0) {
        const mask = document.createElement("canvas");
        mask.width = finalW;
        mask.height = finalH;
        const mctx = mask.getContext("2d");
        if (mctx) {
            const steps = 16;
            for (let i = 0; i < steps; i++) {
                const a = (i / steps) * Math.PI * 2;
                mctx.drawImage(tmp, minX, minY, cropW, cropH, dx + Math.cos(a) * opts.outlinePx, dy + Math.sin(a) * opts.outlinePx, dw, dh);
            }
            mctx.globalCompositeOperation = "source-in";
            mctx.fillStyle = opts.outlineColor;
            mctx.fillRect(0, 0, finalW, finalH);
            ctx.drawImage(mask, 0, 0);
        }
    }

    ctx.drawImage(tmp, minX, minY, cropW, cropH, dx, dy, dw, dh);
}

export default function GameImageProcessTool() {
    const [source, setSource] = useState<{ img: HTMLImageElement; url: string; name: string } | null>(null);
    const [autoTrim, setAutoTrim] = useState(true);
    const [pad, setPad] = useState(8);
    const [outlinePx, setOutlinePx] = useState(2);
    const [outlineColor, setOutlineColor] = useState("#18181b");
    const [targetSize, setTargetSize] = useState(0);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useConsumeToolHandoff("image-process", async (file) => {
        const loaded = await loadImageFromFile(file);
        setSource({ img: loaded.img, url: loaded.url, name: file.name });
    });

    useEffect(() => {
        return () => {
            if (source?.url) URL.revokeObjectURL(source.url);
        };
    }, [source]);

    useEffect(() => {
        if (!source || !canvasRef.current) return;
        processGameSprite(source.img, canvasRef.current, { autoTrim, pad, outlinePx, outlineColor, targetSize });
    }, [autoTrim, outlineColor, outlinePx, pad, source, targetSize]);

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!canvasRef.current || !source) return null;
        const blob = await canvasToBlob(canvasRef.current, "image/png");
        return {
            blob,
            filename: `${source.name.replace(/\.[^/.]+$/, "")}-clean.png`,
            kind: "image",
            width: canvasRef.current.width,
            height: canvasRef.current.height,
        };
    }, [source]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone
                    label={source ? `已加载：${source.name}` : "上传游戏透明图/道具/图标"}
                    hint="自动裁去多余透明边距、统一 2 次幂画布并添加描边"
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setSource({ img: loaded.img, url: loaded.url, name: files[0].name });
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, cursor: "pointer" }}>
                    <input type="checkbox" checked={autoTrim} onChange={(e) => setAutoTrim(e.target.checked)} />
                    <span>自动裁切透明空白边缘 (Trim)</span>
                </label>

                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>安全内边距</span>
                        <span className="tool-ws-mono">{pad}px</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0} max={64} value={pad} onChange={(e) => setPad(Number(e.target.value))} />
                </div>

                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>外描边像素</span>
                        <span className="tool-ws-mono">{outlinePx}px</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0} max={12} value={outlinePx} onChange={(e) => setOutlinePx(Number(e.target.value))} />
                </div>

                <div className="tool-ws-row">
                    <span className="tool-ws-section-hint">描边颜色</span>
                    <input type="color" value={outlineColor} onChange={(e) => setOutlineColor(e.target.value)} style={{ width: 32, height: 24, border: "none", background: "transparent", cursor: "pointer" }} />
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>统一画布规格 (POT)</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    {[
                        { label: "紧贴原尺寸", val: 0 },
                        { label: "256×256", val: 256 },
                        { label: "512×512", val: 512 },
                        { label: "1024×1024", val: 1024 },
                    ].map((s) => (
                        <button key={s.val} type="button" className={`tool-ws-choice-btn${targetSize === s.val ? " is-active" : ""}`} onClick={() => setTargetSize(s.val)}>
                            {s.label}
                        </button>
                    ))}
                </div>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            {!source ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone
                        label="拖入游戏精灵图一键裁边、描边与居中对齐"
                        onFiles={async (files) => {
                            if (!files[0]) return;
                            const loaded = await loadImageFromFile(files[0]);
                            setSource({ img: loaded.img, url: loaded.url, name: files[0].name });
                        }}
                    />
                </div>
            ) : (
                <canvas ref={canvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain" }} />
            )}
        </div>
    );

    return <ToolWorkspaceShell title="一键与精细处理" description="自动去透明边、居中对齐、统一画布尺寸与外描边，导出标准游戏 PNG。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!source} />;
}
