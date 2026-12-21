import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

type EffectKind = "shockwave" | "fire" | "lightning" | "magic";

function drawEffectFrame(ctx: CanvasRenderingContext2D, kind: EffectKind, cx: number, cy: number, size: number, progress: number, hue: number) {
    const r = size * 0.44;
    ctx.save();
    ctx.translate(cx, cy);

    if (kind === "shockwave") {
        const curR = r * (0.1 + progress * 0.9);
        const alpha = Math.max(0, 1 - progress);
        ctx.strokeStyle = `hsla(${hue}, 95%, 65%, ${alpha})`;
        ctx.lineWidth = Math.max(2, (1 - progress) * size * 0.08);
        ctx.beginPath();
        ctx.arc(0, 0, curR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `hsla(${(hue + 35) % 360}, 100%, 80%, ${alpha * 0.7})`;
        ctx.lineWidth = Math.max(1, (1 - progress) * size * 0.03);
        ctx.beginPath();
        ctx.arc(0, 0, curR * 0.72, 0, Math.PI * 2);
        ctx.stroke();
    } else if (kind === "fire") {
        const particles = 18;
        for (let i = 0; i < particles; i++) {
            const p = (progress + i / particles) % 1;
            const angle = Math.sin(i * 19.3) * 0.55 - Math.PI / 2;
            const dist = p * r * 1.4;
            const x = Math.cos(angle) * dist * 0.45 + Math.sin(p * 8 + i) * size * 0.05;
            const y = r * 0.55 + Math.sin(angle) * dist;
            const rad = (1 - p) * size * 0.14;
            const grad = ctx.createRadialGradient(x, y, 0, x, y, rad);
            grad.addColorStop(0, `hsla(${(hue + 28) % 360}, 100%, 75%, ${1 - p})`);
            grad.addColorStop(0.5, `hsla(${hue}, 100%, 55%, ${(1 - p) * 0.7})`);
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(x, y, rad, 0, Math.PI * 2);
            ctx.fill();
        }
    } else if (kind === "lightning") {
        const bolts = 3;
        for (let b = 0; b < bolts; b++) {
            ctx.strokeStyle = b === 0 ? `hsla(${hue}, 100%, 88%, 0.95)` : `hsla(${hue}, 100%, 60%, 0.55)`;
            ctx.lineWidth = b === 0 ? 3 : 6;
            ctx.beginPath();
            ctx.moveTo(0, -r);
            const segs = 9;
            for (let s = 1; s <= segs; s++) {
                const t = s / segs;
                const jitter = Math.sin(s * 17 + Math.floor(progress * 12) * 7 + b * 5) * r * 0.28 * (1 - Math.abs(t - 0.5));
                ctx.lineTo(jitter, -r + t * r * 2);
            }
            ctx.stroke();
        }
    } else {
        // Rotating magic circle
        const rot = progress * Math.PI * 2;
        ctx.rotate(rot);
        ctx.strokeStyle = `hsla(${hue}, 95%, 70%, 0.9)`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
        ctx.stroke();
        for (let k = 0; k < 2; k++) {
            ctx.beginPath();
            for (let i = 0; i <= 3; i++) {
                const a = (i * Math.PI * 2) / 3 + (k * Math.PI) / 3;
                const px = Math.cos(a) * r * 0.84;
                const py = Math.sin(a) * r * 0.84;
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            ctx.stroke();
        }
    }
    ctx.restore();
}

export default function EffectLibraryTool() {
    const [kind, setKind] = useState<EffectKind>("shockwave");
    const [hue, setHue] = useState(28);
    const [frames, setFrames] = useState(8);
    const [cellSize, setCellSize] = useState(256);
    const [frameIdx, setFrameIdx] = useState(0);
    const previewRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const t = window.setInterval(() => setFrameIdx((i) => (i + 1) % frames), 90);
        return () => window.clearInterval(t);
    }, [frames]);

    useEffect(() => {
        const c = previewRef.current;
        if (!c) return;
        c.width = 256;
        c.height = 256;
        const ctx = c.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, 256, 256);
        drawEffectFrame(ctx, kind, 128, 128, 256, frameIdx / frames, hue);
    }, [frameIdx, frames, hue, kind]);

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        const sheet = document.createElement("canvas");
        sheet.width = cellSize * frames;
        sheet.height = cellSize;
        const ctx = sheet.getContext("2d");
        if (!ctx) return null;
        for (let i = 0; i < frames; i++) {
            drawEffectFrame(ctx, kind, i * cellSize + cellSize / 2, cellSize / 2, cellSize, i / frames, hue);
        }
        const blob = await canvasToBlob(sheet, "image/png");
        return { blob, filename: `vfx-${kind}-${frames}f.png`, kind: "image", width: sheet.width, height: sheet.height };
    }, [cellSize, frames, hue, kind]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>元素特效预设</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    {(
                        [
                            { id: "shockwave", label: "能量冲击波" },
                            { id: "fire", label: "火焰粒子" },
                            { id: "lightning", label: "雷电电弧" },
                            { id: "magic", label: "旋转魔法阵" },
                        ] as const
                    ).map((e) => (
                        <button key={e.id} type="button" className={`tool-ws-choice-btn${kind === e.id ? " is-active" : ""}`} onClick={() => setKind(e.id)}>
                            {e.label}
                        </button>
                    ))}
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>特效色相 Hue</span>
                        <span className="tool-ws-mono">{hue}°</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0} max={360} value={hue} onChange={(e) => setHue(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>序列帧数</span>
                        <span className="tool-ws-mono">{frames} 帧</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={4} max={16} step={2} value={frames} onChange={(e) => setFrames(Number(e.target.value))} />
                </div>
                <div className="tool-ws-choice-grid">
                    {[128, 256, 512].map((sz) => (
                        <button key={sz} type="button" className={`tool-ws-choice-btn${cellSize === sz ? " is-active" : ""}`} onClick={() => setCellSize(sz)}>
                            单帧 {sz}px
                        </button>
                    ))}
                </div>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas" style={{ background: "#09090b", padding: 24, flexDirection: "column", gap: 14 }}>
            <canvas ref={previewRef} style={{ width: 280, height: 280, borderRadius: 12, border: "1px solid rgba(255,255,255,0.1)" }} />
            <div className="tool-ws-mono" style={{ color: "#a1a1aa" }}>
                透明底特效序列预览 · 导出尺寸 {cellSize * frames} × {cellSize}
            </div>
        </div>
    );

    return <ToolWorkspaceShell title="特效序列" description="程序化生成火焰、雷电、冲击波与魔法阵透明序列图。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportLabel="导出特效序列图" />;
}
