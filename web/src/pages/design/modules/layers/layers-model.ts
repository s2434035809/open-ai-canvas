import { DESIGN_SCHEMA_VERSION, type DesignDocument } from "@/lib/design/contracts";
import {
    MAX_GROUP_PIXELS,
    MAX_LAYER_PIXELS,
    experimentalLayerPrompt,
    hasUsableLayerTransparency,
    imageLayerGenerationConfig,
    imageLayerProviderMetadata,
    parseImageLayerGeneration,
    validateLayerRasters,
    type ImageLayerGeneration,
    type LayerRasterInfo,
} from "@/lib/canvas/canvas-image-layers";
import type { SaveDesignDocumentInput } from "@/services/api/design";
import type { DesignHandoffItem } from "@/pages/design/shared/use-design-handoff-store";
import type { AiConfig } from "@/stores/use-config-store";

export type LayersSettings = { model: string; experimental: boolean; count: "auto" | "2" | "3" | "4" | "5" | "6" | "8"; instructions: string };
export type LayersSource = { id: string; name: string; storageKey: string; width: number; height: number; bytes: number; type: string };
export type LayersEntry = { id: string; name: string; storageKey: string; width: number; height: number; visible: boolean; opacity: number; x: number; y: number; deleted?: boolean };
export type LayersProject = { version: 1; source: LayersSource; settings: LayersSettings; layers: LayersEntry[] };
export type LayersPlanEntry = ImageLayerGeneration & { name: string };
export const DEFAULT_LAYERS_SETTINGS: LayersSettings = { model: "", experimental: false, count: "auto", instructions: "" };

export function defaultLayersPlan(count: LayersSettings["count"], instructions: string): LayersPlanEntry[] {
    const total = count === "auto" ? 2 : Number(count);
    const context = instructions.trim() ? `。用户说明：${instructions.trim()}` : "";
    return Array.from({ length: total }, (_, index) => ({
        name: index === 0 ? "背景层" : index === 1 ? "前景主体" : `前景分项 ${index}`,
        background: index === 0 ? ("opaque" as const) : ("transparent" as const),
        prompt:
            (index === 0
                ? "移除全部前景主体及前景分项，补全完整背景场景"
                : total === 2
                  ? "仅保留前景主体，其余背景区域完全透明"
                  : `将前景按从左到右、从上到下的空间顺序划分为 ${total - 1} 个互不重叠的对象组；仅保留第 ${index} 组，其余主体和背景完全透明，不重复其他组对象`) +
            "，保持原图画布尺寸与对象位置" +
            context,
    }));
}

/** Arrays are stored in paint order: background first, foreground last. */
export function moveLayer<T extends { id: string }>(layers: T[], id: string, direction: "up" | "down"): T[] {
    const index = layers.findIndex((layer) => layer.id === id);
    const target = index + (direction === "up" ? 1 : -1);
    if (index < 0 || target < 0 || target >= layers.length) return layers;
    const next = [...layers];
    [next[index], next[target]] = [next[target]!, next[index]!];
    return next;
}

export function resetLayerPositions<T extends { x: number; y: number }>(layers: T[]): T[] {
    return layers.map((layer) => ({ ...layer, x: 0, y: 0 }));
}

export function layerPaintOrder<T extends { deleted?: boolean; visible: boolean; opacity: number }>(layers: T[]) {
    return layers.filter((layer) => !layer.deleted && layer.visible && layer.opacity > 0);
}

export function assertLayersPixelBudget(width: number, height: number, count: number) {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > MAX_LAYER_PIXELS) throw new Error("原图超过单层 1600 万像素处理上限");
    if (!Number.isSafeInteger(count) || count < 2 || count > 32) throw new Error("请选择 2–32 张独立图层");
    if (width * height * count > MAX_GROUP_PIXELS) throw new Error("预估图层总像素超过 6400 万像素，请减少图层数或先缩小原图");
}

/** Validation never replaces the current project with an invalid collage. */
export function validateLayersCandidate(infos: LayerRasterInfo[], source: Pick<LayersSource, "width" | "height">) {
    const order = validateLayerRasters(infos);
    if (infos.some((info) => info.width !== source.width || info.height !== source.height)) throw new Error("结果尺寸与原图不一致，请切换支持保持原图尺寸的模型重试");
    if (order.slice(1).some((index) => !hasUsableLayerTransparency(infos[index]!))) throw new Error("前景缺少真实透明通道；保留原图和已有图层，请切换专用分层模型重试");
    return order;
}

export function parseLayersPlan(text: string, count: LayersSettings["count"]): LayersPlanEntry[] {
    const raw = text
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new Error("图层规划未返回有效 JSON，未继续提交图片任务，请调整说明后重试");
    }
    const entries = parsed && typeof parsed === "object" && "layers" in parsed ? (parsed as { layers: unknown }).layers : null;
    if (!Array.isArray(entries) || entries.length < 2 || entries.length > 8) throw new Error("实验性图层规划必须包含 2–8 层");
    if (count !== "auto" && entries.length !== Number(count)) throw new Error("图层规划数量与所选数量不一致，未继续生成");
    return entries.map((value: unknown, index) => {
        if (!value || typeof value !== "object") throw new Error("图层规划缺少图层信息");
        const item = value as Record<string, unknown>;
        if (typeof item.name !== "string" || !item.name.trim() || item.name.length > 80) throw new Error("图层规划名称无效");
        return { name: item.name.trim(), ...parseImageLayerGeneration({ prompt: item.prompt, background: item.background }, index) };
    });
}

/** UI names stay outside the strict per-image generation protocol. */
export function experimentalLayersRequest(config: AiConfig, model: string, layer: LayersPlanEntry, index: number, total: number, source: Pick<LayersSource, "width" | "height">) {
    const settings = imageLayerGenerationConfig({ ...config, model, imageModel: model }, { prompt: layer.prompt, background: layer.background }, index);
    return {
        mode: "image" as const,
        model,
        prompt: experimentalLayerPrompt(layer),
        configOverrides: { count: settings.count, transparentBackground: settings.transparentBackground, size: `${source.width}x${source.height}` },
        metadata: { ...imageLayerProviderMetadata(settings, index), edit: "experimental-layer-extraction", experimental: true, layerIndex: index, layerCount: total },
    };
}

export function buildLayersHandoff(project: LayersProject, projectId?: string): DesignHandoffItem {
    return {
        kind: "layers",
        name: project.source.name,
        width: project.source.width,
        height: project.source.height,
        layers: project.layers
            .filter((layer) => !layer.deleted)
            .map((layer, zIndex) => ({
                id: layer.id,
                name: layer.name,
                storageKey: layer.storageKey,
                width: layer.width,
                height: layer.height,
                metadata: { x: layer.x, y: layer.y, opacity: layer.opacity, visible: layer.visible, zIndex },
            })),
        metadata: { subModule: "layers", projectId, canvasWidth: project.source.width, canvasHeight: project.source.height, order: "bottom-to-top" },
    };
}

export function layersManifest(project: LayersProject) {
    return {
        version: 1,
        width: project.source.width,
        height: project.source.height,
        order: "bottom-to-top",
        source: project.source,
        layers: project.layers.filter((layer) => !layer.deleted).map((layer, index) => ({ ...layer, file: `${String(index + 1).padStart(2, "0")}_layer.png`, zIndex: index })),
    };
}

export function createLayersSaveInput(project: LayersProject, title: string): SaveDesignDocumentInput {
    const doc: DesignDocument = {
        schemaVersion: DESIGN_SCHEMA_VERSION,
        title,
        preset: "layers",
        pages: [{ id: project.source.id, name: "分层合成", width: project.source.width, height: project.source.height, background: "transparent", elements: [] }],
        metadata: { subModule: "layers", layersProject: project },
    };
    return { title, description: "图片分层项目", coverUrl: "", pageCount: 1, doc };
}

export function readLayersProject(doc: DesignDocument): LayersProject {
    if (doc.metadata?.subModule !== "layers") throw new Error("该记录不是图片分层项目");
    const value = doc.metadata.layersProject;
    if (!isRecord(value) || value.version !== 1 || !isRecord(value.source) || !Array.isArray(value.layers) || !isRecord(value.settings)) throw new Error("分层项目内容不完整，无法恢复");
    const { source, settings, layers } = value;
    if (
        !isResourceKey(source.storageKey) ||
        typeof source.name !== "string" ||
        !source.name.trim() ||
        typeof source.id !== "string" ||
        !source.id ||
        typeof source.bytes !== "number" ||
        !Number.isFinite(source.bytes) ||
        source.bytes < 0 ||
        typeof source.width !== "number" ||
        typeof source.height !== "number" ||
        typeof source.type !== "string" ||
        !["image/png", "image/jpeg", "image/webp"].includes(source.type)
    )
        throw new Error("分层原图资源无效");
    assertLayersPixelBudget(source.width, source.height, Math.max(2, layers.length));
    if (
        typeof settings.count !== "string" ||
        !["auto", "2", "3", "4", "5", "6", "8"].includes(settings.count) ||
        typeof settings.model !== "string" ||
        typeof settings.experimental !== "boolean" ||
        typeof settings.instructions !== "string" ||
        settings.instructions.length > 3200
    )
        throw new Error("分层参数无效");
    const ids = new Set<string>();
    const entries = layers.map((layer: unknown): LayersEntry => {
        if (
            !isRecord(layer) ||
            typeof layer.id !== "string" ||
            !layer.id ||
            ids.has(layer.id) ||
            typeof layer.name !== "string" ||
            !layer.name.trim() ||
            !isResourceKey(layer.storageKey) ||
            layer.width !== source.width ||
            layer.height !== source.height ||
            typeof layer.visible !== "boolean" ||
            typeof layer.opacity !== "number" ||
            !Number.isFinite(layer.opacity) ||
            layer.opacity < 0 ||
            layer.opacity > 1 ||
            typeof layer.x !== "number" ||
            !Number.isFinite(layer.x) ||
            typeof layer.y !== "number" ||
            !Number.isFinite(layer.y) ||
            (layer.deleted !== undefined && typeof layer.deleted !== "boolean")
        )
            throw new Error("分层布局数据无效，未加载不完整项目");
        ids.add(layer.id);
        return {
            id: layer.id,
            name: layer.name,
            storageKey: layer.storageKey,
            width: source.width as number,
            height: source.height as number,
            visible: layer.visible,
            opacity: layer.opacity,
            x: layer.x,
            y: layer.y,
            ...(layer.deleted ? { deleted: true } : {}),
        };
    });
    return {
        version: 1,
        source: { id: source.id, name: source.name, storageKey: source.storageKey, width: source.width, height: source.height, bytes: source.bytes, type: source.type },
        settings: { model: settings.model, experimental: settings.experimental, count: settings.count as LayersSettings["count"], instructions: settings.instructions },
        layers: entries,
    };
}

function isResourceKey(value: unknown): value is string {
    return typeof value === "string" && /^resource:[^\s]+$/.test(value);
}
function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function safeLayersName(name: string) {
    return (
        name
            .replace(/\.[^.]+$/, "")
            .replace(/[\\/:*?"<>|]/g, "_")
            .trim() || "图片分层"
    );
}
