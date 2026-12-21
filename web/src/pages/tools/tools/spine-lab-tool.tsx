import { App, Button } from "antd";
import { Download, Pause, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, triggerBlobDownload, type ToolExportPayload } from "../tool-workspace-shell";

type BonePart = { id: string; name: string; img: HTMLImageElement; x: number; y: number; swayDeg: number; phase: number; scale: number };

export default function SpineLabTool() {
    const { message } = App.useApp();
    const [parts, setParts] = useState<BonePart[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [playing, setPlaying] = useState(true);
    const [speed, setSpeed] = useState(2.2);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const c = canvasRef.current;
        if (!c) return;
        c.width = 900;
        c.height = 900;
        let raf = 0;
        const start = performance.now();
        const render = (now: number) => {
            raf = requestAnimationFrame(render);
            const ctx = c.getContext("2d");
            if (!ctx) return;
            ctx.clearRect(0, 0, c.width, c.height);
            const t = playing ? ((now - start) / 1000) * speed : 0;

            parts.forEach((p) => {
                const angle = (Math.sin(t + p.phase) * p.swayDeg * Math.PI) / 180;
                const breathY = Math.sin(t) * 5;
                const w = p.img.naturalWidth * p.scale;
                const h = p.img.naturalHeight * p.scale;
                ctx.save();
                ctx.translate(450 + p.x, 450 + p.y + breathY);
                ctx.rotate(angle);
                ctx.drawImage(p.img, -w / 2, -h / 2, w, h);
                // Draw bone pivot marker when selected
                if (p.id === selectedId) {
                    ctx.strokeStyle = "#fa7014";
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(0, 0, 8, 0, Math.PI * 2);
                    ctx.stroke();
                }
                ctx.restore();
            });
        };
        raf = requestAnimationFrame(render);
        return () => cancelAnimationFrame(raf);
    }, [parts, playing, selectedId, speed]);

    const handleAddParts = async (files: File[]) => {
        const added: BonePart[] = [];
        for (const f of files) {
            if (!f.type.startsWith("image/")) continue;
            const loaded = await loadImageFromFile(f);
            const fit = Math.min(1, 360 / Math.max(loaded.width, loaded.height));
            added.push({
                id: `${f.name}-${Math.random()}`,
                name: f.name.replace(/\.[^/.]+$/, ""),
                img: loaded.img,
                x: 0,
                y: 0,
                swayDeg: 6,
                phase: added.length * 0.9,
                scale: Number(fit.toFixed(2)),
            });
        }
        setParts((prev) => [...prev, ...added]);
        if (added[0]) setSelectedId(added[0].id);
    };

    const exportSpineJson = () => {
        const skeleton = {
            skeleton: { spine: "4.1.00", width: 900, height: 900 },
            bones: [{ name: "root" }, ...parts.map((p) => ({ name: p.name, parent: "root", x: p.x, y: -p.y }))],
            slots: parts.map((p) => ({ name: p.name, bone: p.name, attachment: p.name })),
            skins: [
                {
                    name: "default",
                    attachments: Object.fromEntries(parts.map((p) => [p.name, { [p.name]: { width: p.img.naturalWidth, height: p.img.naturalHeight } }])),
                },
            ],
            animations: {
                idle: {
                    bones: Object.fromEntries(
                        parts.map((p) => [
                            p.name,
                            {
                                rotate: [
                                    { time: 0, value: 0 },
                                    { time: 0.5, value: p.swayDeg },
                                    { time: 1.5, value: -p.swayDeg },
                                    { time: 2.0, value: 0 },
                                ],
                            },
                        ]),
                    ),
                },
            },
        };
        triggerBlobDownload(new Blob([JSON.stringify(skeleton, null, 2)], { type: "application/json" }), "spine-skeleton.json");
        message.success("已导出 Spine 兼容骨骼 JSON");
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!canvasRef.current || !parts.length) return null;
        const blob = await canvasToBlob(canvasRef.current, "image/png");
        return { blob, filename: "spine-pose-preview.png", kind: "image", width: 900, height: 900 };
    }, [parts.length]);

    const sel = parts.find((p) => p.id === selectedId) || null;
    const patchSel = (patch: Partial<BonePart>) => setParts((prev) => prev.map((p) => (p.id === selectedId ? { ...p, ...patch } : p)));

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone multiple label="导入分层角色部件 PNG" hint="自动绑定骨骼摇摆动画，支持导出 Spine JSON 骨骼工程" onFiles={handleAddParts} />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>呼吸动画速度</span>
                        <span className="tool-ws-mono">{speed.toFixed(1)}×</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0.4} max={5} step={0.2} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
                </div>
                <Button block icon={playing ? <Pause className="size-4" /> : <Play className="size-4" />} disabled={!parts.length} onClick={() => setPlaying((p) => !p)}>
                    {playing ? "暂停骨骼预览" : "播放待机动画"}
                </Button>
            </div>

            {sel ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>骨骼部件：{sel.name}</span>
                    </div>
                    <div className="tool-ws-slider-row">
                        <div className="tool-ws-slider-head">
                            <span>摆动幅度</span>
                            <span className="tool-ws-mono">±{sel.swayDeg}°</span>
                        </div>
                        <input type="range" className="tool-ws-range" min={0} max={35} value={sel.swayDeg} onChange={(e) => patchSel({ swayDeg: Number(e.target.value) })} />
                    </div>
                    <div className="tool-ws-slider-row">
                        <div className="tool-ws-slider-head">
                            <span>X / Y 锚点位置</span>
                            <span className="tool-ws-mono">
                                {sel.x}, {sel.y}
                            </span>
                        </div>
                        <input type="range" className="tool-ws-range" min={-300} max={300} value={sel.x} onChange={(e) => patchSel({ x: Number(e.target.value) })} />
                        <input type="range" className="tool-ws-range" min={-300} max={300} value={sel.y} onChange={(e) => patchSel({ y: Number(e.target.value) })} />
                    </div>
                </div>
            ) : null}

            {parts.length > 0 ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>部件骨骼列表 ({parts.length})</span>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        {parts.map((p) => (
                            <button key={p.id} type="button" className={`tool-ws-choice-btn${selectedId === p.id ? " is-active" : ""}`} style={{ textAlign: "left", paddingLeft: 10 }} onClick={() => setSelectedId(p.id)}>
                                {p.name}
                            </button>
                        ))}
                    </div>
                </div>
            ) : null}
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            {!parts.length ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone multiple label="拖入分层角色部件体验实时骨骼绑定与待机动画" onFiles={handleAddParts} />
                </div>
            ) : (
                <canvas ref={canvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain" }} />
            )}
        </div>
    );

    return (
        <ToolWorkspaceShell
            title="Spine 动画实验室"
            description="导入分层部件、绑定骨骼摇摆动画并导出 Spine 兼容 JSON。"
            panel={panel}
            stage={stage}
            getExportPayload={getExportPayload}
            exportDisabled={!parts.length}
            exportLabel="抓取当前姿态"
            extraActions={
                parts.length > 0 ? (
                    <Button icon={<Download className="size-4" />} onClick={exportSpineJson}>
                        导出 Spine JSON
                    </Button>
                ) : null
            }
        />
    );
}
