import type { DesignDocument } from "@/lib/design/contracts";
import { createDesignPage, createImageElement } from "@/lib/design/document";
import { MAX_LAYER_PIXELS } from "@/lib/canvas/canvas-image-layers";
import { resourceFileUrl, resourceIdFromStorageKey } from "@/services/api/resources";
import type { SaveDesignDocumentInput } from "@/services/api/design";
import type { GenerationTask } from "@/services/api/task-center";
import type { DesignHandoffItem } from "@/pages/design/shared/use-design-handoff-store";

export type ArtComment = { id: string; pageId: string; x: number; y: number; text: string; createdAt: string };
export type ArtDoodle = { id: string; pageId: string; points: Array<{ x: number; y: number }>; color: string; width: number };
export type ArtAlignmentGuides = { vertical: number[]; horizontal: number[] };

export type ArtGenerationDraft = { mode: "image" | "video"; prompt: string; model: string };

export type ArtAssistantLogEntry = { id?: string; role: "user" | "assistant" | "reasoning" | "tool"; text: string };

export function artboardFitZoom(stage: { width: number; height: number }, page: { width: number; height: number }) {
    const inset = 48 * 2;
    return Math.max(0.35, Math.min(0.85, (stage.width - inset) / page.width, (stage.height - inset) / page.height));
}

export function applyArtDefaultStyle(prompt: string, defaultStyle: string) {
    const style = defaultStyle.trim();
    const content = prompt.trim();
    if (!style) return content;
    if (!content) return `风格要求：${style}`;
    return `风格要求：${style}\n\n${content}`;
}

function hasHandoffSource(item: { dataUrl?: string; url?: string; storageKey?: string }) {
    return Boolean(item.dataUrl || item.url || item.storageKey);
}

/** Keep unsupported or incomplete items queued rather than consuming them as if inserted. */
export function partitionArtHandoffItems(items: DesignHandoffItem[]) {
    const canInsert = (item: DesignHandoffItem) => {
        if (item.kind === "audio") return false;
        if (item.kind === "layers") {
            const layers = item.layers || (Array.isArray(item.metadata?.layers) ? (item.metadata.layers as NonNullable<typeof item.layers>) : []);
            return layers.length > 0 && layers.every(hasHandoffSource);
        }
        return hasHandoffSource(item) || Boolean(item.file);
    };
    return {
        insertable: items.filter(canInsert),
        deferred: items.filter((item) => !canInsert(item)),
    };
}

/** Parse the entire group before committing, so a broken layer can never leave a partially inserted page. */
export function artPageFromLayersHandoff(item: DesignHandoffItem) {
    if (item.kind !== "layers") throw new Error("请选择多图层素材");
    const layers = item.layers || (Array.isArray(item.metadata?.layers) ? (item.metadata.layers as NonNullable<typeof item.layers>) : []);
    if (!layers.length) throw new Error("分层素材没有可插入的图层");
    const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
    const width = item.width ?? item.metadata?.canvasWidth ?? Math.max(...layers.map((layer) => layer.width || 0));
    const height = item.height ?? item.metadata?.canvasHeight ?? Math.max(...layers.map((layer) => layer.height || 0));
    if (!positive(width) || !positive(height) || width * height > MAX_LAYER_PIXELS) throw new Error("分层画板尺寸缺失或超出处理上限");
    const elements = layers.map((layer, index) => {
        const assetId = resourceIdFromStorageKey(layer.storageKey) || "";
        const src = (assetId ? resourceFileUrl(assetId) : "") || layer.url || layer.dataUrl;
        if (!src || !positive(layer.width) || !positive(layer.height)) throw new Error(`图层 ${index + 1} 的资源或尺寸不完整`);
        const { x = 0, y = 0, opacity = 1, visible = true } = layer.metadata || {};
        if (typeof x !== "number" || !Number.isFinite(x) || typeof y !== "number" || !Number.isFinite(y) || typeof opacity !== "number" || !Number.isFinite(opacity) || opacity < 0 || opacity > 1 || typeof visible !== "boolean")
            throw new Error(`图层 ${index + 1} 的位置或透明度无效`);
        return {
            ...createImageElement({ src, assetId, x, y, width: layer.width, height: layer.height, naturalWidth: layer.width, naturalHeight: layer.height, zIndex: index + 1 }),
            name: layer.name || `图层 ${index + 1}`,
            fit: "fill" as const,
            opacity,
            hidden: !visible,
        };
    });
    return createDesignPage({ name: item.name || "图片分层", width, height, background: "transparent", elements });
}

export function availableArtGenerationModel(models: string[], preferred: string, configured: string) {
    return [preferred, configured, models[0]].find((candidate): candidate is string => Boolean(candidate && models.includes(candidate))) || "";
}

/**
 * 原地合并一轮 Agent 事件，保证同一轮的同类气泡只有一个。
 *
 * 流式 delta 与全量快照会反复推送同一段内容，直接追加会让气泡重复爆炸；
 * 按 `turnId` 拼出的稳定 id 做原地更新，新文本覆盖旧文本，工具步骤保留最新状态。
 */
export function applyArtAssistantEvent(items: ArtAssistantLogEntry[], turnId: string, event: { kind: "assistant" | "reasoning" | "tool"; text?: string; toolName?: string; status?: string }): ArtAssistantLogEntry[] {
    const id = event.kind === "tool" ? `${turnId}:tool:${event.toolName || "step"}` : `${turnId}:${event.kind}`;
    const text = event.kind === "tool" ? `${event.toolName || "step"} · ${event.status || "completed"}` : event.text || "";
    if (!text) return items;
    const index = items.findIndex((item) => item.id === id);
    if (index === -1) return [...items, { id, role: event.kind, text }];
    const next = items.slice();
    next[index] = { ...next[index], id, role: event.kind, text };
    return next;
}

/** Rebuild only the task details that are actually available; old references and parameters are not persisted here. */
export function artGenerationDraftFromTask(task: Pick<GenerationTask, "type" | "previewKind" | "prompt" | "model">, models: { image: string[]; video: string[] }, configuredModels: { image: string; video: string }): ArtGenerationDraft {
    const mode = task.previewKind === "video" || task.type === "canvas_video" ? "video" : "image";
    const model = availableArtGenerationModel(models[mode], task.model || "", configuredModels[mode]);
    return { mode, prompt: task.prompt, model };
}

/** Snap an element to nearby canvas/element edges and centers in document coordinates. */
export function snapArtElementPosition(
    input: { x: number; y: number; width: number; height: number; pageWidth: number; pageHeight: number; elementId: string },
    elements: Array<{ id: string; x: number; y: number; width: number; height: number; hidden?: boolean }>,
    threshold = 8,
): { x: number; y: number; guides: ArtAlignmentGuides } {
    const verticalTargets = [0, input.pageWidth / 2, input.pageWidth];
    const horizontalTargets = [0, input.pageHeight / 2, input.pageHeight];
    for (const element of elements) {
        if (element.id === input.elementId || element.hidden) continue;
        verticalTargets.push(element.x, element.x + element.width / 2, element.x + element.width);
        horizontalTargets.push(element.y, element.y + element.height / 2, element.y + element.height);
    }

    const snapAxis = (start: number, size: number, targets: number[]) => {
        let best: { delta: number; guide: number } | undefined;
        for (const offset of [0, size / 2, size]) {
            const point = start + offset;
            for (const target of targets) {
                const delta = target - point;
                if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, guide: target };
            }
        }
        return best;
    };

    const horizontal = snapAxis(input.x, input.width, verticalTargets);
    const vertical = snapAxis(input.y, input.height, horizontalTargets);
    return {
        x: Math.round(input.x + (horizontal?.delta || 0)),
        y: Math.round(input.y + (vertical?.delta || 0)),
        guides: {
            vertical: horizontal ? [horizontal.guide] : [],
            horizontal: vertical ? [vertical.guide] : [],
        },
    };
}

/** Convert a pointer position into the selected artboard's unscaled document space. */
export function artboardPointFromClient(point: { x: number; y: number }, rect: { left: number; top: number }, zoom: number) {
    const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    return { x: (point.x - rect.left) / scale, y: (point.y - rect.top) / scale };
}

export const ART_DESCRIPTION = "design-studio:art";
export type ArtExportFormat = "png" | "jpeg" | "webp";

export function artExportExtension(format: ArtExportFormat): "png" | "jpg" | "webp" {
    return format === "jpeg" ? "jpg" : format;
}

export function safeArtExportName(name: string) {
    const safeName = name
        .trim()
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
        .replace(/\s+/g, " ");
    return safeName || "设计稿";
}

export function extractArtDocumentCoverUrl(document: DesignDocument): string {
    for (const page of document.pages || []) {
        for (const el of page.elements || []) {
            if (el.kind !== "image" || (el as { hidden?: boolean }).hidden) continue;
            const assetKey = typeof el.assetId === "string" ? el.assetId.trim() : "";
            if (assetKey) {
                const rid = resourceIdFromStorageKey(assetKey) || (/^[a-zA-Z0-9_-]{8,}$/.test(assetKey) ? assetKey : "");
                if (rid) return resourceFileUrl(rid);
            }
            const src = typeof el.src === "string" ? el.src.trim() : "";
            if (!src) continue;
            const srcKey = resourceIdFromStorageKey(src);
            if (srcKey) return resourceFileUrl(srcKey);
            if (src.length <= 950) return src;
        }
    }
    return "";
}

export function createArtSaveInput(document: DesignDocument, comments: ArtComment[], doodles: ArtDoodle[]): SaveDesignDocumentInput {
    const doc = {
        ...document,
        metadata: { ...(document.metadata || {}), subModule: "art", comments, doodles },
    };
    return {
        title: doc.title || "未命名设计稿",
        description: ART_DESCRIPTION,
        coverUrl: extractArtDocumentCoverUrl(doc),
        pageCount: doc.pages.length,
        doc,
    };
}

export function isArtSnapshotCurrent(savedDocument: DesignDocument, savedComments: ArtComment[], savedDoodles: ArtDoodle[], current: { document: DesignDocument | null; comments: ArtComment[]; doodles: ArtDoodle[] }) {
    return current.document === savedDocument && current.comments === savedComments && current.doodles === savedDoodles;
}
