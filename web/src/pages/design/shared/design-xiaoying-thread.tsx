import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button, Input } from "antd";
import { ArrowDown, Layers, Pencil, Plus, Palette, Sparkles, WandSparkles } from "lucide-react";
import { useApplicationPluginAdmission } from "@/components/plugins/require-application-plugin";
import { buildCreationAgentRunInput, creationManagedModelSelection } from "@/pages/create/creation-agent-request";
import {
    appendCreationAgentEvent,
    applyCreationAgentTaskState,
    creationAgentConversationTitle,
    creationAgentRecoveryClient,
    mergeCreationAgentConversation,
    projectCreationAgentConversation,
    restoreCreationAgentConversation,
} from "@/pages/create/creation-agent-conversation";
import {
    AgentActivityFeed,
    AgentChatMessage,
    AgentPlanBar,
    AgentQuestionBar,
    AgentWorkingMessage,
    parseCloudAgentFormAnswer,
    type CloudAgentChatMessage,
    type CloudAgentPlanItem,
    type CloudAgentUserQuestion,
} from "@/components/canvas/canvas-cloud-agent-chat-ui";
import { ApprovalCard } from "@/components/canvas/canvas-cloud-agent-panel-parts";
import "@/components/canvas/canvas-cloud-agent.css";
import type { CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { extractAgentReplyOptions } from "@/lib/canvas/agent-reply-options";
import { canvasThemes, type CanvasTheme } from "@/lib/canvas-theme";
import { CreationAgentReview } from "@/pages/create/creation-agent-review";
import { useEffectiveCanvasAppearance } from "@/stores/use-appearance-preferences-store";
import type { CreationConversation, CreationMessage } from "@/pages/create/creation-types";
import {
    cancelAgentRun,
    createAgentRun,
    createAgentSession,
    decideAgentApproval,
    getAgentSession,
    sendAgentInterjection,
    sendAgentMessage,
    subscribeAgentEvents,
    withdrawAgentInterjection,
    type AgentCreationAttachment,
    type AgentMediaSettings,
    type AgentOutputPreference,
    type AgentPermissionMode,
    type AgentReasoningMode,
    type AgentRun,
    type AgentSession,
    type CreateAgentRunInput,
} from "@/services/api/agent";
import { subscribeGenerationTasks, type GenerationTask } from "@/services/api/task-center";
import { resolveResourceUrl } from "@/services/api/resources";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { pickDefaultDesignModel, useDesignCapabilities } from "./capabilities";
import "./design-xiaoying-thread.css";

export type DesignXiaoyingMediaItem = {
    id: string;
    kind: "image" | "video";
    url: string;
    storageKey?: string;
    prompt?: string;
    name?: string;
};

export type DesignXiaoyingHandoffTarget = "art" | "enhance" | "layers" | "suite/color";

type LooseRecord = Record<string, unknown>;

const TERMINAL_RUN_STATUSES = ["completed", "failed", "cancelled", "rejected"];
const VIDEO_URL_PATTERN = /\.(mp4|webm|mov|m4v)(\?|#|$)/i;

function asString(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() ? value : undefined;
}

function inferMediaKind(value: unknown, url: string, fallback: "image" | "video"): "image" | "video" {
    if (value === "image" || value === "video") return value;
    if (typeof value === "string" && value.startsWith("video")) return "video";
    if (typeof value === "string" && value.startsWith("image")) return "image";
    return VIDEO_URL_PATTERN.test(url) ? "video" : fallback;
}

function messageRole(message: CreationMessage): string | undefined {
    return asString((message as unknown as LooseRecord).role);
}

export function extractCreationMessageMedia(message: CreationMessage): DesignXiaoyingMediaItem[] {
    const source = message as unknown as LooseRecord;
    const fallbackKind: "image" | "video" = source.mode === "video" ? "video" : "image";
    const prompt = asString(source.prompt) ?? asString(source.content);
    const items: DesignXiaoyingMediaItem[] = [];
    const seen = new Set<string>();

    const push = (entry: { id?: string; url?: string; storageKey?: string; kind?: unknown; name?: string }, index: number) => {
        if (!entry.url && !entry.storageKey) return;
        const resolved = resolveResourceUrl(entry.storageKey, entry.url) || entry.url;
        if (!resolved) return;
        const key = entry.storageKey || resolved;
        if (seen.has(key)) return;
        seen.add(key);
        items.push({
            id: entry.id || `${message.id}-media-${index}`,
            kind: inferMediaKind(entry.kind, resolved, fallbackKind),
            url: resolved,
            storageKey: entry.storageKey,
            prompt,
            name: entry.name,
        });
    };

    const results: unknown[] = Array.isArray(source.results) ? source.results : [];
    results.forEach((raw, index) => {
        if (typeof raw === "string") {
            push({ url: raw }, index);
            return;
        }
        if (!raw || typeof raw !== "object") return;
        const record = raw as LooseRecord;
        push(
            {
                id: asString(record.id),
                url: asString(record.url) ?? asString(record.dataUrl),
                storageKey: asString(record.storageKey),
                kind: record.kind ?? record.type ?? record.mimeType,
                name: asString(record.name),
            },
            index,
        );
    });

    const resultUrls: unknown[] = Array.isArray(source.resultUrls) ? source.resultUrls : [];
    const storageKeys: unknown[] = Array.isArray(source.storageKeys) ? source.storageKeys : [];
    const pairedCount = Math.max(resultUrls.length, storageKeys.length);
    for (let index = 0; index < pairedCount; index += 1) {
        push({ url: asString(resultUrls[index]), storageKey: asString(storageKeys[index]) }, results.length + index);
    }

    (["resultUrl", "imageUrl", "videoUrl"] as const).forEach((field, index) => {
        push(
            {
                url: asString(source[field]),
                kind: field === "videoUrl" ? "video" : field === "imageUrl" ? "image" : undefined,
            },
            results.length + pairedCount + index,
        );
    });

    return items;
}

function dedupeMedia(items: DesignXiaoyingMediaItem[]): DesignXiaoyingMediaItem[] {
    const seen = new Set<string>();
    return items.filter((item) => {
        const key = item.storageKey || item.url;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

export function extractCreationConversationMedia(conversation: CreationConversation | null): DesignXiaoyingMediaItem[] {
    const messages = conversation?.messages || [];
    return dedupeMedia(messages.filter((message) => messageRole(message) === "assistant").flatMap(extractCreationMessageMedia));
}

export type SendDesignCreationMessageInput = {
    prompt: string;
    systemContextPrefix?: string;
    selectedTextModel?: string;
    selectedImageModel?: string;
    selectedVideoModel?: string;
    attachments?: AgentCreationAttachment[];
    pinnedSkillIds?: string[];
    allowMediaTasks?: boolean;
    sessionIdOverride?: string;
    retry?: CreateAgentRunInput["retry"];
};

export function extractActiveCreationAgentPlanItems(conversation: CreationConversation | null): CloudAgentPlanItem[] {
    return (conversation?.agentPlanItems || []).map((entry, i) => ({
        id: entry.id || `plan-${i}`,
        title: entry.title || "执行步骤",
        status: entry.status === "done" || entry.status === "doing" ? entry.status : "pending",
    }));
}

export function extractActiveCreationAgentQuestion(conversation: CreationConversation | null): CloudAgentUserQuestion | null {
    const messages = conversation?.messages || [];
    for (let i = messages.length - 1; i >= 0; i -= 1) {
        const msg = messages[i]!;
        if (messageRole(msg) === "user") return null;
        if (msg.agentQuestion) return msg.agentQuestion as CloudAgentUserQuestion;
    }
    return null;
}

export function stripInjectedMemoryPrefix(raw: string): string {
    // Strip injected memory/skill/kit/plus headers from displayed user bubble text & retries
    return raw
        .replace(/^(?:【已调用设计 Skill：[^】]*】\n?(?:执行准则与工作流：[\s\S]*?)?\n*)+/u, "")
        .replace(/^(?:【(?:Agent Plus 增强模式|画布默认视觉风格|用户个人审美与避雷偏好|已学习代表作风格|当前品牌视觉套件|个人高频偏好记忆|小影已记住的设计习惯|默认品牌套件[^】]*|主动设计调研已开启)】[^\n]*\n*)+/gu, "")
        .trim();
}

export type UseDesignCreationAgentOptions = {
    defaultPermissionMode?: AgentPermissionMode;
    defaultReasoningMode?: AgentReasoningMode;
    defaultOutputPreference?: AgentOutputPreference;
    onSessionCreated?: (session: AgentSession) => void;
    onRunCompleted?: (conversation: CreationConversation) => void;
};

function errorMessage(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback;
}

export function useDesignCreationAgent(options?: UseDesignCreationAgentOptions) {
    const config = useEffectiveConfig();
    const verifyAdmission = useApplicationPluginAdmission();
    const capabilities = useDesignCapabilities();

    const [conversation, setConversation] = useState<CreationConversation | null>(null);
    const [sessionId, setSessionId] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");
    const [reasoningMode, setReasoningMode] = useState<AgentReasoningMode>(options?.defaultReasoningMode ?? "off");
    const [permissionMode, setPermissionMode] = useState<AgentPermissionMode>(options?.defaultPermissionMode ?? "auto");
    const [outputPreference, setOutputPreference] = useState<AgentOutputPreference>(options?.defaultOutputPreference ?? "concise");
    const [approvalSubmitting, setApprovalSubmitting] = useState(false);
    const [approvalReason, setApprovalReason] = useState("");
    const [withdrawingInterjectionId, setWithdrawingInterjectionId] = useState<string | null>(null);

    const conversationRef = useRef<CreationConversation | null>(null);
    const sessionRef = useRef<AgentSession | null>(null);
    const completedRunRef = useRef<string | null>(null);
    const optionsRef = useRef(options);
    optionsRef.current = options;

    useEffect(() => {
        conversationRef.current = conversation;
        if (completedRunRef.current && conversation) {
            completedRunRef.current = null;
            optionsRef.current?.onRunCompleted?.(conversation);
        }
    }, [conversation]);

    const agentRuns = conversation?.agentRuns || [];
    const activeRun: AgentRun | undefined = agentRuns[agentRuns.length - 1];
    const running = submitting || ["queued", "running"].includes(activeRun?.status || "");
    const activeRunId = activeRun?.id;
    const activeRunStatus = activeRun?.status;

    useEffect(() => {
        if (!activeRunId || !activeRunStatus || TERMINAL_RUN_STATUSES.includes(activeRunStatus)) return;
        const runs = conversationRef.current?.agentRuns || [];
        const currentRun = runs.find((run) => run.id === activeRunId);
        const after = Math.max(0, ...(currentRun?.events || []).map((event) => event.seq));
        const unsubscribe = subscribeAgentEvents(
            activeRunId,
            (event) => {
                setConversation((prev) => (prev ? appendCreationAgentEvent(prev, event) : prev));
                if (event.type === "run_status") {
                    const payload = event as unknown as { status?: unknown; payload?: { status?: unknown } };
                    const status = asString(payload.payload?.status) ?? asString(payload.status);
                    if (status && TERMINAL_RUN_STATUSES.includes(status)) completedRunRef.current = activeRunId;
                }
            },
            { after },
        );
        return () => unsubscribe();
    }, [activeRunId, activeRunStatus]);

    const taskIdsKey = (conversation?.messages || []).flatMap((message) => message.taskIds || []).join(",");

    useEffect(() => {
        const taskIds = taskIdsKey ? taskIdsKey.split(",") : [];
        if (!taskIds.length) return;
        const unsubscribe = subscribeGenerationTasks(taskIds, (task: GenerationTask) => setConversation((prev) => (prev ? applyCreationAgentTaskState(prev, task) : prev)));
        return () => unsubscribe();
    }, [taskIdsKey]);

    const commitConversation = useCallback((next: CreationConversation | null) => {
        conversationRef.current = next;
        setConversation(next);
    }, []);

    const restoreSession = useCallback(
        async (targetSessionId: string) => {
            setError("");
            try {
                const restored = await restoreCreationAgentConversation(targetSessionId, creationAgentRecoveryClient);
                setSessionId(targetSessionId);
                commitConversation(restored);
                return restored;
            } catch (restoreError) {
                setError(errorMessage(restoreError, "恢复小影会话失败"));
                return null;
            }
        },
        [commitConversation],
    );

    const reset = useCallback(() => {
        sessionRef.current = null;
        completedRunRef.current = null;
        setSessionId("");
        commitConversation(null);
        setError("");
    }, [commitConversation]);

    const stop = useCallback(() => {
        if (activeRunId) void cancelAgentRun(activeRunId).catch(() => undefined);
    }, [activeRunId]);

    const sendMessage = useCallback(
        async (input: SendDesignCreationMessageInput) => {
            const prompt = input.prompt.trim();
            if (!prompt) {
                setError("请输入要交给小影的内容");
                return null;
            }
            setError("");
            setSubmitting(true);
            try {
                await verifyAdmission();

                const textModel = pickDefaultDesignModel(config, capabilities.models.text, input.selectedTextModel, config.textModel, { requireVision: Boolean(input.attachments?.some((attachment) => attachment.kind === "image")) });
                if (!textModel) throw new Error("没有可用的文本模型，请先在设置中配置");
                const imageModel = pickDefaultDesignModel(config, capabilities.models.image, input.selectedImageModel, config.imageModel);
                const videoModel = pickDefaultDesignModel(config, capabilities.models.video, input.selectedVideoModel, config.videoModel);

                const textSelection = creationManagedModelSelection(config, textModel);
                const imageSelection = imageModel ? creationManagedModelSelection(config, imageModel) : undefined;
                const videoSelection = videoModel ? creationManagedModelSelection(config, videoModel) : undefined;

                let activeSessionId = input.sessionIdOverride || sessionId;
                if (!activeSessionId) {
                    const created = await createAgentSession({
                        surface: "creation",
                        title: creationAgentConversationTitle(input.prompt, input.attachments || []),
                    });
                    sessionRef.current = created.session;
                    activeSessionId = created.session.id;
                    setSessionId(activeSessionId);
                    optionsRef.current?.onSessionCreated?.(created.session);
                }

                const mappedAttachments = (input.attachments || []).map((attachment) => ({
                    name: attachment.name,
                    type: `${attachment.kind}/*`,
                    storageKey: attachment.storageKey,
                    role: attachment.role,
                }));
                const mediaAllowed = input.allowMediaTasks !== false;

                const isFormAnswer = Boolean(parseCloudAgentFormAnswer(prompt));
                const effectivePrompt = !isFormAnswer && input.systemContextPrefix ? `${input.systemContextPrefix}${input.prompt}` : input.prompt;

                const request: CreateAgentRunInput = {
                    ...buildCreationAgentRunInput({
                        conversation: conversationRef.current || undefined,
                        retry: input.retry,
                        prompt: effectivePrompt,
                        idempotencyKey: crypto.randomUUID(),
                        sessionId: activeSessionId,
                        permissionMode,
                        outputPreference,
                        textSelection,
                        imageSelection,
                        videoSelection,
                        budget: {
                            maxCredits: 200,
                            maxGenerationTasks: mediaAllowed ? 12 : 0,
                            maxVideoSeconds: mediaAllowed ? 60 : 0,
                        },
                        attachments: mappedAttachments,
                        attachmentMode: mappedAttachments.length ? "replace" : "inherit",
                        skillIds: input.pinnedSkillIds,
                    }),
                    reasoningMode,
                };

                let existingRuns = (conversationRef.current?.agentRuns || []).filter((run) => run.sessionId === activeSessionId);
                if (activeSessionId && (input.sessionIdOverride || sessionId === activeSessionId || existingRuns.length > 0)) {
                    try {
                        const snap = await getAgentSession(activeSessionId);
                        sessionRef.current = snap.session;
                        existingRuns = snap.runs || [];
                    } catch {
                        /* fall back to locally cached runs if transient snapshot read fails */
                    }
                }
                const latestRun = existingRuns[existingRuns.length - 1];
                if (latestRun && (latestRun.cleanupPending || ["queued", "running", "waiting_approval"].includes(latestRun.status))) {
                    throw new Error(latestRun.status === "waiting_approval" ? "请先处理当前待审批计划" : "当前会话仍有 Agent 正在执行，请等待本轮结束后再发送");
                }
                let parentRunId = latestRun?.id;
                let resp: { run: AgentRun };
                try {
                    resp = parentRunId ? await sendAgentMessage(parentRunId, request) : await createAgentRun(request);
                } catch (submitErr) {
                    const errStatus = (submitErr as { status?: number })?.status;
                    const errReason = (submitErr as { reason?: string })?.reason;
                    const errMsg = submitErr instanceof Error ? submitErr.message : "";
                    const isStale = errStatus === 409 && (errReason === "agent_session_stale_parent" || errMsg.includes("会话已有更新"));
                    if (!isStale || !activeSessionId) throw submitErr;
                    const synced = await restoreCreationAgentConversation(activeSessionId, creationAgentRecoveryClient);
                    const currentSynced = conversationRef.current;
                    commitConversation(currentSynced ? mergeCreationAgentConversation(currentSynced, synced) : synced);
                    const syncedRuns = synced.agentRuns || [];
                    const syncedLatest = syncedRuns[syncedRuns.length - 1];
                    if (syncedLatest && (syncedLatest.cleanupPending || ["queued", "running", "waiting_approval"].includes(syncedLatest.status))) {
                        throw submitErr;
                    }
                    parentRunId = syncedLatest?.id;
                    existingRuns = syncedRuns;
                    const retryRequest = { ...request, idempotencyKey: crypto.randomUUID() };
                    resp = parentRunId ? await sendAgentMessage(parentRunId, retryRequest) : await createAgentRun(retryRequest);
                }

                const sessionObj: AgentSession =
                    sessionRef.current?.id === activeSessionId
                        ? sessionRef.current
                        : ({
                              id: activeSessionId,
                              surface: "creation",
                              title: creationAgentConversationTitle(isFormAnswer ? "需求确认" : input.prompt, input.attachments || []),
                          } as AgentSession);
                const projected = projectCreationAgentConversation(sessionObj, [...existingRuns, { ...resp.run, userPrompt: input.prompt, sessionId: activeSessionId }]);
                const current = conversationRef.current;
                commitConversation(current ? mergeCreationAgentConversation(current, projected) : projected);

                const restoredSessionId = activeSessionId;
                void restoreCreationAgentConversation(restoredSessionId, creationAgentRecoveryClient)
                    .then((restored) => {
                        const latest = conversationRef.current;
                        commitConversation(latest ? mergeCreationAgentConversation(latest, restored) : restored);
                    })
                    .catch((restoreError) => setError(errorMessage(restoreError, "同步小影会话失败")));

                return { sessionId: activeSessionId, run: resp.run };
            } catch (sendError) {
                setError(errorMessage(sendError, "发送给小影失败"));
                return null;
            } finally {
                setSubmitting(false);
            }
        },
        [capabilities.models.image, capabilities.models.text, capabilities.models.video, commitConversation, config, outputPreference, permissionMode, reasoningMode, sessionId, verifyAdmission],
    );

    const decideApproval = useCallback(
        async (decision: "approve" | "reject", mediaSettings?: AgentMediaSettings) => {
            const approvalId = conversation?.agentApproval?.approvalId;
            if (!activeRunId || !approvalId) return;
            setApprovalSubmitting(true);
            setError("");
            try {
                await decideAgentApproval(activeRunId, approvalId, decision, approvalReason.trim() || undefined, undefined, mediaSettings);
                setApprovalReason("");
                if (sessionId) await restoreSession(sessionId);
            } catch (approvalError) {
                setError(errorMessage(approvalError, "提交审批失败"));
            } finally {
                setApprovalSubmitting(false);
            }
        },
        [activeRunId, approvalReason, conversation?.agentApproval?.approvalId, restoreSession, sessionId],
    );

    const interjectMessage = useCallback(
        async (rawText: string) => {
            const textValue = rawText.trim();
            if (!textValue || !activeRunId) return false;
            const messageId = `interject-${crypto.randomUUID()}`;
            const now = new Date().toISOString();
            setError("");
            setConversation((prev) => {
                if (!prev) return prev;
                const nextMsg: CreationMessage = {
                    id: messageId,
                    role: "user",
                    mode: "agent",
                    agentRunId: activeRunId,
                    content: textValue,
                    createdAt: now,
                    agentInterjection: "sending",
                };
                const next = { ...prev, messages: [...prev.messages, nextMsg] };
                conversationRef.current = next;
                return next;
            });
            try {
                const res = await sendAgentInterjection(activeRunId, { text: textValue, messageId });
                setConversation((prev) => {
                    if (!prev) return prev;
                    const next = {
                        ...prev,
                        messages: prev.messages.map((m) =>
                            m.id === messageId ? { ...m, agentInterjection: res.accepted ? ("queued" as const) : ("undelivered" as const), error: res.accepted ? undefined : "本轮已接近完成，插话未送达，可转为下一轮发送" } : m,
                        ),
                    };
                    conversationRef.current = next;
                    return next;
                });
                return res.accepted;
            } catch (interjectError) {
                const msg = errorMessage(interjectError, "插话未送达，可转为下一轮发送");
                setConversation((prev) => {
                    if (!prev) return prev;
                    const next = {
                        ...prev,
                        messages: prev.messages.map((m) => (m.id === messageId ? { ...m, agentInterjection: "undelivered" as const, error: msg } : m)),
                    };
                    conversationRef.current = next;
                    return next;
                });
                return false;
            }
        },
        [activeRunId],
    );

    const withdrawInterjection = useCallback(
        async (messageId: string) => {
            if (!activeRunId || !messageId) return;
            setWithdrawingInterjectionId(messageId);
            try {
                const res = await withdrawAgentInterjection(activeRunId, messageId);
                if (res.withdrawn) {
                    setConversation((prev) => {
                        if (!prev) return prev;
                        const next = {
                            ...prev,
                            messages: prev.messages.map((m) => (m.id === messageId ? { ...m, agentInterjection: "withdrawn" as const } : m)),
                        };
                        conversationRef.current = next;
                        return next;
                    });
                }
            } catch (withdrawError) {
                setError(errorMessage(withdrawError, "撤回插话失败"));
            } finally {
                setWithdrawingInterjectionId(null);
            }
        },
        [activeRunId],
    );

    const mediaItems = useMemo(() => extractCreationConversationMedia(conversation), [conversation]);

    return {
        conversation,
        setConversation,
        sessionId,
        setSessionId,
        activeRunId,
        running,
        submitting,
        error,
        setError,
        reasoningMode,
        setReasoningMode,
        permissionMode,
        setPermissionMode,
        outputPreference,
        setOutputPreference,
        approvalSubmitting,
        approvalReason,
        setApprovalReason,
        withdrawingInterjectionId,
        sendMessage,
        interjectMessage,
        withdrawInterjection,
        restoreSession,
        reset,
        stop,
        decideApproval,
        mediaItems,
    };
}

function normalizeQuestionOptions(question: unknown): string[] {
    if (!question || typeof question !== "object") return [];
    const record = question as LooseRecord;
    const raw = Array.isArray(record.options) ? record.options : Array.isArray(record.choices) ? record.choices : [];
    return raw
        .map((option: unknown) => {
            if (typeof option === "string") return option.trim();
            if (!option || typeof option !== "object") return "";
            const value = option as LooseRecord;
            return asString(value.label) ?? asString(value.text) ?? asString(value.value) ?? "";
        })
        .filter(Boolean);
}

function DesignXiaoyingQuestion(props: { question: unknown; disabled?: boolean; onAnswer: (answer: string) => void }) {
    const [draft, setDraft] = useState("");
    const options = normalizeQuestionOptions(props.question);
    const submit = () => {
        const answer = draft.trim();
        if (!answer) return;
        props.onAnswer(answer);
        setDraft("");
    };

    return (
        <div className="design-xiaoying-question">
            {options.length ? (
                <div className="design-xiaoying-question__options">
                    {options.map((option) => (
                        <button key={option} type="button" className="design-xiaoying-question__chip" disabled={props.disabled} onClick={() => props.onAnswer(option)}>
                            {option}
                        </button>
                    ))}
                </div>
            ) : null}
            <div className="design-xiaoying-question__reply">
                <Input size="small" prefix={<Pencil size={12} />} value={draft} placeholder="补充回答，回车发送" disabled={props.disabled} onChange={(event) => setDraft(event.target.value)} onPressEnter={submit} />
                <Button size="small" type="primary" disabled={props.disabled || !draft.trim()} onClick={submit}>
                    回复
                </Button>
            </div>
        </div>
    );
}

const HANDOFF_ACTIONS: Array<{ target: DesignXiaoyingHandoffTarget; label: string; icon: ReactNode }> = [
    { target: "art", label: "艺术创作", icon: <WandSparkles size={12} /> },
    { target: "enhance", label: "高清增强", icon: <Sparkles size={12} /> },
    { target: "layers", label: "图片分层", icon: <Layers size={12} /> },
    { target: "suite/color", label: "专业调色", icon: <Palette size={12} /> },
];

function DesignXiaoyingMediaActions(props: { media: DesignXiaoyingMediaItem[]; onInsertMedia?: (item: DesignXiaoyingMediaItem) => void; onHandoffMedia?: (target: DesignXiaoyingHandoffTarget, item: DesignXiaoyingMediaItem) => void }) {
    return (
        <div className="design-xiaoying-media-actions">
            {props.media.map((item, index) => (
                <div key={item.storageKey || item.url} className="design-xiaoying-media-actions__row">
                    <span className="design-xiaoying-media-actions__label">
                        {item.kind === "video" ? "视频" : "图片"} {index + 1}
                    </span>
                    <div className="design-xiaoying-media-actions__buttons">
                        {props.onInsertMedia ? (
                            <Button size="small" type="primary" icon={<Plus size={12} />} onClick={() => props.onInsertMedia!(item)}>
                                放入画板
                            </Button>
                        ) : null}
                        {props.onHandoffMedia && item.kind === "image"
                            ? HANDOFF_ACTIONS.map((action) => (
                                  <Button key={action.target} size="small" icon={action.icon} onClick={() => props.onHandoffMedia!(action.target, item)}>
                                      {action.label}
                                  </Button>
                              ))
                            : null}
                    </div>
                </div>
            ))}
        </div>
    );
}

export type DesignXiaoyingThreadProps = {
    conversation: CreationConversation | null;
    theme?: CanvasTheme;
    references?: CanvasResourceReference[];
    outputPreference?: AgentOutputPreference;
    compact?: boolean;
    hideDockedBars?: boolean;
    submitting?: boolean;
    approvalSubmitting?: boolean;
    approvalReason?: string;
    onApprovalReasonChange?: (reason: string) => void;
    onApprove?: (settings?: AgentMediaSettings) => void;
    onReject?: () => void;
    onFocusNode?: (nodeId: string) => void;
    onWithdrawInterjection?: (messageId: string) => void;
    withdrawingInterjectionId?: string | null;
    onRequeueInterjection?: (messageId: string, mode: "send" | "edit", text: string) => void;
    onRetryFailedPrompt?: (prompt: string, meta?: { attachments?: Array<{ url: string; name: string }>; failedRunId?: string }) => void;
    onAnswerQuestion?: (answer: string) => void;
    onInsertMedia?: (item: DesignXiaoyingMediaItem) => void;
    onHandoffMedia?: (target: DesignXiaoyingHandoffTarget, item: DesignXiaoyingMediaItem) => void;
    emptySlot?: ReactNode;
};

function isTaskMessage(message: CreationMessage): boolean {
    if (messageRole(message) === "user") return false;
    return Boolean(message.mode !== "agent" && message.agentRunId);
}

export function DesignXiaoyingThread(props: DesignXiaoyingThreadProps) {
    const { conversation } = props;
    const appearance = useEffectiveCanvasAppearance();
    const outputPreference = props.outputPreference ?? "concise";
    const threadRootRef = useRef<HTMLDivElement>(null);
    const [awayFromBottom, setAwayFromBottom] = useState(false);

    useEffect(() => {
        const root = threadRootRef.current;
        const scroller = root?.closest<HTMLElement>(".agent-conversation");
        if (!scroller) return;
        const onScroll = () => {
            const following = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 56;
            setAwayFromBottom(!following);
        };
        scroller.addEventListener("scroll", onScroll, { passive: true });
        return () => scroller.removeEventListener("scroll", onScroll);
    }, [conversation?.messages.length]);

    const scrollToLatest = () => {
        const scroller = threadRootRef.current?.closest<HTMLElement>(".agent-conversation");
        if (scroller) {
            scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" });
            setAwayFromBottom(false);
        }
    };

    const layout = useMemo(() => {
        const primary: CreationMessage[] = [];
        const tasksByRunId = new Map<string, CreationMessage[]>();
        for (const message of conversation?.messages || []) {
            if (isTaskMessage(message) && message.agentRunId) {
                const bucket = tasksByRunId.get(message.agentRunId) || [];
                bucket.push(message);
                tasksByRunId.set(message.agentRunId, bucket);
                continue;
            }
            primary.push(message);
        }
        let lastAssistantId: string | undefined;
        for (let index = primary.length - 1; index >= 0; index -= 1) {
            if (messageRole(primary[index]) !== "user") {
                lastAssistantId = primary[index].id;
                break;
            }
        }
        return { primary, tasksByRunId, lastAssistantId };
    }, [conversation]);

    const [planMin, setPlanMin] = useState(false);

    if (!conversation?.messages.length) return <>{props.emptySlot ?? null}</>;

    const theme = props.theme ?? canvasThemes.dark;
    const showMediaActions = Boolean(props.onInsertMedia || props.onHandoffMedia);
    const planItems = extractActiveCreationAgentPlanItems(conversation);
    const activeQuestion = extractActiveCreationAgentQuestion(conversation);

    return (
        <div ref={threadRootRef} className={`design-xiaoying-thread agent-conversation-messages${props.compact ? " is-compact" : ""}`}>
            {layout.primary.map((item, idx) => {
                const isUser = messageRole(item) === "user";
                const tasksForItem = item.agentRunId ? (layout.tasksByRunId.get(item.agentRunId) || []).filter((message) => message.id !== item.id && (message.mode === "image" || message.mode === "video")) : [];
                const isLastAssistant = item.id === layout.lastAssistantId;
                const isAbsoluteLast = idx === layout.primary.length - 1;
                const streaming = !isUser && (item.status === "pending" || item.status === "streaming");
                const media = dedupeMedia([...extractCreationMessageMedia(item), ...tasksForItem.flatMap(extractCreationMessageMedia)]);
                const userAttachments =
                    isUser && Array.isArray(item.attachments)
                        ? item.attachments
                              .map((att, i) => {
                                  const fallback = ("dataUrl" in att ? att.dataUrl : undefined) || ("url" in att ? att.url : undefined) || "";
                                  const url = resolveResourceUrl(att.storageKey, fallback) || fallback;
                                  return url
                                      ? {
                                            id: att.id || `${item.id}-att-${i}`,
                                            name: att.name || "参考图",
                                            url,
                                            mimeType: att.type || "image/png",
                                            storageKey: att.storageKey,
                                        }
                                      : null;
                              })
                              .filter((x): x is NonNullable<typeof x> => Boolean(x))
                        : undefined;
                const rawText = (item.content || item.error || "").trim();
                const formAnswer = isUser ? parseCloudAgentFormAnswer(rawText) : undefined;
                const cleanedText = isUser && !formAnswer ? stripInjectedMemoryPrefix(rawText) : rawText;
                const interjectionState = isUser && item.agentInterjection ? (item.agentInterjection === "pending" || item.agentInterjection === "queued" ? "sending" : item.agentInterjection) : undefined;
                const chatMsg: CloudAgentChatMessage = {
                    id: item.id,
                    role: isUser ? "user" : item.status === "error" && !item.content?.trim() ? "error" : "assistant",
                    text: formAnswer ? "已确认创作方向" : cleanedText,
                    ...(formAnswer ? { formAnswer } : {}),
                    ...(interjectionState ? { interjection: interjectionState } : {}),
                    streaming,
                    attachments: userAttachments,
                };
                const reasoningText = !isUser ? (item.reasoning || "").trim() : "";
                const activityFeedItems: CloudAgentChatMessage[] = [
                    ...(reasoningText ? [{ id: `${item.id}-reason`, role: "assistant" as const, reasoning: true, text: reasoningText, streaming }] : []),
                    ...(item.agentToolSteps || []).map((step) => ({
                        id: step.id,
                        role: "tool" as const,
                        title: step.title,
                        text: step.text,
                        detail: step.detail,
                    })),
                ];
                const activityLabel = !isUser && streaming && !chatMsg.text && !item.agentQuestion ? item.agentActivity || "小影正在思考…" : "";
                const question = item.agentQuestion as CloudAgentUserQuestion | undefined;
                const replyOptions = !isUser && isAbsoluteLast && !streaming && !props.submitting && !activeQuestion && !conversation.agentApproval && props.onAnswerQuestion ? extractAgentReplyOptions(chatMsg.text) : null;
                const precedingUserMsg = !isUser && item.status === "error" ? [...layout.primary.slice(0, idx)].reverse().find((m) => messageRole(m) === "user") : undefined;
                const precedingUserPrompt = precedingUserMsg ? stripInjectedMemoryPrefix((precedingUserMsg.content || "").trim()) : undefined;
                const precedingUserAttachments =
                    precedingUserMsg && Array.isArray(precedingUserMsg.attachments)
                        ? precedingUserMsg.attachments
                              .map((att) => {
                                  const rawUrl = att.storageKey || ("url" in att ? att.url : undefined) || ("dataUrl" in att ? att.dataUrl : undefined) || "";
                                  return rawUrl ? { url: rawUrl, name: att.name || "参考图" } : null;
                              })
                              .filter((x): x is { url: string; name: string } => Boolean(x))
                        : undefined;

                const retryHandler =
                    (precedingUserPrompt || (precedingUserAttachments && precedingUserAttachments.length > 0)) && !props.submitting && props.onRetryFailedPrompt
                        ? () =>
                              props.onRetryFailedPrompt!(precedingUserPrompt || "请结合上传的参考图进行设计创作", {
                                  attachments: precedingUserAttachments,
                                  failedRunId: item.agentRunId,
                              })
                        : undefined;
                const partialTurnFailureMsg: CloudAgentChatMessage | null =
                    !isUser && item.status === "error" && Boolean(item.content?.trim())
                        ? {
                              id: `${item.id}-err`,
                              role: "error",
                              text: (item.error || "本轮执行未完成").trim(),
                          }
                        : null;

                return (
                    <div key={item.id} className="design-xiaoying-thread__message">
                        {activityFeedItems.length ? <AgentActivityFeed items={activityFeedItems} theme={theme} references={props.references} onFocusNode={props.onFocusNode} live={streaming} /> : null}
                        {chatMsg.text || chatMsg.formAnswer || (isUser && userAttachments?.length) ? (
                            <AgentChatMessage
                                item={chatMsg}
                                assistantName={appearance.agentName}
                                theme={theme}
                                references={props.references}
                                onFocusNode={props.onFocusNode}
                                isStreaming={streaming}
                                onWithdrawInterjection={item.agentInterjection === "queued" || interjectionState === "sending" ? props.onWithdrawInterjection : undefined}
                                withdrawing={props.withdrawingInterjectionId === item.id}
                                onRequeueInterjection={interjectionState === "undelivered" && props.onRequeueInterjection ? (msgId, mode) => props.onRequeueInterjection!(msgId, mode, cleanedText) : undefined}
                                onRetry={chatMsg.role === "error" ? retryHandler : undefined}
                                replyOptions={replyOptions}
                                onReplyOption={replyOptions && props.onAnswerQuestion ? props.onAnswerQuestion : undefined}
                                replyOptionsDisabled={props.submitting}
                            />
                        ) : null}
                        {partialTurnFailureMsg ? (
                            <AgentChatMessage
                                item={partialTurnFailureMsg}
                                assistantName={appearance.agentName}
                                theme={theme}
                                references={props.references}
                                onFocusNode={props.onFocusNode}
                                onRetry={retryHandler}
                            />
                        ) : null}
                        {!isUser && item.commercePlan && !item.agentContinuation ? (
                            <CreationAgentReview
                                outputPreference={outputPreference}
                                plan={item.commercePlan}
                                approval={isLastAssistant ? conversation.agentApproval : undefined}
                                submitting={Boolean(props.approvalSubmitting)}
                                onApprove={() => props.onApprove?.()}
                                onReject={() => props.onReject?.()}
                            />
                        ) : null}
                        {activityLabel ? <AgentWorkingMessage theme={theme} label={activityLabel} /> : null}
                        {media.length ? (
                            <div className="design-xiaoying-media-grid">
                                {media.map((m) => (
                                    <div key={m.storageKey || m.url} className="design-xiaoying-media-card">
                                        {m.kind === "video" ? <video src={m.url} controls playsInline preload="metadata" /> : <img src={m.url} alt={m.name || "生成结果"} loading="eager" decoding="async" />}
                                    </div>
                                ))}
                            </div>
                        ) : null}
                        {media.length && showMediaActions ? <DesignXiaoyingMediaActions media={media} onInsertMedia={props.onInsertMedia} onHandoffMedia={props.onHandoffMedia} /> : null}
                        {!props.hideDockedBars && isLastAssistant && planItems.length ? (
                            <AgentPlanBar items={planItems} theme={theme} minimized={planMin} onToggle={() => setPlanMin((v) => !v)} terminal={!props.submitting} waitingUser={Boolean(activeQuestion)} />
                        ) : null}
                        {isLastAssistant && conversation.agentApproval && !item.commercePlan ? (
                            <ApprovalCard
                                approval={{
                                    approvalId: conversation.agentApproval.approvalId,
                                    detail: conversation.agentApproval,
                                    reason: props.approvalReason || "",
                                }}
                                theme={theme}
                                submitting={Boolean(props.approvalSubmitting)}
                                onFocusNode={props.onFocusNode}
                                onReasonChange={(r) => props.onApprovalReasonChange?.(r)}
                                onApprove={(settings) => props.onApprove?.(settings)}
                                onReject={() => props.onReject?.()}
                            />
                        ) : null}
                        {!props.hideDockedBars && isAbsoluteLast && question && props.onAnswerQuestion ? (
                            question.options?.length || question.fields?.length ? (
                                <AgentQuestionBar question={question} theme={theme} disabled={props.submitting} onAnswer={props.onAnswerQuestion} />
                            ) : (
                                <DesignXiaoyingQuestion question={question} disabled={props.submitting} onAnswer={props.onAnswerQuestion} />
                            )
                        ) : null}
                    </div>
                );
            })}
            {awayFromBottom ? (
                <button type="button" className="agent-scroll-latest" onClick={scrollToLatest} aria-label="回到底部">
                    <ArrowDown className="size-3.5" aria-hidden="true" />
                    <span>回到底部</span>
                </button>
            ) : null}
        </div>
    );
}
