import { getResourceBlob, resourceFileUrl, resourceIdFromStorageKey, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import type { BackendGenerationResult } from "@/services/api/generation-task";
import { useAssetStore } from "@/stores/use-asset-store";
import { saveRemoteAssetsNow } from "@/services/user-data-sync";
import { creativeResultBlob } from "../../shared/media";
import type { AudioClip } from "./audio-model";

export function audioClipUrl(clip: AudioClip) {
    const resourceId = resourceIdFromStorageKey(clip.storageKey);
    return resourceId ? resourceFileUrl(resourceId) : clip.url || "";
}
export async function audioClipBlob(clip: AudioClip, signal?: AbortSignal) {
    const blob = await getResourceBlob(clip.storageKey, { signal });
    if (!blob) throw new Error("音频资源已不可用，请重新上传或生成。");
    return blob;
}
export async function inspectAudioBlob(blob: Blob) {
    if (typeof OfflineAudioContext === "undefined") throw new Error("当前浏览器不支持音频解码。");
    const context = new OfflineAudioContext(1, 1, 44100);
    let buffer: AudioBuffer;
    try {
        buffer = await context.decodeAudioData(await blob.arrayBuffer());
    } catch {
        throw new Error("音频无法解码，请使用带文件头的 WAV、MP3、OGG 或 M4A。");
    }
    const data = buffer.getChannelData(0);
    const waveform = Array.from({ length: 64 }, (_, index) => {
        const start = Math.floor((index / 64) * data.length),
            end = Math.floor(((index + 1) / 64) * data.length);
        let peak = 0;
        for (let cursor = start; cursor < end; cursor++) peak = Math.max(peak, Math.abs(data[cursor]));
        return peak;
    });
    return { durationMs: Math.round(buffer.duration * 1000), waveform };
}
export async function uploadAudioClip(blob: Blob, name: string, durationMs?: number, signal?: AbortSignal): Promise<AudioClip> {
    const duration = durationMs ?? (await inspectAudioBlob(blob)).durationMs;
    const resource = await uploadResourceFile(blob, "audio", { fileName: name, durationMs: duration, signal });
    signal?.throwIfAborted();
    return { id: resource.id, name, storageKey: resourceStorageKey(resource.id), durationMs: duration, bytes: blob.size, mimeType: blob.type || "audio/mpeg" };
}
export async function generatedAudioClip(result: BackendGenerationResult, name: string, signal?: AbortSignal) {
    const audio = result.audio || result.audios?.[0];
    if (!audio) throw new Error("系统任务没有返回音频，请在任务中心查看失败原因。");
    const blob = await creativeResultBlob(audio, signal);
    const extension = audio.format?.split("_")[0] || (blob.type.includes("wav") ? "wav" : "mp3");
    if (!audio.storageKey || !resourceIdFromStorageKey(audio.storageKey)) return uploadAudioClip(blob, `${name}.${extension}`, audio.durationMs, signal);
    const durationMs = audio.durationMs || (await inspectAudioBlob(blob)).durationMs;
    return { id: resourceIdFromStorageKey(audio.storageKey), name: `${name}.${extension}`, storageKey: audio.storageKey, durationMs, bytes: blob.size, mimeType: audio.mimeType || blob.type || "audio/mpeg" } satisfies AudioClip;
}
export async function saveAudioAsset(clip: AudioClip) {
    if (!resourceIdFromStorageKey(clip.storageKey)) throw new Error("音频尚未保存为账号资源。");
    const asset = await useAssetStore.getState().addGenerationAsset(`design-audio:${clip.storageKey}`, {
        kind: "audio",
        title: clip.name,
        coverUrl: "",
        source: "design-studio",
        tags: ["设计工作台", "音频工坊"],
        status: "draft",
        data: { url: audioClipUrl(clip), storageKey: clip.storageKey, durationMs: clip.durationMs, bytes: clip.bytes, mimeType: clip.mimeType },
        metadata: { pluginId: "design-studio", subModule: "audio" },
    });
    await saveRemoteAssetsNow();
    return asset;
}

export function audioError(cause: unknown) {
    return cause instanceof Error ? cause.message : "操作失败，请重试。";
}
export function audioTime(durationMs: number) {
    const seconds = Math.floor(durationMs / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
