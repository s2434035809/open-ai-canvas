import { hasSkillLibraryAccess } from "@/lib/skill-access";
import { compactApiParams, http, apiBaseURL, ApiError } from "@/services/api/request";
import { consumeTaskTextStream, createTaskTextStreamParser } from "@/services/api/task-text-stream";
import { assertCurrentUserSession, captureUserSession, isUserSessionInvalidated } from "@/lib/user-scope";

export type AgentPermissionMode = "read_only" | "auto" | "request_approval";
export type AgentOutputPreference = "concise" | "detailed";
export type AgentReasoningMode = import("@/lib/text-thinking").ThinkingRequest;
export type AgentMediaSettings = {
    logicalModelId?: string;
    channelId?: string;
    channelModelKey?: string;
    size: string;
    imageResolution?: string;
    imageParameters?: string;
    quality: string;
    durationSeconds?: number;
    videoGenerateAudio?: boolean;
    videoWatermark?: boolean;
    videoArkPrivateAssetUpload?: boolean;
};
export type AgentModelSelection = { logicalModelId: string; channelId?: never; channelModelKey?: never } | { logicalModelId?: never; channelId: string; channelModelKey: string };
export type AgentCreationAttachment = { resourceId: string; storageKey: `resource:${string}`; kind: "image" | "video" | "audio"; role: "product" | "reference" | "competitor" | "style" | "source" | "person"; name: string; turnIndex?: number };
export type AgentMediaChoice = { selection: AgentModelSelection; selectionMode?: "preferred" | "fixed"; parameterMode: "auto" | "manual"; size?: string; imageResolution?: string; quality?: string; durationSeconds?: number; count?: number };
export type AgentRunMediaSettings = { image?: AgentMediaChoice; video?: AgentMediaChoice };

/**
 * 审批决策接口只接受这组生成参数：它们由用户在本机审批卡里编辑，服务端按同一套
 * 模型能力契约重新解析（见后端 CloudAgentMediaSettings）。generate_media 的其余
 * 参数（prompt、referenceNodeIds、nodeId、snapshotHash、title 等）是服务端持有的
 * 生成意图，客户端回传会被请求体的 DisallowUnknownFields 判为 400。
 */
export const AGENT_MEDIA_SETTING_KEYS = ["logicalModelId", "channelId", "channelModelKey", "size", "imageResolution", "imageParameters", "quality", "durationSeconds", "videoGenerateAudio", "videoWatermark", "videoArkPrivateAssetUpload"] as const;

/** 只保留审批接口白名单字段；undefined 不落键，保持请求体最小。 */
export function normalizeAgentMediaSettings(settings: AgentMediaSettings | undefined): AgentMediaSettings | undefined {
    if (!settings) return undefined;
    const normalized: Record<string, unknown> = {};
    for (const key of AGENT_MEDIA_SETTING_KEYS) {
        const value = settings[key];
        if (value !== undefined) normalized[key] = value;
    }
    return normalized as AgentMediaSettings;
}

/** 提交体与所选设置是否一致：重试确认用它，避免把别的字段差异当成同一次成功。 */
export function agentMediaSettingsEqual(left: AgentMediaSettings | undefined, right: AgentMediaSettings | undefined): boolean {
    return JSON.stringify(normalizeAgentMediaSettings(left) ?? null) === JSON.stringify(normalizeAgentMediaSettings(right) ?? null);
}
export type AgentProfileScope = "user" | "project" | "canvas";

export type AgentProfileLayer = {
    scope: AgentProfileScope;
    projectId?: string;
    canvasId?: string;
    content: string;
    revision: number;
    hash: string;
};

export type AgentProfileView = {
    revision: string;
    hash: string;
    layers: AgentProfileLayer[];
};

export type AgentContextSelection = {
    surface?: string;
    scopes?: string[];
    canvasId?: string;
    projectId?: string;
};

export type AgentSessionStatus = "active" | string;

export type AgentSession = {
    id: string;
    title?: string;
    surface: string;
    lastSurface?: string;
    status: AgentSessionStatus;
    revision: number;
    createdAt: string;
    updatedAt: string;
};

export type AgentApprovalPreviewOperation =
    | "add_node"
    | "update_node"
    | "connect_nodes"
    | "arrange_nodes"
    | "generate_media"
    | "generate_media_item"
    | "build_board"
    | "create_storyboard"
    | "edit_storyboard"
    | "create_character"
    | "plan_step"
    | "adopt_drama_media"
    | "update_drama_shot"
    | "update_drama_settings"
    | "create_drama_episode"
    | "update_drama_chapter"
    | "update_channel"
    | "page_control"
    | "create_canvas"
    | "previs_scene_create"
    | "previs_apply_patch";

export type AgentApprovalPreviewItem = {
    operation: AgentApprovalPreviewOperation;
    nodeId?: string;
    nodeTitle?: string;
    resultTitle?: string;
    nodeType?: string;
    nodeTypeLabel?: string;
    targetNodeId?: string;
    targetNodeTitle?: string;
    targetNodeType?: string;
    fields?: string[];
    details?: string[];
    summary: string;
};

export type AgentApprovalPreview = {
    kind: string;
    title: string;
    description: string;
    items: AgentApprovalPreviewItem[];
};

export type AgentApproval = {
    modelName?: string;
    approvalId: string;
    call: { id: string; function: { name: string; arguments: string } };
    callHash?: string;
    preview?: AgentApprovalPreview;
    decision?: "approve" | "reject";
    reason?: string;
};

export type AgentRun = {
    retry?: { runId: string; taskId?: string; taskIds?: string[] };
    pageContext?: import("@/lib/agent-page-context").AgentPageContext;
    pendingPageObservation?: {
        callId: string;
        tool: string;
        action: string;
        arguments?: string;
        result?: Record<string, unknown>;
    };
    id: string;
    idempotencyKey?: string;
    sessionId?: string;
    conversationId?: string;
    userPrompt?: string;
    parentId?: string;
    canvasId: string;
    surface?: string;
    contextSelection?: AgentContextSelection;
    status: "queued" | "running" | "waiting_approval" | "waiting_user" | "completed" | "failed" | "cancelled" | "rejected";
    permissionMode: AgentPermissionMode;
    revision?: number;
    cleanupPending?: boolean;
    failureMessage?: string;
    model?: string;
    createdAt: string;
    updatedAt: string;
    skills?: Array<{ id: string; name: string; version: string; hash: string }>;
    readableSkillCount?: number;
    events?: AgentEvent[];
    latestSeq?: number;
    eventSeqBase?: number;
    eventCount?: number;
    eventsTruncated?: boolean;
    spentCredits?: number;
    step?: number;
    activeMessage?: { messageId: string; text: string };
    attachments?: AgentCreationAttachment[];
    creationContextMessageIds?: string[];
    approval?: AgentApproval;
};

export type AgentConversationSummary = {
    id: string;
    canvasId: string;
    title: string;
    latestRunId: string;
    status: AgentRun["status"];
    revision: number;
    cleanupPending?: boolean;
    createdAt: string;
    updatedAt: string;
};

export type AgentEvent = {
    eventId: string;
    runId: string;
    seq: number;
    type: string;
    payload: Record<string, unknown>;
    createdAt: string;
    /** Local delivery order for synthetic snapshot events; never used as a resume cursor. */
    localSeq?: number;
};

/** 事件流本身不是 http 封装请求，单独保留状态码供 UI 区分旧后端/失效轮次。 */
export class AgentStreamError extends Error {
    readonly status: number;

    constructor(status: number) {
        super(`Agent 事件流不可用 (${status})`);
        this.name = "AgentStreamError";
        this.status = status;
    }
}

export type AgentCreationContextEntry = {
    messageId?: string;
    role: "user" | "assistant";
    mode: "image" | "video" | "text";
    content?: string;
    taskIds?: string[];
    resourceIds?: string[];
};

export type CreateAgentRunInput = {
    creationContext?: AgentCreationContextEntry[];
    latestVisibleResult?: { messageId: string; taskIds: string[] };
    retry?: { runId: string; taskId?: string; taskIds?: string[] };
    pageContext?: import("@/lib/agent-page-context").AgentPageContext;
    reasoningMode?: AgentReasoningMode;
    profileRevision?: string;
    sessionId?: string;
    surface?: string;
    /** 空字符串 = 平台级对话（未进入画布），后端不开放画布工具。 */
    canvasId?: string;
    prompt: string;
    model?: string;
    logicalModelId?: string;
    channelId?: string;
    channelModelKey?: string;
    /** 对话固定或本条消息点名的技能；其余已安装技能由 Agent 按目录自动发现。 */
    pinnedSkillIds?: string[];
    focusNodeIds?: string[];
    focusNodeOmittedCount?: number;
    permissionMode?: AgentPermissionMode;
    contextScope?: string[];
    contextSelection?: AgentContextSelection;
    budget?: { maxCredits?: number; maxGenerationTasks?: number; maxVideoSeconds?: number; maxSteps?: number };
    idempotencyKey: string;
    attachments?: AgentCreationAttachment[];
    attachmentMode?: "replace" | "inherit" | "append";
    outputPreference?: AgentOutputPreference;
    mediaSettings?: AgentRunMediaSettings;
};

export type CreateAgentSessionInput = {
    id?: string;
    title?: string;
    surface?: string;
};

export type ListAgentSessionsOptions = {
    canvasId?: string;
    surface?: string;
    status?: string;
    limit?: number;
    signal?: AbortSignal;
};

export type ListAgentSessionRunsOptions = {
    limit?: number;
    before?: string;
    signal?: AbortSignal;
};

// Only Agent admission endpoints have server-side fingerprint/idempotency protection.
// Never apply this policy to arbitrary provider generation POSTs.
export function isAgentAdmissionRejection(error: unknown): boolean {
    if (!(error instanceof ApiError)) return false;
    const status = error.status === 200 ? error.code : error.status;
    return [400, 401, 402, 403, 404, 413, 422].includes(status || 0) || error.reason === "canvas_agent_busy" || error.reason === "agent_session_stale_parent" || error.reason === "agent_conversation_stale_parent";
}

async function submitAgentRequest(path: string, input: CreateAgentRunInput) {
    const body = JSON.parse(JSON.stringify(input)) as CreateAgentRunInput;
    let outcomeUnconfirmed = false;
    const session = captureUserSession();
    for (let attempt = 0; ; attempt++) {
        assertCurrentUserSession(session);
        try {
            const result = await http.post<{ run: AgentRun }>(path, body, { timeout: 15_000 });
            assertCurrentUserSession(session);
            return result;
        } catch (cause) {
            const error = cause as { retryable?: boolean; retryAfterMs?: number };
            // A later rejection cannot prove that a prior timed-out attempt was
            // never accepted. Preserve its pending identity for session recovery.
            if (outcomeUnconfirmed && isAgentAdmissionRejection(cause)) throw new Error(`Agent 请求结果待确认；${cause instanceof Error ? cause.message : "请恢复原请求"}`, { cause });
            if (!isAgentAdmissionRejection(cause)) outcomeUnconfirmed = true;
            if (!error.retryable || attempt >= 2) throw cause;
            const delay = Math.max(500 * 2 ** attempt * (0.75 + Math.random() * 0.5), error.retryAfterMs || 0);
            // Long rate-limit waits return control to the user with the original
            // pending request intact instead of keeping the composer hung.
            if (delay > 10_000) throw cause;
            await new Promise((resolve) => setTimeout(resolve, delay));
        }
    }
}

export async function createAgentRun(input: CreateAgentRunInput) {
    return submitAgentRequest("/agent/runs", { ...input, pinnedSkillIds: hasSkillLibraryAccess() ? input.pinnedSkillIds : [], contextScope: hasSkillLibraryAccess() ? input.contextScope : input.contextScope?.filter((scope) => scope !== "skills") });
}

export async function sendAgentMessage(runId: string, input: CreateAgentRunInput) {
    return submitAgentRequest(`/agent/runs/${encodeURIComponent(runId)}/messages`, {
        ...input,
        pinnedSkillIds: hasSkillLibraryAccess() ? input.pinnedSkillIds : [],
        contextScope: hasSkillLibraryAccess() ? input.contextScope : input.contextScope?.filter((scope) => scope !== "skills"),
    });
}

export function listAgentSessions(options: ListAgentSessionsOptions = {}) {
    return http.get<{ sessions: AgentSession[]; deletedSessionIds?: string[]; conversationRetentionDays?: number }>("/agent/sessions", {
        params: compactApiParams({ canvasId: options.canvasId, surface: options.surface, status: options.status, limit: options.limit }),
        signal: options.signal,
        timeout: 15_000,
    });
}

export function createAgentSession(input: CreateAgentSessionInput = {}) {
    return http.post<{ session: AgentSession }>("/agent/sessions", input, { timeout: 15_000 });
}

export function getAgentSession(sessionId: string, signal?: AbortSignal) {
    return http.get<{ session: AgentSession; runs: AgentRun[]; nextRunCursor?: string }>(`/agent/sessions/${encodeURIComponent(sessionId)}`, { signal, timeout: 15_000 });
}

export function deleteAgentSession(sessionId: string) {
    return http.delete<{ id: string; deleted: boolean }>(`/agent/sessions/${encodeURIComponent(sessionId)}`, { timeout: 15_000 });
}

export function listAgentSessionRuns(sessionId: string, options: ListAgentSessionRunsOptions = {}) {
    return http.get<{ runs: AgentRun[]; nextRunCursor?: string }>(`/agent/sessions/${encodeURIComponent(sessionId)}/runs`, {
        params: compactApiParams({ limit: options.limit, before: options.before }),
        signal: options.signal,
        timeout: 15_000,
    });
}

export function sendAgentInterjection(runId: string, input: { text: string; messageId: string }) {
    return http.post<{ accepted: boolean; pending: number }>(`/agent/runs/${encodeURIComponent(runId)}/interjections`, input, { timeout: 20_000 });
}

export type AgentPageControlObservation = {
    callId: string;
    action: "inspect" | "locate" | "search" | "invoke" | "form" | "navigate";
    message: string;
    controls?: Array<{ label: string; type: string; executable: boolean }>;
};

export function sendAgentPageObservation(runId: string, input: AgentPageControlObservation) {
    return http.post<{ accepted: boolean }>(`/agent/runs/${encodeURIComponent(runId)}/page-observations`, input, { timeout: 15_000 });
}

/** 撤回尚未送达模型的插话；不会停止本轮，也不会取消已提交的生成任务。 */
export function withdrawAgentInterjection(runId: string, messageId: string) {
    return http.delete<{ withdrawn: boolean }>(`/agent/runs/${encodeURIComponent(runId)}/interjections/${encodeURIComponent(messageId)}`, { timeout: 15_000 });
}

export function getAgentCapabilities() {
    return http.get<{ version: number; permissionModes: AgentPermissionMode[]; contextScopes: string[]; skills: boolean; writeTools: boolean; capabilitySetVersion?: string; capabilitySetHash?: string; nodeTypes?: string[] }>("/agent/capabilities", {
        timeout: 15_000,
    });
}

export function getAgentProfile(options: { projectId?: string; canvasId?: string; scope?: AgentProfileScope } = {}) {
    const params = new URLSearchParams();
    if (options.projectId) params.set("projectId", options.projectId);
    if (options.canvasId) params.set("canvasId", options.canvasId);
    if (options.scope) params.set("scope", options.scope);
    const query = params.toString();
    return http.get<AgentProfileView>(`/agent/profile${query ? `?${query}` : ""}`, { timeout: 15_000 });
}

export function updateAgentProfile(input: { scope: AgentProfileScope; projectId?: string; canvasId?: string; content: string; revision: number }) {
    return http.patch<AgentProfileView>("/agent/profile", input, { timeout: 15_000 });
}

export function getAgentRun(runId: string, signal?: AbortSignal, options?: { sinceSeq?: number; eventLimit?: number; fromStart?: boolean }) {
    return http.get<{ run: AgentRun }>(`/agent/runs/${encodeURIComponent(runId)}`, {
        signal,
        timeout: 15_000,
        params: compactApiParams({ sinceSeq: options?.sinceSeq, eventLimit: options?.eventLimit, fromStart: options?.fromStart ? "1" : undefined }),
    });
}

export function listAgentConversations(options: { canvasId: string; before?: string; limit?: number; signal?: AbortSignal }) {
    const { signal, ...params } = options;
    return http.get<{ items: AgentConversationSummary[]; nextCursor?: string }>("/agent/conversations", { signal, params, timeout: 15_000 });
}

/** 单个对话的最新轮次摘要，只含控制列；用于判断目录之外的已选对话是否变化。 */
export function getAgentConversation(conversationId: string, signal?: AbortSignal) {
    return http.get<AgentConversationSummary>(`/agent/conversations/${encodeURIComponent(conversationId)}`, { signal });
}

export function listAgentConversationRuns(conversationId: string, options: { after?: string; limit?: number; signal?: AbortSignal } = {}) {
    const { signal, ...params } = options;
    return http.get<{ items: AgentRun[]; nextCursor?: string }>(`/agent/conversations/${encodeURIComponent(conversationId)}/runs`, { signal, params, timeout: 15_000 });
}

export function deleteAgentConversation(conversationId: string) {
    return http.delete<{ deleted: boolean }>(`/agent/conversations/${encodeURIComponent(conversationId)}`, { timeout: 20_000 });
}

export function cancelAgentRun(runId: string) {
    return http.post<{ accepted: boolean }>(`/agent/runs/${encodeURIComponent(runId)}/cancel`, undefined, { timeout: 15_000 });
}

export function undoAgentCanvasRun(runId: string, input: { stepId?: string; expectedSnapshotHash: string; reason?: string }, signal?: AbortSignal) {
    return http.post<{ accepted: boolean; snapshotHash: string }>(`/agent/runs/${encodeURIComponent(runId)}/undo`, input, { signal });
}

export async function decideAgentApproval(runId: string, approvalId: string, decision: "approve" | "reject" | "refresh", reason?: string, signal?: AbortSignal, mediaSettings?: AgentMediaSettings) {
    // 后端对该请求体启用了 DisallowUnknownFields：审批卡展示的是完整 generate_media
    // 参数，多带一个 prompt/referenceNodeIds 就整条 400，审批卡不关闭，用户看到的是
    // 「点了同意执行没反应」。这里统一按白名单收敛，调用方无需各自记得过滤。
    const settings = normalizeAgentMediaSettings(mediaSettings);
    return http.post<{ accepted: boolean }>(`/agent/runs/${encodeURIComponent(runId)}/approvals/${encodeURIComponent(approvalId)}/decision`, { decision, reason: reason?.trim() || undefined, ...(settings ? { mediaSettings: settings } : {}) }, { signal });
}

export function subscribeAgentEvents(
    runId: string,
    onEvent: (event: AgentEvent) => void,
    options: { after?: number; onError?: (error: unknown) => void; onConnectionChange?: (status: "connecting" | "connected" | "reconnecting" | "disconnected") => void; timeoutMs?: number } = {},
) {
    const controller = new AbortController();
    const session = captureUserSession(true);
    const abortSession = () => controller.abort();
    session.signal.addEventListener("abort", abortSession, { once: true });
    let localSeq = 0;
    let cursor = Number.isSafeInteger(options.after) && (options.after as number) > 0 ? (options.after as number) : 0;
    let lastActiveMessageKey = "";
    let lastStatusKey = "";
    let lastPendingPageObservationKey = "";
    const emit = (type: string, payload: Record<string, unknown>) => {
        if (controller.signal.aborted) return;
        onEvent({ eventId: `${runId}:snapshot:${++localSeq}`, runId, seq: 0, type, payload, localSeq, createdAt: new Date().toISOString() });
    };
    void (async () => {
        let failures = 0;
        while (!controller.signal.aborted) {
            let terminal = false;
            let retryAfterMs = 0;
            const attempt = new AbortController();
            const abortAttempt = () => attempt.abort();
            controller.signal.addEventListener("abort", abortAttempt, { once: true });
            let watchdog: ReturnType<typeof setTimeout>;
            const touch = () => {
                clearTimeout(watchdog);
                watchdog = setTimeout(abortAttempt, options.timeoutMs ?? 45_000);
            };
            touch();
            options.onConnectionChange?.(failures ? "reconnecting" : "connecting");
            try {
                assertCurrentUserSession(session);
                const response = await fetch(`${String(apiBaseURL).replace(/\/+$/, "")}/agent/runs/${encodeURIComponent(runId)}/events?after=${cursor}`, {
                    credentials: "include",
                    signal: attempt.signal,
                    headers: { Accept: "text/event-stream", ...(cursor || failures ? { "Last-Event-ID": String(cursor) } : {}), "X-Canvas-Expected-User": session.scope },
                });
                assertCurrentUserSession(session);
                if (!response.ok) {
                    const error = new AgentStreamError(response.status);
                    const header = response.headers.get("retry-after");
                    if (header) retryAfterMs = Math.max(0, /^\d+(\.\d+)?$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now()) || 0;
                    if (retryAfterMs > 300_000) {
                        await response.body?.cancel();
                        options.onConnectionChange?.("disconnected");
                        options.onError?.(error);
                        return;
                    }
                    await response.body?.cancel();
                    if (response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) {
                        options.onConnectionChange?.("disconnected");
                        options.onError?.(error);
                        return;
                    }
                    throw error;
                }
                if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) throw new AgentStreamError(response.status);
                const reader = response.body.getReader();
                const decoder = new TextDecoder();
                const parser = createTaskTextStreamParser();
                const connectedAt = Date.now();
                touch();
                const cancelReader = () => {
                    void reader.cancel().catch(() => undefined);
                };
                attempt.signal.addEventListener("abort", cancelReader, { once: true });
                try {
                    while (!controller.signal.aborted && !attempt.signal.aborted) {
                        const { value, done } = await reader.read();
                        if (value?.length) touch();
                        consumeTaskTextStream(
                            parser,
                            decoder.decode(value, { stream: !done }),
                            (item) => {
                                assertCurrentUserSession(session);
                                if (controller.signal.aborted) return;
                                if (item.event === "agent_event") {
                                    const event = item.data as AgentEvent;
                                    if (event.runId !== runId || !Number.isSafeInteger(event.seq) || event.seq <= cursor) return;
                                    cursor = event.seq;
                                    failures = 0;
                                    options.onConnectionChange?.("connected");
                                    onEvent({ ...event, localSeq: ++localSeq });
                                } else if (item.event === "run_snapshot") {
                                    const run = item.data as AgentRun;
                                    if (run.id !== runId) return;
                                    options.onConnectionChange?.("connected");
                                    if (run.activeMessage) {
                                        const messageKey = `${run.activeMessage.messageId}\u0000${run.activeMessage.text}`;
                                        if (messageKey !== lastActiveMessageKey) {
                                            lastActiveMessageKey = messageKey;
                                            emit("assistant_message", run.activeMessage);
                                        }
                                    }
                                    const statusPayload = {
                                        status: run.status,
                                        revision: run.revision,
                                        eventCount: run.eventCount,
                                        cleanupPending: run.cleanupPending,
                                        failureMessage: run.failureMessage,
                                        skills: run.skills,
                                        spentCredits: run.spentCredits,
                                        step: run.step,
                                        approval: run.approval,
                                        pendingPageObservation: run.pendingPageObservation,
                                    };
                                    const statusKey = JSON.stringify(statusPayload);
                                    if (statusKey !== lastStatusKey) {
                                        lastStatusKey = statusKey;
                                        emit("run_status", statusPayload);
                                    }
                                    const pending = run.pendingPageObservation;
                                    const pendingKey = pending ? `${pending.callId}:${run.revision}` : "";
                                    if (pending && pendingKey !== lastPendingPageObservationKey) {
                                        lastPendingPageObservationKey = pendingKey;
                                        emit("page_observation_retry", {
                                            toolName: pending.tool,
                                            callId: pending.callId,
                                            action: pending.action,
                                            arguments: pending.arguments,
                                            result: pending.result,
                                            text: "正在恢复页面操作",
                                        });
                                    } else if (!pending) {
                                        lastPendingPageObservationKey = "";
                                    }
                                    terminal = !run.cleanupPending && ["completed", "failed", "cancelled", "rejected"].includes(run.status);
                                } else if (item.event === "error") throw new Error("Agent 状态读取失败");
                            },
                            done,
                        );
                        // A repeated initial snapshot is not a healthy connection.
                        // Sustained heartbeat traffic or advancing events reset the budget.
                        if (Date.now() - connectedAt >= 30_000 && value?.length) failures = 0;
                        if (done || terminal) break;
                    }
                } finally {
                    attempt.signal.removeEventListener("abort", cancelReader);
                    await reader.cancel().catch(() => undefined);
                    reader.releaseLock();
                }
                if (terminal) return;
                throw new Error("Agent 连接已中断，运行仍保留，可重新连接");
            } catch (error) {
                // 看门狗只取消当前连接；账号失效或主动退订才终止整个订阅。
                if (isUserSessionInvalidated() || controller.signal.aborted || session.signal.aborted) return;
                if (++failures >= 5) {
                    options.onConnectionChange?.("disconnected");
                    options.onError?.(error);
                    return;
                }
            } finally {
                clearTimeout(watchdog!);
                controller.signal.removeEventListener("abort", abortAttempt);
                attempt.abort();
            }
            options.onConnectionChange?.("reconnecting");
            await new Promise<void>((resolve) => {
                const finish = () => {
                    clearTimeout(timer);
                    controller.signal.removeEventListener("abort", finish);
                    resolve();
                };
                const backoff = Math.min(1000 * 2 ** failures, 15000) * (0.75 + Math.random() * 0.5);
                const timer = setTimeout(finish, Math.max(backoff, Math.min(retryAfterMs, 300_000)));
                controller.signal.addEventListener("abort", finish, { once: true });
                if (controller.signal.aborted) finish();
            });
        }
    })().finally(() => session.signal.removeEventListener("abort", abortSession));
    return () => controller.abort();
}
