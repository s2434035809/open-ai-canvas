import { localForageStorageForScope } from "@/lib/localforage-storage";
import { creationMessageMayHaveExternalVideoResult } from "@/lib/creation-message-recovery";
import { getActiveUserScope } from "@/lib/user-scope";

export const CREATION_CONVERSATIONS_KEY = "creation-conversations-v1";
export const CREATION_AGENT_PENDING_KEY = "creation-agent-pending-v1";
export type PendingCreationAgentSubmission = { sessionId: string; key: string; fingerprint: string; prompt: string; createdAt: string; request: import("@/services/api/agent").CreateAgentRunInput; parentRunId?: string };

export async function loadPendingCreationAgentSubmission(conversationId: string): Promise<PendingCreationAgentSubmission | null> {
    const value = await localForageStorageForScope(getActiveUserScope()).getItem(`${CREATION_AGENT_PENDING_KEY}:${conversationId}`);
    if (!value) return null;
    try {
        const parsed = JSON.parse(value) as PendingCreationAgentSubmission;
        if (!parsed.sessionId || !parsed.key || parsed.request?.idempotencyKey !== parsed.key || parsed.request.sessionId !== parsed.sessionId || parsed.request.surface !== "creation") throw new Error("invalid pending submission");
        return parsed;
    } catch {
        throw new Error("待确认的 Agent 请求记录已损坏；请先核对服务端运行记录，避免重复提交任务");
    }
}

export async function savePendingCreationAgentSubmission(conversationId: string, pending: PendingCreationAgentSubmission) {
    await localForageStorageForScope(getActiveUserScope()).setItem(`${CREATION_AGENT_PENDING_KEY}:${conversationId}`, JSON.stringify(pending));
}

export async function clearPendingCreationAgentSubmission(conversationId: string, scope = getActiveUserScope(), expectedKey?: string) {
    const storage = localForageStorageForScope(scope);
    const storageKey = `${CREATION_AGENT_PENDING_KEY}:${conversationId}`;
    if (expectedKey) {
        const value = await storage.getItem(storageKey);
        if (value && JSON.parse(value).key !== expectedKey) return;
    }
    await storage.removeItem(storageKey);
}

type PendingCreationMessage = {
    id: string;
    role: "user" | "assistant";
    mode?: string;
    status?: string;
    taskIds?: string[];
    taskStatePending?: boolean;
    errorKind?: string;
    batchFailedCount?: number;
    agentRunId?: string;
    agentPlan?: unknown;
    commercePlan?: unknown;
    batchId?: string;
    error?: string;
};

export type StoredCreationConversation = {
    id: string;
    messages: PendingCreationMessage[];
    agentSessionId?: string;
    agentRunId?: string;
    agentRuns?: unknown[];
    agentCommercePlan?: unknown;
};

export function updateCreationConversationSnapshot<T extends { id: string }>(conversations: T[], conversationId: string, updater: (conversation: T) => T) {
    const index = conversations.findIndex((conversation) => conversation.id === conversationId);
    if (index < 0) return conversations;
    const updated = updater(conversations[index]);
    if (updated === conversations[index]) return conversations;
    const next = [...conversations];
    next[index] = updated;
    return next;
}

// 对话、生成任务与素材是独立持久状态；删除历史记录不能在这里级联清理任务或资源。
export function removeCreationConversationSnapshot<T extends { id: string }>(conversations: T[], conversationId: string) {
    if (!conversationId) throw new Error("缺少要删除的创作对话 ID");
    const next = conversations.filter((conversation) => conversation.id !== conversationId);
    if (next.length === conversations.length) throw new Error("要删除的创作对话不存在");
    return next;
}

/**
 * 媒体消息的前端等待可能先于后端结束（轮询中断、长视频），消息曾被判失败但任务其实已经成功。
 * 失败态一并纳入恢复：任务成功就把结果补回消息；后端已确认失败（errorKind=task）的不再反复订阅。
 */
function isRecoverableCreationMessage(message: PendingCreationMessage) {
    if (message.role !== "assistant" || !message.taskIds?.length) return false;
    if (message.mode === "text") return message.status === "streaming" || message.status === "pending";
    return message.status === "pending" || (message.status === "error" && (message.errorKind !== "task" || message.batchFailedCount !== undefined || creationMessageMayHaveExternalVideoResult(message)));
}

export function pendingCreationTaskKey(conversations: StoredCreationConversation[]) {
    return conversations.flatMap((conversation) => conversation.messages.flatMap((message) => (isRecoverableCreationMessage(message) ? [`${conversation.id}:${message.id}:${(message.taskIds || []).join(",")}`] : []))).join("|");
}

export function pendingCreationTaskIds(conversations: StoredCreationConversation[]) {
    const taskIds = conversations.flatMap((conversation) =>
        conversation.messages.flatMap((message) => {
            if (!isRecoverableCreationMessage(message)) return [];
            return message.taskIds || [];
        }),
    );
    return Array.from(new Set(taskIds));
}

// Agent sessions retain their richer dev recovery contract. Ordinary creation
// messages use the versioned upstream history protocol.
export function usesCreationAgentHistory(conversation: StoredCreationConversation) {
    return Boolean(
        conversation.agentSessionId ||
        conversation.agentRunId ||
        conversation.agentRuns?.length ||
        conversation.agentCommercePlan ||
        conversation.messages.some((message) => message.mode === "agent" || message.agentRunId || message.agentPlan || message.commercePlan || message.batchId),
    );
}

export function mergeCreationHistorySources<T extends StoredCreationConversation>(legacy: T[], synced: T[], deleted: ReadonlySet<string> = new Set()) {
    const combined = new Map(synced.filter((item) => !deleted.has(item.id)).map((item) => [item.id, item]));
    for (const item of legacy) {
        if (usesCreationAgentHistory(item) || (!combined.has(item.id) && !deleted.has(item.id))) combined.set(item.id, item);
    }
    return [...combined.values()];
}

export async function loadLegacyCreationConversations<T extends StoredCreationConversation>(scope = getActiveUserScope()) {
    const value = await localForageStorageForScope(scope).getItem(CREATION_CONVERSATIONS_KEY);
    if (!value) return null;
    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch {
        throw new Error("创作对话持久状态无效");
    }
    if (!Array.isArray(parsed)) throw new Error("创作对话持久状态无效");
    return parsed as T[];
}

export async function loadCreationConversations<T extends StoredCreationConversation>(scope = getActiveUserScope()) {
    const legacy = await loadLegacyCreationConversations<T>(scope);
    const synced = await localForageStorageForScope(scope).getItem("creation-history-sync-v1");
    if (!synced) return legacy;
    const envelope = JSON.parse(synced);
    if (envelope.version !== 1 || !Array.isArray(envelope.conversations)) throw new Error("创作对话同步缓存无效");
    const deleted = new Set<string>([
        ...(envelope.deleted || []),
        ...Object.entries(envelope.bases || {})
            .filter(([, value]) => (value as { deleted?: boolean }).deleted)
            .map(([id]) => id),
    ]);
    return mergeCreationHistorySources(legacy || [], envelope.conversations as T[], deleted);
}

export function persistableCreationConversations<T extends StoredCreationConversation>(conversations: T[]) {
    return conversations.map((conversation) => ({
        ...conversation,
        messages: conversation.messages.map((message) => {
            const { taskStatePending: _taskStatePending, ...candidate } = message as PendingCreationMessage & { resultUrls?: unknown; resultStorageKeys?: unknown };
            if (!Array.isArray(candidate.resultStorageKeys) || candidate.resultStorageKeys.length === 0) return candidate as typeof message;
            const { resultUrls: _transientResultUrls, ...persistedMessage } = candidate;
            return persistedMessage as typeof message;
        }),
    })) as T[];
}

export async function saveCreationConversations<T extends StoredCreationConversation>(conversations: T[], scope = getActiveUserScope()) {
    const storage = localForageStorageForScope(scope);
    await storage.setItem(CREATION_CONVERSATIONS_KEY, JSON.stringify(persistableCreationConversations(conversations)));
}

// A server deletion may finish after logout. Clean its original cache without
// reading or replacing the newly signed-in account's in-memory conversations.
export async function removeStoredCreationConversation(conversationId: string, scope = getActiveUserScope()) {
    if (!conversationId) throw new Error("缺少要删除的创作对话 ID");
    const stored = await loadCreationConversations(scope);
    if (stored?.some((conversation) => conversation.id === conversationId)) {
        await saveCreationConversations(removeCreationConversationSnapshot(stored, conversationId), scope);
    }
    await clearPendingCreationAgentSubmission(conversationId, scope);
}

type PendingConversationSave = {
    conversations: StoredCreationConversation[];
    scope: string;
    started: boolean;
    failed: boolean;
    flush: () => void;
};
const pendingConversationSaves = new WeakMap<Promise<unknown>, PendingConversationSave>();

export function flushCreationConversationsSave(pending: Promise<void>) {
    pendingConversationSaves.get(pending)?.flush();
    return pending;
}

export function queueCreationConversationsSave<T extends StoredCreationConversation>(previous: Promise<unknown>, conversations: T[], scope = getActiveUserScope(), options: { defer?: boolean } = {}) {
    const pending = pendingConversationSaves.get(previous);
    if (!options.defer) pending?.flush();
    if (pending?.scope === scope && !pending.failed && (!pending.started || pending.conversations === conversations)) {
        pending.conversations = conversations;
        return previous as Promise<void>;
    }
    let flush = () => {};
    const delay = options.defer
        ? new Promise<void>((resolve) => {
              const timer = setTimeout(resolve, 200);
              flush = () => {
                  clearTimeout(timer);
                  resolve();
              };
          })
        : Promise.resolve();
    const entry: PendingConversationSave = { conversations, scope, started: false, failed: false, flush };
    // 流式快照只保留最新待写值；间隔不随新事件延长。关键绑定/结果消费默认立即保存并等待落盘。
    const saved = previous
        .catch(() => undefined)
        .then(() => delay)
        .then(() => {
            entry.started = true;
            return saveCreationConversations(entry.conversations, entry.scope);
        })
        .catch((error) => {
            entry.failed = true;
            throw error;
        });
    pendingConversationSaves.set(saved, entry);
    return saved;
}
