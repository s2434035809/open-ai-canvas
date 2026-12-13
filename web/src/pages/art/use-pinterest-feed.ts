import { useCallback, useEffect, useRef, useState } from "react";

import { assertCurrentUserSession, captureUserSession, scopedLocalStorage } from "@/lib/user-scope";
import { fetchPinterestBoard, searchPinterestPins, type PinterestPinItem } from "@/services/api/design-integrations";

const INITIAL_QUERY = "极简海报";

type PinterestSource = { kind: "search"; query: string } | { kind: "board"; input: string };
type PinterestPreferences = { query: string; source: PinterestSource };

function readPreferences(storageKey?: string): PinterestPreferences {
    const initial: PinterestPreferences = { query: INITIAL_QUERY, source: { kind: "search", query: INITIAL_QUERY } };
    if (!storageKey) return initial;
    try {
        const stored = scopedLocalStorage.getItem(storageKey);
        if (!stored) return initial;
        const value = JSON.parse(stored) as Partial<PinterestPreferences>;
        const source = value.source;
        if (typeof value.query !== "string" || !source) return initial;
        if (source.kind === "search" && typeof source.query === "string" && source.query.trim()) return { query: value.query, source: { kind: "search", query: source.query.trim() } };
        if (source.kind === "board" && typeof source.input === "string" && source.input.trim()) return { query: value.query, source: { kind: "board", input: source.input.trim() } };
    } catch {
        /* unavailable preferences leave this session usable */
    }
    return initial;
}

export function usePinterestFeed(active: boolean, storageKey?: string) {
    const [initialPreferences] = useState(() => readPreferences(storageKey));
    const [persistenceSession] = useState(captureUserSession);
    const [query, setQuery] = useState(initialPreferences.query);
    const [source, setSource] = useState(initialPreferences.source);
    const [resultQuery, setResultQuery] = useState(initialPreferences.source.kind === "search" ? initialPreferences.source.query : "");
    const [pins, setPins] = useState<PinterestPinItem[]>([]);
    const [bookmark, setBookmark] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const initializedRef = useRef(false);
    const requestRef = useRef(0);

    const search = useCallback(async (input: string, pageBookmark?: string, updateDraft = true) => {
        const normalized = input.trim();
        if (!normalized) return;
        initializedRef.current = true;
        const requestId = ++requestRef.current;
        setLoading(true);
        setError("");
        if (!pageBookmark) {
            if (updateDraft) setQuery(normalized);
            setSource({ kind: "search", query: normalized });
            setResultQuery(normalized);
            setPins([]);
            setBookmark("");
        }
        try {
            const result = await searchPinterestPins(normalized, pageBookmark);
            if (requestId !== requestRef.current) return;
            setPins((current) => (pageBookmark ? [...current, ...result.items] : result.items));
            setBookmark(result.bookmark);
        } catch (cause) {
            if (requestId === requestRef.current) setError(cause instanceof Error ? cause.message : "Pinterest 搜索失败，请稍后重试。");
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, []);

    const connectBoard = useCallback(async (input: string) => {
        const normalized = input.trim();
        if (!normalized) return;
        initializedRef.current = true;
        const requestId = ++requestRef.current;
        setLoading(true);
        setError("");
        setSource({ kind: "board", input: normalized });
        setResultQuery("");
        setPins([]);
        setBookmark("");
        try {
            const result = await fetchPinterestBoard(normalized);
            if (requestId !== requestRef.current) return;
            setPins(result.items);
            return result;
        } catch (cause) {
            if (requestId === requestRef.current) setError(cause instanceof Error ? cause.message : "连接 Pinterest 画板失败，请检查输入后重试。");
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, []);

    const refresh = useCallback(() => (source.kind === "board" ? connectBoard(source.input) : search(source.query, undefined, false)), [source, connectBoard, search]);

    useEffect(() => {
        if (!storageKey) return;
        try {
            assertCurrentUserSession(persistenceSession);
            scopedLocalStorage.setItem(storageKey, JSON.stringify({ query, source }));
        } catch {
            /* keep preferences in this session when persistence is unavailable */
        }
    }, [storageKey, persistenceSession, query, source]);

    useEffect(() => {
        if (active && !initializedRef.current) void refresh();
    }, [active, refresh]);

    return { query, setQuery, source, resultQuery, pins, bookmark, loading, error, search, connectBoard, refresh };
}
