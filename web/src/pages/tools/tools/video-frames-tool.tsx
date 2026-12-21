import { App, Button } from "antd";
import { Archive, Film } from "lucide-react";
import { zipSync } from "fflate";
import { useCallback, useEffect, useState } from "react";

import { canvasToBlob, ToolUploadDropzone, ToolWorkspaceShell, triggerBlobDownload, type ToolExportPayload } from "../tool-workspace-shell";

type ExtractedFrame = { timeSec: number; dataUrl: string; width: number; height: number; selected: boolean };

export default function VideoFramesTool() {
    const { message } = App.useApp();
    const [videoUrl, setVideoUrl] = useState("");
    const [videoName, setVideoName] = useState("");
    const [frameCount, setFrameCount] = useState(12);
    const [extracting, setExtracting] = useState(false);
    const [frames, setFrames] = useState<ExtractedFrame[]>([]);

    useEffect(() => {
        return () => {
            if (videoUrl) URL.revokeObjectURL(videoUrl);
        };
    }, [videoUrl]);

    const extractFrames = async (url: string, count: number) => {
        setExtracting(true);
        try {
            const video = document.createElement("video");
            video.src = url;
            video.muted = true;
            video.playsInline = true;
            await new Promise<void>((resolve, reject) => {
                video.onloadedmetadata = () => resolve();
                video.onerror = () => reject(new Error("无法读取该视频格式"));
            });
            const duration = Math.max(0.1, video.duration || 1);
            const scale = Math.min(1, 512 / Math.max(video.videoWidth || 512, video.videoHeight || 512));
            const w = Math.max(1, Math.round((video.videoWidth || 512) * scale));
            const h = Math.max(1, Math.round((video.videoHeight || 512) * scale));
            const c = document.createElement("canvas");
            c.width = w;
            c.height = h;
            const ctx = c.getContext("2d");
            if (!ctx) return;

            const out: ExtractedFrame[] = [];
            for (let i = 0; i < count; i++) {
                const t = count === 1 ? 0 : (duration * i) / (count - 1);
                video.currentTime = Math.min(duration - 0.01, Math.max(0, t));
                await new Promise<void>((resolve) => {
                    video.onseeked = () => resolve();
                });
                ctx.drawImage(video, 0, 0, w, h);
                out.push({ timeSec: t, dataUrl: c.toDataURL("image/png"), width: w, height: h, selected: true });
            }
            setFrames(out);
            message.success(`已成功抽取 ${out.length} 帧`);
        } catch (err) {
            message.error(err instanceof Error ? err.message : "抽帧失败");
        } finally {
            setExtracting(false);
        }
    };

    const selectedFrames = frames.filter((f) => f.selected);

    const exportZip = async () => {
        if (!selectedFrames.length) return;
        const map: Record<string, Uint8Array> = {};
        for (let i = 0; i < selectedFrames.length; i++) {
            const res = await fetch(selectedFrames[i]!.dataUrl);
            map[`vframe_${String(i + 1).padStart(3, "0")}.png`] = new Uint8Array(await res.arrayBuffer());
        }
        const zipped = zipSync(map, { level: 6 });
        triggerBlobDownload(new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }), `${videoName.replace(/\.[^/.]+$/, "") || "video"}-frames.zip`);
        message.success(`已打包导出 ${selectedFrames.length} 帧 ZIP`);
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!selectedFrames.length) return null;
        const cols = Math.min(6, selectedFrames.length);
        const rows = Math.ceil(selectedFrames.length / cols);
        const fw = selectedFrames[0]!.width;
        const fh = selectedFrames[0]!.height;
        const sheet = document.createElement("canvas");
        sheet.width = fw * cols;
        sheet.height = fh * rows;
        const ctx = sheet.getContext("2d");
        if (!ctx) return null;
        for (let i = 0; i < selectedFrames.length; i++) {
            const img = new Image();
            img.src = selectedFrames[i]!.dataUrl;
            await new Promise<void>((r) => {
                img.onload = () => r();
            });
            ctx.drawImage(img, (i % cols) * fw, Math.floor(i / cols) * fh);
        }
        const blob = await canvasToBlob(sheet, "image/png");
        return { blob, filename: `${videoName.replace(/\.[^/.]+$/, "") || "video"}-sheet.png`, kind: "image", width: sheet.width, height: sheet.height };
    }, [selectedFrames, videoName]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone
                    accept="video/*"
                    label={videoName || "上传 MP4 / WebM 视频抽帧"}
                    hint="纯浏览器原生解码，无需上传服务器"
                    onFiles={(files) => {
                        const f = files[0];
                        if (!f) return;
                        const url = URL.createObjectURL(f);
                        setVideoUrl(url);
                        setVideoName(f.name);
                        void extractFrames(url, frameCount);
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>均匀抽取帧数</span>
                        <span className="tool-ws-mono">{frameCount} 帧</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={4} max={36} value={frameCount} onChange={(e) => setFrameCount(Number(e.target.value))} />
                </div>
                <Button type="primary" block loading={extracting} disabled={!videoUrl} icon={<Film className="size-4" />} onClick={() => void extractFrames(videoUrl, frameCount)}>
                    重新抽帧
                </Button>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas" style={{ padding: 20, alignItems: "flex-start", overflowY: "auto" }}>
            {!frames.length ? (
                <div style={{ maxWidth: 380, width: "100%", margin: "auto" }}>
                    <ToolUploadDropzone
                        accept="video/*"
                        label="拖入视频一键抽取序列帧"
                        hint="可自由点击剔除多余帧，导出精灵序列图或单帧 ZIP"
                        onFiles={(files) => {
                            const f = files[0];
                            if (!f) return;
                            const url = URL.createObjectURL(f);
                            setVideoUrl(url);
                            setVideoName(f.name);
                            void extractFrames(url, frameCount);
                        }}
                    />
                </div>
            ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10, width: "100%" }}>
                    {frames.map((frame, i) => (
                        <button
                            key={i}
                            type="button"
                            onClick={() => setFrames((prev) => prev.map((it, idx) => (idx === i ? { ...it, selected: !it.selected } : it)))}
                            style={{
                                padding: 6,
                                borderRadius: 8,
                                border: frame.selected ? "2px solid var(--miora-brand, #fa7014)" : "1px solid var(--user-border)",
                                background: "var(--user-surface)",
                                opacity: frame.selected ? 1 : 0.42,
                                cursor: "pointer",
                                textAlign: "left",
                            }}
                        >
                            <img src={frame.dataUrl} alt="" style={{ width: "100%", aspectRatio: "16/9", objectFit: "cover", borderRadius: 4, display: "block" }} />
                            <div className="tool-ws-mono" style={{ marginTop: 4 }}>
                                #{i + 1} · {frame.timeSec.toFixed(2)}s
                            </div>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );

    return (
        <ToolWorkspaceShell
            title="视频转序列帧"
            description="按时间精准抽取视频帧，勾选筛选并导出游戏序列图或帧 ZIP。"
            panel={panel}
            stage={stage}
            getExportPayload={getExportPayload}
            exportDisabled={!selectedFrames.length}
            exportLabel="导出序列图 PNG"
            extraActions={
                selectedFrames.length > 0 ? (
                    <Button icon={<Archive className="size-4" />} onClick={() => void exportZip()}>
                        导出 {selectedFrames.length} 帧 ZIP
                    </Button>
                ) : null
            }
        />
    );
}
