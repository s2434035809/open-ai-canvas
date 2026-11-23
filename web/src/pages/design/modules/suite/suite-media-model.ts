import type { SuiteMediaKind } from "./suite-catalog";

export type SuiteMedia = { kind: SuiteMediaKind; name: string; storageKey: string; width?: number; height?: number; bytes?: number; mimeType?: string; durationMs?: number };

export function readSuiteMedia(value: unknown): SuiteMedia {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("素材引用格式错误。");
    const input = value as Record<string, unknown>;
    if (!["image", "video", "audio"].includes(String(input.kind)) || typeof input.name !== "string" || !input.name.trim() || typeof input.storageKey !== "string" || !/^resource:[a-z\d_-]{1,128}$/i.test(input.storageKey))
        throw new Error("素材缺少有效的账号资源引用。");
    const numbers: Record<string, number> = {};
    for (const key of ["width", "height", "bytes", "durationMs"]) {
        if (input[key] === undefined) continue;
        if (typeof input[key] !== "number" || !Number.isFinite(input[key]) || input[key] < 0) throw new Error("素材尺寸或时长无效。");
        numbers[key] = input[key];
    }
    return { kind: input.kind as SuiteMediaKind, name: input.name, storageKey: input.storageKey, ...numbers, ...(typeof input.mimeType === "string" ? { mimeType: input.mimeType } : {}) };
}
