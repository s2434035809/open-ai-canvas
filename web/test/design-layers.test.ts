import { describe, expect, test } from "bun:test";
import { unzipSync, strFromU8 } from "fflate";
import { inspectLayerAlpha, MAX_GROUP_PIXELS, MAX_LAYER_PIXELS } from "../src/lib/canvas/canvas-image-layers";
import { defaultConfig, createModelChannel } from "../src/stores/use-config-store";
import { readCreativeLayers, releaseCreativeLayers } from "../src/pages/design/shared/media";
import { useDesignHandoffStore } from "../src/pages/design/shared/use-design-handoff-store";
import {
    assertLayersPixelBudget,
    buildLayersHandoff,
    createLayersSaveInput,
    DEFAULT_LAYERS_SETTINGS,
    experimentalLayersRequest,
    layerPaintOrder,
    layersManifest,
    moveLayer,
    parseLayersPlan,
    readLayersProject,
    resetLayerPositions,
    safeLayersName,
    validateLayersCandidate,
    type LayersEntry,
    type LayersProject,
} from "../src/pages/design/modules/layers/layers-model";
import { compositeLayersBlob, downloadLayersBlob, hitTestLayer, layersZipBlob, paintLayers, prepareLayersRasters, releaseLayersRasters, type LayersRaster } from "../src/pages/design/modules/layers/layers-media";

const rgba = (alphas: number[]) => new Uint8ClampedArray(alphas.flatMap((alpha) => [40, 80, 120, alpha]));
function project(): LayersProject {
    return {
        version: 1,
        source: { id: "source", name: "商品.png", storageKey: "resource:source", width: 4, height: 1, bytes: 128, type: "image/png" },
        settings: { ...DEFAULT_LAYERS_SETTINGS, model: "system::layers", count: "3" },
        layers: [
            { id: "background", name: "背景", storageKey: "resource:background", width: 4, height: 1, visible: true, opacity: 1, x: 0, y: 0 },
            { id: "subject", name: "商品", storageKey: "resource:subject", width: 4, height: 1, visible: true, opacity: 0.6, x: 2, y: -1 },
            { id: "removed", name: "已移除", storageKey: "resource:removed", width: 4, height: 1, visible: false, opacity: 1, x: 0, y: 0, deleted: true },
        ],
    };
}

function raster(entry: LayersEntry, alphas = [255, 255, 255, 255]): LayersRaster {
    const pixels = rgba(alphas);
    return {
        ...entry,
        url: `blob:${entry.id}`,
        blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
        canvas: { width: 4, height: 1, id: entry.id } as unknown as HTMLCanvasElement,
        rgba: pixels,
        alpha: inspectLayerAlpha(4, 1, pixels),
        nontransparentRatio: alphas.filter(Boolean).length / alphas.length,
    };
}

describe("design layers layout and protocol", () => {
    test("paint order is bottom-to-top; up/down respect bounds and reset keeps appearance", () => {
        const original = project().layers;
        const moved = moveLayer(original, "background", "up");
        expect(moved.map((item) => item.id)).toEqual(["subject", "background", "removed"]);
        expect(original.map((item) => item.id)).toEqual(["background", "subject", "removed"]);
        expect(moveLayer(original, "background", "down")).toBe(original);
        expect(moveLayer(original, "removed", "up")).toBe(original);
        const reset = resetLayerPositions(original);
        expect(reset[1]).toMatchObject({ x: 0, y: 0, opacity: 0.6, visible: true });
        expect(original[1]).toMatchObject({ x: 2, y: -1 });
        expect(layerPaintOrder([...original, { ...original[1]!, id: "zero", opacity: 0 }]).map((item) => item.id)).toEqual(["background", "subject"]);
    });

    test("renderer applies actual layer order, alpha and offsets; solo ignores other layers", () => {
        const entries = project().layers.map((entry) => raster(entry));
        const calls: unknown[] = [];
        const context = {
            globalAlpha: 1,
            clearRect: (...args: number[]) => calls.push(["clear", ...args]),
            save() {},
            restore() {},
            drawImage(image: { id: string }, x: number, y: number) {
                calls.push([image.id, x, y, this.globalAlpha]);
            },
        };
        paintLayers(context as unknown as CanvasRenderingContext2D, entries, 4, 1);
        expect(calls).toEqual([
            ["clear", 0, 0, 4, 1],
            ["background", 0, 0, 1],
            ["subject", 2, -1, 0.6],
        ]);
        calls.length = 0;
        paintLayers(context as unknown as CanvasRenderingContext2D, entries, 4, 1, "subject");
        expect(calls).toEqual([
            ["clear", 0, 0, 4, 1],
            ["subject", 0, 0, 1],
        ]);
    });

    test("pointer hit testing follows alpha holes, layout offsets and visibility", () => {
        const [background, subject] = project().layers;
        const layers = [raster(background!), raster({ ...subject!, x: 0, y: 0 }, [0, 255, 0, 0])];
        expect(hitTestLayer(layers, 0, 0)?.id).toBe("background");
        expect(hitTestLayer(layers, 1, 0)?.id).toBe("subject");
        expect(
            hitTestLayer(
                layers.map((item) => (item.id === "subject" ? { ...item, x: 1 } : item)),
                2,
                0,
            )?.id,
        ).toBe("subject");
        expect(
            hitTestLayer(
                layers.map((item) => ({ ...item, visible: false })),
                1,
                0,
            ),
        ).toBeUndefined();
        expect(hitTestLayer(layers, -1, 0)).toBeUndefined();
    });

    test("named experimental plans pass the real strict per-image config parser", () => {
        const plan = parseLayersPlan('```json\n{"layers":[{"name":"背景","prompt":"移除商品并补全桌面","background":"opaque"},{"name":"商品","prompt":"仅保留商品","background":"transparent"}]}\n```', "2");
        const channel = createModelChannel({ id: "system", models: ["image-model"], interfaceType: "openai-image" });
        const config = { ...defaultConfig, channels: [channel] };
        const background = experimentalLayersRequest(config, "system::image-model", plan[0]!, 0, plan.length, project().source);
        const foreground = experimentalLayersRequest(config, "system::image-model", plan[1]!, 1, plan.length, project().source);
        expect(background.configOverrides).toEqual({ count: "1", transparentBackground: "false", size: "4x1" });
        expect(foreground.configOverrides).toEqual({ count: "1", transparentBackground: "true", size: "4x1" });
        expect(foreground.prompt).toContain("仅保留商品");
        expect(foreground.metadata).toMatchObject({ providerOptions: { "openai-image": { background: "transparent" } }, layerIndex: 1, layerCount: 2 });
        expect(config).not.toHaveProperty("name");
    });

    test("planner rejects malformed JSON, wrong counts and conflicting transparency before image tasks", () => {
        expect(() => parseLayersPlan("not json", "auto")).toThrow("有效 JSON");
        expect(() => parseLayersPlan('{"layers":[]}', "auto")).toThrow("2–8");
        const plan = {
            layers: [
                { name: "背景", prompt: "补全背景", background: "opaque" },
                { name: "商品", prompt: "提取商品", background: "opaque" },
            ],
        };
        expect(() => parseLayersPlan(JSON.stringify(plan), "2")).toThrow("角色冲突");
        expect(() => parseLayersPlan(JSON.stringify(plan), "3")).toThrow("数量不一致");
    });

    test("pixel budgets reject excessive single or aggregate rasters", () => {
        expect(() => assertLayersPixelBudget(4096, 4096, 4)).not.toThrow();
        expect(4096 * 4096).toBe(MAX_LAYER_PIXELS);
        expect(4096 * 4096 * 4).toBe(MAX_GROUP_PIXELS);
        expect(() => assertLayersPixelBudget(4097, 4096, 2)).toThrow("单层");
        expect(() => assertLayersPixelBudget(4096, 4096, 5)).toThrow("总像素");
        expect(() => assertLayersPixelBudget(4, 1, 1)).toThrow("2–32");
    });

    test("failed transparency and dimension candidates leave the existing layout intact", () => {
        const accepted = project();
        const before = structuredClone(accepted);
        const opaque = inspectLayerAlpha(4, 1, rgba([255, 255, 255, 255]));
        const transparent = inspectLayerAlpha(4, 1, rgba([0, 255, 0, 0]));
        expect(validateLayersCandidate([transparent, opaque], accepted.source)).toEqual([1, 0]);
        expect(() => validateLayersCandidate([opaque, opaque], accepted.source)).toThrow("真实透明");
        expect(() => validateLayersCandidate([opaque], accepted.source)).toThrow("拼版");
        expect(() => validateLayersCandidate([opaque, inspectLayerAlpha(4, 1, rgba([0, 0, 0, 0]))], accepted.source)).toThrow("空图层");
        expect(() => validateLayersCandidate([opaque, transparent], { width: 2, height: 2 })).toThrow("原图不一致");
        expect(accepted).toEqual(before);
    });

    test("multi-layer handoff preserves source canvas, exact order and editable appearance", () => {
        useDesignHandoffStore.getState().clear();
        const group = buildLayersHandoff(project(), "project-1");
        useDesignHandoffStore.getState().send("art", [group], "layers");
        const received = useDesignHandoffStore.getState().consume("art");
        expect(received).toHaveLength(1);
        expect(received[0]).toMatchObject({ kind: "layers", width: 4, height: 1, metadata: { projectId: "project-1", order: "bottom-to-top" } });
        expect(received[0]!.layers).toEqual([
            { id: "background", name: "背景", storageKey: "resource:background", width: 4, height: 1, metadata: { x: 0, y: 0, visible: true, opacity: 1, zIndex: 0 } },
            { id: "subject", name: "商品", storageKey: "resource:subject", width: 4, height: 1, metadata: { x: 2, y: -1, visible: true, opacity: 0.6, zIndex: 1 } },
        ]);
        expect(useDesignHandoffStore.getState().consume("art")).toEqual([]);
    });

    test("project metadata round-trips storage keys and layout without bitmap payloads", () => {
        const input = createLayersSaveInput(project(), "产品分层");
        expect(input.doc.metadata?.subModule).toBe("layers");
        expect(readLayersProject(input.doc)).toEqual(project());
        expect(JSON.stringify(input)).not.toMatch(/data:|blob:|base64|rgba|canvas/);
        const manifest = layersManifest(project());
        expect(manifest.layers.map((item) => [item.file, item.zIndex, item.x])).toEqual([
            ["01_layer.png", 0, 0],
            ["02_layer.png", 1, 2],
        ]);
        expect(safeLayersName("a/b:c?.png")).toBe("a_b_c_");
    });

    test("restore rejects wrong module, transient URLs, invalid appearance and strips unrelated bitmap fields", () => {
        const input = createLayersSaveInput(project(), "项目");
        const wrong = structuredClone(input.doc);
        wrong.metadata!.subModule = "art";
        expect(() => readLayersProject(wrong)).toThrow("不是图片分层");
        for (const storageKey of ["blob:temporary", "data:image/png;base64,AAA"]) {
            const bad = project();
            bad.source.storageKey = storageKey;
            expect(() => readLayersProject(createLayersSaveInput(bad, "项目").doc)).toThrow("资源无效");
        }
        const invalid = project();
        invalid.layers[1]!.opacity = 2;
        expect(() => readLayersProject(createLayersSaveInput(invalid, "项目").doc)).toThrow("布局数据");
        const extras = structuredClone(input.doc);
        const value = extras.metadata!.layersProject as LayersProject & { dataUrl: string };
        value.dataUrl = "data:image/png;base64,not-durable";
        (value.source as unknown as Record<string, unknown>).dataUrl = "blob:temporary";
        expect(JSON.stringify(readLayersProject(extras))).not.toMatch(/data:|blob:/);
    });
});

type FixtureRaster = { width: number; height: number; pixels: Uint8ClampedArray; failRead?: boolean };
async function withCanvas<T>(
    run: (fixture: {
        input: (name: string, alphas: number[], failRead?: boolean) => string;
        canvases: Array<{ width: number; height: number }>;
        revoked: string[];
        created: string[];
        timers: Array<() => void>;
        clicks: string[];
        nullBlob: () => void;
    }) => Promise<T>,
): Promise<T> {
    const restore: Array<() => void> = [];
    const install = (target: object, key: string, value: unknown) => {
        const descriptor = Object.getOwnPropertyDescriptor(target, key);
        Object.defineProperty(target, key, { configurable: true, writable: true, value });
        restore.push(() => {
            if (descriptor) Object.defineProperty(target, key, descriptor);
            else Reflect.deleteProperty(target, key);
        });
    };
    const blobs = new Map<Blob, FixtureRaster>(),
        urls = new Map<string, Blob>(),
        inputs = new Map<string, Blob>();
    const canvases: Array<{ width: number; height: number }> = [],
        revoked: string[] = [],
        created: string[] = [],
        timers: Array<() => void> = [],
        clicks: string[] = [];
    let serial = 0,
        failBlob = false;
    class Picture {
        naturalWidth = 0;
        naturalHeight = 0;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        raster?: FixtureRaster;
        set src(url: string) {
            const blob = urls.get(url);
            this.raster = blob ? blobs.get(blob) : undefined;
            this.naturalWidth = this.raster?.width || 0;
            this.naturalHeight = this.raster?.height || 0;
            if (url) queueMicrotask(() => (this.raster ? this.onload?.() : this.onerror?.()));
        }
    }
    class Canvas {
        width = 0;
        height = 0;
        raster?: FixtureRaster;
        getContext() {
            return {
                globalAlpha: 1,
                clearRect() {},
                save() {},
                restore() {},
                drawImage: (image: Picture | Canvas) => {
                    this.raster = image.raster;
                },
                getImageData: () => {
                    if (this.raster?.failRead) throw new Error("pixel read failed");
                    return { data: this.raster?.pixels || rgba([0, 0, 0, 0]) };
                },
            };
        }
        toBlob(callback: (blob: Blob | null) => void) {
            if (failBlob) {
                callback(null);
                return;
            }
            const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
            if (this.raster) blobs.set(blob, this.raster);
            callback(blob);
        }
    }
    install(URL, "createObjectURL", (blob: Blob) => {
        const url = `blob:fixture-${++serial}`;
        urls.set(url, blob);
        created.push(url);
        return url;
    });
    install(URL, "revokeObjectURL", (url: string) => {
        revoked.push(url);
        urls.delete(url);
    });
    install(globalThis, "Image", Picture);
    install(globalThis, "fetch", async (url: string) => ({ ok: inputs.has(url), blob: async () => inputs.get(url)! }));
    install(globalThis, "document", {
        createElement: (name: string) => {
            if (name === "canvas") {
                const canvas = new Canvas();
                canvases.push(canvas);
                return canvas;
            }
            const anchor = { href: "", download: "", click: () => clicks.push(anchor.download) };
            return anchor;
        },
    });
    install(globalThis, "window", {
        setTimeout: (callback: () => void) => {
            timers.push(callback);
            return timers.length;
        },
    });
    try {
        return await run({
            input: (name, alphas, failRead) => {
                const url = `data:image/png;${name}`;
                const blob = new Blob([name], { type: "image/png" });
                blobs.set(blob, { width: 4, height: 1, pixels: rgba(alphas), failRead });
                inputs.set(url, blob);
                return url;
            },
            canvases,
            revoked,
            created,
            timers,
            clicks,
            nullBlob: () => {
                failBlob = true;
            },
        });
    } finally {
        restore.reverse().forEach((undo) => undo());
    }
}

describe("design layers real media lifecycle", () => {
    test("normalization reorders an opaque background and releases all decode/export canvases and URLs", async () =>
        withCanvas(async (fixture) => {
            const outputs = [{ dataUrl: fixture.input("subject", [0, 255, 0, 0]) }, { dataUrl: fixture.input("background", [255, 255, 255, 255]) }];
            const decoded = await readCreativeLayers(outputs);
            expect(decoded.map((item) => item.outputIndex)).toEqual([1, 0]);
            const entries = project()
                .layers.slice(0, 2)
                .map((entry, index) => ({ ...entry, id: decoded[index]!.id }));
            const prepared = await prepareLayersRasters(decoded, entries);
            expect(prepared.map((item) => item.nontransparentRatio)).toEqual([1, 0.25]);
            expect(
                validateLayersCandidate(
                    prepared.map((item) => item.alpha),
                    project().source,
                ),
            ).toEqual([0, 1]);
            const composite = await compositeLayersBlob(prepared, 4, 1);
            expect(composite.type).toBe("image/png");
            const zip = unzipSync(new Uint8Array(await (await layersZipBlob({ ...project(), layers: entries }, prepared)).arrayBuffer()));
            expect(Object.keys(zip).sort()).toEqual(["01_layer.png", "02_layer.png", "composite.png", "manifest.json"]);
            expect(JSON.parse(strFromU8(zip["manifest.json"]!)).layers[1]).toMatchObject({ name: "商品", x: 2, y: -1, opacity: 0.6, file: "02_layer.png" });
            const handoff = buildLayersHandoff({ ...project(), layers: entries });
            expect(JSON.stringify(handoff)).not.toContain("blob:");
            releaseLayersRasters(prepared);
            expect(fixture.canvases.every((canvas) => canvas.width === 0 && canvas.height === 0)).toBe(true);
            expect([...new Set(fixture.revoked)].sort()).toEqual(fixture.created.sort());
        }));

    test("an invalid opaque extraction releases its new outputs instead of replacing previous results", async () =>
        withCanvas(async (fixture) => {
            const accepted = project();
            const before = structuredClone(accepted);
            await expect(readCreativeLayers([{ dataUrl: fixture.input("opaque-a", [255, 255, 255, 255]) }, { dataUrl: fixture.input("opaque-b", [255, 255, 255, 255]) }])).rejects.toThrow("真实透明");
            expect(accepted).toEqual(before);
            expect(fixture.canvases.every((canvas) => canvas.width === 0 && canvas.height === 0)).toBe(true);
            expect([...new Set(fixture.revoked)].sort()).toEqual(fixture.created.sort());
        }));

    test("partial prepare failure clears accumulated and current canvases; caller can release source URLs", async () =>
        withCanvas(async (fixture) => {
            const decoded = await readCreativeLayers([{ dataUrl: fixture.input("background", [255, 255, 255, 255]) }, { dataUrl: fixture.input("subject", [0, 255, 0, 0]) }]);
            const entries = project().layers.slice(0, 2);
            // The browser may reject pixel reads independently after initial normalization.
            const broken = fixture.input("broken", [0, 255, 0, 0], true);
            const blob = await (await fetch(broken)).blob();
            const badUrl = URL.createObjectURL(blob);
            await expect(prepareLayersRasters([decoded[0]!, { ...decoded[1]!, url: badUrl }], entries)).rejects.toThrow("pixel read failed");
            releaseCreativeLayers(decoded);
            URL.revokeObjectURL(badUrl);
            expect(fixture.canvases.every((canvas) => canvas.width === 0 && canvas.height === 0)).toBe(true);
            expect([...new Set(fixture.revoked)].sort()).toEqual(fixture.created.sort());
        }));

    test("PNG export failure and cancelled ZIP release temporary canvases without downloads", async () =>
        withCanvas(async (fixture) => {
            fixture.nullBlob();
            await expect(compositeLayersBlob([], 4, 1)).rejects.toThrow("PNG 导出失败");
            const controller = new AbortController();
            controller.abort();
            await expect(layersZipBlob(project(), [], controller.signal)).rejects.toHaveProperty("name", "AbortError");
            expect(fixture.canvases.every((canvas) => canvas.width === 0 && canvas.height === 0)).toBe(true);
            expect(fixture.clicks).toEqual([]);
        }));

    test("download URLs live through click and are revoked after the scheduled browser handoff", async () =>
        withCanvas(async (fixture) => {
            downloadLayersBlob(new Blob(["png"], { type: "image/png" }), "商品.png");
            expect(fixture.clicks).toEqual(["商品.png"]);
            expect(fixture.revoked).toEqual([]);
            fixture.timers.forEach((callback) => callback());
            expect(fixture.revoked).toEqual(fixture.created);
        }));
});
