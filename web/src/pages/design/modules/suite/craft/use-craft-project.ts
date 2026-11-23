import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useBlocker } from "react-router";
import { craftError, deleteCraftProject, listCraftProjects, newCraftProject, portableCraftJSON, saveCraftProject, writeCraftFile, type CraftDirectory, type CraftProject, type CraftWorkbenchTool } from "./craft-storage";

type Snapshot = { project: CraftProject; directory: CraftDirectory | null };
type SavedSnapshot = Snapshot & { savedAt: Date };

export function useCraftProject(tool: CraftWorkbenchTool, onError: (message: string) => void) {
    const [project, updateProject] = useState(() => newCraftProject(tool));
    const [projects, setProjects] = useState<CraftProject[]>([]);
    const [directory, updateDirectory] = useState<CraftDirectory | null>(null);
    const [saved, setSaved] = useState<SavedSnapshot | null>(null);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState("");
    const latest = useRef<Snapshot>({ project, directory });
    const savedRef = useRef(saved);
    const active = useRef<Promise<void> | null>(null);
    const autosaveTimer = useRef<number | null>(null);
    const lastAttempt = useRef<Snapshot | null>(null);
    const navigating = useRef(false);
    const dirty = project !== saved?.project || directory !== saved?.directory;

    const setProject: Dispatch<SetStateAction<CraftProject>> = useCallback((next) => {
        const value = typeof next === "function" ? next(latest.current.project) : next;
        latest.current = { ...latest.current, project: value };
        updateProject(value);
        setSaveError("");
    }, []);
    const setDirectory = useCallback((value: CraftDirectory | null) => {
        latest.current = { ...latest.current, directory: value };
        updateDirectory(value);
        setSaveError("");
    }, []);

    const save = useCallback(() => {
        if (autosaveTimer.current !== null) {
            window.clearTimeout(autosaveTimer.current);
            autosaveTimer.current = null;
        }
        if (active.current) return active.current;
        const operation = (async () => {
            setSaving(true);
            setSaveError("");
            try {
                // Drain edits made during a pending write before a route or project can leave.
                while (latest.current.project !== savedRef.current?.project || latest.current.directory !== savedRef.current?.directory) {
                    const snapshot = latest.current;
                    lastAttempt.current = snapshot;
                    await saveCraftProject(snapshot.project);
                    if (snapshot.directory) {
                        const { project: value, directory: folder } = snapshot;
                        await writeCraftFile(folder, `${value.title}-${value.id.slice(0, 8)}.craft.json`, await portableCraftJSON(value));
                    }
                    const completed = { ...snapshot, savedAt: new Date() };
                    savedRef.current = completed;
                    setSaved(completed);
                    setProjects((items) => [snapshot.project, ...items.filter((item) => item.id !== snapshot.project.id)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
                }
            } catch (cause) {
                setSaveError(craftError(cause));
                onError(craftError(cause));
                throw cause;
            } finally {
                setSaving(false);
            }
        })();
        active.current = operation;
        const finish = () => {
            if (active.current === operation) active.current = null;
        };
        void operation.then(finish, finish);
        return operation;
    }, [onError]);

    const replaceProject = useCallback(
        async (next: CraftProject) => {
            await save();
            setProject(next);
        },
        [save, setProject],
    );

    const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));
    const currentBlocker = useRef(blocker);
    currentBlocker.current = blocker;
    useEffect(() => {
        if (blocker.state !== "blocked" || navigating.current) return;
        navigating.current = true;
        void save()
            .then(() => {
                if (currentBlocker.current.state === "blocked") currentBlocker.current.proceed();
            })
            .catch(() => {
                if (currentBlocker.current.state === "blocked") currentBlocker.current.reset();
            })
            .finally(() => {
                navigating.current = false;
            });
    }, [blocker, save]);

    useEffect(() => {
        let cancelled = false;
        void listCraftProjects(tool)
            .then((items) => {
                if (!cancelled) setProjects((current) => [...current, ...items.filter((item) => !current.some((value) => value.id === item.id))].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
            })
            .catch((cause) => {
                if (!cancelled) onError(craftError(cause));
            });
        return () => {
            cancelled = true;
        };
    }, [onError, tool]);
    useEffect(() => {
        if (!dirty || saving || (lastAttempt.current?.project === project && lastAttempt.current.directory === directory)) return;
        const timer = window.setTimeout(() => {
            autosaveTimer.current = null;
            void save().catch(() => undefined);
        }, 900);
        autosaveTimer.current = timer;
        return () => {
            window.clearTimeout(timer);
            if (autosaveTimer.current === timer) autosaveTimer.current = null;
        };
    }, [directory, dirty, project, save, saving]);
    useEffect(() => {
        if (!dirty && !saving) return;
        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty, saving]);

    const saveStatus = saving ? "正在保存本机工程…" : saveError ? "本机保存失败 · 请重试保存" : dirty ? "有修改，正在等待自动保存" : directory ? `已保存到 ${directory.name} 和本机数据库` : `已保存在本机 · ${saved?.savedAt.toLocaleTimeString()}`;
    const deleteProject = useCallback(
        async (id: string) => {
            await deleteCraftProject(id);
            setProjects((items) => items.filter((item) => item.id !== id));
            if (latest.current.project.id === id) {
                const fresh = newCraftProject(tool);
                latest.current = { ...latest.current, project: fresh };
                updateProject(fresh);
                savedRef.current = null;
                setSaved(null);
            }
        },
        [tool],
    );
    return { project, setProject, projects, directory, setDirectory, dirty, saving, saveError, saveStatus, save, replaceProject, deleteProject };
}
