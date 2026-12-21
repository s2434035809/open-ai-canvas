import { useCallback, useEffect, useRef, useState } from "react";

import { useConsumeToolHandoff } from "../tool-handoff-store";
import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

function hexToRgb(hex: string): [number, number, number] {
    const clean = hex.replace("#", "");
    return [parseInt(clean.slice(0, 2), 16) || 0, parseInt(clean.slice(2, 4), 16) || 0, parseInt(clean.slice(4, 6), 16) || 0];
}

function chromaKeyImage(img: HTMLImageElement, target: HTMLCanvasElement, keyHex: string, tolerance: number, feather: number) {
    target.width = img.naturalWidth;
    target.height = img.naturalHeight;
    const ctx = target.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const id = ctx.getImageData(0, 0, target.width, target.height);
    const d = id.data;
    const [kr, kg, kb] = hexToRgb(keyHex);
    const maxDist = Math.max(1, tolerance * 3.8);
    const softEdge = Math.max(1, feather * 3.2);

    for (let i = 0; i < d.length; i += 4) {
        const dist = Math.hypot(d[i]! - kr, d[i + 1]! - kg, d[i + 2]! - kb);
        if (dist <= maxDist) {
            d[i + 3] = 0;
        } else if (dist < maxDist + softEdge) {
            const factor = (dist - maxDist) / softEdge;
            d[i + 3] = Math.round(d[i + 3]! * factor);
        }
    }
    ctx.putImageData(id, 0, 0);
}

export default function ImageMatteTool() {
    const [source, setSource] = useState<{ img: HTMLImageElement; url: string; name: string } | null>(null);
    const [keyColor, setKeyColor] = useState("#ffffff");
    const [tolerance, setTolerance] = useState(18);
    const [feather, setFeather] = useState(10);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useConsumeToolHandoff("image-matte", async (file) => {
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
        chromaKeyImage(source.img, canvasRef.current, keyColor, tolerance, feather);
    }, [feather, keyColor, source, tolerance]);

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!canvasRef.current || !source) return null;
        const blob = await canvasToBlob(canvasRef.current, "image/png");
        return {
            blob,
            filename: `${source.name.replace(/\.[^/.]+$/, "")}-cutout.png`,
            kind: "image",
            width: canvasRef.current.width,
            height: canvasRef.current.height,
        };
    }, [source]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone
                    label={source ? `原图：${source.name}` : "上传纯白底 / 绿幕 / 蓝幕 / 黑底素材"}
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setSource({ img: loaded.img, url: loaded.url, name: files[0].name });
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>扣除背景色预设</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
                    {[
                        { label: "纯白底", hex: "#ffffff" },
                        { label: "绿幕", hex: "#00ff00" },
                        { label: "蓝幕", hex: "#0000ff" },
                        { label: "纯黑底", hex: "#000000" },
                    ].map((c) => (
                        <button key={c.hex} type="button" className={`tool-ws-choice-btn${keyColor === c.hex ? " is-active" : ""}`} onClick={() => setKeyColor(c.hex)}>
                            {c.label}
                        </button>
                    ))}
                </div>
                <div className="tool-ws-row" style={{ marginTop: 8 }}>
                    <span className="tool-ws-section-hint">自定义目标色</span>
                    <input type="color" value={keyColor} onChange={(e) => setKeyColor(e.target.value)} style={{ width: 32, height: 24, border: "none", background: "transparent", cursor: "pointer" }} />
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>颜色容差</span>
                        <span className="tool-ws-mono">{tolerance}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={1} max={60} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>边缘柔和羽化</span>
                        <span className="tool-ws-mono">{feather}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0} max={40} value={feather} onChange={(e) => setFeather(Number(e.target.value))} />
                </div>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            {!source ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone
                        label="拖入绿幕、白底或黑底游戏素材本地去背"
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

    return <ToolWorkspaceShell title="抠图去背" description="色幕、纯白底与黑底本地快速去背修边，导出透明 PNG。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!source} exportLabel="导出透明 PNG" />;
}
