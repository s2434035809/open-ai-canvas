import type { GenerationTask } from "@/services/api/task-center";
import { runningHubFieldKey, type WorkflowScalar } from "../../shared/design-runninghub";
import type { SuiteApp, SuiteInputSlot } from "./suite-catalog";
import { readSuiteMedia, type SuiteMedia } from "./suite-media-model";

export type SuiteRunRecord = { id: string; createdAt: string; prompt: string; outputs: SuiteMedia[] };
export type SuiteRunnerState = { templateId: string; prompt: string; model: string; ratio: string; seconds: number; inputs: Record<string, SuiteMedia>; values: Record<string, WorkflowScalar>; history: SuiteRunRecord[] };
export const newSuiteRunnerState = (id: string): SuiteRunnerState => ({ templateId: id, prompt: "", model: "", ratio: "1:1", seconds: 5, inputs: {}, values: {}, history: [] });

export function readSuiteRunnerState(value: unknown): SuiteRunnerState {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("工作流工程格式错误。");
    const p = value as Record<string, unknown>;
    if (
        typeof p.templateId !== "string" ||
        !p.templateId ||
        typeof p.prompt !== "string" ||
        p.prompt.length > 24_000 ||
        typeof p.model !== "string" ||
        !["1:1", "16:9", "9:16", "3:4", "4:3"].includes(String(p.ratio)) ||
        typeof p.seconds !== "number" ||
        !Number.isFinite(p.seconds) ||
        p.seconds < 1 ||
        p.seconds > 120 ||
        !p.inputs ||
        typeof p.inputs !== "object" ||
        Array.isArray(p.inputs) ||
        !p.values ||
        typeof p.values !== "object" ||
        Array.isArray(p.values) ||
        !Array.isArray(p.history) ||
        p.history.length > 100
    )
        throw new Error("工作流参数不完整或范围无效。");
    const inputs = Object.fromEntries(Object.entries(p.inputs).map(([key, media]) => [key, readSuiteMedia(media)]));
    const values: Record<string, WorkflowScalar> = {};
    for (const [key, v] of Object.entries(p.values)) {
        if (typeof v !== "string" && typeof v !== "boolean" && (typeof v !== "number" || !Number.isFinite(v))) throw new Error("工作流参数仅支持文本、数字和开关。");
        values[key] = v;
    }
    const history = p.history.map((item: unknown): SuiteRunRecord => {
        if (!item || typeof item !== "object") throw new Error("工作流运行记录无效。");
        const r = item as Record<string, unknown>;
        if (typeof r.id !== "string" || typeof r.createdAt !== "string" || !Number.isFinite(Date.parse(r.createdAt)) || typeof r.prompt !== "string" || !Array.isArray(r.outputs) || !r.outputs.length) throw new Error("工作流运行记录无效。");
        return { id: r.id, createdAt: r.createdAt, prompt: r.prompt, outputs: r.outputs.map(readSuiteMedia) };
    });
    return { templateId: p.templateId, prompt: p.prompt, model: p.model, ratio: p.ratio as string, seconds: p.seconds, inputs, values, history };
}

export function suiteAppSlots(app: SuiteApp): SuiteInputSlot[] {
    if (app.source === "yingce-preset") return [...app.slots];
    const slots = new Map<string, SuiteInputSlot>();
    for (const field of app.workflow.fields || []) {
        if (field.enabled === false || !["referenceImage", "referenceVideo", "referenceAudio", "mask"].includes(field.source || "")) continue;
        const index = field.sourceIndex ?? 0;
        const key = `${runningHubFieldKey(field)}:${index}`;
        const prior = slots.get(key);
        if (prior) {
            prior.required ||= field.required !== false;
            continue;
        }
        slots.set(key, {
            key,
            label: field.label || field.fieldName || "参考素材",
            kind: field.source === "referenceVideo" ? "video" : field.source === "referenceAudio" ? "audio" : "image",
            index,
            required: field.required !== false,
            mask: field.source === "mask",
        });
    }
    return [...slots.values()];
}

/** RunningHub addresses arrays by sourceIndex, so compressing gaps would bind the wrong asset. */
export function validateSuiteInputSlots(slots: readonly SuiteInputSlot[], inputs: Readonly<Record<string, SuiteMedia>>) {
    for (const slot of slots) {
        if (slot.required && !inputs[slot.key]) throw new Error(`请先选择「${slot.label}」。`);
        if (inputs[slot.key] && inputs[slot.key]!.kind !== slot.kind) throw new Error(`「${slot.label}」的素材类型不匹配，请重新选择。`);
    }
    for (const kind of ["image", "video", "audio"] as const) {
        const provided = slots.filter((slot) => slot.kind === kind && !slot.mask && inputs[slot.key]).sort((a, b) => a.index - b.index);
        provided.forEach((slot, position) => {
            if (slot.index !== position) throw new Error(`「${slot.label}」之前的参考素材槽为空，请按顺序补齐素材。`);
        });
    }
}

export function suiteTaskTool(task: Pick<GenerationTask, "inputJson">) {
    try {
        const input: unknown = JSON.parse(task.inputJson || "{}");
        if (!input || typeof input !== "object") return "";
        const metadata = (input as { metadata?: { pluginId?: string; subModule?: string; toolId?: string } }).metadata;
        return metadata?.pluginId === "design-studio" && metadata.subModule === "suite" && typeof metadata.toolId === "string" ? metadata.toolId : "";
    } catch {
        return "";
    }
}

export function suiteTaskPrompt(app: SuiteApp, prompt: string) {
    const prefix = app.source === "yingce-preset" ? `${app.instruction}\n\n用户要求：` : "";
    if (app.source === "yingce-preset" && prompt === app.instruction) return "";
    return prefix && prompt.startsWith(prefix) ? prompt.slice(prefix.length) : prompt;
}
