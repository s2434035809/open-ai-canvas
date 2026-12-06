import ImageTracerRaw from "imagetracerjs";

import { hasUsableLayerTransparency, inspectLayerAlpha } from "@/lib/canvas/canvas-image-layers";
import { paintMaskStrokes, type MaskStroke } from "@/lib/canvas/image-mask-document";
import { getResourceBlob, resolveResourceUrl, resourceStorageKey } from "@/services/api/resources";
import { vectorizeRgbaWithVTracer, type VTracerOptions } from "./vtracer-browser";

export async function loadArtImageElement(src: string, assetId?: string): Promise<HTMLImageElement> {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const key = assetId ? resourceStorageKey(assetId) : src.startsWith("resource:") ? src : "";
    let tempUrl = "";
    try {
        if (key.startsWith("resource:")) {
            const blob = await getResourceBlob(key, { purpose: "browser-process" });
            if (blob) {
                tempUrl = URL.createObjectURL(blob);
                img.src = tempUrl;
            } else {
                img.src = resolveResourceUrl(key, src);
            }
        } else {
            img.src = resolveResourceUrl(src, src);
        }
        await img.decode();
        return img;
    } finally {
        if (tempUrl) window.setTimeout(() => URL.revokeObjectURL(tempUrl), 4000);
    }
}

type ImageTracerApi = {
    imagedataToSVG: (imgd: ImageData, options?: Record<string, unknown> | string) => string;
};

const ImageTracer = ((ImageTracerRaw as unknown as { default?: ImageTracerApi }).default || ImageTracerRaw) as ImageTracerApi;

/**
 * Smoothly blends server-reported progress with elapsed-time asymptotic curve (12% -> 92%)
 * so slow synchronous upstream image models visibly advance rather than looking frozen.
 */
export function computeSmoothTaskProgress(serverProgress: number, elapsedSec: number): number {
    const clampedServer = Math.max(0, Math.min(99, Math.round(serverProgress)));
    if (clampedServer >= 95) return clampedServer;
    const sec = Math.max(0, elapsedSec);
    const estimated = Math.round(12 + 80 * (1 - Math.exp(-sec / 28)));
    return Math.max(8, Math.min(92, Math.max(clampedServer, estimated)));
}

export type VectorizePreset = "poster" | "photo" | "bw" | "lineart";

export type VectorizeResult = {
    svgString: string;
    svgDataUrl: string;
    width: number;
    height: number;
    pathCount: number;
    engine: "vtracer-wasm" | "imagetracer";
};

export type SvgSplitLayer = {
    name: string;
    color: string;
    pathCount: number;
    isLineLayer: boolean;
    svgString: string;
    svgDataUrl: string;
};

export type AlphaMattingResult = {
    pngDataUrl: string;
    width: number;
    height: number;
    alreadyTransparent: boolean;
};

function ensureSvgViewBox(svg: string, width: number, height: number): string {
    if (/viewBox\s*=/i.test(svg)) return svg;
    return svg.replace(/<svg\b([^>]*)>/i, `<svg$1 viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet">`);
}

export function decodeSvgDataUrl(dataUrl: string): string {
    if (!dataUrl.startsWith("data:image/svg+xml")) return "";
    const comma = dataUrl.indexOf(",");
    if (comma < 0) return "";
    const header = dataUrl.slice(0, comma).toLowerCase();
    const body = dataUrl.slice(comma + 1);
    if (header.includes(";base64")) {
        try {
            return atob(body);
        } catch {
            return "";
        }
    }
    try {
        return decodeURIComponent(body);
    } catch {
        return body;
    }
}

function clearBorderBackdropRgba(rgba: Uint8ClampedArray, w: number, h: number, tolerance = 28): void {
    const cornerOffsets = [0, (w - 1) * 4, (h - 1) * w * 4, (h * w - 1) * 4];
    let hasOpaqueCorner = false;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let cnt = 0;
    for (const off of cornerOffsets) {
        if ((rgba[off + 3] ?? 255) < 16) continue;
        hasOpaqueCorner = true;
        sumR += rgba[off] ?? 255;
        sumG += rgba[off + 1] ?? 255;
        sumB += rgba[off + 2] ?? 255;
        cnt += 1;
    }
    if (!hasOpaqueCorner || cnt === 0) return;
    const bgR = sumR / cnt;
    const bgG = sumG / cnt;
    const bgB = sumB / cnt;
    if (bgR < 215 && bgG < 215 && bgB < 215) {
        // Only strip clearly uniform studio backdrops when asked
        let diffSum = 0;
        for (const off of cornerOffsets) {
            diffSum += Math.hypot((rgba[off] ?? 0) - bgR, (rgba[off + 1] ?? 0) - bgG, (rgba[off + 2] ?? 0) - bgB);
        }
        if (diffSum / cnt > 22) return;
    }

    const total = w * h;
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    const trySeed = (idx: number) => {
        if (visited[idx]) return;
        const off = idx * 4;
        if ((rgba[off + 3] ?? 255) < 16 || Math.hypot((rgba[off] ?? 0) - bgR, (rgba[off + 1] ?? 0) - bgG, (rgba[off + 2] ?? 0) - bgB) <= tolerance) {
            visited[idx] = 1;
            rgba[off + 3] = 0;
            queue[tail++] = idx;
        }
    };
    for (let x = 0; x < w; x++) {
        trySeed(x);
        trySeed((h - 1) * w + x);
    }
    for (let y = 1; y < h - 1; y++) {
        trySeed(y * w);
        trySeed(y * w + (w - 1));
    }
    while (head < tail) {
        const idx = queue[head++]!;
        const x = idx % w;
        const y = (idx - x) / w;
        if (x > 0) trySeed(idx - 1);
        if (x < w - 1) trySeed(idx + 1);
        if (y > 0) trySeed(idx - w);
        if (y < h - 1) trySeed(idx + w);
    }

    // Remove 1-2px neutral light-gray anti-aliased edge halos left between white background and dark outlines
    for (let pass = 0; pass < 2; pass++) {
        const toClear: number[] = [];
        for (let y = 0; y < h; y++) {
            const row = y * w;
            for (let x = 0; x < w; x++) {
                const idx = row + x;
                const off = idx * 4;
                if ((rgba[off + 3] ?? 255) < 16) continue;
                const nearCleared =
                    (x > 0 && rgba[(idx - 1) * 4 + 3] === 0) ||
                    (x < w - 1 && rgba[(idx + 1) * 4 + 3] === 0) ||
                    (y > 0 && rgba[(idx - w) * 4 + 3] === 0) ||
                    (y < h - 1 && rgba[(idx + w) * 4 + 3] === 0);
                if (!nearCleared) continue;
                const r = rgba[off] ?? 255;
                const g = rgba[off + 1] ?? 255;
                const b = rgba[off + 2] ?? 255;
                const lum = 0.299 * r + 0.587 * g + 0.114 * b;
                const sat = Math.max(r, g, b) - Math.min(r, g, b);
                if (lum >= 118 && sat <= 32) {
                    toClear.push(idx);
                } else if (lum < 118 && sat <= 24) {
                    rgba[off] = 10;
                    rgba[off + 1] = 10;
                    rgba[off + 2] = 10;
                }
            }
        }
        if (!toClear.length) break;
        for (const idx of toClear) {
            rgba[idx * 4 + 3] = 0;
        }
    }
}

type ExtractedInkInfo = {
    mask: Uint8Array;
    strokeWidth: number;
    inkHex: string;
    inkRatio: number;
};

function computeMaskMedianStrokeWidth(mask: Uint8Array, w: number, h: number): number {
    const total = w * h;
    const dist = new Float32Array(total);
    for (let i = 0; i < total; i++) {
        dist[i] = mask[i] ? 1e6 : 0;
    }
    for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
            const idx = row + x;
            if (!mask[idx]) continue;
            let d = dist[idx]!;
            if (x > 0) d = Math.min(d, dist[idx - 1]! + 1);
            if (y > 0) {
                d = Math.min(d, dist[idx - w]! + 1);
                if (x > 0) d = Math.min(d, dist[idx - w - 1]! + 1.414);
                if (x < w - 1) d = Math.min(d, dist[idx - w + 1]! + 1.414);
            }
            dist[idx] = d;
        }
    }
    const radii: number[] = [];
    for (let y = h - 1; y >= 0; y--) {
        const row = y * w;
        for (let x = w - 1; x >= 0; x--) {
            const idx = row + x;
            if (!mask[idx]) continue;
            let d = dist[idx]!;
            if (x < w - 1) d = Math.min(d, dist[idx + 1]! + 1);
            if (y < h - 1) {
                d = Math.min(d, dist[idx + w]! + 1);
                if (x < w - 1) d = Math.min(d, dist[idx + w + 1]! + 1.414);
                if (x > 0) d = Math.min(d, dist[idx + w - 1]! + 1.414);
            }
            dist[idx] = d;
            // Sample local ridge/maxima pixels for stable median stroke radius
            const left = x > 0 ? dist[idx - 1]! : 0;
            const right = x < w - 1 ? dist[idx + 1]! : 0;
            const up = y > 0 ? dist[idx - w]! : 0;
            const down = y < h - 1 ? dist[idx + w]! : 0;
            if ((d >= left && d >= right) || (d >= up && d >= down)) {
                radii.push(d);
            }
        }
    }
    if (!radii.length) return 3;
    radii.sort((a, b) => a - b);
    const medRadius = radii[Math.floor(radii.length * 0.45)] || 1.5;
    return Math.max(1.5, Math.min(18, Math.round(medRadius * 1.9 * 10) / 10));
}

function extractDarkInkMask(rgba: Uint8ClampedArray, w: number, h: number): ExtractedInkInfo | null {
    const total = w * h;
    const mask = new Uint8Array(total);
    let inkCount = 0;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    for (let i = 0; i < total; i++) {
        const off = i * 4;
        const a = rgba[off + 3] ?? 255;
        if (a < 48) continue;
        const r = rgba[off] ?? 255;
        const g = rgba[off + 1] ?? 255;
        const b = rgba[off + 2] ?? 255;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC - minC;
        if ((lum < 72 && maxC < 96 && sat < 38) || (lum < 86 && sat < 24)) {
            mask[i] = 1;
            inkCount += 1;
            rSum += r;
            gSum += g;
            bSum += b;
        }
    }
    const inkRatio = inkCount / Math.max(1, total);
    if (inkRatio < 0.0003 || inkRatio > 0.45) return null;
    const avgRgb: [number, number, number] = [
        Math.round(rSum / inkCount),
        Math.round(gSum / inkCount),
        Math.round(bSum / inkCount),
    ];
    return {
        mask,
        strokeWidth: computeMaskMedianStrokeWidth(mask, w, h),
        inkHex: rgbToHex(avgRgb),
        inkRatio,
    };
}

function extractSobelEdgeMask(rgba: Uint8ClampedArray, w: number, h: number): Uint8Array {
    const total = w * h;
    const lums = new Float32Array(total);
    for (let i = 0; i < total; i++) {
        const off = i * 4;
        if ((rgba[off + 3] ?? 255) < 48) {
            lums[i] = 255;
        } else {
            lums[i] = 0.299 * (rgba[off] ?? 255) + 0.587 * (rgba[off + 1] ?? 255) + 0.114 * (rgba[off + 2] ?? 255);
        }
    }
    const mask = new Uint8Array(total);
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            const idx = y * w + x;
            const tl = lums[idx - w - 1]!;
            const t = lums[idx - w]!;
            const tr = lums[idx - w + 1]!;
            const l = lums[idx - 1]!;
            const r = lums[idx + 1]!;
            const bl = lums[idx + w - 1]!;
            const b = lums[idx + w]!;
            const br = lums[idx + w + 1]!;
            const gx = -tl + tr - 2 * l + 2 * r - bl + br;
            const gy = -tl - 2 * t - tr + bl + 2 * b + br;
            if (Math.hypot(gx, gy) >= 68) mask[idx] = 1;
        }
    }
    return mask;
}

function thinMaskZhangSuen(srcMask: Uint8Array, w: number, h: number): Uint8Array {
    const img = new Uint8Array(srcMask);
    const toZero: number[] = [];
    let changed = true;
    let iter = 0;
    while (changed && iter < 36) {
        changed = false;
        iter += 1;
        for (let step = 0; step < 2; step++) {
            toZero.length = 0;
            for (let y = 1; y < h - 1; y++) {
                const row = y * w;
                for (let x = 1; x < w - 1; x++) {
                    const idx = row + x;
                    if (!img[idx]) continue;
                    const p2 = img[idx - w]!;
                    const p3 = img[idx - w + 1]!;
                    const p4 = img[idx + 1]!;
                    const p5 = img[idx + w + 1]!;
                    const p6 = img[idx + w]!;
                    const p7 = img[idx + w - 1]!;
                    const p8 = img[idx - 1]!;
                    const p9 = img[idx - w - 1]!;
                    const neighbors = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
                    if (neighbors < 2 || neighbors > 6) continue;
                    let transitions = 0;
                    if (!p2 && p3) transitions++;
                    if (!p3 && p4) transitions++;
                    if (!p4 && p5) transitions++;
                    if (!p5 && p6) transitions++;
                    if (!p6 && p7) transitions++;
                    if (!p7 && p8) transitions++;
                    if (!p8 && p9) transitions++;
                    if (!p9 && p2) transitions++;
                    if (transitions !== 1) continue;
                    if (step === 0) {
                        if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue;
                    } else {
                        if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) continue;
                    }
                    toZero.push(idx);
                }
            }
            if (toZero.length > 0) {
                changed = true;
                for (let k = 0; k < toZero.length; k++) img[toZero[k]!] = 0;
            }
        }
    }
    return img;
}

function rdpSimplifyPoints(pts: Array<{ x: number; y: number }>, epsilon: number): Array<{ x: number; y: number }> {
    if (pts.length <= 2) return pts;
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    const lenSq = dx * dx + dy * dy;
    let maxDist = 0;
    let splitIdx = -1;
    for (let i = 1; i < pts.length - 1; i++) {
        const p = pts[i]!;
        let dist: number;
        if (lenSq < 1e-6) {
            dist = Math.hypot(p.x - first.x, p.y - first.y);
        } else {
            const t = ((p.x - first.x) * dx + (p.y - first.y) * dy) / lenSq;
            dist = Math.hypot(p.x - (first.x + t * dx), p.y - (first.y + t * dy));
        }
        if (dist > maxDist) {
            maxDist = dist;
            splitIdx = i;
        }
    }
    if (maxDist > epsilon && splitIdx > 0) {
        const left = rdpSimplifyPoints(pts.slice(0, splitIdx + 1), epsilon);
        const right = rdpSimplifyPoints(pts.slice(splitIdx), epsilon);
        return [...left.slice(0, -1), ...right];
    }
    return [first, last];
}

function polylineToSmoothCubicPath(pts: Array<{ x: number; y: number }>, closed: boolean): string {
    if (pts.length < 2) return "";
    const fmt = (n: number) => Number(n.toFixed(1));
    if (pts.length === 2 && !closed) {
        return `M${fmt(pts[0]!.x)},${fmt(pts[0]!.y)}L${fmt(pts[1]!.x)},${fmt(pts[1]!.y)}`;
    }
    const n = pts.length;
    const cmds: string[] = [`M${fmt(pts[0]!.x)},${fmt(pts[0]!.y)}`];
    const limit = closed ? n : n - 1;
    for (let i = 0; i < limit; i++) {
        const p0 = pts[i > 0 ? i - 1 : closed ? n - 1 : 0]!;
        const p1 = pts[i]!;
        const p2 = pts[(i + 1) % n]!;
        const p3 = pts[i + 2 < n ? i + 2 : closed ? (i + 2) % n : n - 1]!;
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;
        cmds.push(`C${fmt(cp1x)},${fmt(cp1y)},${fmt(cp2x)},${fmt(cp2y)},${fmt(p2.x)},${fmt(p2.y)}`);
    }
    if (closed) cmds.push("Z");
    return cmds.join("");
}

function traceSkeletonCenterlinePaths(skel: Uint8Array, w: number, h: number): string[] {
    const DIRS: ReadonlyArray<[number, number]> = [
        [1, 0],
        [1, 1],
        [0, 1],
        [-1, 1],
        [-1, 0],
        [-1, -1],
        [0, -1],
        [1, -1],
    ];
    const deg = new Uint8Array(w * h);
    const activeNodes: number[] = [];
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            const idx = y * w + x;
            if (!skel[idx]) continue;
            let count = 0;
            for (const [dx, dy] of DIRS) {
                if (skel[(y + dy) * w + (x + dx)]) count++;
            }
            deg[idx] = count;
            if (count >= 1) activeNodes.push(idx);
        }
    }

    const visitedEdges = new Set<string>();
    const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
    const walkChain = (start: number, next: number): Array<{ x: number; y: number }> => {
        const pts: Array<{ x: number; y: number }> = [
            { x: start % w, y: Math.floor(start / w) },
            { x: next % w, y: Math.floor(next / w) },
        ];
        visitedEdges.add(edgeKey(start, next));
        let prev = start;
        let curr = next;
        for (let guard = 0; guard < 12000; guard++) {
            if (deg[curr]! !== 2 || curr === start) break;
            const cx = curr % w;
            const cy = Math.floor(curr / w);
            let chosen = -1;
            for (const [dx, dy] of DIRS) {
                const nb = (cy + dy) * w + (cx + dx);
                if (nb === prev || !skel[nb]) continue;
                if (!visitedEdges.has(edgeKey(curr, nb))) {
                    chosen = nb;
                    break;
                }
            }
            if (chosen < 0) break;
            visitedEdges.add(edgeKey(curr, chosen));
            pts.push({ x: chosen % w, y: Math.floor(chosen / w) });
            prev = curr;
            curr = chosen;
        }
        return pts;
    };

    const rawChains: Array<{ pts: Array<{ x: number; y: number }>; closed: boolean }> = [];
    // Pass 1: start from endpoints & junctions (deg !== 2)
    for (const idx of activeNodes) {
        if (deg[idx] === 2) continue;
        const x = idx % w;
        const y = Math.floor(idx / w);
        for (const [dx, dy] of DIRS) {
            const nb = (y + dy) * w + (x + dx);
            if (!skel[nb] || visitedEdges.has(edgeKey(idx, nb))) continue;
            const pts = walkChain(idx, nb);
            if (pts.length >= 2) rawChains.push({ pts, closed: false });
        }
    }
    // Pass 2: remaining closed loops (all deg === 2)
    for (const idx of activeNodes) {
        const x = idx % w;
        const y = Math.floor(idx / w);
        for (const [dx, dy] of DIRS) {
            const nb = (y + dy) * w + (x + dx);
            if (!skel[nb] || visitedEdges.has(edgeKey(idx, nb))) continue;
            const pts = walkChain(idx, nb);
            if (pts.length >= 4) {
                const first = pts[0]!;
                const last = pts[pts.length - 1]!;
                const closed = Math.hypot(first.x - last.x, first.y - last.y) <= 2.2;
                rawChains.push({ pts: closed ? pts.slice(0, -1) : pts, closed });
            }
        }
    }

    const outPaths: string[] = [];
    for (const chain of rawChains) {
        const simplified = rdpSimplifyPoints(chain.pts, 1.4);
        if (simplified.length < 2) continue;
        const pathD = polylineToSmoothCubicPath(simplified, chain.closed);
        if (pathD) outPaths.push(pathD);
    }
    return outPaths;
}

function inpaintMaskFromNeighbors(rgba: Uint8ClampedArray, w: number, h: number, mask: Uint8Array, sweeps = 8): void {
    const filled = new Uint8Array(mask);
    const DIRS: ReadonlyArray<[number, number]> = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [-1, -1],
        [1, -1],
        [-1, 1],
    ];
    for (let pass = 0; pass < sweeps; pass++) {
        const nextClear: Array<{ idx: number; r: number; g: number; b: number; a: number }> = [];
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const idx = y * w + x;
                if (!filled[idx]) continue;
                let rSum = 0;
                let gSum = 0;
                let bSum = 0;
                let aSum = 0;
                let cnt = 0;
                for (const [dx, dy] of DIRS) {
                    const nx = x + dx;
                    const ny = y + dy;
                    if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                    const nIdx = ny * w + nx;
                    if (filled[nIdx]) continue;
                    const noff = nIdx * 4;
                    rSum += rgba[noff]!;
                    gSum += rgba[noff + 1]!;
                    bSum += rgba[noff + 2]!;
                    aSum += rgba[noff + 3]!;
                    cnt += 1;
                }
                if (cnt > 0) {
                    nextClear.push({
                        idx,
                        r: Math.round(rSum / cnt),
                        g: Math.round(gSum / cnt),
                        b: Math.round(bSum / cnt),
                        a: Math.round(aSum / cnt),
                    });
                }
            }
        }
        if (!nextClear.length) break;
        for (const item of nextClear) {
            const off = item.idx * 4;
            rgba[off] = item.r;
            rgba[off + 1] = item.g;
            rgba[off + 2] = item.b;
            rgba[off + 3] = item.a;
            filled[item.idx] = 0;
        }
    }
}

function buildCenterlineStrokesResult(
    rgba: Uint8ClampedArray,
    w: number,
    h: number,
    naturalW: number,
    naturalH: number,
): VectorizeResult {
    const inkInfo = extractDarkInkMask(rgba, w, h);
    const mask = inkInfo ? inkInfo.mask : extractSobelEdgeMask(rgba, w, h);
    const strokeWidth = inkInfo ? inkInfo.strokeWidth : 2.2;
    const strokeHex = inkInfo ? inkInfo.inkHex : "#111827";
    const skel = thinMaskZhangSuen(mask, w, h);
    const strokePaths = traceSkeletonCenterlinePaths(skel, w, h);
    const body = strokePaths
        .map(
            (d) =>
                `<path d="${d}" fill="none" stroke="${strokeHex}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`,
        )
        .join("\n");
    const svgString = `<?xml version="1.0" encoding="UTF-8"?>\n<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">\n<g id="strokes-layer" fill="none" stroke="${strokeHex}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">\n${body}\n</g>\n</svg>`;
    return {
        svgString,
        svgDataUrl: `data:image/svg+xml;utf8,${encodeURIComponent(svgString)}`,
        width: naturalW,
        height: naturalH,
        pathCount: strokePaths.length,
        engine: "vtracer-wasm",
    };
}

export function buildVTracerOptions(preset: VectorizePreset = "poster", colors?: number): VTracerOptions {
    if (preset === "lineart") {
        return {
            preset: "bw",
            clustering: "bw",
            adaptive: false,
            binaryThreshold: 128,
            hierarchical: "cutout",
            mode: "spline",
            filterSpeckle: 2,
            cornerThreshold: 55,
            lengthThreshold: 3,
            maxIterations: 10,
            spliceThreshold: 40,
            simplify: 0.9,
            pathPrecision: 2,
            optimize: 2,
        };
    }
    if (preset === "bw") {
        return {
            preset: "bw",
            clustering: "bw",
            adaptive: true,
            mode: "spline",
            filterSpeckle: 4,
            cornerThreshold: 60,
            lengthThreshold: 4,
            maxIterations: 10,
            spliceThreshold: 45,
            simplify: 1.0,
            pathPrecision: 2,
            optimize: 2,
        };
    }
    if (preset === "photo") {
        return {
            preset: "photo",
            clustering: "color-cluster",
            hierarchical: "stacked",
            mode: "spline",
            filterSpeckle: 8,
            colorPrecision: 7,
            layerDifference: 20,
            cornerThreshold: 55,
            lengthThreshold: 4,
            maxIterations: 10,
            spliceThreshold: 45,
            simplify: 1.1,
            pathPrecision: 2,
            maxColors: colors ?? 20,
            optimize: 2,
        };
    }
    return {
        preset: "poster",
        clustering: "color-cluster",
        hierarchical: "cutout",
        mode: "spline",
        filterSpeckle: 6,
        colorPrecision: 7,
        layerDifference: 10,
        cornerThreshold: 58,
        lengthThreshold: 3,
        maxIterations: 10,
        spliceThreshold: 45,
        simplify: 1.0,
        pathPrecision: 2,
        maxColors: colors ?? 18,
        optimize: 2,
    };
}

function isolateCleanLineartMaskRgba(rgba: Uint8ClampedArray, w: number, h: number): void {
    const inkInfo = extractDarkInkMask(rgba, w, h);
    const mask = inkInfo ? inkInfo.mask : extractSobelEdgeMask(rgba, w, h);
    const total = w * h;
    for (let i = 0; i < total; i++) {
        const off = i * 4;
        if (mask[i]) {
            rgba[off] = 0;
            rgba[off + 1] = 0;
            rgba[off + 2] = 0;
            rgba[off + 3] = 255;
        } else {
            rgba[off] = 255;
            rgba[off + 1] = 255;
            rgba[off + 2] = 255;
            rgba[off + 3] = 0;
        }
    }
}

/**
 * High-precision Rust WebAssembly vectorization (`@visioncortex/vtracer`) producing smooth
 * cutout Bezier spline contours. In `lineart` mode, isolates dark ink outlines first so bright
 * colored regions and split backgrounds never merge into solid black blobs.
 */
export async function traceImageToVectorSvgAsync(
    img: HTMLImageElement,
    opts: { preset?: VectorizePreset; colors?: number; maxEdge?: number; stripWhiteBg?: boolean } = {},
): Promise<VectorizeResult> {
    const maxEdge = Math.max(128, Math.min(1280, opts.maxEdge ?? 960));
    const scale = Math.min(1, maxEdge / Math.max(1, img.naturalWidth, img.naturalHeight));
    const w = Math.max(16, Math.round(img.naturalWidth * scale));
    const h = Math.max(16, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("无法创建矢量化画布");
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const preset = opts.preset ?? ((opts.colors ?? 8) <= 2 ? "bw" : (opts.colors ?? 8) >= 16 ? "photo" : "poster");

    if (preset === "lineart") {
        isolateCleanLineartMaskRgba(imgData.data, w, h);
    } else if (opts.stripWhiteBg) {
        clearBorderBackdropRgba(imgData.data, w, h, 34);
    }

    try {
        const rgba = new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength);
        const rawSvg = await vectorizeRgbaWithVTracer(rgba, w, h, buildVTracerOptions(preset, opts.colors));
        const svgString = ensureSvgViewBox(rawSvg, w, h);
        const pathCount = (svgString.match(/<path\b/gi) || []).length;
        const svgDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svgString)}`;
        return {
            svgString,
            svgDataUrl,
            width: img.naturalWidth,
            height: img.naturalHeight,
            pathCount,
            engine: "vtracer-wasm",
        };
    } catch {
        return traceImageToVectorSvg(img, opts);
    }
}

/**
 * Synchronous Bezier contour fallback via `imagetracerjs`.
 */
export function traceImageToVectorSvg(img: HTMLImageElement, opts: { preset?: VectorizePreset; colors?: number; maxEdge?: number } = {}): VectorizeResult {
    const maxEdge = Math.max(128, Math.min(1024, opts.maxEdge ?? 720));
    const scale = Math.min(1, maxEdge / Math.max(1, img.naturalWidth, img.naturalHeight));
    const w = Math.max(16, Math.round(img.naturalWidth * scale));
    const h = Math.max(16, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("无法创建矢量化画布");
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    if (opts.preset === "lineart") {
        return buildCenterlineStrokesResult(imgData.data, w, h, img.naturalWidth, img.naturalHeight);
    }
    const svgString = ensureSvgViewBox(
        ImageTracer.imagedataToSVG(imgData, {
            numberofcolors: opts.colors ?? 12,
            mincolorratio: 0.015,
            colorquantcycles: 3,
            ltres: 1.2,
            qtres: 1.2,
            pathomit: 18,
            roundcoords: 2,
            blurradius: 1,
            strokewidth: 0,
            linefilter: true,
            viewbox: true,
        }),
        w,
        h,
    );
    const pathCount = (svgString.match(/<path\b/gi) || []).length;
    const svgDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svgString)}`;
    return {
        svgString,
        svgDataUrl,
        width: img.naturalWidth,
        height: img.naturalHeight,
        pathCount,
        engine: "imagetracer",
    };
}

function parseSvgCanvasMeta(svgString: string): { width: number; height: number; viewBox: string } {
    const svgMatch = svgString.match(/<svg\b([^>]*)>/i);
    const attrs = svgMatch?.[1] || "";
    const vbMatch = attrs.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
    if (vbMatch) {
        const nums = vbMatch[1]!
            .trim()
            .split(/[\s,]+/)
            .map(Number);
        if (nums.length === 4 && nums.every(Number.isFinite) && nums[2]! > 0 && nums[3]! > 0) {
            return { width: nums[2]!, height: nums[3]!, viewBox: `${nums[0]} ${nums[1]} ${nums[2]} ${nums[3]}` };
        }
    }
    const wMatch = attrs.match(/\bwidth\s*=\s*["']([\d.]+)/i);
    const hMatch = attrs.match(/\bheight\s*=\s*["']([\d.]+)/i);
    const width = Math.max(1, Math.round(Number(wMatch?.[1]) || 960));
    const height = Math.max(1, Math.round(Number(hMatch?.[1]) || 720));
    return { width, height, viewBox: `0 0 ${width} ${height}` };
}

function parseRgbHex(color: string): [number, number, number] | null {
    const raw = color.trim().toLowerCase();
    if (!raw || raw === "none" || raw === "transparent") return null;
    if (raw === "black") return [0, 0, 0];
    if (raw === "white") return [255, 255, 255];
    const hex6 = raw.match(/^#([0-9a-f]{6})$/);
    if (hex6) {
        const n = parseInt(hex6[1]!, 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    const hex3 = raw.match(/^#([0-9a-f]{3})$/);
    if (hex3) {
        const s = hex3[1]!;
        return [parseInt(s[0]! + s[0]!, 16), parseInt(s[1]! + s[1]!, 16), parseInt(s[2]! + s[2]!, 16)];
    }
    const rgb = raw.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
    if (rgb) {
        return [Math.round(Number(rgb[1])), Math.round(Number(rgb[2])), Math.round(Number(rgb[3]))];
    }
    return null;
}

function rgbToHex([r, g, b]: [number, number, number]): string {
    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase()}`;
}

function extractSvgPathsWithStyles(svgString: string): {
    width: number;
    height: number;
    viewBox: string;
    paths: Array<{ d: string; fill: string; stroke: string; strokeWidth: string }>;
} {
    const meta = parseSvgCanvasMeta(svgString);
    const fillStack: string[] = [""];
    const strokeStack: string[] = [""];
    const paths: Array<{ d: string; fill: string; stroke: string; strokeWidth: string }> = [];
    const tokenRe = /<g\b([^>]*)>|<\/g\s*>|<path\b([^>]*)\/?>/gi;
    let match: RegExpExecArray | null;
    while ((match = tokenRe.exec(svgString)) !== null) {
        const full = match[0]!;
        if (full.startsWith("</g")) {
            if (fillStack.length > 1) fillStack.pop();
            if (strokeStack.length > 1) strokeStack.pop();
            continue;
        }
        if (full.startsWith("<g")) {
            const gAttrs = match[1] || "";
            const gFill = gAttrs.match(/\bfill\s*=\s*["']([^"']+)["']/i)?.[1] ?? fillStack[fillStack.length - 1] ?? "";
            const gStroke = gAttrs.match(/\bstroke\s*=\s*["']([^"']+)["']/i)?.[1] ?? strokeStack[strokeStack.length - 1] ?? "";
            if (!full.endsWith("/>")) {
                fillStack.push(gFill);
                strokeStack.push(gStroke);
            }
            continue;
        }
        const pAttrs = match[2] || "";
        const d = pAttrs.match(/\bd\s*=\s*["']([^"']+)["']/i)?.[1]?.trim();
        if (!d) continue;
        const fillAttr = pAttrs.match(/\bfill\s*=\s*["']([^"']+)["']/i)?.[1];
        const strokeAttr = pAttrs.match(/\bstroke\s*=\s*["']([^"']+)["']/i)?.[1];
        const swAttr = pAttrs.match(/\bstroke-width\s*=\s*["']([^"']+)["']/i)?.[1] || "";
        const stroke = (strokeAttr ?? strokeStack[strokeStack.length - 1] ?? "").trim();
        let fill = (fillAttr ?? fillStack[fillStack.length - 1] ?? "").trim();
        if (!fill) {
            fill = stroke && stroke !== "none" ? "none" : "#000000";
        }
        const rgb = parseRgbHex(fill);
        if (rgb) {
            const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
            const isFullFrameStart = d.startsWith(`M0,${meta.height}`) || d.startsWith("M0,0") || d.startsWith("M0 0");
            const touchesWidth = d.includes(`${meta.width},0`) || d.includes(`${meta.width} `);
            if (lum >= 242 && isFullFrameStart && touchesWidth) {
                continue;
            }
        }
        paths.push({ d, fill, stroke, strokeWidth: swAttr });
    }
    return { ...meta, paths };
}

/**
 * Converts a filled vectorized SVG into clean vector stroke contours (`fill="none" stroke="..."`),
 * stripping full-canvas background box paths so lines can be inspected or exported cleanly.
 */
export function convertSvgToWireframe(
    svgString: string,
    opts: { strokeColor?: string; strokeWidth?: number } = {},
): VectorizeResult {
    const strokeColor = opts.strokeColor || "#111827";
    const strokeWidth = Math.max(0.5, opts.strokeWidth ?? 1.8);
    const { width, height, viewBox, paths } = extractSvgPathsWithStyles(svgString);
    const wirePaths = paths.map(
        (p) =>
            `<path d="${p.d}" fill="none" stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
    const outSvg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet">\n${wirePaths.join("\n")}\n</svg>`;
    return {
        svgString: outSvg,
        svgDataUrl: `data:image/svg+xml;utf8,${encodeURIComponent(outSvg)}`,
        width,
        height,
        pathCount: wirePaths.length,
        engine: "vtracer-wasm",
    };
}

/**
 * Splits a vector SVG into independent aligned canvas SVG layers grouped by clustered color/linework
 * (`by-color`) or individual `<path>` elements (`by-path`).
 */
export function splitSvgIntoLayerSvgs(svgString: string, mode: "by-color" | "by-path" = "by-color", maxLayers = 20): SvgSplitLayer[] {
    const { width, height, viewBox, paths } = extractSvgPathsWithStyles(svgString);
    if (!paths.length) return [];

    const buildSingleSvg = (items: typeof paths): { svgString: string; svgDataUrl: string } => {
        const body = items
            .map((p) => {
                const attrs = [`d="${p.d}"`, `fill="${p.fill || "none"}"`];
                if (p.stroke && p.stroke !== "none") {
                    attrs.push(`stroke="${p.stroke}"`);
                    if (p.strokeWidth) attrs.push(`stroke-width="${p.strokeWidth}"`);
                    attrs.push(`stroke-linecap="round"`, `stroke-linejoin="round"`);
                }
                return `<path ${attrs.join(" ")}/>`;
            })
            .join("\n");
        const out = `<?xml version="1.0" encoding="UTF-8"?>\n<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet">\n${body}\n</svg>`;
        return { svgString: out, svgDataUrl: `data:image/svg+xml;utf8,${encodeURIComponent(out)}` };
    };

    if (mode === "by-path") {
        const sorted = [...paths].sort((a, b) => b.d.length - a.d.length);
        const buckets: Array<typeof paths> = [];
        const limit = Math.max(1, maxLayers);
        for (let i = 0; i < sorted.length; i++) {
            if (i < limit - 1 || sorted.length <= limit) {
                buckets.push([sorted[i]!]);
            } else {
                if (!buckets[limit - 1]) buckets[limit - 1] = [];
                buckets[limit - 1]!.push(sorted[i]!);
            }
        }
        return buckets.map((bucket, idx) => {
            const color = bucket[0]?.fill && bucket[0].fill !== "none" ? bucket[0].fill : bucket[0]?.stroke || "#111827";
            const rgb = parseRgbHex(color);
            const lum = rgb ? 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] : 0;
            const sat = rgb ? Math.max(...rgb) - Math.min(...rgb) : 0;
            const isLineLayer = Boolean(bucket[0]?.fill === "none" || (rgb && lum < 92 && sat < 45));
            const built = buildSingleSvg(bucket);
            return {
                name: `${isLineLayer ? "线稿路径" : "色块路径"}_${String(idx + 1).padStart(2, "0")}`,
                color,
                pathCount: bucket.length,
                isLineLayer,
                ...built,
            };
        });
    }

    type ColorCluster = { rgb: [number, number, number] | null; colorKey: string; isStrokeCluster: boolean; items: typeof paths };
    const clusters: ColorCluster[] = [];
    for (const p of paths) {
        const isStrokeCluster = p.fill === "none" && Boolean(p.stroke && p.stroke !== "none");
        const effColor = isStrokeCluster ? p.stroke : p.fill && p.fill !== "none" ? p.fill : p.stroke || "#000000";
        const rgb = parseRgbHex(effColor);
        let target: ColorCluster | undefined;
        if (rgb) {
            target = clusters.find(
                (c) => c.isStrokeCluster === isStrokeCluster && c.rgb && Math.hypot(c.rgb[0] - rgb[0], c.rgb[1] - rgb[1], c.rgb[2] - rgb[2]) <= 18,
            );
        } else {
            target = clusters.find((c) => c.isStrokeCluster === isStrokeCluster && !c.rgb && c.colorKey === effColor);
        }
        if (target) {
            target.items.push(p);
        } else {
            clusters.push({ rgb, colorKey: rgb ? rgbToHex(rgb) : effColor, isStrokeCluster, items: [p] });
        }
    }

    const mapped = clusters.map((c) => {
        const lum = c.rgb ? 0.299 * c.rgb[0] + 0.587 * c.rgb[1] + 0.114 * c.rgb[2] : 0;
        const sat = c.rgb ? Math.max(...c.rgb) - Math.min(...c.rgb) : 0;
        const isLineLayer = Boolean(c.isStrokeCluster || (c.rgb && lum < 95 && sat < 45));
        return { ...c, lum, isLineLayer };
    });

    // Fills bottom-most (brightest first), stroke/outline layers on top
    mapped.sort((a, b) => {
        if (a.isStrokeCluster !== b.isStrokeCluster) return a.isStrokeCluster ? 1 : -1;
        if (a.isLineLayer !== b.isLineLayer) return a.isLineLayer ? 1 : -1;
        return b.lum - a.lum;
    });

    const capped = mapped.slice(0, Math.max(1, maxLayers));
    if (mapped.length > capped.length) {
        const rest = mapped.slice(capped.length).flatMap((m) => m.items);
        capped[capped.length - 1]!.items.push(...rest);
    }

    return capped.map((c, idx) => {
        const built = buildSingleSvg(c.items);
        const label = c.isStrokeCluster
            ? `矢量描边_${c.colorKey}`
            : c.isLineLayer
              ? `线稿轮廓_${c.colorKey}`
              : `色块层_${String(idx + 1).padStart(2, "0")}_${c.colorKey}`;
        return {
            name: label,
            color: c.colorKey,
            pathCount: c.items.length,
            isLineLayer: c.isLineLayer,
            ...built,
        };
    });
}

/**
 * Extract true transparent Alpha PNG foreground:
 * 1) Preserves already-transparent PNGs using `inspectLayerAlpha`.
 * 2) Otherwise samples full 4-edge perimeter backdrop colors and performs fast border-connected BFS flood fill + soft edge alpha feathering.
 * Enclosed interior highlights (white shirts, eyes, logos) are never touched.
 */
export function extractTransparentForegroundAlpha(img: HTMLImageElement, tolerance = 34): AlphaMattingResult {
    const w = Math.max(1, img.naturalWidth);
    const h = Math.max(1, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("无法创建去背画布");
    ctx.drawImage(img, 0, 0, w, h);

    const imageData = ctx.getImageData(0, 0, w, h);
    const rgba = imageData.data;

    try {
        const info = inspectLayerAlpha(w, h, rgba);
        if (hasUsableLayerTransparency(info)) {
            return {
                pngDataUrl: canvas.toDataURL("image/png"),
                width: w,
                height: h,
                alreadyTransparent: true,
            };
        }
    } catch {
        /* proceed to border flood fill if >16M px check threw */
    }

    // Build quantized color buckets from perimeter pixels (2px border ring)
    const borderBuckets = new Map<number, { rSum: number; gSum: number; bSum: number; count: number }>();
    const addSample = (x: number, y: number) => {
        const off = (y * w + x) * 4;
        if ((rgba[off + 3] ?? 255) < 16) return;
        const r = rgba[off] ?? 255;
        const g = rgba[off + 1] ?? 255;
        const b = rgba[off + 2] ?? 255;
        const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
        const cur = borderBuckets.get(key) || { rSum: 0, gSum: 0, bSum: 0, count: 0 };
        cur.rSum += r;
        cur.gSum += g;
        cur.bSum += b;
        cur.count += 1;
        borderBuckets.set(key, cur);
    };

    const ring = Math.min(3, Math.max(1, Math.floor(Math.min(w, h) * 0.01)));
    for (let y = 0; y < h; y++) {
        for (let r = 0; r < ring; r++) {
            addSample(r, y);
            addSample(w - 1 - r, y);
        }
    }
    for (let x = 0; x < w; x++) {
        for (let r = 0; r < ring; r++) {
            addSample(x, r);
            addSample(x, h - 1 - r);
        }
    }

    const bgPalette = Array.from(borderBuckets.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 6)
        .map((b) => [b.rSum / b.count, b.gSum / b.count, b.bSum / b.count] as const);
    if (bgPalette.length === 0) {
        bgPalette.push([255, 255, 255]);
    }

    const colorDistToPalette = (r: number, g: number, b: number) => {
        let minD = Number.POSITIVE_INFINITY;
        for (const [br, bg, bb] of bgPalette) {
            const dr = r - br;
            const dg = g - bg;
            const db = b - bb;
            const d = Math.sqrt(dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114) * 1.45;
            if (d < minD) minD = d;
        }
        return minD;
    };

    const bgHasDark = bgPalette.some(([br, bg, bb]) => 0.299 * br + 0.587 * bg + 0.114 * bb < 55);
    const total = w * h;
    const bgMask = new Uint8Array(total); // 1 = background connected to border, 0 = foreground
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const tryEnqueue = (idx: number, refR: number, refG: number, refB: number, strictTol: number) => {
        if (visited[idx]) return;
        const off = idx * 4;
        const a = rgba[off + 3] ?? 255;
        if (a < 16) {
            visited[idx] = 1;
            bgMask[idx] = 1;
            queue[tail++] = idx;
            return;
        }
        const r = rgba[off] ?? 255;
        const g = rgba[off + 1] ?? 255;
        const b = rgba[off + 2] ?? 255;
        // Stop cleanly at dark outline walls when backdrop itself is non-black
        if (!bgHasDark) {
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            if (lum < 82 && Math.max(r, g, b) < 105) return;
        }
        const localDelta = Math.hypot(r - refR, g - refG, b - refB);
        const palDelta = colorDistToPalette(r, g, b);
        if (palDelta <= strictTol && localDelta <= strictTol * 1.1) {
            visited[idx] = 1;
            bgMask[idx] = 1;
            queue[tail++] = idx;
        }
    };

    const hardTol = Math.max(16, tolerance);
    // Seed border pixels
    for (let x = 0; x < w; x++) {
        for (const y of [0, h - 1]) {
            const idx = y * w + x;
            const off = idx * 4;
            if (colorDistToPalette(rgba[off] ?? 255, rgba[off + 1] ?? 255, rgba[off + 2] ?? 255) <= hardTol * 1.15) {
                visited[idx] = 1;
                bgMask[idx] = 1;
                queue[tail++] = idx;
            }
        }
    }
    for (let y = 1; y < h - 1; y++) {
        for (const x of [0, w - 1]) {
            const idx = y * w + x;
            const off = idx * 4;
            if (!visited[idx] && colorDistToPalette(rgba[off] ?? 255, rgba[off + 1] ?? 255, rgba[off + 2] ?? 255) <= hardTol * 1.15) {
                visited[idx] = 1;
                bgMask[idx] = 1;
                queue[tail++] = idx;
            }
        }
    }

    while (head < tail) {
        const idx = queue[head++]!;
        const x = idx % w;
        const y = (idx - x) / w;
        const off = idx * 4;
        const r = rgba[off] ?? 255;
        const g = rgba[off + 1] ?? 255;
        const b = rgba[off + 2] ?? 255;
        if (x > 0) tryEnqueue(idx - 1, r, g, b, hardTol);
        if (x < w - 1) tryEnqueue(idx + 1, r, g, b, hardTol);
        if (y > 0) tryEnqueue(idx - w, r, g, b, hardTol);
        if (y < h - 1) tryEnqueue(idx + w, r, g, b, hardTol);
    }

    // Apply soft alpha feathering & gentle backdrop decontamination on 1px silhouette fringe
    const softBand = hardTol * 1.45;
    for (let idx = 0; idx < total; idx++) {
        const off = idx * 4;
        if (bgMask[idx]) {
            rgba[off + 3] = 0;
            continue;
        }
        const x = idx % w;
        const y = (idx - x) / w;
        const touchesBg = (x > 0 && bgMask[idx - 1]) || (x < w - 1 && bgMask[idx + 1]) || (y > 0 && bgMask[idx - w]) || (y < h - 1 && bgMask[idx + w]);
        if (touchesBg) {
            const r = rgba[off] ?? 0;
            const g = rgba[off + 1] ?? 0;
            const b = rgba[off + 2] ?? 0;
            const dist = colorDistToPalette(r, g, b);
            if (dist < softBand) {
                const alphaFactor = Math.max(0.18, Math.min(1, (dist - hardTol * 0.45) / (softBand - hardTol * 0.45)));
                rgba[off + 3] = Math.round((rgba[off + 3] ?? 255) * alphaFactor);
            }
        }
    }

    ctx.putImageData(imageData, 0, 0);
    return {
        pngDataUrl: canvas.toDataURL("image/png"),
        width: w,
        height: h,
        alreadyTransparent: false,
    };
}

/**
 * Picks closest standard backend aspect ratio string from pixel dimensions so AI edits preserve composition.
 */
export function aspectRatioFromDimensions(width: number, height: number): "1:1" | "4:3" | "3:4" | "16:9" | "9:16" | "3:2" | "2:3" {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const r = w / h;
    const candidates: Array<{ label: "1:1" | "4:3" | "3:4" | "16:9" | "9:16" | "3:2" | "2:3"; value: number }> = [
        { label: "1:1", value: 1 },
        { label: "4:3", value: 4 / 3 },
        { label: "3:4", value: 3 / 4 },
        { label: "16:9", value: 16 / 9 },
        { label: "9:16", value: 9 / 16 },
        { label: "3:2", value: 3 / 2 },
        { label: "2:3", value: 2 / 3 },
    ];
    let best = candidates[0]!;
    let minDiff = Math.abs(Math.log(r / best.value));
    for (const c of candidates.slice(1)) {
        const diff = Math.abs(Math.log(r / c.value));
        if (diff < minDiff) {
            minDiff = diff;
            best = c;
        }
    }
    return best.label;
}

/**
 * Spatial outpaint framing guide canvas: preserves exact center/anchored image while seamlessly extending soft edge bleed without murky frame borders.
 */
export type OutpaintBackdropAnalysis = {
    mode: "transparent" | "solid" | "scene";
    solidHex: string;
};

/**
 * Inspects perimeter pixels so outpainting never blurs transparent pixels into dark top halos
 * and preserves clean solid or transparent backgrounds without inventing unwanted textures.
 */
export function detectOutpaintBackdrop(img: HTMLImageElement): OutpaintBackdropAnalysis {
    const srcW = Math.max(1, img.naturalWidth);
    const srcH = Math.max(1, img.naturalHeight);
    const scale = Math.min(1, 128 / Math.max(srcW, srcH, 1));
    const w = Math.max(4, Math.round(srcW * scale));
    const h = Math.max(4, Math.round(srcH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { mode: "solid", solidHex: "#FFFFFF" };
    ctx.drawImage(img, 0, 0, w, h);
    let data: Uint8ClampedArray;
    try {
        data = ctx.getImageData(0, 0, w, h).data;
    } catch {
        return { mode: "scene", solidHex: "#F4F4F5" };
    }

    const opaqueSamples: Array<[number, number, number]> = [];
    let totalSamples = 0;
    let transparentCount = 0;
    const ring = Math.max(1, Math.min(3, Math.floor(Math.min(w, h) * 0.05)));

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const isEdge = x < ring || x >= w - ring || y < ring || y >= h - ring;
            if (!isEdge) continue;
            totalSamples++;
            const i = (y * w + x) * 4;
            const a = data[i + 3] ?? 255;
            if (a < 32) {
                transparentCount++;
            } else {
                opaqueSamples.push([data[i] ?? 255, data[i + 1] ?? 255, data[i + 2] ?? 255]);
            }
        }
    }

    if (totalSamples > 0 && transparentCount / totalSamples >= 0.65) {
        return { mode: "transparent", solidHex: "#FFFFFF" };
    }
    if (!opaqueSamples.length) {
        return { mode: "solid", solidHex: "#FFFFFF" };
    }

    const sortedR = opaqueSamples.map((s) => s[0]).sort((a, b) => a - b);
    const sortedG = opaqueSamples.map((s) => s[1]).sort((a, b) => a - b);
    const sortedB = opaqueSamples.map((s) => s[2]).sort((a, b) => a - b);
    const mid = Math.floor(opaqueSamples.length / 2);
    const medR = sortedR[mid] ?? 255;
    const medG = sortedG[mid] ?? 255;
    const medB = sortedB[mid] ?? 255;
    const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0").toUpperCase();
    const solidHex = `#${toHex(medR)}${toHex(medG)}${toHex(medB)}`;

    let diffSum = 0;
    let outlierCount = 0;
    for (const [r, g, b] of opaqueSamples) {
        const d = Math.abs(r - medR) + Math.abs(g - medG) + Math.abs(b - medB);
        diffSum += d;
        if (d > 34) outlierCount++;
    }
    const meanDiff = diffSum / opaqueSamples.length;
    const isSolid = meanDiff <= 14 && outlierCount / opaqueSamples.length <= 0.14;
    return {
        mode: isSolid ? "solid" : "scene",
        solidHex,
    };
}

export function renderOutpaintGuideCanvas(
    img: HTMLImageElement,
    targetAspect: string,
    anchor: "center" | "left" | "right" | "top" | "bottom" = "center",
): { guideDataUrl: string; outWidth: number; outHeight: number; backdropMode: "transparent" | "solid" | "scene"; solidHex: string } {
    const [rwRaw, rhRaw] = targetAspect.split(":").map(Number);
    const rw = rwRaw && rwRaw > 0 ? rwRaw : 16;
    const rh = rhRaw && rhRaw > 0 ? rhRaw : 9;
    const targetRatio = rw / rh;
    const srcW = Math.max(1, img.naturalWidth);
    const srcH = Math.max(1, img.naturalHeight);
    const srcRatio = srcW / srcH;

    // Normalize output resolution <= 1536px long edge so AI ref upload stays fast & lossless
    let outW = srcW;
    let outH = srcH;
    if (targetRatio > srcRatio) {
        outW = Math.round(srcH * targetRatio);
    } else if (targetRatio < srcRatio) {
        outH = Math.round(srcW / targetRatio);
    } else {
        outW = Math.round(srcW * 1.25);
        outH = Math.round(srcH * 1.25);
    }
    const downScale = Math.min(1, 1536 / Math.max(outW, outH, 1));
    outW = Math.max(64, Math.round(outW * downScale));
    outH = Math.max(64, Math.round(outH * downScale));
    const drawW = Math.max(16, Math.round(srcW * downScale));
    const drawH = Math.max(16, Math.round(srcH * downScale));

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法创建扩图参考画布");

    const backdrop = detectOutpaintBackdrop(img);
    const dx = anchor === "left" ? 0 : anchor === "right" ? outW - drawW : Math.round((outW - drawW) / 2);
    const dy = anchor === "top" ? 0 : anchor === "bottom" ? outH - drawH : Math.round((outH - drawH) / 2);

    if (backdrop.mode === "solid") {
        // Pure uniform solid backdrop (e.g. white mascot artboard): never blur transparent pixels or invent gray gradients
        ctx.fillStyle = backdrop.solidHex;
        ctx.fillRect(0, 0, outW, outH);
    } else if (backdrop.mode === "scene") {
        // Paint opaque base fill first so blur filter never blends rgba(0,0,0,0) into dark edge halos
        ctx.fillStyle = backdrop.solidHex;
        ctx.fillRect(0, 0, outW, outH);
        const strip = Math.max(4, Math.min(24, Math.round(Math.min(srcW, srcH) * 0.04)));
        if (dx > 0) {
            ctx.drawImage(img, 0, 0, Math.min(srcW, strip), srcH, 0, dy, dx + 2, drawH);
        }
        if (dx + drawW < outW) {
            const rightW = outW - (dx + drawW);
            ctx.drawImage(img, Math.max(0, srcW - strip), 0, Math.min(srcW, strip), srcH, dx + drawW - 2, dy, rightW + 2, drawH);
        }
        if (dy > 0) {
            ctx.drawImage(img, 0, 0, srcW, Math.min(srcH, strip), dx, 0, drawW, dy + 2);
        }
        if (dy + drawH < outH) {
            const botH = outH - (dy + drawH);
            ctx.drawImage(img, 0, Math.max(0, srcH - strip), srcW, Math.min(srcH, strip), dx, dy + drawH - 2, drawW, botH + 2);
        }
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.filter = "blur(8px)";
        ctx.drawImage(canvas, 0, 0, outW, outH);
        ctx.restore();
    }
    ctx.drawImage(img, dx, dy, drawW, drawH);

    return {
        guideDataUrl: canvas.toDataURL("image/png"),
        outWidth: outW,
        outHeight: outH,
        backdropMode: backdrop.mode,
        solidHex: backdrop.solidHex,
    };
}

/**
 * Builds clean original PNG + red brush highlight reference PNG for precise region Erase / Inpainting.
 */
export function renderEraseMaskGuide(
    img: HTMLImageElement,
    strokes: readonly MaskStroke[],
    displayWidth: number,
    displayHeight: number,
): { cleanDataUrl: string; maskedGuideDataUrl: string } {
    const w = Math.max(1, img.naturalWidth);
    const h = Math.max(1, img.naturalHeight);
    const sx = w / Math.max(1, displayWidth);
    const sy = h / Math.max(1, displayHeight);

    const scaledStrokes: MaskStroke[] = strokes.map((s) => ({
        diameter: Math.max(6, Math.round(s.diameter * ((sx + sy) / 2))),
        erase: s.erase,
        points: s.points.map(([px, py]) => [px * sx, py * sy] as const),
    }));

    const cleanCanvas = document.createElement("canvas");
    cleanCanvas.width = w;
    cleanCanvas.height = h;
    const cleanCtx = cleanCanvas.getContext("2d");
    if (!cleanCtx) throw new Error("无法创建消除参考画布");
    cleanCtx.drawImage(img, 0, 0, w, h);
    const cleanDataUrl = cleanCanvas.toDataURL("image/png");

    const strokeLayer = document.createElement("canvas");
    strokeLayer.width = w;
    strokeLayer.height = h;
    paintMaskStrokes(strokeLayer, scaledStrokes, "rgba(239, 68, 68, 0.72)");

    cleanCtx.drawImage(strokeLayer, 0, 0, w, h);
    const maskedGuideDataUrl = cleanCanvas.toDataURL("image/png");

    return { cleanDataUrl, maskedGuideDataUrl };
}

/**
 * Real HTML5 Canvas mockup compositor with cylindrical/fabric surface warp & carrier luminance lighting integration.
 */
export async function renderRealMockupComposite(opts: {
    baseImg: HTMLImageElement | null;
    designImg: HTMLImageElement | null;
    title: string;
    rect: { x: number; y: number; w: number; h: number };
    blendMode: GlobalCompositeOperation;
    opacity: number;
    borderRadiusPct: number;
    surfaceWarp?: "flat" | "cylinder" | "fabric";
    outSize?: number;
}): Promise<{ dataUrl: string; width: number; height: number }> {
    const outW = opts.baseImg ? opts.baseImg.naturalWidth : opts.outSize || 1024;
    const outH = opts.baseImg ? opts.baseImg.naturalHeight : opts.outSize || 1024;
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法创建样机合成画布");

    if (opts.baseImg) {
        ctx.drawImage(opts.baseImg, 0, 0, outW, outH);
    } else {
        const grad = ctx.createLinearGradient(0, 0, outW, outH);
        grad.addColorStop(0, "#ece9e2");
        grad.addColorStop(1, "#d5d0c7");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, outW, outH);
    }

    const rx = Math.round(opts.rect.x * outW);
    const ry = Math.round(opts.rect.y * outH);
    const rw = Math.max(16, Math.round(opts.rect.w * outW));
    const rh = Math.max(16, Math.round(opts.rect.h * outH));
    const rad = Math.min(rw, rh) * (Math.max(0, Math.min(50, opts.borderRadiusPct)) / 100);
    const warp = opts.surfaceWarp || "flat";

    // Sample underlying carrier surface brightness before compositing so real folds/shadows transfer onto artwork
    let carrierLightData: ImageData | null = null;
    try {
        carrierLightData = ctx.getImageData(rx, ry, rw, rh);
    } catch {
        carrierLightData = null;
    }

    // Prepare cover-fitted design graphic into an offscreen buffer
    const designBuf = document.createElement("canvas");
    designBuf.width = rw;
    designBuf.height = rh;
    const dCtx = designBuf.getContext("2d");
    if (dCtx) {
        if (opts.designImg) {
            const dw = Math.max(1, opts.designImg.naturalWidth);
            const dh = Math.max(1, opts.designImg.naturalHeight);
            const scale = Math.min(rw / dw, rh / dh);
            const drawW = dw * scale;
            const drawH = dh * scale;
            const dx = (rw - drawW) / 2;
            const dy = (rh - drawH) / 2;
            dCtx.drawImage(opts.designImg, dx, dy, drawW, drawH);
        } else {
            dCtx.fillStyle = "#ffffff";
            dCtx.fillRect(0, 0, rw, rh);
            dCtx.fillStyle = "#111827";
            dCtx.font = `600 ${Math.max(20, Math.round(outW * 0.032))}px system-ui, sans-serif`;
            dCtx.textAlign = "center";
            dCtx.textBaseline = "middle";
            dCtx.fillText(opts.title, rw / 2, rh / 2);
        }
    }

    ctx.save();
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(rx, ry, rw, rh, rad);
    else ctx.rect(rx, ry, rw, rh);
    ctx.clip();

    ctx.globalAlpha = Math.max(0.05, Math.min(1, opts.opacity));
    ctx.globalCompositeOperation = opts.blendMode;

    if (warp === "cylinder" && rw >= 32) {
        const slices = Math.min(96, Math.max(24, Math.floor(rw / 4)));
        const maxDip = Math.max(2, rh * 0.035);
        for (let s = 0; s < slices; s++) {
            const u0 = s / slices;
            const u1 = (s + 1) / slices;
            const sx = u0 * rw;
            const sw = Math.max(1, (u1 - u0) * rw);
            const theta = ((u0 + u1) * 0.5 - 0.5) * Math.PI * 0.78;
            const yOffset = (1 - Math.cos(theta)) * maxDip;
            ctx.drawImage(designBuf, sx, 0, sw, rh, rx + sx, ry + yOffset, sw + 0.8, rh - yOffset * 0.35);
        }
    } else if (warp === "fabric" && rw >= 32) {
        const slices = Math.min(72, Math.max(20, Math.floor(rw / 6)));
        const amp = Math.max(1, rh * 0.009);
        for (let s = 0; s < slices; s++) {
            const u0 = s / slices;
            const u1 = (s + 1) / slices;
            const sx = u0 * rw;
            const sw = Math.max(1, (u1 - u0) * rw);
            const midU = (u0 + u1) * 0.5;
            const dyWave = Math.sin(midU * Math.PI * 3.2) * amp;
            ctx.drawImage(designBuf, sx, 0, sw, rh, rx + sx, ry + dyWave, sw + 0.8, rh);
        }
    } else {
        ctx.drawImage(designBuf, rx, ry, rw, rh);
    }

    // Lighting / surface fold shading integration pass over the mapped design region
    if (warp === "cylinder") {
        ctx.globalCompositeOperation = "source-over";
        const cylShade = ctx.createLinearGradient(rx, ry, rx + rw, ry);
        cylShade.addColorStop(0, "rgba(0,0,0,0.28)");
        cylShade.addColorStop(0.22, "rgba(255,255,255,0.16)");
        cylShade.addColorStop(0.36, "rgba(255,255,255,0.03)");
        cylShade.addColorStop(0.74, "rgba(0,0,0,0.05)");
        cylShade.addColorStop(1, "rgba(0,0,0,0.34)");
        ctx.fillStyle = cylShade;
        ctx.fillRect(rx, ry, rw, rh);
    } else if (warp === "fabric") {
        ctx.globalCompositeOperation = "source-over";
        const foldShade = ctx.createLinearGradient(rx, ry, rx + rw, ry + rh * 0.4);
        foldShade.addColorStop(0, "rgba(0,0,0,0.08)");
        foldShade.addColorStop(0.32, "rgba(255,255,255,0.07)");
        foldShade.addColorStop(0.62, "rgba(0,0,0,0.09)");
        foldShade.addColorStop(0.84, "rgba(255,255,255,0.04)");
        foldShade.addColorStop(1, "rgba(0,0,0,0.14)");
        ctx.fillStyle = foldShade;
        ctx.fillRect(rx, ry, rw, rh);
    } else if (carrierLightData && opts.blendMode === "source-over") {
        ctx.globalCompositeOperation = "multiply";
        ctx.globalAlpha = 0.22;
        const shadeCanvas = document.createElement("canvas");
        shadeCanvas.width = rw;
        shadeCanvas.height = rh;
        const sCtx = shadeCanvas.getContext("2d");
        if (sCtx) {
            sCtx.putImageData(carrierLightData, 0, 0);
            ctx.drawImage(shadeCanvas, rx, ry, rw, rh);
        }
    }

    ctx.restore();

    return {
        dataUrl: canvas.toDataURL("image/png"),
        width: outW,
        height: outH,
    };
}

/**
 * Progressive 2x Lanczos-style multi-step upscale + Unsharp Mask (USM) edge reconstruction & mild denoise.
 */
export function upscaleImageCanvas(img: HTMLImageElement, scale = 2): { dataUrl: string; width: number; height: number } {
    const srcW = Math.max(1, img.naturalWidth);
    const srcH = Math.max(1, img.naturalHeight);
    const targetScale = Math.max(1.25, Math.min(4, scale));
    const maxEdge = 3072;
    const clampedScale = Math.min(targetScale, maxEdge / Math.max(srcW, srcH, 1));
    const finalW = Math.max(srcW, Math.round(srcW * Math.max(1, clampedScale)));
    const finalH = Math.max(srcH, Math.round(srcH * Math.max(1, clampedScale)));

    // Two-pass progressive resize preserves micro-contrast better than a single jump
    const midW = Math.round((srcW + finalW) / 2);
    const midH = Math.round((srcH + finalH) / 2);
    const midCanvas = document.createElement("canvas");
    midCanvas.width = midW;
    midCanvas.height = midH;
    const midCtx = midCanvas.getContext("2d");
    if (!midCtx) throw new Error("无法创建超分中间画布");
    midCtx.imageSmoothingEnabled = true;
    midCtx.imageSmoothingQuality = "high";
    midCtx.drawImage(img, 0, 0, midW, midH);

    const outCanvas = document.createElement("canvas");
    outCanvas.width = finalW;
    outCanvas.height = finalH;
    const outCtx = outCanvas.getContext("2d", { willReadFrequently: true });
    if (!outCtx) throw new Error("无法创建超分输出画布");
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = "high";
    outCtx.drawImage(midCanvas, 0, 0, finalW, finalH);

    // 3x3 Unsharp Mask pass (edge-preserving crispness boost without halo clipping)
    const imgData = outCtx.getImageData(0, 0, finalW, finalH);
    const d = imgData.data;
    const orig = new Uint8ClampedArray(d);
    const amount = 0.55;
    const threshold = 6;
    for (let y = 1; y < finalH - 1; y++) {
        for (let x = 1; x < finalW - 1; x++) {
            const idx = (y * finalW + x) * 4;
            for (let c = 0; c < 3; c++) {
                const center = orig[idx + c]!;
                const blur =
                    (orig[((y - 1) * finalW + (x - 1)) * 4 + c]! +
                        orig[((y - 1) * finalW + x) * 4 + c]! * 2 +
                        orig[((y - 1) * finalW + (x + 1)) * 4 + c]! +
                        orig[(y * finalW + (x - 1)) * 4 + c]! * 2 +
                        center * 4 +
                        orig[(y * finalW + (x + 1)) * 4 + c]! * 2 +
                        orig[((y + 1) * finalW + (x - 1)) * 4 + c]! +
                        orig[((y + 1) * finalW + x) * 4 + c]! * 2 +
                        orig[((y + 1) * finalW + (x + 1)) * 4 + c]!) /
                    16;
                const diff = center - blur;
                if (Math.abs(diff) > threshold) {
                    d[idx + c] = Math.max(0, Math.min(255, Math.round(center + diff * amount)));
                }
            }
        }
    }
    outCtx.putImageData(imgData, 0, 0);
    return { dataUrl: outCanvas.toDataURL("image/png"), width: finalW, height: finalH };
}

/**
 * Pixel-accurate color grading (Brightness, Contrast, Saturation, True Warmth R/B shift).
 */
export function applyColorGradeCanvas(
    img: HTMLImageElement,
    opts: { brightness: number; contrast: number; saturation: number; warmth: number },
): { dataUrl: string; width: number; height: number } {
    const w = Math.max(1, img.naturalWidth);
    const h = Math.max(1, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("无法创建调色画布");
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const bright = opts.brightness / 100;
    const cont = opts.contrast / 100;
    const sat = opts.saturation / 100;
    const warmShift = opts.warmth * 0.9;

    for (let i = 0; i < d.length; i += 4) {
        let r = (d[i] ?? 0) * bright;
        let g = (d[i + 1] ?? 0) * bright;
        let b = (d[i + 2] ?? 0) * bright;

        r = (r - 128) * cont + 128;
        g = (g - 128) * cont + 128;
        b = (b - 128) * cont + 128;

        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        r = lum + (r - lum) * sat + warmShift;
        g = lum + (g - lum) * sat + warmShift * 0.15;
        b = lum + (b - lum) * sat - warmShift;

        d[i] = Math.max(0, Math.min(255, Math.round(r)));
        d[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
        d[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
    }
    ctx.putImageData(imgData, 0, 0);
    return { dataUrl: canvas.toDataURL("image/png"), width: w, height: h };
}

/**
 * Iterative boundary-inward Poisson/Telea-like diffusion inpainting for fast client-side Erase / Split clean-plate repair.
 */
export function inpaintAlphaOrMaskCanvas(
    img: HTMLImageElement,
    maskAlphaCheck: (x: number, y: number, w: number, h: number) => boolean,
): { dataUrl: string; width: number; height: number } {
    const w = Math.max(1, img.naturalWidth);
    const h = Math.max(1, img.naturalHeight);
    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(w, h));
    const pw = Math.max(16, Math.round(w * scale));
    const ph = Math.max(16, Math.round(h * scale));

    const canvas = document.createElement("canvas");
    canvas.width = pw;
    canvas.height = ph;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("无法创建智能修补画布");
    ctx.drawImage(img, 0, 0, pw, ph);

    const imgData = ctx.getImageData(0, 0, pw, ph);
    const d = imgData.data;
    const hole = new Uint8Array(pw * ph);
    const known = new Uint8Array(pw * ph);
    let holeCount = 0;

    for (let y = 0; y < ph; y++) {
        for (let x = 0; x < pw; x++) {
            const idx = y * pw + x;
            if (maskAlphaCheck(x, y, pw, ph)) {
                hole[idx] = 1;
                holeCount++;
            } else {
                known[idx] = 1;
            }
        }
    }

    if (holeCount === 0) {
        return { dataUrl: canvas.toDataURL("image/png"), width: pw, height: ph };
    }

    // Build boundary queue -> peel onion layers inward
    const queue: number[] = [];
    const inQueue = new Uint8Array(pw * ph);

    for (let idx = 0; idx < pw * ph; idx++) {
        if (!hole[idx]) continue;
        const x = idx % pw;
        const y = (idx - x) / pw;
        if ((x > 0 && known[idx - 1]) || (x < pw - 1 && known[idx + 1]) || (y > 0 && known[idx - pw]) || (y < ph - 1 && known[idx + pw])) {
            queue.push(idx);
            inQueue[idx] = 1;
        }
    }

    // Multi-directional texture-preserving sampling during inward peel (avoids plastic blur smudge)
    const dirs = [-1, 1, -pw, pw, -pw - 1, -pw + 1, pw - 1, pw + 1, -2, 2, -2 * pw, 2 * pw];
    const weights = [1.2, 1.2, 1.2, 1.2, 0.85, 0.85, 0.85, 0.85, 0.55, 0.55, 0.55, 0.55];

    let head = 0;
    while (head < queue.length) {
        const idx = queue[head++]!;
        const x = idx % pw;
        const y = (idx - x) / pw;
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let wSum = 0;
        for (let k = 0; k < dirs.length; k++) {
            const nIdx = idx + dirs[k]!;
            const step = k >= 8 ? 2 : 1;
            const dxDir = k === 0 || k === 4 || k === 6 || k === 8 ? -step : k === 1 || k === 5 || k === 7 || k === 9 ? step : 0;
            const dyDir = k === 2 || k === 4 || k === 5 || k === 10 ? -step : k === 3 || k === 6 || k === 7 || k === 11 ? step : 0;
            const nx = x + dxDir;
            const ny = y + dyDir;
            if (nx < 0 || nx >= pw || ny < 0 || ny >= ph) continue;
            if (known[nIdx]) {
                const off = nIdx * 4;
                const wt = weights[k]!;
                rSum += (d[off] ?? 0) * wt;
                gSum += (d[off + 1] ?? 0) * wt;
                bSum += (d[off + 2] ?? 0) * wt;
                wSum += wt;
            } else if (step === 1 && hole[nIdx] && !inQueue[nIdx]) {
                inQueue[nIdx] = 1;
                queue.push(nIdx);
            }
        }
        if (wSum > 0) {
            const off = idx * 4;
            d[off] = Math.round(rSum / wSum);
            d[off + 1] = Math.round(gSum / wSum);
            d[off + 2] = Math.round(bSum / wSum);
            d[off + 3] = 255;
            known[idx] = 1;
            hole[idx] = 0;
        }
    }

    // 2 gentle gradient smoothing passes while keeping micro-texture continuity
    const passSrc = new Uint8ClampedArray(d);
    for (let pass = 0; pass < 2; pass++) {
        passSrc.set(d);
        for (let k = 0; k < queue.length; k++) {
            const idx = queue[k]!;
            const x = idx % pw;
            const y = (idx - x) / pw;
            if (x <= 0 || x >= pw - 1 || y <= 0 || y >= ph - 1) continue;
            const off = idx * 4;
            for (let c = 0; c < 3; c++) {
                d[off + c] = Math.round((passSrc[(idx - 1) * 4 + c]! + passSrc[(idx + 1) * 4 + c]! + passSrc[(idx - pw) * 4 + c]! + passSrc[(idx + pw) * 4 + c]! + passSrc[off + c]! * 3) / 7);
            }
        }
    }

    ctx.putImageData(imgData, 0, 0);
    return { dataUrl: canvas.toDataURL("image/png"), width: pw, height: ph };
}

export function inpaintMaskRegionCanvas(
    img: HTMLImageElement,
    strokes: readonly MaskStroke[],
    displayWidth: number,
    displayHeight: number,
): { dataUrl: string; width: number; height: number } {
    const w = Math.max(1, img.naturalWidth);
    const h = Math.max(1, img.naturalHeight);
    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(w, h));
    const pw = Math.max(16, Math.round(w * scale));
    const ph = Math.max(16, Math.round(h * scale));
    const sx = pw / Math.max(1, displayWidth);
    const sy = ph / Math.max(1, displayHeight);

    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = pw;
    maskCanvas.height = ph;
    const scaledStrokes: MaskStroke[] = strokes.map((s) => ({
        diameter: Math.max(6, Math.round(s.diameter * ((sx + sy) / 2))),
        erase: s.erase,
        points: s.points.map(([px, py]) => [px * sx, py * sy] as const),
    }));
    paintMaskStrokes(maskCanvas, scaledStrokes, "#ffffff");
    const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });
    const maskData = maskCtx ? maskCtx.getImageData(0, 0, pw, ph).data : null;

    return inpaintAlphaOrMaskCanvas(img, (x, y) => {
        if (!maskData) return false;
        return (maskData[(y * pw + x) * 4 + 3] ?? 0) > 24;
    });
}

/**
 * Local real layer decomposition: extracts transparent foreground matte + clean repaired background plate.
 */
export async function splitForegroundBackgroundCanvas(img: HTMLImageElement): Promise<{
    foregroundDataUrl: string;
    backgroundDataUrl: string;
    width: number;
    height: number;
}> {
    const matted = extractTransparentForegroundAlpha(img, 38);
    const fgImg = new Image();
    fgImg.src = matted.pngDataUrl;
    await fgImg.decode();

    const tmp = document.createElement("canvas");
    tmp.width = matted.width;
    tmp.height = matted.height;
    const tCtx = tmp.getContext("2d", { willReadFrequently: true })!;
    tCtx.drawImage(fgImg, 0, 0, matted.width, matted.height);
    const fgPixels = tCtx.getImageData(0, 0, matted.width, matted.height).data;

    const bgRepaired = inpaintAlphaOrMaskCanvas(img, (x, y, pw, ph) => {
        const sx = Math.min(matted.width - 1, Math.round((x / Math.max(1, pw - 1)) * (matted.width - 1)));
        const sy = Math.min(matted.height - 1, Math.round((y / Math.max(1, ph - 1)) * (matted.height - 1)));
        return (fgPixels[(sy * matted.width + sx) * 4 + 3] ?? 0) > 40;
    });

    return {
        foregroundDataUrl: matted.pngDataUrl,
        backgroundDataUrl: bgRepaired.dataUrl,
        width: matted.width,
        height: matted.height,
    };
}

export type MockupCarrierPreset = {
    id: string;
    label: string;
    subtitle: string;
    planeRect: { x: number; y: number; w: number; h: number };
    borderRadiusPct: number;
    surfaceWarp: "flat" | "cylinder" | "fabric";
    aiScenePrompt: string;
};

export const BUILTIN_MOCKUP_PRESETS: ReadonlyArray<MockupCarrierPreset> = [
    {
        id: "preset-tee",
        label: "纯棉廓形 T 恤",
        subtitle: "布料褶皱 · 潮牌丝网印",
        planeRect: { x: 0.35, y: 0.3, w: 0.3, h: 0.32 },
        borderRadiusPct: 2,
        surfaceWarp: "fabric",
        aiScenePrompt: "极简商业服装摄影样机：一件质感重磅米白/浅灰纯棉落肩短袖 T 恤平铺在浅水泥影棚台上（自然柔和窗光与真实布料褶皱），将参考图中的完整图案与文字清晰印在 T 恤前胸居中位置，油墨咬入棉质纤维纹路，随胸前衣料自然微折起伏，不破坏参考图案造型与配色，商业画册级别实拍质感。",
    },
    {
        id: "preset-tote",
        label: "重磅帆布托特包",
        subtitle: "街拍拎带 · 棉麻肌理",
        planeRect: { x: 0.32, y: 0.37, w: 0.36, h: 0.34 },
        borderRadiusPct: 2,
        surfaceWarp: "fabric",
        aiScenePrompt: "高端生活方式商业实拍样机：一只厚实原色帆布托特包置于极简室内斜射阳光墙面旁，包身呈自然垂坠微皱质感，将参考图案清晰丝网印在托特包正面居中区域，完整展现粗帆布纤维颗粒与织物明暗过渡，环境光影高级克制，宛如精选设计品牌型录。",
    },
    {
        id: "preset-mug",
        label: "磨砂陶瓷马克杯",
        subtitle: "圆柱曲面 · 温润釉光",
        planeRect: { x: 0.29, y: 0.33, w: 0.32, h: 0.36 },
        borderRadiusPct: 3,
        surfaceWarp: "cylinder",
        aiScenePrompt: "高端咖啡器具静物摄影样机：一只温润哑光奶白陶瓷马克杯摆放在浅橡木咖啡桌边（清晨自然柔光与柔和桌面投影，浅景深），将参考图核心视觉清晰绕杯身圆柱曲面印刷，严格遵循杯体左右透视弧度压缩与陶瓷高光反光，不改变原角色或文字细节。",
    },
    {
        id: "preset-coffee-cup",
        label: "外带精品咖啡杯",
        subtitle: "牛皮杯套 · 咖啡馆实拍",
        planeRect: { x: 0.34, y: 0.34, w: 0.32, h: 0.34 },
        borderRadiusPct: 3,
        surfaceWarp: "cylinder",
        aiScenePrompt: "精品精品咖啡品牌外带杯实拍样机：一只哑光白配黑色杯盖的精品热饮咖啡外带纸杯（微俯拍商业静物，大理石与木质吧台柔焦背景），将参考设计完整精准贴合印刷在杯身弧面上，遵循纸杯上宽下窄锥形透视，呈现真实的纸质微纹理与棚拍软光。",
    },
    {
        id: "preset-box",
        label: "极简磨砂包装盒",
        subtitle: "45° 立体 · 专色压纹",
        planeRect: { x: 0.27, y: 0.26, w: 0.46, h: 0.44 },
        borderRadiusPct: 3,
        surfaceWarp: "flat",
        aiScenePrompt: "高端化妆品与文创礼盒商业产品摄影样机：一只哑光米白硬质天地盖正方形包装盒斜 3/4 视角摆放于纯净石膏台面，柔和侧逆光勾勒盒盖棱角，将参考图案清晰印刷贴合于礼盒正面主视觉面，呈现精细哑光纸张压纹与轻微高光边缘，高级广告级质感。",
    },
    {
        id: "preset-billboard",
        label: "城市户外灯箱海报",
        subtitle: "地铁橱窗 · 玻璃反光",
        planeRect: { x: 0.28, y: 0.19, w: 0.44, h: 0.62 },
        borderRadiusPct: 2,
        surfaceWarp: "flat",
        aiScenePrompt: "真实城市街头大型商业灯箱海报样机：现代极简水泥/拉丝金属边框的街区玻璃灯箱展牌（柔和阴天自然光，行人或树木虚化倒影点缀在玻璃表面），将参考海报设计作为内部发光海报完整高清呈现，色彩通透且具有真实玻璃微反光与环境景深。",
    },
    {
        id: "preset-book",
        label: "精装艺术画册封面",
        subtitle: "布脊装帧 · 桌面斜拍",
        planeRect: { x: 0.31, y: 0.22, w: 0.4, h: 0.56 },
        borderRadiusPct: 2,
        surfaceWarp: "flat",
        aiScenePrompt: "编辑设计艺术画册样机：一本精装硬壳艺术画册呈微倾仰拍摆放在温暖米色石灰岩桌面上，可见右侧书页厚度与左侧布面书脊压槽，将参考图完整印刷于画册封面，带有真实特种纸张触感与自然窗口柔光阴影。",
    },
    {
        id: "preset-phone",
        label: "钛金属手机展示机模",
        subtitle: "旗舰屏幕 · 极简桌搭",
        planeRect: { x: 0.355, y: 0.16, w: 0.29, h: 0.68 },
        borderRadiusPct: 7,
        surfaceWarp: "flat",
        aiScenePrompt: "高端极简科技产品摄影样机：一台钛金属窄边框智能手机斜倚于浅色建筑石材桌面，自然天光柔和照亮屏幕玻璃微反光，屏幕清晰完整展示参考图设计内容（完整无裁切关键视觉），呈现高级 UI / 壁纸商业宣发图质感。",
    },
];

/**
 * Renders studio-lit photorealistic carrier baseplates (architectural gallery lighting)
 * so instant Mockup works cleanly even with only 1 user graphic.
 */
export function renderBuiltInMockupCarrierDataUrl(presetId: string, outSize = 1024): string {
    const canvas = document.createElement("canvas");
    canvas.width = outSize;
    canvas.height = outSize;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";

    // Bright minimal architectural gallery studio sweep (replaces cheap dark box gradients)
    const wallGrad = ctx.createLinearGradient(0, 0, outSize * 0.7, outSize * 0.8);
    wallGrad.addColorStop(0, "#efede8");
    wallGrad.addColorStop(0.58, "#e3e0d8");
    wallGrad.addColorStop(1, "#d3cfc5");
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, outSize, outSize);

    // Subtle tabletop horizon & warm key light falloff
    const tableGrad = ctx.createLinearGradient(0, outSize * 0.68, 0, outSize);
    tableGrad.addColorStop(0, "rgba(180,174,162,0.22)");
    tableGrad.addColorStop(1, "rgba(128,122,110,0.34)");
    ctx.fillStyle = tableGrad;
    ctx.fillRect(0, outSize * 0.68, outSize, outSize * 0.32);

    ctx.save();
    ctx.shadowColor = "rgba(35,30,24,0.24)";
    ctx.shadowBlur = outSize * 0.045;
    ctx.shadowOffsetX = outSize * 0.015;
    ctx.shadowOffsetY = outSize * 0.025;

    if (presetId === "preset-tote") {
        ctx.strokeStyle = "#d9d4c9";
        ctx.lineWidth = outSize * 0.032;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(outSize * 0.5, outSize * 0.25, outSize * 0.135, Math.PI, 0);
        ctx.stroke();
        const g = ctx.createLinearGradient(outSize * 0.22, outSize * 0.25, outSize * 0.78, outSize * 0.82);
        g.addColorStop(0, "#f5f3ee");
        g.addColorStop(0.55, "#eae6dd");
        g.addColorStop(1, "#d6d0c4");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect?.(outSize * 0.23, outSize * 0.25, outSize * 0.54, outSize * 0.58, outSize * 0.024);
        ctx.fill();
        ctx.shadowColor = "transparent";
        // Top stitched seam
        ctx.strokeStyle = "rgba(0,0,0,0.08)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(outSize * 0.25, outSize * 0.31);
        ctx.lineTo(outSize * 0.75, outSize * 0.31);
        ctx.stroke();
        ctx.setLineDash([]);
    } else if (presetId === "preset-tee") {
        const g = ctx.createLinearGradient(outSize * 0.14, outSize * 0.14, outSize * 0.86, outSize * 0.88);
        g.addColorStop(0, "#fafaf9");
        g.addColorStop(0.55, "#ededeb");
        g.addColorStop(1, "#dad8d4");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(outSize * 0.37, outSize * 0.15);
        ctx.quadraticCurveTo(outSize * 0.5, outSize * 0.22, outSize * 0.63, outSize * 0.15);
        ctx.lineTo(outSize * 0.87, outSize * 0.27);
        ctx.lineTo(outSize * 0.8, outSize * 0.45);
        ctx.lineTo(outSize * 0.71, outSize * 0.41);
        ctx.lineTo(outSize * 0.71, outSize * 0.85);
        ctx.lineTo(outSize * 0.29, outSize * 0.85);
        ctx.lineTo(outSize * 0.29, outSize * 0.41);
        ctx.lineTo(outSize * 0.2, outSize * 0.45);
        ctx.lineTo(outSize * 0.13, outSize * 0.27);
        ctx.closePath();
        ctx.fill();
        ctx.shadowColor = "transparent";
        // Collar rib trim
        ctx.strokeStyle = "rgba(0,0,0,0.09)";
        ctx.lineWidth = outSize * 0.012;
        ctx.beginPath();
        ctx.moveTo(outSize * 0.37, outSize * 0.155);
        ctx.quadraticCurveTo(outSize * 0.5, outSize * 0.245, outSize * 0.63, outSize * 0.155);
        ctx.stroke();
    } else if (presetId === "preset-mug" || presetId === "preset-coffee-cup") {
        if (presetId === "preset-mug") {
            ctx.strokeStyle = "#f2efe9";
            ctx.lineWidth = outSize * 0.044;
            ctx.beginPath();
            ctx.arc(outSize * 0.67, outSize * 0.5, outSize * 0.12, -Math.PI / 2, Math.PI / 2);
            ctx.stroke();
        }
        const g = ctx.createLinearGradient(outSize * 0.22, outSize * 0.22, outSize * 0.68, outSize * 0.78);
        g.addColorStop(0, "#d8d5ce");
        g.addColorStop(0.24, "#fcfbf9");
        g.addColorStop(0.45, "#f0eee9");
        g.addColorStop(1, "#c8c4ba");
        ctx.fillStyle = g;
        ctx.beginPath();
        if (presetId === "preset-coffee-cup") {
            ctx.moveTo(outSize * 0.27, outSize * 0.24);
            ctx.lineTo(outSize * 0.73, outSize * 0.24);
            ctx.lineTo(outSize * 0.67, outSize * 0.82);
            ctx.lineTo(outSize * 0.33, outSize * 0.82);
            ctx.closePath();
        } else {
            ctx.roundRect?.(outSize * 0.23, outSize * 0.22, outSize * 0.44, outSize * 0.56, [outSize * 0.02, outSize * 0.02, outSize * 0.05, outSize * 0.05]);
        }
        ctx.fill();
        if (presetId === "preset-coffee-cup") {
            ctx.shadowColor = "transparent";
            ctx.fillStyle = "#18181b";
            ctx.beginPath();
            ctx.roundRect?.(outSize * 0.25, outSize * 0.17, outSize * 0.5, outSize * 0.08, outSize * 0.018);
            ctx.fill();
        }
    } else if (presetId === "preset-billboard") {
        ctx.fillStyle = "#27272a";
        ctx.beginPath();
        ctx.roundRect?.(outSize * 0.22, outSize * 0.12, outSize * 0.56, outSize * 0.76, outSize * 0.025);
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.fillStyle = "#fafaf9";
        ctx.beginPath();
        ctx.roundRect?.(outSize * 0.26, outSize * 0.16, outSize * 0.48, outSize * 0.68, outSize * 0.012);
        ctx.fill();
    } else if (presetId === "preset-book") {
        const g = ctx.createLinearGradient(outSize * 0.22, outSize * 0.16, outSize * 0.78, outSize * 0.84);
        g.addColorStop(0, "#f7f5f0");
        g.addColorStop(0.6, "#ebe7de");
        g.addColorStop(1, "#d5d0c4");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect?.(outSize * 0.24, outSize * 0.16, outSize * 0.52, outSize * 0.68, [4, outSize * 0.022, outSize * 0.022, 4]);
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.strokeStyle = "rgba(0,0,0,0.12)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(outSize * 0.285, outSize * 0.16);
        ctx.lineTo(outSize * 0.285, outSize * 0.84);
        ctx.stroke();
    } else if (presetId === "preset-phone") {
        ctx.fillStyle = "#27272a";
        ctx.strokeStyle = "#a1a1aa";
        ctx.lineWidth = outSize * 0.012;
        ctx.beginPath();
        ctx.roundRect?.(outSize * 0.32, outSize * 0.11, outSize * 0.36, outSize * 0.78, outSize * 0.052);
        ctx.fill();
        ctx.stroke();
        ctx.shadowColor = "transparent";
        ctx.fillStyle = "#09090b";
        ctx.beginPath();
        ctx.roundRect?.(outSize * 0.34, outSize * 0.135, outSize * 0.32, outSize * 0.73, outSize * 0.04);
        ctx.fill();
    } else {
        const g = ctx.createLinearGradient(outSize * 0.18, outSize * 0.16, outSize * 0.82, outSize * 0.84);
        g.addColorStop(0, "#f8f7f3");
        g.addColorStop(0.55, "#ebe8e0");
        g.addColorStop(1, "#d2cec3");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect?.(outSize * 0.18, outSize * 0.16, outSize * 0.64, outSize * 0.68, outSize * 0.024);
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.strokeStyle = "rgba(0,0,0,0.08)";
        ctx.beginPath();
        ctx.moveTo(outSize * 0.185, outSize * 0.27);
        ctx.lineTo(outSize * 0.815, outSize * 0.27);
        ctx.stroke();
    }
    ctx.restore();

    return canvas.toDataURL("image/png");
}

export type GifMotionPreset = "pulse" | "shimmer" | "pan";

function lzwEncodeGifPixels(indices: Uint8Array, minCodeSize = 8): number[] {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    let dict = new Map<string, number>();

    const resetDict = () => {
        dict = new Map();
        for (let i = 0; i < clearCode; i++) dict.set(String(i), i);
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
    };

    const bytes: number[] = [];
    let curByte = 0;
    let curBits = 0;
    const emitCode = (code: number) => {
        curByte |= code << curBits;
        curBits += codeSize;
        while (curBits >= 8) {
            bytes.push(curByte & 0xff);
            curByte >>= 8;
            curBits -= 8;
        }
    };

    resetDict();
    emitCode(clearCode);
    if (indices.length > 0) {
        let prefix = String(indices[0]);
        for (let i = 1; i < indices.length; i++) {
            const c = String(indices[i]);
            const combined = `${prefix},${c}`;
            if (dict.has(combined)) {
                prefix = combined;
            } else {
                emitCode(dict.get(prefix)!);
                if (nextCode < 4096) {
                    dict.set(combined, nextCode++);
                    if (nextCode > 1 << codeSize && codeSize < 12) codeSize++;
                } else {
                    emitCode(clearCode);
                    resetDict();
                }
                prefix = c;
            }
        }
        emitCode(dict.get(prefix)!);
    }
    emitCode(eoiCode);
    if (curBits > 0) bytes.push(curByte & 0xff);
    return bytes;
}

/**
 * Shared pure-JS binary GIF89a looping encoder (6x7x6 uniform 252-color palette + LZW).
 */
function encodeCanvasFramesToGifDataUrl(
    w: number,
    h: number,
    frameCount: number,
    delayCs: number,
    drawFrame: (ctx: CanvasRenderingContext2D, frameIndex: number, frameCount: number, w: number, h: number) => void,
): { gifDataUrl: string; width: number; height: number } {
    const palette = new Uint8Array(256 * 3);
    let pIdx = 0;
    for (let r = 0; r < 6; r++) {
        for (let g = 0; g < 7; g++) {
            for (let b = 0; b < 6; b++) {
                palette[pIdx++] = Math.round((r * 255) / 5);
                palette[pIdx++] = Math.round((g * 255) / 6);
                palette[pIdx++] = Math.round((b * 255) / 5);
            }
        }
    }

    const frameCanvas = document.createElement("canvas");
    frameCanvas.width = w;
    frameCanvas.height = h;
    const fCtx = frameCanvas.getContext("2d", { willReadFrequently: true });
    if (!fCtx) throw new Error("无法创建 GIF 动画画布");

    const out: number[] = [];
    const pushStr = (s: string) => {
        for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    };
    const pushU16 = (n: number) => {
        out.push(n & 0xff, (n >> 8) & 0xff);
    };

    // GIF89a header + Logical Screen Descriptor (8-bit GCT)
    pushStr("GIF89a");
    pushU16(w);
    pushU16(h);
    out.push(0xf7, 0x00, 0x00);
    for (let i = 0; i < palette.length; i++) out.push(palette[i]!);

    // NETSCAPE2.0 infinite loop block
    out.push(0x21, 0xff, 0x0b);
    pushStr("NETSCAPE2.0");
    out.push(0x03, 0x01, 0x00, 0x00, 0x00);

    const indexed = new Uint8Array(w * h);
    for (let f = 0; f < frameCount; f++) {
        fCtx.clearRect(0, 0, w, h);
        drawFrame(fCtx, f, frameCount, w, h);

        const px = fCtx.getImageData(0, 0, w, h).data;
        for (let i = 0, p = 0; i < px.length; i += 4, p++) {
            const r = px[i] ?? 0;
            const g = px[i + 1] ?? 0;
            const b = px[i + 2] ?? 0;
            const ri = Math.min(5, Math.round((r * 5) / 255));
            const gi = Math.min(6, Math.round((g * 6) / 255));
            const bi = Math.min(5, Math.round((b * 5) / 255));
            indexed[p] = ri * 42 + gi * 6 + bi;
        }

        // Graphic Control Extension
        out.push(0x21, 0xf9, 0x04, 0x00);
        pushU16(delayCs);
        out.push(0x00, 0x00);

        // Image Descriptor
        out.push(0x2c);
        pushU16(0);
        pushU16(0);
        pushU16(w);
        pushU16(h);
        out.push(0x00, 0x08);

        const lzw = lzwEncodeGifPixels(indexed, 8);
        for (let off = 0; off < lzw.length; off += 255) {
            const chunk = lzw.slice(off, off + 255);
            out.push(chunk.length, ...chunk);
        }
        out.push(0x00);
    }
    out.push(0x3b);

    const bytes = new Uint8Array(out);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 8192) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return {
        gifDataUrl: `data:image/gif;base64,${btoa(bin)}`,
        width: w,
        height: h,
    };
}

/**
 * Real pure-JS binary GIF89a looping encoder: turns an image into an actual animated `.gif`.
 */
export function encodeAnimatedGifFromImage(
    img: HTMLImageElement,
    preset: GifMotionPreset = "pulse",
    opts: { maxEdge?: number; frameCount?: number; delayCs?: number } = {},
): { gifDataUrl: string; width: number; height: number } {
    const maxEdge = Math.max(96, Math.min(480, opts.maxEdge ?? 360));
    const srcW = Math.max(1, img.naturalWidth);
    const srcH = Math.max(1, img.naturalHeight);
    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
    const w = Math.max(32, Math.round(srcW * scale));
    const h = Math.max(32, Math.round(srcH * scale));
    const frameCount = Math.max(6, Math.min(18, opts.frameCount ?? 10));
    const delayCs = opts.delayCs ?? 9;

    return encodeCanvasFramesToGifDataUrl(w, h, frameCount, delayCs, (fCtx, f, total, fw, fh) => {
        const phase = (Math.sin((f / total) * Math.PI * 2 - Math.PI / 2) + 1) / 2;
        fCtx.save();
        if (preset === "pan") {
            const zoomFactor = 1.08;
            const shiftX = (phase - 0.5) * fw * 0.07;
            fCtx.translate(fw / 2 + shiftX, fh / 2);
            fCtx.scale(zoomFactor, zoomFactor);
            fCtx.drawImage(img, -fw / 2, -fh / 2, fw, fh);
        } else {
            const zoomFactor = preset === "pulse" ? 1 + phase * 0.065 : 1 + phase * 0.02;
            fCtx.translate(fw / 2, fh / 2);
            fCtx.scale(zoomFactor, zoomFactor);
            fCtx.drawImage(img, -fw / 2, -fh / 2, fw, fh);
        }
        fCtx.restore();

        if (preset === "shimmer") {
            const beamX = ((f / total) * 1.6 - 0.3) * fw;
            const grad = fCtx.createLinearGradient(beamX - fw * 0.25, 0, beamX + fw * 0.25, fh * 0.4);
            grad.addColorStop(0, "rgba(255,255,255,0)");
            grad.addColorStop(0.5, "rgba(255,255,255,0.22)");
            grad.addColorStop(1, "rgba(255,255,255,0)");
            fCtx.fillStyle = grad;
            fCtx.fillRect(0, 0, fw, fh);
        }
    });
}

/**
 * Smoothly loops between original frame and AI-generated action keyframe when an upstream image model returns a raster frame instead of native GIF89a.
 */
export function encodeAnimatedGifFromKeyframePair(
    baseImg: HTMLImageElement,
    keyframeImg: HTMLImageElement,
    preset: GifMotionPreset = "pulse",
    opts: { maxEdge?: number; frameCount?: number; delayCs?: number } = {},
): { gifDataUrl: string; width: number; height: number } {
    const maxEdge = Math.max(96, Math.min(480, opts.maxEdge ?? 380));
    const srcW = Math.max(1, baseImg.naturalWidth);
    const srcH = Math.max(1, baseImg.naturalHeight);
    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
    const w = Math.max(32, Math.round(srcW * scale));
    const h = Math.max(32, Math.round(srcH * scale));
    const frameCount = Math.max(8, Math.min(18, opts.frameCount ?? 12));
    const delayCs = opts.delayCs ?? 10;

    return encodeCanvasFramesToGifDataUrl(w, h, frameCount, delayCs, (fCtx, f, total, fw, fh) => {
        const blend = (Math.sin((f / total) * Math.PI * 2 - Math.PI / 2) + 1) / 2;
        const zoom = preset === "pulse" ? 1 + blend * 0.035 : 1.02;
        fCtx.save();
        fCtx.translate(fw / 2, fh / 2);
        fCtx.scale(zoom, zoom);
        fCtx.globalAlpha = 1;
        fCtx.drawImage(baseImg, -fw / 2, -fh / 2, fw, fh);
        fCtx.globalAlpha = Math.max(0, Math.min(1, blend));
        fCtx.drawImage(keyframeImg, -fw / 2, -fh / 2, fw, fh);
        fCtx.restore();
    });
}

export function hasGifMagicHeader(bytes: Uint8Array): boolean {
    if (bytes.length < 6) return false;
    const hdr = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!, bytes[4]!, bytes[5]!);
    return hdr === "GIF87a" || hdr === "GIF89a";
}

export type SplitLayerSpec = {
    name: string;
    background: "opaque" | "transparent";
    prompt: string;
};

/** Parses user-provided comma/顿号/semicolon/newline separated custom layer targets cleanly. */
export function parseCustomSplitTargets(raw: string): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const part of raw.split(/[\n\r,，、;；]+/)) {
        const trimmed = part.trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        out.push(trimmed);
    }
    return out;
}

/** Parses AI planner JSON output for automatic multi-layer splitting with markdown-fence tolerance. */
export function parseAutoLayerPlanJson(rawText: string, includeBackground: boolean): SplitLayerSpec[] {
    const stripped = rawText
        .replace(/^[\s\S]*?```(?:json)?\s*/i, (m) => (rawText.includes("```") ? "" : m))
        .replace(/```[\s\S]*$/i, "")
        .trim();
    const firstBrace = stripped.indexOf("{");
    const lastBrace = stripped.lastIndexOf("}");
    const jsonSlice = firstBrace >= 0 && lastBrace > firstBrace ? stripped.slice(firstBrace, lastBrace + 1) : stripped;
    const parsed = JSON.parse(jsonSlice) as { layers?: Array<{ name?: unknown; role?: unknown; background?: unknown; prompt?: unknown }> };
    if (!parsed || !Array.isArray(parsed.layers) || parsed.layers.length < 2) {
        throw new Error("自动拆层规划数量不足");
    }
    const specs: SplitLayerSpec[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < parsed.layers.length && specs.length < 6; i++) {
        const row = parsed.layers[i];
        if (!row) continue;
        const name = typeof row.name === "string" ? row.name.trim().slice(0, 32) : "";
        const prompt = typeof row.prompt === "string" ? row.prompt.trim() : "";
        if (!name || !prompt || seen.has(name)) continue;
        seen.add(name);
        const isBg = row.role === "background" || row.background === "opaque" || (i === 0 && /背景|底图/.test(name));
        if (isBg && !includeBackground) continue;
        specs.push({
            name,
            background: isBg ? "opaque" : "transparent",
            prompt,
        });
    }
    if (!specs.length) throw new Error("自动拆层规划为空");
    return specs;
}

/**
 * Builds deterministic AI extraction instructions for both Automatic ("auto") and Custom ("custom") layer splitting.
 */
export function buildLayerSplitPlan(opts: {
    mode: "auto" | "custom";
    count?: "auto" | "2" | "3" | "4" | "5";
    targets?: string[];
    includeBackground?: boolean;
    note?: string;
    plannerText?: string;
}): SplitLayerSpec[] {
    const includeBg = opts.includeBackground ?? true;
    const noteSuffix = opts.note?.trim() ? `补充要求：${opts.note.trim()}。` : "";

    if (opts.mode === "custom") {
        const targets = (opts.targets || []).map((t) => t.trim()).filter(Boolean).slice(0, 6);
        if (!targets.length) {
            throw new Error("请至少填写或选择一个需要拆分的自定义图层目标");
        }
        const plan: SplitLayerSpec[] = [];
        if (includeBg) {
            plan.push({
                name: "背景底图",
                background: "opaque",
                prompt: `从参考图中彻底移除以下所有前景元素【${targets.join("、")}】，完整保留原始画面的背景配色分区、纹理、光线与结构，将所有被移除元素遮挡处的背景自然无缝修补完整，严禁保留残影或描边。${noteSuffix}`,
            });
        }
        for (const target of targets) {
            plan.push({
                name: target.slice(0, 28),
                background: "transparent",
                prompt: `严格仅提取参考图中的指定元素「${target}」：100% 保持该元素在原画面中的位置、尺寸比例、造型与细节质感不变，彻底清除背景与其他非目标元素并替换为纯白无阴影背景（#FFFFFF），禁止扩图、裁剪或移动坐标。${noteSuffix}`,
            });
        }
        return plan;
    }

    if (opts.plannerText?.trim()) {
        try {
            return parseAutoLayerPlanJson(opts.plannerText, includeBg);
        } catch {
            // Fall through to deterministic multi-layer plan if vision planner returns non-JSON
        }
    }

    const bgSpec: SplitLayerSpec = {
        name: "纯净背景底图",
        background: "opaque",
        prompt: `从参考图中彻底移除全部前景主体、文字标题、徽标与悬浮装饰物，完整保留原始画面的背景色彩分区、底纹与光线质感，将所有遮挡处自然无缝修补完整，严禁残留前景轮廓。${noteSuffix}`,
    };

    const targetCount = opts.count === "2" ? 2 : opts.count === "3" ? 3 : opts.count === "4" ? 4 : opts.count === "5" ? 5 : 4;
    const fgTemplates: SplitLayerSpec[] =
        targetCount === 2
            ? [
                  {
                      name: "前景全部主体",
                      background: "transparent",
                      prompt: `严格提取参考图中的所有前景主体角色、文字标题与前景道具，保持原始坐标与细节 100% 不变，将背景彻底替换为干净纯白无阴影底色（#FFFFFF）。${noteSuffix}`,
                  },
              ]
            : targetCount === 3
              ? [
                    {
                        name: "核心视觉主体",
                        background: "transparent",
                        prompt: `严格仅提取参考图中的核心视觉主体（如人物、动物角色或主商品），保持原位置与造型细节 100% 不变，移除文字标题、背景与零散装饰，输出纯白无阴影底色（#FFFFFF）。${noteSuffix}`,
                    },
                    {
                        name: "文字标题与徽标",
                        background: "transparent",
                        prompt: `严格仅提取参考图中的文字标题、标语、贴纸徽标及装饰元素，保持原字体排版、描边与坐标 100% 不变，移除核心主体与背景，输出纯白无阴影底色（#FFFFFF）。${noteSuffix}`,
                    },
                ]
              : targetCount === 4
                ? [
                      {
                          name: "主文字标题",
                          background: "transparent",
                          prompt: `严格仅提取参考图中的主文字标题与品牌字样，保持原字形、外描边、配色与位置 100% 不变，去除主体角色、徽标装饰与背景，输出纯白无阴影底色（#FFFFFF）。${noteSuffix}`,
                      },
                      {
                          name: "核心主角主体",
                          background: "transparent",
                          prompt: `严格仅提取参考图中的核心主角或中心商品主体，保持原位置、姿态与色彩 100% 不变，去除所有文字与背景元素，输出纯白无阴影底色（#FFFFFF）。${noteSuffix}`,
                      },
                      {
                          name: "徽标与点缀装饰",
                          background: "transparent",
                          prompt: `严格仅提取参考图中的辅助徽标/标签贴纸及周边漂浮装饰小元素，保持原坐标与造型 100% 不变，去除主标题、核心主角与背景，输出纯白无阴影底色（#FFFFFF）。${noteSuffix}`,
                      },
                  ]
                : [
                      {
                          name: "主标题文字",
                          background: "transparent",
                          prompt: `严格仅提取参考图顶部的最核心主文字标题，保持原位置、字形与描边 100% 不变，其余元素和背景全替换为纯白（#FFFFFF）。${noteSuffix}`,
                      },
                      {
                          name: "副文案与标签徽章",
                          background: "transparent",
                          prompt: `严格仅提取参考图中的副文案文字与星爆/贴纸徽章，保持原位置与细节 100% 不变，其余元素和背景全替换为纯白（#FFFFFF）。${noteSuffix}`,
                      },
                      {
                          name: "核心主角形象",
                          background: "transparent",
                          prompt: `严格仅提取参考图中的中心角色主体造型，保持原坐标与质感 100% 不变，其余文字、配件与背景全替换为纯白（#FFFFFF）。${noteSuffix}`,
                      },
                      {
                          name: "周边道具与高光装饰",
                          background: "transparent",
                          prompt: `严格仅提取参考图四周的漂浮道具、符号线条与点缀光效元素，保持原位置 100% 不变，其余主文字、主角与背景全替换为纯白（#FFFFFF）。${noteSuffix}`,
                      },
                  ];

    return includeBg ? [bgSpec, ...fgTemplates] : fgTemplates;
}
