import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useApplicationPluginAdmission } from "@/components/plugins/require-application-plugin";
import { DESIGN_STUDIO_PLUGIN_ID } from "@/lib/plugins/design-studio-registry";
import { RUNNINGHUB_PLUGIN_ID } from "@/lib/plugins/builtin/workflows";
import { runBackendGenerationTask, submitBackendGenerationTask, type BackendGenerationMode, type BackendGenerationResult } from "@/services/api/generation-task";
import { fetchPluginRuntimeState } from "@/services/api/plugins";
import { cancelGenerationTask, type GenerationTask } from "@/services/api/task-center";
import { useEffectiveConfig, type AiConfig } from "@/stores/use-config-store";
import { designModelsByCapability, designVideoUpscaleModels, type DesignSubModule } from "./capabilities";
import { designRunningHubConfig, type DesignRunningHubRequest } from "./design-runninghub";

type BackendGenerationInput = Parameters<typeof runBackendGenerationTask>[0];

export type DesignGenerationConfigOverrides = Partial<AiConfig>;

export type DesignGenerationInput = Omit<BackendGenerationInput, "config" | "metadata"> & {
    /** Must be one of the currently configured models for `mode`. */
    model?: string;
    toolId?: string;
    projectId?: string;
    /** Per-request generation settings; cannot replace system channels or credentials. */
    configOverrides?: DesignGenerationConfigOverrides;
    runningHub?: DesignRunningHubRequest;
    metadata?: Record<string, unknown>;
};

export type DesignGenerationStatus = "idle" | "running" | "submitting" | "completed" | "error" | "cancelled";

export type UseDesignGenerationOptions = { projectId?: string; toolId?: string; maxConcurrent?: number; standalone?: boolean };

type DesignTaskCancellation = {
    cancel: () => void;
    observe: (task: GenerationTask) => void;
    settle: () => Promise<string>;
};

/**
 * Cancelling a page's wait signal does not cancel the server task. Keep the
 * cancellation request latched until the task id is known, then wait for its
 * outcome before reporting a terminal client state.
 */
export function createDesignTaskCancellation(cancelTask: (taskId: string) => Promise<unknown> = cancelGenerationTask): DesignTaskCancellation {
    const taskIds = new Set<string>();
    const terminalIds = new Set<string>();
    let requested = false;
    const cancellations = new Map<string, Promise<void>>();
    const failures: string[] = [];

    const requestCancellation = (taskId: string) => {
        if (!requested || !taskId || terminalIds.has(taskId) || cancellations.has(taskId)) return;
        cancellations.set(
            taskId,
            cancelTask(taskId)
                .then(() => undefined)
                .catch((cause: unknown) => {
                    const message = cause instanceof Error ? cause.message : "后端取消请求失败";
                    // The task may finish between observation and cancel; the server then rejects with 400.
                    if (message.includes("已完成") || message.includes("已取消") || message.includes("400")) return;
                    failures.push(`${taskId}: ${message}`);
                }),
        );
    };

    return {
        cancel: () => {
            requested = true;
            for (const id of taskIds) requestCancellation(id);
        },
        observe: (task) => {
            if (task.status === "succeeded" || task.status === "failed" || task.status === "cancelled") {
                terminalIds.add(task.id);
                return;
            }
            taskIds.add(task.id);
            requestCancellation(task.id);
        },
        settle: async () => {
            await Promise.all(cancellations.values());
            return failures.join("；");
        },
    };
}

type ActiveDesignGeneration = {
    controller: AbortController;
    cancellation: DesignTaskCancellation;
    submitOnly: boolean;
};

export function designGenerationMetadata(subModule: DesignSubModule, options: { metadata?: Record<string, unknown>; toolId?: string; projectId?: string; standalone?: boolean } = {}) {
    const { metadata, toolId, projectId, standalone } = options;
    const next: Record<string, unknown> = {
        ...metadata,
        subModule,
        ...(toolId ? { toolId } : {}),
        ...(projectId ? { projectId } : {}),
    };
    if (standalone) {
        delete next.pluginId;
    } else {
        next.pluginId = DESIGN_STUDIO_PLUGIN_ID;
    }
    return next;
}

const modelConfigKeys: Record<BackendGenerationMode, keyof Pick<AiConfig, "textModel" | "imageModel" | "videoModel" | "audioModel">> = {
    text: "textModel",
    image: "imageModel",
    video: "videoModel",
    audio: "audioModel",
};

const GENERATION_OVERRIDE_KEYS = [
    "size",
    "count",
    "imageResolution",
    "imageParameters",
    "quality",
    "videoSeconds",
    "vquality",
    "videoGenerateAudio",
    "videoWatermark",
    "videoArkPrivateAssetUpload",
    "transparentBackground",
    "audioMode",
    "audioVoice",
    "audioFormat",
    "audioSpeed",
    "audioLanguage",
    "audioDialect",
    "audioInstructions",
    "audioEmotionControlMethod",
    "audioEmotionRandom",
    "audioEmotionHappy",
    "audioEmotionAngry",
    "audioEmotionSad",
    "audioEmotionAfraid",
    "audioEmotionDisgusted",
    "audioEmotionMelancholic",
    "audioEmotionSurprised",
    "audioEmotionCalm",
] as const satisfies readonly (keyof AiConfig)[];

function applyGenerationOverrides(config: AiConfig, overrides: DesignGenerationConfigOverrides | undefined) {
    if (!overrides) return config;
    const next = { ...config };
    for (const key of GENERATION_OVERRIDE_KEYS) {
        if (overrides[key] !== undefined) Object.assign(next, { [key]: overrides[key] });
    }
    return next;
}

export function designGenerationConfig(config: AiConfig, subModule: DesignSubModule, model: string, mode: BackendGenerationMode, overrides?: DesignGenerationConfigOverrides): AiConfig {
    // These studios select a system model explicitly; a global workflow setting
    // must not silently replace that model with an unrelated RunningHub workflow.
    const settings = applyGenerationOverrides(config, overrides);
    return {
        ...settings,
        ...(["audio", "ecommerce", "enhance", "layers", "tv", "suite"].includes(subModule) ? { taskWorkflowProvider: "model" as const } : {}),
        model,
        [modelConfigKeys[mode]]: model,
    };
}

/**
 * Shared design-studio generation adapter. It deliberately exposes only models
 * present in the effective host configuration and puts every request through
 * the authenticated backend task lifecycle.
 */
export function useDesignGeneration(subModule: DesignSubModule, defaults: UseDesignGenerationOptions = {}) {
    const config = useEffectiveConfig();
    const verifyAdmission = useApplicationPluginAdmission();
    const [status, setStatus] = useState<DesignGenerationStatus>("idle");
    const [error, setError] = useState("");
    const pending = useRef(new Set<ActiveDesignGeneration>());
    const batchOutcome = useRef({ error: "", cancelled: false });
    const maxConcurrent = Math.max(1, Math.floor(defaults.maxConcurrent ?? 1));
    const models = useMemo(
        () => ({
            text: designModelsByCapability(config, "text"),
            image: designModelsByCapability(config, "image"),
            video: subModule === "enhance" ? designVideoUpscaleModels(config) : designModelsByCapability(config, "video"),
            audio: designModelsByCapability(config, "audio"),
        }),
        [config, subModule],
    );

    const cancel = useCallback(() => {
        for (const active of pending.current) {
            active.cancellation.cancel();
            active.controller.abort();
        }
    }, []);

    useEffect(
        () => () => {
            for (const active of pending.current) {
                active.cancellation.cancel();
                active.controller.abort();
            }
        },
        [],
    );

    const execute = useCallback(
        async (input: DesignGenerationInput, submitOnly: boolean): Promise<BackendGenerationResult | GenerationTask> => {
            if (pending.current.size >= maxConcurrent) throw new Error("设计工作台当前并发任务已满，请等待正在运行的任务完成。");
            if (!pending.current.size) {
                batchOutcome.current = { error: "", cancelled: false };
                setError("");
            }
            const controller = new AbortController();
            const active: ActiveDesignGeneration = { controller, cancellation: createDesignTaskCancellation(), submitOnly };
            pending.current.add(active);
            const abortFromCaller = () => {
                active.cancellation.cancel();
                controller.abort();
            };
            input.signal?.addEventListener("abort", abortFromCaller, { once: true });
            if (input.signal?.aborted) abortFromCaller();
            setStatus([...pending.current].some((task) => !task.submitOnly) ? "running" : "submitting");
            try {
                await verifyAdmission();
                if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");

                const { model, toolId, projectId, metadata, signal: _signal, configOverrides, runningHub, ...taskInput } = input;
                let requestConfig: AiConfig;
                if (runningHub) {
                    if (subModule !== "suite" && subModule !== "enhance") throw new Error("只有 AI 应用广场与高清增强可选择 RunningHub 工作流。");
                    const { states } = await fetchPluginRuntimeState({ signal: controller.signal });
                    const entry = states?.[RUNNINGHUB_PLUGIN_ID];
                    if (!entry?.effectiveEnabled) throw new Error(entry?.blockedReason || "RunningHub 工作流插件未启用。");
                    controller.signal.throwIfAborted();
                    requestConfig = designRunningHubConfig(config, input.mode, runningHub);
                } else {
                    const candidates = models[input.mode];
                    const selectedModel = model || config[modelConfigKeys[input.mode]] || config.model;
                    if (!selectedModel || !candidates.includes(selectedModel)) {
                        throw new Error(candidates.length ? "所选模型不属于当前已配置的能力，请重新选择模型。" : `系统尚未配置可用的${({ text: "文本", image: "图片", video: "视频", audio: "音频" } as const)[input.mode]}模型。`);
                    }
                    requestConfig = designGenerationConfig(config, subModule, selectedModel, input.mode, configOverrides);
                }

                const resolvedProjectId = defaults.standalone ? undefined : projectId || defaults.projectId || input.projectId;
                const request = {
                    ...taskInput,
                    ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
                    config: requestConfig,
                    signal: controller.signal,
                    onTaskUpdate: (task: GenerationTask) => {
                        active.cancellation.observe(task);
                        input.onTaskUpdate?.(task);
                    },
                    metadata: designGenerationMetadata(subModule, {
                        metadata,
                        toolId: toolId || defaults.toolId,
                        projectId: projectId || defaults.projectId,
                        standalone: defaults.standalone,
                    }),
                };
                const result = submitOnly ? await submitBackendGenerationTask(request) : await runBackendGenerationTask(request);
                if (controller.signal.aborted) {
                    throw new DOMException("Aborted", "AbortError");
                }
                return result as BackendGenerationResult | GenerationTask;
            } catch (cause) {
                if (controller.signal.aborted || (cause instanceof Error && cause.name === "AbortError")) {
                    const cancellationError = await active.cancellation.settle();
                    if (cancellationError) {
                        batchOutcome.current.error = `已停止等待，但后端取消失败：${cancellationError}`;
                        setError(batchOutcome.current.error);
                    } else {
                        batchOutcome.current.cancelled = true;
                    }
                    throw cause;
                }
                const message = cause instanceof Error ? cause.message : "生成任务失败";
                batchOutcome.current.error = message;
                setError(message);
                throw cause;
            } finally {
                input.signal?.removeEventListener("abort", abortFromCaller);
                pending.current.delete(active);
                if (pending.current.size) {
                    setStatus([...pending.current].some((task) => !task.submitOnly) ? "running" : "submitting");
                } else {
                    setStatus(batchOutcome.current.error ? "error" : batchOutcome.current.cancelled ? "cancelled" : "completed");
                }
            }
        },
        [config, defaults.projectId, defaults.standalone, defaults.toolId, maxConcurrent, models, subModule, verifyAdmission],
    );

    const run = useCallback((input: DesignGenerationInput) => execute(input, false) as Promise<BackendGenerationResult>, [execute]);
    const submit = useCallback((input: DesignGenerationInput) => execute(input, true) as Promise<GenerationTask>, [execute]);
    const resetError = useCallback(() => {
        setError("");
        if (!pending.current.size) setStatus("idle");
    }, []);

    return { config, models, run, submit, cancel, status, error, resetError };
}
