import { strToU8, zipSync } from "fflate";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import type { AgentCreationAttachment } from "@/services/api/agent";
import { getResourceBlob, resourceFileUrl, resourceIdFromStorageKey, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import type { BackendGenerationResult } from "@/services/api/generation-task";
import type { DesignHandoffItem } from "../../shared/use-design-handoff-store";
import { canvasBlob } from "../../shared/media";
import { sampleVideoTimes, type TvMedia, type TvMediaKind } from "./tv-model";

export const tvError = (cause: unknown) => (cause instanceof Error ? cause.message : "影视操作失败。");
export const mediaUrl = (media: Pick<TvMedia, "storageKey">) => {
    const id = resourceIdFromStorageKey(media.storageKey);
    if (!id) throw new Error("素材没有有效的资源引用。");
    return resourceFileUrl(id);
};

export async function uploadTvMedia(blob: Blob, kind: TvMediaKind, name: string, signal?: AbortSignal): Promise<TvMedia> {
    const resource = await uploadResourceFile(blob, kind, { fileName: name, signal });
    return { storageKey: resourceStorageKey(resource.id), name, kind };
}

export async function importTvMedia(item: InsertAssetPayload | DesignHandoffItem, signal?: AbortSignal): Promise<TvMedia> {
    if (item.kind !== "image" && item.kind !== "video" && item.kind !== "audio") throw new Error("请选择图片、视频或音频素材。");
    const name = ("title" in item ? item.title : item.name) || "导入素材";
    if (item.storageKey && resourceIdFromStorageKey(item.storageKey)) return { kind: item.kind, name, storageKey: item.storageKey };
    if ("file" in item && item.file) return uploadTvMedia(item.file, item.kind, name, signal);
    const url = ("dataUrl" in item ? item.dataUrl : undefined) || item.url;
    if (!url) throw new Error("素材缺少文件或可读取地址。");
    const response = await fetch(url, { signal, credentials: "include" });
    if (!response.ok) throw new Error(`读取素材失败（${response.status}）。`);
    return uploadTvMedia(await response.blob(), item.kind, name, signal);
}

export function tvAttachments(items: TvMedia[]): AgentCreationAttachment[] {
    return items.map((item) => ({ resourceId: resourceIdFromStorageKey(item.storageKey)!, storageKey: item.storageKey as `resource:${string}`, kind: item.kind, role: "reference", name: item.name }));
}

export function tvImageReferences(items: TvMedia[]) {
    return items.filter((item) => item.kind === "image").map((item) => ({ id: item.storageKey, name: item.name, type: "image/png", dataUrl: mediaUrl(item), url: mediaUrl(item), storageKey: item.storageKey, role: "reference" as const }));
}

export function tvAudioReferences(items: TvMedia[]) {
    return items.filter((item) => item.kind === "audio").map((item) => ({ id: item.storageKey, name: item.name, type: "audio/mpeg", url: mediaUrl(item), storageKey: item.storageKey, role: "reference" as const }));
}

export async function tvGenerationMedia(result: BackendGenerationResult, kind: TvMediaKind, name: string, signal?: AbortSignal): Promise<TvMedia> {
    const output = kind === "image" ? result.images?.[0] : kind === "video" ? result.video : result.audio;
    if (!output) throw new Error("任务完成但没有返回所需媒体。");
    if (output.storageKey && resourceIdFromStorageKey(output.storageKey)) return { storageKey: output.storageKey, kind, name };
    if (!output.dataUrl) throw new Error("生成结果没有可读取的媒体地址。");
    const response = await fetch(output.dataUrl, { credentials: "include", signal });
    if (!response.ok) throw new Error(`读取生成结果失败（${response.status}）。`);
    return uploadTvMedia(await response.blob(), kind, name, signal);
}

export function downloadTvBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function downloadTvJson(value: unknown, name: string) {
    downloadTvBlob(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }), name);
}

export function exportTvZip(files: Record<string, string>, name: string) {
    downloadTvBlob(new Blob([new Uint8Array(zipSync(Object.fromEntries(Object.entries(files).map(([key, value]) => [key, strToU8(value)]))))], { type: "application/zip" }), name);
}

export async function exportTvMediaPackage(manifest: unknown, media: TvMedia[], name: string, signal: AbortSignal) {
    const files: Record<string, Uint8Array> = { "工程.json": strToU8(JSON.stringify(manifest, null, 2)) };
    for (const [index, item] of media.entries()) {
        signal.throwIfAborted();
        const blob = await getResourceBlob(item.storageKey, { signal });
        if (!blob) throw new Error(`无法导出素材：${item.name}`);
        files[`媒体/${String(index + 1).padStart(2, "0")}-${item.name.replace(/[\\/:*?"<>|]/g, "_")}`] = new Uint8Array(await blob.arrayBuffer());
    }
    signal.throwIfAborted();
    downloadTvBlob(new Blob([new Uint8Array(zipSync(files, { level: 0 }))], { type: "application/zip" }), name);
}

function videoEvent(video: HTMLVideoElement, event: string, action?: () => void, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        const cleanup = () => {
            video.removeEventListener(event, ready);
            video.removeEventListener("error", failed);
            signal?.removeEventListener("abort", aborted);
            window.clearTimeout(timer);
        };
        const ready = () => {
            cleanup();
            resolve();
        };
        const failed = () => {
            cleanup();
            reject(new Error("视频无法解码，请使用浏览器支持的视频格式。"));
        };
        const aborted = () => {
            cleanup();
            reject(new DOMException("已取消", "AbortError"));
        };
        const timer = window.setTimeout(() => {
            cleanup();
            reject(new Error("等待视频解码超时。"));
        }, 20_000);
        video.addEventListener(event, ready, { once: true });
        video.addEventListener("error", failed, { once: true });
        signal?.addEventListener("abort", aborted, { once: true });
        if (signal?.aborted) aborted();
        else action?.();
    });
}

export async function extractTvFrames(source: TvMedia, count: number, signal: AbortSignal) {
    const blob = await getResourceBlob(source.storageKey, { signal });
    if (!blob) throw new Error("参考视频资源不可读取。");
    const url = URL.createObjectURL(blob);
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    video.playsInline = true;
    try {
        await videoEvent(
            video,
            "loadeddata",
            () => {
                video.src = url;
                video.load();
            },
            signal,
        );
        const duration = video.duration;
        const times = sampleVideoTimes(duration, count);
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 960 / video.videoWidth);
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("当前浏览器无法创建抽帧画布。");
        const frames: Array<TvMedia & { at: number }> = [];
        for (const at of times) {
            signal.throwIfAborted();
            await videoEvent(
                video,
                "seeked",
                () => {
                    video.currentTime = at;
                },
                signal,
            );
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            frames.push({ ...(await uploadTvMedia(await canvasBlob(canvas), "image", `关键帧 ${at.toFixed(2)}s.png`, signal)), at });
        }
        return { duration, frames };
    } finally {
        video.pause();
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(url);
    }
}

/** Browser recording preserves the selected interval and the source's available audio tracks. */
export async function recordTvRange(video: HTMLVideoElement, startSec: number, endSec: number, signal: AbortSignal): Promise<Blob> {
    if (!Number.isFinite(video.duration) || startSec < 0 || endSec <= startSec || endSec > video.duration) throw new Error("录制区间超出当前视频范围。");
    const capture = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream;
    if (typeof MediaRecorder !== "function" || !capture) throw new Error("当前浏览器不支持视频区间录制；可导出带字幕与时间轴的剪辑工程包。");
    video.pause();
    video.loop = false;
    if (Math.abs(video.currentTime - startSec) > 0.01)
        await videoEvent(
            video,
            "seeked",
            () => {
                video.currentTime = startSec;
            },
            signal,
        );
    const muted = video.muted;
    const mimeType = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
    let frame = 0;
    let recorder: MediaRecorder | undefined;
    let stream: MediaStream | undefined;
    try {
        video.muted = false;
        await video.play();
        stream = capture.call(video);
        signal.throwIfAborted();
        if (!stream.getVideoTracks().length) throw new Error("浏览器没有提供可录制的视频轨道。");
        recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
        const active = recorder;
        return await new Promise<Blob>((resolve, reject) => {
            const chunks: Blob[] = [];
            const abort = () => {
                if (active.state !== "inactive") active.stop();
                reject(new DOMException("已取消录制", "AbortError"));
            };
            const cleanup = () => {
                signal.removeEventListener("abort", abort);
                video.removeEventListener("error", error);
            };
            const error = () => {
                cleanup();
                reject(new Error("视频录制失败。"));
            };
            const tick = () => {
                if (video.currentTime >= endSec || video.ended) {
                    video.pause();
                    if (active.state !== "inactive") active.stop();
                } else frame = requestAnimationFrame(tick);
            };
            signal.addEventListener("abort", abort, { once: true });
            video.addEventListener("error", error, { once: true });
            active.ondataavailable = (event) => {
                if (event.data.size) chunks.push(event.data);
            };
            active.onerror = error;
            active.onstop = () => {
                cleanup();
                if (chunks.length) resolve(new Blob(chunks, { type: active.mimeType }));
                else reject(new Error("区间未录到任何画面。"));
            };
            active.start(250);
            frame = requestAnimationFrame(tick);
        });
    } finally {
        cancelAnimationFrame(frame);
        if (recorder?.state !== "inactive") recorder?.stop();
        stream?.getTracks().forEach((track) => track.stop());
        video.pause();
        video.muted = muted;
    }
}
