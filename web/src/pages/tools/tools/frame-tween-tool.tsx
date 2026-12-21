import { App, Button } from "antd";
import { Archive } from "lucide-react";
import { zipSync } from "fflate";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, triggerBlobDownload, type ToolExportPayload } from "../tool-workspace-shell";

type Loaded = { img: HTMLImageElement; url: string; name: string; width: number; height: number };

function buildTweenFrames(a: HTMLImageElement, b: HTMLImageElement, intermediateCount: number): HTMLCanvasElement[] {
    const w = Math.min(512, a.naturalWidth);
    const h = Math.min(512, a.naturalHeight);
    const ca = document.createElement("canvas");
    ca.width = w;
    ca.height = h;
    ca.getContext("2d")?.drawImage(a, 0, 0, w, h);

    const cb = document.createElement("canvas");
    cb.width = w;
    cb.height = h;
    cb.getContext("2d")?.drawImage(b, 0, 0, w, h);

    const total = intermediateCount + 2;
    const frames: HTMLCanvasElement[] = [];
    for (let i = 0; i < total; i++) {
        const t = i / (total - 1);
        const f = document.createElement("canvas");
        f.width = w;
        f.height = h;
        const ctx = f.getContext("2d");
        if (!ctx) continue;
        ctx.clearRect(0, 0, w, h);
        ctx.globalAlpha = 1 - t;
        ctx.drawImage(ca, 0, 0);
        ctx.globalAlpha = t;
        ctx.drawImage(cb, 0, 0);
        ctx.globalAlpha = 1;
        frames.push(f);
    }
    return frames;
}

export default function FrameTweenTool() {
    const { message } = App.useApp();
    const [frameA, setFrameA] = useState<Loaded | null>(null);
    const [frameB, setFrameB] = useState<Loaded | null>(null);
    const [inBetween, setInBetween] = useState(4);
    const [fps, setFps] = useState(8);
    const [playIdx, setPlayIdx] = useState(0);
    const [generated, setGenerated] = useState<HTMLCanvasElement[]>([]);
    const previewRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        if (!frameA || !frameB) {
            setGenerated([]);
            return;
        }
        setGenerated(buildTweenFrames(frameA.img, frameB.img, inBetween));
    }, [frameA, frameB, inBetween]);

    useEffect(() => {
        if (!generated.length) return;
        const t = window.setInterval(() => setPlayIdx((i) => (i + 1) % generated.length), Math.max(40, Math.round(1000 / Math.max(1, fps))));
        return () => window.clearInterval(t);
    }, [fps, generated.length]);

    useEffect(() => {
        if (!generated.length || !previewRef.current) return;
        const curr = generated[playIdx % generated.length]!;
        const c = previewRef.current;
        c.width = curr.width;
        c.height = curr.height;
        const ctx = c.getContext("2d");
        ctx?.clearRect(0, 0, c.width, c.height);
        ctx?.drawImage(curr, 0, 0);
    }, [generated, playIdx]);

    const exportZip = async () => {
        if (!generated.length) return;
        const map: Record<string, Uint8Array> = {};
        for (let i = 0; i < generated.length; i++) {
            const blob = await canvasToBlob(generated[i]!, "image/png");
            map[`tween_${String(i + 1).padStart(2, "0")}.png`] = new Uint8Array(await blob.arrayBuffer());
        }
        const zipped = zipSync(map, { level: 6 });
        triggerBlobDownload(new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }), `tween-${generated.length}frames.zip`);
        message.success(`已打包导出 ${generated.length} 帧补间序列 ZIP`);
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!generated.length) return null;
        const fw = generated[0]!.width;
        const fh = generated[0]!.height;
        const sheet = document.createElement("canvas");
        sheet.width = fw * generated.length;
        sheet.height = fh;
        const ctx = sheet.getContext("2d");
        if (!ctx) return null;
        generated.forEach((f, i) => ctx.drawImage(f, i * fw, 0));
        const blob = await canvasToBlob(sheet, "image/png");
        return { blob, filename: `tween-sheet-${generated.length}f.png`, kind: "image", width: sheet.width, height: sheet.height };
    }, [generated]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone
                    label={frameA ? `起始帧：${frameA.name}` : "上传起始关键帧 (Frame A)"}
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setFrameA({ ...loaded, name: files[0].name });
                    }}
                />
                <ToolUploadDropzone
                    label={frameB ? `结束帧：${frameB.name}` : "上传结束关键帧 (Frame B)"}
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setFrameB({ ...loaded, name: files[0].name });
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>中间补帧数量</span>
                        <span className="tool-ws-mono">
                            {inBetween} 帧（总计 {inBetween + 2} 帧）
                        </span>
                    </div>
                    <input type="range" className="tool-ws-range" min={1} max={10} value={inBetween} onChange={(e) => setInBetween(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>播放帧率</span>
                        <span className="tool-ws-mono">{fps} FPS</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={2} max={24} value={fps} onChange={(e) => setFps(Number(e.target.value))} />
                </div>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20, flexDirection: "column", gap: 14 }}>
            {!generated.length ? (
                <div style={{ color: "var(--user-ink-muted)", fontSize: 13 }}>请在左侧分别上传起始帧与结束帧，系统将实时生成平滑中间补帧序列。</div>
            ) : (
                <>
                    <canvas ref={previewRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 280px)", objectFit: "contain" }} />
                    <div className="tool-ws-mono">
                        预览第 {(playIdx % generated.length) + 1} / {generated.length} 帧
                    </div>
                </>
            )}
        </div>
    );

    return (
        <ToolWorkspaceShell
            title="光流补帧"
            description="在首尾两帧之间平滑插值生成中间过渡帧，导出序列图与帧 ZIP。"
            panel={panel}
            stage={stage}
            getExportPayload={getExportPayload}
            exportDisabled={!generated.length}
            exportLabel="导出补帧序列图"
            extraActions={
                generated.length > 0 ? (
                    <Button icon={<Archive className="size-4" />} onClick={() => void exportZip()}>
                        导出帧 ZIP
                    </Button>
                ) : null
            }
        />
    );
}
