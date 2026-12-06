import { zipSync, strToU8 } from "fflate";
import { loadRasterImage } from "@/lib/image-raster";
import { inspectLayerAlpha, type LayerRasterInfo } from "@/lib/canvas/canvas-image-layers";
import { encodeLayersToPsdBlob } from "@/lib/canvas/psd-export";
import { canvasBlob, releaseCreativeLayers, type CreativeLayer } from "@/pages/design/shared/media";
import { layerPaintOrder, layersManifest, type LayersEntry, type LayersProject } from "./layers-model";

export type LayersRaster = CreativeLayer & LayersEntry & { canvas: HTMLCanvasElement; rgba: Uint8ClampedArray; alpha: LayerRasterInfo; nontransparentRatio: number };

export async function prepareLayersRasters(layers: CreativeLayer[], entries: LayersEntry[], signal?: AbortSignal): Promise<LayersRaster[]> {
    const result: LayersRaster[] = [];
    try {
        for (const [index, layer] of layers.entries()) {
            signal?.throwIfAborted();
            const image = await loadRasterImage(layer.url, signal);
            const canvas = document.createElement("canvas");
            canvas.width = layer.width;
            canvas.height = layer.height;
            let retained = false;
            try {
                const context = canvas.getContext("2d", { willReadFrequently: true });
                if (!context) throw new Error("浏览器不支持图层合成");
                context.drawImage(image, 0, 0);
                const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
                const alpha = inspectLayerAlpha(canvas.width, canvas.height, rgba);
                let nontransparent = 0;
                for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! > 0) nontransparent += 1;
                result.push({ ...layer, ...entries[index]!, canvas, rgba, alpha, nontransparentRatio: nontransparent / (canvas.width * canvas.height) });
                retained = true;
            } finally {
                if (!retained) canvas.width = canvas.height = 0;
            }
        }
        return result;
    } catch (cause) {
        result.forEach((layer) => {
            layer.canvas.width = layer.canvas.height = 0;
        });
        throw cause;
    }
}

export function releaseLayersRasters(layers: LayersRaster[]) {
    releaseCreativeLayers(layers);
    layers.forEach((layer) => {
        layer.canvas.width = layer.canvas.height = 0;
    });
}

export function paintLayers(context: CanvasRenderingContext2D, layers: LayersRaster[], width: number, height: number, solo?: string) {
    context.clearRect(0, 0, width, height);
    const visible = solo ? layers.filter((layer) => layer.id === solo && !layer.deleted) : layerPaintOrder(layers);
    for (const layer of visible) {
        context.save();
        context.globalAlpha = solo ? 1 : layer.opacity;
        context.drawImage(layer.canvas, solo ? 0 : layer.x, solo ? 0 : layer.y);
        context.restore();
    }
}

/** Hit testing follows actual alpha in top-to-bottom order, so transparent holes do not steal the pointer. */
export function hitTestLayer(layers: LayersRaster[], x: number, y: number): LayersRaster | undefined {
    return [...layerPaintOrder(layers)].reverse().find((layer) => {
        const localX = Math.floor(x - layer.x),
            localY = Math.floor(y - layer.y);
        return localX >= 0 && localY >= 0 && localX < layer.width && localY < layer.height && layer.rgba[(localY * layer.width + localX) * 4 + 3]! * layer.opacity > 0;
    });
}

export async function compositeLayersBlob(layers: LayersRaster[], width: number, height: number) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    try {
        const context = canvas.getContext("2d");
        if (!context) throw new Error("浏览器不支持 PNG 导出");
        paintLayers(context, layers, width, height);
        return await canvasBlob(canvas);
    } finally {
        canvas.width = canvas.height = 0;
    }
}

export async function layersZipBlob(project: LayersProject, layers: LayersRaster[], signal?: AbortSignal) {
    signal?.throwIfAborted();
    const entries: Record<string, Uint8Array> = {
        "composite.png": new Uint8Array(await (await compositeLayersBlob(layers, project.source.width, project.source.height)).arrayBuffer()),
        "manifest.json": strToU8(JSON.stringify(layersManifest(project), null, 2)),
    };
    for (const [index, layer] of layers.filter((layer) => !layer.deleted).entries()) {
        signal?.throwIfAborted();
        entries[`${String(index + 1).padStart(2, "0")}_layer.png`] = new Uint8Array(await layer.blob.arrayBuffer());
    }
    signal?.throwIfAborted();
    return new Blob([zipSync(entries)], { type: "application/zip" });
}

export function layersPsdBlob(layers: LayersRaster[], width: number, height: number): Blob {
    const activeLayers = layers.filter((layer) => !layer.deleted);
    return encodeLayersToPsdBlob({
        width,
        height,
        layers: activeLayers.map((layer) => ({
            name: layer.name || "图层",
            left: Math.round(layer.x),
            top: Math.round(layer.y),
            opacity: layer.opacity,
            hidden: !layer.visible,
            imageData: {
                width: layer.width,
                height: layer.height,
                data: layer.rgba,
            },
        })),
    });
}

export function downloadLayersBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob),
        anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    // The browser takes ownership asynchronously when the download is scheduled.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
