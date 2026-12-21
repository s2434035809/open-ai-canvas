import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

type TileMode = "grid" | "half-drop-x" | "half-drop-y" | "mirror";

function drawTiledCanvas(source: HTMLImageElement, canvas: HTMLCanvasElement, options: { cols: number; rows: number; mode: TileMode; gap: number; bgColor: string; maxWidth?: number }) {
    const { cols, rows, mode, gap, bgColor, maxWidth } = options;
    const baseW = source.naturalWidth;
    const baseH = source.naturalHeight;
    const rawW = baseW * cols + gap * Math.max(0, cols - 1);
    const rawH = baseH * rows + gap * Math.max(0, rows - 1);
    const scale = maxWidth ? Math.min(1, maxWidth / Math.max(rawW, rawH)) : Math.min(1, 4096 / Math.max(rawW, rawH));

    canvas.width = Math.max(1, Math.round(rawW * scale));
    canvas.height = Math.max(1, Math.round(rawH * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const tileW = baseW * scale;
    const tileH = baseH * scale;
    const scaledGap = gap * scale;

    for (let r = -1; r <= rows; r++) {
        for (let c = -1; c <= cols; c++) {
            let x = c * (tileW + scaledGap);
            let y = r * (tileH + scaledGap);
            if (mode === "half-drop-x" && Math.abs(r) % 2 === 1) {
                x += (tileW + scaledGap) * 0.5;
            }
            if (mode === "half-drop-y" && Math.abs(c) % 2 === 1) {
                y += (tileH + scaledGap) * 0.5;
            }
            if (x > canvas.width || y > canvas.height || x + tileW < 0 || y + tileH < 0) continue;

            ctx.save();
            if (mode === "mirror") {
                const flipX = Math.abs(c) % 2 === 1;
                const flipY = Math.abs(r) % 2 === 1;
                ctx.translate(x + (flipX ? tileW : 0), y + (flipY ? tileH : 0));
                ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
                ctx.drawImage(source, 0, 0, tileW, tileH);
            } else {
                ctx.drawImage(source, x, y, tileW, tileH);
            }
            ctx.restore();
        }
    }
}

export default function ImageTileTool() {
    const [source, setSource] = useState<{ img: HTMLImageElement; url: string; name: string; width: number; height: number } | null>(null);
    const [cols, setCols] = useState(3);
    const [rows, setRows] = useState(3);
    const [mode, setMode] = useState<TileMode>("grid");
    const [gap, setGap] = useState(0);
    const [bgColor, setBgColor] = useState("#ffffff");
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        return () => {
            if (source?.url) URL.revokeObjectURL(source.url);
        };
    }, [source]);

    useEffect(() => {
        if (!source || !canvasRef.current) return;
        drawTiledCanvas(source.img, canvasRef.current, { cols, rows, mode, gap, bgColor, maxWidth: 1400 });
    }, [bgColor, cols, gap, mode, rows, source]);

    const handleFiles = async (files: File[]) => {
        const file = files[0];
        if (!file) return;
        const loaded = await loadImageFromFile(file);
        setSource({ ...loaded, name: file.name });
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!source) return null;
        const outCanvas = document.createElement("canvas");
        drawTiledCanvas(source.img, outCanvas, { cols, rows, mode, gap, bgColor });
        const blob = await canvasToBlob(outCanvas, "image/png");
        const base = source.name.replace(/\.[^/.]+$/, "");
        return {
            blob,
            filename: `${base}-tile-${cols}x${rows}.png`,
            kind: "image",
            width: outCanvas.width,
            height: outCanvas.height,
        };
    }, [bgColor, cols, gap, mode, rows, source]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>平铺素材</span>
                    {source ? (
                        <span className="tool-ws-mono">
                            {source.width} × {source.height}
                        </span>
                    ) : null}
                </div>
                <ToolUploadDropzone label={source ? "更换平铺图案" : "上传单张图案或纹理"} hint="导出按原图像素倍增（最大 4096px 保护）" onFiles={handleFiles} />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>排列模式</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    {(
                        [
                            { id: "grid", label: "标准网格" },
                            { id: "half-drop-x", label: "横向错位" },
                            { id: "half-drop-y", label: "纵向错位" },
                            { id: "mirror", label: "镜像无缝" },
                        ] as const
                    ).map((item) => (
                        <button key={item.id} type="button" className={`tool-ws-choice-btn${mode === item.id ? " is-active" : ""}`} onClick={() => setMode(item.id)}>
                            {item.label}
                        </button>
                    ))}
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>重复行列与间距</span>
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>横向列数</span>
                        <span className="tool-ws-mono">{cols}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={1} max={8} value={cols} onChange={(e) => setCols(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>纵向行数</span>
                        <span className="tool-ws-mono">{rows}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={1} max={8} value={rows} onChange={(e) => setRows(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>图案间距 (px)</span>
                        <span className="tool-ws-mono">{gap}px</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0} max={80} value={gap} onChange={(e) => setGap(Number(e.target.value))} />
                </div>
                <div className="tool-ws-row">
                    <span className="tool-ws-section-hint">缝隙背景色</span>
                    <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} style={{ width: 32, height: 24, border: "none", background: "transparent", cursor: "pointer" }} />
                </div>
            </div>

            {source ? (
                <div className="tool-ws-metric-grid">
                    <div className="tool-ws-metric">
                        <span className="tool-ws-metric-label">输出宽度</span>
                        <span className="tool-ws-metric-val">{Math.min(4096, source.width * cols + gap * (cols - 1))} px</span>
                    </div>
                    <div className="tool-ws-metric">
                        <span className="tool-ws-metric-label">输出高度</span>
                        <span className="tool-ws-metric-val">{Math.min(4096, source.height * rows + gap * (rows - 1))} px</span>
                    </div>
                </div>
            ) : null}
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            {!source ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone label="拖入纹理图预览重复平铺" hint="支持标准、错位、镜像平铺，按原图像素导出" onFiles={handleFiles} />
                </div>
            ) : (
                <canvas ref={canvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain", borderRadius: 8 }} />
            )}
        </div>
    );

    return <ToolWorkspaceShell title="图片平铺" description="预览重复纹理，按原图像素导出当前构图。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!source} />;
}
