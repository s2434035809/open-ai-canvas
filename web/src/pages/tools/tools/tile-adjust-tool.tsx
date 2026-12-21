import { Button } from "antd";
import { RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

export default function TileAdjustTool() {
    const [tileset, setTileset] = useState<{ img: HTMLImageElement; url: string; name: string; width: number; height: number } | null>(null);
    const [tileCols, setTileCols] = useState(4);
    const [tileRows, setTileRows] = useState(4);
    const [selectedTile, setSelectedTile] = useState(0);
    const [mapGrid, setMapGrid] = useState<number[]>(() => new Array<number>(64).fill(-1));
    const [showGrid, setShowGrid] = useState(true);
    const mapCanvasRef = useRef<HTMLCanvasElement>(null);

    const drawMap = useCallback(
        (canvas: HTMLCanvasElement, includeGrid: boolean) => {
            const cell = 64;
            canvas.width = cell * 8;
            canvas.height = cell * 8;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            if (tileset) {
                const sw = tileset.width / tileCols;
                const sh = tileset.height / tileRows;
                mapGrid.forEach((tileIdx, idx) => {
                    if (tileIdx < 0) return;
                    const gx = idx % 8;
                    const gy = Math.floor(idx / 8);
                    const tx = tileIdx % tileCols;
                    const ty = Math.floor(tileIdx / tileCols);
                    ctx.imageSmoothingEnabled = false;
                    ctx.drawImage(tileset.img, tx * sw, ty * sh, sw, sh, gx * cell, gy * cell, cell, cell);
                });
            }

            if (includeGrid) {
                ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
                ctx.lineWidth = 1;
                for (let i = 0; i <= 8; i++) {
                    ctx.beginPath();
                    ctx.moveTo(i * cell, 0);
                    ctx.lineTo(i * cell, canvas.height);
                    ctx.moveTo(0, i * cell);
                    ctx.lineTo(canvas.width, i * cell);
                    ctx.stroke();
                }
            }
        },
        [mapGrid, tileCols, tileRows, tileset],
    );

    useEffect(() => {
        if (mapCanvasRef.current) drawMap(mapCanvasRef.current, showGrid);
    }, [drawMap, showGrid]);

    const paintCell = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const c = mapCanvasRef.current;
        if (!c || !tileset) return;
        const rect = c.getBoundingClientRect();
        const col = Math.floor(((e.clientX - rect.left) / rect.width) * 8);
        const row = Math.floor(((e.clientY - rect.top) / rect.height) * 8);
        if (col < 0 || col >= 8 || row < 0 || row >= 8) return;
        const idx = row * 8 + col;
        setMapGrid((prev) => {
            if (prev[idx] === selectedTile) return prev;
            const next = [...prev];
            next[idx] = selectedTile;
            return next;
        });
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!tileset) return null;
        const out = document.createElement("canvas");
        drawMap(out, false);
        const blob = await canvasToBlob(out, "image/png");
        return { blob, filename: `tilemap-8x8.png`, kind: "image", width: out.width, height: out.height };
    }, [drawMap, tileset]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone
                    label={tileset ? `图集：${tileset.name}` : "上传游戏瓦片图集 (Tileset)"}
                    hint="切分后选择任意图块，在右侧 8×8 网格实时涂刷拼图"
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setTileset({ ...loaded, name: files[0].name });
                        setMapGrid(new Array<number>(64).fill(0));
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>图集列数</span>
                        <span className="tool-ws-mono">{tileCols}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={1} max={12} value={tileCols} onChange={(e) => setTileCols(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>图集行数</span>
                        <span className="tool-ws-mono">{tileRows}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={1} max={12} value={tileRows} onChange={(e) => setTileRows(Number(e.target.value))} />
                </div>
                <div className="tool-ws-row">
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                        <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
                        <span>显示辅助网格线</span>
                    </label>
                    <Button size="small" type="text" icon={<RotateCcw className="size-3.5" />} onClick={() => setMapGrid(new Array<number>(64).fill(-1))}>
                        清空
                    </Button>
                </div>
            </div>

            {tileset ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>选择画刷图块 (#{selectedTile + 1})</span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4, maxHeight: 200, overflowY: "auto" }}>
                        {Array.from({ length: Math.min(32, tileCols * tileRows) }).map((_, i) => (
                            <button key={i} type="button" className={`tool-ws-choice-btn${selectedTile === i ? " is-active" : ""}`} onClick={() => setSelectedTile(i)}>
                                #{i + 1}
                            </button>
                        ))}
                    </div>
                </div>
            ) : null}
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            {!tileset ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone
                        label="拖入瓦片图集进行地图绘制与接缝检视"
                        onFiles={async (files) => {
                            if (!files[0]) return;
                            const loaded = await loadImageFromFile(files[0]);
                            setTileset({ ...loaded, name: files[0].name });
                            setMapGrid(new Array<number>(64).fill(0));
                        }}
                    />
                </div>
            ) : (
                <canvas
                    ref={mapCanvasRef}
                    style={{ width: 512, height: 512, maxWidth: "100%", maxHeight: "calc(100vh - 220px)", imageRendering: "pixelated", cursor: "crosshair", borderRadius: 8 }}
                    onPointerDown={paintCell}
                    onPointerMove={(e) => {
                        if (e.buttons === 1) paintCell(e);
                    }}
                />
            )}
        </div>
    );

    return <ToolWorkspaceShell title="瓦片调整" description="切分瓦片图集并在 8×8 地图画板实时刷图与无缝查缝。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!tileset} exportLabel="导出瓦片地图 PNG" />;
}
