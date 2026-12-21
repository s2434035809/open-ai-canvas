import { Button } from "antd";
import { RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

export default function StickerBrushTool() {
    const [stamp, setStamp] = useState<{ img: HTMLImageElement; url: string; name: string } | null>(null);
    const [brushSize, setBrushSize] = useState(96);
    const [spacing, setSpacing] = useState(55);
    const [jitterRot, setJitterRot] = useState(25);
    const [whiteBorder, setWhiteBorder] = useState(true);
    const [bgColor, setBgColor] = useState("#f8fafc");
    const [transparentBg, setTransparentBg] = useState(false);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const paintingRef = useRef(false);
    const lastPosRef = useRef<{ x: number; y: number } | null>(null);

    const resetCanvas = useCallback(() => {
        const c = canvasRef.current;
        if (!c) return;
        c.width = 1200;
        c.height = 800;
        const ctx = c.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        if (!transparentBg) {
            ctx.fillStyle = bgColor;
            ctx.fillRect(0, 0, c.width, c.height);
        }
    }, [bgColor, transparentBg]);

    useEffect(() => {
        resetCanvas();
    }, [resetCanvas]);

    useEffect(() => {
        return () => {
            if (stamp?.url) URL.revokeObjectURL(stamp.url);
        };
    }, [stamp]);

    const placeStampAt = (x: number, y: number) => {
        const c = canvasRef.current;
        if (!c || !stamp) return;
        const ctx = c.getContext("2d");
        if (!ctx) return;
        const aspect = stamp.img.naturalWidth / Math.max(1, stamp.img.naturalHeight);
        const scaleJitter = 0.85 + Math.random() * 0.3;
        const drawW = brushSize * scaleJitter;
        const drawH = drawW / aspect;
        const rot = ((Math.random() * 2 - 1) * jitterRot * Math.PI) / 180;

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        if (whiteBorder) {
            ctx.shadowColor = "rgba(0,0,0,0.18)";
            ctx.shadowBlur = 10;
            ctx.shadowOffsetY = 4;
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.roundRect(-drawW / 2 - 6, -drawH / 2 - 6, drawW + 12, drawH + 12, 10);
            ctx.fill();
            ctx.shadowColor = "transparent";
        }
        ctx.drawImage(stamp.img, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
    };

    const handlePointer = (e: React.PointerEvent<HTMLCanvasElement>, force = false) => {
        const c = canvasRef.current;
        if (!c || !stamp) return;
        const rect = c.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * c.width;
        const y = ((e.clientY - rect.top) / rect.height) * c.height;
        const last = lastPosRef.current;
        if (!force && last && Math.hypot(x - last.x, y - last.y) < spacing) return;
        lastPosRef.current = { x, y };
        placeStampAt(x, y);
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!canvasRef.current) return null;
        const blob = await canvasToBlob(canvasRef.current, "image/png");
        return { blob, filename: "sticker-brush-art.png", kind: "image", width: canvasRef.current.width, height: canvasRef.current.height };
    }, []);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone
                    label={stamp ? `笔刷素材：${stamp.name}` : "上传任意图片作为贴纸笔刷"}
                    hint="上传后在右侧画布拖拽鼠标即可沿路径绘制拼贴"
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setStamp({ img: loaded.img, url: loaded.url, name: files[0].name });
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>笔刷参数</span>
                    <Button size="small" type="text" icon={<RotateCcw className="size-3.5" />} onClick={resetCanvas}>
                        清空画布
                    </Button>
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>贴图大小</span>
                        <span className="tool-ws-mono">{brushSize}px</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={32} max={260} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>散布间距</span>
                        <span className="tool-ws-mono">{spacing}px</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={16} max={180} value={spacing} onChange={(e) => setSpacing(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>随机旋转角</span>
                        <span className="tool-ws-mono">±{jitterRot}°</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0} max={180} value={jitterRot} onChange={(e) => setJitterRot(Number(e.target.value))} />
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, cursor: "pointer" }}>
                    <input type="checkbox" checked={whiteBorder} onChange={(e) => setWhiteBorder(e.target.checked)} />
                    <span>自动加手撕贴纸白边与阴影</span>
                </label>
                <div className="tool-ws-row">
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" }}>
                        <input type="checkbox" checked={transparentBg} onChange={(e) => setTransparentBg(e.target.checked)} />
                        <span>透明画布</span>
                    </label>
                    <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} disabled={transparentBg} style={{ width: 28, height: 22, border: "none", background: "transparent", cursor: "pointer" }} />
                </div>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            <canvas
                ref={canvasRef}
                style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain", borderRadius: 10, cursor: stamp ? "crosshair" : "default", touchAction: "none" }}
                onPointerDown={(e) => {
                    paintingRef.current = true;
                    handlePointer(e, true);
                }}
                onPointerMove={(e) => {
                    if (paintingRef.current) handlePointer(e);
                }}
                onPointerUp={() => {
                    paintingRef.current = false;
                    lastPosRef.current = null;
                }}
                onPointerLeave={() => {
                    paintingRef.current = false;
                    lastPosRef.current = null;
                }}
            />
        </div>
    );

    return <ToolWorkspaceShell title="贴图笔刷" description="把任意素材做成贴纸笔刷，带白边与旋转散布自由拼贴绘制。" panel={panel} stage={stage} getExportPayload={getExportPayload} />;
}
