import { useEffect, useRef } from "react";

export type ToolModelCapability = "image" | "video" | "text";

const MODEL_PREF_STORAGE_KEY = "yingce.tools.preferred-models.v1";

type PendingToolHandoff = {
    targetToolId: string;
    file: File;
    createdAt: number;
};

let pendingHandoff: PendingToolHandoff | null = null;

export function stageToolImageHandoff(targetToolId: string, file: File) {
    pendingHandoff = {
        targetToolId,
        file,
        createdAt: Date.now(),
    };
}

export function peekToolImageHandoff(targetToolId: string): File | null {
    if (!pendingHandoff) return null;
    // Expire stale handoffs older than 2 minutes
    if (Date.now() - pendingHandoff.createdAt > 120_000) {
        pendingHandoff = null;
        return null;
    }
    if (pendingHandoff.targetToolId !== targetToolId) return null;
    return pendingHandoff.file;
}

export function clearToolImageHandoff(targetToolId: string) {
    if (pendingHandoff?.targetToolId === targetToolId) {
        pendingHandoff = null;
    }
}

/**
 * 本地工具挂载后自动接管从 AI 工具流转过来的结果图片（兼容 React 19 StrictMode 双挂载）。
 */
export function useConsumeToolHandoff(toolId: string, onFile: (file: File) => void | Promise<void>) {
    const callbackRef = useRef(onFile);
    callbackRef.current = onFile;

    useEffect(() => {
        const staged = peekToolImageHandoff(toolId);
        if (!staged) return;
        let cancelled = false;
        void Promise.resolve(callbackRef.current(staged)).finally(() => {
            if (!cancelled) clearToolImageHandoff(toolId);
        });
        return () => {
            cancelled = true;
        };
    }, [toolId]);
}

export function readPreferredToolModel(capability: ToolModelCapability): string {
    try {
        const raw = window.localStorage.getItem(MODEL_PREF_STORAGE_KEY);
        if (!raw) return "";
        const parsed = JSON.parse(raw) as Partial<Record<ToolModelCapability, string>>;
        return typeof parsed[capability] === "string" ? parsed[capability]! : "";
    } catch {
        return "";
    }
}

export function writePreferredToolModel(capability: ToolModelCapability, model: string) {
    if (!model) return;
    try {
        const raw = window.localStorage.getItem(MODEL_PREF_STORAGE_KEY);
        const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
        parsed[capability] = model;
        window.localStorage.setItem(MODEL_PREF_STORAGE_KEY, JSON.stringify(parsed));
    } catch {
        // ignore storage errors
    }
}
