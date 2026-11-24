import { useEffect, useRef, useState } from "react";
import { keyAgentAvatarPixels } from "@/lib/canvas/agent-avatar-chroma-key";
import { observeCanvasGestureActive } from "@/lib/canvas/canvas-live-viewport";

/**
 * 绿幕形象视频：每帧把视频画到画布上做抠像。抠像在主线程逐像素处理，开销不小，
 * 所以 paused（入口被面板挡住时）和页面隐藏时都不处理帧，也暂停视频解码。
 */
export function AgentAvatarVideo({
    src,
    loop = true,
    paused = false,
    pauseDuringCanvasGesture = false,
    onReady,
    onError,
    className,
}: {
    src: string;
    loop?: boolean;
    paused?: boolean;
    pauseDuringCanvasGesture?: boolean;
    onReady?: (src: string) => void;
    onError?: () => void;
    className?: string;
}) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const errorRef = useRef(onError);
    errorRef.current = onError;
    // 抠色依赖 getImageData。跨源媒体一旦没拿到 CORS 授权，drawImage 之后画布会被
    // 标记为污染，读取像素抛 SecurityError。此时既不能继续用 canvas（会冻在绿底帧上），
    // 也不能直接播原始视频（就是绿幕本身），只能上报失败让调用方换成 FluidOrb。
    const [keyingFailed, setKeyingFailed] = useState(false);
    useEffect(() => setKeyingFailed(false), [src]);
    const readyRef = useRef(onReady);
    readyRef.current = onReady;
    const readySourceRef = useRef("");

    useEffect(() => {
        if (keyingFailed) return;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d", { willReadFrequently: true });
        if (!video || !canvas || !context) return;
        if (paused) {
            video.pause();
            return;
        }
        let animationFrame = 0;
        let videoFrame = 0;
        let disposed = false;
        let canvasBusy = false;
        let lastFrameTime = -1;
        let keyingDisabled = false;
        const drawFrame = () => {
            if (keyingDisabled) return;
            if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth <= 0 || video.videoHeight <= 0 || video.currentTime === lastFrameTime) return;
            lastFrameTime = video.currentTime;
            const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight));
            const width = Math.max(1, Math.round(video.videoWidth * scale));
            const height = Math.max(1, Math.round(video.videoHeight * scale));
            if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width;
                canvas.height = height;
            }
            context.drawImage(video, 0, 0, width, height);
            let image: ImageData;
            try {
                image = context.getImageData(0, 0, width, height);
            } catch {
                // 画布被污染后无法恢复，继续循环只会每帧抛错，也没法再抠色。
                keyingDisabled = true;
                setKeyingFailed(true);
                errorRef.current?.();
                return;
            }
            if (!keyAgentAvatarPixels(image.data, width, height)) {
                keyingDisabled = true;
                setKeyingFailed(true);
                errorRef.current?.();
                return;
            }
            context.putImageData(image, 0, 0);
            // 首帧完成抠像后才撤掉占位，loadeddata 仍可能早于画布绘制。
            if (readySourceRef.current !== src) {
                readySourceRef.current = src;
                readyRef.current?.(src);
            }
        };
        const scheduleFrame = () => {
            if (disposed || canvasBusy || document.hidden) return;
            if (typeof video.requestVideoFrameCallback === "function") {
                videoFrame = video.requestVideoFrameCallback(() => {
                    drawFrame();
                    scheduleFrame();
                });
            } else {
                animationFrame = requestAnimationFrame(() => {
                    drawFrame();
                    scheduleFrame();
                });
            }
        };
        const cancelFrame = () => {
            if (animationFrame) cancelAnimationFrame(animationFrame);
            if (videoFrame && typeof video.cancelVideoFrameCallback === "function") video.cancelVideoFrameCallback(videoFrame);
            animationFrame = 0;
            videoFrame = 0;
        };
        const updatePlayback = () => {
            cancelFrame();
            if (canvasBusy || document.hidden) {
                video.pause();
                return;
            }
            if (video.ended && !video.loop) return;
            void video.play().catch(() => undefined);
            scheduleFrame();
        };
        document.addEventListener("visibilitychange", updatePlayback);
        const stopObserving = pauseDuringCanvasGesture
            ? observeCanvasGestureActive(video.ownerDocument, (active) => {
                  canvasBusy = active;
                  updatePlayback();
              })
            : undefined;
        if (!stopObserving) updatePlayback();
        return () => {
            disposed = true;
            cancelFrame();
            stopObserving?.();
            document.removeEventListener("visibilitychange", updatePlayback);
        };
    }, [src, keyingFailed, paused, pauseDuringCanvasGesture]);

    return (
        <>
            <canvas
                ref={canvasRef}
                className={className ?? "canvas-agent-keyed-video"}
                style={keyingFailed ? { display: "none" } : { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", pointerEvents: "none", userSelect: "none" }}
                aria-hidden="true"
            />
            <video
                ref={videoRef}
                crossOrigin="anonymous"
                src={src}
                muted
                loop={loop}
                playsInline
                preload="auto"
                aria-hidden="true"
                draggable={false}
                onError={() => errorRef.current?.()}
                className="canvas-agent-video-source"
                style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
            />
        </>
    );
}
