import { MAX_LAYER_PIXELS } from "@/lib/canvas/canvas-image-layers";
import { createDesignDocument } from "@/lib/design/document";
import type { DesignDocument } from "@/lib/design/contracts";
import type { SaveDesignDocumentInput } from "@/services/api/design";
import { modelCapabilityConfigFor } from "@/lib/model-capabilities";
import { imageParameterRequest, projectImageParameters } from "@/lib/image-parameters";
import type { AiConfig } from "@/stores/use-config-store";

export function enhanceImageConfig(config: AiConfig, model: string, target: { width: number; height: number }) {
    const declared = modelCapabilityConfigFor(config, model).image!;
    const profile = declared.parameters ? projectImageParameters(declared, declared.parameters) : declared;
    const longEdge = Math.max(target.width, target.height);
    const ratio = target.width / target.height;
    const ranked = profile.size.values
        .flatMap((value) => {
            const match = /^(\d+(?:\.\d+)?)([x:])(\d+(?:\.\d+)?)$/i.exec(value);
            if (!match) return [];
            const w = Number(match[1]),
                h = Number(match[3]);
            if (w <= 0 || h <= 0) return [];
            return [{ value, score: Math.abs(Math.log(w / h / ratio)) * 100 + (match[2]!.toLowerCase() === "x" ? Math.abs(Math.log(Math.max(w, h) / longEdge)) : 0) }];
        })
        .sort((a, b) => a.score - b.score);
    const size = profile.size.parameter === "none" ? "" : ranked[0]?.value || (profile.size.values.includes("auto") ? "auto" : profile.size.default);
    const desired = longEdge >= 4096 ? 4 : longEdge >= 2048 ? 2 : 1;
    const resolution = profile.resolution.supported
        ? profile.resolution.values
              .flatMap((value) => {
                  const match = /^([124])k$/i.exec(value);
                  return match ? [{ value, distance: Math.abs(Math.log(Number(match[1]) / desired)) }] : [];
              })
              .sort((a, b) => a.distance - b.distance)[0]?.value || profile.resolution.default
        : "";
    const overrides = { count: "1", size, imageResolution: resolution };
    return { ...overrides, ...(profile.parameters ? { imageParameters: JSON.stringify(imageParameterRequest(profile, { ...config, ...overrides })) } : {}) };
}

export type EnhanceKind = "image" | "video";
export type EnhancePreset = "1.5x" | "2x" | "4x" | "2K" | "4K";
export type EnhanceFormat = "png" | "webp" | "jpeg";
export type EnhanceStrength = "faithful" | "balanced" | "detail";
export type EnhanceCompareMode = "split" | "side" | "result";
export type EnhanceView = { zoom: number; x: number; y: number };
export type EnhanceSettings = {
    engine: "ai" | "local";
    model: string;
    preset: EnhancePreset;
    strength: EnhanceStrength;
    denoise: boolean;
    faceRestore: boolean;
    format: EnhanceFormat;
    videoResolution: string;
    fps?: number;
    customWidth?: number;
    customHeight?: number;
    lockAspect?: boolean;
};

export const ENHANCE_PRESETS: EnhancePreset[] = ["1.5x", "2x", "4x", "2K", "4K"];
export const LOCAL_ENHANCE_LABEL = "本机插值（未调用 AI）";
export const DEFAULT_ENHANCE_SETTINGS: EnhanceSettings = {
    engine: "ai",
    model: "",
    preset: "2x",
    strength: "faithful",
    denoise: true,
    faceRestore: false,
    format: "png",
    videoResolution: "",
};

export type EnhanceMediaInfo = {
    kind: EnhanceKind;
    name: string;
    mimeType: string;
    width: number;
    height: number;
    bytes: number;
    durationMs?: number;
    fps?: number;
};

export function enhanceTargetSize(width: number, height: number, preset: EnhancePreset, custom?: { width?: number; height?: number }) {
    if (custom?.width && custom.width > 0 && custom?.height && custom.height > 0) return { width: Math.round(custom.width), height: Math.round(custom.height) };
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return { width: 0, height: 0 };
    const scale = preset === "2K" || preset === "4K" ? (preset === "2K" ? 2048 : 4096) / Math.max(width, height) : Number.parseFloat(preset);
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Video processing protocols express their resolution as a short-edge band. */
export function enhanceVideoTargetSize(width: number, height: number, shortEdge: number) {
    if (width <= 0 || height <= 0 || shortEdge <= 0) return { width: 0, height: 0 };
    const scale = shortEdge / Math.min(width, height);
    return { width: Math.max(2, Math.round((width * scale) / 2) * 2), height: Math.max(2, Math.round((height * scale) / 2) * 2) };
}

export function validateEnhanceSource(media: EnhanceMediaInfo): string[] {
    const errors: string[] = [];
    const finiteDimensions = Number.isFinite(media.width) && Number.isFinite(media.height) && media.width > 0 && media.height > 0;
    if (!finiteDimensions) errors.push("无法读取素材的真实尺寸，请重新导入");
    if (!Number.isFinite(media.bytes) || media.bytes <= 0) errors.push("素材内容为空");
    if (media.kind === "image") {
        if (!["image/jpeg", "image/png", "image/webp"].includes(media.mimeType)) errors.push("图片仅支持 JPG、PNG、WebP");
        if (media.bytes > 20 * 1024 * 1024) errors.push("图片不能超过 20 MiB");
        if (finiteDimensions && (Math.min(media.width, media.height) < 128 || Math.max(media.width, media.height) > 4096)) errors.push("图片每边必须在 128–4096 px 之间");
    } else {
        if (!["video/mp4", "video/webm"].includes(media.mimeType)) errors.push("视频仅支持 MP4、WebM");
        if (media.bytes > 128 * 1024 * 1024) errors.push("视频不能超过 128 MiB");
        if (!Number.isFinite(media.durationMs) || !media.durationMs || media.durationMs <= 0) errors.push("无法读取视频时长");
        else if (media.durationMs > 60_000) errors.push("视频不能超过 60 秒");
        if (finiteDimensions && (Math.max(media.width, media.height) > 4096 || Math.min(media.width, media.height) > 2160)) errors.push("源视频分辨率不能超过 4K");
        if (media.fps !== undefined && (!Number.isFinite(media.fps) || media.fps < 1 || media.fps > 60)) errors.push("视频帧率必须在 1–60 fps 之间");
    }
    return errors;
}

export function validateEnhanceTarget(target: { width: number; height: number }, local: boolean): string {
    if (!Number.isSafeInteger(target.width) || !Number.isSafeInteger(target.height) || target.width <= 0 || target.height <= 0) return "请先导入素材并选择目标尺寸";
    if (local && target.width * target.height > MAX_LAYER_PIXELS) return "本机插值输出不能超过 1600 万像素，请降低倍率";
    return "";
}

/** Keep each intermediate raster within the same pixel budget as the output. */
export function enhanceScaleSteps(source: { width: number; height: number }, target: { width: number; height: number }) {
    const error = validateEnhanceTarget(target, true);
    if (error) throw new Error(error);
    if (source.width <= 0 || source.height <= 0) throw new Error("原图尺寸无效");
    const steps: Array<{ width: number; height: number }> = [];
    let { width, height } = source;
    while (width !== target.width || height !== target.height) {
        width = width < target.width ? Math.min(target.width, width * 2) : Math.max(target.width, Math.ceil(width / 2));
        height = height < target.height ? Math.min(target.height, height * 2) : Math.max(target.height, Math.ceil(height / 2));
        steps.push({ width, height });
    }
    return steps.length ? steps : [target];
}

export function fitEnhanceView(width: number, height: number, viewportWidth: number, viewportHeight: number): EnhanceView {
    return { zoom: Math.max(0.01, Math.min(1, (viewportWidth - 32) / width, (viewportHeight - 32) / height)), x: 0, y: 0 };
}

export function zoomEnhanceView(view: EnhanceView, zoom: number): EnhanceView {
    const nextZoom = Math.max(0.01, Math.min(4, zoom));
    const ratio = nextZoom / view.zoom;
    return { zoom: nextZoom, x: view.x * ratio, y: view.y * ratio };
}

export function panEnhanceView(view: EnhanceView, dx: number, dy: number): EnhanceView {
    return { ...view, x: view.x + dx, y: view.y + dy };
}

export function enhanceComparisonLayout(mode: EnhanceCompareMode, split: number, originalHeld: boolean) {
    return {
        mode: originalHeld ? ("original" as const) : mode,
        split: Math.max(0, Math.min(100, split)),
        beforeClip: `inset(0 ${100 - Math.max(0, Math.min(100, split))}% 0 0)`,
    };
}

export function enhancePrompt(settings: EnhanceSettings, target: { width: number; height: number }) {
    const strength = { faithful: "轻度保真增强，不添加源图中不存在的细节", balanced: "均衡重建细节，保持真实纹理", detail: "修复模糊细节，保持结构和主体身份一致" }[settings.strength];
    return [
        `对参考${settings.engine === "local" ? "图片" : "素材"}进行高保真画质增强，目标尺寸 ${target.width} × ${target.height}。`,
        "保持原始构图、比例、文字、颜色、人物身份与内容，不裁切、不重新设计。",
        strength,
        settings.denoise ? "抑制噪点、压缩伪影与过度锐化白边。" : "保留原有自然颗粒。",
        settings.faceRestore ? "谨慎修复面部细节，保持五官、肤质与身份。" : "不更改人脸形状和面部特征。",
    ].join(" ");
}

export type StoredEnhanceMedia = EnhanceMediaInfo & { storageKey: string };
export type EnhanceProject = {
    version: 1;
    source: StoredEnhanceMedia;
    result: StoredEnhanceMedia;
    settings: EnhanceSettings;
    method: "ai" | "local";
    completedAt: string;
};

export function storedEnhanceMedia(media: EnhanceMediaInfo & { storageKey?: string }): StoredEnhanceMedia {
    if (!media.storageKey?.startsWith("resource:") || !media.storageKey.slice(9).trim()) throw new Error("素材尚未上传，不能保存增强记录");
    return {
        kind: media.kind,
        name: media.name,
        mimeType: media.mimeType,
        storageKey: media.storageKey,
        width: media.width,
        height: media.height,
        bytes: media.bytes,
        ...(media.durationMs !== undefined ? { durationMs: media.durationMs } : {}),
        ...(media.fps !== undefined ? { fps: media.fps } : {}),
    };
}

export function enhanceDocumentInput(project: EnhanceProject): SaveDesignDocumentInput {
    const title = `${project.source.name.replace(/\.[^.]+$/, "")} · 高清增强`;
    const doc = createDesignDocument(title);
    doc.pages[0] = { ...doc.pages[0]!, width: project.result.width, height: project.result.height, background: "transparent", elements: [] };
    // Pick fields explicitly: transient Blob URLs, Files and base64 never enter project JSON.
    doc.metadata = {
        subModule: "enhance",
        enhanceProject: {
            version: 1,
            source: storedEnhanceMedia(project.source),
            result: storedEnhanceMedia(project.result),
            settings: {
                engine: project.settings.engine,
                model: project.settings.model,
                preset: project.settings.preset,
                strength: project.settings.strength,
                denoise: project.settings.denoise,
                faceRestore: project.settings.faceRestore,
                format: project.settings.format,
                videoResolution: project.settings.videoResolution,
                ...(project.settings.fps !== undefined ? { fps: project.settings.fps } : {}),
            },
            method: project.method,
            completedAt: project.completedAt,
        },
    };
    return { title, description: project.method === "local" ? LOCAL_ENHANCE_LABEL : "AI 画质增强", coverUrl: "", pageCount: 1, doc };
}

function record(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function readStoredMedia(value: unknown): StoredEnhanceMedia {
    const item = record(value);
    if (!item || (item.kind !== "image" && item.kind !== "video") || typeof item.name !== "string" || typeof item.mimeType !== "string" || typeof item.storageKey !== "string" || !item.storageKey.startsWith("resource:") || !item.storageKey.slice(9).trim())
        throw new Error("历史记录缺少有效的素材引用");
    if (![item.width, item.height, item.bytes].every((n) => typeof n === "number" && Number.isFinite(n) && n > 0)) throw new Error("历史素材的尺寸或大小无效");
    return storedEnhanceMedia({
        kind: item.kind,
        name: item.name,
        mimeType: item.mimeType,
        storageKey: item.storageKey,
        width: item.width as number,
        height: item.height as number,
        bytes: item.bytes as number,
        ...(typeof item.durationMs === "number" ? { durationMs: item.durationMs } : {}),
        ...(typeof item.fps === "number" ? { fps: item.fps } : {}),
    });
}

export function readEnhanceProject(doc: DesignDocument): EnhanceProject {
    const project = record(doc.metadata?.enhanceProject);
    const settings = record(project?.settings);
    if (doc.metadata?.subModule !== "enhance" || project?.version !== 1 || !settings) throw new Error("这不是可读取的增强记录");
    if (
        (project.method !== "ai" && project.method !== "local") ||
        typeof project.completedAt !== "string" ||
        (settings.engine !== "ai" && settings.engine !== "local") ||
        typeof settings.model !== "string" ||
        !ENHANCE_PRESETS.includes(settings.preset as EnhancePreset) ||
        !["faithful", "balanced", "detail"].includes(String(settings.strength)) ||
        typeof settings.denoise !== "boolean" ||
        typeof settings.faceRestore !== "boolean" ||
        !["png", "webp", "jpeg"].includes(String(settings.format)) ||
        typeof settings.videoResolution !== "string"
    )
        throw new Error("历史记录的增强参数不完整");
    if (settings.fps !== undefined && (typeof settings.fps !== "number" || !Number.isFinite(settings.fps) || settings.fps < 1 || settings.fps > 60)) throw new Error("历史记录的输出帧率无效");
    const source = readStoredMedia(project.source),
        result = readStoredMedia(project.result);
    if (source.kind !== result.kind) throw new Error("历史记录的源素材与结果类型不一致");
    return { version: 1, source, result, method: project.method, completedAt: project.completedAt, settings: settings as EnhanceSettings };
}

export function enhanceFileExtension(format: EnhanceFormat) {
    return format === "jpeg" ? "jpg" : format;
}
export function enhanceBytes(bytes: number) {
    return `${(bytes / 1024 / 1024).toFixed(bytes < 1024 * 1024 ? 2 : 1)} MiB`;
}
