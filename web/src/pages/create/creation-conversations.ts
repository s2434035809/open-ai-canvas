import { translate } from "@/i18n";
import { createClientId } from "@/lib/client-id";
import { generationErrorCode, generationErrorMessage } from "@/lib/generation-error";
import { isGenerationTaskSubmissionUncertain } from "@/lib/generation-task-display";
import { creationMessageMayHaveExternalVideoResult } from "@/lib/creation-message-recovery";
import type { BackendGenerationResult } from "@/services/api/generation-task";
import type { GenerationTask } from "@/services/api/task-center";
import { ApiError } from "@/services/api/request";
import { creationAttachmentKind, type CreationAttachment } from "./creation-assets";
import type { CreationConversation, CreationMessage, CreationMode, CreationShotRailEntry } from "./creation-types";
import { projectSmartCreationBatch } from "./smart-creation-runtime";

type CreationRuntime = typeof import("./creation-runtime");
export type PersistedCreationTask = GenerationTask & { creationResultUrls?: string[]; creationResultStorageKeys?: string[]; creationError?: string };

export function newConversation(): CreationConversation {
    return { id: createClientId(), title: translate("create.conversation.untitled"), updatedAt: new Date().toISOString(), messages: [] };
}

export function creationConversationMode(conversation: CreationConversation): CreationMode {
    const selected = conversation.composerMode || (conversation.agentSessionId ? "agent" : conversation.messages.findLast((message) => message.role === "user")?.mode || conversation.messages.at(-1)?.mode);
    return selected === "image" || selected === "video" ? selected : "agent";
}

export function selectCreationConversationMode(conversation: CreationConversation, mode: CreationMode): CreationConversation {
    return { ...conversation, composerMode: mode === "text" ? "agent" : mode };
}

export function newMessage(role: CreationMessage["role"], content: string, extra: Partial<CreationMessage> = {}): CreationMessage {
    return { id: createClientId(), role, content, createdAt: new Date().toISOString(), ...extra };
}

export function creationShotRail(messages: CreationMessage[]): CreationShotRailEntry[] {
    const rail: CreationShotRailEntry[] = [];
    let ordinal = 0;
    let lastIndex = -1;
    for (const message of messages) {
        const isVideo = (message.mode || "text") === "video";
        if (message.role === "user") {
            if (!isVideo) continue;
            ordinal += 1;
            rail.push({ key: message.id, ordinal, user: message });
            lastIndex = rail.length - 1;
        } else if (isVideo && lastIndex >= 0 && !rail[lastIndex].result) {
            rail[lastIndex].result = message;
        }
    }
    return rail;
}

export function creationVideoShotOrdinal(shots: CreationShotRailEntry[], item: CreationMessage): number {
    const own = shots.find((entry) => (item.role === "user" ? entry.user.id === item.id : entry.result?.id === item.id));
    return own?.ordinal || 0;
}

export function completedCreationGenerationTask(
    runtime: CreationRuntime,
    input: { taskId: string; task?: GenerationTask; mode: "image" | "video"; prompt: string; result: BackendGenerationResult; conversationId: string; messageId: string; batchIndex?: number; batchCount?: number },
): GenerationTask {
    const now = new Date().toISOString();
    const task = input.task ?? { id: input.taskId, type: input.mode, status: "succeeded" as const, prompt: input.prompt, attempts: 1, createdAt: now, updatedAt: now };
    return runtime.projectGenerationTaskResult(
        {
            ...task,
            status: "succeeded",
            prompt: input.prompt,
            clientContext: {
                conversationId: input.conversationId,
                messageId: input.messageId,
                ...(typeof input.batchIndex === "number" ? { batchIndex: input.batchIndex } : {}),
                ...(typeof input.batchCount === "number" ? { batchCount: input.batchCount } : {}),
            },
        },
        input.result,
    );
}

export function isVideoAttachment(attachment: CreationAttachment): attachment is CreationAttachment & { url: string } {
    return creationAttachmentKind(attachment) === "video";
}

export function isImageAttachment(attachment: CreationAttachment): attachment is CreationAttachment & { dataUrl: string; width?: number; height?: number } {
    return creationAttachmentKind(attachment) === "image";
}

function isCreationAgentMediaTask(message: CreationMessage) {
    return Boolean(message.agentRunId && message.id.startsWith("task-") && (message.mode === "image" || message.mode === "video"));
}

export function attachCreationTaskContexts(tasks: GenerationTask[], conversations: CreationConversation[]) {
    const contexts = new Map<string, { prompt: string; clientContext: NonNullable<GenerationTask["clientContext"]> }>();
    for (const conversation of conversations) {
        for (const [messageIndex, message] of conversation.messages.entries()) {
            if (message.role !== "assistant" || !message.taskIds?.length) continue;
            const prompt = conversation.messages.slice(0, messageIndex).reverse().find((candidate) => candidate.role === "user")?.content || "";
            for (const [batchIndex, taskId] of message.taskIds.entries()) {
                const task = tasks.find((candidate) => candidate.id === taskId);
                contexts.set(taskId, {
                    prompt,
                    clientContext: {
                        conversationId: conversation.id,
                        messageId: message.id,
                        batchIndex,
                        batchCount: isCreationAgentMediaTask(message) ? 1 : message.batchTotal || task?.clientContext?.batchCount || message.taskIds.length,
                    },
                });
            }
        }
    }
    return tasks.map((task) => {
        const context = contexts.get(task.id) || (task.retryOf ? contexts.get(task.retryOf) : undefined) || (task.attemptGroupId ? contexts.get(task.attemptGroupId) : undefined);
        return context ? { ...task, prompt: context.prompt, clientContext: context.clientContext } : task;
    });
}

export async function materializeCreationTaskResults(runtime: CreationRuntime, tasks: GenerationTask[], signal?: AbortSignal): Promise<PersistedCreationTask[]> {
    return Promise.all(
        tasks.map(async (task): Promise<PersistedCreationTask> => {
            // 文本正文保存在 resultJson，不进入媒体资源化链路。
            if (task.status !== "succeeded" || !task.clientContext || task.type === "canvas_text") return task;
            try {
                const materialized = await runtime.runGenerationConsumer(signal, (managedSignal: AbortSignal) => runtime.materializeGenerationTaskAssets(task, managedSignal));
                const creationResultUrls = runtime.generationTaskMaterializedUrls(materialized);
                const creationResultStorageKeys = runtime.generationTaskMaterializedStorageKeys(materialized);
                return creationResultUrls.length || creationResultStorageKeys.length
                    ? { ...materialized, ...(creationResultUrls.length ? { creationResultUrls } : {}), ...(creationResultStorageKeys.length ? { creationResultStorageKeys } : {}) }
                    : materialized;
            } catch (error) {
                return { ...task, creationError: error instanceof Error ? error.message : translate("create.conversation.materializeFailed") };
            }
        }),
    );
}

export function mergeCreationTaskObservations(observed: Map<string, PersistedCreationTask>, tasks: PersistedCreationTask[], pendingTaskIds: readonly string[]) {
    const pending = new Set(pendingTaskIds);
    for (const id of observed.keys()) if (!pending.has(id)) observed.delete(id);
    for (const task of tasks) if (pending.has(task.id)) observed.set(task.id, task);
    return Array.from(observed.values());
}

export function applyRecoveredCreationResult(message: CreationMessage, resultUrls: string[], resultStorageKeys: string[], batchCount: number) {
    if (message.status === "cancelled") return message;
    const nextResultUrls = Array.from(new Set([...(message.resultUrls || []), ...resultUrls]));
    const nextStorageKeys = Array.from(new Set([...(message.resultStorageKeys || []), ...resultStorageKeys]));
    if (isCreationAgentMediaTask(message)) return { ...message, status: "done" as const, taskStatePending: undefined, error: undefined, generationErrorCode: undefined, resultUrls: nextResultUrls, resultStorageKeys: nextStorageKeys };
    if (message.mode === "video") return { ...message, status: "done" as const, content: "视频已生成", error: undefined, generationErrorCode: undefined, resultUrls: nextResultUrls, resultStorageKeys: nextStorageKeys };
    const projection = projectSmartCreationBatch({ total: message.batchTotal || batchCount, resultUrls: nextResultUrls, resultStorageKeys: nextStorageKeys, failedCount: message.batchFailedCount || 0 });
    return { ...message, ...projection, ...(message.submissionPending ? { status: "pending" as const } : {}), error: undefined, generationErrorCode: undefined };
}

export async function consumeCreationImageResults(runtime: CreationRuntime, task: GenerationTask, messageId: string, batchCount: number, updateMessage: (update: (message: CreationMessage) => CreationMessage) => Promise<unknown>, signal?: AbortSignal) {
    const materialized = await runtime.consumeGenerationTaskMessage(task, messageId, async ({ resultUrls, resultStorageKeys, effectKey }) => {
        await updateMessage((message) => runtime.applyGenerationConsumerEffect(message, effectKey, (current) => applyRecoveredCreationResult(current, resultUrls, resultStorageKeys, batchCount)).value);
    }, { signal });
    const urls = runtime.generationTaskMaterializedUrls(materialized);
    const storageKeys = runtime.generationTaskMaterializedStorageKeys(materialized);
    const results = Array.from({ length: Math.max(urls.length, storageKeys.length) }, (_, index) => ({ url: urls[index] || "", storageKey: storageKeys[index] || "" }));
    if (!results.length) throw new Error("图片结果资源不可用");
    return results;
}

export function projectCreationImageFailure(message: CreationMessage, batchTotal?: number) {
    if (batchTotal) return { ...message, ...projectSmartCreationBatch({ total: message.batchTotal || batchTotal, resultUrls: message.resultUrls || [], resultStorageKeys: message.resultStorageKeys || [], failedCount: (message.batchFailedCount || 0) + 1 }) };
    if (message.resultUrls?.length || message.resultStorageKeys?.length) return { ...message, status: "done" as const, content: "图片已生成", error: undefined, generationErrorCode: undefined };
    return { ...message, status: "error" as const, content: "生成失败" };
}

export function projectCreationTaskWaitFailure(message: CreationMessage, error: unknown, context: { cancelled: boolean; unmounted: boolean; boundTaskCount: number; batchSubmission?: boolean; batchTotal?: number; operation?: string }): CreationMessage {
    if (context.unmounted && context.boundTaskCount > 0) return message;
    if (context.cancelled && !context.batchSubmission) return { ...message, status: "cancelled", content: "已停止" };
    const next = message.mode === "image" ? projectCreationImageFailure(message, context.batchSubmission ? context.batchTotal : undefined) : { ...message, status: "error" as const, content: "生成失败" };
    if (!context.batchSubmission && next.status === "done") return next;
    return { ...next, error: generationErrorMessage(error), generationErrorCode: message.generationErrorCode || generationErrorCode(error), generationOperation: message.generationOperation || context.operation };
}

export function bindCreationSubmissionTask(message: CreationMessage, task: GenerationTask) {
    const taskIds = Array.from(new Set([...(message.taskIds || []), task.id]));
    const expected = message.mode === "image" ? message.batchTotal || Number(message.settings?.count) || 1 : 1;
    return { ...message, generationStage: task.stage, generationOperation: task.operation, generationErrorCode: task.errorCode, taskIds, clientOperationId: message.clientOperationId || task.clientOperationId, retryOf: task.retryOf, attemptGroupId: task.attemptGroupId, submissionPending: message.submissionPending && taskIds.length < expected ? true : undefined };
}

export async function recoverCreationGenerationSubmission(runtime: CreationRuntime, conversationId: string, message: CreationMessage, updateMessage: (update: (message: CreationMessage) => CreationMessage) => Promise<unknown>, signal?: AbortSignal) {
    if (!message.clientOperationId) throw new Error("缺少原提交记录，请先核对任务中心中的生成记录");
    const tasks = new Map<string, GenerationTask>();
    let updates = Promise.resolve<unknown>(undefined);
    let recoveryError: unknown;
    let recoveredFromStore = false;
    const expected = message.mode === "video" ? 1 : message.batchTotal || Number(message.settings?.count) || 0;
    const onTaskUpdate = (task: GenerationTask) => {
        tasks.set(task.id, task);
        updates = updates.then(() => updateMessage((current) => bindCreationSubmissionTask(current, task)));
    };
    await updateMessage((current) => ({ ...current, status: "pending", submissionPending: true, error: undefined, generationErrorCode: undefined }));
    try {
        const known = Array.from(new Set(message.taskIds || []));
        if (known.length) {
            const lookups = await Promise.allSettled(known.map(async (id) => {
                const task = await runtime.queryGenerationTask(id, { signal });
                if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
                onTaskUpdate(task);
            }));
            const failure = lookups.find((result) => result.status === "rejected");
            if (failure?.status === "rejected") throw failure.reason;
        }
        if (!expected || latestCreationTaskAttempts([...tasks.values()]).length < expected) {
            recoveredFromStore = true;
            const keys = message.mode === "video" ? [message.clientOperationId]
                : Number.isInteger(expected) && expected > 0 && expected <= 15 ? Array.from({ length: expected }, (_, index) => `${message.clientOperationId}:batch:${index}`) : undefined;
            await runtime.recoverGenerationSubmission(message.clientOperationId, { signal, keys, onTaskUpdate });
        }
    } catch (error) {
        recoveryError = error;
        throw error;
    } finally {
        await updates;
        if (signal?.aborted || (recoveryError instanceof DOMException && recoveryError.name === "AbortError")) throw recoveryError || new DOMException("Aborted", "AbortError");
        const pending = (recoveredFromStore && await runtime.hasPendingGenerationSubmission(message.clientOperationId)) || Boolean(recoveryError && !(recoveryError instanceof ApiError && recoveryError.reason === "generation_submission_rejected"));
        const contextual = [...tasks.values()].map((task) => ({ ...task, clientContext: { ...task.clientContext, conversationId, messageId: message.id, batchCount: task.clientContext?.batchCount || message.batchTotal || Number(message.settings?.count) || 1 } }));
        const persisted = await materializeCreationTaskResults(runtime, contextual, signal);
        await updateMessage((current) => {
            const conversation = { id: conversationId, title: "", updatedAt: current.createdAt, messages: [{ ...current, submissionPending: undefined }] };
            const recovered = reconcileCreationTaskMessages(runtime, [conversation], persisted)[0].messages[0];
            if (recoveryError && !pending) return projectCreationTaskWaitFailure(recovered, recoveryError, { cancelled: false, unmounted: false, boundTaskCount: recovered.taskIds?.length || 0 });
            return { ...recovered, submissionPending: pending || undefined, ...(pending ? { status: "pending" as const, error: undefined, generationErrorCode: undefined } : {}) };
        });
    }
}

// 重试只复核原消息的任务；查询或物化暂不可用时不能放行另一次生成。
export async function refreshCreationMessageTasks(runtime: CreationRuntime, conversation: CreationConversation, message: CreationMessage, signal?: AbortSignal) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const taskIds = Array.from(new Set(message.taskIds || []));
    if (!taskIds.length) return { conversation, canRetry: true, retryableTaskIds: [] as string[] };
    const tasks = await Promise.all(taskIds.map((id) => runtime.queryGenerationTask(id, { signal })));
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const persisted = await materializeCreationTaskResults(runtime, attachCreationTaskContexts(tasks, [conversation]), signal);
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const latest = latestCreationTaskAttempts(tasks);
    const safeToRetry = (task: GenerationTask) => !task.canRecoverMedia
        && !isGenerationTaskSubmissionUncertain(task) && task.errorCode !== "provider_submission_unknown"
        && task.diagnostic?.submissionOutcome !== "unknown" && task.diagnostic?.retryClass !== "reconcile_submission"
        && task.providerCancelStatus !== "requested" && task.providerCancelStatus !== "uncertain"
        && (!task.billing || task.billing.status === "settled" || task.billing.status === "refunded");
    const retryableTaskIds = latest.filter((task) => task.status === "failed" && safeToRetry(task)).map((task) => task.id);
    return {
        conversation: reconcileCreationTaskMessages(runtime, [conversation], persisted)[0],
        canRetry: retryableTaskIds.length > 0 || latest.length > 0 && latest.every((task) => task.status === "cancelled" && safeToRetry(task)),
        retryableTaskIds,
    };
}

/** 失败但后端没有确认任务失败（含旧版本未分类的失败）：作品可能已生成，应提供“重新获取结果”。 */
export function creationMessageNeedsResultSync(message: Pick<CreationMessage, "status" | "errorKind" | "taskIds"> & Partial<Pick<CreationMessage, "mode" | "error">>) {
    return message.status === "error" && Boolean(message.taskIds?.length) && (message.errorKind !== "task" || creationMessageMayHaveExternalVideoResult(message));
}

// 仍需用任务终态来收敛的媒体消息：生成中，或失败但后端没有确认失败。
function creationMediaMessageAwaitsTask(message: CreationMessage, revive: boolean) {
    if (message.role !== "assistant") return false;
    return revive || message.status === "pending" || creationMessageNeedsResultSync(message) || (message.status === "error" && message.batchFailedCount !== undefined);
}

const clearedCreationSyncState = { syncInterrupted: undefined, errorKind: undefined, mediaRecoverable: undefined } satisfies Partial<CreationMessage>;

/** 任务仍在进行：消息回到生成中，并刷新阶段与真实进度；没有变化时返回原对象，避免无谓重渲染与持久化。 */
function creationMessageWithObservedTask(message: CreationMessage, task: GenerationTask, preserveContent = false): CreationMessage {
    const progress = typeof task.progress === "number" && Number.isFinite(task.progress) ? Math.round(task.progress) : undefined;
    const unchanged =
        message.status === "pending" &&
        !message.syncInterrupted &&
        !message.error &&
        !message.generationErrorCode &&
        !message.errorKind &&
        !message.taskStatePending &&
        message.generationStatus === task.status &&
        message.generationStage === task.stage &&
        message.generationMediaStage === task.mediaStage &&
        message.generationProgress === progress;
    if (unchanged) return message;
    return {
        ...message,
        ...clearedCreationSyncState,
        taskStatePending: undefined,
        status: "pending",
        content: preserveContent || message.status === "pending" ? message.content : "",
        error: undefined,
        generationErrorCode: undefined,
        generationStatus: task.status,
        generationStage: task.stage,
        generationMediaStage: task.mediaStage,
        generationProgress: progress,
    };
}

type CreationTaskSlotStatus = NonNullable<CreationMessage["taskStatuses"]>[string];

function creationTaskRetryChain(task: GenerationTask, byId: Map<string, GenerationTask>) {
    const ids: string[] = [];
    let current: GenerationTask | undefined = task;
    while (current && !ids.includes(current.id)) {
        ids.push(current.id);
        current = current.retryOf ? byId.get(current.retryOf) : undefined;
    }
    return ids;
}

/** 每条交付槽位只保留最新一次尝试的状态，避免同一原任务的多次重试重复累计失败。 */
function creationTaskSlotStatuses(message: CreationMessage, matches: GenerationTask[], tasks: GenerationTask[]) {
    const byId = new Map(tasks.map((task) => [task.id, task]));
    const statuses = new Map<string, CreationTaskSlotStatus>(Object.entries(message.taskStatuses || {}));
    for (const task of matches) {
        const chain = creationTaskRetryChain(task, byId);
        const root = chain.at(-1) || task.id;
        for (const id of chain) statuses.delete(id);
        if (task.retryOf) statuses.delete(task.retryOf);
        statuses.delete(root);
        statuses.set(root, task.status);
    }
    return statuses;
}

function sameCreationTaskStatuses(left: CreationMessage["taskStatuses"], right: Map<string, CreationTaskSlotStatus>) {
    const current = Object.entries(left || {});
    return current.length === right.size && current.every(([id, status]) => right.get(id) === status);
}

function sameStringList(left: string[] | undefined, right: string[]) {
    const current = left || [];
    return current.length === right.length && current.every((value, index) => value === right[index]);
}

export function reconcileCreationTaskMessages(runtime: CreationRuntime, conversations: CreationConversation[], tasks: PersistedCreationTask[], options: { reviveMessageIds?: ReadonlySet<string> } = {}) {
    let changed = false;
    const next = conversations.map((conversation) => {
        let conversationChanged = false;
        let completedAt = conversation.updatedAt;
        const messages = conversation.messages.map((message) => {
            const taskIds = new Set(message.taskIds || []);
            const matched = tasks.filter((task) => taskIds.has(task.id) || Boolean(task.retryOf && taskIds.has(task.retryOf)) || Boolean(task.attemptGroupId && taskIds.has(task.attemptGroupId)) || (task.clientContext?.conversationId === conversation.id && task.clientContext.messageId === message.id));
            const matches = latestCreationTaskAttempts(matched)
                .sort((left, right) => (left.clientContext?.batchIndex || 0) - (right.clientContext?.batchIndex || 0));
            const active = matches.filter((task) => task.status === "queued" || task.status === "running");
            if (message.role === "assistant" && message.mode === "text") {
                const recovery = runtime.recoverCreationTextTask(message, matches);
                if (!recovery) {
                    // 恢复监听已重新拿到任务状态，连接中断提示可以收起；正文仍等任务终态一次性回填。
                    if (!message.syncInterrupted || !active.length) return message;
                    conversationChanged = true;
                    changed = true;
                    return { ...message, syncInterrupted: undefined };
                }
                completedAt = matches.reduce((latest, task) => (conversationTimestamp(task.updatedAt) > conversationTimestamp(latest) ? task.updatedAt : latest), completedAt);
                conversationChanged = true;
                changed = true;
                return { ...message, ...recovery, syncInterrupted: undefined };
            }
            const revive = Boolean(options.reviveMessageIds?.has(message.id));
            if (!creationMediaMessageAwaitsTask(message, revive)) return message;
            const expectedTaskCount = Math.max(0, ...matches.map((task) => task.clientContext?.batchCount || 0));
            if (!matches.length) return message;
            const statuses = creationTaskSlotStatuses(message, matches, tasks);
            const succeeded = matches.filter((task) => task.status === "succeeded");
            const resultUrls = Array.from(new Set([...(message.resultUrls || []), ...succeeded.flatMap(creationTaskResultUrls)]));
            const resultStorageKeys = Array.from(new Set([...(message.resultStorageKeys || []), ...succeeded.flatMap(creationTaskResultStorageKeys)]));
            const statusValues = [...statuses.values()];
            const succeededCount = statusValues.filter((status) => status === "succeeded").length;
            const failedCount = statusValues.filter((status) => status === "failed").length;
            const cancelledCount = statusValues.filter((status) => status === "cancelled").length;
            const terminalCount = succeededCount + failedCount + cancelledCount;
            const declaredTotal = message.batchTotal || expectedTaskCount || (message.mode === "image" ? Number(message.settings?.count) || 0 : 1);
            const total = Math.max(1, declaredTotal, statuses.size);
            // 没有明确批次大小时，submissionPending 不能被“只看到一个任务”误判为整批完成。
            const complete = declaredTotal > 0
                ? statuses.size >= declaredTotal || terminalCount >= declaredTotal
                : !message.submissionPending && statuses.size >= total;
            const nextTaskIds = Array.from(new Set([...(message.taskIds || []), ...matches.map((task) => task.id)]));
            const taskIdsChanged = nextTaskIds.length !== (message.taskIds || []).length || nextTaskIds.some((id, index) => id !== message.taskIds?.[index]);
            const taskStatuses = Object.fromEntries(statuses);
            const submissionPending = message.submissionPending && !complete;
            const submissionPendingChanged = Boolean(message.submissionPending) !== Boolean(submissionPending);
            const agentMediaTask = isCreationAgentMediaTask(message);
            const observed = active.length ? creationMessageWithObservedTask(message, active[0], agentMediaTask) : message;
            // 运行中的轮询只刷新阶段/进度；没有终态、结果或待确认状态变化时保持对象身份。
            const hasBatchChange =
                succeededCount !== (message.batchCompletedCount || 0) ||
                failedCount !== (message.batchFailedCount || 0) ||
                !sameStringList(message.resultUrls, resultUrls) ||
                !sameStringList(message.resultStorageKeys, resultStorageKeys) ||
                (terminalCount > 0 && !sameCreationTaskStatuses(message.taskStatuses, statuses));
            if (observed === message && !hasBatchChange && !submissionPendingChanged && !taskIdsChanged) return message;
            const nextMessage = { ...message, taskIds: nextTaskIds, taskStatuses, submissionPending: submissionPending || undefined };
            completedAt = matches.reduce((latest, task) => conversationTimestamp(task.updatedAt) > conversationTimestamp(latest) ? task.updatedAt : latest, completedAt);

            const projection = projectSmartCreationBatch({
                total,
                resultUrls,
                resultStorageKeys,
                failedCount,
            });
            if (agentMediaTask) {
                conversationChanged = true;
                changed = true;
                nextMessage.taskStatePending = undefined;
                if (active.length) {
                    return {
                        ...creationMessageWithObservedTask(nextMessage, active[0], true),
                        taskStatuses,
                        taskIds: nextTaskIds,
                        taskStatePending: undefined,
                        error: undefined,
                        generationErrorCode: undefined,
                    };
                }
                if (succeeded.length && (resultUrls.length || resultStorageKeys.length)) {
                    return { ...nextMessage, ...clearedCreationSyncState, status: "done" as const, ...(resultUrls.length ? { resultUrls } : {}), ...(resultStorageKeys.length ? { resultStorageKeys } : {}), error: undefined, generationErrorCode: undefined, taskStatePending: undefined, generationStatus: "succeeded" as const };
                }
                if (matches.every((task) => task.status === "cancelled")) {
                    return { ...nextMessage, ...clearedCreationSyncState, status: "cancelled" as const, error: undefined, generationErrorCode: undefined, taskStatePending: undefined, generationStatus: "cancelled" as const };
                }
                const unavailable = succeeded.find((task) => task.creationError) || succeeded[0];
                if (unavailable) {
                    return {
                        ...nextMessage,
                        ...clearedCreationSyncState,
                        status: "error" as const,
                        errorKind: "sync" as const,
                        error: "任务已结束，但生成结果暂时无法读取",
                        generationErrorCode: undefined,
                        taskStatePending: undefined,
                        generationStatus: "succeeded" as const,
                    };
                }
                const failed = matches.find((task) => task.status === "failed");
                return {
                    ...nextMessage,
                    ...clearedCreationSyncState,
                    status: "error" as const,
                    errorKind: "task" as const,
                    mediaRecoverable: matches.some((task) => task.status === "failed" && task.canRecoverMedia) || undefined,
                    error: generationErrorMessage(failed?.error || "任务已结束，但没有返回结果"),
                    generationErrorCode: undefined,
                    taskStatePending: undefined,
                    generationStatus: failed ? ("failed" as const) : message.generationStatus,
                    generationMediaStage: failed?.mediaStage,
                };
            }

            if (active.length || !complete) {
                const projected = active.length ? creationMessageWithObservedTask(nextMessage, active[0], agentMediaTask) : nextMessage;
                conversationChanged = true;
                changed = true;
                return {
                    ...projected,
                    ...clearedCreationSyncState,
                    status: "pending" as const,
                    ...(resultUrls.length ? { resultUrls } : {}),
                    ...(resultStorageKeys.length ? { resultStorageKeys } : {}),
                    batchCompletedCount: succeededCount,
                    batchFailedCount: failedCount,
                    content: message.mode === "image" && (resultUrls.length || failedCount) ? projection.content : projected.content,
                    error: undefined,
                    generationErrorCode: undefined,
                    taskStatePending: undefined,
                    submissionPending: submissionPending || undefined,
                };
            }
            if (resultUrls.length || resultStorageKeys.length) {
                const content = message.mode === "video" ? translate("create.status.videoGenerated") : projection.content;
                conversationChanged = true;
                changed = true;
                return {
                    ...nextMessage,
                    ...clearedCreationSyncState,
                    ...projection,
                    batchCompletedCount: succeededCount,
                    batchFailedCount: failedCount,
                    status: projection.status,
                    content,
                    error: undefined,
                    generationErrorCode: undefined,
                    taskStatePending: undefined,
                    generationStatus: projection.status === "done" ? ("succeeded" as const) : message.generationStatus,
                };
            }
            if (matches.every((task) => task.status === "cancelled")) {
                conversationChanged = true;
                changed = true;
                return { ...nextMessage, ...clearedCreationSyncState, status: "cancelled" as const, content: translate("create.status.stopped"), error: undefined, generationErrorCode: undefined, taskStatePending: undefined, generationStatus: "cancelled" as const };
            }
            // 任务成功但结果没能载入（资源化失败）不是生成失败：保留“重新获取结果”，不引导重新付费生成。
            const unavailable = succeeded.find((task) => task.creationError) || succeeded[0];
            const failed = matches.find((task) => task.status === "failed");
            if (unavailable) {
                if (unavailable.creationError && (message.syncInterrupted || message.status === "error")) {
                    conversationChanged = true;
                    changed = true;
                    return {
                        ...nextMessage,
                        ...clearedCreationSyncState,
                        status: "error" as const,
                        content: translate("create.status.failed"),
                        errorKind: "sync" as const,
                        error: generationErrorMessage(unavailable.creationError),
                        generationErrorCode: undefined,
                        taskStatePending: undefined,
                        generationStatus: "succeeded" as const,
                    };
                }
                conversationChanged = true;
                changed = true;
                return {
                    ...nextMessage,
                    ...clearedCreationSyncState,
                    status: "pending" as const,
                    resultUrls: [],
                    batchCompletedCount: succeededCount,
                    batchFailedCount: failedCount,
                    content: message.mode === "image" ? projection.content : message.content,
                    error: undefined,
                    generationErrorCode: undefined,
                    taskStatePending: undefined,
                };
            }
            if (projection.status !== "error") {
                conversationChanged = true;
                changed = true;
                return { ...nextMessage, ...projection, ...clearedCreationSyncState, error: undefined, generationErrorCode: undefined };
            }
            conversationChanged = true;
            changed = true;
            return {
                ...nextMessage,
                ...clearedCreationSyncState,
                status: "error" as const,
                content: translate("create.status.failed"),
                errorKind: "task" as const,
                batchCompletedCount: succeededCount,
                batchFailedCount: failedCount,
                mediaRecoverable: matches.some((task) => task.status === "failed" && task.canRecoverMedia) || undefined,
                error: generationErrorMessage(failed?.error || translate("create.conversation.noResult")),
                generationErrorCode: undefined,
                taskStatePending: undefined,
                generationStatus: failed ? ("failed" as const) : message.generationStatus,
                generationMediaStage: failed?.mediaStage,
            };
        });
        return conversationChanged ? { ...conversation, messages, updatedAt: completedAt } : conversation;
    });
    return changed ? next : conversations;
}

// 重试只替换同一原任务的一次尝试，不能当作新的批次交付槽位。
function latestCreationTaskAttempts<T extends GenerationTask>(tasks: T[]): T[] {
    const byId = new Map(tasks.map((task) => [task.id, task]));
    const superseded = new Set(tasks.flatMap((task) => task.retryOf ? [task.retryOf] : []));
    const latest = new Map<string, T>();
    for (const task of tasks) {
        if (superseded.has(task.id)) continue;
        let root = task.id;
        let current: T | undefined = task;
        const visited = new Set<string>();
        while (current?.retryOf && !visited.has(current.id)) {
            visited.add(current.id);
            root = current.retryOf;
            current = byId.get(root);
        }
        const previous = latest.get(root);
        if (!previous || conversationTimestamp(task.createdAt) >= conversationTimestamp(previous.createdAt)) latest.set(root, task);
    }
    return [...latest.values()];
}

function creationTaskResultUrls(task: PersistedCreationTask) {
    if (task.creationResultUrls?.length) return task.creationResultUrls;
    return [];
}

function creationTaskResultStorageKeys(task: PersistedCreationTask) {
    if (task.creationResultStorageKeys?.length) return task.creationResultStorageKeys;
    return [];
}

export function conversationTimestamp(value: string) {
    const timestamp = new Date(value).getTime();
    return Number.isFinite(timestamp) ? timestamp : 0;
}
