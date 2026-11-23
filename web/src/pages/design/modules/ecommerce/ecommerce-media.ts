import { loadRasterImage } from "@/lib/image-raster";
import { canvasBlob, creativeResultBlob, readCreativeImage } from "@/pages/design/shared/media";
import { getResourceBlob, resourceStorageKey, uploadResourceFile, resolveResourceUrl } from "@/services/api/resources";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import type { DesignHandoffItem } from "@/pages/design/shared/use-design-handoff-store";
import type { ReferenceImage } from "@/types/image";
import type { EcommerceOutput, EcommerceSourceImage, EcommerceStoredInput } from "./ecommerce-model";

export type EcommerceMedia = ReferenceImage & { blob: Blob; width: number; height: number };
export async function readEcommerceImage(file: File): Promise<EcommerceMedia> {
    return { ...(await readCreativeImage(file)), blob: file };
}
export async function uploadEcommerceMedia(media: EcommerceMedia, signal?: AbortSignal): Promise<EcommerceMedia> {
    if (media.storageKey) return media;
    const uploaded = await uploadResourceFile(media.blob, "image", { fileName: media.name, width: media.width, height: media.height, idempotencyKey: `design-ecommerce:${media.id}`, signal });
    return { ...media, storageKey: resourceStorageKey(uploaded.id) };
}
export function storedEcommerceMedia(media: EcommerceMedia): EcommerceStoredInput {
    if (!media.storageKey) throw new Error("商品图片尚未上传，不能保存生成记录");
    return { storageKey: media.storageKey, name: media.name, width: media.width, height: media.height, mimeType: media.type };
}
export async function restoreEcommerceMedia(stored: EcommerceStoredInput, signal?: AbortSignal): Promise<EcommerceMedia> {
    const blob = await getResourceBlob(stored.storageKey, { signal });
    if (!blob) throw new Error("商品资源已不可用");
    return { ...(await readEcommerceImage(new File([blob], stored.name, { type: blob.type || stored.mimeType }))), storageKey: stored.storageKey };
}
export async function ecommerceAssetReference(item: InsertAssetPayload | DesignHandoffItem, signal?: AbortSignal): Promise<EcommerceMedia> {
    if (item.kind !== "image") throw new Error("请选择图片素材");
    const blob = "file" in item && item.file ? item.file : await creativeResultBlob({ dataUrl: ("dataUrl" in item ? item.dataUrl : undefined) || item.url || "", storageKey: item.storageKey }, signal);
    const name = ("title" in item ? item.title : item.name) || "商品图片.png";
    return { ...(await readEcommerceImage(new File([blob], name, { type: blob.type || item.mimeType || "image/png" }))), storageKey: item.storageKey };
}
export function ecommerceOutputUrl(output: EcommerceOutput) {
    return output.url || (output.storageKey ? resolveResourceUrl(output.storageKey) : "");
}
export function ecommerceSourceImage(media: EcommerceMedia): EcommerceSourceImage {
    return { id: media.id, storageKey: media.storageKey, url: media.storageKey ? undefined : media.dataUrl, name: media.name, width: media.width, height: media.height, mimeType: media.type };
}
export function ecommerceSourceUrl(source: EcommerceSourceImage) {
    return source.storageKey ? resolveResourceUrl(source.storageKey) : source.url || "";
}

export async function readEcommerceVideoSize(blob: Blob, signal?: AbortSignal): Promise<{ width: number; height: number }> {
    signal?.throwIfAborted();
    const url = URL.createObjectURL(blob);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let stop: (() => void) | undefined;
    try {
        return await new Promise((resolve, reject) => {
            stop = () => reject(new DOMException("已取消", "AbortError"));
            signal?.addEventListener("abort", stop, { once: true });
            timeout = setTimeout(() => reject(new Error("视频尺寸读取超时，请下载后检查通道返回的文件")), 15_000);
            video.onloadedmetadata = () => (video.videoWidth > 0 && video.videoHeight > 0 ? resolve({ width: video.videoWidth, height: video.videoHeight }) : reject(new Error("返回的视频缺少有效尺寸")));
            video.onerror = () => reject(new Error("浏览器无法读取生成视频，请检查通道返回的媒体格式"));
            video.src = url;
        });
    } finally {
        if (timeout) clearTimeout(timeout);
        if (stop) signal?.removeEventListener("abort", stop);
        video.onloadedmetadata = null;
        video.onerror = null;
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(url);
    }
}

export type EcommerceLocalOptions = { width: number; height: number; format: "png" | "jpeg" | "webp"; quality: number; rows: number; columns: number; direction: "horizontal" | "vertical"; fit: "contain" | "cover" };
export const DEFAULT_ECOMMERCE_LOCAL_OPTIONS: EcommerceLocalOptions = { width: 1200, height: 1200, format: "png", quality: 0.85, rows: 2, columns: 2, direction: "vertical", fit: "contain" };

export function ecommerceSliceRegions(width: number, height: number, rows: number, columns: number) {
    if (![width, height, rows, columns].every((value) => Number.isInteger(value) && value > 0) || rows > 20 || columns > 20 || rows * columns > 100 || rows > height || columns > width) throw new Error("切图行列必须为 1–20，最多 100 片，且不超过图片像素");
    return Array.from({ length: rows * columns }, (_, index) => {
        const x = Math.floor(((index % columns) * width) / columns);
        const y = Math.floor((Math.floor(index / columns) * height) / rows);
        return { x, y, width: Math.floor((((index % columns) + 1) * width) / columns) - x, height: Math.floor(((Math.floor(index / columns) + 1) * height) / rows) - y };
    });
}

async function encode(canvas: HTMLCanvasElement, options: EcommerceLocalOptions) {
    if (options.format === "png") return canvasBlob(canvas);
    const mimeType = `image/${options.format}`;
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("浏览器图片编码失败"))), mimeType, options.quality));
    if (blob.type !== mimeType) throw new Error(`当前浏览器不支持 ${options.format.toUpperCase()} 编码，请选择 PNG`);
    return blob;
}

export async function processEcommerceImages(toolName: string, sources: EcommerceMedia[], options: EcommerceLocalOptions, signal?: AbortSignal): Promise<Array<{ output: EcommerceOutput; blob: Blob }>> {
    if (!sources.length) throw new Error("请先上传需要处理的图片");
    if (![options.width, options.height].every((value) => Number.isInteger(value) && value > 0 && value <= 16384) || options.width * options.height > 32_000_000 || !Number.isFinite(options.quality) || options.quality <= 0 || options.quality > 1)
        throw new Error("请输入有效尺寸（最多 3200 万像素）与压缩质量");
    const results: Array<{ output: EcommerceOutput; blob: Blob }> = [];
    const draw = async (width: number, height: number, paint: (context: CanvasRenderingContext2D) => void, name: string, originals: EcommerceMedia[]) => {
        signal?.throwIfAborted();
        if (width * height > 32_000_000 || width > 16384 || height > 16384) throw new Error("拼接尺寸超出本机处理上限，请先缩小图片");
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        try {
            const context = canvas.getContext("2d");
            if (!context) throw new Error("当前浏览器不支持 Canvas 图片处理");
            context.imageSmoothingEnabled = true;
            context.imageSmoothingQuality = "high";
            if (options.format === "jpeg") {
                context.fillStyle = "white";
                context.fillRect(0, 0, width, height);
            }
            paint(context);
            const blob = await encode(canvas, options);
            signal?.throwIfAborted();
            results.push({
                blob,
                output: {
                    id: crypto.randomUUID(),
                    slotId: "local",
                    name: `${name}.${options.format === "jpeg" ? "jpg" : options.format}`,
                    kind: "image",
                    status: "completed",
                    prompt: `${toolName} · 本地 Canvas 处理`,
                    ratio: `${width}:${height}`,
                    resolution: `${width}×${height}`,
                    url: URL.createObjectURL(blob),
                    width,
                    height,
                    mimeType: blob.type,
                    bytes: blob.size,
                    sources: originals.map(ecommerceSourceImage),
                },
            });
        } finally {
            canvas.width = canvas.height = 0;
        }
    };
    try {
        if (toolName === "多图拼接") {
            const images = await Promise.all(sources.map((source) => loadRasterImage(source.dataUrl, signal)));
            const horizontal = options.direction === "horizontal";
            const width = horizontal ? images.reduce((sum, image) => sum + Math.round((image.naturalWidth * options.height) / image.naturalHeight), 0) : options.width;
            const height = horizontal ? options.height : images.reduce((sum, image) => sum + Math.round((image.naturalHeight * options.width) / image.naturalWidth), 0);
            await draw(
                width,
                height,
                (context) => {
                    let offset = 0;
                    images.forEach((image) => {
                        const w = horizontal ? Math.round((image.naturalWidth * height) / image.naturalHeight) : width;
                        const h = horizontal ? height : Math.round((image.naturalHeight * width) / image.naturalWidth);
                        context.drawImage(image, horizontal ? offset : 0, horizontal ? 0 : offset, w, h);
                        offset += horizontal ? w : h;
                    });
                },
                "拼接图片",
                sources,
            );
        } else {
            for (const source of sources) {
                signal?.throwIfAborted();
                const image = await loadRasterImage(source.dataUrl, signal);
                const name = source.name.replace(/\.[^.]+$/, "");
                if (toolName === "图片切图") {
                    for (const [index, region] of ecommerceSliceRegions(source.width, source.height, options.rows, options.columns).entries())
                        await draw(region.width, region.height, (context) => context.drawImage(image, region.x, region.y, region.width, region.height, 0, 0, region.width, region.height), `${name}-${index + 1}`, [source]);
                } else {
                    const keepSize = ["图片压缩", "格式转换"].includes(toolName);
                    const width = keepSize ? source.width : options.width;
                    const height = keepSize ? source.height : options.height;
                    await draw(
                        width,
                        height,
                        (context) => {
                            const scale = options.fit === "cover" ? Math.max(width / source.width, height / source.height) : Math.min(width / source.width, height / source.height);
                            const w = Math.round(source.width * scale),
                                h = Math.round(source.height * scale);
                            context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
                        },
                        name,
                        [source],
                    );
                }
            }
        }
        return results;
    } catch (cause) {
        results.forEach(({ output }) => {
            if (output.url?.startsWith("blob:")) URL.revokeObjectURL(output.url);
        });
        throw cause;
    }
}
