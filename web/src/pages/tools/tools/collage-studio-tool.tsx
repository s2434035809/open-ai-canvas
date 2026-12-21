import { Button } from "antd";
import { Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

type CollageItem = {
    id: string;
    name: string;
    img: HTMLImageElement;
    url: string;
    x: number;
    y: number;
    scale: number;
    rotation: number;
    tornEdge: boolean;
};

export default function CollageStudioTool() {
    const [items, setItems] = useState<CollageItem[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [bgColor, setBgColor] = useState("#f5f0e6");
    const [tapeAccent, setTapeAccent] = useState(true);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const dragRef = useRef<{ id: string; ox: number; oy: number } | null>(null);

    const drawCollage = useCallback(
        (canvas: HTMLCanvasElement) => {
            const w = 1200;
            const h = 900;
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            ctx.fillStyle = bgColor;
            ctx.fillRect(0, 0, w, h);

            items.forEach((item) => {
                const base = 280 * item.scale;
                const aspect = item.img.naturalWidth / Math.max(1, item.img.naturalHeight);
                const dw = aspect >= 1 ? base : base * aspect;
                const dh = aspect >= 1 ? base / aspect : base;

                ctx.save();
                ctx.translate(item.x, item.y);
                ctx.rotate((item.rotation * Math.PI) / 180);

                // Paper border & soft shadow
                ctx.shadowColor = "rgba(24, 24, 27, 0.22)";
                ctx.shadowBlur = 18;
                ctx.shadowOffsetY = 8;
                ctx.fillStyle = "#fffdf9";
                const pad = item.tornEdge ? 14 : 6;
                ctx.beginPath();
                if (item.tornEdge) {
                    // Subtle torn-paper jagged contour
                    const steps = 18;
                    const lx = -dw / 2 - pad;
                    const rx = dw / 2 + pad;
                    const ty = -dh / 2 - pad;
                    const by = dh / 2 + pad;
                    ctx.moveTo(lx, ty);
                    for (let i = 1; i <= steps; i++) ctx.lineTo(lx + ((rx - lx) * i) / steps, ty + (i % 2 === 0 ? -2.5 : 2.5));
                    for (let i = 1; i <= steps; i++) ctx.lineTo(rx + (i % 2 === 0 ? 2.5 : -2.5), ty + ((by - ty) * i) / steps);
                    for (let i = 1; i <= steps; i++) ctx.lineTo(rx - ((rx - lx) * i) / steps, by + (i % 2 === 0 ? 2.5 : -2.5));
                    for (let i = 1; i <= steps; i++) ctx.lineTo(lx + (i % 2 === 0 ? -2.5 : 2.5), by - ((by - ty) * i) / steps);
                    ctx.closePath();
                } else {
                    ctx.roundRect(-dw / 2 - pad, -dh / 2 - pad, dw + pad * 2, dh + pad * 2, 4);
                }
                ctx.fill();
                ctx.shadowColor = "transparent";

                ctx.drawImage(item.img, -dw / 2, -dh / 2, dw, dh);

                // Optional Washi tape strip
                if (tapeAccent) {
                    ctx.fillStyle = "rgba(251, 191, 36, 0.52)";
                    ctx.fillRect(-38, -dh / 2 - pad - 10, 76, 20);
                }

                if (item.id === selectedId) {
                    ctx.strokeStyle = "#fa7014";
                    ctx.lineWidth = 2;
                    ctx.setLineDash([6, 4]);
                    ctx.strokeRect(-dw / 2 - pad - 4, -dh / 2 - pad - 4, dw + pad * 2 + 8, dh + pad * 2 + 8);
                    ctx.setLineDash([]);
                }
                ctx.restore();
            });
        },
        [bgColor, items, selectedId, tapeAccent],
    );

    useEffect(() => {
        if (canvasRef.current) drawCollage(canvasRef.current);
    }, [drawCollage]);

    const handleAddFiles = async (files: File[]) => {
        const added: CollageItem[] = [];
        for (const f of files) {
            if (!f.type.startsWith("image/")) continue;
            const loaded = await loadImageFromFile(f);
            added.push({
                id: `${f.name}-${Math.random()}`,
                name: f.name,
                img: loaded.img,
                url: loaded.url,
                x: 280 + Math.random() * 640,
                y: 240 + Math.random() * 420,
                scale: 1,
                rotation: Math.round((Math.random() - 0.5) * 20),
                tornEdge: true,
            });
        }
        setItems((prev) => [...prev, ...added]);
        if (added[0]) setSelectedId(added[0].id);
    };

    const selected = items.find((i) => i.id === selectedId) || null;
    const updateSelected = (patch: Partial<CollageItem>) => {
        if (!selectedId) return;
        setItems((prev) => prev.map((it) => (it.id === selectedId ? { ...it, ...patch } : it)));
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!canvasRef.current || !items.length) return null;
        const prevSel = selectedId;
        setSelectedId(null);
        const exportCanvas = document.createElement("canvas");
        exportCanvas.width = 1200;
        exportCanvas.height = 900;
        // Re-render without selection dashed outline
        const ctx = exportCanvas.getContext("2d");
        if (!ctx) return null;
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, 1200, 900);
        items.forEach((item) => {
            const base = 280 * item.scale;
            const aspect = item.img.naturalWidth / Math.max(1, item.img.naturalHeight);
            const dw = aspect >= 1 ? base : base * aspect;
            const dh = aspect >= 1 ? base / aspect : base;
            ctx.save();
            ctx.translate(item.x, item.y);
            ctx.rotate((item.rotation * Math.PI) / 180);
            ctx.shadowColor = "rgba(24, 24, 27, 0.22)";
            ctx.shadowBlur = 18;
            ctx.shadowOffsetY = 8;
            ctx.fillStyle = "#fffdf9";
            const pad = item.tornEdge ? 14 : 6;
            ctx.fillRect(-dw / 2 - pad, -dh / 2 - pad, dw + pad * 2, dh + pad * 2);
            ctx.shadowColor = "transparent";
            ctx.drawImage(item.img, -dw / 2, -dh / 2, dw, dh);
            if (tapeAccent) {
                ctx.fillStyle = "rgba(251, 191, 36, 0.52)";
                ctx.fillRect(-38, -dh / 2 - pad - 10, 76, 20);
            }
            ctx.restore();
        });
        setSelectedId(prevSel);
        const blob = await canvasToBlob(exportCanvas, "image/png");
        return { blob, filename: "paper-collage.png", kind: "image", width: 1200, height: 900 };
    }, [bgColor, items, selectedId, tapeAccent]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone multiple label="添加多张素材拼贴" hint="在右侧画布按住任意图片可自由拖动位置" onFiles={handleAddFiles} />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-row">
                    <span className="tool-ws-section-hint">卡纸底色</span>
                    <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} style={{ width: 32, height: 24, border: "none", background: "transparent", cursor: "pointer" }} />
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, cursor: "pointer" }}>
                    <input type="checkbox" checked={tapeAccent} onChange={(e) => setTapeAccent(e.target.checked)} />
                    <span>添加和纸胶带装饰</span>
                </label>
            </div>

            {selected ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>选中图层：{selected.name}</span>
                        <Button size="small" type="text" danger icon={<Trash2 className="size-3.5" />} onClick={() => setItems((prev) => prev.filter((x) => x.id !== selected.id))} />
                    </div>
                    <div className="tool-ws-slider-row">
                        <div className="tool-ws-slider-head">
                            <span>缩放比例</span>
                            <span className="tool-ws-mono">{Math.round(selected.scale * 100)}%</span>
                        </div>
                        <input type="range" className="tool-ws-range" min={0.4} max={2.4} step={0.05} value={selected.scale} onChange={(e) => updateSelected({ scale: Number(e.target.value) })} />
                    </div>
                    <div className="tool-ws-slider-row">
                        <div className="tool-ws-slider-head">
                            <span>旋转角度</span>
                            <span className="tool-ws-mono">{selected.rotation}°</span>
                        </div>
                        <input type="range" className="tool-ws-range" min={-45} max={45} value={selected.rotation} onChange={(e) => updateSelected({ rotation: Number(e.target.value) })} />
                    </div>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, cursor: "pointer" }}>
                        <input type="checkbox" checked={selected.tornEdge} onChange={(e) => updateSelected({ tornEdge: e.target.checked })} />
                        <span>手撕棉纸锯齿白边</span>
                    </label>
                </div>
            ) : null}
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas" style={{ padding: 20 }}>
            <canvas
                ref={canvasRef}
                style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain", borderRadius: 10, cursor: "grab" }}
                onPointerDown={(e) => {
                    const c = canvasRef.current;
                    if (!c) return;
                    const rect = c.getBoundingClientRect();
                    const x = ((e.clientX - rect.left) / rect.width) * c.width;
                    const y = ((e.clientY - rect.top) / rect.height) * c.height;
                    const hit = [...items].reverse().find((it) => Math.hypot(x - it.x, y - it.y) < 140 * it.scale);
                    if (hit) {
                        setSelectedId(hit.id);
                        dragRef.current = { id: hit.id, ox: x - hit.x, oy: y - hit.y };
                    } else {
                        setSelectedId(null);
                    }
                }}
                onPointerMove={(e) => {
                    if (!dragRef.current || !canvasRef.current) return;
                    const rect = canvasRef.current.getBoundingClientRect();
                    const x = ((e.clientX - rect.left) / rect.width) * canvasRef.current.width;
                    const y = ((e.clientY - rect.top) / rect.height) * canvasRef.current.height;
                    const { id, ox, oy } = dragRef.current;
                    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, x: x - ox, y: y - oy } : it)));
                }}
                onPointerUp={() => {
                    dragRef.current = null;
                }}
                onPointerLeave={() => {
                    dragRef.current = null;
                }}
            />
        </div>
    );

    return <ToolWorkspaceShell title="纸艺拼贴" description="手撕棉纸白边、和纸胶带与自由拖拽拼贴画板，导出高清 PNG。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!items.length} />;
}
