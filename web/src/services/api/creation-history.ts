import { http } from "./request";
import type { CanvasResourceKind } from "@/lib/canvas/canvas-resource-references";

export type CreationHistoryMessage = {
    id: string;
    role: "user" | "assistant";
    mode: "text" | "image" | "video";
    content: string;
    createdAt: string;
    model?: string;
    settings?: Record<string, string>;
    attachments?: Array<{ id: string; storageKey: string; name: string; type: string; role?: string }>;
    references?: Array<{ id: string; kind: CanvasResourceKind; label: string; mentionToken: string; attachmentId?: string }>;
    taskIds?: string[];
    clientOperationId?: string;
};
export type CreationHistory = { version: 1; sourceConversationId: string; messages: CreationHistoryMessage[] };
export type CreationHistoryInput = Omit<CreationHistory, "version"> & { title?: string };

export function getCreationHistory(sessionId: string, signal?: AbortSignal) {
    return http.get<CreationHistory>(`/agent/sessions/${encodeURIComponent(sessionId)}/creation-history`, { signal, timeout: 15_000 });
}

export function saveCreationHistory(sessionId: string, input: CreationHistoryInput) {
    return http.put<{ saved: boolean }>(`/agent/sessions/${encodeURIComponent(sessionId)}/creation-history`, input, { timeout: 15_000 });
}

export type HistoryMetadata = { revision: number; title: string; canvasId?: string };
export type HistoryMessage = { id: string; revision: number; data: Record<string, unknown>; deleted?: boolean };
export type HistorySummary = { id: string; title: string; canvasId?: string; revision: number; metadataRevision: number; deleted: boolean; updatedAt: string };
export type HistoryDetail = HistorySummary & { messages: HistoryMessage[]; conflicts: string[] };
export type HistoryMutation = { metadata?: HistoryMetadata; messages?: HistoryMessage[]; delete?: boolean };

export function creationHistoryAPI(scope: string, signal: AbortSignal) {
    const config = { signal, headers: { "X-Canvas-Expected-User": scope } };
    return {
        list: (after: string) => http.get<{ items: HistorySummary[]; next: string }>("/creation-conversations", { ...config, params: { after } }),
        get: (id: string) => http.get<HistoryDetail>(`/creation-conversations/${encodeURIComponent(id)}`, config),
        sync: (id: string, mutation: HistoryMutation) => http.post<HistoryDetail>(`/creation-conversations/${encodeURIComponent(id)}/sync`, mutation, config),
    };
}
