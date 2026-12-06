import type { GenerationRetryContext } from "@/lib/canvas/canvas-project-generation";
import type { GenerationTask, TaskStatus } from "@/services/api/task-center";
import { formatVideoResolutionLabel as videoResolutionLabel, VIDEO_RESOLUTION_OPTIONS } from "@/lib/video-generation-options";
import { imageQualityDescription, imageQualityLabel } from "@/lib/image-quality";
import type { CreationAttachment, CreationMode } from "./creation-assets";
import type { CreationReference } from "./creation-references";
import type { SmartCreationAgentPlan } from "@/lib/plugins/plugin-types";
import type { AgentApproval, AgentRun } from "@/services/api/agent";
import type { AgentContextUsage } from "@/lib/canvas/agent-context-usage";
import { currentLocale, translate } from "@/i18n";

export type { CreationMode };

export type CreationStatus = "streaming" | "pending" | "done" | "error" | "cancelled";
export type CreationSettings = { ratio: string; seconds: string; quality: string; videoQuality: string; count: string; imageResolution?: string; imageParameters?: string; transparentBackground?: string };
export type CreationRetryContext = GenerationRetryContext & { retryContextsByBatchIndex?: GenerationRetryContext[] };
export type CreationAgentQuestionOption = {
    id?: string;
    label: string;
    detail?: string;
    recommended?: boolean;
};
export type CreationAgentQuestionFieldType = "single_select" | "multi_select" | "segmented" | "text" | "textarea" | "model_picker";
export type CreationAgentQuestionField = {
    id?: string;
    title: string;
    type?: CreationAgentQuestionFieldType;
    required?: boolean;
    options?: CreationAgentQuestionOption[];
    defaultValue?: string | string[];
    allowCustom?: boolean;
    placeholder?: string;
    section?: string;
};
export type CreationAgentQuestion = {
    questionId?: string;
    question: string;
    kind: "choice" | "form";
    options: CreationAgentQuestionOption[];
    fields?: CreationAgentQuestionField[];
    allowFreeform?: boolean;
    round?: number;
    maxRounds?: number;
    recordDecision?: boolean;
};

export type CreationAgentToolStep = {
    id: string;
    toolName: string;
    title: string;
    text: string;
    status: "running" | "completed" | "failed";
    detail?: Record<string, unknown>;
};

export type CreationMessage = {
    id: string;
    role: "user" | "assistant";
    mode?: CreationMode;
    content: string;
    reasoning?: string;
    createdAt: string;
    status?: CreationStatus;
    model?: string;
    /** 当前会话内的临时访问地址；长期身份使用 resultStorageKeys。 */
    resultUrls?: string[];
    /** 生成结果对应的稳定素材定位符，不随 OSS 签名 URL 过期。 */
    resultStorageKeys?: string[];
    /** 与结果对齐的下载文件名（不含扩展名），保留方案序号与场景简称。 */
    resultDownloadNames?: string[];
    error?: string;
    generationErrorCode?: string;
    generationOperation?: string;
    attachments?: CreationAttachment[];
    references?: CreationReference[];
    settings?: CreationSettings;
    taskIds?: string[];
    taskStatuses?: Record<string, "queued" | "running" | "succeeded" | "failed" | "cancelled">;
    /** 本次页面恢复尚未复核的缓存失败，不能直接展示为当前任务结论。 */
    taskStatePending?: boolean;
    clientOperationId?: string;
    /** 创建回执尚未确认，恢复时必须沿用本次请求，不能另建生成任务。 */
    submissionPending?: boolean;
    agentIdempotencyKey?: string;
    /** 已确认 Agent 创建未被受理，原输入可以重新编辑后发送。 */
    agentSubmissionRejected?: boolean;
    retryOf?: string;
    attemptGroupId?: string;
    generationStage?: string;
    /** 最近一次观察到的任务状态、保存阶段与真实进度，只驱动生成中卡片的阶段展示，不作为业务结论。 */
    generationStatus?: TaskStatus;
    generationMediaStage?: GenerationTask["mediaStage"];
    generationProgress?: number;
    /** 页面与后端任务的连接暂时中断：任务没有被确认失败，恢复监听会继续跟进原任务。 */
    syncInterrupted?: boolean;
    /** sync：作品可能已生成，只是页面没拿到结果，应重新获取；task：后端确认任务失败。旧记录没有该字段。 */
    errorKind?: "sync" | "task";
    /** 后端确认失败，但作品已生成、可以重新保存（不重新生成、不重复扣费）。 */
    mediaRecoverable?: boolean;
    generationEffectKeys?: string[];
    agentPlan?: SmartCreationAgentPlan;
    agentRunId?: string;
    /** 补充说明复用原 run；pending 表示回执不明，不能据此另建收费轮次。 */
    agentInterjection?: "pending" | "sending" | "queued" | "delivered" | "undelivered" | "withdrawn" | "requeued";
    /** 原 run 中插话后的续答正文；计划和媒体仍由该 run 的主消息呈现。 */
    agentContinuation?: boolean;
    /** 正文增量是否仍在输出；媒体任务运行不代表文字仍在流式输出。 */
    agentTextStreaming?: boolean;
    /** 由已发生的工具事件投影的简短反馈，不包含内部推理或原始工具结果。 */
    agentActivity?: string;
    agentToolSteps?: CreationAgentToolStep[];
    commerceItemId?: string;
    agentQuestion?: CreationAgentQuestion;
    agentPlanItems?: CreationAgentPlanItem[];
    commercePlan?: CreationCommercePlan;
    /** A smart or multi-output image batch rendered as one conversation result. */
    batchId?: string;
    batchTotal?: number;
    batchCompletedCount?: number;
    batchFailedCount?: number;
};
export type CreationAgentPlanItem = { id: string; title: string; status: "pending" | "doing" | "done"; type?: string; targetCopy?: string; zhReviewCopy?: string; specs?: Record<string, unknown> };
export type CreationCommercePlan = {
    planVersion: string;
    planId: string;
    version: number;
    planHash?: string;
    intent: string;
    platform: string;
    site: string;
    language: string;
    showImportantInfo?: boolean;
    productFacts: Array<{ id: string; claim: string; sourceIds: string[]; status?: "supported" | "inferred" | "unknown" }>;
    items: Array<{
        id: string;
        type: string;
        purpose: string;
        title: string;
        prompt: string;
        targetCopy: string;
        zhReviewCopy: string;
        language?: string;
        factIds?: string[];
        attachmentResourceIds: string[];
        specs?: Record<string, unknown>;
        dependencies?: string[];
        design?: { role: string; layout: string; focalPoint: string; composition: string; typography: string; palette: string };
    }>;
    styleBible?: string;
    assumptions?: string[];
    conflicts?: string[];
    languageVariants?: string[];
    styleLock?: { fontFamily: string; typography: string; headingColor: string; bodyColor: string; accentColor: string; backgroundColor: string; iconStyle: string };
    references?: Array<{ resourceId: string; name: string; role: string; kind?: string; index?: number; usage?: string; selection?: string }>;
    skills?: Array<{ id: string; name: string }>;
    estimatedCredits?: number;
    estimateStatus?: "quoted" | "unavailable";
    maxCredits?: number;
};
export type CreationConversation = {
    id: string;
    title: string;
    updatedAt: string;
    canvasId?: string;
    composerMode?: CreationMode;
    messages: CreationMessage[];
    historySourceId?: string;
    agentSessionId?: string;
    agentRunId?: string;
    agentRuns?: AgentRun[];
    agentApproval?: AgentApproval;
    agentPlanItems?: CreationAgentPlanItem[];
    agentCommercePlan?: CreationCommercePlan;
    agentContextUsage?: AgentContextUsage;
};
export type CreationHistoryEntry = CreationConversation & { historyStatus?: "unloaded" | "loading" | "error" };

export const modeLabels: Record<CreationMode, string> = {
    agent: "Agent",
    get text() {
        return translate("create.mode.text");
    },
    get image() {
        return translate("create.mode.image");
    },
    get video() {
        return translate("create.mode.video");
    },
};
export const defaultCreationMode: CreationMode = "agent";
export const creationComposerModeOptions = [
    { key: "agent", label: "Agent", description: "对话与规划" },
    { key: "image", label: "图片", description: "生成图片" },
    { key: "video", label: "视频", description: "生成视频" },
] as const;
export function creationModelCapability(mode: CreationMode) {
    return mode === "agent" ? "text" : mode;
}
export function creationHasInput(mode: CreationMode, prompt: string, attachments: CreationAttachment[] = []) {
    return Boolean(prompt.trim()) || (mode === "agent" && attachments.some((item) => /^(image|video|audio)\//.test(item.type) && /^resource:[\w-]+$/.test(item.storageKey || "")));
}
export const shotScriptLabels: Record<CreationMode, string> = {
    agent: "创作思路",
    get text() {
        return translate("create.shotScript.text");
    },
    get image() {
        return translate("create.shotScript.image");
    },
    get video() {
        return translate("create.shotScript.video");
    },
};
export const ratioOptions = [
    {
        value: "1:1",
        get label() {
            return translate("create.ratio.square");
        },
    },
    {
        value: "16:9",
        get label() {
            return translate("create.ratio.landscape");
        },
    },
    {
        value: "9:16",
        get label() {
            return translate("create.ratio.portrait");
        },
    },
    {
        value: "4:3",
        get label() {
            return translate("create.ratio.standardLandscape");
        },
    },
    {
        value: "3:4",
        get label() {
            return translate("create.ratio.standardPortrait");
        },
    },
    {
        value: "21:9",
        get label() {
            return translate("create.ratio.widescreen");
        },
    },
];
export const qualityOptions = [...["auto", "low", "medium", "high", "xhigh", "max", "1k", "2k", "4k"].map((value) => ({ value, label: imageQualityLabel(value), description: imageQualityDescription(value) }))];
export const resolutionOptions = VIDEO_RESOLUTION_OPTIONS.map((value) => ({ value: String(value), label: videoResolutionLabel(value) }));
export const countOptions = ["1", "2", "3", "4"];
export const conversationTimeFormatter = new Intl.DateTimeFormat(currentLocale(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
export const messageTimeFormatter = new Intl.DateTimeFormat(currentLocale(), { hour: "2-digit", minute: "2-digit", hour12: false });

export const historyDayFormatter = new Intl.DateTimeFormat(currentLocale(), { month: "numeric", day: "numeric" });

export type CreationShotRailEntry = { key: string; ordinal: number; user: CreationMessage; result?: CreationMessage };
