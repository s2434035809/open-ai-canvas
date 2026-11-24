import { useCallback, useEffect, useRef, useState } from "react";

import { useApplicationPluginAdmission } from "@/components/plugins/require-application-plugin";
import { cancelDesignAgentRun, designAgentModelSelection, designShellCanvasId, DESIGN_AGENT_MAX_CREDITS, runDesignAgent, type DesignAgentEvent, type DesignAgentRunResult } from "@/lib/design/agent";
import type { DesignPage } from "@/lib/design/contracts";
import {
    createAgentRun,
    decideAgentApproval,
    subscribeAgentEvents,
    type AgentCreationAttachment,
    type AgentCreationContextEntry,
    type AgentEvent,
    type AgentOutputPreference,
    type AgentPermissionMode,
    type AgentReasoningMode,
    type AgentRun,
    type CreateAgentRunInput,
} from "@/services/api/agent";
import { resourceIdFromStorageKey, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { designModelsByCapability, pickDefaultDesignModel } from "./capabilities";

export type DesignXiaoyingEvent =
    | { kind: "assistant"; text: string }
    | { kind: "reasoning"; text: string }
    | { kind: "tool"; toolName: string; label: string; ok: boolean; status: "started" | "completed" | "failed" }
    | { kind: "approval"; approval: NonNullable<AgentRun["approval"]> }
    | { kind: "status"; status: AgentRun["status"]; failureMessage?: string };

export type DesignXiaoyingInput = {
    prompt: string;
    surface?: "creation" | "canvas";
    documentId?: string;
    canvasId?: string;
    sessionId?: string;
    selectedModel?: string;
    page?: DesignPage;
    attachments?: AgentCreationAttachment[];
    creationContext?: AgentCreationContextEntry[];
    pinnedSkillIds?: string[];
    reasoningMode?: AgentReasoningMode;
    outputPreference?: AgentOutputPreference;
    permissionMode?: AgentPermissionMode;
    attachmentMode?: "replace" | "inherit" | "append";
    maxGenerationTasks?: number;
    maxVideoSeconds?: number;
    mediaSettings?: CreateAgentRunInput["mediaSettings"];
    signal?: AbortSignal;
    onRunCreated?: (run: AgentRun) => void;
    onEvent?: (event: DesignXiaoyingEvent) => void;
    onProgress?: (stage: string) => void;
};

export type DesignXiaoyingResult = {
    runId?: string;
    sessionId?: string;
    status: AgentRun["status"];
    summary: string;
    assistantText: string;
    reasoning: string;
    failureMessage: string;
    events: DesignXiaoyingEvent[];
    layoutOptions: DesignAgentRunResult["layoutOptions"];
    approval?: AgentRun["approval"];
};

export type DesignXiaoyingResumeOptions = {
    signal?: AbortSignal;
    onEvent?: (event: DesignXiaoyingEvent) => void;
};

const TERMINAL_AGENT_STATUSES = new Set<AgentRun["status"]>(["completed", "failed", "cancelled", "rejected", "waiting_approval"]);

function eventText(event: AgentEvent) {
    return typeof event.payload.text === "string" ? event.payload.text : "";
}

function eventToolName(event: AgentEvent) {
    return typeof event.payload.toolName === "string" ? event.payload.toolName : "";
}

/** 快照事件携带全量文本；为空时保留已累积的流式内容，避免清掉气泡。 */
function mergeSnapshot(current: string, snapshot: string) {
    return snapshot ? snapshot : current;
}

/** Resume from the last persisted server sequence; synthetic snapshot events never advance this cursor. */
export function designAgentRunEventCursor(run: AgentRun) {
    if (Number.isSafeInteger(run.latestSeq) && (run.latestSeq || 0) >= 0) return run.latestSeq || 0;
    return Math.max(0, ...(run.events || []).map((event) => (Number.isSafeInteger(event.seq) && event.seq > 0 ? event.seq : 0)));
}

function initialRunText(run: AgentRun, types: string[]) {
    let value = "";
    for (const event of [...(run.events || [])].sort((left, right) => left.seq - right.seq)) {
        if (event.seq <= 0 || !types.includes(event.type)) continue;
        const next = eventText(event);
        if (!next) continue;
        if (event.type.endsWith("_delta")) value += next;
        else if (next.length >= value.length) value = next;
    }
    return value;
}

export function designAgentRunInitialContent(run: AgentRun) {
    const assistant = initialRunText(run, ["assistant_delta", "assistant_message", "assistant_snapshot"]);
    const reasoning = initialRunText(run, ["reasoning_delta", "reasoning_message"]);
    return {
        assistant: run.activeMessage?.text && run.activeMessage.text.length > assistant.length ? run.activeMessage.text : assistant,
        reasoning,
    };
}

function detachedAgentRunResult(run: AgentRun): DesignXiaoyingResult {
    const content = designAgentRunInitialContent(run);
    return {
        runId: run.id,
        sessionId: run.sessionId,
        status: run.status,
        summary: content.assistant,
        assistantText: content.assistant,
        reasoning: content.reasoning,
        failureMessage: run.failureMessage || "",
        events: [],
        layoutOptions: [],
        approval: run.approval,
    };
}

function mapDesignEvent(event: DesignAgentEvent): DesignXiaoyingEvent {
    if (event.kind === "tool") return { kind: "tool", toolName: event.toolName, label: event.label, ok: event.ok, status: event.status };
    return event;
}

/** Upload a local media attachment to the host resource service for Cloud Agent use. */
export async function uploadDesignAgentAttachment(file: File, role: AgentCreationAttachment["role"] = "reference", signal?: AbortSignal): Promise<AgentCreationAttachment> {
    const kind = file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : null;
    if (!kind) throw new Error("小影附件仅支持图片、视频或音频文件。");
    const resource = await uploadResourceFile(file, kind, { fileName: file.name, signal });
    return {
        resourceId: resource.id,
        storageKey: resourceStorageKey(resource.id) as `resource:${string}`,
        kind,
        role,
        name: file.name,
    };
}

export async function uploadDesignAgentImageUrl(url: string, name: string, role: AgentCreationAttachment["role"] = "reference", signal?: AbortSignal): Promise<AgentCreationAttachment | null> {
    const trimmed = url.trim();
    if (!trimmed) return null;
    const resourceId = resourceIdFromStorageKey(trimmed) || trimmed.match(/\/api\/resources\/([\w-]+)\/file/)?.[1];
    if (resourceId) {
        return { resourceId, storageKey: resourceStorageKey(resourceId) as `resource:${string}`, kind: "image", role, name: name || "参考图" };
    }
    const isExternal = /^https?:\/\//i.test(trimmed) && (typeof window === "undefined" || !trimmed.startsWith(window.location.origin));
    const fetchUrl = isExternal ? `/api/design/media-proxy?url=${encodeURIComponent(trimmed)}` : trimmed;
    try {
        const response = await fetch(fetchUrl, { signal, credentials: "include" });
        if (!response.ok) return null;
        const blob = await response.blob();
        if (!blob.size) return null;
        const file = new File([blob], name || "reference.png", { type: blob.type && blob.type.startsWith("image/") ? blob.type : "image/png" });
        return await uploadDesignAgentAttachment(file, role, signal);
    } catch (cause) {
        if (signal?.aborted) throw cause;
        return null;
    }
}

/** Shared Cloud Agent adapter for the design workspace's creation and document surfaces. */
export function useDesignXiaoying() {
    const config = useEffectiveConfig();
    const verifyAdmission = useApplicationPluginAdmission();
    const [events, setEvents] = useState<DesignXiaoyingEvent[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [status, setStatus] = useState<"idle" | "running" | "completed" | "error" | "cancelled" | "rejected" | "waiting_approval">("idle");
    const pending = useRef<AbortController | null>(null);
    const unsubscribe = useRef<(() => void) | null>(null);
    const detachPending = useRef<(() => void) | null>(null);
    const models = designModelsByCapability(config, "text");

    const stop = useCallback(() => {
        const controller = pending.current;
        if (!controller) return;
        controller.abort();
        // The active surface owns cancellation: creation cancels and settles its
        // SSE promise below; the document adapter does the same in runDesignAgent.
    }, []);

    useEffect(
        () => () => {
            if (detachPending.current) detachPending.current();
            else pending.current?.abort();
            unsubscribe.current?.();
        },
        [],
    );

    const run = useCallback(
        async (input: DesignXiaoyingInput): Promise<DesignXiaoyingResult> => {
            if (input.surface === "canvas" && (!input.documentId?.trim() || !input.page)) {
                const error = new Error("画布小影调用必须提供 documentId 和 page。");
                setError(error.message);
                setStatus("error");
                throw error;
            }
            if (pending.current) throw new Error("小影已有一轮任务正在运行。");
            const controller = new AbortController();
            pending.current = controller;
            const abortFromCaller = () => controller.abort();
            input.signal?.addEventListener("abort", abortFromCaller, { once: true });
            if (input.signal?.aborted) controller.abort();
            unsubscribe.current = null;
            setEvents([]);
            setError("");
            setBusy(true);
            setStatus("running");
            const collectedEvents: DesignXiaoyingEvent[] = [];

            const emit = (event: DesignXiaoyingEvent) => {
                collectedEvents.push(event);
                setEvents((current) => [...current, event]);
                input.onEvent?.(event);
            };

            try {
                await verifyAdmission();
                if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
                const hasImageAttachment = Boolean(input.attachments?.some((item) => item.kind === "image"));
                const selectedModel = pickDefaultDesignModel(config, models, input.selectedModel, config.textModel, { requireVision: hasImageAttachment });
                if (!selectedModel || !models.includes(selectedModel)) throw new Error(models.length ? "请选择当前系统已配置的文本模型。" : "系统尚未配置可用于小影的文本模型，请联系管理员配置模型渠道。");

                if (input.surface === "canvas" && input.documentId && input.page) {
                    const result = await runDesignAgent({
                        documentId: input.documentId,
                        page: input.page,
                        config,
                        model: selectedModel,
                        prompt: input.prompt,
                        sessionId: input.sessionId,
                        attachments: input.attachments,
                        creationContext: input.creationContext,
                        pinnedSkillIds: input.pinnedSkillIds,
                        signal: controller.signal,
                        onProgress: input.onProgress,
                        onEvent: (event) => emit(mapDesignEvent(event)),
                    });
                    const finalStatus = result.status;
                    const mappedStatus =
                        finalStatus === "waiting_approval"
                            ? "waiting_approval"
                            : finalStatus === "completed"
                              ? "completed"
                              : finalStatus === "cancelled"
                                ? "cancelled"
                                : finalStatus === "rejected"
                                  ? "rejected"
                                  : finalStatus === "failed"
                                    ? "error"
                                    : "running";
                    if (finalStatus === "cancelled") emit({ kind: "status", status: "cancelled" });
                    const completed: DesignXiaoyingResult = {
                        ...result,
                        runId: result.runId,
                        sessionId: result.sessionId,
                        status: finalStatus,
                        failureMessage: finalStatus === "cancelled" ? "" : result.failureMessage,
                        assistantText: result.summary,
                        events: collectedEvents,
                        layoutOptions: result.layoutOptions,
                        approval: result.approval,
                    };
                    setStatus(mappedStatus);
                    if (result.failureMessage) setError(result.failureMessage);
                    return completed;
                }

                const selection = designAgentModelSelection(config, selectedModel);
                if (!selection) throw new Error("所选模型不是影策后台受管文本模型，请先选择一个系统配置模型。");
                const surface = input.surface || "creation";
                const canvasId = input.canvasId ?? (surface !== "creation" && input.documentId ? designShellCanvasId(input.documentId) : "");
                const request: CreateAgentRunInput = {
                    prompt: input.prompt.trim(),
                    surface,
                    canvasId,
                    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
                    permissionMode: input.permissionMode ?? "auto",
                    reasoningMode: input.reasoningMode ?? "off",
                    outputPreference: input.outputPreference ?? "concise",
                    contextScope: [],
                    budget: { maxCredits: DESIGN_AGENT_MAX_CREDITS, maxGenerationTasks: input.maxGenerationTasks ?? 0, ...(input.maxVideoSeconds ? { maxVideoSeconds: input.maxVideoSeconds } : {}) },
                    idempotencyKey: crypto.randomUUID(),
                    ...(input.attachmentMode ? { attachmentMode: input.attachmentMode } : {}),
                    ...(input.mediaSettings ? { mediaSettings: input.mediaSettings } : {}),
                    ...(input.attachments?.length ? { attachments: input.attachments } : {}),
                    ...(input.creationContext?.length ? { creationContext: input.creationContext } : {}),
                    ...(input.pinnedSkillIds?.length ? { pinnedSkillIds: input.pinnedSkillIds } : {}),
                    ...(selection.channelId ? { channelId: selection.channelId, channelModelKey: selection.channelModelKey, model: selection.channelModelKey } : { logicalModelId: selection.logicalModelId, model: selectedModel }),
                };
                if (!request.prompt) throw new Error("请输入希望小影完成的内容。");
                const created = await createAgentRun(request);
                input.onRunCreated?.(created.run);
                const activeRunId = created.run.id;
                let summary = "";
                let reasoning = "";
                let failureMessage = "";
                let approval: AgentRun["approval"] = created.run.approval;
                let activeStatus = created.run.status;

                const finalResult = await new Promise<DesignXiaoyingResult>((resolve) => {
                    let settled = false;
                    const finish = () => {
                        if (settled) return;
                        settled = true;
                        detachPending.current = null;
                        controller.signal.removeEventListener("abort", abortAndFinish);
                        unsubscribe.current?.();
                        unsubscribe.current = null;
                        resolve({ runId: activeRunId, sessionId: created.run.sessionId || input.sessionId, status: activeStatus, summary, assistantText: summary, reasoning, failureMessage, events: [...collectedEvents], layoutOptions: [], approval });
                    };
                    detachPending.current = finish;
                    const abortAndFinish = () => {
                        void (async () => {
                            try {
                                await cancelDesignAgentRun(activeRunId);
                                if (settled) return;
                                activeStatus = "cancelled";
                                failureMessage = "";
                            } catch (cause) {
                                if (settled) return;
                                activeStatus = "failed";
                                failureMessage = `停止失败：${cause instanceof Error ? cause.message : "后端取消请求失败"}`;
                            }
                            emit({ kind: "status", status: activeStatus, ...(failureMessage ? { failureMessage } : {}) });
                            finish();
                        })();
                    };
                    const teardown = subscribeAgentEvents(
                        activeRunId,
                        (event) => {
                            const payload = event.payload;
                            if (event.type === "assistant_delta") {
                                const text = eventText(event);
                                if (text) {
                                    summary += text;
                                    emit({ kind: "assistant", text: summary });
                                }
                            } else if (event.type === "assistant_message") {
                                const next = mergeSnapshot(summary, eventText(event));
                                if (next && next !== summary) {
                                    summary = next;
                                    emit({ kind: "assistant", text: summary });
                                }
                            } else if (event.type === "reasoning_delta") {
                                const text = eventText(event);
                                if (text) {
                                    reasoning += text;
                                    emit({ kind: "reasoning", text: reasoning });
                                }
                            } else if (event.type === "reasoning_message") {
                                const next = mergeSnapshot(reasoning, eventText(event));
                                if (next && next !== reasoning) {
                                    reasoning = next;
                                    emit({ kind: "reasoning", text: reasoning });
                                }
                            } else if (["tool_started", "tool_completed", "tool_failed"].includes(event.type)) {
                                const toolName = eventToolName(event);
                                const status = event.type === "tool_started" ? "started" : event.type === "tool_failed" ? "failed" : "completed";
                                emit({ kind: "tool", toolName, label: toolName || "工具步骤", ok: status !== "failed", status });
                            } else if (event.type === "approval_required" || event.type === "approval_requested") {
                                const candidate = payload.approval;
                                if (candidate && typeof candidate === "object") {
                                    approval = candidate as AgentRun["approval"];
                                    emit({ kind: "approval", approval: approval! });
                                }
                            } else if (event.type === "run_failed") {
                                failureMessage = typeof payload.text === "string" ? payload.text : "小影运行失败";
                            } else if (event.type === "run_status") {
                                const next = typeof payload.status === "string" ? (payload.status as AgentRun["status"]) : activeStatus;
                                const prevStatus = activeStatus;
                                activeStatus = next;
                                if (payload.approval && typeof payload.approval === "object") {
                                    approval = payload.approval as AgentRun["approval"];
                                    emit({ kind: "approval", approval: approval! });
                                }
                                if (typeof payload.failureMessage === "string" && payload.failureMessage) failureMessage = payload.failureMessage;
                                if (next !== prevStatus || Boolean(failureMessage) || TERMINAL_AGENT_STATUSES.has(next)) {
                                    emit({ kind: "status", status: activeStatus, ...(failureMessage ? { failureMessage } : {}) });
                                }
                                if (TERMINAL_AGENT_STATUSES.has(activeStatus)) finish();
                            }
                        },
                        {
                            onError: (cause) => {
                                failureMessage = cause instanceof Error ? cause.message : "小影事件流中断";
                                activeStatus = "failed";
                                emit({ kind: "status", status: activeStatus, failureMessage });
                                finish();
                            },
                        },
                    );
                    unsubscribe.current = teardown;
                    controller.signal.addEventListener("abort", abortAndFinish, { once: true });
                    if (approval) emit({ kind: "approval", approval });
                    if (controller.signal.aborted) {
                        abortAndFinish();
                    } else if (TERMINAL_AGENT_STATUSES.has(created.run.status)) {
                        if (created.run.failureMessage) failureMessage = created.run.failureMessage;
                        finish();
                    }
                });
                if (finalResult.status === "failed") {
                    setError(finalResult.failureMessage || "小影运行失败");
                    setStatus("error");
                } else if (finalResult.status === "cancelled") setStatus("cancelled");
                else if (finalResult.status === "waiting_approval") setStatus("waiting_approval");
                else if (finalResult.status === "rejected") setStatus("rejected");
                else if (finalResult.status === "queued" || finalResult.status === "running") setStatus("running");
                else setStatus("completed");
                return finalResult;
            } catch (cause) {
                if (controller.signal.aborted || (cause instanceof Error && cause.name === "AbortError")) {
                    setStatus("cancelled");
                    return { sessionId: input.sessionId, status: "cancelled", summary: "", assistantText: "", reasoning: "", failureMessage: "", events: [...collectedEvents], layoutOptions: [] };
                }
                const message = cause instanceof Error ? cause.message : "小影调用失败";
                setError(message);
                setStatus("error");
                throw cause;
            } finally {
                input.signal?.removeEventListener("abort", abortFromCaller);
                if (pending.current === controller) pending.current = null;
                setBusy(false);
            }
        },
        [config, models, verifyAdmission],
    );

    const resume = useCallback(
        async (run: AgentRun, options: DesignXiaoyingResumeOptions = {}): Promise<DesignXiaoyingResult> => {
            if (options.signal?.aborted) return detachedAgentRunResult(run);
            if (pending.current) throw new Error("小影已有一轮任务正在运行。");
            const controller = new AbortController();
            pending.current = controller;
            let detachRequested = false;
            const detachFromCaller = () => {
                detachRequested = true;
                if (pending.current === controller) detachPending.current?.();
            };
            options.signal?.addEventListener("abort", detachFromCaller, { once: true });
            setEvents([]);
            setError("");
            setBusy(true);
            setStatus("running");
            const collectedEvents: DesignXiaoyingEvent[] = [];
            const emit = (event: DesignXiaoyingEvent) => {
                collectedEvents.push(event);
                setEvents((current) => [...current, event]);
                options.onEvent?.(event);
            };

            try {
                await verifyAdmission();
                if (options.signal?.aborted) {
                    setStatus(
                        run.status === "failed" ? "error" : run.status === "cancelled" ? "cancelled" : run.status === "rejected" ? "rejected" : run.status === "waiting_approval" ? "waiting_approval" : run.status === "completed" ? "completed" : "running",
                    );
                    return detachedAgentRunResult(run);
                }
                if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
                let summary = designAgentRunInitialContent(run).assistant;
                let reasoning = designAgentRunInitialContent(run).reasoning;
                let failureMessage = run.failureMessage || "";
                let approval = run.approval;
                let activeStatus = run.status;
                const result = await new Promise<DesignXiaoyingResult>((resolve) => {
                    let settled = false;
                    const finish = () => {
                        if (settled) return;
                        settled = true;
                        controller.signal.removeEventListener("abort", abortAndCancel);
                        options.signal?.removeEventListener("abort", detachFromCaller);
                        unsubscribe.current?.();
                        unsubscribe.current = null;
                        detachPending.current = null;
                        resolve({ runId: run.id, sessionId: run.sessionId, status: activeStatus, summary, assistantText: summary, reasoning, failureMessage, events: [...collectedEvents], layoutOptions: [], approval });
                    };
                    const detach = finish;
                    const abortAndCancel = () => {
                        void (async () => {
                            try {
                                await cancelDesignAgentRun(run.id);
                                if (settled) return;
                                activeStatus = "cancelled";
                                failureMessage = "";
                            } catch (cause) {
                                if (settled) return;
                                activeStatus = "failed";
                                failureMessage = `停止失败：${cause instanceof Error ? cause.message : "后端取消请求失败"}`;
                            }
                            emit({ kind: "status", status: activeStatus, ...(failureMessage ? { failureMessage } : {}) });
                            finish();
                        })();
                    };
                    detachPending.current = detach;
                    const cursor = designAgentRunEventCursor(run);
                    if (summary) emit({ kind: "assistant", text: summary });
                    if (reasoning) emit({ kind: "reasoning", text: reasoning });
                    detachPending.current = detach;
                    const teardown = subscribeAgentEvents(
                        run.id,
                        (event) => {
                            const payload = event.payload;
                            if (event.type === "assistant_delta") {
                                const text = eventText(event);
                                if (text) {
                                    summary += text;
                                    emit({ kind: "assistant", text: summary });
                                }
                            } else if (event.type === "assistant_message" || event.type === "assistant_snapshot") {
                                const text = eventText(event);
                                if (text && text.length >= summary.length) {
                                    summary = text;
                                    emit({ kind: "assistant", text: summary });
                                }
                            } else if (event.type === "reasoning_delta") {
                                const text = eventText(event);
                                if (text) {
                                    reasoning += text;
                                    emit({ kind: "reasoning", text: reasoning });
                                }
                            } else if (event.type === "reasoning_message") {
                                const text = eventText(event);
                                if (text && text.length >= reasoning.length) {
                                    reasoning = text;
                                    emit({ kind: "reasoning", text: reasoning });
                                }
                            } else if (["tool_started", "tool_completed", "tool_failed"].includes(event.type)) {
                                const toolName = eventToolName(event);
                                const status = event.type === "tool_started" ? "started" : event.type === "tool_failed" ? "failed" : "completed";
                                emit({ kind: "tool", toolName, label: toolName || "工具步骤", ok: status !== "failed", status });
                            } else if (event.type === "approval_required" || event.type === "approval_requested") {
                                const candidate = payload.approval;
                                if (candidate && typeof candidate === "object") {
                                    approval = candidate as AgentRun["approval"];
                                    emit({ kind: "approval", approval: approval! });
                                }
                            } else if (event.type === "run_failed") {
                                failureMessage = typeof payload.text === "string" ? payload.text : "小影运行失败";
                            } else if (event.type === "run_status") {
                                const next = typeof payload.status === "string" ? (payload.status as AgentRun["status"]) : activeStatus;
                                activeStatus = next;
                                if (payload.approval && typeof payload.approval === "object") {
                                    approval = payload.approval as AgentRun["approval"];
                                    emit({ kind: "approval", approval: approval! });
                                }
                                if (typeof payload.failureMessage === "string" && payload.failureMessage) failureMessage = payload.failureMessage;
                                emit({ kind: "status", status: activeStatus, ...(failureMessage ? { failureMessage } : {}) });
                                if (TERMINAL_AGENT_STATUSES.has(activeStatus)) finish();
                            }
                        },
                        {
                            after: cursor,
                            onError: (cause) => {
                                failureMessage = cause instanceof Error ? cause.message : "小影事件流中断";
                                activeStatus = "failed";
                                emit({ kind: "status", status: activeStatus, failureMessage });
                                finish();
                            },
                        },
                    );
                    unsubscribe.current = teardown;
                    controller.signal.addEventListener("abort", abortAndCancel, { once: true });
                    if (approval) emit({ kind: "approval", approval });
                    if (detachRequested || options.signal?.aborted) detach();
                    else if (TERMINAL_AGENT_STATUSES.has(run.status)) finish();
                });
                if (result.status === "failed") {
                    setError(result.failureMessage || "小影运行失败");
                    setStatus("error");
                } else if (result.status === "cancelled") setStatus("cancelled");
                else if (result.status === "waiting_approval") setStatus("waiting_approval");
                else if (result.status === "rejected") setStatus("rejected");
                else if (result.status === "completed") setStatus("completed");
                return result;
            } catch (cause) {
                if (controller.signal.aborted || (cause instanceof Error && cause.name === "AbortError")) {
                    setStatus("cancelled");
                    return { runId: run.id, sessionId: run.sessionId, status: "cancelled", summary: "", assistantText: "", reasoning: "", failureMessage: "", events: [...collectedEvents], layoutOptions: [], approval: run.approval };
                }
                const message = cause instanceof Error ? cause.message : "小影恢复调用失败";
                setError(message);
                setStatus("error");
                throw cause;
            } finally {
                options.signal?.removeEventListener("abort", detachFromCaller);
                if (pending.current === controller) pending.current = null;
                setBusy(false);
            }
        },
        [verifyAdmission],
    );

    const decideApproval = useCallback(
        async (runId: string, approvalId: string, decision: "approve" | "reject") => {
            await verifyAdmission();
            return decideAgentApproval(runId, approvalId, decision);
        },
        [verifyAdmission],
    );

    const detach = useCallback(() => {
        detachPending.current?.();
    }, []);

    return { config, models, busy, error, status, events, run, resume, stop, detach, decideApproval };
}
