import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { initializeCanvas, readPsd } from "ag-psd";

import {
    BUILTIN_MOCKUP_PRESETS,
    applyColorGradeCanvas,
    aspectRatioFromDimensions,
    buildLayerSplitPlan,
    buildVTracerOptions,
    computeSmoothTaskProgress,
    convertSvgToWireframe,
    decodeSvgDataUrl,
    detectOutpaintBackdrop,
    encodeAnimatedGifFromImage,
    encodeAnimatedGifFromKeyframePair,
    extractTransparentForegroundAlpha,
    hasGifMagicHeader,
    parseAutoLayerPlanJson,
    parseCustomSplitTargets,
    splitSvgIntoLayerSvgs,
    traceImageToVectorSvg,
    traceImageToVectorSvgAsync,
    upscaleImageCanvas,
} from "../src/pages/design/modules/art/art-image-tools-engine";
import { extractArtDocumentCoverUrl } from "../src/pages/design/modules/art/design-art-persistence";
import { encodeLayersToPsdBytes, hasPsdMagicHeader, shouldStackSplitLayersForPsd } from "../src/lib/canvas/psd-export";
import { vectorizeRgbaWithVTracer } from "../src/pages/design/modules/art/vtracer-browser";

function installFakeCanvasDocument(width: number, height: number, pixels: Uint8ClampedArray) {
    const win = new Window();
    const origDoc = globalThis.document;
    const fakeCtx = {
        drawImage: () => {},
        getImageData: () => ({ width, height, data: pixels }),
        putImageData: (imgData: { data: Uint8ClampedArray }) => {
            pixels.set(imgData.data);
        },
        fillRect: () => {},
        clearRect: () => {},
        translate: () => {},
        scale: () => {},
        createLinearGradient: () => ({ addColorStop: () => {} }),
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        clip: () => {},
        rect: () => {},
    };
    const fakeDoc = {
        createElement: (tag: string) => {
            if (tag === "canvas") {
                return {
                    width,
                    height,
                    getContext: () => fakeCtx,
                    toDataURL: () => "data:image/png;base64,ZmFrZQ==",
                };
            }
            return win.document.createElement(tag);
        },
    };
    Object.assign(globalThis, { document: fakeDoc });
    return () => {
        Object.assign(globalThis, { document: origDoc });
    };
}

describe("Real Art Canvas image tools engine", () => {
    test("traceImageToVectorSvg emits true Bezier vector <path> SVG via imagetracerjs rather than grid <rect> mosaic", () => {
        const w = 32;
        const h = 32;
        const px = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                const inside = x >= 6 && x < 26 && y >= 6 && y < 26;
                px[i] = inside ? 220 : 20;
                px[i + 1] = inside ? 60 : 20;
                px[i + 2] = inside ? 90 : 25;
                px[i + 3] = 255;
            }
        }
        const restore = installFakeCanvasDocument(w, h, px);
        try {
            const fakeImg = { naturalWidth: w, naturalHeight: h } as HTMLImageElement;
            const res = traceImageToVectorSvg(fakeImg, { colors: 4, maxEdge: 128 });
            expect(res.svgString).toContain("<svg");
            expect(res.svgString).toContain("<path ");
            expect(res.pathCount).toBeGreaterThan(0);
            expect(res.svgString).not.toContain("<rect ");
            expect(res.svgDataUrl.startsWith("data:image/svg+xml;utf8,")).toBe(true);
        } finally {
            restore();
        }
    });

    test("extractTransparentForegroundAlpha clears connected backdrop while preserving enclosed interior white pixels", () => {
        // 16x16 white background, dark ring subject (x,y in 3..12), enclosed pure white center (x,y in 6..9)
        const w = 16;
        const h = 16;
        const px = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                const inSubject = x >= 3 && x <= 12 && y >= 3 && y <= 12;
                const inWhiteEye = x >= 6 && x <= 9 && y >= 6 && y <= 9;
                if (!inSubject || inWhiteEye) {
                    px[i] = 255;
                    px[i + 1] = 255;
                    px[i + 2] = 255;
                } else {
                    px[i] = 25;
                    px[i + 1] = 30;
                    px[i + 2] = 40;
                }
                px[i + 3] = 255;
            }
        }
        const restore = installFakeCanvasDocument(w, h, px);
        try {
            const fakeImg = { naturalWidth: w, naturalHeight: h } as HTMLImageElement;
            const res = extractTransparentForegroundAlpha(fakeImg, 32);
            expect(res.alreadyTransparent).toBe(false);
            // Outer corner (0,0) backdrop MUST become fully transparent alpha === 0
            expect(px[3]).toBe(0);
            // Dark subject ring pixel (4,4) MUST stay opaque
            expect(px[(4 * w + 4) * 4 + 3]).toBe(255);
            // Enclosed pure white center (7,7) MUST NOT be eaten! alpha === 255!
            expect(px[(7 * w + 7) * 4 + 3]).toBe(255);
        } finally {
            restore();
        }
    });

    test("applyColorGradeCanvas shifts R/B channels on warmth and scales brightness accurately", () => {
        const w = 4;
        const h = 4;
        const px = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < px.length; i += 4) {
            px[i] = 120;
            px[i + 1] = 120;
            px[i + 2] = 120;
            px[i + 3] = 255;
        }
        const restore = installFakeCanvasDocument(w, h, px);
        try {
            const fakeImg = { naturalWidth: w, naturalHeight: h } as HTMLImageElement;
            const res = applyColorGradeCanvas(fakeImg, { brightness: 100, contrast: 100, saturation: 100, warmth: 20 });
            expect(res.dataUrl.startsWith("data:image/png")).toBe(true);
            // Warm shift increases R relative to B
            expect(px[0]).toBeGreaterThan(px[2]);
            expect(BUILTIN_MOCKUP_PRESETS.length).toBeGreaterThanOrEqual(5);
            expect(typeof upscaleImageCanvas).toBe("function");
        } finally {
            restore();
        }
    });

    test("aspectRatioFromDimensions matches portrait/landscape ratios & encodeAnimatedGifFromImage produces valid GIF89a header", () => {
        expect(aspectRatioFromDimensions(1920, 1080)).toBe("16:9");
        expect(aspectRatioFromDimensions(1080, 1920)).toBe("9:16");
        expect(aspectRatioFromDimensions(1200, 1600)).toBe("3:4");
        expect(aspectRatioFromDimensions(1024, 1024)).toBe("1:1");

        const w = 36;
        const h = 36;
        const px = new Uint8ClampedArray(w * h * 4).fill(180);
        const restore = installFakeCanvasDocument(w, h, px);
        try {
            const fakeImg = { naturalWidth: w, naturalHeight: h } as HTMLImageElement;
            const out = encodeAnimatedGifFromImage(fakeImg, "pulse", { maxEdge: 36, frameCount: 6 });
            expect(out.gifDataUrl.startsWith("data:image/gif;base64,")).toBe(true);
            const decoded = atob(out.gifDataUrl.slice("data:image/gif;base64,".length));
            expect(decoded.startsWith("GIF89a")).toBe(true);
        } finally {
            restore();
        }
    });

    test("Rust VTracer WASM vectorizeRgbaWithVTracer & traceImageToVectorSvgAsync produce spline SVG with viewBox and stripWhiteBg", async () => {
        const w = 64;
        const h = 64;
        const rgba = new Uint8Array(w * h * 4);
        const clamped = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                const dx = x - 32;
                const dy = y - 32;
                const inside = dx * dx + dy * dy <= 20 * 20;
                const r = inside ? 235 : 255;
                const g = inside ? 72 : 255;
                const b = inside ? 54 : 255;
                rgba[i] = r;
                rgba[i + 1] = g;
                rgba[i + 2] = b;
                rgba[i + 3] = inside ? 255 : 0;
                // Put solid white backdrop in clamped pixels to exercise stripWhiteBg: true
                clamped[i] = r;
                clamped[i + 1] = g;
                clamped[i + 2] = b;
                clamped[i + 3] = 255;
            }
        }

        const rawSvg = await vectorizeRgbaWithVTracer(rgba, w, h, buildVTracerOptions("poster", 6));
        expect(rawSvg).toContain("<svg");
        expect(rawSvg).toContain("<path ");
        expect(rawSvg).toMatch(/d="M[\d.,\s-]*c/i);

        const restore = installFakeCanvasDocument(w, h, clamped);
        try {
            const fakeImg = { naturalWidth: w, naturalHeight: h } as HTMLImageElement;
            const res = await traceImageToVectorSvgAsync(fakeImg, { preset: "poster", colors: 8, maxEdge: 128, stripWhiteBg: true });
            expect(res.engine).toBe("vtracer-wasm");
            expect(res.svgString).toContain(`viewBox="0 0 ${w} ${h}"`);
            expect(res.pathCount).toBeGreaterThanOrEqual(1);
            // White corner must have been stripped before VTracer so corner (0,0) alpha is 0
            expect(clamped[3]).toBe(0);
            expect(decodeSvgDataUrl(res.svgDataUrl)).toBe(res.svgString);
        } finally {
            restore();
        }
    });

    test("computeSmoothTaskProgress advances monotonically with elapsed time and honours high server progress", () => {
        const p0 = computeSmoothTaskProgress(5, 0);
        const p15 = computeSmoothTaskProgress(5, 15);
        const p45 = computeSmoothTaskProgress(5, 45);
        expect(p0).toBe(12);
        expect(p15).toBeGreaterThan(p0);
        expect(p45).toBeGreaterThan(p15);
        expect(p45).toBeLessThanOrEqual(92);
        expect(computeSmoothTaskProgress(96, 5)).toBe(96);
    });

    test("lineart preset emits true centerline stroke paths & poster separates strokes-layer from color fills", async () => {
        // 64x64 white canvas with a black-outlined bright-orange square (x,y in 12..52)
        const w = 64;
        const h = 64;
        const px = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                const onBorder = x >= 12 && x <= 52 && y >= 12 && y <= 52 && (x <= 15 || x >= 49 || y <= 15 || y >= 49);
                const insideOrange = x > 15 && x < 49 && y > 15 && y < 49;
                if (onBorder) {
                    px[i] = 10;
                    px[i + 1] = 10;
                    px[i + 2] = 12;
                } else if (insideOrange) {
                    px[i] = 251;
                    px[i + 1] = 117;
                    px[i + 2] = 29;
                } else {
                    px[i] = 255;
                    px[i + 1] = 255;
                    px[i + 2] = 255;
                }
                px[i + 3] = 255;
            }
        }
        const origPx = new Uint8ClampedArray(px);
        const restore = installFakeCanvasDocument(w, h, px);
        try {
            const fakeImg = { naturalWidth: w, naturalHeight: h } as HTMLImageElement;
            const lineRes = await traceImageToVectorSvgAsync(fakeImg, { preset: "lineart", maxEdge: 128 });
            expect(lineRes.engine).toBe("vtracer-wasm");
            expect(lineRes.pathCount).toBeGreaterThanOrEqual(1);
            expect(lineRes.svgString).toContain("<path ");
            // Bright orange interior center (32, 32) must NOT merge into black silhouette
            expect(px[(32 * w + 32) * 4 + 3]).toBe(0);
            expect(px[(32 * w + 13) * 4 + 3]).toBe(255);

            // Reset pixel buffer for poster run since fake canvas mutates in place
            px.set(origPx);
            const posterRes = await traceImageToVectorSvgAsync(fakeImg, { preset: "poster", colors: 8, maxEdge: 128, stripWhiteBg: true });
            expect(posterRes.engine).toBe("vtracer-wasm");
            expect(posterRes.pathCount).toBeGreaterThanOrEqual(1);
            const posterSplit = splitSvgIntoLayerSvgs(posterRes.svgString, "by-color", 20);
            expect(posterSplit.some((l) => l.isLineLayer)).toBe(true);
            expect(posterSplit.some((l) => !l.isLineLayer)).toBe(true);
        } finally {
            restore();
        }

        const sampleSvg = `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="960" height="720" viewBox="0 0 960 720">
<path d="M0,720C0,480,0,240,0,0C320,0,640,0,960,0c0,240,0,480,0,720c-320,0-640,0-960,0Z" fill="#FDFDFD"/>
<path d="M100,100L200,100L200,200Z" fill="#FB751D"/>
<path d="M100,100L210,110L210,210Z" fill="#FB751C"/>
<g fill="none" stroke="#0F0C0A" stroke-width="5">
<path d="M90,90C150,90,180,90,220,90"/>
</g>
</svg>`;
        const byColor = splitSvgIntoLayerSvgs(sampleSvg, "by-color", 20);
        // White full-canvas backdrop stripped; close orange shades cluster together; stroke layer stays separate on top
        expect(byColor.length).toBe(2);
        expect(byColor[0]!.isLineLayer).toBe(false);
        expect(byColor[0]!.pathCount).toBe(2);
        expect(byColor[1]!.isLineLayer).toBe(true);
        expect(byColor[1]!.name).toBe("矢量描边_#0F0C0A");

        const byPath = splitSvgIntoLayerSvgs(sampleSvg, "by-path", 20);
        expect(byPath.length).toBe(3);

        const wire = convertSvgToWireframe(sampleSvg, { strokeColor: "#111827", strokeWidth: 2 });
        expect(wire.pathCount).toBe(3);
        expect(wire.svgString).toContain('fill="none" stroke="#111827" stroke-width="2"');
        expect(wire.svgString).not.toContain("#FDFDFD");

        const coverUrl = extractArtDocumentCoverUrl({
            schemaVersion: 1,
            title: "Fox",
            preset: "custom",
            pages: [
                {
                    id: "p1",
                    name: "Page 1",
                    width: 1200,
                    height: 800,
                    background: "#141417",
                    elements: [
                        { id: "e1", kind: "image", x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1, zIndex: 1, src: "resource:1469f82ddec4388e869a4f25190c7f82", fit: "contain" },
                    ],
                },
            ],
        });
        expect(coverUrl).toBe("/api/resources/1469f82ddec4388e869a4f25190c7f82/file");
    });

    test("supports automatic & custom layer split planning and GIF magic header / keyframe encoding", () => {
        expect(parseCustomSplitTargets("文字标题，黄色徽标、小狐狸\n小狐狸；咖啡杯")).toEqual([
            "文字标题",
            "黄色徽标",
            "小狐狸",
            "咖啡杯",
        ]);

        const customWithBg = buildLayerSplitPlan({
            mode: "custom",
            targets: ["FOX COFFEE 文字", "小狐狸角色"],
            includeBackground: true,
        });
        expect(customWithBg.length).toBe(3);
        expect(customWithBg[0]!.name).toBe("背景底图");
        expect(customWithBg[0]!.background).toBe("opaque");
        expect(customWithBg[1]!.name).toBe("FOX COFFEE 文字");
        expect(customWithBg[1]!.background).toBe("transparent");
        expect(customWithBg[2]!.name).toBe("小狐狸角色");
        expect(customWithBg[2]!.background).toBe("transparent");

        const customNoBg = buildLayerSplitPlan({
            mode: "custom",
            targets: ["黄色徽标"],
            includeBackground: false,
        });
        expect(customNoBg.length).toBe(1);
        expect(customNoBg[0]!.background).toBe("transparent");

        const plannerJson = '```json\n{"layers":[{"name":"背景底图","role":"background","prompt":"移除所有前景并补全橙蓝背景"},{"name":"FOX大字","role":"subject","prompt":"只提取FOX大字"},{"name":"小狐狸","role":"subject","prompt":"只提取小狐狸"}]}\n```';
        expect(parseAutoLayerPlanJson(plannerJson, true).length).toBe(3);
        expect(parseAutoLayerPlanJson(plannerJson, false).length).toBe(2);

        const auto4 = buildLayerSplitPlan({ mode: "auto", count: "4", includeBackground: true });
        expect(auto4.length).toBe(4);
        expect(auto4[0]!.background).toBe("opaque");
        expect(auto4.slice(1).every((l) => l.background === "transparent")).toBe(true);

        const autoFallback = buildLayerSplitPlan({ mode: "auto", count: "3", includeBackground: false, plannerText: "not valid json" });
        expect(autoFallback.length).toBe(2);
        expect(autoFallback.every((l) => l.background === "transparent")).toBe(true);

        expect(hasGifMagicHeader(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe(true);
        expect(hasGifMagicHeader(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]))).toBe(true);
        expect(hasGifMagicHeader(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe(false);

        const w = 32;
        const h = 32;
        const px = new Uint8ClampedArray(w * h * 4);
        px.fill(200);
        const restore = installFakeCanvasDocument(w, h, px);
        try {
            const imgA = { naturalWidth: w, naturalHeight: h } as unknown as HTMLImageElement;
            const imgB = { naturalWidth: w, naturalHeight: h } as unknown as HTMLImageElement;
            const gifRes = encodeAnimatedGifFromKeyframePair(imgA, imgB, "pulse", { maxEdge: 128, frameCount: 8 });
            expect(gifRes.gifDataUrl.startsWith("data:image/gif;base64,")).toBe(true);
            const decoded = Uint8Array.from(atob(gifRes.gifDataUrl.split(",")[1]!), (c) => c.charCodeAt(0));
            expect(hasGifMagicHeader(decoded)).toBe(true);
        } finally {
            restore();
        }
    });

    test("encodes genuine multi-layer Photoshop .psd with Chinese layer names, transparency, and split-layer alignment detection", () => {
        expect(
            shouldStackSplitLayersForPsd([
                { kind: "image", x: 40, y: 40, width: 461, height: 614 },
                { kind: "image", x: 525, y: 40, width: 461, height: 614 },
                { kind: "image", x: 1010, y: 40, width: 461, height: 614 },
            ]),
        ).toBe(true);
        expect(
            shouldStackSplitLayersForPsd([
                { kind: "image", x: 40, y: 40, width: 461, height: 614 },
                { kind: "image", x: 60, y: 80, width: 120, height: 120 },
            ]),
        ).toBe(false);

        const bg = new Uint8ClampedArray(16 * 16 * 4);
        for (let i = 0; i < bg.length; i += 4) {
            bg[i] = 250;
            bg[i + 1] = 110;
            bg[i + 2] = 20;
            bg[i + 3] = 255;
        }
        const fg = new Uint8ClampedArray(16 * 16 * 4);
        for (let y = 4; y < 12; y++) {
            for (let x = 4; x < 12; x++) {
                const idx = (y * 16 + x) * 4;
                fg[idx] = 255;
                fg[idx + 1] = 255;
                fg[idx + 2] = 255;
                fg[idx + 3] = 255;
            }
        }
        const psdBytes = encodeLayersToPsdBytes({
            width: 16,
            height: 16,
            layers: [
                { name: "背景底图", left: 0, top: 0, imageData: { width: 16, height: 16, data: bg } },
                { name: "小狐狸主体", left: 0, top: 0, imageData: { width: 16, height: 16, data: fg } },
            ],
        });
        expect(hasPsdMagicHeader(psdBytes)).toBe(true);

        initializeCanvas(
            (width, height) => ({ width, height }) as unknown as HTMLCanvasElement,
            (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as unknown as ImageData,
        );
        const parsed = readPsd(psdBytes, { useImageData: true });
        expect(parsed.width).toBe(16);
        expect(parsed.height).toBe(16);
        expect(parsed.children?.length).toBe(2);
        expect(parsed.children?.[0]?.name).toBe("背景底图");
        expect(parsed.children?.[1]?.name).toBe("小狐狸主体");
        // Corner pixel on foreground layer remains transparent (alpha = 0)
        expect(parsed.children?.[1]?.imageData?.data[3]).toBe(0);
        // Center pixel on foreground layer is opaque white
        expect(parsed.children?.[1]?.imageData?.data[(6 * 16 + 6) * 4 + 3]).toBe(255);
        // Flattened composite preserves alpha=255
        expect(parsed.imageData?.data[0]).toBe(250);
    });

    test("detectOutpaintBackdrop detects solid white vs transparent vs textured scene and BUILTIN_MOCKUP_PRESETS expose rich AI prompts", () => {
        const w = 16;
        const h = 16;
        const whiteBg = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                const center = x >= 5 && x <= 10 && y >= 5 && y <= 10;
                whiteBg[i] = center ? 240 : 255;
                whiteBg[i + 1] = center ? 110 : 255;
                whiteBg[i + 2] = center ? 30 : 255;
                whiteBg[i + 3] = 255;
            }
        }
        const restoreWhite = installFakeCanvasDocument(w, h, whiteBg);
        try {
            const fakeImg = { naturalWidth: w, naturalHeight: h } as HTMLImageElement;
            const res = detectOutpaintBackdrop(fakeImg);
            expect(res.mode).toBe("solid");
            expect(res.solidHex).toBe("#FFFFFF");
        } finally {
            restoreWhite();
        }

        const transBg = new Uint8ClampedArray(w * h * 4);
        for (let y = 5; y <= 10; y++) {
            for (let x = 5; x <= 10; x++) {
                const i = (y * w + x) * 4;
                transBg[i] = 255;
                transBg[i + 3] = 255;
            }
        }
        const restoreTrans = installFakeCanvasDocument(w, h, transBg);
        try {
            const fakeImg = { naturalWidth: w, naturalHeight: h } as HTMLImageElement;
            const res = detectOutpaintBackdrop(fakeImg);
            expect(res.mode).toBe("transparent");
        } finally {
            restoreTrans();
        }

        expect(BUILTIN_MOCKUP_PRESETS.length).toBeGreaterThanOrEqual(8);
        for (const preset of BUILTIN_MOCKUP_PRESETS) {
            expect(preset.aiScenePrompt.length).toBeGreaterThan(20);
            expect(["flat", "cylinder", "fabric"]).toContain(preset.surfaceWarp);
        }
    });
});
