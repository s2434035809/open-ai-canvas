import { writePsdUint8Array, type ColorMode, type Layer, type PixelData } from "ag-psd";

export type PsdLayerInput = {
    name: string;
    left?: number;
    top?: number;
    opacity?: number;
    hidden?: boolean;
    imageData: { width: number; height: number; data: Uint8ClampedArray };
};

export type PsdExportOptions = {
    width: number;
    height: number;
    layers: PsdLayerInput[];
    composite?: { width: number; height: number; data: Uint8ClampedArray };
};

function clampChannelByte(v: number): number {
    return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Alpha-over composite of visible layers onto an RGBA PixelData canvas so Photoshop / Finder previews show a full composite.
 */
export function compositePsdLayersRgba(width: number, height: number, layers: PsdLayerInput[]): PixelData {
    const outW = Math.max(1, Math.round(width));
    const outH = Math.max(1, Math.round(height));
    const dst = new Uint8ClampedArray(outW * outH * 4);

    for (const layer of layers) {
        if (layer.hidden) continue;
        const opacity = typeof layer.opacity === "number" ? Math.max(0, Math.min(1, layer.opacity)) : 1;
        if (opacity <= 0) continue;
        const left = Math.round(layer.left ?? 0);
        const top = Math.round(layer.top ?? 0);
        const lw = layer.imageData.width;
        const lh = layer.imageData.height;
        const src = layer.imageData.data;

        const minY = Math.max(0, -top);
        const maxY = Math.min(lh, outH - top);
        const minX = Math.max(0, -left);
        const maxX = Math.min(lw, outW - left);

        for (let sy = minY; sy < maxY; sy++) {
            const dy = top + sy;
            for (let sx = minX; sx < maxX; sx++) {
                const dx = left + sx;
                const si = (sy * lw + sx) * 4;
                const sa = ((src[si + 3] ?? 0) / 255) * opacity;
                if (sa <= 0) continue;

                const di = (dy * outW + dx) * 4;
                const da = (dst[di + 3] ?? 0) / 255;
                const outA = sa + da * (1 - sa);
                if (outA <= 0) continue;

                const sr = src[si] ?? 0;
                const sg = src[si + 1] ?? 0;
                const sb = src[si + 2] ?? 0;
                const dr = dst[di] ?? 0;
                const dg = dst[di + 1] ?? 0;
                const db = dst[di + 2] ?? 0;

                dst[di] = clampChannelByte((sr * sa + dr * da * (1 - sa)) / outA);
                dst[di + 1] = clampChannelByte((sg * sa + dg * da * (1 - sa)) / outA);
                dst[di + 2] = clampChannelByte((sb * sa + db * da * (1 - sa)) / outA);
                dst[di + 3] = clampChannelByte(outA * 255);
            }
        }
    }

    return { width: outW, height: outH, data: dst };
}

/**
 * Encodes bottom-to-top RGBA layers into a genuine Adobe Photoshop `.psd` binary (`8BPS`, 8-bit RGB/RGBA with Unicode layer names).
 */
export function encodeLayersToPsdBytes(options: PsdExportOptions): Uint8Array {
    const width = Math.max(1, Math.round(options.width));
    const height = Math.max(1, Math.round(options.height));
    if (!options.layers.length) {
        throw new Error("至少需要 1 个有效图层才能导出 .PSD 文件");
    }

    const children: Layer[] = options.layers.map((layer, index) => {
        const left = Math.round(layer.left ?? 0);
        const top = Math.round(layer.top ?? 0);
        const lw = Math.max(1, Math.round(layer.imageData.width));
        const lh = Math.max(1, Math.round(layer.imageData.height));
        const name = (layer.name || `图层 ${index + 1}`).trim().slice(0, 120) || `图层 ${index + 1}`;
        return {
            name,
            left,
            top,
            right: left + lw,
            bottom: top + lh,
            opacity: typeof layer.opacity === "number" ? Math.max(0, Math.min(1, layer.opacity)) : 1,
            hidden: Boolean(layer.hidden),
            blendMode: "normal",
            imageData: {
                width: lw,
                height: lh,
                data: layer.imageData.data,
            },
        };
    });

    const composite = options.composite ?? compositePsdLayersRgba(width, height, options.layers);
    return writePsdUint8Array({
        width,
        height,
        channels: 4,
        bitsPerChannel: 8,
        colorMode: 3 as ColorMode,
        children,
        imageData: composite,
    });
}

export function encodeLayersToPsdBlob(options: PsdExportOptions): Blob {
    const bytes = encodeLayersToPsdBytes(options);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return new Blob([buffer], { type: "image/vnd.adobe.photoshop" });
}

/**
 * Detects when Art Canvas layers are laid out side-by-side in a horizontal split-layer gallery strip
 * so PSD export automatically aligns and stacks them at (0, 0) instead of spreading them across wide empty gaps.
 */
export function shouldStackSplitLayersForPsd(
    elements: ReadonlyArray<{ kind: string; x: number; y: number; width: number; height: number }>,
): boolean {
    const images = elements.filter((el) => el.kind === "image" && el.width > 0 && el.height > 0);
    if (images.length < 2 || images.length !== elements.length) return false;
    const base = images[0]!;
    const sorted = [...images].sort((a, b) => a.x - b.x);
    for (let i = 0; i < sorted.length; i++) {
        const curr = sorted[i]!;
        if (Math.abs(curr.width - base.width) / Math.max(1, base.width) > 0.08) return false;
        if (Math.abs(curr.height - base.height) / Math.max(1, base.height) > 0.08) return false;
        if (Math.abs(curr.y - base.y) > Math.max(24, base.height * 0.25)) return false;
        if (i > 0) {
            const prev = sorted[i - 1]!;
            if (curr.x < prev.x + prev.width - 8) return false;
        }
    }
    return true;
}

export function hasPsdMagicHeader(bytes: Uint8Array): boolean {
    return bytes.length >= 4 && bytes[0] === 0x38 && bytes[1] === 0x42 && bytes[2] === 0x50 && bytes[3] === 0x53; // "8BPS"
}
