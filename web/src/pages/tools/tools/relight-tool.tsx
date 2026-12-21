import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

function hexToRgb01(hex: string): [number, number, number] {
    const clean = hex.replace("#", "");
    return [(parseInt(clean.slice(0, 2), 16) || 0) / 255, (parseInt(clean.slice(2, 4), 16) || 0) / 255, (parseInt(clean.slice(4, 6), 16) || 0) / 255];
}

function clampByte(v: number) {
    return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * 基于表面亮度梯度法线估算的实时 2.5D 虚拟双光源重打光。
 */
function renderRelight(img: HTMLImageElement, canvas: HTMLCanvasElement, opts: { lightX: number; lightY: number; intensity: number; ambient: number; keyColor: string; rimColor: string; relief: number; maxDim?: number }) {
    const scale = opts.maxDim ? Math.min(1, opts.maxDim / Math.max(img.naturalWidth, img.naturalHeight)) : 1;
    const w = Math.max(2, Math.round(img.naturalWidth * scale));
    const h = Math.max(2, Math.round(img.naturalHeight * scale));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    ctx.drawImage(img, 0, 0, w, h);
    const src = ctx.getImageData(0, 0, w, h);
    const d = src.data;

    const lum = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
        const p = i * 4;
        lum[i] = (0.299 * d[p]! + 0.587 * d[p + 1]! + 0.114 * d[p + 2]!) / 255;
    }

    const [kr, kg, kb] = hexToRgb01(opts.keyColor);
    const [rr, rg, rb] = hexToRgb01(opts.rimColor);

    for (let y = 0; y < h; y++) {
        const ny = y / h;
        for (let x = 0; x < w; x++) {
            const nx = x / w;
            const xm = x > 0 ? x - 1 : 0;
            const xp = x < w - 1 ? x + 1 : w - 1;
            const ym = y > 0 ? y - 1 : 0;
            const yp = y < h - 1 ? y + 1 : h - 1;

            const dx = (lum[y * w + xp]! - lum[y * w + xm]!) * opts.relief;
            const dy = (lum[yp * w + x]! - lum[ym * w + x]!) * opts.relief;
            const nLen = Math.hypot(-dx, -dy, 1) || 1;
            const normX = -dx / nLen;
            const normY = -dy / nLen;
            const normZ = 1 / nLen;

            // Key light vector from pointer position
            const lx = opts.lightX - nx;
            const ly = opts.lightY - ny;
            const lz = 0.42;
            const dist = Math.hypot(lx, ly, lz) || 1;
            const atten = 1 / (1 + dist * dist * 1.4);
            const ndl = Math.max(0, (normX * lx + normY * ly + normZ * lz) / dist);
            const keyContrib = ndl * atten * opts.intensity * 1.85;

            // Opposite rim light
            const rx = 1 - opts.lightX - nx;
            const ry = 1 - opts.lightY - ny;
            const rDist = Math.hypot(rx, ry, 0.55) || 1;
            const rimNdl = Math.max(0, (normX * rx + normY * ry + normZ * 0.55) / rDist);
            const rimContrib = rimNdl * 0.45 * opts.intensity;

            const p = (y * w + x) * 4;
            d[p] = clampByte(d[p]! * (opts.ambient + keyContrib * kr + rimContrib * rr));
            d[p + 1] = clampByte(d[p + 1]! * (opts.ambient + keyContrib * kg + rimContrib * rg));
            d[p + 2] = clampByte(d[p + 2]! * (opts.ambient + keyContrib * kb + rimContrib * rb));
        }
    }

    ctx.putImageData(src, 0, 0);
}

export default function RelightTool() {
    const [source, setSource] = useState<{ img: HTMLImageElement; url: string; name: string } | null>(null);
    const [lightX, setLightX] = useState(0.28);
    const [lightY, setLightY] = useState(0.28);
    const [intensity, setIntensity] = useState(1.25);
    const [ambient, setAmbient] = useState(0.55);
    const [relief, setRelief] = useState(4.5);
    const [keyColor, setKeyColor] = useState("#ffd7a8");
    const [rimColor, setRimColor] = useState("#60a5fa");
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        return () => {
            if (source?.url) URL.revokeObjectURL(source.url);
        };
    }, [source]);

    useEffect(() => {
        if (!source || !canvasRef.current) return;
        renderRelight(source.img, canvasRef.current, { lightX, lightY, intensity, ambient, keyColor, rimColor, relief, maxDim: 1200 });
    }, [ambient, intensity, keyColor, lightX, lightY, relief, rimColor, source]);

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!source) return null;
        const out = document.createElement("canvas");
        renderRelight(source.img, out, { lightX, lightY, intensity, ambient, keyColor, rimColor, relief });
        const blob = await canvasToBlob(out, "image/png");
        return {
            blob,
            filename: `${source.name.replace(/\.[^/.]+$/, "")}-relit.png`,
            kind: "image",
            width: out.width,
            height: out.height,
        };
    }, [ambient, intensity, keyColor, lightX, lightY, relief, rimColor, source]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone
                    label={source ? `源图：${source.name}` : "上传图片重置光照与氛围"}
                    hint="在右侧画面上直接点击或拖动即可移动主光源位置"
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setSource({ img: loaded.img, url: loaded.url, name: files[0].name });
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>灯光氛围预设</span>
                </div>
                <div className="tool-ws-choice-grid">
                    <button
                        type="button"
                        className="tool-ws-choice-btn"
                        onClick={() => {
                            setKeyColor("#ffd7a8");
                            setRimColor("#60a5fa");
                            setAmbient(0.5);
                            setIntensity(1.3);
                        }}
                    >
                        青橙电影光
                    </button>
                    <button
                        type="button"
                        className="tool-ws-choice-btn"
                        onClick={() => {
                            setKeyColor("#f472b6");
                            setRimColor("#22d3ee");
                            setAmbient(0.38);
                            setIntensity(1.55);
                        }}
                    >
                        霓虹赛博
                    </button>
                    <button
                        type="button"
                        className="tool-ws-choice-btn"
                        onClick={() => {
                            setKeyColor("#fffbeb");
                            setRimColor("#cbd5e1");
                            setAmbient(0.68);
                            setIntensity(1.0);
                        }}
                    >
                        柔光影棚
                    </button>
                </div>
            </div>

            <div className="tool-ws-section">
                <div style={{ display: "flex", gap: 16 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                        <span>主光色</span>
                        <input type="color" value={keyColor} onChange={(e) => setKeyColor(e.target.value)} style={{ width: 32, height: 24, border: "none", background: "transparent", cursor: "pointer" }} />
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                        <span>轮廓光</span>
                        <input type="color" value={rimColor} onChange={(e) => setRimColor(e.target.value)} style={{ width: 32, height: 24, border: "none", background: "transparent", cursor: "pointer" }} />
                    </label>
                </div>

                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>主光强度</span>
                        <span className="tool-ws-mono">{Math.round(intensity * 100)}%</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0.2} max={2.4} step={0.05} value={intensity} onChange={(e) => setIntensity(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>环境基础亮度</span>
                        <span className="tool-ws-mono">{Math.round(ambient * 100)}%</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0.15} max={1.0} step={0.05} value={ambient} onChange={(e) => setAmbient(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>表面立体浮雕响应</span>
                        <span className="tool-ws-mono">{relief.toFixed(1)}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={1} max={10} step={0.5} value={relief} onChange={(e) => setRelief(Number(e.target.value))} />
                </div>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas" style={{ padding: 20 }}>
            {!source ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone
                        label="拖入图片实时重塑光影与双色布光"
                        hint="拖拽光源控制点实时预览主光与轮廓光方向"
                        onFiles={async (files) => {
                            if (!files[0]) return;
                            const loaded = await loadImageFromFile(files[0]);
                            setSource({ img: loaded.img, url: loaded.url, name: files[0].name });
                        }}
                    />
                </div>
            ) : (
                <div
                    style={{ position: "relative", display: "inline-flex", cursor: "crosshair", userSelect: "none" }}
                    onPointerDown={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setLightX(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
                        setLightY(Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)));
                    }}
                    onPointerMove={(e) => {
                        if (e.buttons !== 1) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        setLightX(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
                        setLightY(Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)));
                    }}
                >
                    <canvas ref={canvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain", borderRadius: 8 }} />
                    <div
                        style={{
                            position: "absolute",
                            left: `${lightX * 100}%`,
                            top: `${lightY * 100}%`,
                            width: 22,
                            height: 22,
                            transform: "translate(-50%, -50%)",
                            borderRadius: "50%",
                            background: keyColor,
                            border: "2px solid #ffffff",
                            boxShadow: "0 0 14px rgba(0,0,0,0.55)",
                            pointerEvents: "none",
                        }}
                    />
                </div>
            )}
        </div>
    );

    return <ToolWorkspaceShell title="光照重置" description="交互式虚拟双光源重打光，实时重塑画面光照方向与色彩氛围。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!source} />;
}
