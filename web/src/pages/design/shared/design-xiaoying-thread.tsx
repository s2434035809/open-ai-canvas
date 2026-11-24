import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button, Input } from "antd";
import { Layers, Pencil, Plus, Palette, Sparkles, WandSparkles } from "lucide-react";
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
    AgentPendingToolCard,
    AgentPlanBar,
    AgentQuestionBar,
    AgentWorkingMessage,
    type CloudAgentChatMessage,
    type CloudAgentPlanItem,
    type CloudAgentUserQuestion,
} from "@/components/canvas/canvas-cloud-agent-chat-ui";
import "@/components/canvas/canvas-cloud-agent.css";
import { canvasThemes } from "@/lib/canvas-theme";
import type { CreationConversation, CreationMessage } from "@/pages/create/creation-types";
import {
    cancelAgentRun,
    createAgentRun,
    createAgentSession,
    decideAgentApproval,
    sendAgentMessage,
    subscribeAgentEvents,
    type AgentCreationAttachment,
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
    selectedTextModel?: string;
    selectedImageModel?: string;
    selectedVideoModel?: string;
    attachments?: AgentCreationAttachment[];
    pinnedSkillIds?: string[];
    allowMediaTasks?: boolean;
    sessionIdOverride?: string;
};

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

                const request: CreateAgentRunInput = {
                    ...buildCreationAgentRunInput({
                        conversation: conversationRef.current || undefined,
                        prompt: input.prompt,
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

                const existingRuns = (conversationRef.current?.agentRuns || []).filter((run) => run.sessionId === activeSessionId);
                const parentRunId = [...existingRuns].reverse().find((run) => run.status === "completed")?.id;
                const resp = parentRunId ? await sendAgentMessage(parentRunId, request) : await createAgentRun(request);

                const sessionObj: AgentSession =
                    sessionRef.current?.id === activeSessionId
                        ? sessionRef.current
                        : ({
                              id: activeSessionId,
                              surface: "creation",
                              title: creationAgentConversationTitle(input.prompt, input.attachments || []),
                          } as AgentSession);
                const projected = projectCreationAgentConversation(sessionObj, [...existingRuns, { ...resp.run, userPrompt: resp.run.userPrompt ?? request.prompt, sessionId: activeSessionId }]);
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
        async (decision: "approve" | "reject") => {
            const approvalId = conversation?.agentApproval?.approvalId;
            if (!activeRunId || !approvalId) return;
            setApprovalSubmitting(true);
            setError("");
            try {
                await decideAgentApproval(activeRunId, approvalId, decision);
                if (sessionId) await restoreSession(sessionId);
            } catch (approvalError) {
                setError(errorMessage(approvalError, "提交审批失败"));
            } finally {
                setApprovalSubmitting(false);
            }
        },
        [activeRunId, conversation?.agentApproval?.approvalId, restoreSession, sessionId],
    );

    const mediaItems = useMemo(() => extractCreationConversationMedia(conversation), [conversation]);

    return {
        conversation,
        setConversation,
        sessionId,
        setSessionId,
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
        sendMessage,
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
    outputPreference?: AgentOutputPreference;
    compact?: boolean;
    submitting?: boolean;
    approvalSubmitting?: boolean;
    onApprove?: () => void;
    onReject?: () => void;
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
    const outputPreference = props.outputPreference ?? "concise";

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

    const theme = canvasThemes.dark;
    const showMediaActions = Boolean(props.onInsertMedia || props.onHandoffMedia);
    const planItems: CloudAgentPlanItem[] = (conversation.agentPlanItems || []).map((entry, i) => ({
        id: entry.id || `plan-${i}`,
        title: entry.title || "执行步骤",
        status: entry.status === "done" || entry.status === "doing" ? entry.status : "pending",
    }));

    return (
        <div className={`design-xiaoying-thread agent-conversation-messages${props.compact ? " is-compact" : ""}`}>
            {layout.primary.map((item) => {
                const isUser = messageRole(item) === "user";
                const tasksForItem = item.agentRunId ? (layout.tasksByRunId.get(item.agentRunId) || []).filter((message) => message.id !== item.id && (message.mode === "image" || message.mode === "video")) : [];
                const isLastAssistant = item.id === layout.lastAssistantId;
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
                const chatMsg: CloudAgentChatMessage = {
                    id: item.id,
                    role: isUser ? "user" : item.status === "error" && !item.content?.trim() ? "error" : "assistant",
                    text: (item.content || item.error || "").trim(),
                    streaming,
                    attachments: userAttachments,
                };
                const reasoningText = !isUser ? (item.reasoning || "").trim() : "";
                const activityLabel = !isUser && streaming && !chatMsg.text ? item.agentActivity || "小影正在思考…" : "";
                const question = item.agentQuestion as CloudAgentUserQuestion | undefined;

                return (
                    <div key={item.id} className="design-xiaoying-thread__message">
                        {reasoningText ? <AgentActivityFeed items={[{ id: `${item.id}-reason`, role: "assistant", reasoning: true, text: reasoningText, streaming }]} theme={theme} live={streaming} /> : null}
                        {chatMsg.text || (isUser && userAttachments?.length) ? <AgentChatMessage item={chatMsg} theme={theme} isStreaming={streaming} /> : null}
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
                        {isLastAssistant && planItems.length ? <AgentPlanBar items={planItems} theme={theme} minimized={planMin} onToggle={() => setPlanMin((v) => !v)} terminal={!props.submitting} /> : null}
                        {isLastAssistant && conversation.agentApproval ? (
                            <AgentPendingToolCard
                                summary={conversation.agentApproval.reason || conversation.agentApproval.preview?.description || "小影请求确认执行"}
                                theme={theme}
                                onApprove={props.approvalSubmitting ? undefined : () => props.onApprove?.()}
                                onReject={props.approvalSubmitting ? undefined : () => props.onReject?.()}
                            />
                        ) : null}
                        {question && props.onAnswerQuestion ? (
                            question.options?.length || question.fields?.length ? (
                                <AgentQuestionBar question={question} theme={theme} disabled={props.submitting} onAnswer={props.onAnswerQuestion} />
                            ) : (
                                <DesignXiaoyingQuestion question={question} disabled={props.submitting} onAnswer={props.onAnswerQuestion} />
                            )
                        ) : null}
                    </div>
                );
            })}
        </div>
    );
}
