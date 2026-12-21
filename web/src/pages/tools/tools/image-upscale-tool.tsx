import { useCallback, useEffect, useRef, useState } from "react";

import { useConsumeToolHandoff } from "../tool-handoff-store";
import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

function clamp(v: number) {
    return v < 0 ? 0 : v > 255 ? 255 : v;
}

/**
 * 分阶双三次高画质放大 + 局部边缘锐化重建（纯浏览器本地执行，不依赖外部模型）。
 */
function upscaleImageLocally(img: HTMLImageElement, target: HTMLCanvasElement, factor: 2 | 3 | 4, sharpen: number) {
    const outW = Math.min(4096, Math.round(img.naturalWidth * factor));
    const outH = Math.min(4096, Math.round(img.naturalHeight * factor));

    // Progressive stepping (<= 1.6x per pass) yields noticeably crisper edges than single-pass scaling
    let currCanvas = document.createElement("canvas");
    currCanvas.width = img.naturalWidth;
    currCanvas.height = img.naturalHeight;
    const initCtx = currCanvas.getContext("2d");
    if (!initCtx) return;
    initCtx.drawImage(img, 0, 0);

    let cw = currCanvas.width;
    let ch = currCanvas.height;
    while (cw < outW || ch < outH) {
        const nextW = Math.min(outW, Math.round(cw * 1.5));
        const nextH = Math.min(outH, Math.round(ch * 1.5));
        const step = document.createElement("canvas");
        step.width = nextW;
        step.height = nextH;
        const sctx = step.getContext("2d");
        if (!sctx) break;
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = "high";
        sctx.drawImage(currCanvas, 0, 0, nextW, nextH);
        currCanvas = step;
        cw = nextW;
        ch = nextH;
    }

    target.width = outW;
    target.height = outH;
    const ctx = target.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(currCanvas, 0, 0, outW, outH);

    if (sharpen > 0) {
        const id = ctx.getImageData(0, 0, outW, outH);
        const d = id.data;
        const orig = new Uint8ClampedArray(d);
        const amt = (sharpen / 100) * 1.1;
        for (let y = 1; y < outH - 1; y++) {
            for (let x = 1; x < outW - 1; x++) {
                const i = (y * outW + x) * 4;
                const up = i - outW * 4;
                const dn = i + outW * 4;
                const lf = i - 4;
                const rt = i + 4;
                for (let c = 0; c < 3; c++) {
                    const blur = (orig[up + c]! + orig[dn + c]! + orig[lf + c]! + orig[rt + c]!) * 0.25;
                    d[i + c] = clamp(orig[i + c]! + (orig[i + c]! - blur) * amt);
                }
            }
        }
        ctx.putImageData(id, 0, 0);
    }
}

export default function ImageUpscaleTool() {
    const [source, setSource] = useState<{ img: HTMLImageElement; url: string; name: string; width: number; height: number } | null>(null);
    const [factor, setFactor] = useState<2 | 3 | 4>(2);
    const [sharpen, setSharpen] = useState(38);
    const [splitPct, setSplitPct] = useState(50);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useConsumeToolHandoff("image-upscale", async (file) => {
        const loaded = await loadImageFromFile(file);
        setSource({ ...loaded, name: file.name });
    });

    useEffect(() => {
        return () => {
            if (source?.url) URL.revokeObjectURL(source.url);
        };
    }, [source]);

    useEffect(() => {
        if (!source || !canvasRef.current) return;
        upscaleImageLocally(source.img, canvasRef.current, factor, sharpen);
    }, [factor, sharpen, source]);

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!canvasRef.current || !source) return null;
        const blob = await canvasToBlob(canvasRef.current, "image/png");
        return {
            blob,
            filename: `${source.name.replace(/\.[^/.]+$/, "")}-${factor}x.png`,
            kind: "image",
            width: canvasRef.current.width,
            height: canvasRef.current.height,
        };
    }, [factor, source]);

    const outW = source ? Math.min(4096, source.width * factor) : 0;
    const outH = source ? Math.min(4096, source.height * factor) : 0;

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone
                    label={source ? `原图：${source.name}` : "上传需要放大的图片"}
                    hint="分阶插值放大并补充边缘纹理（最高 4096px 保护）"
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setSource({ ...loaded, name: files[0].name });
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>放大倍率</span>
                </div>
                <div className="tool-ws-choice-grid">
                    {([2, 3, 4] as const).map((f) => (
                        <button key={f} type="button" className={`tool-ws-choice-btn${factor === f ? " is-active" : ""}`} onClick={() => setFactor(f)}>
                            {f}× 放大
                        </button>
                    ))}
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>边缘纹理锐化</span>
                        <span className="tool-ws-mono">{sharpen}%</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0} max={100} value={sharpen} onChange={(e) => setSharpen(Number(e.target.value))} />
                </div>
            </div>

            {source ? (
                <div className="tool-ws-metric-grid">
                    <div className="tool-ws-metric">
                        <span className="tool-ws-metric-label">原始分辨率</span>
                        <span className="tool-ws-metric-val">
                            {source.width}×{source.height}
                        </span>
                    </div>
                    <div className="tool-ws-metric">
                        <span className="tool-ws-metric-label">放大后分辨率</span>
                        <span className="tool-ws-metric-val">
                            {outW}×{outH}
                        </span>
                    </div>
                </div>
            ) : null}
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas" style={{ padding: 20 }}>
            {!source ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone
                        label="拖入图片进行本地超清放大"
                        hint="支持 2× / 3× / 4× 分阶插值与局部边缘细节重建"
                        onFiles={async (files) => {
                            if (!files[0]) return;
                            const loaded = await loadImageFromFile(files[0]);
                            setSource({ ...loaded, name: files[0].name });
                        }}
                    />
                </div>
            ) : (
                <div style={{ position: "relative", display: "inline-flex", maxWidth: "100%", maxHeight: "100%", userSelect: "none" }}>
                    <canvas ref={canvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain", borderRadius: 8 }} />
                    <img
                        src={source.url}
                        alt="原图"
                        style={{
                            position: "absolute",
                            inset: 0,
                            width: "100%",
                            height: "100%",
                            objectFit: "contain",
                            clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
                            borderRadius: 8,
                            pointerEvents: "none",
                        }}
                    />
                    <div style={{ position: "absolute", top: 0, bottom: 0, left: `${splitPct}%`, width: 2, background: "#ffffff", boxShadow: "0 0 8px rgba(0,0,0,0.45)", pointerEvents: "none" }} />
                    <input
                        type="range"
                        min={0}
                        max={100}
                        value={splitPct}
                        aria-label="放大前后对比滑块"
                        onChange={(e) => setSplitPct(Number(e.target.value))}
                        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "ew-resize" }}
                    />
                </div>
            )}
        </div>
    );

    return <ToolWorkspaceShell title="图像放大" description="本地分阶高画质放大图片，补充纹理与边缘细节。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!source} exportLabel={`导出 ${factor}× 高清图`} />;
}
