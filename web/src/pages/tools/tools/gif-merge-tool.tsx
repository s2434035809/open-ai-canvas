import { App, Button } from "antd";
import { Archive, ArrowDown, ArrowUp, Pause, Play, Trash2 } from "lucide-react";
import { zipSync } from "fflate";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, triggerBlobDownload, type ToolExportPayload } from "../tool-workspace-shell";

type AnimFrame = { id: string; name: string; img: HTMLImageElement; url: string; width: number; height: number };

export default function GifMergeTool() {
    const { message } = App.useApp();
    const [frames, setFrames] = useState<AnimFrame[]>([]);
    const [fps, setFps] = useState(10);
    const [playing, setPlaying] = useState(true);
    const [idx, setIdx] = useState(0);
    const previewRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        if (!frames.length || !playing) return;
        const t = window.setInterval(() => setIdx((i) => (i + 1) % frames.length), Math.max(30, Math.round(1000 / Math.max(1, fps))));
        return () => window.clearInterval(t);
    }, [fps, frames.length, playing]);

    useEffect(() => {
        if (!frames.length || !previewRef.current) return;
        const frame = frames[idx % frames.length]!;
        const c = previewRef.current;
        c.width = frame.width;
        c.height = frame.height;
        const ctx = c.getContext("2d");
        ctx?.clearRect(0, 0, c.width, c.height);
        ctx?.drawImage(frame.img, 0, 0);
    }, [frames, idx]);

    const handleAdd = async (files: File[]) => {
        const added: AnimFrame[] = [];
        for (const f of files) {
            if (!f.type.startsWith("image/")) continue;
            const loaded = await loadImageFromFile(f);
            added.push({ id: `${f.name}-${Math.random()}`, name: f.name, ...loaded });
        }
        setFrames((prev) => [...prev, ...added]);
    };

    const move = (i: number, delta: number) => {
        setFrames((prev) => {
            const target = i + delta;
            if (target < 0 || target >= prev.length) return prev;
            const next = [...prev];
            const [item] = next.splice(i, 1);
            next.splice(target, 0, item!);
            return next;
        });
    };

    const exportZip = async () => {
        if (!frames.length) return;
        const map: Record<string, Uint8Array> = {};
        const tmp = document.createElement("canvas");
        for (let i = 0; i < frames.length; i++) {
            const f = frames[i]!;
            tmp.width = f.width;
            tmp.height = f.height;
            tmp.getContext("2d")?.drawImage(f.img, 0, 0);
            const blob = await canvasToBlob(tmp, "image/png");
            map[`frame_${String(i + 1).padStart(3, "0")}.png`] = new Uint8Array(await blob.arrayBuffer());
        }
        const zipped = zipSync(map, { level: 6 });
        triggerBlobDownload(new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }), "ordered-frames.zip");
        message.success(`已导出排序后的 ${frames.length} 帧 ZIP`);
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!frames.length) return null;
        const maxW = Math.max(...frames.map((f) => f.width));
        const maxH = Math.max(...frames.map((f) => f.height));
        const sheet = document.createElement("canvas");
        sheet.width = maxW * frames.length;
        sheet.height = maxH;
        const ctx = sheet.getContext("2d");
        if (!ctx) return null;
        frames.forEach((f, i) => ctx.drawImage(f.img, i * maxW + Math.round((maxW - f.width) / 2), Math.round((maxH - f.height) / 2)));
        const blob = await canvasToBlob(sheet, "image/png");
        return { blob, filename: `merged-sequence-${frames.length}f.png`, kind: "image", width: sheet.width, height: sheet.height };
    }, [frames]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone multiple label="添加多张序列帧或 GIF 图" hint="自由调整播放顺序与帧率，一键合并为透明序列图或打包 ZIP" onFiles={handleAdd} />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>播放速度</span>
                        <span className="tool-ws-mono">{fps} FPS</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={1} max={30} value={fps} onChange={(e) => setFps(Number(e.target.value))} />
                </div>
                <Button block icon={playing ? <Pause className="size-4" /> : <Play className="size-4" />} disabled={!frames.length} onClick={() => setPlaying((p) => !p)}>
                    {playing ? "暂停预览" : "播放动画"}
                </Button>
            </div>

            {frames.length > 0 ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>帧顺序 ({frames.length})</span>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 300, overflowY: "auto" }}>
                        {frames.map((f, i) => (
                            <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 6px", borderRadius: 6, background: "var(--user-surface-muted)", fontSize: 12 }}>
                                <img src={f.url} alt="" style={{ width: 26, height: 26, objectFit: "cover", borderRadius: 4 }} />
                                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                                <Button size="small" type="text" icon={<ArrowUp className="size-3" />} onClick={() => move(i, -1)} />
                                <Button size="small" type="text" icon={<ArrowDown className="size-3" />} onClick={() => move(i, 1)} />
                                <Button size="small" type="text" icon={<Trash2 className="size-3" />} onClick={() => setFrames((prev) => prev.filter((x) => x.id !== f.id))} />
                            </div>
                        ))}
                    </div>
                </div>
            ) : null}
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20, flexDirection: "column", gap: 14 }}>
            {!frames.length ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone multiple label="拖入多张动画帧排序合并" hint="支持实时预览循环动画并导出透明横向序列图" onFiles={handleAdd} />
                </div>
            ) : (
                <>
                    <canvas ref={previewRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 280px)", objectFit: "contain" }} />
                    <div className="tool-ws-mono">
                        第 {(idx % frames.length) + 1} / {frames.length} 帧
                    </div>
                </>
            )}
        </div>
    );

    return (
        <ToolWorkspaceShell
            title="GIF 排序合并"
            description="排序多帧动画、实时调速播放并导出透明序列图与帧 ZIP。"
            panel={panel}
            stage={stage}
            getExportPayload={getExportPayload}
            exportDisabled={!frames.length}
            exportLabel="导出横向序列图"
            extraActions={
                frames.length > 0 ? (
                    <Button icon={<Archive className="size-4" />} onClick={() => void exportZip()}>
                        导出帧 ZIP
                    </Button>
                ) : null
            }
        />
    );
}
