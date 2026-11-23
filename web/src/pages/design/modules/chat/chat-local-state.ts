import { localForageStorageForScope } from "@/lib/localforage-storage";
import { getActiveUserScope } from "@/lib/user-scope";
import type { ChatMessage } from "./chat-model";
import type { AgentCreationContextEntry } from "@/services/api/agent";

export type ChatProjectGroup = {
    id: string;
    name: string;
    sessionIds: string[];
    createdAt: string;
    updatedAt: string;
};

export type ChatLocalState = {
    version: 1;
    groups: ChatProjectGroup[];
    titles: Record<string, string>;
    skills: Record<string, string[]>;
    pinnedSessions: string[];
    branches: Record<string, AgentCreationContextEntry[]>;
};

const STATE_KEY = "design-studio-chat-local-v1";

function emptyState(): ChatLocalState {
    return { version: 1, groups: [], titles: {}, skills: {}, pinnedSessions: [], branches: {} };
}

export function parseChatLocalState(value: string | null | undefined): ChatLocalState {
    if (!value) return emptyState();
    try {
        const parsed = JSON.parse(value) as Partial<ChatLocalState>;
        if (parsed.version !== 1 || !Array.isArray(parsed.groups) || !parsed.titles || typeof parsed.titles !== "object") return emptyState();
        const skills = parsed.skills && typeof parsed.skills === "object" ? parsed.skills : {};
        const pinnedSessions = Array.isArray(parsed.pinnedSessions) ? parsed.pinnedSessions.filter((id): id is string => typeof id === "string") : [];
        return {
            version: 1,
            groups: parsed.groups.filter((group): group is ChatProjectGroup => Boolean(group && typeof group.id === "string" && typeof group.name === "string" && Array.isArray(group.sessionIds))),
            titles: parsed.titles as Record<string, string>,
            skills: Object.fromEntries(Object.entries(skills).filter((entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].every((id) => typeof id === "string"))),
            pinnedSessions: [...new Set(pinnedSessions)],
            branches: parsed.branches && typeof parsed.branches === "object" ? (parsed.branches as Record<string, AgentCreationContextEntry[]>) : {},
        };
    } catch {
        return emptyState();
    }
}

export async function loadChatLocalState(): Promise<ChatLocalState> {
    const value = await localForageStorageForScope(getActiveUserScope()).getItem(STATE_KEY);
    return parseChatLocalState(value);
}

export async function saveChatLocalState(state: Partial<Omit<ChatLocalState, "version">>) {
    const current = await loadChatLocalState();
    await localForageStorageForScope(getActiveUserScope()).setItem(STATE_KEY, JSON.stringify({ ...current, ...state, version: 1 } satisfies ChatLocalState));
}

export async function saveChatBranchContext(sessionId: string, context: AgentCreationContextEntry[]) {
    const state = await loadChatLocalState();
    await saveChatLocalState({ ...state, branches: { ...state.branches, [sessionId]: context } });
}

export function chatBranchContextForSession(state: ChatLocalState, sessionId: string) {
    return state.branches[sessionId] || [];
}

export function clearChatBranchContextFromState(state: ChatLocalState, sessionId: string): ChatLocalState {
    if (!(sessionId in state.branches)) return state;
    const context = state.branches[sessionId] || [];
    if (!context.length) return state;
    const branches = { ...state.branches };
    delete branches[sessionId];
    return { ...state, branches };
}

export async function loadChatBranchContext(sessionId: string) {
    return chatBranchContextForSession(await loadChatLocalState(), sessionId);
}

export async function clearChatBranchContext(sessionId: string) {
    const state = await loadChatLocalState();
    const next = clearChatBranchContextFromState(state, sessionId);
    if (next !== state) await saveChatLocalState(next);
}

/**
 * Agent runs are persisted by /api/agent/sessions, while text/image/video
 * turns created by the lightweight generation modes are not. Keep the local
 * timeline as a fallback for those turns (mergeChatMessages de-duplicates the
 * server projection when an agent run is present).
 */
const MEDIA_KEY_PREFIX = "design-studio-chat-media-v1:";
const MESSAGES_KEY_PREFIX = "design-studio-chat-messages-v1:";

export async function loadChatMedia(sessionId: string): Promise<ChatMessage[]> {
    const value = await localForageStorageForScope(getActiveUserScope()).getItem(`${MEDIA_KEY_PREFIX}${sessionId}`);
    if (!value) return [];
    try {
        const parsed = JSON.parse(value) as unknown;
        return Array.isArray(parsed) ? parsed.filter((message): message is ChatMessage => Boolean(message && typeof message === "object" && "id" in message && "media" in message)) : [];
    } catch {
        return [];
    }
}

export async function saveChatMedia(sessionId: string, messages: ChatMessage[]) {
    const media = messages.filter((message) => message.media).slice(-50);
    await localForageStorageForScope(getActiveUserScope()).setItem(`${MEDIA_KEY_PREFIX}${sessionId}`, JSON.stringify(media));
}

export async function loadChatMessages(sessionId: string): Promise<ChatMessage[]> {
    const value = await localForageStorageForScope(getActiveUserScope()).getItem(`${MESSAGES_KEY_PREFIX}${sessionId}`);
    if (!value) return [];
    try {
        const parsed = JSON.parse(value) as unknown;
        return Array.isArray(parsed) ? parsed.filter((message): message is ChatMessage => Boolean(message && typeof message === "object" && "id" in message && "role" in message && "content" in message)) : [];
    } catch {
        return [];
    }
}

export async function saveChatMessages(sessionId: string, messages: ChatMessage[]) {
    await localForageStorageForScope(getActiveUserScope()).setItem(`${MESSAGES_KEY_PREFIX}${sessionId}`, JSON.stringify(messages.slice(-100)));
}
