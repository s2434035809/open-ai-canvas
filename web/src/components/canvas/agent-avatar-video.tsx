import { useEffect, useRef, useState } from "react";

export function AgentAvatarVideo({ src, loop = true, onError, className }: { src: string; loop?: boolean; onError?: () => void; className?: string }) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const errorRef = useRef(onError);
    errorRef.current = onError;
    // 抠色依赖 getImageData。跨源媒体一旦没拿到 CORS 授权，drawImage 之后画布会被
    // 标记为污染，读取像素抛 SecurityError。此时既不能继续用 canvas（会冻在绿底帧上），
    // 也不能直接播原始视频（就是绿幕本身），只能上报失败让调用方换成 FluidOrb。
    const [keyingFailed, setKeyingFailed] = useState(false);
    useEffect(() => setKeyingFailed(false), [src]);

    useEffect(() => {
        if (keyingFailed) return;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d", { willReadFrequently: true });
        if (!video || !canvas || !context) return;
        let animationFrame = 0;
        let videoFrame = 0;
        let disposed = false;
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
            const pixels = image.data;
            for (let index = 0; index < pixels.length; index += 4) {
                const red = pixels[index];
                const green = pixels[index + 1];
                const blue = pixels[index + 2];
                const greenLead = green - Math.max(red, blue);
                if (green > 70 && greenLead > 12 && green > red * 1.12 && green > blue * 1.08) {
                    const opacity = Math.max(0, Math.min(1, (38 - greenLead) / 26));
                    pixels[index + 1] = Math.max(red, blue, green - Math.round((1 - opacity) * greenLead * 0.75));
                    pixels[index + 3] = Math.round(pixels[index + 3] * opacity);
                }
            }
            context.putImageData(image, 0, 0);
        };
        const scheduleFrame = () => {
            if (disposed) return;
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
        drawFrame();
        scheduleFrame();
        return () => {
            disposed = true;
            if (animationFrame) cancelAnimationFrame(animationFrame);
            if (videoFrame && typeof video.cancelVideoFrameCallback === "function") video.cancelVideoFrameCallback(videoFrame);
        };
    }, [src, keyingFailed]);

    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        video.loop = loop;
        if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) void video.play().catch(() => undefined);
    }, [src, loop]);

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
                autoPlay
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
