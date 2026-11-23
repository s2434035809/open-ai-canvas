import { loadRasterImage } from "@/lib/image-raster";
import { MAX_GROUP_PIXELS, MAX_LAYER_PIXELS, inspectLayerAlpha, hasUsableLayerTransparency, validateLayerRasters, type LayerRasterInfo } from "@/lib/canvas/canvas-image-layers";
import { getResourceBlob } from "@/services/api/resources";
import type { BackendGenerationResult } from "@/services/api/generation-task";

export async function readCreativeFile(file: File, kind: "image" | "audio") {
    if (!file.type.startsWith(`${kind}/`)) throw new Error(`请选择${kind === "image" ? "图片" : "音频"}文件`);
    if (kind === "image" && !["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("请选择 PNG、JPEG 或 WebP 图片");
    if (file.size > 20 * 1024 * 1024) throw new Error("文件不能超过 20 MB");
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("文件读取失败"));
        reader.readAsDataURL(file);
    });
}

export async function readCreativeImage(file: File) {
    const dataUrl = await readCreativeFile(file, "image");
    const image = await loadRasterImage(dataUrl);
    if (image.naturalWidth * image.naturalHeight > MAX_LAYER_PIXELS) throw new Error("图片不能超过 1600 万像素");
    return { id: crypto.randomUUID(), name: file.name, type: file.type, dataUrl, bytes: file.size, width: image.naturalWidth, height: image.naturalHeight };
}

export async function creativeResultBlob(result: { dataUrl: string; storageKey?: string }, signal?: AbortSignal): Promise<Blob> {
    if (result.storageKey) {
        const blob = await getResourceBlob(result.storageKey, { signal });
        if (!blob) throw new Error("生成文件已不可用，请在任务中心检查记录");
        return blob;
    }
    const response = await fetch(result.dataUrl, { signal });
    if (!response.ok) throw new Error("无法读取生成文件");
    return response.blob();
}

export type CreativeLayer = { id: string; url: string; blob: Blob; storageKey?: string; outputIndex?: number; visible: boolean; name: string; width: number; height: number };

/** 验证模型返回的是可合成的真实图层，不能将拼版或不透明 PNG 当作透明前景。 */
export async function readCreativeLayers(outputs: NonNullable<BackendGenerationResult["images"]>, signal?: AbortSignal): Promise<CreativeLayer[]> {
    if (outputs.length < 2 || outputs.length > 32) throw new Error("模型必须返回 2–32 张独立图层，单张拼版无法作为分层结果");
    const layers: CreativeLayer[] = [];
    const info: LayerRasterInfo[] = [];
    let pixels = 0;
    try {
        for (const [index, result] of outputs.entries()) {
            signal?.throwIfAborted();
            const blob = await creativeResultBlob(result, signal);
            const url = URL.createObjectURL(blob);
            let canvas: HTMLCanvasElement | undefined;
            try {
                const image = await loadRasterImage(url, signal);
                const width = image.naturalWidth,
                    height = image.naturalHeight;
                pixels += width * height;
                if (width * height > MAX_LAYER_PIXELS || pixels > MAX_GROUP_PIXELS) throw new Error("图层像素总量超出本机处理上限");
                canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;
                const context = canvas.getContext("2d", { willReadFrequently: true });
                if (!context) throw new Error("浏览器不支持图层检查");
                context.drawImage(image, 0, 0);
                info.push(inspectLayerAlpha(width, height, context.getImageData(0, 0, width, height).data));
                const png = await canvasBlob(canvas);
                layers.push({ id: crypto.randomUUID(), url: URL.createObjectURL(png), blob: png, storageKey: result.storageKey, outputIndex: index, visible: true, name: `图层 ${index + 1}`, width, height });
            } finally {
                if (canvas) canvas.width = canvas.height = 0;
                URL.revokeObjectURL(url);
            }
        }
        const order = validateLayerRasters(info);
        if (order.slice(1).some((index) => !hasUsableLayerTransparency(info[index]!))) throw new Error("返回的前景缺少真实透明区域，请检查模型是否支持图层分解");
        return order.map((index) => layers[index]!);
    } catch (error) {
        releaseCreativeLayers(layers);
        throw error;
    }
}

export function releaseCreativeLayers(layers: CreativeLayer[]) {
    layers.forEach((layer) => URL.revokeObjectURL(layer.url));
}

export function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG 导出失败"))), "image/png"));
}
