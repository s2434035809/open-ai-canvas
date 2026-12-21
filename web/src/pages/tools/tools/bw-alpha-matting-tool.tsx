import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

type LoadedImg = { img: HTMLImageElement; url: string; name: string; width: number; height: number };

/**
 * 黑白双底精确 Alpha 反推算法：
 * 给定同一前景分别叠加在纯黑底 (B) 与纯白底 (W) 上的结果：
 *   B = alpha * F
 *   W = alpha * F + (1 - alpha) * 255
 * 因此 1 - alpha = (W - B) / 255 => alpha = 1 - (W - B) / 255
 * 前景色 F = B / alpha（自动去黑边/白边光晕）。
 */
function runDualBgMatting(blackImg: HTMLImageElement, whiteImg: HTMLImageElement | null, target: HTMLCanvasElement, options: { threshold: number; gamma: number; mode: "dual" | "black-only" }) {
    const width = blackImg.naturalWidth;
    const height = blackImg.naturalHeight;
    target.width = width;
    target.height = height;

    const cBlack = document.createElement("canvas");
    cBlack.width = width;
    cBlack.height = height;
    const ctxB = cBlack.getContext("2d", { willReadFrequently: true });
    if (!ctxB) return;
    ctxB.drawImage(blackImg, 0, 0, width, height);
    const dataB = ctxB.getImageData(0, 0, width, height).data;

    let dataW: Uint8ClampedArray | null = null;
    if (options.mode === "dual" && whiteImg) {
        const cWhite = document.createElement("canvas");
        cWhite.width = width;
        cWhite.height = height;
        const ctxW = cWhite.getContext("2d", { willReadFrequently: true });
        if (ctxW) {
            ctxW.drawImage(whiteImg, 0, 0, width, height);
            dataW = ctxW.getImageData(0, 0, width, height).data;
        }
    }

    const outCtx = target.getContext("2d");
    if (!outCtx) return;
    const outImg = outCtx.createImageData(width, height);
    const out = outImg.data;
    const cutoff = options.threshold / 255;

    for (let i = 0; i < dataB.length; i += 4) {
        const rb = dataB[i]! / 255;
        const gb = dataB[i + 1]! / 255;
        const bb = dataB[i + 2]! / 255;

        let alpha: number;
        let fr: number;
        let fg: number;
        let fb: number;

        if (dataW) {
            const rw = dataW[i]! / 255;
            const gw = dataW[i + 1]! / 255;
            const bw = dataW[i + 2]! / 255;
            // 平均差值抗噪同时取通道最大保障色彩不溢出
            const diff = Math.max(0, Math.min(1, (rw - rb + (gw - gb) + (bw - bb)) / 3));
            alpha = Math.max(0, Math.min(1, 1 - diff));
            if (alpha < cutoff) {
                alpha = 0;
            } else if (options.gamma !== 1) {
                alpha = Math.pow(alpha, options.gamma);
            }
            if (alpha > 0.004) {
                fr = Math.min(1, rb / alpha);
                fg = Math.min(1, gb / alpha);
                fb = Math.min(1, bb / alpha);
            } else {
                fr = 0;
                fg = 0;
                fb = 0;
            }
        } else {
            // 单黑底发光/烟雾/特效去黑模式（Luminance / Max-channel unmultiply）
            alpha = Math.max(rb, gb, bb);
            if (alpha < cutoff) {
                alpha = 0;
            } else {
                alpha = Math.pow((alpha - cutoff) / Math.max(0.001, 1 - cutoff), options.gamma);
            }
            if (alpha > 0.004) {
                fr = Math.min(1, rb / alpha);
                fg = Math.min(1, gb / alpha);
                fb = Math.min(1, bb / alpha);
            } else {
                fr = 0;
                fg = 0;
                fb = 0;
            }
        }

        out[i] = Math.round(fr * 255);
        out[i + 1] = Math.round(fg * 255);
        out[i + 2] = Math.round(fb * 255);
        out[i + 3] = Math.round(alpha * 255);
    }

    outCtx.putImageData(outImg, 0, 0);
}

export default function BwAlphaMattingTool() {
    const [mode, setMode] = useState<"dual" | "black-only">("dual");
    const [blackImg, setBlackImg] = useState<LoadedImg | null>(null);
    const [whiteImg, setWhiteImg] = useState<LoadedImg | null>(null);
    const [threshold, setThreshold] = useState(4);
    const [gamma, setGamma] = useState(1.0);
    const [previewBg, setPreviewBg] = useState<"checker" | "#0f172a" | "#ffffff" | "#22c55e">("checker");
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        return () => {
            if (blackImg?.url) URL.revokeObjectURL(blackImg.url);
        };
    }, [blackImg]);

    useEffect(() => {
        return () => {
            if (whiteImg?.url) URL.revokeObjectURL(whiteImg.url);
        };
    }, [whiteImg]);

    const ready = mode === "black-only" ? Boolean(blackImg) : Boolean(blackImg && whiteImg);

    useEffect(() => {
        if (!ready || !blackImg || !canvasRef.current) return;
        runDualBgMatting(blackImg.img, whiteImg?.img || null, canvasRef.current, { threshold, gamma, mode });
    }, [blackImg, gamma, mode, ready, threshold, whiteImg]);

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!ready || !canvasRef.current || !blackImg) return null;
        const blob = await canvasToBlob(canvasRef.current, "image/png");
        const base = blackImg.name.replace(/\.[^/.]+$/, "");
        return {
            blob,
            filename: `${base}-alpha.png`,
            kind: "image",
            width: canvasRef.current.width,
            height: canvasRef.current.height,
        };
    }, [blackImg, ready]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>抠图模式</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    <button type="button" className={`tool-ws-choice-btn${mode === "dual" ? " is-active" : ""}`} onClick={() => setMode("dual")}>
                        黑白双底反推
                    </button>
                    <button type="button" className={`tool-ws-choice-btn${mode === "black-only" ? " is-active" : ""}`} onClick={() => setMode("black-only")}>
                        纯黑底去黑
                    </button>
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>黑底原图</span>
                    {blackImg ? (
                        <span className="tool-ws-mono">
                            {blackImg.width}×{blackImg.height}
                        </span>
                    ) : null}
                </div>
                <ToolUploadDropzone
                    label={blackImg ? `已加载：${blackImg.name}` : "上传纯黑背景原图"}
                    hint="半透明光效、烟雾、玻璃、毛发效果最佳"
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setBlackImg({ ...loaded, name: files[0].name });
                    }}
                />
            </div>

            {mode === "dual" ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>白底原图</span>
                        {whiteImg ? (
                            <span className="tool-ws-mono">
                                {whiteImg.width}×{whiteImg.height}
                            </span>
                        ) : null}
                    </div>
                    <ToolUploadDropzone
                        label={whiteImg ? `已加载：${whiteImg.name}` : "上传同构图纯白背景原图"}
                        hint="需与黑底图同构图同尺寸，数学精确还原 Alpha"
                        onFiles={async (files) => {
                            if (!files[0]) return;
                            const loaded = await loadImageFromFile(files[0]);
                            setWhiteImg({ ...loaded, name: files[0].name });
                        }}
                    />
                </div>
            ) : null}

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>边缘净化</span>
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>噪点裁切阈值</span>
                        <span className="tool-ws-mono">{threshold}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0} max={40} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>柔和度 Gamma</span>
                        <span className="tool-ws-mono">{gamma.toFixed(2)}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0.4} max={2.0} step={0.05} value={gamma} onChange={(e) => setGamma(Number(e.target.value))} />
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>检视背景</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
                    {(
                        [
                            { id: "checker", label: "透明格" },
                            { id: "#0f172a", label: "深色" },
                            { id: "#ffffff", label: "纯白" },
                            { id: "#22c55e", label: "绿幕" },
                        ] as const
                    ).map((bg) => (
                        <button key={bg.id} type="button" className={`tool-ws-choice-btn${previewBg === bg.id ? " is-active" : ""}`} onClick={() => setPreviewBg(bg.id)}>
                            {bg.label}
                        </button>
                    ))}
                </div>
            </div>
        </>
    );

    const stage = (
        <div className={`tool-ws-stage-canvas${previewBg === "checker" ? " tool-ws-checkerboard" : ""}`} style={previewBg !== "checker" ? { background: previewBg, padding: 20 } : { padding: 20 }}>
            {!ready ? (
                <div style={{ textAlign: "center", maxWidth: 420, color: "var(--user-ink-muted)", fontSize: 13, lineHeight: 1.7 }}>
                    <div style={{ fontWeight: 600, color: "var(--user-ink)", marginBottom: 6 }}>{mode === "dual" ? "请分别上传同图的黑底与白底两张图片" : "请上传纯黑背景素材图"}</div>
                    <div>系统将逐像素反推真实 Alpha 透明通道，无损还原发丝、玻璃、火焰与半透明投影。</div>
                </div>
            ) : (
                <canvas ref={canvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain" }} />
            )}
        </div>
    );

    return <ToolWorkspaceShell title="黑白图抠图" description="用同图黑白双底，恢复透明素材与柔和边缘。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!ready} exportLabel="导出透明 PNG" />;
}
