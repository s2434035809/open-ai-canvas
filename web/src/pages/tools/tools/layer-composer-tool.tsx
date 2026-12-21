import { Button } from "antd";
import { ArrowDown, ArrowUp, Eye, EyeOff, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

type CompLayer = {
    id: string;
    name: string;
    img: HTMLImageElement;
    x: number;
    y: number;
    scale: number;
    opacity: number;
    blend: GlobalCompositeOperation;
    visible: boolean;
};

export default function LayerComposerTool() {
    const [layers, setLayers] = useState<CompLayer[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    const renderComposite = useCallback(
        (canvas: HTMLCanvasElement) => {
            canvas.width = 1024;
            canvas.height = 1024;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            ctx.clearRect(0, 0, 1024, 1024);
            layers.forEach((layer) => {
                if (!layer.visible) return;
                const w = layer.img.naturalWidth * layer.scale;
                const h = layer.img.naturalHeight * layer.scale;
                ctx.save();
                ctx.globalAlpha = layer.opacity;
                ctx.globalCompositeOperation = layer.blend;
                ctx.drawImage(layer.img, 512 + layer.x - w / 2, 512 + layer.y - h / 2, w, h);
                ctx.restore();
            });
        },
        [layers],
    );

    useEffect(() => {
        if (canvasRef.current) renderComposite(canvasRef.current);
    }, [renderComposite]);

    const handleAdd = async (files: File[]) => {
        const added: CompLayer[] = [];
        for (const f of files) {
            if (!f.type.startsWith("image/")) continue;
            const loaded = await loadImageFromFile(f);
            const fit = Math.min(1, 720 / Math.max(loaded.width, loaded.height));
            added.push({
                id: `${f.name}-${Math.random()}`,
                name: f.name,
                img: loaded.img,
                x: 0,
                y: 0,
                scale: Number(fit.toFixed(2)),
                opacity: 1,
                blend: "source-over",
                visible: true,
            });
        }
        setLayers((prev) => [...prev, ...added]);
        if (added[0]) setSelectedId(added[0].id);
    };

    const selected = layers.find((l) => l.id === selectedId) || null;
    const updateSel = (patch: Partial<CompLayer>) => {
        if (!selectedId) return;
        setLayers((prev) => prev.map((l) => (l.id === selectedId ? { ...l, ...patch } : l)));
    };

    const move = (idx: number, delta: number) => {
        setLayers((prev) => {
            const target = idx + delta;
            if (target < 0 || target >= prev.length) return prev;
            const copy = [...prev];
            const [item] = copy.splice(idx, 1);
            copy.splice(target, 0, item!);
            return copy;
        });
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!canvasRef.current || !layers.length) return null;
        renderComposite(canvasRef.current);
        const blob = await canvasToBlob(canvasRef.current, "image/png");
        return { blob, filename: "composed-layers.png", kind: "image", width: 1024, height: 1024 };
    }, [layers.length, renderComposite]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone multiple label="添加角色 / 武器 / 特效图层" hint="支持多层位置、遮挡顺序、透明度与滤色混合模式" onFiles={handleAdd} />
            </div>

            {selected ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>调整图层：{selected.name}</span>
                    </div>
                    <div className="tool-ws-slider-row">
                        <div className="tool-ws-slider-head">
                            <span>X 偏移</span>
                            <span className="tool-ws-mono">{selected.x}px</span>
                        </div>
                        <input type="range" className="tool-ws-range" min={-400} max={400} value={selected.x} onChange={(e) => updateSel({ x: Number(e.target.value) })} />
                    </div>
                    <div className="tool-ws-slider-row">
                        <div className="tool-ws-slider-head">
                            <span>Y 偏移</span>
                            <span className="tool-ws-mono">{selected.y}px</span>
                        </div>
                        <input type="range" className="tool-ws-range" min={-400} max={400} value={selected.y} onChange={(e) => updateSel({ y: Number(e.target.value) })} />
                    </div>
                    <div className="tool-ws-slider-row">
                        <div className="tool-ws-slider-head">
                            <span>缩放</span>
                            <span className="tool-ws-mono">{Math.round(selected.scale * 100)}%</span>
                        </div>
                        <input type="range" className="tool-ws-range" min={0.1} max={2.5} step={0.05} value={selected.scale} onChange={(e) => updateSel({ scale: Number(e.target.value) })} />
                    </div>
                    <div className="tool-ws-choice-grid">
                        {(
                            [
                                { id: "source-over", label: "正常" },
                                { id: "screen", label: "滤色发光" },
                                { id: "multiply", label: "正片叠底" },
                            ] as const
                        ).map((b) => (
                            <button key={b.id} type="button" className={`tool-ws-choice-btn${selected.blend === b.id ? " is-active" : ""}`} onClick={() => updateSel({ blend: b.id })}>
                                {b.label}
                            </button>
                        ))}
                    </div>
                </div>
            ) : null}

            {layers.length > 0 ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>图层遮挡顺序（上到下渲染）</span>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        {layers.map((l, idx) => (
                            <div
                                key={l.id}
                                onClick={() => setSelectedId(l.id)}
                                style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 4,
                                    padding: "5px 6px",
                                    borderRadius: 6,
                                    background: selectedId === l.id ? "var(--control-selected-bg, var(--user-surface-muted))" : "var(--user-surface-muted)",
                                    fontSize: 12,
                                    cursor: "pointer",
                                }}
                            >
                                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.name}</span>
                                <Button size="small" type="text" icon={<ArrowUp className="size-3" />} onClick={() => move(idx, -1)} />
                                <Button size="small" type="text" icon={<ArrowDown className="size-3" />} onClick={() => move(idx, 1)} />
                                <Button size="small" type="text" icon={l.visible ? <Eye className="size-3" /> : <EyeOff className="size-3" />} onClick={() => setLayers((p) => p.map((x) => (x.id === l.id ? { ...x, visible: !x.visible } : x)))} />
                                <Button size="small" type="text" danger icon={<Trash2 className="size-3" />} onClick={() => setLayers((p) => p.filter((x) => x.id !== l.id))} />
                            </div>
                        ))}
                    </div>
                </div>
            ) : null}
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            {!layers.length ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone multiple label="拖入角色、武器与光效图层进行叠层合成" onFiles={handleAdd} />
                </div>
            ) : (
                <canvas ref={canvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain" }} />
            )}
        </div>
    );

    return <ToolWorkspaceShell title="智能图层合成" description="叠加角色、武器与特效图层，控制遮挡与混合模式导出透明 PNG。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!layers.length} />;
}
