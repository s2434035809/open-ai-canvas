import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button, Dropdown, Input, Select } from "antd";
import { AppDrawer } from "@/components/ui/product/app-drawer";
import { AppModal } from "@/components/ui/product/app-modal";
import {
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    Bot,
    ChevronDown,
    ChevronRight,
    Copy,
    FileImage,
    Film,
    FolderPlus,
    ImagePlus,
    MessageSquare,
    MoreHorizontal,
    Paperclip,
    PanelRight,
    PanelLeft,
    Pencil,
    Pin,
    PinOff,
    Plus,
    Sparkles,
    Square,
    Trash2,
    User,
    WandSparkles,
    X,
    Download,
} from "lucide-react";

import { AIMessageMarkdown } from "@/components/ai/ai-message-markdown";
import { CachedResourceImage } from "@/components/cached-resource-image";
import { ModelPicker } from "@/components/model-picker";
import { IconButton } from "@/components/ui/base/buttons";
import { useApplicationPluginAdmission } from "@/components/plugins/require-application-plugin";
import { listAgentSessions, createAgentSession, deleteAgentSession, getAgentSession, cancelAgentRun, type AgentApproval, type AgentCreationAttachment, type AgentRun, type AgentSession } from "@/services/api/agent";
import { listSkills, type Skill } from "@/services/api/skills";
import { resolveResourceUrl, resourceIdFromStorageKey, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import {
    chatBranchContext,
    chatFailedMedia,
    chatGenerationMetadata,
    chatImageRatioOptions,
    chatMediaFromResult,
    chatPendingMedia,
    chatReferenceInputs,
    chatVideoRatioOptions,
    chatVideoReferenceRolesFor,
    groupChatSessions,
    latestActiveChatAgentRun,
    mergeChatMessages,
    projectRunMessages,
    projectRunTrace,
    type ChatMediaResult as MediaResult,
    type ChatMessage,
    type ChatMode,
    type ChatVideoReferenceRole,
} from "./chat-model";
import { clearChatBranchContext, loadChatBranchContext, loadChatLocalState, loadChatMedia, loadChatMessages, saveChatBranchContext, saveChatLocalState, saveChatMessages, type ChatProjectGroup } from "./chat-local-state";
import { useConfigStore, useEffectiveConfig } from "@/stores/use-config-store";
import { useDesignGeneration } from "@/pages/design/shared/use-design-generation";
import { designAgentRunInitialContent, uploadDesignAgentAttachment, useDesignXiaoying } from "@/pages/design/shared/use-design-xiaoying";
import { useDesignHandoffStore } from "@/pages/design/shared/use-design-handoff-store";
import { StudioSideRail } from "@/pages/design/shell/studio-side-rail";
import { AssetPickerModal, type InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { CapabilityBanner } from "@/pages/design/shared/capability-banner";
import { pickDefaultDesignModel } from "@/pages/design/shared/capabilities";
import { emitDesignDocumentsChanged, onDesignDocumentsChanged } from "@/pages/design/shared/design-events";
import { creationManagedModelSelection } from "@/pages/create/creation-agent-request";
import { useSkillLibraryAccess } from "@/lib/skill-access";
import { downloadBrowserMedia } from "@/services/browser-download";
import { modelCapabilityConfigFor, videoDurationOptions } from "@/lib/model-capabilities";
import { cn } from "@/lib/utils";
import { useAssetStore } from "@/stores/use-asset-store";

import "./chat.css";

type ChatHandoffTarget = "art" | "enhance" | "layers" | "suite/color";

function useConversationHistory(
    sessionId: string | undefined,
    onError: (message: string) => void,
    onApproval?: (approval: { runId: string; value: AgentApproval }) => void,
    onActiveRun?: (run?: AgentRun) => void,
    shouldKeepCurrentMessages?: (sessionId: string) => boolean,
) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [loadedSessionId, setLoadedSessionId] = useState<string>();
    useEffect(() => {
        if (!sessionId) {
            setMessages([]);
            setLoadedSessionId(undefined);
            onActiveRun?.(undefined);
            return;
        }
        const controller = new AbortController();
        setLoadedSessionId(undefined);
        // 新会话首条消息发送期间 send() 已插入用户消息，不能在这里清掉。
        if (!shouldKeepCurrentMessages?.(sessionId)) setMessages([]);
        onActiveRun?.(undefined);
        void Promise.all([getAgentSession(sessionId, controller.signal), loadChatMessages(sessionId), loadChatMedia(sessionId)])
            .then(([{ runs }, localMessages, legacyMedia]) => {
                if (controller.signal.aborted) return;
                const pendingApprovalRun = [...runs].reverse().find((run) => run.status === "waiting_approval" && run.approval);
                if (pendingApprovalRun?.approval) onApproval?.({ runId: pendingApprovalRun.id, value: pendingApprovalRun.approval });
                const activeRun = latestActiveChatAgentRun(runs);
                onActiveRun?.(activeRun);
                const serverMessages = runs.flatMap(projectRunMessages).filter((message) => !(activeRun && message.role === "assistant" && message.runId === activeRun.id));
                setMessages((current) => mergeChatMessages(serverMessages, [...legacyMedia, ...localMessages, ...current]));
                setLoadedSessionId(sessionId);
            })
            .catch((cause) => {
                if (!controller.signal.aborted) onError(cause instanceof Error ? cause.message : "会话读取失败");
            });
        return () => controller.abort();
    }, [onActiveRun, onApproval, onError, sessionId, shouldKeepCurrentMessages]);
    return [messages, setMessages, loadedSessionId] as const;
}

function formatDate(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("zh-CN", { month: "short", day: "numeric" });
}

function waitForResumeRetry(signal: AbortSignal, delayMs: number) {
    return new Promise<void>((resolve) => {
        if (signal.aborted) return resolve();
        const finish = () => {
            window.clearTimeout(timer);
            signal.removeEventListener("abort", finish);
            resolve();
        };
        const timer = window.setTimeout(finish, delayMs);
        signal.addEventListener("abort", finish, { once: true });
    });
}

type ActiveChatOperation = { mode: ChatMode; sessionId: string; controller: AbortController; detachOnSessionSwitch?: boolean; restoredRunId?: string; resuming?: boolean };

export function ChatModuleScreen() {
    const { conversationId } = useParams<{ conversationId?: string }>();
    const navigate = useNavigate();
    const verifyAdmission = useApplicationPluginAdmission();
    const config = useEffectiveConfig();
    const canManageSkills = useSkillLibraryAccess();
    const xiaoying = useDesignXiaoying();
    const generation = useDesignGeneration("chat");
    const handoff = useDesignHandoffStore();
    const [error, setError] = useState("");
    const [sessions, setSessions] = useState<AgentSession[]>([]);
    const [groups, setGroups] = useState<ChatProjectGroup[]>([]);
    const [localTitles, setLocalTitles] = useState<Record<string, string>>({});
    const [pinnedSessions, setPinnedSessions] = useState<string[]>([]);
    const [localStateReady, setLocalStateReady] = useState(false);
    const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
    const [mobileRailOpen, setMobileRailOpen] = useState(false);
    const [sessionId, setSessionId] = useState(conversationId);
    const sessionIdRef = useRef(sessionId);
    const [approval, setApproval] = useState<{ runId: string; value: AgentApproval }>();
    const [activeAgentRun, setActiveAgentRun] = useState<AgentRun>();
    const activeOperation = useRef<ActiveChatOperation | null>(null);
    // send() 为当前会话插入首条消息后，历史加载 effect 可能在其结束后才执行；
    // 用一次性标记保证该会话的首轮加载不清空刚追加的消息。
    const keepMessagesSessionRef = useRef<string | undefined>(undefined);
    // 当前会话存在活跃 send() 操作时保留刚插入的消息，避免加载 effect 把它们清空。
    const shouldKeepCurrentMessages = useCallback((targetSessionId: string) => {
        if (activeOperation.current?.sessionId === targetSessionId) return true;
        if (keepMessagesSessionRef.current === targetSessionId) {
            keepMessagesSessionRef.current = undefined;
            return true;
        }
        return false;
    }, []);
    const [messages, setMessages, loadedSessionId] = useConversationHistory(
        sessionId,
        useCallback((message) => setError(message), []),
        setApproval,
        setActiveAgentRun,
        shouldKeepCurrentMessages,
    );
    const [mode, setMode] = useState<ChatMode>("agent");
    const [prompt, setPrompt] = useState("");
    const [search, setSearch] = useState("");
    const [railCollapsed, setRailCollapsed] = useState(false);
    const [workspaceOpen, setWorkspaceOpen] = useState(() => typeof window !== "undefined" && window.innerWidth >= 1200);
    const [workspaceNarrow, setWorkspaceNarrow] = useState(() => typeof window !== "undefined" && window.innerWidth < 1120);
    const [assetPickerOpen, setAssetPickerOpen] = useState(false);
    const [liveAgentText, setLiveAgentText] = useState("");
    const [liveAgentReasoning, setLiveAgentReasoning] = useState("");
    const [liveAgentTrace, setLiveAgentTrace] = useState<string[]>([]);
    const [skills, setSkills] = useState<Skill[]>([]);
    const [sessionSkills, setSessionSkills] = useState<Record<string, string[]>>({});
    const [attachments, setAttachments] = useState<AgentCreationAttachment[]>([]);
    const [videoReferenceRoles, setVideoReferenceRoles] = useState<Record<string, ChatVideoReferenceRole>>({});
    const [selectedModel, setSelectedModel] = useState("");
    const [imageRatio, setImageRatio] = useState("1:1");
    const [imageCount, setImageCount] = useState("1");
    const [imageResolution, setImageResolution] = useState("");
    const [videoDuration, setVideoDuration] = useState("5");
    const [videoResolution, setVideoResolution] = useState("");
    const [videoRatio, setVideoRatio] = useState("");
    const [videoAudio, setVideoAudio] = useState(false);
    const [restoringAgentRun, setRestoringAgentRun] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const busy = xiaoying.busy || restoringAgentRun || generation.status === "submitting" || generation.status === "running";

    useEffect(() => {
        const syncViewport = () => {
            setWorkspaceNarrow(window.innerWidth < 1120);
            if (window.innerWidth >= 768) setMobileRailOpen(false);
        };
        window.addEventListener("resize", syncViewport);
        return () => window.removeEventListener("resize", syncViewport);
    }, []);

    const setVideoReferenceRole = useCallback((resourceId: string, role: ChatVideoReferenceRole) => {
        setVideoReferenceRoles((current) => {
            const next = { ...current };
            if (role === "first_frame" || role === "last_frame") {
                for (const [id, value] of Object.entries(next)) if (value === role) delete next[id];
            }
            next[resourceId] = role;
            return next;
        });
    }, []);

    useEffect(() => {
        const availableIds = new Set(attachments.filter((item) => item.kind === "image").map((item) => item.resourceId));
        setVideoReferenceRoles((current) => {
            const entries = Object.entries(current).filter(([id]) => availableIds.has(id));
            return entries.length === Object.keys(current).length ? current : Object.fromEntries(entries);
        });
    }, [attachments]);

    const stopOperation = useCallback(
        (operation = activeOperation.current) => {
            if (!operation) return;
            if (operation.detachOnSessionSwitch) {
                operation.controller.abort();
                if (operation.restoredRunId) void cancelAgentRun(operation.restoredRunId).catch((cause) => setError(cause instanceof Error ? cause.message : "停止小影任务失败"));
                return;
            }
            operation.controller.abort();
            if (operation.mode === "agent") xiaoying.stop();
            else generation.cancel();
        },
        [generation, xiaoying],
    );
    const switchSession = useCallback(
        (nextSessionId: string | undefined) => {
            if (sessionIdRef.current === nextSessionId) return;
            const operation = activeOperation.current;
            if (operation && operation.sessionId !== nextSessionId) {
                if (operation.detachOnSessionSwitch) operation.controller.abort();
                else stopOperation(operation);
                activeOperation.current = null;
            }
            sessionIdRef.current = nextSessionId;
            setSessionId(nextSessionId);
            setApproval(undefined);
            setMessages([]);
            setLiveAgentText("");
            setLiveAgentReasoning("");
            setLiveAgentTrace([]);
            setRestoringAgentRun(false);
        },
        [setMessages, stopOperation],
    );
    const switchSessionRef = useRef(switchSession);
    useEffect(() => {
        switchSessionRef.current = switchSession;
    }, [switchSession]);
    const previousConversationIdRef = useRef(conversationId);
    useEffect(() => {
        if (previousConversationIdRef.current === conversationId) return;
        previousConversationIdRef.current = conversationId;
        // 只在路由 conversationId 真实变化时同步；send() 内部 switchSession(activeSession) 后
        // 路由尚未更新的渲染帧不能回退成 switchSession(undefined) 中止刚发出的任务。
        if (sessionIdRef.current !== conversationId) switchSessionRef.current(conversationId);
    }, [conversationId]);
    useEffect(() => {
        sessionIdRef.current = sessionId;
    }, [sessionId]);
    useEffect(() => {
        if (activeOperation.current) return;
        if (!activeAgentRun || !sessionId || loadedSessionId !== sessionId || activeAgentRun.sessionId !== sessionId || !["queued", "running"].includes(activeAgentRun.status)) return;
        const operation: ActiveChatOperation = { mode: "agent", sessionId, controller: new AbortController(), detachOnSessionSwitch: true, restoredRunId: activeAgentRun.id };
        activeOperation.current = operation;
        setRestoringAgentRun(true);
        const isCurrent = () => activeOperation.current === operation && !operation.controller.signal.aborted;
        const refreshSession = async () => {
            const [{ runs }, localMessages, legacyMedia] = await Promise.all([getAgentSession(sessionId), loadChatMessages(sessionId), loadChatMedia(sessionId)]);
            if (!isCurrent()) return undefined;
            setMessages(mergeChatMessages(runs.flatMap(projectRunMessages), [...legacyMedia, ...localMessages]));
            return latestActiveChatAgentRun(runs);
        };
        const resumeLoop = async () => {
            let run = activeAgentRun;
            let retry = 0;
            while (isCurrent()) {
                operation.restoredRunId = run.id;
                operation.resuming = true;
                const initial = designAgentRunInitialContent(run);
                setLiveAgentText(initial.assistant);
                setLiveAgentReasoning(initial.reasoning);
                setLiveAgentTrace(projectRunTrace(run));
                const result = await xiaoying.resume(run, {
                    signal: operation.controller.signal,
                    onEvent: (event) => {
                        if (!isCurrent()) return;
                        if (event.kind === "assistant") setLiveAgentText(event.text);
                        else if (event.kind === "reasoning") setLiveAgentReasoning(event.text);
                        else if (event.kind === "tool") {
                            const item = `${event.status === "completed" ? "已完成" : event.status === "failed" ? "失败" : "开始"}：${event.toolName || "工具步骤"}`;
                            setLiveAgentTrace((current) => [...current, item]);
                        } else if (event.kind === "status") {
                            setLiveAgentTrace((current) => [...current, `状态：${event.status}`]);
                        } else if (event.kind === "approval") {
                            setApproval({ runId: run.id, value: event.approval });
                            setLiveAgentTrace((current) => [...current, "等待确认后继续"]);
                        }
                    },
                });
                operation.resuming = false;
                if (!isCurrent()) return;
                if (result.approval && result.runId) setApproval({ runId: result.runId, value: result.approval });
                const nextRun = await refreshSession();
                if (!isCurrent()) return;
                if (!nextRun || nextRun.id !== run.id || !["queued", "running"].includes(nextRun.status)) {
                    setActiveAgentRun(nextRun);
                    return;
                }
                run = nextRun;
                retry += 1;
                operation.resuming = false;
                await waitForResumeRetry(operation.controller.signal, Math.min(1000 * 2 ** Math.min(retry - 1, 4), 15000));
                if (!isCurrent()) return;
            }
        };
        void resumeLoop()
            .catch((cause) => {
                if (isCurrent()) setError(cause instanceof Error ? cause.message : "恢复小影任务失败");
            })
            .finally(() => {
                const stillCurrent = isCurrent();
                if (activeOperation.current === operation) activeOperation.current = null;
                if (stillCurrent) {
                    setRestoringAgentRun(false);
                    setLiveAgentText("");
                    setLiveAgentReasoning("");
                    setLiveAgentTrace([]);
                }
            });
        return () => {
            if (activeOperation.current === operation) {
                operation.controller.abort();
                activeOperation.current = null;
            }
        };
    }, [activeAgentRun, loadedSessionId, sessionId, setMessages, xiaoying.resume]);
    useEffect(() => {
        let active = true;
        void loadChatLocalState()
            .then((state) => {
                if (!active) return;
                setGroups(state.groups);
                setLocalTitles(state.titles);
                setPinnedSessions(state.pinnedSessions);
                setSessionSkills(state.skills);
                setLocalStateReady(true);
            })
            .catch((cause) => setError(cause instanceof Error ? cause.message : "本地对话元数据读取失败"));
        return () => {
            active = false;
        };
    }, []);
    useEffect(() => {
        if (localStateReady) void saveChatLocalState({ groups, titles: localTitles, pinnedSessions, skills: sessionSkills }).catch((cause) => setError(cause instanceof Error ? cause.message : "本地对话元数据保存失败"));
    }, [groups, localStateReady, localTitles, pinnedSessions, sessionSkills]);
    useEffect(() => {
        if (!sessionId || loadedSessionId !== sessionId) return;
        const timer = window.setTimeout(() => void saveChatMessages(sessionId, messages).catch((cause) => setError(cause instanceof Error ? cause.message : "对话记录本地保存失败")), 300);
        return () => window.clearTimeout(timer);
    }, [loadedSessionId, messages, sessionId]);
    useEffect(() => {
        const controller = new AbortController();
        void listAgentSessions({ surface: "creation", limit: 100, signal: controller.signal })
            .then(({ sessions: next }) => setSessions(next))
            .catch((cause) => {
                if (!controller.signal.aborted) setError(cause instanceof Error ? `对话列表读取失败：${cause.message}` : "对话列表读取失败");
            });
        let active = true;
        if (canManageSkills)
            void listSkills({ scope: "mine", page: 1, pageSize: 30 })
                .then(({ skills: next }) => {
                    if (active) setSkills(next);
                })
                .catch((cause) => {
                    if (active) setError(cause instanceof Error ? `技能列表读取失败：${cause.message}` : "技能列表读取失败");
                });
        return () => {
            active = false;
            controller.abort();
        };
    }, [canManageSkills]);
    useEffect(() => {
        const list = mode === "image" ? generation.models.image : mode === "video" ? generation.models.video : generation.models.text;
        const configured = mode === "image" ? config.imageModel : mode === "video" ? config.videoModel : config.textModel;
        if (selectedModel && list.includes(selectedModel)) return;
        setSelectedModel(pickDefaultDesignModel(config, list, selectedModel, configured));
    }, [config.imageModel, config.textModel, config.videoModel, generation.models, mode, selectedModel]);

    const organizedSessions = useMemo(
        () =>
            groupChatSessions(
                sessions.map((session) => ({ ...session, title: localTitles[session.id] || session.title })),
                groups,
                search,
                pinnedSessions,
            ),
        [groups, localTitles, pinnedSessions, search, sessions],
    );
    const visibleSessions = useMemo(() => [...organizedSessions.pinned, ...organizedSessions.groups.flatMap((group) => group.sessions), ...organizedSessions.ungrouped], [organizedSessions]);
    const modelCapabilities = useMemo(() => modelCapabilityConfigFor(config, selectedModel), [config, selectedModel]);
    const imageRatios = useMemo(() => chatImageRatioOptions(modelCapabilities.image), [modelCapabilities.image]);
    const videoRatios = useMemo(() => chatVideoRatioOptions(modelCapabilities.video), [modelCapabilities.video]);
    const imageResolutions = modelCapabilities.image?.resolution.supported ? modelCapabilities.image.resolution.values : [];
    const videoResolutions = modelCapabilities.video?.resolutions || [];
    const durationOptions = modelCapabilities.video ? videoDurationOptions(modelCapabilities.video, videoResolution) : [];
    const imageOutputCounts = Array.from({ length: Math.max(1, modelCapabilities.image?.maxOutputs || 1) }, (_, index) => String(index + 1));

    useEffect(() => {
        if (!imageRatios.includes(imageRatio)) setImageRatio(imageRatios[0] || "auto");
        if (imageResolutions.length && !imageResolutions.includes(imageResolution)) setImageResolution(modelCapabilities.image?.resolution.default || imageResolutions[0] || "");
        if (!imageOutputCounts.includes(imageCount)) setImageCount(imageOutputCounts[0] || "1");
        if (videoRatios.length && !videoRatios.includes(videoRatio)) setVideoRatio(modelCapabilities.video?.defaultRatio || videoRatios[0] || "");
        if (videoResolutions.length && !videoResolutions.includes(videoResolution)) setVideoResolution(modelCapabilities.video?.defaultResolution || videoResolutions[0] || "");
        if (durationOptions.length && !durationOptions.includes(Number(videoDuration))) setVideoDuration(String(modelCapabilities.video?.duration.default || durationOptions[0]));
    }, [durationOptions, imageCount, imageOutputCounts, imageRatio, imageRatios, imageResolution, imageResolutions, modelCapabilities.image, modelCapabilities.video, videoDuration, videoRatio, videoRatios, videoResolution, videoResolutions]);
    const currentSession = sessions.find((session) => session.id === sessionId);
    const selectedSkills = sessionId ? sessionSkills[sessionId] || [] : [];
    const setSelectedSkills = useCallback(
        (next: string[] | ((current: string[]) => string[])) => {
            if (!sessionId) return;
            setSessionSkills((current) => {
                const selected = current[sessionId] || [];
                const value = typeof next === "function" ? next(selected) : next;
                return { ...current, [sessionId]: [...new Set(value)] };
            });
        },
        [sessionId],
    );
    const sessionTitle = useCallback((session: AgentSession) => localTitles[session.id] || session.title || "未命名对话", [localTitles]);
    const togglePinnedSession = useCallback((targetSessionId: string) => {
        setPinnedSessions((current) => (current.includes(targetSessionId) ? current.filter((id) => id !== targetSessionId) : [...current, targetSessionId]));
    }, []);
    const append = useCallback((next: ChatMessage | ChatMessage[]) => setMessages((current) => [...current, ...(Array.isArray(next) ? next : [next])]), [setMessages]);

    const createConversation = useCallback(async () => {
        try {
            await verifyAdmission();
            const result = await createAgentSession({ surface: "creation", title: "新对话" });
            setSessions((current) => [result.session, ...current]);
            switchSession(result.session.id);
            navigate(`/plugins/design/chat/${encodeURIComponent(result.session.id)}`);
            setMessages([]);
            setPrompt("");
            setError("");
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "新建对话失败");
        }
    }, [navigate, setMessages, switchSession, verifyAdmission]);

    const createBranch = useCallback(
        async (throughMessageId?: string) => {
            try {
                await verifyAdmission();
                const contextMessages = throughMessageId ? messages.slice(0, messages.findIndex((message) => message.id === throughMessageId) + 1) : messages;
                const context = chatBranchContext(contextMessages);
                if (!context.length) throw new Error("当前对话没有可用于分支的上下文。");
                const created = await createAgentSession({ surface: "creation", title: `${currentSession ? sessionTitle(currentSession) : "新对话"} · 分支` });
                setSessions((current) => [created.session, ...current]);
                switchSession(created.session.id);
                setMessages([]);
                setPrompt("");
                navigate(`/plugins/design/chat/${encodeURIComponent(created.session.id)}`);
                await saveChatBranchContext(created.session.id, context);
                setWorkspaceOpen(false);
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : "创建分支失败");
            }
        },
        [currentSession, messages, navigate, sessionTitle, switchSession, verifyAdmission],
    );

    const createProjectGroup = useCallback(() => {
        const name = window.prompt("项目组名称")?.trim();
        if (!name) return;
        const now = new Date().toISOString();
        setGroups((current) => [...current, { id: crypto.randomUUID(), name, sessionIds: [], createdAt: now, updatedAt: now }]);
    }, []);

    const renameProjectGroup = useCallback((group: ChatProjectGroup) => {
        const name = window.prompt("重命名项目组", group.name)?.trim();
        if (!name) return;
        setGroups((current) => current.map((item) => (item.id === group.id ? { ...item, name, updatedAt: new Date().toISOString() } : item)));
    }, []);

    const deleteProjectGroup = useCallback((groupId: string) => {
        setGroups((current) => current.filter((item) => item.id !== groupId));
        setCollapsedGroups((current) => current.filter((id) => id !== groupId));
    }, []);

    const [renameTarget, setRenameTarget] = useState<AgentSession | null>(null);
    const [renameDraft, setRenameDraft] = useState("");
    const [deleteTarget, setDeleteTarget] = useState<AgentSession | null>(null);
    const [deletingSession, setDeletingSession] = useState(false);

    useEffect(
        () =>
            onDesignDocumentsChanged(() => {
                void listAgentSessions({ surface: "creation", limit: 50 })
                    .then((res) => setSessions(res.sessions))
                    .catch(() => undefined);
            }),
        [],
    );

    const renameSession = useCallback(
        (session: AgentSession) => {
            setRenameTarget(session);
            setRenameDraft(sessionTitle(session));
        },
        [sessionTitle],
    );

    const confirmRenameSession = useCallback(() => {
        const title = renameDraft.trim();
        if (!renameTarget || !title) return;
        setLocalTitles((current) => ({ ...current, [renameTarget.id]: title }));
        setRenameTarget(null);
    }, [renameDraft, renameTarget]);

    const assignSessionGroup = useCallback((targetSessionId: string, groupId: string) => {
        setGroups((current) => current.map((group) => ({ ...group, sessionIds: group.id === groupId ? [...new Set([...group.sessionIds, targetSessionId])] : group.sessionIds.filter((id) => id !== targetSessionId), updatedAt: new Date().toISOString() })));
    }, []);

    const deleteSession = useCallback(
        async (session: AgentSession) => {
            try {
                await verifyAdmission();
                await deleteAgentSession(session.id);
                emitDesignDocumentsChanged();
                setSessions((current) => current.filter((item) => item.id !== session.id));
                setGroups((current) => current.map((group) => ({ ...group, sessionIds: group.sessionIds.filter((id) => id !== session.id) })));
                setLocalTitles((current) => {
                    const next = { ...current };
                    delete next[session.id];
                    return next;
                });
                setPinnedSessions((current) => current.filter((id) => id !== session.id));
                if (session.id === sessionId) {
                    switchSession(undefined);
                    navigate("/plugins/design/chat");
                }
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : "删除失败");
            }
        },
        [navigate, sessionId, switchSession, verifyAdmission],
    );

    const confirmDeleteSession = useCallback(async () => {
        if (!deleteTarget) return;
        setDeletingSession(true);
        try {
            await deleteSession(deleteTarget);
        } finally {
            setDeletingSession(false);
            setDeleteTarget(null);
        }
    }, [deleteSession, deleteTarget]);

    const handleAssetInsert = useCallback(async (items: InsertAssetPayload[]) => {
        const next: AgentCreationAttachment[] = [];
        for (const item of items) {
            if (item.kind !== "image" && item.kind !== "video" && item.kind !== "audio") continue;
            const resourceId = resourceIdFromStorageKey(item.storageKey);
            if (!resourceId) {
                setError(`素材“${item.title}”没有可复用的资源记录，请先重新上传。`);
                continue;
            }
            next.push({
                resourceId,
                storageKey: resourceStorageKey(resourceId) as `resource:${string}`,
                kind: item.kind,
                role: "reference",
                name: item.title || "素材库附件",
            });
        }
        if (next.length) setAttachments((current) => [...current, ...next]);
    }, []);

    const decideApproval = useCallback(
        async (decision: "approve" | "reject") => {
            if (!approval) return;
            try {
                await verifyAdmission();
                await xiaoying.decideApproval(approval.runId, approval.value.approvalId, decision);
                setApproval(undefined);
                if (sessionId) {
                    const { runs } = await getAgentSession(sessionId);
                    const [localMessages, legacyMedia] = await Promise.all([loadChatMessages(sessionId), loadChatMedia(sessionId)]);
                    setMessages(mergeChatMessages(runs.flatMap(projectRunMessages), [...legacyMedia, ...localMessages]));
                }
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : "审批提交失败");
            }
        },
        [approval, sessionId, setMessages, verifyAdmission, xiaoying],
    );

    const send = useCallback(
        async (event?: FormEvent) => {
            event?.preventDefault();
            const content = prompt.trim();
            if (!content || busy || activeOperation.current) return;
            setError("");
            let activeSession = sessionId;
            let operation: ActiveChatOperation | undefined;
            let mediaMessageId: string | undefined;
            let pendingMedia: MediaResult | undefined;
            try {
                operation = { mode, sessionId: activeSession || "", controller: new AbortController() };
                activeOperation.current = operation;
                await verifyAdmission();
                if (operation.controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
                if (!activeSession) {
                    const created = await createAgentSession({ surface: "creation", title: content.slice(0, 36) });
                    if (operation.controller.signal.aborted) {
                        void deleteAgentSession(created.session.id).catch(() => undefined);
                        throw new DOMException("Aborted", "AbortError");
                    }
                    activeSession = created.session.id;
                    operation.sessionId = activeSession;
                    keepMessagesSessionRef.current = activeSession;
                    setSessions((current) => [created.session, ...current]);
                    switchSession(activeSession);
                    navigate(`/plugins/design/chat/${encodeURIComponent(activeSession)}`, { replace: true });
                } else {
                    operation.sessionId = activeSession;
                }
                const isCurrent = () => activeOperation.current === operation && !operation!.controller.signal.aborted;
                if (!isCurrent()) throw new DOMException("Aborted", "AbortError");
                const userMessage: ChatMessage = { id: crypto.randomUUID(), role: "user", mode: operation.mode, content, createdAt: new Date().toISOString(), attachments: attachments.length ? attachments : undefined };
                append(userMessage);
                void saveChatMessages(activeSession, [...messages, userMessage]).catch((cause) => setError(cause instanceof Error ? cause.message : "对话记录本地保存失败"));
                setPrompt("");
                if (operation.mode === "agent") {
                    const trace: string[] = [];
                    setLiveAgentText("");
                    setLiveAgentReasoning("");
                    setLiveAgentTrace([]);
                    const creationContext = await loadChatBranchContext(activeSession);
                    if (!isCurrent()) throw new DOMException("Aborted", "AbortError");
                    const defaultImageModel = pickDefaultDesignModel(config, generation.models.image, undefined, config.imageModel);
                    const defaultVideoModel = pickDefaultDesignModel(config, generation.models.video, undefined, config.videoModel);
                    const imageSelection = defaultImageModel ? creationManagedModelSelection(config, defaultImageModel) : undefined;
                    const videoSelection = defaultVideoModel ? creationManagedModelSelection(config, defaultVideoModel) : undefined;
                    const mediaSettings =
                        imageSelection || videoSelection
                            ? {
                                  ...(imageSelection ? { image: { selection: imageSelection, selectionMode: "preferred" as const, parameterMode: "auto" as const } } : {}),
                                  ...(videoSelection ? { video: { selection: videoSelection, selectionMode: "preferred" as const, parameterMode: "auto" as const } } : {}),
                              }
                            : undefined;
                    const result = await xiaoying.run({
                        prompt: content,
                        surface: "creation",
                        sessionId: activeSession,
                        selectedModel: selectedModel || undefined,
                        reasoningMode: "off",
                        outputPreference: "concise",
                        permissionMode: "auto",
                        maxGenerationTasks: 12,
                        maxVideoSeconds: 60,
                        ...(mediaSettings ? { mediaSettings } : {}),
                        attachments,
                        creationContext,
                        pinnedSkillIds: selectedSkills,
                        signal: operation.controller.signal,
                        onEvent: (event) => {
                            if (!isCurrent()) return;
                            if (event.kind === "assistant") setLiveAgentText(event.text);
                            else if (event.kind === "reasoning") setLiveAgentReasoning(event.text);
                            else if (event.kind === "tool") {
                                const item = `${event.status === "completed" ? "已完成" : event.status === "failed" ? "失败" : "开始"}：${event.toolName || "工具步骤"}`;
                                trace.push(item);
                                setLiveAgentTrace((current) => [...current, item]);
                            } else if (event.kind === "approval") {
                                trace.push("等待确认后继续");
                                setLiveAgentTrace((current) => [...current, "等待确认后继续"]);
                            }
                        },
                    });
                    if (creationContext.length) {
                        try {
                            await clearChatBranchContext(activeSession);
                        } catch (cause) {
                            setError(cause instanceof Error ? `分支上下文已发送，但本地清理失败：${cause.message}` : "分支上下文已发送，但本地清理失败");
                        }
                    }
                    if (!isCurrent()) throw new DOMException("Aborted", "AbortError");
                    if (result.runId) {
                        const persistedUserMessage = { ...userMessage, id: `user-${result.runId}`, runId: result.runId };
                        setMessages((current) => current.map((item) => (item.id === userMessage.id ? persistedUserMessage : item)));
                    }
                    if (result.approval && result.runId) setApproval({ runId: result.runId, value: result.approval });
                    const fallback = result.status === "waiting_approval" ? "等待确认后继续。" : result.status === "cancelled" ? "已停止。" : result.failureMessage || "已完成。";
                    append({ id: `assistant-${result.runId || crypto.randomUUID()}`, role: "assistant", mode: operation.mode, content: result.summary || fallback, createdAt: new Date().toISOString(), trace });
                    setLiveAgentText("");
                    setLiveAgentReasoning("");
                    setLiveAgentTrace([]);
                } else {
                    const references = chatReferenceInputs(attachments, operation.mode, videoReferenceRoles);
                    const configOverrides =
                        operation.mode === "image"
                            ? { size: imageRatio, imageResolution, count: imageCount }
                            : operation.mode === "video"
                              ? { size: videoRatio || imageRatio, videoSeconds: videoDuration, vquality: videoResolution, videoGenerateAudio: String(videoAudio) }
                              : undefined;
                    const taskIds: string[] = [];
                    if (operation.mode === "image" || operation.mode === "video") {
                        mediaMessageId = `task-${crypto.randomUUID()}`;
                        pendingMedia = chatPendingMedia(operation.mode, content, selectedModel, {
                            aspectRatio: operation.mode === "video" ? videoRatio : imageRatio,
                            resolution: operation.mode === "video" ? videoResolution : imageResolution,
                            ...(operation.mode === "video" ? { durationSeconds: Number(videoDuration) || 5 } : {}),
                        });
                        append({ id: mediaMessageId, role: "assistant", mode: operation.mode, content: operation.mode === "video" ? "正在生成视频…" : "正在生成图片…", createdAt: new Date().toISOString(), media: pendingMedia });
                    }
                    const result = await generation.run({
                        mode: operation.mode,
                        model: selectedModel || undefined,
                        prompt: content,
                        textHistory: messages.map((item) => ({ role: item.role, content: item.content })),
                        ...references,
                        ...(configOverrides ? { configOverrides } : {}),
                        metadata: chatGenerationMetadata(operation.mode),
                        signal: operation.controller.signal,
                        onTaskUpdate: (task) => {
                            if (!isCurrent()) return;
                            if (task.id && !taskIds.includes(task.id)) taskIds.push(task.id);
                            if (mediaMessageId && pendingMedia) {
                                pendingMedia = { ...pendingMedia, status: task.status, taskIds: [...taskIds] };
                                setMessages((current) => current.map((item) => (item.id === mediaMessageId && item.media ? { ...item, media: pendingMedia } : item)));
                            }
                        },
                    });
                    if (!isCurrent()) throw new DOMException("Aborted", "AbortError");
                    if (operation.mode === "text") {
                        append({ id: `text-${crypto.randomUUID()}`, role: "assistant", mode: operation.mode, content: result.text || result.reasoning || "已完成。", createdAt: new Date().toISOString() });
                    } else {
                        const media = {
                            ...chatMediaFromResult(operation.mode, content, selectedModel, result, {
                                aspectRatio: operation.mode === "video" ? videoRatio : imageRatio,
                                resolution: operation.mode === "video" ? videoResolution : imageResolution,
                                ...(operation.mode === "video" ? { durationSeconds: Number(videoDuration) || 5 } : {}),
                            }),
                            taskIds,
                        };
                        setMessages((current) => current.map((item) => (item.id === mediaMessageId ? { ...item, content: result.text || (operation!.mode === "video" ? "视频生成完成" : "图片生成完成"), media } : item)));
                    }
                }
                setAttachments([]);
            } catch (cause) {
                setLiveAgentText("");
                setLiveAgentReasoning("");
                setLiveAgentTrace([]);
                const aborted = (cause as Error)?.name === "AbortError" || operation?.controller.signal.aborted;
                if (operation && activeOperation.current === operation && mediaMessageId && pendingMedia) {
                    const media = aborted ? { ...pendingMedia, status: "cancelled" } : chatFailedMedia(pendingMedia, cause instanceof Error ? cause.message : "生成失败");
                    setMessages((current) => current.map((item) => (item.id === mediaMessageId ? { ...item, content: aborted ? "已停止生成。" : "生成失败。", media } : item)));
                }
                if (!aborted) setError(cause instanceof Error ? cause.message : "发送失败");
            } finally {
                if (operation && activeOperation.current === operation) activeOperation.current = null;
            }
        },
        [
            append,
            attachments,
            busy,
            generation,
            imageCount,
            imageRatio,
            imageResolution,
            messages,
            mode,
            navigate,
            prompt,
            selectedModel,
            selectedSkills,
            sessionId,
            setMessages,
            switchSession,
            verifyAdmission,
            videoAudio,
            videoDuration,
            videoRatio,
            videoReferenceRoles,
            videoResolution,
            xiaoying,
        ],
    );

    const stop = useCallback(() => stopOperation(), [stopOperation]);
    const onFiles = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files || []);
        const uploaded: AgentCreationAttachment[] = [];
        for (const file of files) {
            try {
                uploaded.push(await uploadDesignAgentAttachment(file));
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : "附件上传失败");
            }
        }
        if (uploaded.length) setAttachments((current) => [...current, ...uploaded]);
        event.target.value = "";
    }, []);
    const onPaste = useCallback(async (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
        const images = Array.from(event.clipboardData.items)
            .filter((item) => item.type.startsWith("image/"))
            .map((item, index) => (item.getAsFile() ? new File([item.getAsFile()!], `pasted-reference-${Date.now()}-${index}.${item.type.split("/")[1] || "png"}`, { type: item.type }) : null))
            .filter((file): file is File => Boolean(file));
        if (!images.length) return;
        event.preventDefault();
        const uploaded: AgentCreationAttachment[] = [];
        for (const file of images) {
            try {
                uploaded.push(await uploadDesignAgentAttachment(file));
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : "粘贴图片上传失败");
            }
        }
        if (uploaded.length) setAttachments((current) => [...current, ...uploaded]);
    }, []);
    const sendHandoff = useCallback(
        (target: ChatHandoffTarget, media: MediaResult) => {
            const items =
                media.mode === "image"
                    ? (media.images || []).map((item, index) => ({ kind: "image" as const, name: `${media.prompt.slice(0, 20)}-${index + 1}`, url: item.dataUrl, storageKey: item.storageKey }))
                    : media.video
                      ? [{ kind: "video" as const, name: media.prompt.slice(0, 20), url: media.video.dataUrl, storageKey: media.video.storageKey }]
                      : [];
            if (items.length) {
                handoff.send(target, items, "chat");
                navigate(`/plugins/design/${target}`);
            }
        },
        [handoff, navigate],
    );
    const addWorkspaceReference = useCallback((attachment: AgentCreationAttachment) => {
        setAttachments((current) => (current.some((item) => item.resourceId === attachment.resourceId) ? current : [...current, attachment]));
    }, []);
    const useMediaPrompt = useCallback((nextMode: ChatMode, value: string, media?: MediaResult) => {
        setMode(nextMode);
        setPrompt(value);
        if (!media) return;
        const references = media.mode === "image" ? media.images || [] : media.video ? [media.video] : [];
        const nextAttachments = references.flatMap((reference, index) => {
            const resourceId = resourceIdFromStorageKey(reference.storageKey);
            if (!resourceId) return [];
            return [
                {
                    resourceId,
                    storageKey: resourceStorageKey(resourceId) as `resource:${string}`,
                    kind: media.mode === "video" ? ("video" as const) : ("image" as const),
                    role: "reference" as const,
                    name: `${media.mode === "video" ? "视频参考" : "生成参考图"} ${index + 1}`,
                },
            ];
        });
        if (nextAttachments.length) setAttachments(nextAttachments);
    }, []);
    const downloadMedia = useCallback(async (media: MediaResult) => {
        try {
            if (media.mode === "image") {
                for (const [index, image] of (media.images || []).entries()) {
                    await downloadBrowserMedia({ storageKey: image.storageKey, url: image.dataUrl, fileName: `design-chat-${index + 1}.png` });
                }
            } else if (media.video) {
                await downloadBrowserMedia({ storageKey: media.video.storageKey, url: media.video.dataUrl, fileName: "design-chat-video.mp4" });
            }
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "下载失败");
        }
    }, []);
    const saveMediaToAssets = useCallback(
        (media: MediaResult) => {
            if (media.mode !== "image" || !media.images?.length) return;
            for (const [index, image] of media.images.entries()) {
                const storageKey = image.storageKey || undefined;
                const src = image.dataUrl || resolveResourceUrl(storageKey);
                if (!src) continue;
                useAssetStore.getState().addAsset({
                    kind: "image",
                    title: `${media.prompt.slice(0, 28) || "AI 对话图片"}${media.images.length > 1 ? ` ${index + 1}` : ""}`,
                    coverUrl: src,
                    tags: ["设计工作台", "AI 对话"],
                    source: "design-studio",
                    status: "draft",
                    metadata: { source: "design-studio", conversationId: sessionId, taskIds: media.taskIds || [] },
                    data: { dataUrl: src, storageKey, width: image.width || 0, height: image.height || 0, bytes: 0, mimeType: "image/png" },
                });
            }
        },
        [sessionId],
    );

    const renderConversation = (session: AgentSession) => {
        const title = sessionTitle(session);
        const pinned = pinnedSessions.includes(session.id);
        const currentGroupId = groups.find((group) => group.sessionIds.includes(session.id))?.id || "";
        return (
            <div className="design-chat-conversation" key={session.id} aria-current={session.id === sessionId ? "page" : undefined}>
                <button
                    type="button"
                    title={title}
                    onClick={() => {
                        switchSession(session.id);
                        navigate(`/plugins/design/chat/${encodeURIComponent(session.id)}`);
                    }}
                >
                    <span>{title}</span>
                    <small>{formatDate(session.updatedAt)}</small>
                </button>
                <Dropdown
                    trigger={["click"]}
                    placement="bottomRight"
                    classNames={{ root: "mona-dark-dropdown" }}
                    menu={{
                        selectedKeys: [`group:${currentGroupId}`],
                        items: [
                            {
                                key: "group",
                                label: "移入项目组",
                                icon: <FolderPlus size={14} />,
                                children: [
                                    { key: "group:", label: "未分组", onClick: () => assignSessionGroup(session.id, "") },
                                    ...groups.map((group) => ({ key: `group:${group.id}`, label: group.name, onClick: () => assignSessionGroup(session.id, group.id) })),
                                ],
                            },
                            { key: "pin", label: pinned ? "取消置顶" : "置顶", icon: pinned ? <PinOff size={14} /> : <Pin size={14} />, onClick: () => togglePinnedSession(session.id) },
                            { key: "rename", label: "重命名", icon: <Pencil size={14} />, onClick: () => renameSession(session) },
                            { key: "delete", label: "删除", icon: <Trash2 size={14} />, danger: true, onClick: () => setDeleteTarget(session) },
                        ],
                    }}
                >
                    <button className="design-chat-icon-button design-chat-session-menu" type="button" aria-label={`${title}的更多操作`} title="更多操作">
                        <MoreHorizontal size={16} />
                    </button>
                </Dropdown>
            </div>
        );
    };

    return (
        <div className="design-chat">
            <StudioSideRail title="AI 对话" collapsed={railCollapsed} onCollapsedChange={setRailCollapsed} className="design-chat-rail">
                <div className="design-chat-rail-content">
                    <div className="design-chat-rail-section-label">创作</div>
                    <div className="design-chat-rail-actions">
                        <button
                            className={cn("design-chat-rail-item", "is-current-chat")}
                            type="button"
                            onClick={() => {
                                if (!sessionId && sessions[0]) {
                                    switchSession(sessions[0].id);
                                    navigate(`/plugins/design/chat/${encodeURIComponent(sessions[0].id)}`);
                                }
                            }}
                        >
                            <MessageSquare size={15} />
                            <span>当前对话</span>
                        </button>
                        <button className="design-chat-rail-item" type="button" onClick={() => void createConversation()}>
                            <Plus size={15} />
                            <span>新建对话</span>
                        </button>
                        <button className="design-chat-rail-item" type="button" onClick={createProjectGroup}>
                            <FolderPlus size={15} />
                            <span>新建项目组</span>
                        </button>
                    </div>
                    <div className="design-chat-rail-section-label is-spaced">对话项目</div>
                    <input className="design-chat-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索对话…" aria-label="搜索对话" />
                    <div className="design-chat-conversations" aria-label="对话列表">
                        {organizedSessions.pinned.length ? (
                            <section className="design-chat-session-group" aria-label="置顶对话">
                                <div className="design-chat-group-heading">
                                    <strong>置顶</strong>
                                    <small>{organizedSessions.pinned.length}</small>
                                </div>
                                {organizedSessions.pinned.map(renderConversation)}
                            </section>
                        ) : null}
                        {organizedSessions.groups.map((group) => (
                            <section className="design-chat-session-group" key={group.id}>
                                <div className="design-chat-group-heading">
                                    <button type="button" aria-expanded={!collapsedGroups.includes(group.id)} onClick={() => setCollapsedGroups((current) => (current.includes(group.id) ? current.filter((id) => id !== group.id) : [...current, group.id]))}>
                                        {collapsedGroups.includes(group.id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                                        {group.name}
                                        <small>{group.sessions.length}</small>
                                    </button>
                                    <IconButton icon={Pencil} size="sm" aria-label={`重命名项目组${group.name}`} onClick={() => renameProjectGroup(group)} />
                                    <IconButton icon={Trash2} size="sm" aria-label={`删除项目组${group.name}`} onClick={() => deleteProjectGroup(group.id)} />
                                </div>
                                {!collapsedGroups.includes(group.id) ? group.sessions.map(renderConversation) : null}
                            </section>
                        ))}
                        {organizedSessions.ungrouped.map(renderConversation)}
                        {!visibleSessions.length ? <p className="design-chat-muted">暂无会话</p> : null}
                    </div>
                </div>
            </StudioSideRail>
            <main className="design-chat-main">
                <div className="design-chat-floating-bar">
                    <button className="design-chat-button design-chat-mobile-rail-toggle" type="button" onClick={() => setMobileRailOpen(true)}>
                        <PanelLeft size={15} />
                        对话
                    </button>
                    {!workspaceOpen || workspaceNarrow ? (
                        <button
                            className="design-chat-icon-button design-chat-workspace-fab"
                            type="button"
                            aria-label="展开工作区"
                            title="展开工作区"
                            aria-pressed={workspaceOpen}
                            aria-expanded={workspaceOpen}
                            onClick={() => setWorkspaceOpen((value) => !value)}
                        >
                            <PanelRight size={16} />
                        </button>
                    ) : null}
                </div>
                {approval ? (
                    <section className="design-chat-approval" role="status">
                        <strong>小影请求执行确认</strong>
                        <p>{approval.value.reason || "请确认是否继续执行此步骤。"}</p>
                        <button className="design-chat-button" type="button" onClick={() => void decideApproval("approve")}>
                            批准继续
                        </button>
                        <button className="design-chat-button" type="button" onClick={() => void decideApproval("reject")}>
                            拒绝
                        </button>
                    </section>
                ) : null}
                <div className="design-chat-messages" aria-live="polite">
                    {!messages.length ? (
                        <div className="design-chat-empty">
                            <Sparkles size={28} />
                            <h2>这一轮的方案和作品会出现在这里</h2>
                            <p>描述一个画面或问题，选择模式后发送。</p>
                        </div>
                    ) : (
                        messages.map((message) => (
                            <ChatMessageView
                                key={message.id}
                                message={message}
                                onHandoff={sendHandoff}
                                onDownload={downloadMedia}
                                onSaveToAssets={saveMediaToAssets}
                                onBranch={() => void createBranch(message.id)}
                                onUsePrompt={(nextMode, value, media) => useMediaPrompt(nextMode, value || message.content, media)}
                            />
                        ))
                    )}
                    {xiaoying.busy && (liveAgentText || liveAgentReasoning || liveAgentTrace.length) ? (
                        <article className="design-chat-message">
                            <div className="design-chat-bubble">
                                <details className="design-chat-trace">
                                    <summary>小影正在处理{liveAgentTrace.length ? ` · ${liveAgentTrace.length} 个步骤` : ""}</summary>
                                    {liveAgentReasoning ? <p>{liveAgentReasoning}</p> : null}
                                    <div className="design-chat-trace-list">
                                        {liveAgentTrace.map((item, index) => (
                                            <span key={`${item}-${index}`}>{item}</span>
                                        ))}
                                    </div>
                                </details>
                                {liveAgentText ? <AIMessageMarkdown>{liveAgentText}</AIMessageMarkdown> : null}
                            </div>
                        </article>
                    ) : null}
                </div>
                <Composer
                    mode={mode}
                    setMode={setMode}
                    prompt={prompt}
                    setPrompt={setPrompt}
                    busy={busy}
                    selectedModel={selectedModel}
                    setSelectedModel={setSelectedModel}
                    config={config}
                    generation={generation}
                    imageRatio={imageRatio}
                    setImageRatio={setImageRatio}
                    imageRatios={imageRatios}
                    imageResolutions={imageResolutions}
                    imageResolution={imageResolution}
                    setImageResolution={setImageResolution}
                    imageCount={imageCount}
                    setImageCount={setImageCount}
                    imageOutputCounts={imageOutputCounts}
                    videoRatio={videoRatio}
                    setVideoRatio={setVideoRatio}
                    videoRatios={videoRatios}
                    videoResolution={videoResolution}
                    setVideoResolution={setVideoResolution}
                    videoResolutions={videoResolutions}
                    videoDuration={videoDuration}
                    setVideoDuration={setVideoDuration}
                    durationOptions={durationOptions}
                    videoAudio={videoAudio}
                    setVideoAudio={setVideoAudio}
                    videoAudioSupported={modelCapabilities.video?.generateAudio.supported || false}
                    attachments={attachments}
                    setAttachments={setAttachments}
                    videoReferenceRoles={videoReferenceRoles}
                    setVideoReferenceRole={setVideoReferenceRole}
                    onFiles={onFiles}
                    onPaste={onPaste}
                    onSelectAssets={() => setAssetPickerOpen(true)}
                    onSend={send}
                    onStop={stop}
                    error={error || xiaoying.error || generation.error || ""}
                    fileInputRef={fileInputRef}
                />
            </main>
            {workspaceOpen && !workspaceNarrow ? (
                <aside className="design-chat-workspace" aria-label="工作区">
                    <div className="design-chat-workspace-heading">
                        <strong>工作区</strong>
                        <button className="design-chat-icon-button" type="button" aria-label="收起工作区" title="收起工作区" onClick={() => setWorkspaceOpen(false)}>
                            <PanelRight size={15} />
                        </button>
                    </div>
                    <WorkspaceContents
                        messages={messages}
                        attachments={attachments}
                        skills={skills}
                        selectedSkills={selectedSkills}
                        setSelectedSkills={setSelectedSkills}
                        canManageSkills={canManageSkills}
                        onSelectAssets={() => setAssetPickerOpen(true)}
                        onCreateBranch={() => void createBranch()}
                        onModeChange={setMode}
                        onClose={() => setWorkspaceOpen(false)}
                        onUseMedia={useMediaPrompt}
                        onHandoff={sendHandoff}
                        onAddReference={addWorkspaceReference}
                        onNavigateModule={(path) => navigate(path)}
                    />
                </aside>
            ) : null}
            <AppDrawer open={workspaceOpen && workspaceNarrow} placement="right" size={300} flush title="工作区" onClose={() => setWorkspaceOpen(false)} rootClassName="design-chat-workspace-drawer-root" className="design-chat-workspace-drawer">
                <WorkspaceContents
                    messages={messages}
                    attachments={attachments}
                    skills={skills}
                    selectedSkills={selectedSkills}
                    setSelectedSkills={setSelectedSkills}
                    canManageSkills={canManageSkills}
                    onSelectAssets={() => setAssetPickerOpen(true)}
                    onCreateBranch={() => void createBranch()}
                    onModeChange={setMode}
                    onClose={() => setWorkspaceOpen(false)}
                    onUseMedia={useMediaPrompt}
                    onHandoff={sendHandoff}
                    onAddReference={addWorkspaceReference}
                    onNavigateModule={(path) => navigate(path)}
                />
            </AppDrawer>
            <AppDrawer open={mobileRailOpen} placement="left" size={300} title="对话" onClose={() => setMobileRailOpen(false)} rootClassName="design-chat-mobile-rail-drawer-root" className="design-chat-mobile-rail-drawer">
                <div className="design-chat-mobile-rail-content">
                    {visibleSessions.map((session) => (
                        <div className="design-chat-conversation" key={session.id} aria-current={session.id === sessionId ? "page" : undefined}>
                            <button
                                type="button"
                                onClick={() => {
                                    switchSession(session.id);
                                    setMobileRailOpen(false);
                                    navigate(`/plugins/design/chat/${encodeURIComponent(session.id)}`);
                                }}
                            >
                                {sessionTitle(session)}
                                <small>{formatDate(session.updatedAt)}</small>
                            </button>
                        </div>
                    ))}
                </div>
            </AppDrawer>
            <input ref={fileInputRef} type="file" hidden multiple accept="image/*,video/*,audio/*" onChange={onFiles} />
            <AssetPickerModal open={assetPickerOpen} multiple onInsert={handleAssetInsert} onClose={() => setAssetPickerOpen(false)} />
            <AppModal
                open={Boolean(renameTarget)}
                title="重命名对话"
                onCancel={() => setRenameTarget(null)}
                footer={
                    <>
                        <Button onClick={() => setRenameTarget(null)}>取消</Button>
                        <Button type="primary" disabled={!renameDraft.trim()} onClick={confirmRenameSession}>
                            保存
                        </Button>
                    </>
                }
            >
                <Input value={renameDraft} maxLength={120} placeholder="输入对话名称" onChange={(e) => setRenameDraft(e.target.value)} onPressEnter={confirmRenameSession} />
            </AppModal>
            <AppModal
                open={Boolean(deleteTarget)}
                title="删除对话？"
                onCancel={() => !deletingSession && setDeleteTarget(null)}
                footer={
                    <>
                        <Button disabled={deletingSession} onClick={() => setDeleteTarget(null)}>
                            取消
                        </Button>
                        <Button danger type="primary" loading={deletingSession} onClick={() => void confirmDeleteSession()}>
                            删除
                        </Button>
                    </>
                }
            >
                <p>删除「{deleteTarget ? sessionTitle(deleteTarget) : ""}」后无法恢复。</p>
            </AppModal>
        </div>
    );
}

type WorkspaceContentsProps = {
    messages: ChatMessage[];
    attachments: AgentCreationAttachment[];
    skills: Skill[];
    selectedSkills: string[];
    setSelectedSkills: (ids: string[] | ((current: string[]) => string[])) => void;
    canManageSkills: boolean;
    onSelectAssets: () => void;
    onCreateBranch: () => void;
    onModeChange: (mode: ChatMode) => void;
    onClose: () => void;
    onUseMedia: (mode: ChatMode, prompt: string, media?: MediaResult) => void;
    onHandoff: (target: ChatHandoffTarget, media: MediaResult) => void;
    onAddReference: (attachment: AgentCreationAttachment) => void;
    onNavigateModule: (path: string) => void;
};

function WorkspaceContents({ messages, attachments, skills, selectedSkills, setSelectedSkills, canManageSkills, onSelectAssets, onCreateBranch, onModeChange, onClose, onUseMedia, onHandoff, onAddReference, onNavigateModule }: WorkspaceContentsProps) {
    const [openPanel, setOpenPanel] = useState<null | "files" | "records" | "skills">(null);
    const historyAttachments = messages.flatMap((message) => message.attachments || []);
    const files = [...new Map([...historyAttachments, ...attachments].map((item) => [item.resourceId, item])).values()];
    const mediaMessages = messages.filter((message) => message.media);
    const latestImage = [...mediaMessages].reverse().find((message) => message.media?.images?.length)?.media;
    const toggle = (key: "files" | "records" | "skills") => setOpenPanel((curr) => (curr === key ? null : key));

    return (
        <div className="design-chat-workspace-content">
            <div className="design-chat-ws-group">
                <button type="button" className={`design-chat-ws-row ${openPanel === "files" ? "is-open" : ""}`} onClick={() => toggle("files")}>
                    <FileImage size={15} />
                    <span>文件</span>
                    {files.length ? <small>{files.length}</small> : null}
                    {openPanel === "files" ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                {openPanel === "files" ? (
                    <div className="design-chat-ws-panel">
                        {files.length ? (
                            <div className="design-chat-workspace-list">
                                {files.map((item) => (
                                    <button className="design-chat-workspace-file" type="button" key={item.resourceId} onClick={() => onAddReference(item)}>
                                        <FileImage size={14} />
                                        <span>{item.name}</span>
                                        <small>加入输入</small>
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <p className="design-chat-muted">当前对话还没有附件或参考文件。</p>
                        )}
                        <button className="design-chat-button" type="button" onClick={onSelectAssets}>
                            <FileImage size={14} />
                            从素材库选择
                        </button>
                    </div>
                ) : null}

                <button type="button" className={`design-chat-ws-row ${openPanel === "records" ? "is-open" : ""}`} onClick={() => toggle("records")}>
                    <ImagePlus size={15} />
                    <span>生成记录</span>
                    <small>{mediaMessages.length}</small>
                    {openPanel === "records" ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                {openPanel === "records" ? (
                    <div className="design-chat-ws-panel">
                        {mediaMessages.length ? (
                            <div className="design-chat-workspace-gallery">
                                {mediaMessages
                                    .slice()
                                    .reverse()
                                    .map((message) => {
                                        const media = message.media!;
                                        const image = media.images?.[0];
                                        const src = image?.dataUrl || resolveResourceUrl(image?.storageKey) || media.video?.dataUrl || resolveResourceUrl(media.video?.storageKey);
                                        return (
                                            <button className="design-chat-workspace-media" type="button" key={message.id} title={media.prompt} onClick={() => onUseMedia(media.mode, media.prompt, media)}>
                                                {media.mode === "video" ? (
                                                    <span className="design-chat-workspace-media-placeholder">
                                                        <Film size={20} />
                                                    </span>
                                                ) : (
                                                    <CachedResourceImage storageKey={image?.storageKey} src={src} variant="thumbnail" alt="" />
                                                )}
                                                <span>
                                                    {media.mode === "video" ? "视频" : "图片"} · {formatDate(message.createdAt)}
                                                </span>
                                            </button>
                                        );
                                    })}
                            </div>
                        ) : (
                            <p className="design-chat-muted">生成完成的图片和视频会保存在这里。</p>
                        )}
                    </div>
                ) : null}

                <button type="button" className={`design-chat-ws-row ${openPanel === "skills" ? "is-open" : ""}`} onClick={() => toggle("skills")}>
                    <Sparkles size={15} />
                    <span>技能</span>
                    <small>{selectedSkills.length ? `${selectedSkills.length}/${skills.length}` : skills.length}</small>
                    {openPanel === "skills" ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                {openPanel === "skills" ? (
                    <div className="design-chat-ws-panel">
                        {canManageSkills ? (
                            skills.length ? (
                                <div className="design-chat-workspace-skills">
                                    {skills.map((skill) => (
                                        <label key={skill.skillId}>
                                            <input
                                                type="checkbox"
                                                checked={selectedSkills.includes(skill.skillId)}
                                                onChange={(event) => setSelectedSkills(event.target.checked ? [...new Set([...selectedSkills, skill.skillId])] : selectedSkills.filter((id) => id !== skill.skillId))}
                                            />
                                            <span>
                                                <strong>{skill.skillName}</strong>
                                                <small>{skill.description}</small>
                                            </span>
                                        </label>
                                    ))}
                                </div>
                            ) : (
                                <p className="design-chat-muted">技能库中暂无可挂载技能。</p>
                            )
                        ) : (
                            <p className="design-chat-muted">技能库仅对有权限的账号开放。</p>
                        )}
                        {canManageSkills ? (
                            <Link className="design-chat-link-button" to="/skills" onClick={onClose}>
                                + 新建技能 / 管理技能
                            </Link>
                        ) : null}
                    </div>
                ) : null}

                <button type="button" className="design-chat-ws-row" onClick={onCreateBranch}>
                    <Plus size={15} />
                    <span>新建分支对话</span>
                </button>
            </div>

            <div className="design-chat-ws-divider" />

            <div className="design-chat-ws-group">
                <button
                    type="button"
                    className="design-chat-ws-row"
                    onClick={() => {
                        onModeChange("image");
                        onClose();
                    }}
                >
                    <ImagePlus size={15} />
                    <span>生图</span>
                </button>
                <button
                    type="button"
                    className="design-chat-ws-row"
                    onClick={() => {
                        onModeChange("video");
                        onClose();
                    }}
                >
                    <Film size={15} />
                    <span>视频</span>
                </button>
                <button
                    type="button"
                    className="design-chat-ws-row"
                    onClick={() => {
                        if (latestImage) onHandoff("enhance", latestImage);
                        else onNavigateModule("/plugins/design/enhance");
                        onClose();
                    }}
                >
                    <WandSparkles size={15} />
                    <span>高清增强</span>
                </button>
                <button
                    type="button"
                    className="design-chat-ws-row"
                    onClick={() => {
                        if (latestImage) onHandoff("art", latestImage);
                        else onNavigateModule("/plugins/design/art");
                        onClose();
                    }}
                >
                    <Pencil size={15} />
                    <span>编辑图片</span>
                </button>
            </div>
        </div>
    );
}

function ChatMessageView({
    message,
    onHandoff,
    onUsePrompt,
    onDownload,
    onSaveToAssets,
    onBranch,
}: {
    message: ChatMessage;
    onHandoff: (target: ChatHandoffTarget, media: MediaResult) => void;
    onUsePrompt: (mode: ChatMode, prompt: string, media?: MediaResult) => void;
    onDownload: (media: MediaResult) => void;
    onSaveToAssets: (media: MediaResult) => void;
    onBranch: () => void;
}) {
    const modeLabel = message.mode === "image" ? "生图" : message.mode === "video" ? "视频" : message.mode === "text" ? "对话" : "Agent";
    return (
        <article id={`chat-message-${message.id}`} className={cn("design-chat-message", message.role === "user" && "is-user")}>
            <div className="design-chat-message-meta">
                {message.role === "user" ? (
                    <>
                        <span>你</span>
                        <small>{modeLabel}</small>
                        <User size={13} className="design-chat-user-icon" aria-hidden />
                    </>
                ) : (
                    <>
                        <span className="design-chat-agent-badge" aria-hidden>
                            <Bot size={12} />
                        </span>
                        <strong>小影</strong>
                        <small>{modeLabel}</small>
                    </>
                )}
            </div>
            <div className="design-chat-bubble">
                {message.attachments?.length ? (
                    <div className="design-chat-attachments">
                        {message.attachments.map((item) => (
                            <span className="design-chat-attachment" key={item.resourceId}>
                                <Paperclip size={12} />
                                <span>{item.name}</span>
                            </span>
                        ))}
                    </div>
                ) : null}
                {message.role === "assistant" ? <AIMessageMarkdown>{message.content}</AIMessageMarkdown> : <p>{message.content}</p>}
                {message.trace?.length ? (
                    <details className="design-chat-trace">
                        <summary>思考与工具轨迹 ({message.trace.length})</summary>
                        <div className="design-chat-trace-list">
                            {message.trace.map((item, index) => (
                                <span key={`${item}-${index}`}>{item}</span>
                            ))}
                        </div>
                    </details>
                ) : null}
                {message.media ? <MediaCard media={message.media} onHandoff={onHandoff} onUsePrompt={onUsePrompt} onDownload={onDownload} onSaveToAssets={onSaveToAssets} /> : null}
                {message.role === "assistant" ? (
                    <div className="design-chat-message-tools">
                        <button className="design-chat-icon-button" type="button" title="复制内容" aria-label="复制内容" onClick={() => void navigator.clipboard?.writeText(message.content)}>
                            <Copy size={14} />
                        </button>
                        <button className="design-chat-action-pill" type="button" onClick={() => onUsePrompt("image", message.content)}>
                            <ImagePlus size={13} />
                            用此方案生图
                        </button>
                        <button className="design-chat-action-pill" type="button" onClick={() => onUsePrompt("video", message.content)}>
                            <Film size={13} />
                            用此方案生视频
                        </button>
                        <button className="design-chat-action-pill is-ghost" type="button" onClick={onBranch}>
                            从此分支继续
                        </button>
                    </div>
                ) : null}
            </div>
        </article>
    );
}

function MediaCard({
    media,
    onHandoff,
    onUsePrompt,
    onDownload,
    onSaveToAssets,
}: {
    media: MediaResult;
    onHandoff: (target: ChatHandoffTarget, media: MediaResult) => void;
    onUsePrompt: (mode: ChatMode, prompt: string, media?: MediaResult) => void;
    onDownload: (media: MediaResult) => void;
    onSaveToAssets: (media: MediaResult) => void;
}) {
    const [expanded, setExpanded] = useState(false);
    const [previewIndex, setPreviewIndex] = useState<number | null>(null);
    const ratio = media.aspectRatio || (media.mode === "image" ? "1:1" : "16:9");
    const hasResult = Boolean(media.images?.length || media.video);
    const processing = !hasResult && !media.failureMessage && !["failed", "cancelled", "completed"].includes(media.status || "");
    const stateLabel = media.status === "completed" ? "生成完成" : media.status === "failed" ? "生成失败" : media.status === "cancelled" ? "已停止" : media.status || "处理中";
    const images = media.images || [];
    const previewImage = previewIndex === null ? undefined : images[previewIndex];
    useEffect(() => {
        if (previewIndex !== null && previewIndex >= images.length) setPreviewIndex(images.length ? images.length - 1 : null);
    }, [images.length, previewIndex]);
    useEffect(() => {
        if (previewIndex === null || images.length < 2) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "ArrowLeft") setPreviewIndex((current) => (current === null ? current : (current - 1 + images.length) % images.length));
            if (event.key === "ArrowRight") setPreviewIndex((current) => (current === null ? current : (current + 1) % images.length));
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [images.length, previewIndex]);
    const imageUrl = (index: number) => {
        const image = images[index];
        return image?.dataUrl || resolveResourceUrl(image?.storageKey);
    };
    return (
        <section className="design-chat-card" data-status={media.status || "running"}>
            <div className="design-chat-card-head">
                <span className="design-chat-card-title">
                    {media.mode === "video" ? <Film size={14} /> : <FileImage size={14} />}
                    <strong>
                        {media.prompt.slice(0, 48)}
                        {media.prompt.length > 48 ? "…" : ""}
                    </strong>
                </span>
                <button className="design-chat-expand-btn" type="button" onClick={() => setExpanded((value) => !value)}>
                    <span>{expanded ? "收起" : "展开更多"}</span>
                    <ChevronDown size={13} className={expanded ? "is-open" : ""} />
                </button>
            </div>
            {expanded ? <p className="design-chat-card-prompt">{media.prompt}</p> : null}
            <div className="design-chat-card-metabar">
                <div className="design-chat-card-meta">
                    <span>{media.model || "系统模型"}</span>
                    <i>|</i>
                    <span>{ratio}</span>
                    {media.resolution ? (
                        <>
                            <i>|</i>
                            <span>{media.resolution}</span>
                        </>
                    ) : null}
                    <i>|</i>
                    <span>{media.mode === "video" ? `${media.durationSeconds || 5} 秒` : `${media.images?.length || 1} 张`}</span>
                    <button className="design-chat-copy-inline" type="button" onClick={() => void navigator.clipboard?.writeText(media.prompt)}>
                        <Copy size={12} />
                        复制提示词
                    </button>
                </div>
                <span className={cn("design-chat-state-tag", media.status === "completed" && "is-done", media.status === "failed" && "is-error")}>{stateLabel}</span>
            </div>
            {processing ? (
                <p className="design-chat-media-status" role="status">
                    任务已提交，正在等待生成结果…
                </p>
            ) : null}
            {media.failureMessage ? (
                <p className="design-chat-media-error" role="alert">
                    {media.failureMessage}
                </p>
            ) : null}
            {images.length ? (
                <div className="design-chat-result-grid">
                    {images.map((image, index) => (
                        <button className="design-chat-result-preview" key={`${image.storageKey || image.dataUrl}-${index}`} type="button" aria-label={`预览生成结果 ${index + 1}`} onClick={() => setPreviewIndex(index)}>
                            <CachedResourceImage storageKey={image.storageKey} src={imageUrl(index)} alt={`生成结果 ${index + 1}`} />
                        </button>
                    ))}
                </div>
            ) : null}
            {media.video ? <video className="design-chat-video" src={media.video.dataUrl || resolveResourceUrl(media.video.storageKey)} controls /> : null}
            <div className="design-chat-card-actions">
                <button className="design-chat-action-pill is-solid" type="button" onClick={() => onUsePrompt(media.mode, media.prompt, media)}>
                    <Pencil size={13} />
                    重新编辑
                </button>
                <button className="design-chat-action-pill" type="button" disabled={!hasResult} onClick={() => onHandoff("art", media)}>
                    在创意画板编辑
                </button>
                {media.mode === "image" ? (
                    <>
                        <button className="design-chat-action-pill" type="button" disabled={!media.images?.length} onClick={() => onHandoff("enhance", media)}>
                            高清增强
                        </button>
                        <button className="design-chat-action-pill" type="button" disabled={!media.images?.length} onClick={() => onHandoff("layers", media)}>
                            图片分层
                        </button>
                        <button className="design-chat-action-pill" type="button" disabled={!media.images?.length} onClick={() => onHandoff("suite/color", media)}>
                            专业调色
                        </button>
                        <button className="design-chat-action-pill" type="button" disabled={!media.images?.length} onClick={() => onSaveToAssets(media)}>
                            保存到素材库
                        </button>
                    </>
                ) : null}
                <button className="design-chat-action-pill" type="button" disabled={!hasResult} onClick={() => onDownload(media)}>
                    <Download size={13} />
                    下载
                </button>
            </div>
            <AppModal
                open={previewImage !== undefined}
                flush
                title={`生成结果 ${previewIndex === null ? "" : previewIndex + 1}`}
                footer={null}
                centered
                width="fit-content"
                onCancel={() => setPreviewIndex(null)}
                className="design-chat-lightbox-modal"
                classNames={{ header: "sr-only" }}
            >
                <div className="design-chat-lightbox" role="dialog" aria-modal="true" aria-label={`生成结果 ${previewIndex === null ? "" : previewIndex + 1}`}>
                    <button className="design-chat-lightbox-nav" type="button" aria-label="上一张" disabled={images.length < 2} onClick={() => setPreviewIndex((current) => (current === null ? current : (current - 1 + images.length) % images.length))}>
                        <ArrowLeft size={18} />
                    </button>
                    {previewImage ? <CachedResourceImage storageKey={previewImage.storageKey} src={imageUrl(previewIndex!)} alt={`生成结果 ${previewIndex! + 1}`} eager /> : null}
                    <button className="design-chat-lightbox-nav" type="button" aria-label="下一张" disabled={images.length < 2} onClick={() => setPreviewIndex((current) => (current === null ? current : (current + 1) % images.length))}>
                        <ArrowRight size={18} />
                    </button>
                    <span className="design-chat-lightbox-count">{previewIndex === null ? "" : `${previewIndex + 1} / ${images.length}`}</span>
                </div>
            </AppModal>
        </section>
    );
}

function Composer({
    mode,
    setMode,
    prompt,
    setPrompt,
    busy,
    selectedModel,
    setSelectedModel,
    config,
    generation,
    imageRatio,
    setImageRatio,
    imageRatios,
    imageResolutions,
    imageResolution,
    setImageResolution,
    imageCount,
    setImageCount,
    imageOutputCounts,
    videoRatio,
    setVideoRatio,
    videoRatios,
    videoResolution,
    setVideoResolution,
    videoResolutions,
    videoDuration,
    setVideoDuration,
    durationOptions,
    videoAudio,
    setVideoAudio,
    videoAudioSupported,
    attachments,
    setAttachments,
    videoReferenceRoles,
    setVideoReferenceRole,
    onFiles,
    onPaste,
    onSelectAssets,
    onSend,
    onStop,
    error,
    fileInputRef,
}: {
    mode: ChatMode;
    setMode: (mode: ChatMode) => void;
    prompt: string;
    setPrompt: (value: string) => void;
    busy: boolean;
    selectedModel: string;
    setSelectedModel: (value: string) => void;
    config: ReturnType<typeof useEffectiveConfig>;
    generation: ReturnType<typeof useDesignGeneration>;
    imageRatio: string;
    setImageRatio: (value: string) => void;
    imageRatios: string[];
    imageResolutions: string[];
    imageResolution: string;
    setImageResolution: (value: string) => void;
    imageCount: string;
    setImageCount: (value: string) => void;
    imageOutputCounts: string[];
    videoRatio: string;
    setVideoRatio: (value: string) => void;
    videoRatios: string[];
    videoResolution: string;
    setVideoResolution: (value: string) => void;
    videoResolutions: string[];
    setVideoDuration: (value: string) => void;
    videoDuration: string;
    durationOptions: number[];
    videoAudio: boolean;
    setVideoAudio: (value: boolean) => void;
    videoAudioSupported: boolean;
    attachments: AgentCreationAttachment[];
    setAttachments: (value: AgentCreationAttachment[]) => void;
    videoReferenceRoles: Record<string, ChatVideoReferenceRole>;
    setVideoReferenceRole: (resourceId: string, role: ChatVideoReferenceRole) => void;
    onFiles: (event: ChangeEvent<HTMLInputElement>) => void;
    onPaste: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
    onSelectAssets: () => void;
    onSend: (event?: FormEvent) => void;
    onStop: () => void;
    error: string;
    fileInputRef: React.RefObject<HTMLInputElement | null>;
}) {
    const options = mode === "image" ? generation.models.image : mode === "video" ? generation.models.video : generation.models.text;
    const capability = mode === "image" ? "image" : mode === "video" ? "video" : "text";
    const resolvedVideoRoles = chatVideoReferenceRolesFor(attachments, videoReferenceRoles);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    useEffect(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        textarea.style.height = "auto";
        textarea.style.height = `${Math.min(Math.max(textarea.scrollHeight, 80), 180)}px`;
    }, [prompt]);

    return (
        <div className="design-chat-composer-wrap">
            <div className="design-chat-composer-inner">
                <CapabilityBanner capability={capability} compact />
                <form className="design-chat-composer" onSubmit={onSend}>
                    {attachments.length ? (
                        <div className="design-chat-attachments">
                            {attachments.map((item, index) => (
                                <span className="design-chat-attachment" key={`${item.resourceId}-${index}`}>
                                    <Paperclip size={12} />
                                    <span title={item.name}>{item.name}</span>
                                    {mode === "video" && item.kind === "image" ? (
                                        <Select<ChatVideoReferenceRole>
                                            aria-label={`${item.name}在视频中的用途`}
                                            size="small"
                                            variant="filled"
                                            value={resolvedVideoRoles[item.resourceId] || "reference"}
                                            onChange={(role) => setVideoReferenceRole(item.resourceId, role)}
                                            options={[
                                                { value: "reference", label: "参考图" },
                                                { value: "first_frame", label: "首帧" },
                                                { value: "last_frame", label: "尾帧" },
                                            ]}
                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                        />
                                    ) : null}
                                    <button className="design-chat-attachment-remove" type="button" aria-label={`移除${item.name}`} onClick={() => setAttachments(attachments.filter((_, itemIndex) => itemIndex !== index))}>
                                        <X size={12} />
                                    </button>
                                </span>
                            ))}
                        </div>
                    ) : null}
                    <textarea
                        ref={textareaRef}
                        aria-label="对话内容"
                        value={prompt}
                        onChange={(event) => setPrompt(event.target.value)}
                        onPaste={onPaste}
                        placeholder={mode === "agent" ? "描述目标、受众和必须保留的内容" : mode === "image" ? "描述要生成的画面、构图与光影…" : mode === "video" ? "描述要生成的视频镜头与动作…" : "输入一个问题…"}
                        rows={3}
                    />
                    {error ? (
                        <p className="design-chat-error" role="alert">
                            {error}
                        </p>
                    ) : null}
                    <div className="design-chat-composer-toolbar">
                        <div className="design-chat-composer-tools">
                            <div className="design-chat-modes" role="group" aria-label="创作模式">
                                {(
                                    [
                                        ["agent", "Agent", Bot],
                                        ["image", "生图", ImagePlus],
                                        ["video", "视频", Film],
                                        ["text", "对话", MessageSquare],
                                    ] as const
                                ).map(([value, label, Icon]) => (
                                    <button key={value} className="design-chat-button design-chat-mode" type="button" aria-pressed={mode === value} onClick={() => setMode(value)}>
                                        <Icon size={14} />
                                        {label}
                                    </button>
                                ))}
                            </div>
                            <button className="design-chat-icon-button" type="button" aria-label="添加附件" title="添加附件" onClick={() => fileInputRef.current?.click()}>
                                <Paperclip size={16} />
                            </button>
                            <button className="design-chat-icon-button" type="button" aria-label="从素材库选择" title="从素材库选择" onClick={onSelectAssets}>
                                <FileImage size={16} />
                            </button>
                        </div>
                        <div className="design-chat-param">
                            {options.length ? (
                                <ModelPicker
                                    className="design-chat-model-picker"
                                    popoverClassName="mona-model-picker-popover"
                                    config={config}
                                    capability={capability}
                                    value={selectedModel}
                                    modelFilter={(model) => options.includes(model)}
                                    onChange={(next) => {
                                        setSelectedModel(next);
                                        useConfigStore.getState().updateConfig(mode === "image" ? "imageModel" : mode === "video" ? "videoModel" : "textModel", next);
                                    }}
                                    showSelectedPrice={false}
                                    showOptionPrices={false}
                                />
                            ) : (
                                <span className="design-chat-model-empty">暂无{capability === "image" ? "图像" : capability === "video" ? "视频" : "文本"}模型</span>
                            )}
                            {mode === "image" ? (
                                <>
                                    <Select
                                        aria-label="图像比例"
                                        size="small"
                                        variant="filled"
                                        value={imageRatio}
                                        onChange={setImageRatio}
                                        options={imageRatios.map((value) => ({ value, label: value === "auto" ? "自动比例" : value }))}
                                        classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                    />
                                    {imageResolutions.length ? (
                                        <Select
                                            aria-label="图像分辨率"
                                            size="small"
                                            variant="filled"
                                            value={imageResolution}
                                            onChange={setImageResolution}
                                            options={imageResolutions.map((value) => ({ value, label: value }))}
                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                        />
                                    ) : null}
                                    <Select
                                        aria-label="生成张数"
                                        size="small"
                                        variant="filled"
                                        value={imageCount}
                                        onChange={setImageCount}
                                        options={imageOutputCounts.map((value) => ({ value, label: `${value} 张` }))}
                                        classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                    />
                                </>
                            ) : null}
                            {mode === "video" ? (
                                <>
                                    <Select
                                        aria-label="视频比例"
                                        size="small"
                                        variant="filled"
                                        value={videoRatio || undefined}
                                        placeholder="比例"
                                        onChange={setVideoRatio}
                                        options={videoRatios.map((value) => ({ value, label: value }))}
                                        classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                    />
                                    {videoResolutions.length ? (
                                        <Select
                                            aria-label="视频分辨率"
                                            size="small"
                                            variant="filled"
                                            value={videoResolution}
                                            onChange={setVideoResolution}
                                            options={videoResolutions.map((value) => ({ value, label: value }))}
                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                        />
                                    ) : null}
                                    <Select
                                        aria-label="视频时长"
                                        size="small"
                                        variant="filled"
                                        value={videoDuration}
                                        onChange={setVideoDuration}
                                        options={durationOptions.map((value) => ({ value: String(value), label: `${value} 秒` }))}
                                        classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                    />
                                    {videoAudioSupported ? (
                                        <Select
                                            aria-label="生成音频"
                                            size="small"
                                            variant="filled"
                                            value={videoAudio ? "with_audio" : "silent"}
                                            onChange={(value) => setVideoAudio(value === "with_audio")}
                                            options={[
                                                { value: "with_audio", label: "带音频" },
                                                { value: "silent", label: "无音频" },
                                            ]}
                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                        />
                                    ) : null}
                                </>
                            ) : null}
                            {busy ? (
                                <button className="design-chat-send is-stop" type="button" aria-label="停止生成" title="停止" onClick={onStop}>
                                    <Square size={14} />
                                </button>
                            ) : (
                                <button className="design-chat-send" type="submit" aria-label="发送" title="发送" disabled={!prompt.trim()}>
                                    <ArrowUp size={16} strokeWidth={2.2} />
                                </button>
                            )}
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}

export default ChatModuleScreen;
