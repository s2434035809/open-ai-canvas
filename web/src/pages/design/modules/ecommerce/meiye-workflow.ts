import { tryOnFunction, type TryOnFunction, type TryOnSlotKey } from "@/pages/ecommerce/tryon/tryon-kinds";
import { buildTryOnJobs, defaultTryOnDraft, missingInput, tryOnUnits, type TryOnDraft } from "@/pages/ecommerce/tryon/tryon-plan";
import { resourceIdFromStorageKey, resolveResourceUrl } from "@/services/api/resources";
import type { ReferenceImage } from "@/types/image";
import type { EcommerceMedia } from "./ecommerce-media";
import type { EcommerceOutput } from "./ecommerce-model";

export type MeiyeOptions = Omit<TryOnDraft, "fn" | "images" | "notes" | "imageModel" | "ratio" | "resolution" | "agent">;
export type MeiyeInput = { slot: TryOnSlotKey; media: EcommerceMedia };
export type MeiyeStoredDraft = { options: MeiyeOptions; slots: TryOnSlotKey[] };

export function defaultMeiyeOptions(): MeiyeOptions {
    const { fn: _fn, images: _images, notes: _notes, imageModel: _model, ratio: _ratio, resolution: _resolution, agent: _agent, ...options } = defaultTryOnDraft();
    return options;
}

export function meiyeDraft(fn: TryOnFunction, options: MeiyeOptions, inputs: MeiyeInput[], notes: string, ratio: string, resolution: string): TryOnDraft {
    return {
        ...options,
        fn,
        notes,
        ratio,
        resolution,
        imageModel: "",
        agent: false,
        images: {
            [fn]: inputs.map(({ slot, media }) => ({ id: media.id, slot, resourceId: media.storageKey ? resourceIdFromStorageKey(media.storageKey)! : media.id, name: media.name, previewUrl: media.dataUrl, width: media.width, height: media.height })),
        },
    };
}

export function meiyeOutputCount(draft: TryOnDraft) {
    return Math.max(draft.count, tryOnUnits(draft));
}

export function buildMeiyeOutputs(draft: TryOnDraft, inputs: MeiyeInput[]): EcommerceOutput[] {
    const missing = missingInput(draft);
    if (missing) throw new Error(missing);
    if (!Number.isInteger(draft.count) || draft.count < 1 || draft.count > 20) throw new Error("每批生成数量必须为 1–20");
    const resources = new Map(
        inputs.map(({ media }) => {
            const id = media.storageKey && resourceIdFromStorageKey(media.storageKey);
            if (!id) throw new Error("请先上传梅野工作流的参考素材");
            return [id, media] as const;
        }),
    );
    const ratio = draft.ratio || tryOnFunction(draft.fn).defaultRatio;
    return buildTryOnJobs(draft).map((job) => {
        const references = job.references.map((reference) => {
            const media = resources.get(reference.resourceId);
            if (!media) throw new Error("工作流参考素材与任务不匹配，请重新选择素材");
            return media;
        });
        let actualRatio = ratio;
        if (ratio === "auto") {
            const { width, height } = job.sizeSource || references[0] || {};
            if (!width || !height) throw new Error("原图缺少有效尺寸，请重新上传");
            actualRatio = `${width}:${height}`;
        }
        return {
            id: crypto.randomUUID(),
            slotId: job.key,
            name: job.title,
            kind: "image" as const,
            status: "queued" as const,
            prompt: job.prompt,
            ratio: actualRatio,
            resolution: draft.resolution,
            sources: references.map((media) => ({ id: media.id, storageKey: media.storageKey!, name: media.name, width: media.width, height: media.height, mimeType: media.type })),
            meiyeJob: { references: references.map((media) => media.storageKey!), anchor: job.anchor, anchorAt: job.anchorAt },
        };
    });
}

export function meiyeReferences(output: EcommerceOutput, inputs: EcommerceMedia[], outputs: EcommerceOutput[]): ReferenceImage[] {
    if (!output.meiyeJob) throw new Error("梅野任务缺少参考素材记录，请重新创建批次");
    const sources = new Map(inputs.map((media) => [media.storageKey, media]));
    const references: ReferenceImage[] = output.meiyeJob.references.map((key) => {
        const source = sources.get(key);
        if (!source) throw new Error("此任务的原始素材已更换，请恢复生成记录后重试");
        return source;
    });
    if (output.meiyeJob.anchor === "follow") {
        const lead = outputs.find((item) => item.meiyeJob?.anchor === "lead");
        if (lead?.status !== "completed" || !lead.storageKey) throw new Error("请先完成首张统一模特图片，再重试后续任务");
        const anchor: ReferenceImage = { id: lead.id, name: "首张统一模特成片", type: lead.mimeType || "image/png", storageKey: lead.storageKey, dataUrl: resolveResourceUrl(lead.storageKey), width: lead.width, height: lead.height };
        if (output.meiyeJob.anchorAt === "last") references.push(anchor);
        else references.unshift(anchor);
    }
    return references;
}

export async function runMeiyeSchedule(outputs: EcommerceOutput[], run: (output: EcommerceOutput) => Promise<void>, signal: AbortSignal) {
    const lead = outputs.find((output) => output.meiyeJob?.anchor === "lead");
    const remaining = outputs.filter((output) => output !== lead);
    if (lead && !signal.aborted) await run(lead);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(3, remaining.length) }, async () => {
            while (next < remaining.length && !signal.aborted) await run(remaining[next++]!);
        }),
    );
}
