import { MAX_LAYER_PIXELS } from "@/lib/canvas/canvas-image-layers";
import { loadRasterImage } from "@/lib/image-raster";
import { canvasBlob, creativeResultBlob, readCreativeImage } from "@/pages/design/shared/media";
import type { DesignHandoffItem } from "@/pages/design/shared/use-design-handoff-store";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { getResourceBlob, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import { enhanceFileExtension, enhanceScaleSteps, type EnhanceFormat, type EnhanceMediaInfo, type StoredEnhanceMedia } from "./enhance-model";

export type EnhanceMedia = EnhanceMediaInfo & {
    id: string;
    url: string;
    blob: Blob;
    storageKey?: string;
};

export function releaseEnhanceMedia(media: EnhanceMedia | undefined) {
    if (media?.url.startsWith("blob:")) URL.revokeObjectURL(media.url);
}

async function readVideo(blob: Blob, name: string, signal?: AbortSignal): Promise<EnhanceMedia> {
    signal?.throwIfAborted();
    const url = URL.createObjectURL(blob);
    const video = document.createElement("video");
    try {
        const { width, height, durationMs } = await new Promise<{ width: number; height: number; durationMs: number }>((resolve, reject) => {
            const finish = (error?: Error) => {
                clearTimeout(timeout);
                signal?.removeEventListener("abort", abort);
                video.onloadedmetadata = null;
                video.onerror = null;
                if (error) reject(error);
                else resolve({ width: video.videoWidth, height: video.videoHeight, durationMs: video.duration * 1000 });
            };
            const abort = () => finish(new DOMException("已取消读取视频", "AbortError"));
            const timeout = setTimeout(() => finish(new Error("视频元数据读取超时")), 15_000);
            signal?.addEventListener("abort", abort, { once: true });
            video.onloadedmetadata = () => finish(!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration) ? new Error("无法读取视频尺寸或时长") : undefined);
            video.onerror = () => finish(new Error("浏览器无法读取该视频，请导入 MP4 或 WebM"));
            video.preload = "metadata";
            video.src = url;
            if (signal?.aborted) abort();
        });
        return { id: crypto.randomUUID(), kind: "video", name, mimeType: blob.type, width, height, durationMs, bytes: blob.size, blob, url };
    } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
    } finally {
        video.removeAttribute("src");
        video.load();
    }
}

export async function readEnhanceSource(file: File, signal?: AbortSignal): Promise<EnhanceMedia> {
    signal?.throwIfAborted();
    if (file.type.startsWith("video/")) {
        if (!["video/mp4", "video/webm"].includes(file.type)) throw new Error("视频仅支持 MP4、WebM");
        if (file.size > 128 * 1024 * 1024) throw new Error("视频不能超过 128 MiB");
        return readVideo(file, file.name, signal);
    }
    const image = await readCreativeImage(file);
    signal?.throwIfAborted();
    return { id: image.id, kind: "image", name: image.name, mimeType: image.type, width: image.width, height: image.height, bytes: file.size, blob: file, url: image.dataUrl };
}

export async function readEnhanceReference(item: DesignHandoffItem | InsertAssetPayload, signal?: AbortSignal): Promise<EnhanceMedia> {
    if (item.kind !== "image" && item.kind !== "video") throw new Error("高清增强仅接收图片或视频");
    const file = "file" in item ? item.file : undefined;
    const url = "dataUrl" in item ? item.dataUrl || item.url : item.url;
    const blob = file || (await creativeResultBlob({ dataUrl: url || "", storageKey: item.storageKey }, signal));
    const name = "name" in item ? item.name : "title" in item ? item.originalFileName || item.title : undefined;
    const mimeType = blob.type || item.mimeType;
    if (!mimeType || !mimeType.startsWith(`${item.kind}/`)) throw new Error("素材类型与文件内容不一致，请重新导入");
    const media = await readEnhanceSource(new File([blob], name || (item.kind === "image" ? "导入图片.png" : "导入视频.mp4"), { type: mimeType }), signal);
    return { ...media, storageKey: item.storageKey };
}

export async function uploadEnhanceMedia(media: EnhanceMedia, signal?: AbortSignal): Promise<EnhanceMedia> {
    if (media.storageKey) return media;
    const uploaded = await uploadResourceFile(media.blob, media.kind, { width: media.width, height: media.height, durationMs: media.durationMs, fileName: media.name, idempotencyKey: `design-enhance:${media.id}`, signal });
    return { ...media, storageKey: resourceStorageKey(uploaded.id) };
}

export async function restoreEnhanceMedia(stored: StoredEnhanceMedia, signal?: AbortSignal): Promise<EnhanceMedia> {
    const blob = await getResourceBlob(stored.storageKey, { signal });
    if (!blob) throw new Error("历史素材文件已不可用");
    if (stored.kind === "video") return { ...(await readVideo(blob, stored.name, signal)), storageKey: stored.storageKey };
    const url = URL.createObjectURL(blob);
    try {
        const image = await loadRasterImage(url, signal);
        return { id: crypto.randomUUID(), kind: "image", name: stored.name, mimeType: blob.type, storageKey: stored.storageKey, width: image.naturalWidth, height: image.naturalHeight, bytes: blob.size, blob, url };
    } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
    }
}

async function encodeEnhanceCanvas(canvas: HTMLCanvasElement, format: EnhanceFormat) {
    if (format === "png") return canvasBlob(canvas);
    const mimeType = `image/${format}`;
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("图片编码失败"))), mimeType, 0.95));
    if (blob.type !== mimeType) throw new Error(`当前浏览器不支持 ${format.toUpperCase()} 编码，请使用 PNG`);
    return blob;
}

function exportContext(canvas: HTMLCanvasElement, format: EnhanceFormat) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("浏览器不支持图片处理");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    if (format === "jpeg") {
        context.fillStyle = "white";
        context.fillRect(0, 0, canvas.width, canvas.height);
    }
    return context;
}

export async function interpolateEnhanceImage(source: EnhanceMedia, target: { width: number; height: number }, format: EnhanceFormat, signal?: AbortSignal): Promise<EnhanceMedia> {
    const steps = enhanceScaleSteps(source, target);
    const image = await loadRasterImage(source.url, signal);
    let previous: HTMLCanvasElement | undefined;
    try {
        for (const step of steps) {
            signal?.throwIfAborted();
            const next = document.createElement("canvas");
            next.width = step.width;
            next.height = step.height;
            try {
                exportContext(next, format).drawImage(previous || image, 0, 0, step.width, step.height);
            } catch (error) {
                next.width = next.height = 0;
                throw error;
            }
            if (previous) previous.width = previous.height = 0;
            previous = next;
            // Yield between full-raster passes so cancel and the working indicator remain responsive.
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
        signal?.throwIfAborted();
        const blob = await encodeEnhanceCanvas(previous!, format);
        signal?.throwIfAborted();
        return { id: crypto.randomUUID(), kind: "image", name: `${source.name.replace(/\.[^.]+$/, "")}_enhanced.${enhanceFileExtension(format)}`, mimeType: blob.type, ...target, bytes: blob.size, blob, url: URL.createObjectURL(blob) };
    } finally {
        if (previous) previous.width = previous.height = 0;
    }
}

export async function readEnhanceImageResult(input: { dataUrl: string; storageKey?: string }, name: string, format: EnhanceFormat, signal?: AbortSignal): Promise<EnhanceMedia> {
    const raw = await creativeResultBlob(input, signal);
    const rawUrl = URL.createObjectURL(raw);
    let canvas: HTMLCanvasElement | undefined;
    try {
        const image = await loadRasterImage(rawUrl, signal);
        const width = image.naturalWidth,
            height = image.naturalHeight;
        let blob = raw;
        if (raw.type !== `image/${format}`) {
            if (width * height > MAX_LAYER_PIXELS) throw new Error("结果超过本机格式转换像素上限，请使用通道原生输出格式");
            canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            exportContext(canvas, format).drawImage(image, 0, 0);
            blob = await encodeEnhanceCanvas(canvas, format);
        }
        signal?.throwIfAborted();
        return {
            id: crypto.randomUUID(),
            kind: "image",
            name: `${name.replace(/\.[^.]+$/, "")}_enhanced.${enhanceFileExtension(format)}`,
            mimeType: blob.type,
            width,
            height,
            bytes: blob.size,
            blob,
            url: URL.createObjectURL(blob),
            ...(blob === raw ? { storageKey: input.storageKey } : {}),
        };
    } finally {
        URL.revokeObjectURL(rawUrl);
        if (canvas) canvas.width = canvas.height = 0;
    }
}

export async function readEnhanceVideoResult(input: { dataUrl: string; storageKey?: string; mimeType?: string }, name: string, signal?: AbortSignal): Promise<EnhanceMedia> {
    const blob = await creativeResultBlob(input, signal);
    const mimeType = blob.type || input.mimeType;
    if (mimeType !== "video/mp4" && mimeType !== "video/webm") throw new Error("通道返回的视频不是可播放的 MP4 / WebM");
    const file = new File([blob], `${name.replace(/\.[^.]+$/, "")}_enhanced.${mimeType === "video/webm" ? "webm" : "mp4"}`, { type: mimeType });
    return { ...(await readVideo(file, file.name, signal)), storageKey: input.storageKey };
}
