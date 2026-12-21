import { App, Button } from "antd";
import { Download } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, triggerBlobDownload, type ToolExportPayload } from "../tool-workspace-shell";

type MapSlot = { img: HTMLImageElement; url: string; name: string } | null;

export default function MapStitchTool() {
    const { message } = App.useApp();
    const [gridSize, setGridSize] = useState<2 | 3>(2);
    const [slots, setSlots] = useState<MapSlot[]>([null, null, null, null]);
    const [collisionCells, setCollisionCells] = useState<Set<string>>(() => new Set());
    const [editCollision, setEditCollision] = useState(false);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        setSlots((prev) => {
            const total = gridSize * gridSize;
            if (prev.length === total) return prev;
            return Array.from({ length: total }, (_, i) => prev[i] || null);
        });
    }, [gridSize]);

    const drawMap = useCallback(
        (canvas: HTMLCanvasElement, drawCollisionOverlay: boolean) => {
            const cell = 512;
            canvas.width = cell * gridSize;
            canvas.height = cell * gridSize;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            ctx.fillStyle = "#18181b";
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            slots.forEach((slot, idx) => {
                const c = idx % gridSize;
                const r = Math.floor(idx / gridSize);
                if (slot) {
                    ctx.drawImage(slot.img, c * cell, r * cell, cell, cell);
                } else {
                    ctx.strokeStyle = "rgba(255,255,255,0.16)";
                    ctx.strokeRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);
                    ctx.fillStyle = "rgba(255,255,255,0.35)";
                    ctx.font = "600 24px -apple-system, sans-serif";
                    ctx.textAlign = "center";
                    ctx.fillText(`区块 ${r + 1}-${c + 1}`, c * cell + cell / 2, r * cell + cell / 2);
                }
            });

            if (drawCollisionOverlay) {
                const sub = gridSize * 8;
                const step = canvas.width / sub;
                ctx.fillStyle = "rgba(239, 68, 68, 0.42)";
                collisionCells.forEach((key) => {
                    const [cx, cy] = key.split(",").map(Number);
                    ctx.fillRect((cx || 0) * step, (cy || 0) * step, step, step);
                });
            }
        },
        [collisionCells, gridSize, slots],
    );

    useEffect(() => {
        if (canvasRef.current) drawMap(canvasRef.current, editCollision);
    }, [drawMap, editCollision]);

    const handleSlotFiles = async (files: File[]) => {
        const next = [...slots];
        let cursor = next.findIndex((s) => !s);
        if (cursor < 0) cursor = 0;
        for (const f of files) {
            if (!f.type.startsWith("image/") || cursor >= next.length) break;
            const loaded = await loadImageFromFile(f);
            next[cursor] = { img: loaded.img, url: loaded.url, name: f.name };
            cursor++;
        }
        setSlots(next);
    };

    const toggleCollision = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!editCollision || !canvasRef.current) return;
        const rect = canvasRef.current.getBoundingClientRect();
        const sub = gridSize * 8;
        const cx = Math.floor(((e.clientX - rect.left) / rect.width) * sub);
        const cy = Math.floor(((e.clientY - rect.top) / rect.height) * sub);
        const key = `${cx},${cy}`;
        setCollisionCells((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const exportCollisionJson = () => {
        const sub = gridSize * 8;
        const payload = {
            gridSize: sub,
            blockedTiles: Array.from(collisionCells).map((k) => {
                const [x, y] = k.split(",").map(Number);
                return { x, y };
            }),
        };
        triggerBlobDownload(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), "map-collision.json");
        message.success("已导出碰撞体 JSON 数据");
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        const out = document.createElement("canvas");
        drawMap(out, false);
        const blob = await canvasToBlob(out, "image/png");
        return { blob, filename: `stitched-map-${gridSize}x${gridSize}.png`, kind: "image", width: out.width, height: out.height };
    }, [drawMap, gridSize]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>地图拼接矩阵</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    <button type="button" className={`tool-ws-choice-btn${gridSize === 2 ? " is-active" : ""}`} onClick={() => setGridSize(2)}>
                        2×2 区块
                    </button>
                    <button type="button" className={`tool-ws-choice-btn${gridSize === 3 ? " is-active" : ""}`} onClick={() => setGridSize(3)}>
                        3×3 区块
                    </button>
                </div>
                <ToolUploadDropzone multiple label="批量导入地图切片依次填充" hint="支持一次拖入多张地形块自动拼接" onFiles={handleSlotFiles} />
            </div>

            <div className="tool-ws-section">
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, cursor: "pointer" }}>
                    <input type="checkbox" checked={editCollision} onChange={(e) => setEditCollision(e.target.checked)} />
                    <span>开启碰撞障碍绘制（点击地图红格标记不可通行）</span>
                </label>
                <div className="tool-ws-section-hint">已标记碰撞格：{collisionCells.size} 格</div>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas" style={{ padding: 20 }}>
            <canvas ref={canvasRef} onPointerDown={toggleCollision} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain", borderRadius: 8, cursor: editCollision ? "crosshair" : "default" }} />
        </div>
    );

    return (
        <ToolWorkspaceShell
            title="地图拼接"
            description="2×2 / 3×3 游戏地图块拼接、碰撞层绘制与大图导出。"
            panel={panel}
            stage={stage}
            getExportPayload={getExportPayload}
            exportDisabled={!slots.some(Boolean)}
            exportLabel="导出拼接大图"
            extraActions={
                collisionCells.size > 0 ? (
                    <Button icon={<Download className="size-4" />} onClick={exportCollisionJson}>
                        导出碰撞 JSON
                    </Button>
                ) : null
            }
        />
    );
}
