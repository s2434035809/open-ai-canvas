import { App, Button } from "antd";
import { Archive, Pause, Play } from "lucide-react";
import { zipSync } from "fflate";
import { useCallback, useEffect, useRef, useState } from "react";

import { useConsumeToolHandoff } from "../tool-handoff-store";
import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, triggerBlobDownload, type ToolExportPayload } from "../tool-workspace-shell";

export default function SpriteSheetTool() {
    const { message } = App.useApp();
    const [mode, setMode] = useState<"slice" | "pack">("slice");
    const [sheet, setSheet] = useState<{ img: HTMLImageElement; url: string; name: string; width: number; height: number } | null>(null);
    const [cols, setCols] = useState(4);
    const [rows, setRows] = useState(2);
    const [fps, setFps] = useState(8);
    const [playing, setPlaying] = useState(true);
    const [frameIdx, setFrameIdx] = useState(0);

    // Pack mode frames
    const [packFrames, setPackFrames] = useState<Array<{ id: string; img: HTMLImageElement; url: string; name: string; width: number; height: number }>>([]);
    const [packCols, setPackCols] = useState(4);

    const previewRef = useRef<HTMLCanvasElement>(null);
    const packCanvasRef = useRef<HTMLCanvasElement>(null);

    useConsumeToolHandoff("sprite-sheet-adjust", async (file) => {
        const loaded = await loadImageFromFile(file);
        setMode("slice");
        setSheet({ ...loaded, name: file.name });
        setFrameIdx(0);
    });

    const totalFrames = Math.max(1, cols * rows);

    useEffect(() => {
        if (mode !== "slice" || !sheet || !playing) return;
        const timer = window.setInterval(
            () => {
                setFrameIdx((prev) => (prev + 1) % totalFrames);
            },
            Math.max(40, Math.round(1000 / Math.max(1, fps))),
        );
        return () => window.clearInterval(timer);
    }, [fps, mode, playing, sheet, totalFrames]);

    useEffect(() => {
        if (mode !== "slice" || !sheet || !previewRef.current) return;
        const idx = frameIdx % totalFrames;
        const cellW = Math.max(1, Math.floor(sheet.width / cols));
        const cellH = Math.max(1, Math.floor(sheet.height / rows));
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const canvas = previewRef.current;
        canvas.width = cellW;
        canvas.height = cellH;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, cellW, cellH);
        ctx.drawImage(sheet.img, c * cellW, r * cellH, cellW, cellH, 0, 0, cellW, cellH);
    }, [cols, frameIdx, mode, rows, sheet, totalFrames]);

    const renderPackedSheet = useCallback(
        (canvas: HTMLCanvasElement) => {
            if (!packFrames.length) return;
            const cellW = Math.max(...packFrames.map((f) => f.width));
            const cellH = Math.max(...packFrames.map((f) => f.height));
            const usedCols = Math.min(packCols, packFrames.length);
            const usedRows = Math.ceil(packFrames.length / usedCols);
            canvas.width = cellW * usedCols;
            canvas.height = cellH * usedRows;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            packFrames.forEach((f, idx) => {
                const c = idx % usedCols;
                const r = Math.floor(idx / usedCols);
                ctx.drawImage(f.img, c * cellW + Math.round((cellW - f.width) / 2), r * cellH + Math.round((cellH - f.height) / 2));
            });
        },
        [packCols, packFrames],
    );

    useEffect(() => {
        if (mode !== "pack" || !packCanvasRef.current) return;
        renderPackedSheet(packCanvasRef.current);
    }, [mode, renderPackedSheet]);

    const handleExportAllFramesZip = async () => {
        if (!sheet) return;
        const cellW = Math.max(1, Math.floor(sheet.width / cols));
        const cellH = Math.max(1, Math.floor(sheet.height / rows));
        const map: Record<string, Uint8Array> = {};
        const tmp = document.createElement("canvas");
        tmp.width = cellW;
        tmp.height = cellH;
        const ctx = tmp.getContext("2d");
        if (!ctx) return;
        for (let i = 0; i < totalFrames; i++) {
            const c = i % cols;
            const r = Math.floor(i / cols);
            ctx.clearRect(0, 0, cellW, cellH);
            ctx.drawImage(sheet.img, c * cellW, r * cellH, cellW, cellH, 0, 0, cellW, cellH);
            const blob = await canvasToBlob(tmp, "image/png");
            map[`frame_${String(i + 1).padStart(3, "0")}.png`] = new Uint8Array(await blob.arrayBuffer());
        }
        const zipped = zipSync(map, { level: 6 });
        triggerBlobDownload(new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }), `${sheet.name.replace(/\.[^/.]+$/, "")}-frames.zip`);
        message.success(`已切出 ${totalFrames} 张序列帧并打包 ZIP`);
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (mode === "slice" && previewRef.current && sheet) {
            const blob = await canvasToBlob(previewRef.current, "image/png");
            return {
                blob,
                filename: `${sheet.name.replace(/\.[^/.]+$/, "")}-frame-${(frameIdx % totalFrames) + 1}.png`,
                kind: "image",
                width: previewRef.current.width,
                height: previewRef.current.height,
            };
        }
        if (mode === "pack" && packCanvasRef.current && packFrames.length) {
            renderPackedSheet(packCanvasRef.current);
            const blob = await canvasToBlob(packCanvasRef.current, "image/png");
            return {
                blob,
                filename: `spritesheet-${packFrames.length}f.png`,
                kind: "image",
                width: packCanvasRef.current.width,
                height: packCanvasRef.current.height,
            };
        }
        return null;
    }, [frameIdx, mode, packFrames.length, renderPackedSheet, sheet, totalFrames]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>工作模式</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    <button type="button" className={`tool-ws-choice-btn${mode === "slice" ? " is-active" : ""}`} onClick={() => setMode("slice")}>
                        精灵表切图
                    </button>
                    <button type="button" className={`tool-ws-choice-btn${mode === "pack" ? " is-active" : ""}`} onClick={() => setMode("pack")}>
                        多帧合表
                    </button>
                </div>
            </div>

            {mode === "slice" ? (
                <>
                    <div className="tool-ws-section">
                        <ToolUploadDropzone
                            label={sheet ? `已加载：${sheet.name}` : "上传精灵表 PNG"}
                            onFiles={async (files) => {
                                if (!files[0]) return;
                                const loaded = await loadImageFromFile(files[0]);
                                setSheet({ ...loaded, name: files[0].name });
                                setFrameIdx(0);
                            }}
                        />
                    </div>
                    <div className="tool-ws-section">
                        <div className="tool-ws-slider-row">
                            <div className="tool-ws-slider-head">
                                <span>列数 (Cols)</span>
                                <span className="tool-ws-mono">{cols}</span>
                            </div>
                            <input type="range" className="tool-ws-range" min={1} max={16} value={cols} onChange={(e) => setCols(Number(e.target.value))} />
                        </div>
                        <div className="tool-ws-slider-row">
                            <div className="tool-ws-slider-head">
                                <span>行数 (Rows)</span>
                                <span className="tool-ws-mono">{rows}</span>
                            </div>
                            <input type="range" className="tool-ws-range" min={1} max={16} value={rows} onChange={(e) => setRows(Number(e.target.value))} />
                        </div>
                        <div className="tool-ws-slider-row">
                            <div className="tool-ws-slider-head">
                                <span>预览帧率</span>
                                <span className="tool-ws-mono">{fps} FPS</span>
                            </div>
                            <input type="range" className="tool-ws-range" min={1} max={30} value={fps} onChange={(e) => setFps(Number(e.target.value))} />
                        </div>
                        <Button block icon={playing ? <Pause className="size-4" /> : <Play className="size-4" />} onClick={() => setPlaying((p) => !p)} disabled={!sheet}>
                            {playing ? "暂停播放" : "播放序列帧"}
                        </Button>
                    </div>
                </>
            ) : (
                <>
                    <div className="tool-ws-section">
                        <ToolUploadDropzone
                            multiple
                            label="添加多张序列帧 PNG"
                            hint="自动按最大单帧尺寸居中对齐打包成 Sprite Sheet"
                            onFiles={async (files) => {
                                const list: Array<{ id: string; img: HTMLImageElement; url: string; name: string; width: number; height: number }> = [];
                                for (const f of files) {
                                    if (!f.type.startsWith("image/")) continue;
                                    const loaded = await loadImageFromFile(f);
                                    list.push({ id: `${f.name}-${Math.random()}`, name: f.name, ...loaded });
                                }
                                setPackFrames((prev) => [...prev, ...list]);
                            }}
                        />
                    </div>
                    <div className="tool-ws-section">
                        <div className="tool-ws-slider-row">
                            <div className="tool-ws-slider-head">
                                <span>每行列数</span>
                                <span className="tool-ws-mono">{packCols} 列</span>
                            </div>
                            <input type="range" className="tool-ws-range" min={1} max={12} value={packCols} onChange={(e) => setPackCols(Number(e.target.value))} />
                        </div>
                        {packFrames.length > 0 ? (
                            <Button block danger onClick={() => setPackFrames([])}>
                                清空已选帧 ({packFrames.length})
                            </Button>
                        ) : null}
                    </div>
                </>
            )}
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20, flexDirection: "column", gap: 16 }}>
            {mode === "slice" ? (
                !sheet ? (
                    <div style={{ maxWidth: 380, width: "100%" }}>
                        <ToolUploadDropzone
                            label="拖入 Sprite Sheet 精灵表"
                            hint="实时逐帧播放检查动画循环，并一键切分打包 ZIP"
                            onFiles={async (files) => {
                                if (!files[0]) return;
                                const loaded = await loadImageFromFile(files[0]);
                                setSheet({ ...loaded, name: files[0].name });
                                setFrameIdx(0);
                            }}
                        />
                    </div>
                ) : (
                    <>
                        <canvas ref={previewRef} style={{ width: 240, height: 240, objectFit: "contain", imageRendering: "pixelated", background: "var(--user-surface)", borderRadius: 10, border: "1px solid var(--user-border)" }} />
                        <div className="tool-ws-mono">
                            第 {(frameIdx % totalFrames) + 1} / {totalFrames} 帧 · 单帧 {Math.floor(sheet.width / cols)}×{Math.floor(sheet.height / rows)} px
                        </div>
                    </>
                )
            ) : !packFrames.length ? (
                <div style={{ color: "var(--user-ink-muted)", fontSize: 13 }}>请在左侧添加多张序列帧图片以合成精灵表。</div>
            ) : (
                <canvas ref={packCanvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain", imageRendering: "pixelated" }} />
            )}
        </div>
    );

    return (
        <ToolWorkspaceShell
            title="精灵表切图与序列帧"
            description="切分 Sprite Sheet 并播放动画，或将多张序列帧打包为精灵表。"
            panel={panel}
            stage={stage}
            getExportPayload={getExportPayload}
            exportDisabled={mode === "slice" ? !sheet : !packFrames.length}
            exportLabel={mode === "slice" ? "导出当前帧" : "导出合表 PNG"}
            extraActions={
                mode === "slice" && sheet ? (
                    <Button icon={<Archive className="size-4" />} onClick={() => void handleExportAllFramesZip()}>
                        切出全帧 ZIP
                    </Button>
                ) : null
            }
        />
    );
}
