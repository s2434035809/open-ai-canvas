import { useCallback, useEffect, useRef, useState } from "react";

import { useConsumeToolHandoff } from "../tool-handoff-store";
import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

type StickerFinish = "matte" | "holo" | "gold" | "gloss";

function renderSticker(img: HTMLImageElement, canvas: HTMLCanvasElement, opts: { borderPx: number; finish: StickerFinish; printSheet: boolean }) {
    const pad = opts.borderPx + 24;
    const singleW = Math.min(1024, img.naturalWidth + pad * 2);
    const singleH = Math.min(1024, img.naturalHeight + pad * 2);
    const scale = Math.min((singleW - pad * 2) / img.naturalWidth, (singleH - pad * 2) / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;

    const single = document.createElement("canvas");
    single.width = singleW;
    single.height = singleH;
    const sctx = single.getContext("2d");
    if (!sctx) return;

    // Multi-angle silhouette dilation for crisp white die-cut outline
    if (opts.borderPx > 0) {
        const mask = document.createElement("canvas");
        mask.width = singleW;
        mask.height = singleH;
        const mctx = mask.getContext("2d");
        if (mctx) {
            const ox = (singleW - dw) / 2;
            const oy = (singleH - dh) / 2;
            const steps = 24;
            for (let i = 0; i < steps; i++) {
                const a = (i / steps) * Math.PI * 2;
                mctx.drawImage(img, ox + Math.cos(a) * opts.borderPx, oy + Math.sin(a) * opts.borderPx, dw, dh);
            }
            mctx.globalCompositeOperation = "source-in";
            mctx.fillStyle = "#ffffff";
            mctx.fillRect(0, 0, singleW, singleH);
            sctx.save();
            sctx.shadowColor = "rgba(0,0,0,0.22)";
            sctx.shadowBlur = 14;
            sctx.shadowOffsetY = 6;
            sctx.drawImage(mask, 0, 0);
            sctx.restore();
        }
    }

    const ox = (singleW - dw) / 2;
    const oy = (singleH - dh) / 2;
    sctx.drawImage(img, ox, oy, dw, dh);

    if (opts.finish !== "matte") {
        sctx.save();
        sctx.globalCompositeOperation = "source-atop";
        const grad = sctx.createLinearGradient(0, 0, singleW, singleH);
        if (opts.finish === "holo") {
            grad.addColorStop(0, "rgba(255,0,128,0.28)");
            grad.addColorStop(0.35, "rgba(0,224,255,0.28)");
            grad.addColorStop(0.68, "rgba(255,235,59,0.28)");
            grad.addColorStop(1, "rgba(168,85,247,0.32)");
        } else if (opts.finish === "gold") {
            grad.addColorStop(0, "rgba(253,224,71,0.35)");
            grad.addColorStop(0.5, "rgba(255,255,255,0.22)");
            grad.addColorStop(1, "rgba(217,119,6,0.38)");
        } else {
            grad.addColorStop(0, "rgba(255,255,255,0.36)");
            grad.addColorStop(0.42, "rgba(255,255,255,0.02)");
            grad.addColorStop(0.52, "rgba(255,255,255,0.25)");
            grad.addColorStop(1, "rgba(255,255,255,0)");
        }
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, singleW, singleH);
        sctx.restore();
    }

    if (!opts.printSheet) {
        canvas.width = singleW;
        canvas.height = singleH;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(single, 0, 0);
        return;
    }

    // A4 3x4 Print Sheet (1240x1754)
    canvas.width = 1240;
    canvas.height = 1754;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const cols = 3;
    const rows = 4;
    const cw = (canvas.width - 120) / cols;
    const ch = (canvas.height - 140) / rows;
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const fit = Math.min((cw - 24) / singleW, (ch - 24) / singleH);
            const sw = singleW * fit;
            const sh = singleH * fit;
            ctx.drawImage(single, 60 + c * cw + (cw - sw) / 2, 70 + r * ch + (ch - sh) / 2, sw, sh);
        }
    }
}

export default function StickerMakerTool() {
    const [source, setSource] = useState<{ img: HTMLImageElement; url: string; name: string } | null>(null);
    const [borderPx, setBorderPx] = useState(14);
    const [finish, setFinish] = useState<StickerFinish>("holo");
    const [printSheet, setPrintSheet] = useState(false);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useConsumeToolHandoff("sticker-maker", async (file) => {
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
        renderSticker(source.img, canvasRef.current, { borderPx, finish, printSheet });
    }, [borderPx, finish, printSheet, source]);

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!canvasRef.current || !source) return null;
        const blob = await canvasToBlob(canvasRef.current, "image/png");
        return {
            blob,
            filename: `${source.name.replace(/\.[^/.]+$/, "")}-${printSheet ? "a4-sheet" : "sticker"}.png`,
            kind: "image",
            width: canvasRef.current.width,
            height: canvasRef.current.height,
        };
    }, [printSheet, source]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone
                    label={source ? `贴纸原图：${source.name}` : "上传透明底 PNG 或角色插画"}
                    hint="自动生成精准轮廓模切白边、物理材质覆膜与 A4 打印拼版"
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setSource({ img: loaded.img, url: loaded.url, name: files[0].name });
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>模切白边宽度</span>
                        <span className="tool-ws-mono">{borderPx}px</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0} max={36} value={borderPx} onChange={(e) => setBorderPx(Number(e.target.value))} />
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>贴纸表面材质</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    {(
                        [
                            { id: "matte", label: "哑光纸面" },
                            { id: "holo", label: "炫彩镭射" },
                            { id: "gold", label: "烫金覆膜" },
                            { id: "gloss", label: "高光滴胶" },
                        ] as const
                    ).map((m) => (
                        <button key={m.id} type="button" className={`tool-ws-choice-btn${finish === m.id ? " is-active" : ""}`} onClick={() => setFinish(m.id)}>
                            {m.label}
                        </button>
                    ))}
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginTop: 8, cursor: "pointer" }}>
                    <input type="checkbox" checked={printSheet} onChange={(e) => setPrintSheet(e.target.checked)} />
                    <span>切换为 A4 纸 3×4 打印拼版模式</span>
                </label>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            {!source ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone
                        label="拖入素材制作模切镭射贴纸"
                        hint="支持白边自动包裹、镭射/烫金/滴胶覆膜与 A4 打印排版"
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

    return <ToolWorkspaceShell title="贴纸工坊" description="一键生成模切白边、镭射/烫金物理材质贴纸与 A4 打印拼版。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!source} />;
}
