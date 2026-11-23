import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useBlocker, useNavigate } from "react-router";
import { createDesignDocument, deleteDesignDocument, getDesignDocument, listDesignDocuments, saveDesignDocument, type DesignDocumentSummary } from "@/services/api/design";
import { createDesignProjectInput, readDesignProject, type DesignProjectSubModule } from "./design-project";
import { emitDesignDocumentsChanged, onDesignDocumentsChanged } from "./design-events";

type Options<T> = {
    subModule: DesignProjectSubModule;
    projectId?: string;
    title: string;
    createState: () => T;
    parseState: (value: unknown) => T;
    storageKeys: (state: T) => readonly string[];
    projectHref: (id: string) => string;
    autoSavePaused?: boolean;
};

type Snapshot<T> = { title: string; state: T };
const emptyDraft = <T>(options: Options<T>): Snapshot<T> => ({ title: options.title, state: options.createState() });
const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : "工程操作失败");

export function useDesignProject<T>(options: Options<T>) {
    const { projectId, subModule, autoSavePaused = false } = options;
    const navigate = useNavigate();
    const optionsRef = useRef(options);
    optionsRef.current = options;
    const [draft, updateDraft] = useState(() => emptyDraft(options));
    const [saved, setSaved] = useState(draft);
    const [id, setId] = useState<string>();
    const [loading, setLoading] = useState(Boolean(projectId));
    const [loadError, setLoadError] = useState("");
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState("");
    const [projects, setProjects] = useState<DesignDocumentSummary[]>([]);
    const [historyError, setHistoryError] = useState("");
    const [reload, setReload] = useState(0);
    const [sessionKey, setSessionKey] = useState(0);
    const session = useRef(0);
    const active = useRef<Promise<string> | null>(null);
    const remoteId = useRef<string | undefined>(undefined);
    const promotedId = useRef<string | undefined>(undefined);
    const [pendingHref, setPendingHref] = useState<string>();
    const scope = useRef(0);
    const latest = useRef({ draft, saved, loading, loadError });
    latest.current = { draft, saved, loading, loadError };
    const lastAttempt = useRef<Snapshot<T> | null>(null);
    const dirty = draft !== saved;

    const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));
    useEffect(() => {
        if (blocker.state !== "blocked") return;
        if (window.confirm("此工程有未保存的改动。离开当前工程？")) blocker.proceed();
        else blocker.reset();
    }, [blocker]);
    useEffect(() => {
        if (!dirty) return;
        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty]);

    const refreshProjects = useCallback(
        async (signal?: AbortSignal) => {
            const epoch = scope.current;
            try {
                const { items } = await listDesignDocuments(signal);
                if (scope.current === epoch && !signal?.aborted) {
                    setProjects(items.filter((item) => item.subModule === subModule));
                    setHistoryError("");
                }
            } catch (cause) {
                if (scope.current === epoch && !signal?.aborted) setHistoryError(errorText(cause));
            }
        },
        [subModule],
    );

    useEffect(() => {
        if (projectId && projectId === promotedId.current && projectId === remoteId.current) {
            promotedId.current = undefined;
            return () => {
                scope.current++;
            };
        }
        const epoch = ++scope.current;
        setSessionKey(++session.current);
        const controller = new AbortController();
        remoteId.current = undefined;
        active.current = null;
        lastAttempt.current = null;
        setId(undefined);
        setSaving(false);
        setPendingHref(undefined);
        setSaveError("");
        setLoadError("");
        setLoading(Boolean(projectId));
        const apply = (next: Snapshot<T>) => {
            updateDraft(next);
            setSaved(next);
        };
        apply(emptyDraft(optionsRef.current));
        if (projectId) {
            void getDesignDocument(projectId, controller.signal)
                .then((document) => {
                    if (scope.current !== epoch) return;
                    apply({ title: document.title, state: readDesignProject(document, subModule, optionsRef.current.parseState) });
                    remoteId.current = document.id;
                    setId(document.id);
                })
                .catch((cause: unknown) => {
                    if (scope.current === epoch) setLoadError(errorText(cause));
                })
                .finally(() => {
                    if (scope.current === epoch) setLoading(false);
                });
        }
        void refreshProjects(controller.signal);
        return () => {
            scope.current++;
            controller.abort();
        };
    }, [projectId, refreshProjects, reload, subModule]);

    useEffect(() => {
        if (dirty || saving || loading || loadError) return;
        if (pendingHref !== undefined) {
            setPendingHref(undefined);
            navigate(pendingHref, { replace: true });
        } else if (id && id === remoteId.current && projectId !== id) {
            promotedId.current = id;
            navigate(optionsRef.current.projectHref(id), { replace: true });
        }
    }, [dirty, id, loadError, loading, navigate, pendingHref, projectId, saving]);

    const save = useCallback(
        async function persist(): Promise<string> {
            if (session.current !== sessionKey) throw new Error("当前工程已切换。");
            const epoch = scope.current;
            if (active.current) {
                const savedId = await active.current;
                return scope.current === epoch && latest.current.draft !== lastAttempt.current ? persist() : savedId;
            }
            const { draft: snapshot, saved: previous, loading: pending, loadError: failure } = latest.current;
            if (pending || failure) throw new Error(failure || "正在打开工程。");
            const currentId = remoteId.current;
            if (currentId && snapshot === previous) return currentId;
            lastAttempt.current = snapshot;
            setSaving(true);
            setSaveError("");
            const job = (async () => {
                const input = createDesignProjectInput(subModule, snapshot.title, snapshot.state, optionsRef.current.storageKeys(snapshot.state));
                const document = currentId ? await saveDesignDocument(currentId, input) : await createDesignDocument(input);
                if (scope.current === epoch) {
                    remoteId.current = document.id;
                    setId(document.id);
                    setSaved(snapshot);
                    const { doc: _doc, ...summary } = document;
                    setProjects((items) => [summary, ...items.filter((item) => item.id !== summary.id)]);
                }
                return document.id;
            })();
            active.current = job;
            try {
                return await job;
            } catch (cause) {
                if (scope.current === epoch) setSaveError(errorText(cause));
                throw cause;
            } finally {
                if (scope.current === epoch) {
                    active.current = null;
                    setSaving(false);
                }
            }
        },
        [sessionKey, subModule],
    );

    useEffect(() => {
        if (autoSavePaused || !dirty || loading || loadError || saving || draft === lastAttempt.current) return;
        const timer = window.setTimeout(() => {
            void save().catch(() => undefined);
        }, 1500);
        return () => window.clearTimeout(timer);
    }, [autoSavePaused, dirty, draft, loadError, loading, save, saving]);

    useEffect(() => onDesignDocumentsChanged(() => void refreshProjects()), [refreshProjects]);

    const setState: Dispatch<SetStateAction<T>> = useCallback(
        (next) => {
            updateDraft((current) => {
                if (session.current !== sessionKey) return current;
                const state = typeof next === "function" ? (next as (value: T) => T)(current.state) : next;
                return state === current.state ? current : { ...current, state };
            });
        },
        [sessionKey],
    );
    const setTitle = useCallback((title: string) => updateDraft((current) => (session.current !== sessionKey || current.title === title ? current : { ...current, title })), [sessionKey]);
    const reset = useCallback(() => {
        if (active.current || (latest.current.draft !== latest.current.saved && !window.confirm("放弃当前未保存的改动？"))) return false;
        if (projectId) {
            scope.current++;
            setSessionKey(++session.current);
            remoteId.current = undefined;
            promotedId.current = undefined;
            lastAttempt.current = null;
            const next = emptyDraft(optionsRef.current);
            updateDraft(next);
            setSaved(next);
            setId(undefined);
            setLoading(false);
            setLoadError("");
            setSaveError("");
            setPendingHref(optionsRef.current.projectHref(""));
        } else setReload((current) => current + 1);
        return true;
    }, [projectId]);

    const remove = useCallback(async () => {
        if (active.current) await active.current;
        const currentId = remoteId.current;
        if (!currentId) throw new Error("工程尚未保存。");
        const epoch = scope.current;
        setSaving(true);
        try {
            await deleteDesignDocument(currentId);
            if (scope.current !== epoch) return;
            setSessionKey(++session.current);
            remoteId.current = undefined;
            const next = emptyDraft(optionsRef.current);
            setId(undefined);
            setSaveError("");
            updateDraft(next);
            setSaved(next);
            setProjects((items) => items.filter((item) => item.id !== currentId));
            if (projectId) setPendingHref(optionsRef.current.projectHref(""));
            emitDesignDocumentsChanged();
        } catch (cause) {
            if (scope.current === epoch) setSaveError(errorText(cause));
            throw cause;
        } finally {
            if (scope.current === epoch) setSaving(false);
        }
    }, [projectId]);

    const removeById = useCallback(
        async (targetId: string) => {
            if (targetId === remoteId.current) return remove();
            await deleteDesignDocument(targetId);
            setProjects((items) => items.filter((item) => item.id !== targetId));
            emitDesignDocumentsChanged();
        },
        [remove],
    );

    return {
        state: draft.state,
        setState,
        title: draft.title,
        setTitle,
        id,
        sessionKey,
        dirty,
        loading,
        saving,
        error: loadError || saveError,
        loadError,
        status: loading ? "正在打开" : saving ? "保存中…" : saveError ? "保存失败 · 重试" : dirty || !id ? "未保存" : "已保存",
        projects,
        historyError,
        refreshProjects,
        save,
        reset,
        remove,
        removeById,
        href: options.projectHref,
    };
}
