import { useMemo } from "react";
import { decodeChannelModel, modelDisplayName, modelOptionName, resolveModelChannel, selectableModelsByCapability, useEffectiveConfig, type AiConfig, type ModelCapability } from "@/stores/use-config-store";
import { RUNNINGHUB_PLUGIN_ID } from "@/lib/plugins/builtin/workflows";
import { usePluginStore } from "@/stores/use-plugin-store";
import { listVideoProcessingModels } from "@/lib/canvas/canvas-video-processing";
import { modelCapabilityConfigFor } from "@/lib/model-capabilities";

export type DesignSubModule = "art" | "chat" | "audio" | "ecommerce" | "enhance" | "tv" | "suite" | "layers";
export type DesignCapabilityId = ModelCapability | "video-upscale" | "image-tools-layer-decomposition" | "elevenlabs-sts" | "doubao-streaming-tts" | "voice-clone" | "voice-design" | "voice-localize" | "runninghub";

export type DesignCapabilities = {
    models: Record<ModelCapability, string[]>;
    available: Record<DesignCapabilityId, boolean>;
    runningHubEnabled: boolean;
    /** Models exposed by the configured specialist protocols. */
    specialistModels: Partial<Record<DesignCapabilityId, string[]>>;
};

function channelForModel(config: AiConfig, model: string) {
    const channelId = decodeChannelModel(model)?.channelId;
    return config.channels.find((channel) => channel.id === channelId) || resolveModelChannel(config, model);
}

export function designModelOptionLabel(config: AiConfig, value: string): string {
    const brand = modelDisplayName(config, value);
    const channel = channelForModel(config, value);
    if (channel?.scope !== "system") return brand;
    const name = modelOptionName(value);
    const cost = channel.modelCosts?.find((entry) => entry.model === name);
    const sub = cost?.channelLabel?.trim() || name;
    const label = sub !== brand ? `${brand} · ${sub}` : brand;
    const duplicates = channel.models.filter((model) => {
        const entry = channel.modelCosts?.find((item) => item.model === model);
        return modelDisplayName(config, `${channel.id}::${model}`) === brand && (entry?.channelLabel?.trim() || model) === sub;
    });
    return duplicates.length > 1 && name !== sub ? `${label} (${name})` : label;
}

function protocolForModel(config: AiConfig, model: string) {
    const channel = channelForModel(config, model);
    const modelName = modelOptionName(model);
    const modelConfig = channel?.modelCosts?.find((entry) => entry.model === modelName);
    return modelConfig?.protocol || channel?.interfaceType || "";
}

function supportsAudioOperation(config: AiConfig, model: string, operation: string) {
    const channel = channelForModel(config, model);
    const modelConfig = channel?.modelCosts?.find((entry) => entry.model === modelOptionName(model));
    const specs = [modelConfig?.logicalCapabilitySpec, ...(modelConfig?.logicalCapabilityProfiles || [])];
    return specs.some((spec) => spec?.capability === "audio" && spec.operations?.includes(operation));
}

/** Design studios execute through enabled, administrator-managed channels. */
export function designModelsByCapability(config: AiConfig, capability: ModelCapability): string[] {
    return selectableModelsByCapability({ ...config, channels: config.channels.filter((channel) => channel.scope === "system" && channel.enabled !== false) }, capability);
}

/**
 * 后台最近一次可用性采样是否全为失败。
 *
 * 只认系统渠道的 `modelCosts.availability.recentResults`：数据为空、或存在成功样本时
 * 都不算“最近失败”，避免把“没有数据”误判成“模型坏了”。
 */
export function isDesignModelRecentlyFailing(config: AiConfig, model: string): boolean {
    const channel = channelForModel(config, model);
    if (channel?.scope !== "system") return false;
    const cost = channel.modelCosts?.find((entry) => entry.model === modelOptionName(model));
    const results = cost?.availability?.recentResults;
    return Array.isArray(results) && results.length > 0 && results.every((result) => result === false);
}

/**
 * 在系统已启用模型里挑默认模型：用户显式选择最优先，其次健康度，最后才兜底。
 *
 * `preferred` 永远是用户这次点选的结果；`configured` 是后台配置值，仅在健康时沿用。
 */
export function isDesignTextModelVisionCapable(config: AiConfig, model: string): boolean {
    if (!model) return false;
    return (modelCapabilityConfigFor(config, model).text?.references.maxImages || 0) > 0;
}

export function pickDefaultDesignModel(config: AiConfig, models: string[], preferred?: string, configured?: string, options?: { requireVision?: boolean }): string {
    if (options?.requireVision) {
        if (preferred && models.includes(preferred) && isDesignTextModelVisionCapable(config, preferred)) return preferred;
        if (configured && models.includes(configured) && !isDesignModelRecentlyFailing(config, configured) && isDesignTextModelVisionCapable(config, configured)) return configured;
        const healthyVision = models.find((c) => !isDesignModelRecentlyFailing(config, c) && isDesignTextModelVisionCapable(config, c));
        if (healthyVision) return healthyVision;
        const anyVision = models.find((c) => isDesignTextModelVisionCapable(config, c));
        if (anyVision) return anyVision;
    }
    if (preferred && models.includes(preferred)) return preferred;
    if (configured && models.includes(configured) && !isDesignModelRecentlyFailing(config, configured)) return configured;
    const healthy = models.find((candidate) => !isDesignModelRecentlyFailing(config, candidate));
    if (healthy) return healthy;
    return configured && models.includes(configured) ? configured : models[0] || "";
}

/** Processing models are intentionally excluded from the ordinary video generation picker. */
export function designVideoUpscaleModels(config: AiConfig): string[] {
    return listVideoProcessingModels({ ...config, channels: config.channels.filter((channel) => channel.enabled !== false) }, "enhance");
}

export function resolveDesignCapabilities(config: AiConfig, runningHubEnabled: boolean): DesignCapabilities {
    const models = {
        text: designModelsByCapability(config, "text"),
        image: designModelsByCapability(config, "image"),
        video: designModelsByCapability(config, "video"),
        audio: designModelsByCapability(config, "audio"),
    };
    const specialistModels: DesignCapabilities["specialistModels"] = {};
    specialistModels["video-upscale"] = designVideoUpscaleModels(config);
    specialistModels["image-tools-layer-decomposition"] = models.image.filter((model) => protocolForModel(config, model) === "image-tools-layer-decomposition");
    specialistModels["elevenlabs-sts"] = models.audio.filter((model) => protocolForModel(config, model) === "elevenlabs-sts");
    specialistModels["doubao-streaming-tts"] = models.audio.filter((model) => protocolForModel(config, model) === "doubao-streaming-tts");
    specialistModels["voice-clone"] = models.audio.filter((model) => supportsAudioOperation(config, model, "voice_clone"));
    specialistModels["voice-design"] = models.audio.filter((model) => supportsAudioOperation(config, model, "voice_design"));
    specialistModels["voice-localize"] = models.audio.filter((model) => supportsAudioOperation(config, model, "voice_localize"));

    const hasRunningHubConfiguration = Boolean(
        config.runningHub.enabled && config.runningHub.baseUrl.trim() && config.runningHub.apiKey.trim() && (config.runningHub.workflowId.trim() || config.runningHub.workflows.some((workflow) => workflow.workflowId.trim() || workflow.webappId?.trim())),
    );
    const hasRunningHub = runningHubEnabled && hasRunningHubConfiguration;
    return {
        models,
        available: {
            text: models.text.length > 0,
            image: models.image.length > 0,
            video: models.video.length > 0,
            audio: models.audio.length > 0,
            "video-upscale": Boolean(specialistModels["video-upscale"]?.length),
            "image-tools-layer-decomposition": Boolean(specialistModels["image-tools-layer-decomposition"]?.length),
            "elevenlabs-sts": Boolean(specialistModels["elevenlabs-sts"]?.length),
            "doubao-streaming-tts": Boolean(specialistModels["doubao-streaming-tts"]?.length),
            "voice-clone": Boolean(specialistModels["voice-clone"]?.length),
            "voice-design": Boolean(specialistModels["voice-design"]?.length),
            "voice-localize": Boolean(specialistModels["voice-localize"]?.length),
            runninghub: hasRunningHub,
        },
        runningHubEnabled: hasRunningHub,
        specialistModels,
    };
}

export function useDesignCapabilities() {
    const config = useEffectiveConfig();
    const runtimeStatuses = usePluginStore((state) => state.runtimeStatuses);
    const pluginEnabled = usePluginStore((state) => state.pluginStates[RUNNINGHUB_PLUGIN_ID]?.effectiveEnabled);
    const runningHubEnabled = pluginEnabled ?? runtimeStatuses[RUNNINGHUB_PLUGIN_ID] === "enabled";
    return useMemo(() => resolveDesignCapabilities(config, runningHubEnabled), [config, runningHubEnabled]);
}
