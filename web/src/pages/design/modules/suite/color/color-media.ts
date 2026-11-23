import { loadRasterImage } from "@/lib/image-raster";
import { getResourceBlob, resourceIdFromStorageKey, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import type { DesignHandoffItem } from "@/pages/design/shared/use-design-handoff-store";
import { ColorGradingParamsSchema, DEFAULT_COLOR_GRADING, type ColorCrop, type ColorCube, type ColorGradingParams } from "./color-grading";
import { createColorRenderer, mediaSize, type ColorSource } from "./color-renderer";

type MediaKind = "image" | "video";
type MediaResource = { kind: MediaKind; name: string; storageKey: string };
type LutResource = { name: string; storageKey: string };
export type ColorProject = { source?: MediaResource; customLut?: LutResource; params: ColorGradingParams };
export type ColorMediaInput = { kind: MediaKind; name: string; file?: File; storageKey?: string; url?: string };
export type ColorMedia = { element: ColorSource; blob: Blob; url: string; release(): void };

export function newColorProject(): ColorProject {
    return { params: DEFAULT_COLOR_GRADING };
}

export function readColorProject(value: unknown): ColorProject {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("调色工程格式错误");
    const record = value as Record<string, unknown>;
    const params = ColorGradingParamsSchema.parse(record.params);
    const readResource = (input: unknown) => {
        if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("调色工程素材格式错误");
        const resource = input as Record<string, unknown>;
        const id = typeof resource.storageKey === "string" ? resourceIdFromStorageKey(resource.storageKey) : "";
        if (typeof resource.name !== "string" || !resource.name.trim() || !/^[a-z0-9_-]{1,128}$/i.test(id)) {
            throw new Error("调色工程缺少有效的素材引用");
        }
        return { name: resource.name, storageKey: resourceStorageKey(id) };
    };
    const customLut = record.customLut === undefined ? undefined : readResource(record.customLut);
    if (params.lut.preset === "custom" && !customLut) throw new Error("调色工程缺少自定义 LUT 文件");
    if (record.source === undefined) return { params, customLut };
    const source = readResource(record.source);
    const { kind } = record.source as Record<string, unknown>;
    if (kind !== "image" && kind !== "video") throw new Error("调色工程素材类型错误");
    return { params, customLut, source: { ...source, kind } };
}

export function colorAssetInput(item: DesignHandoffItem | InsertAssetPayload): ColorMediaInput[] {
    if (item.kind !== "image" && item.kind !== "video") return [];
    const { kind, storageKey } = item;
    const name = ("title" in item ? item.originalFileName || item.title : item.name) || (kind === "image" ? "导入图片" : "导入视频");
    return [{ kind, name, storageKey, file: "file" in item ? item.file : undefined, url: ("dataUrl" in item && item.dataUrl) || item.url }];
}

export function colorFileInput(file: File): ColorMediaInput {
    if (file.type.startsWith("image/")) return { kind: "image", name: file.name, file };
    if (file.type.startsWith("video/")) return { kind: "video", name: file.name, file };
    throw new Error("请选择浏览器支持的图片或视频文件");
}

function loadColorVideo(url: string, signal?: AbortSignal): Promise<HTMLVideoElement> {
    const video = document.createElement("video");
    video.preload = "auto";
    video.playsInline = true;
    return new Promise((resolve, reject) => {
        const finish = (error?: Error) => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", abort);
            video.onloadeddata = null;
            video.onerror = null;
            if (error) {
                video.removeAttribute("src");
                video.load();
                reject(error);
            } else resolve(video);
        };
        const abort = () => finish(new DOMException("视频读取已取消", "AbortError"));
        const timer = setTimeout(() => finish(new Error("视频读取超时")), 15_000);
        video.onloadeddata = () => finish(video.videoWidth && video.videoHeight && Number.isFinite(video.duration) && video.duration > 0 ? undefined : new Error("视频尺寸或时长无效"));
        video.onerror = () => finish(new Error("浏览器无法解码此视频，请使用浏览器支持的 MP4 或 WebM"));
        if (signal?.aborted) abort();
        else {
            signal?.addEventListener("abort", abort, { once: true });
            video.src = url;
        }
    });
}

async function openColorMedia(blob: Blob, kind: MediaKind, signal?: AbortSignal): Promise<ColorMedia> {
    const url = URL.createObjectURL(blob);
    try {
        const element = kind === "video" ? await loadColorVideo(url, signal) : await loadRasterImage(url, signal);
        return {
            blob,
            url,
            element,
            release() {
                if (element instanceof HTMLVideoElement) {
                    element.pause();
                    element.removeAttribute("src");
                    element.load();
                }
                URL.revokeObjectURL(url);
            },
        };
    } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
    }
}

async function mediaBlob(input: ColorMediaInput, signal: AbortSignal) {
    if (input.file) return input.file;
    if (input.storageKey && resourceIdFromStorageKey(input.storageKey)) {
        const data = await getResourceBlob(input.storageKey, { signal });
        if (!data) throw new Error("源素材在资产库中已不可用");
        return data;
    }
    if (!input.url) throw new Error("源素材没有可读取的文件");
    const response = await fetch(input.url, { signal, mode: "cors" });
    if (!response.ok) throw new Error(`读取源素材失败（${response.status}）`);
    return response.blob();
}

export async function importColorMedia(input: ColorMediaInput, signal: AbortSignal): Promise<{ source: MediaResource; media: ColorMedia }> {
    const blob = await mediaBlob(input, signal);
    const media = await openColorMedia(blob, input.kind, signal);
    try {
        const { width, height } = mediaSize(media.element);
        const durationMs = media.element instanceof HTMLVideoElement ? Math.round(media.element.duration * 1000) : undefined;
        const storageKey = input.storageKey && resourceIdFromStorageKey(input.storageKey) ? input.storageKey : resourceStorageKey((await uploadResourceFile(blob, input.kind, { fileName: input.name, width, height, durationMs, signal })).id);
        signal.throwIfAborted();
        return { source: { name: input.name, kind: input.kind, storageKey }, media };
    } catch (error) {
        media.release();
        throw error;
    }
}

export async function restoreColorMedia(source: MediaResource, signal: AbortSignal): Promise<ColorMedia> {
    const blob = await mediaBlob(source, signal);
    return openColorMedia(blob, source.kind, signal);
}

export function colorVideoMimeType() {
    if (typeof HTMLCanvasElement === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function" || typeof MediaRecorder === "undefined" || typeof AudioContext === "undefined") return;
    return ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].find((mimeType) => MediaRecorder.isTypeSupported(mimeType));
}

export async function recordGradedVideo(url: string, crop: ColorCrop, cube: ColorCube, signal: AbortSignal, onProgress: (fraction: number) => void) {
    const mimeType = colorVideoMimeType();
    if (!mimeType) throw new Error("当前浏览器不支持调色视频录制，可导出 .cube LUT");
    const audio = new AudioContext();
    let video: HTMLVideoElement | undefined;
    let renderer: ReturnType<typeof createColorRenderer> | undefined;
    let recorder: MediaRecorder | undefined;
    let stream: MediaStream | undefined;
    let frame = 0;
    try {
        await audio.resume();
        video = await loadColorVideo(url, signal);
        const playingVideo = video;
        const destination = audio.createMediaStreamDestination();
        audio.createMediaElementSource(playingVideo).connect(destination);
        renderer = createColorRenderer({ forExport: true });
        const options = { maxEdge: 1920 };
        try {
            renderer.draw(playingVideo, crop, cube, options);
        } catch (error) {
            if (renderer.backend !== "webgl2") throw error;
            renderer.dispose();
            renderer = createColorRenderer({ forExport: true, forceSoftware: true });
            renderer.draw(playingVideo, crop, cube, options);
        }
        const render = renderer;
        stream = render.canvas.captureStream(30);
        destination.stream.getAudioTracks().forEach((track) => stream?.addTrack(track));
        recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 12_000_000 });
        const activeRecorder = recorder;
        const chunks: Blob[] = [];

        return await new Promise<Blob>((resolve, reject) => {
            let settled = false;
            const finish = (error?: Error) => {
                if (settled) return;
                settled = true;
                signal.removeEventListener("abort", abort);
                playingVideo.removeEventListener("ended", ended);
                playingVideo.removeEventListener("error", playbackError);
                activeRecorder.onstop = null;
                activeRecorder.onerror = null;
                activeRecorder.ondataavailable = null;
                window.cancelAnimationFrame(frame);
                if (error) reject(error);
                else {
                    const output = new Blob(chunks, { type: activeRecorder.mimeType });
                    if (output.size) resolve(output);
                    else reject(new Error("视频编码没有生成文件"));
                }
            };
            const abort = () => finish(new DOMException("已取消视频导出", "AbortError"));
            const ended = () => {
                if (activeRecorder.state === "recording") activeRecorder.stop();
            };
            const playbackError = () => finish(new Error("导出时视频解码中断"));
            const draw = () => {
                if (settled) return;
                try {
                    render.draw(playingVideo, crop, cube, options);
                    onProgress(playingVideo.currentTime / playingVideo.duration);
                    frame = window.requestAnimationFrame(draw);
                } catch (error) {
                    finish(error instanceof Error ? error : new Error("调色视频渲染失败"));
                }
            };
            if (signal.aborted) {
                abort();
                return;
            }
            signal.addEventListener("abort", abort, { once: true });
            playingVideo.addEventListener("ended", ended, { once: true });
            playingVideo.addEventListener("error", playbackError, { once: true });
            activeRecorder.ondataavailable = ({ data }) => {
                if (data.size) chunks.push(data);
            };
            activeRecorder.onstop = () => finish();
            activeRecorder.onerror = () => finish(new Error("浏览器录制调色视频失败"));
            try {
                activeRecorder.start(500);
                void playingVideo
                    .play()
                    .then(() => {
                        if (!settled) frame = window.requestAnimationFrame(draw);
                    })
                    .catch((error: Error) => finish(error));
            } catch (error) {
                finish(error instanceof Error ? error : new Error("无法启动调色视频录制"));
            }
        });
    } finally {
        if (recorder?.state === "recording") recorder.stop();
        stream?.getTracks().forEach((track) => track.stop());
        if (video) {
            video.pause();
            video.removeAttribute("src");
            video.load();
        }
        renderer?.dispose();
        await audio.close();
    }
}
