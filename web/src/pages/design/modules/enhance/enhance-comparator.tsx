import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type CSSProperties } from "react";
import { Button } from "antd";
import { ArrowLeftRight, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { IconButton } from "@/components/ui/base/buttons";
import { enhanceComparisonLayout, fitEnhanceView, panEnhanceView, zoomEnhanceView, type EnhanceCompareMode, type EnhanceView } from "./enhance-model";
import type { EnhanceMedia } from "./enhance-media";

export type EnhanceComparatorHandle = { fit: () => void; actualSize: () => void };
type Props = { source: EnhanceMedia; result?: EnhanceMedia; mode: EnhanceCompareMode; refreshKey: number; onPlaybackError: (message: string) => void };

/** Both sides render one shared transform; no independent zoom or pan state exists. */
export const EnhanceComparator = forwardRef<EnhanceComparatorHandle, Props>(function EnhanceComparator({ source, result, mode, refreshKey, onPlaybackError }, ref) {
    const viewport = useRef<HTMLDivElement>(null);
    const beforeVideo = useRef<HTMLVideoElement>(null);
    const afterVideo = useRef<HTMLVideoElement>(null);
    const drag = useRef<{ id: number; x: number; y: number } | null>(null);
    const [view, setView] = useState<EnhanceView>({ zoom: 1, x: 0, y: 0 });
    const [fitMode, setFitMode] = useState(true);
    const [panning, setPanning] = useState(false);
    const [split, setSplit] = useState(50);
    const [originalHeld, setOriginalHeld] = useState(false);
    const [playing, setPlaying] = useState(false);
    const [time, setTime] = useState(0);
    const [audioSide, setAudioSide] = useState<"before" | "after" | "mute">("before");
    const [playbackError, setPlaybackError] = useState("");
    const [waiting, setWaiting] = useState(false);
    const width = result?.width || source.width,
        height = result?.height || source.height;
    const layout = enhanceComparisonLayout(result ? mode : "result", split, originalHeld);
    const sideBySide = Boolean(result && mode === "side");

    const fit = useCallback(() => {
        const element = viewport.current;
        if (!element) return;
        setView(fitEnhanceView(width, height, element.clientWidth / (sideBySide ? 2 : 1), element.clientHeight));
    }, [width, height, sideBySide]);
    useImperativeHandle(
        ref,
        () => ({
            fit: () => {
                setFitMode(true);
                fit();
            },
            actualSize: () => {
                setFitMode(false);
                setView({ zoom: 1, x: 0, y: 0 });
            },
        }),
        [fit],
    );

    useEffect(() => {
        setFitMode(true);
        fit();
    }, [source.id, result?.id, refreshKey, fit]);
    useEffect(() => {
        const element = viewport.current;
        if (!element) return;
        const observer = new ResizeObserver(() => {
            if (fitMode) fit();
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [fit, fitMode]);
    useEffect(() => {
        const element = viewport.current;
        if (!element) return;
        const wheel = (event: WheelEvent) => {
            event.preventDefault();
            event.stopPropagation();
            setFitMode(false);
            setView((current) => zoomEnhanceView(current, current.zoom * Math.exp(-event.deltaY * 0.0015)));
        };
        element.addEventListener("wheel", wheel, { passive: false });
        return () => element.removeEventListener("wheel", wheel);
    }, []);
    useEffect(() => {
        const down = (event: KeyboardEvent) => {
            if (event.code !== "Space" || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
            if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input, textarea, select, button, [role=dialog], [role=textbox]"))) return;
            event.preventDefault();
            setOriginalHeld(true);
        };
        const up = (event: KeyboardEvent) => {
            if (event.code === "Space") setOriginalHeld(false);
        };
        const clear = () => setOriginalHeld(false);
        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        window.addEventListener("blur", clear);
        return () => {
            window.removeEventListener("keydown", down);
            window.removeEventListener("keyup", up);
            window.removeEventListener("blur", clear);
        };
    }, []);

    useEffect(() => {
        setPlaying(false);
        setTime(0);
        setPlaybackError("");
        setWaiting(false);
        beforeVideo.current?.pause();
        afterVideo.current?.pause();
    }, [source.id, result?.id, refreshKey]);

    const pauseBoth = useCallback(() => {
        beforeVideo.current?.pause();
        afterVideo.current?.pause();
        setPlaying(false);
    }, []);
    useEffect(() => pauseBoth, [pauseBoth]);
    const playbackFailure = useCallback(
        (message: string) => {
            pauseBoth();
            setPlaybackError(message);
            onPlaybackError(message);
        },
        [onPlaybackError, pauseBoth],
    );
    const duration = Math.min(source.durationMs || 0, result?.durationMs || source.durationMs || 0) / 1000;

    const togglePlay = async () => {
        if (playing) {
            pauseBoth();
            return;
        }
        const videos = [beforeVideo.current, afterVideo.current].filter((video): video is HTMLVideoElement => Boolean(video));
        if (!videos.length) return;
        setPlaybackError("");
        const nextTime = duration && time >= duration - 0.05 ? 0 : time;
        for (const video of videos) video.currentTime = nextTime;
        try {
            await Promise.all(videos.map((video) => video.play()));
            setPlaying(true);
        } catch {
            playbackFailure("视频播放失败，请检查格式后重试");
        }
    };
    const syncTime = () => {
        const before = beforeVideo.current,
            after = afterVideo.current;
        if (!before) return;
        setTime(before.currentTime);
        if (after && Math.abs(after.currentTime - before.currentTime) > 0.12) after.currentTime = before.currentTime;
        if (duration && before.currentTime >= duration - 0.025) pauseBoth();
    };
    const seek = (seconds: number) => {
        for (const video of [beforeVideo.current, afterVideo.current]) if (video) video.currentTime = seconds;
        setTime(seconds);
    };
    const imageStyle: CSSProperties = { width, height, transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.zoom})` };

    const renderMedia = (media: EnhanceMedia, side: "before" | "after") =>
        media.kind === "image" ? (
            <img
                key={`${side}:${media.id}:${refreshKey}`}
                className="enhance-comparison-raster"
                src={media.url}
                alt={side === "before" ? "增强前原图" : "增强后结果"}
                style={imageStyle}
                draggable={false}
                onError={() => onPlaybackError("图片预览加载失败，可点击刷新重试")}
            />
        ) : (
            <video
                key={`${side}:${media.id}:${refreshKey}`}
                ref={side === "before" ? beforeVideo : afterVideo}
                className="enhance-comparison-raster"
                src={media.url}
                style={imageStyle}
                playsInline
                preload="auto"
                muted={audioSide !== side}
                onTimeUpdate={side === "before" ? syncTime : undefined}
                onEnded={pauseBoth}
                onError={() => playbackFailure(`${side === "before" ? "原视频" : "增强后视频"}加载失败`)}
                onWaiting={() => {
                    if (playing) {
                        setWaiting(true);
                        beforeVideo.current?.pause();
                        afterVideo.current?.pause();
                    }
                }}
                onCanPlay={() => {
                    if (!waiting || !playing) return;
                    const videos = [beforeVideo.current, afterVideo.current].filter((video): video is HTMLVideoElement => Boolean(video));
                    if (videos.every((video) => video.readyState >= 3)) {
                        setWaiting(false);
                        void Promise.all(videos.map((video) => video.play())).catch(() => playbackFailure("同步播放恢复失败，请重新播放"));
                    }
                }}
            />
        );

    return (
        <div className={`enhance-comparator${panning ? " is-panning" : ""}`}>
            <div
                ref={viewport}
                className={`enhance-comparison-viewport${sideBySide ? " is-side-by-side" : ""}`}
                aria-label="增强前后对比舞台，滚轮缩放，拖拽平移，按住空格查看原图"
                tabIndex={0}
                onPointerDown={(event) => {
                    if (event.button !== 0 || (event.target instanceof HTMLElement && event.target.closest("button, input, [role=slider]"))) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
                    setPanning(true);
                    setFitMode(false);
                }}
                onPointerMove={(event) => {
                    const previous = drag.current;
                    if (!previous || previous.id !== event.pointerId) return;
                    setView((current) => panEnhanceView(current, event.clientX - previous.x, event.clientY - previous.y));
                    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
                }}
                onPointerUp={(event) => {
                    if (drag.current?.id === event.pointerId) {
                        drag.current = null;
                        setPanning(false);
                        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
                    }
                }}
                onPointerCancel={() => {
                    drag.current = null;
                    setPanning(false);
                }}
                onLostPointerCapture={() => {
                    drag.current = null;
                    setPanning(false);
                }}
            >
                {source.kind === "video" ? (
                    // Keep both players mounted across comparison changes so playback cannot drift on remount.
                    <>
                        <div className={`enhance-comparison-layer is-after${sideBySide ? " is-right-pane" : ""}`} style={layout.mode === "original" || !result ? { visibility: "hidden" } : undefined}>
                            {result ? renderMedia(result, "after") : null}
                        </div>
                        <div
                            className={`enhance-comparison-layer is-before${sideBySide && !originalHeld ? " is-left-pane" : ""}`}
                            style={layout.mode === "split" && result ? { clipPath: layout.beforeClip } : layout.mode === "result" && result ? { visibility: "hidden" } : undefined}
                        >
                            {renderMedia(source, "before")}
                        </div>
                    </>
                ) : sideBySide ? (
                    <>
                        <div className="enhance-comparison-pane">{renderMedia(source, "before")}</div>
                        <div className="enhance-comparison-pane">{renderMedia(originalHeld ? source : result!, originalHeld ? "before" : "after")}</div>
                    </>
                ) : (
                    <>
                        <div className="enhance-comparison-layer">{renderMedia(result && layout.mode !== "original" ? result : source, result && layout.mode !== "original" ? "after" : "before")}</div>
                        {result && layout.mode === "split" ? (
                            <div className="enhance-comparison-layer" style={{ clipPath: layout.beforeClip }}>
                                {renderMedia(source, "before")}
                            </div>
                        ) : null}
                    </>
                )}
                {result && layout.mode === "split" ? (
                    <button
                        type="button"
                        className="enhance-split-handle"
                        style={{ left: `${layout.split}%` }}
                        role="slider"
                        aria-label="前后对比分界"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(split)}
                        onPointerDown={(event) => {
                            event.stopPropagation();
                            event.currentTarget.setPointerCapture(event.pointerId);
                        }}
                        onPointerMove={(event) => {
                            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                            const bounds = viewport.current!.getBoundingClientRect();
                            setSplit(Math.max(0, Math.min(100, ((event.clientX - bounds.left) / bounds.width) * 100)));
                        }}
                        onPointerUp={(event) => {
                            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
                        }}
                        onKeyDown={(event) => {
                            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                            event.preventDefault();
                            setSplit(event.key === "Home" ? 0 : event.key === "End" ? 100 : Math.max(0, Math.min(100, split + (event.key === "ArrowLeft" ? -2 : 2))));
                        }}
                    >
                        <span>
                            <ArrowLeftRight size={16} strokeWidth={1.75} aria-hidden />
                        </span>
                    </button>
                ) : null}
                <div className="enhance-comparison-labels" aria-hidden>
                    {layout.mode !== "result" || !result ? <span>{source.kind === "video" ? "原片" : "原图"}</span> : <span />}
                    {result && layout.mode !== "original" ? <span>增强后</span> : null}
                </div>
            </div>
            <div className="enhance-view-meta">
                <span>{Math.round(view.zoom * 100)}% · 滚轮缩放 / 拖拽平移</span>
                <span>{originalHeld ? "正在查看原图" : "按住空格看原图"}</span>
            </div>
            {source.kind === "video" ? (
                <div className="enhance-video-controls">
                    <IconButton icon={playing ? Pause : Play} aria-label={playing ? "暂停双视频" : "同步播放双视频"} title={playing ? "暂停" : "同步播放"} onClick={() => void togglePlay()} />
                    <input type="range" min={0} max={duration || 0.001} step={0.01} value={Math.min(time, duration)} aria-label="双视频同步播放进度" onChange={(event) => seek(Number(event.target.value))} />
                    <span>
                        {time.toFixed(1)} / {duration.toFixed(1)}s
                    </span>
                    <Button
                        size="small"
                        type="text"
                        icon={audioSide === "mute" ? <VolumeX size={14} strokeWidth={1.75} /> : <Volume2 size={14} strokeWidth={1.75} />}
                        onClick={() => setAudioSide((current) => (current === "before" && result ? "after" : current === "mute" ? "before" : "mute"))}
                        title="切换音轨，检查增强前后音频是否保留"
                    >
                        {audioSide === "before" ? "原片音轨" : audioSide === "after" ? "结果音轨" : "静音"}
                    </Button>
                    {waiting ? <span role="status">等待两侧缓冲</span> : null}
                    {playbackError ? (
                        <span className="enhance-inline-error" role="alert">
                            {playbackError}
                        </span>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
});
