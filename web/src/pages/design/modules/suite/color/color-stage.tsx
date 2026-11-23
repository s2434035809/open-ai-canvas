import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button, Segmented } from "antd";
import { Maximize, Minus, Pause, Play, Plus } from "lucide-react";
import { cropGeometry, type ColorCrop, type ColorCube } from "./color-grading";
import { createColorRenderer, mediaSize, type ColorPreview, type ColorSource } from "./color-renderer";
import { ColorRange } from "./color-controls";

export function ColorStage({
    source,
    crop,
    cube,
    onFailure,
    onBackend,
    mode: controlledMode,
    zoom: controlledZoom,
    hideToolbar,
}: {
    source: ColorSource;
    crop: ColorCrop;
    cube?: ColorCube;
    onFailure: (message: string) => void;
    onBackend: (backend: "webgl2" | "canvas2d") => void;
    mode?: ColorPreview;
    zoom?: number;
    hideToolbar?: boolean;
}) {
    const [internalMode, setInternalMode] = useState<ColorPreview>("graded");
    const [split, setSplit] = useState(50);
    const [internalZoom, setInternalZoom] = useState(100);
    const mode = controlledMode ?? internalMode;
    const zoom = controlledZoom ?? internalZoom;
    const setMode = setInternalMode;
    const setZoom = setInternalZoom;
    const [position, setPosition] = useState(0);
    const [paused, setPaused] = useState(true);
    const frameHost = useRef<HTMLDivElement>(null);
    const renderer = useRef<ReturnType<typeof createColorRenderer> | undefined>(undefined);
    const callback = useRef({ onFailure, onBackend });
    const scheduleDraw = useRef<(() => void) | undefined>(undefined);
    const current = useRef({ crop, cube, mode, split });
    callback.current = { onFailure, onBackend };
    current.current = { crop, cube, mode, split };
    const { width, height } = mediaSize(source);
    const { outputWidth, outputHeight } = cropGeometry(width, height, crop);
    const video = source instanceof HTMLVideoElement ? source : undefined;

    useEffect(() => {
        const host = frameHost.current;
        if (!host) return;
        let frame: number | undefined;
        let videoFrame: number | undefined;
        const install = (forceSoftware = false) => {
            renderer.current?.dispose();
            const render = createColorRenderer({ forceSoftware });
            renderer.current = render;
            host.replaceChildren(render.canvas);
            callback.current.onBackend(render.backend);
            return render;
        };
        const draw = () => {
            frame = undefined;
            const settings = current.current;
            if (!settings.cube || (video && video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA)) return;
            const renderOptions = { mode: settings.mode, split: settings.split / 100, maxEdge: 1920 };
            try {
                const render = renderer.current ?? install();
                try {
                    render.draw(source, settings.crop, settings.cube, renderOptions);
                } catch (error) {
                    if (render.backend !== "webgl2") throw error;
                    install(true).draw(source, settings.crop, settings.cube, renderOptions);
                }
            } catch (error) {
                callback.current.onFailure(error instanceof Error ? error.message : "调色预览渲染失败");
                video?.pause();
            }
        };
        const requestDraw = () => {
            if (frame === undefined) frame = requestAnimationFrame(draw);
        };
        scheduleDraw.current = requestDraw;
        const queueVideo = () => {
            if (!video || video.paused || video.ended || videoFrame !== undefined) return;
            const next = () => {
                videoFrame = undefined;
                requestDraw();
                queueVideo();
            };
            videoFrame = typeof video.requestVideoFrameCallback === "function" ? video.requestVideoFrameCallback(next) : requestAnimationFrame(next);
        };
        const updatePosition = () => setPosition(video?.currentTime ?? 0);
        const updatePlayback = () => {
            setPaused(video?.paused ?? true);
            queueVideo();
            requestDraw();
        };
        video?.addEventListener("timeupdate", updatePosition);
        video?.addEventListener("seeked", requestDraw);
        video?.addEventListener("play", updatePlayback);
        video?.addEventListener("pause", updatePlayback);
        video?.addEventListener("ended", updatePlayback);
        requestDraw();
        updatePosition();
        updatePlayback();
        return () => {
            scheduleDraw.current = undefined;
            if (frame !== undefined) cancelAnimationFrame(frame);
            video?.removeEventListener("timeupdate", updatePosition);
            video?.removeEventListener("seeked", requestDraw);
            video?.removeEventListener("play", updatePlayback);
            video?.removeEventListener("pause", updatePlayback);
            video?.removeEventListener("ended", updatePlayback);
            if (videoFrame !== undefined) {
                if (video && typeof video.cancelVideoFrameCallback === "function") video.cancelVideoFrameCallback(videoFrame);
                else cancelAnimationFrame(videoFrame);
            }
            video?.pause();
            renderer.current?.dispose();
            renderer.current = undefined;
            host.replaceChildren();
        };
    }, [source, video]);

    useEffect(() => scheduleDraw.current?.(), [crop, cube, mode, split, source]);

    const togglePlayback = () => {
        if (!video) return;
        if (video.paused) {
            if (video.ended) video.currentTime = 0;
            void video.play().catch((error: Error) => callback.current.onFailure(error.message));
        } else video.pause();
    };

    return (
        <>
            {!hideToolbar ? (
                <div className="design-color-preview-toolbar">
                    <Segmented<ColorPreview>
                        aria-label="预览模式"
                        value={mode}
                        onChange={setMode}
                        options={[
                            { label: "原图", value: "original" },
                            { label: "调色后", value: "graded" },
                            { label: "对比", value: "split" },
                        ]}
                    />
                    <div className="design-color-inline design-color-zoom">
                        <Button size="small" aria-label="适应画面" title="适应画面" icon={<Maximize size={14} />} onClick={() => setZoom(100)} />
                        <Button size="small" aria-label="缩小" icon={<Minus size={14} />} disabled={zoom <= 25} onClick={() => setZoom((current) => current - 25)} />
                        <output aria-label="预览缩放">{zoom}%</output>
                        <Button size="small" aria-label="放大" icon={<Plus size={14} />} disabled={zoom >= 300} onClick={() => setZoom((current) => current + 25)} />
                    </div>
                </div>
            ) : null}
            <div className="design-color-viewport" aria-label="媒体预览">
                <div className="design-color-viewport-inner">
                    <div className="design-color-preview" style={{ "--design-color-zoom": zoom / 100, "--design-color-ratio": outputWidth / outputHeight } as CSSProperties}>
                        <div className="design-color-frame" role="img" aria-label={mode === "split" ? "左侧原片，右侧调色预览" : mode === "original" ? "原片预览" : "调色预览"} ref={frameHost} />
                        {!cube && (
                            <span className="design-color-render-pending" role="status">
                                正在读取调色预设…
                            </span>
                        )}
                        {cube && mode === "split" && (
                            <div className="design-color-split" style={{ "--design-color-split": `${split}%` } as CSSProperties}>
                                <span className="design-color-split-label">原片</span>
                                <span className="design-color-split-label">调色后</span>
                                <div aria-hidden="true" className="design-color-split-line">
                                    <span>↔</span>
                                </div>
                                <input aria-label="分屏对比位置" type="range" min={0} max={100} value={split} onChange={(event) => setSplit(event.currentTarget.valueAsNumber)} />
                            </div>
                        )}
                    </div>
                </div>
            </div>
            {video && (
                <div className="design-color-playback">
                    <Button aria-label={paused ? "播放视频" : "暂停视频"} title={paused ? "播放视频" : "暂停视频"} icon={paused ? <Play size={15} /> : <Pause size={15} />} onClick={togglePlayback} />
                    <ColorRange
                        label={`视频时间 / ${video.duration.toFixed(2)} 秒`}
                        min={0}
                        max={video.duration}
                        step={0.01}
                        value={position}
                        unit=" 秒"
                        onChange={(next) => {
                            video.currentTime = next;
                            setPosition(next);
                        }}
                    />
                </div>
            )}
        </>
    );
}
