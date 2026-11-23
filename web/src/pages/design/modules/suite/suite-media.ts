import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { loadRasterImage } from "@/lib/image-raster";
import { getResourceBlob, resourceFileUrl, resourceIdFromStorageKey, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import type { BackendGenerationResult } from "@/services/api/generation-task";
import { saveRemoteAssetsNow } from "@/services/user-data-sync";
import { useAssetStore } from "@/stores/use-asset-store";
import { creativeResultBlob } from "../../shared/media";
import type { SuiteMediaKind } from "./suite-catalog";
import { readSuiteMedia, type SuiteMedia } from "./suite-media-model";

export { readSuiteMedia, type SuiteMedia } from "./suite-media-model";
export const suiteError = (cause: unknown) => (cause instanceof Error ? cause.message : "操作失败，请重试。");
export const suiteMediaUrl = (media: SuiteMedia) => resourceFileUrl(resourceIdFromStorageKey(media.storageKey));

export async function uploadSuiteMedia(blob: Blob, kind: SuiteMediaKind, name: string, signal?: AbortSignal): Promise<SuiteMedia> {
    if (!blob.size || !blob.type.startsWith(`${kind}/`)) throw new Error(`请选择有效的${kind === "image" ? "图片" : kind === "video" ? "视频" : "音频"}文件。`);
    let width: number | undefined, height: number | undefined;
    if (kind === "image") {
        const url = URL.createObjectURL(blob);
        try {
            const image = await loadRasterImage(url, signal);
            width = image.naturalWidth;
            height = image.naturalHeight;
        } finally {
            URL.revokeObjectURL(url);
        }
    }
    const resource = await uploadResourceFile(blob, kind, { fileName: name, width, height, signal });
    signal?.throwIfAborted();
    return { kind, name, storageKey: resourceStorageKey(resource.id), width, height, mimeType: blob.type, bytes: blob.size };
}

export async function importSuiteAsset(asset: InsertAssetPayload, kind: SuiteMediaKind, signal?: AbortSignal): Promise<SuiteMedia> {
    if (asset.kind !== kind || (asset.kind !== "image" && asset.kind !== "video" && asset.kind !== "audio")) throw new Error("素材类型与当前输入槽不一致。");
    const name = asset.title || "导入素材";
    if (asset.storageKey && resourceIdFromStorageKey(asset.storageKey))
        return readSuiteMedia({ kind, name, storageKey: asset.storageKey, width: "width" in asset ? asset.width : undefined, height: "height" in asset ? asset.height : undefined, bytes: asset.bytes, mimeType: asset.mimeType });
    const url = ("dataUrl" in asset && asset.dataUrl) || asset.url;
    if (!url) throw new Error("此素材没有可读取的文件。");
    const response = await fetch(url, { signal, credentials: "same-origin" });
    if (!response.ok) throw new Error(`素材读取失败（${response.status}）。`);
    return uploadSuiteMedia(await response.blob(), kind, name, signal);
}

export async function suiteGeneratedMedia(result: BackendGenerationResult, name: string, signal?: AbortSignal): Promise<SuiteMedia[]> {
    const items = [
        ...(result.images || []).map((value) => ({ value, kind: "image" as const })),
        ...(result.video ? [{ value: result.video, kind: "video" as const }] : []),
        ...(result.audio ? [{ value: result.audio, kind: "audio" as const }] : (result.audios || []).map((value) => ({ value, kind: "audio" as const }))),
    ];
    if (!items.length) throw new Error("系统任务没有返回可用的图片、视频或音频，请在任务中心检查任务。");
    return Promise.all(
        items.map(async ({ kind, value }, index) => {
            const title = items.length > 1 ? `${name} ${index + 1}` : name;
            if (value.storageKey && resourceIdFromStorageKey(value.storageKey)) return readSuiteMedia({ ...value, name: title, kind });
            return uploadSuiteMedia(await creativeResultBlob(value, signal), kind, title, signal);
        }),
    );
}

export async function saveSuiteAsset(media: SuiteMedia) {
    const url = suiteMediaUrl(media);
    const common = { title: media.name, coverUrl: media.kind === "image" ? url : "", source: "design-studio", tags: ["设计工作台", "创意套件"], status: "draft" as const, metadata: { pluginId: "design-studio", subModule: "suite" } };
    if (media.kind === "image") {
        let width = media.width,
            height = media.height;
        if (!width || !height) {
            const blob = await getResourceBlob(media.storageKey);
            if (!blob) throw new Error("图片资源已不可用。");
            const objectUrl = URL.createObjectURL(blob);
            try {
                const image = await loadRasterImage(objectUrl);
                width = image.naturalWidth;
                height = image.naturalHeight;
            } finally {
                URL.revokeObjectURL(objectUrl);
            }
        }
        await useAssetStore
            .getState()
            .addGenerationAsset(`design-suite:${media.storageKey}`, { ...common, kind: "image", data: { dataUrl: url, storageKey: media.storageKey, width, height, bytes: media.bytes || 0, mimeType: media.mimeType || "image/png" } });
    } else if (media.kind === "video") {
        await useAssetStore.getState().addGenerationAsset(`design-suite:${media.storageKey}`, {
            ...common,
            kind: "video",
            data: { url, storageKey: media.storageKey, width: media.width || 0, height: media.height || 0, durationMs: media.durationMs, bytes: media.bytes || 0, mimeType: media.mimeType || "video/mp4" },
        });
    } else {
        await useAssetStore
            .getState()
            .addGenerationAsset(`design-suite:${media.storageKey}`, { ...common, kind: "audio", data: { url, storageKey: media.storageKey, durationMs: media.durationMs, bytes: media.bytes || 0, mimeType: media.mimeType || "audio/mpeg" } });
    }
    await saveRemoteAssetsNow();
}
