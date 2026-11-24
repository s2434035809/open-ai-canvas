import { normalizeRunningHubCapability, type AiConfig, type WorkflowFieldMapping } from "@/stores/use-config-store";

export type WorkflowScalar = string | number | boolean;
export type DesignRunningHubRequest = { workflowId: string; kind: "app" | "workflow"; values: Record<string, WorkflowScalar> };

export function runningHubFieldKey(field: WorkflowFieldMapping) {
    return field.source ? `source:${field.source}` : `field:${field.nodeId}:${field.fieldName}`;
}

export function isRunningHubReference(source?: string) {
    return source === "prompt" || source === "referenceImage" || source === "referenceVideo" || source === "referenceAudio" || source === "mask";
}

export function runningHubParameterDefault(config: AiConfig, field: WorkflowFieldMapping): WorkflowScalar {
    const value = field.fieldValue ?? field.value ?? field.defaultValue ?? field.default;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
    if (field.source === "width" || field.source === "height") return config.size.match(/^(\d+)x(\d+)$/i)?.[field.source === "width" ? 1 : 2] ?? "";
    const configured = config[(field.source === "aspectRatio" ? "size" : field.source) as keyof AiConfig];
    return typeof configured === "string" || typeof configured === "boolean" || typeof configured === "number" ? configured : "";
}

export function designRunningHubConfig(config: AiConfig, mode: "text" | "image" | "video" | "audio", selection: DesignRunningHubRequest): AiConfig {
    const workflowId = selection.workflowId.trim();
    const isSelected = (workflow: AiConfig["runningHub"]["workflows"][number]) => workflow.workflowId.trim() === workflowId && (workflow.kind === "app" ? "app" : "workflow") === selection.kind;
    const saved = config.runningHub.workflows.find(isSelected);
    if (!workflowId || !saved || normalizeRunningHubCapability(saved.capability, config.runningHub.capability) !== mode) throw new Error("此 RunningHub 应用未配置对应生成能力。");
    const next = { ...config };
    const sizes = config.size.match(/^(\d+)x(\d+)$/i)?.slice(1) || ["", ""];
    const fields = (saved.fields || []).map((field) => {
        if (field.enabled === false || isRunningHubReference(field.source)) return field;
        const value = selection.values[runningHubFieldKey(field)];
        if (value === undefined) return field;
        switch (field.source) {
            case "size":
            case "aspectRatio":
                next.size = String(value);
                break;
            case "width":
                sizes[0] = String(value);
                break;
            case "height":
                sizes[1] = String(value);
                break;
            case "count":
            case "quality":
            case "vquality":
            case "videoSeconds":
            case "videoGenerateAudio":
            case "videoWatermark":
            case "audioVoice":
            case "audioFormat":
            case "audioSpeed":
            case "audioInstructions":
            case "audioLanguage":
            case "audioDialect":
            case "transparentBackground":
            case "systemPrompt":
                next[field.source] = String(value);
        }
        return { ...field, fieldValue: value };
    });
    if (sizes.every(Boolean) && fields.some((field) => field.enabled !== false && (field.source === "width" || field.source === "height"))) next.size = sizes.join("x");
    return {
        ...next,
        taskWorkflowProvider: "runninghub",
        runningHub: { ...config.runningHub, selectedKind: selection.kind, workflowId, workflows: config.runningHub.workflows.map((entry) => (isSelected(entry) ? { ...entry, fields } : entry)) },
    };
}
