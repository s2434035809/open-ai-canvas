import { useCallback, useEffect, useRef, useState } from "react";
import { createDesignDocument, deleteDesignDocument, getDesignDocument, listDesignDocuments, saveDesignDocument, type DesignDocumentSummary } from "@/services/api/design";
import { getActiveUserScope } from "@/lib/user-scope";
import { audioLibraryDocumentInput, type AudioLibrary } from "./audio-model";
import { audioError } from "./audio-media";
import { emitDesignDocumentsChanged, onDesignDocumentsChanged } from "../../shared/design-events";

const emptyLibrary = (): AudioLibrary => ({ favorites: [], presets: [], history: [] });
export function useAudioLibrary() {
    const [library, setLibrary] = useState<AudioLibrary>(emptyLibrary);
    const [projects, setProjects] = useState<DesignDocumentSummary[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const documentId = useRef("");
    const current = useRef(library);
    const pending = useRef<Promise<void>>(Promise.resolve());
    const epoch = useRef(0);
    const scope = getActiveUserScope();

    useEffect(() => {
        const controller = new AbortController();
        const version = ++epoch.current;
        pending.current = Promise.resolve();
        setSaving(false);
        setLoaded(false);
        setError("");
        documentId.current = "";
        current.current = emptyLibrary();
        setLibrary(current.current);
        void listDesignDocuments(controller.signal)
            .then(async ({ items }) => {
                const documents = items.filter((item) => item.subModule === "audio");
                const librarySummary = documents.find((item) => item.description === "音频工坊个人音色预设、收藏与记录");
                controller.signal.throwIfAborted();
                setProjects(documents.filter((item) => item.id !== librarySummary?.id));
                if (librarySummary) {
                    const document = await getDesignDocument(librarySummary.id, controller.signal);
                    const value = document.doc.metadata?.audioLibrary as AudioLibrary | undefined;
                    if (!value || !Array.isArray(value.favorites) || !Array.isArray(value.presets) || !Array.isArray(value.history)) throw new Error("个人音色文档格式无效，请检查该文档。");
                    controller.signal.throwIfAborted();
                    documentId.current = document.id;
                    current.current = value;
                    setLibrary(value);
                }
                controller.signal.throwIfAborted();
                setLoaded(true);
            })
            .catch((cause) => {
                if (!controller.signal.aborted) setError(audioError(cause));
            });
        return () => {
            controller.abort();
            if (epoch.current === version) epoch.current++;
        };
    }, [scope]);

    const update = useCallback(
        (change: (library: AudioLibrary) => AudioLibrary) => {
            if (!loaded || getActiveUserScope() !== scope) return Promise.reject(new Error("个人音色文档尚未加载，请稍后再试。"));
            const version = epoch.current;
            const value = change(current.current);
            current.current = value;
            setLibrary(value);
            setSaving(true);
            setError("");
            const operation = pending.current
                .catch(() => undefined)
                .then(async () => {
                    if (version !== epoch.current || getActiveUserScope() !== scope) throw new DOMException("账号已切换，已取消个人音色保存。", "AbortError");
                    const input = audioLibraryDocumentInput(value);
                    const result = documentId.current ? await saveDesignDocument(documentId.current, input) : await createDesignDocument(input);
                    if (version === epoch.current) documentId.current = result.id;
                });
            pending.current = operation;
            void operation
                .catch((cause) => {
                    if (version === epoch.current) setError(`个人音色尚未保存：${audioError(cause)}`);
                })
                .finally(() => {
                    if (version === epoch.current && pending.current === operation) setSaving(false);
                });
            return operation;
        },
        [loaded, scope],
    );
    const refreshProjects = useCallback(async () => {
        const version = epoch.current;
        const { items } = await listDesignDocuments();
        if (version !== epoch.current || getActiveUserScope() !== scope) return;
        setProjects(items.filter((item) => item.subModule === "audio" && item.description !== "音频工坊个人音色预设、收藏与记录"));
    }, [scope]);
    useEffect(() => onDesignDocumentsChanged(() => void refreshProjects()), [refreshProjects]);
    const deleteProject = useCallback(async (id: string) => {
        await deleteDesignDocument(id);
        setProjects((current) => current.filter((item) => item.id !== id));
        emitDesignDocumentsChanged();
    }, []);
    return { library, update, loaded, saving, error, projects, refreshProjects, deleteProject };
}
