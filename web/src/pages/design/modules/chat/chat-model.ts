import type { AgentCreationAttachment, AgentCreationContextEntry, AgentRun } from "@/services/api/agent";
import type { BackendGenerationResult } from "@/services/api/generation-task";
import { resourceIdFromStorageKey } from "@/services/api/resources";
import type { ReferenceImage } from "@/types/image";
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";
import type { ImageCapabilityConfig, VideoCapabilityConfig } from "@/lib/model-capabilities";

export type ChatMode = "agent" | "image" | "video" | "text";
export type ChatMediaResult = {
    mode: "image" | "video";
    prompt: string;
    model?: string;
    images?: NonNullable<BackendGenerationResult["images"]>;
    video?: NonNullable<BackendGenerationResult["video"]>;
    status?: string;
    aspectRatio?: string;
    resolution?: string;
    durationSeconds?: number;
    taskIds?: string[];
    failureMessage?: string;
};
export type ChatMessage = {
    id: string;
    role: "user" | "assistant";
    mode: ChatMode;
    content: string;
    createdAt: string;
    trace?: string[];
    media?: ChatMediaResult;
    runId?: string;
    attachments?: AgentRun["attachments"];
};

export function chatGenerationMetadata(mode: ChatMode) {
    return { pluginId: "design-studio", subModule: "chat", toolId: mode === "agent" ? "xiaoying-agent" : `chat-${mode}` };
}

export function chatImageRatioOptions(profile?: ImageCapabilityConfig) {
    const presetRatios = profile?.size.presets?.map((preset) => preset.ratio).filter((ratio): ratio is string => Boolean(ratio));
    const configured = profile?.size.parameter === "aspect_ratio" ? profile.size.values : presetRatios || [];
    const ratios = configured.filter((value) => value === "auto" || /^\d+:\d+$/.test(value));
    return [...new Set(ratios.length ? ratios : ["auto", "1:1", "3:4", "4:3", "9:16", "16:9"])];
}

export function chatVideoRatioOptions(profile?: VideoCapabilityConfig) {
    const ratios = profile?.ratios.filter((value) => /^\d+:\d+$/.test(value)) || [];
    return [...new Set(ratios.length ? ratios : ["16:9", "9:16", "1:1"])];
}

export type ChatVideoReferenceRole = "first_frame" | "last_frame" | "reference";

export function chatVideoReferenceRolesFor(attachments: AgentCreationAttachment[], roles: Record<string, ChatVideoReferenceRole> = {}) {
    const images = attachments.filter((item) => item.kind === "image");
    const explicitSlots = new Set(images.map((item) => roles[item.resourceId]).filter((role): role is Exclude<ChatVideoReferenceRole, "reference"> => role === "first_frame" || role === "last_frame"));
    const assignedSlots = new Set<Exclude<ChatVideoReferenceRole, "reference">>();
    return Object.fromEntries(
        images.map((item, index) => {
            const explicit = roles[item.resourceId];
            if (explicit) {
                if (explicit === "reference") return [item.resourceId, explicit];
                if (!assignedSlots.has(explicit)) {
                    assignedSlots.add(explicit);
                    return [item.resourceId, explicit];
                }
            }
            const preferred = index === 0 ? "first_frame" : index === 1 ? "last_frame" : undefined;
            const choices = [preferred, "first_frame", "last_frame"].filter((role, roleIndex, all): role is Exclude<ChatVideoReferenceRole, "reference"> => Boolean(role) && all.indexOf(role) === roleIndex) as Exclude<
                ChatVideoReferenceRole,
                "reference"
            >[];
            const role = choices.find((candidate) => !explicitSlots.has(candidate) && !assignedSlots.has(candidate)) || "reference";
            if (role !== "reference") assignedSlots.add(role);
            return [item.resourceId, role];
        }),
    ) as Record<string, ChatVideoReferenceRole>;
}

export function chatReferenceInputs(attachments: AgentCreationAttachment[], mode: "image" | "video" | "text", videoRoles: Record<string, ChatVideoReferenceRole> = {}) {
    if (mode === "image" && attachments.some((item) => item.kind !== "image")) {
        throw new Error("生图模式只支持图片参考；请移除视频或音频附件，或切换到视频/对话模式。");
    }
    const imageAttachments = attachments.filter((item) => item.kind === "image");
    const videoAttachments = attachments.filter((item) => item.kind === "video");
    const audioAttachments = attachments.filter((item) => item.kind === "audio");
    const resolvedVideoRoles = mode === "video" ? chatVideoReferenceRolesFor(attachments, videoRoles) : {};
    const imageRole = (item: AgentCreationAttachment): ReferenceImage["role"] => (mode === "video" ? resolvedVideoRoles[item.resourceId] || "reference" : "reference");
    return {
        referenceImages: imageAttachments.map(
            (item) =>
                ({
                    id: item.resourceId,
                    name: item.name,
                    type: "image/*",
                    dataUrl: "",
                    storageKey: item.storageKey,
                    role: imageRole(item),
                }) satisfies ReferenceImage,
        ),
        referenceVideos: videoAttachments.map(
            (item) =>
                ({
                    id: item.resourceId,
                    name: item.name,
                    type: "video/*",
                    url: "",
                    storageKey: item.storageKey,
                    role: "reference",
                }) satisfies ReferenceVideo,
        ),
        referenceAudios: audioAttachments.map(
            (item) =>
                ({
                    id: item.resourceId,
                    name: item.name,
                    type: "audio/*",
                    url: "",
                    storageKey: item.storageKey,
                    role: "reference",
                }) satisfies ReferenceAudio,
        ),
    };
}

function text(value: unknown) {
    return typeof value === "string" ? value : "";
}

export function projectRunTrace(run: AgentRun): string[] {
    const trace: string[] = [];
    for (const event of [...(run.events || [])].sort((a, b) => a.seq - b.seq)) {
        if (event.seq <= 0) continue;
        const payload = event.payload || {};
        if (event.type === "reasoning_message" || event.type === "reasoning_delta") {
            const reasoning = text(payload.text || payload.message || payload.summary);
            if (reasoning) trace.push(reasoning);
        } else if (event.type === "tool_started") trace.push(`开始：${text(payload.toolName) || "工具步骤"}`);
        else if (event.type === "tool_completed") trace.push(`已完成：${text(payload.toolName) || "工具步骤"}`);
        else if (event.type === "tool_failed") trace.push(`工具步骤失败：${text(payload.toolName) || "未知工具"}`);
        else if (event.type === "approval_requested" || event.type === "approval_required") trace.push("等待确认后继续");
    }
    return trace;
}

export function projectRunMessages(run: AgentRun): ChatMessage[] {
    const messages: ChatMessage[] = [];
    if (run.userPrompt || run.attachments?.length) {
        messages.push({ id: `user-${run.id}`, role: "user", mode: "agent", content: run.userPrompt || "", createdAt: run.createdAt, runId: run.id, attachments: run.attachments });
    }
    const trace = projectRunTrace(run);
    let answer = "";
    for (const event of [...(run.events || [])].sort((a, b) => a.seq - b.seq)) {
        if (event.seq <= 0) continue;
        const payload = event.payload || {};
        if (["assistant_message", "assistant_snapshot"].includes(event.type)) answer = text(payload.text || payload.summary || payload.message);
        else if (event.type === "assistant_delta") answer += text(payload.text || payload.message);
    }
    if (run.activeMessage?.text && run.activeMessage.text.length > answer.length) answer = run.activeMessage.text;
    if (answer || trace.length || run.status === "failed" || run.status === "cancelled") {
        messages.push({
            id: `assistant-${run.id}`,
            role: "assistant",
            mode: "agent",
            content: answer || run.failureMessage || "本轮没有返回文字结果。",
            createdAt: run.updatedAt,
            trace,
            runId: run.id,
        });
    }
    return messages;
}

/** Select the newest recoverable Cloud Agent run when a chat session is reopened. */
export function latestActiveChatAgentRun(runs: AgentRun[]) {
    return runs.filter((run) => run.status === "queued" || run.status === "running").sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.createdAt.localeCompare(left.createdAt))[0];
}

export function chatMediaFromResult(mode: "image" | "video", prompt: string, model: string, result: BackendGenerationResult, params: { aspectRatio?: string; resolution?: string; durationSeconds?: number } = {}): ChatMediaResult {
    return {
        mode,
        prompt,
        model,
        ...(mode === "image" ? { images: result.images || [] } : { video: result.video }),
        status: "completed",
        ...params,
    };
}

export function chatPendingMedia(mode: "image" | "video", prompt: string, model: string, params: { aspectRatio?: string; resolution?: string; durationSeconds?: number } = {}): ChatMediaResult {
    return { mode, prompt, model, status: "running", ...params };
}

export function chatFailedMedia(media: ChatMediaResult, failureMessage: string): ChatMediaResult {
    return { ...media, status: "failed", failureMessage };
}

export function groupChatSessions<Session extends { id: string; title?: string; updatedAt: string }, Group extends { id: string; name: string; sessionIds: string[] }>(sessions: Session[], groups: Group[], search = "", pinnedSessionIds: string[] = []) {
    const query = search.trim().toLocaleLowerCase();
    const matching = sessions.filter((session) => !query || (session.title || "未命名对话").toLocaleLowerCase().includes(query));
    const pinnedIds = new Set(pinnedSessionIds);
    const pinned = matching.filter((session) => pinnedIds.has(session.id));
    const regular = matching.filter((session) => !pinnedIds.has(session.id));
    const assigned = new Set<string>();
    const grouped = groups.map((group) => ({
        ...group,
        sessions: regular
            .filter((session) => group.sessionIds.includes(session.id))
            .map((session) => {
                assigned.add(session.id);
                return session;
            }),
    }));
    return { pinned, groups: grouped, ungrouped: regular.filter((session) => !assigned.has(session.id)) };
}

export function mergeChatMessages(serverMessages: ChatMessage[], localMediaMessages: ChatMessage[]) {
    const merged = new Map<string, ChatMessage>();
    for (const message of serverMessages) merged.set(message.id, message);
    const serverRunIds = new Set(serverMessages.map((message) => message.runId).filter((runId): runId is string => Boolean(runId)));
    const serverContentKeys = new Set(serverMessages.map((message) => `${message.role}\u0000${message.mode}\u0000${message.content}\u0000${message.createdAt.slice(0, 19)}`));
    for (const message of localMediaMessages) {
        if (merged.has(message.id) || (message.runId && serverRunIds.has(message.runId))) continue;
        // Older local timelines predate runId persistence. Avoid a second copy
        // when their projected Agent turn is already present on the server.
        const contentKey = `${message.role}\u0000${message.mode}\u0000${message.content}\u0000${message.createdAt.slice(0, 19)}`;
        if (!message.media && serverContentKeys.has(contentKey)) continue;
        merged.set(message.id, message);
    }
    return [...merged.values()].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

export function chatBranchContext(messages: ChatMessage[]): AgentCreationContextEntry[] {
    return messages.flatMap((message) => {
        const mode = message.mode === "image" || message.mode === "video" ? message.mode : "text";
        const resourceIds = [
            ...(message.attachments || []).map((attachment) => resourceIdFromStorageKey(attachment.storageKey)).filter((id): id is string => Boolean(id)),
            ...(message.media?.images || []).map((image) => resourceIdFromStorageKey(image.storageKey)).filter((id): id is string => Boolean(id)),
            ...(message.media?.video ? [resourceIdFromStorageKey(message.media.video.storageKey)].filter((id): id is string => Boolean(id)) : []),
        ];
        const content = message.role === "user" || message.mode === "text" || message.mode === "agent" ? message.content.trim() : message.media?.prompt || "";
        if (!content && !resourceIds.length) return [];
        return [
            { messageId: message.id, role: message.role, mode, ...(content ? { content } : {}), ...(message.media?.taskIds?.length ? { taskIds: message.media.taskIds } : {}), ...(resourceIds.length ? { resourceIds: [...new Set(resourceIds)] } : {}) },
        ];
    });
}
