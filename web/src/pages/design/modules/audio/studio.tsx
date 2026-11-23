import { useCallback, useEffect, useRef, useState } from "react";
import { useBlocker, useNavigate, useSearchParams } from "react-router";
import { Button, Checkbox, Input, InputNumber, Progress, Select, Slider } from "antd";
import { ArrowDown, ArrowUp, BookAudio, Copy, FileAudio, FileUp, Headphones, Music2, Plus, Redo2, Save, Sparkles, Trash2, Undo2 } from "lucide-react";
import { IconButton } from "@/components/ui/base/buttons";
import { AppModal } from "@/components/ui/product/app-modal";
import { createDesignDocument, getDesignDocument, saveDesignDocument } from "@/services/api/design";
import { useDesignGeneration } from "../../shared/use-design-generation";
import { CapabilityBanner } from "../../shared/capability-banner";
import { AudioControls, AudioResult, VoicePicker } from "./audio-controls";
import { audioClipBlob, audioClipUrl, audioError, audioTime, generatedAudioClip, uploadAudioClip } from "./audio-media";
import { mixAudioToWav } from "./audio-mixer";
import {
    addAudioChapter,
    addAudioSegment,
    audioDocumentInput,
    audioGenerationMetadata,
    audioModels,
    audioSegmentGenerationFingerprint,
    audioSettingsForModel,
    AUDIO_TEMPLATE_LABELS,
    createAudioProjectDraft,
    createAudioSegment,
    duplicateAudioSegment,
    moveAudioSegment,
    parseAudioAgentJson,
    readAudioProject,
    removeAudioChapter,
    removeAudioSegment,
    settingsForAudioModel,
    updateAudioChapter,
    updateAudioSegment,
    type AudioClip,
    type AudioProject,
    type AudioSegment,
    type AudioTemplate,
} from "./audio-model";
import { useAudioAssistant, useAudioOperation, type AudioWorkspace } from "./audio-workspace";

type AudioStudioProps = { workspace: AudioWorkspace };

export function AudioStudio({ workspace }: AudioStudioProps) {
    const [params] = useSearchParams();
    const projectId = params.get("project") || "";
    const requestedTemplate = params.get("template") || "blank";
    const template: AudioTemplate = Object.hasOwn(AUDIO_TEMPLATE_LABELS, requestedTemplate) ? (requestedTemplate as AudioTemplate) : "blank";
    const draftKey = params.get("draft") || "";
    const navigate = useNavigate();
    const generation = useDesignGeneration("audio", { toolId: "studio" });
    const operation = useAudioOperation(generation.cancel);
    const assistant = useAudioAssistant();
    const [project, setProject] = useState<AudioProject | null>(() => (projectId ? null : createAudioProjectDraft(workspace.config, template)));
    const [documentId, setDocumentId] = useState(projectId);
    const documentIdRef = useRef(projectId);
    const config = useRef(workspace.config);
    config.current = workspace.config;
    const refreshProjects = useRef(workspace.refreshProjects);
    refreshProjects.current = workspace.refreshProjects;
    const current = useRef(project);
    current.current = project;
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [revision, setRevision] = useState(0);
    const [savedRevision, setSavedRevision] = useState(0);
    const revisionRef = useRef(0);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState("");
    const queue = useRef<Promise<void>>(Promise.resolve());
    const epoch = useRef(0);
    const [selectedId, setSelectedId] = useState("");
    const [picker, setPicker] = useState(false);
    const [importOpen, setImportOpen] = useState(false);
    const [importText, setImportText] = useState("");
    const [progress, setProgress] = useState({ done: 0, total: 0 });
    const [exported, setExported] = useState<AudioClip>();
    const [exportScope, setExportScope] = useState<"chapter" | "project">("chapter");
    const undo = useRef<AudioProject[]>([]);
    const redo = useRef<AudioProject[]>([]);
    const scriptInput = useRef<HTMLInputElement>(null);
    const bgmInput = useRef<HTMLInputElement>(null);
    const busy = operation.busy;
    const dirty = revision !== savedRevision;
    const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && `${currentLocation.pathname}${currentLocation.search}` !== `${nextLocation.pathname}${nextLocation.search}`);
    const models = audioModels(workspace.config);
    const chapter = project?.chapters.find((entry) => entry.id === project.activeChapterId) || project?.chapters[0];
    const selected = chapter?.segments.find((entry) => entry.id === selectedId) || chapter?.segments[0];
    const startTemplate = (value: AudioTemplate) => navigate(`?template=${value}&draft=${crypto.randomUUID()}`);

    const change = useCallback((update: (project: AudioProject) => AudioProject, remember = true) => {
        const previous = current.current;
        if (!previous) return;
        const next = update(previous);
        if (next === previous) return;
        if (remember) {
            undo.current = [...undo.current.slice(-49), previous];
            redo.current = [];
        }
        current.current = next;
        setProject(next);
        revisionRef.current++;
        setRevision(revisionRef.current);
        setExported(undefined);
    }, []);
    const undoEdit = useCallback(() => {
        const snapshot = current.current;
        if (busy || !snapshot) return;
        const previous = undo.current.pop();
        if (!previous) return;
        redo.current.push(snapshot);
        change(() => previous, false);
    }, [busy, change]);
    const redoEdit = useCallback(() => {
        const snapshot = current.current;
        if (busy || !snapshot) return;
        const next = redo.current.pop();
        if (!next) return;
        undo.current.push(snapshot);
        change(() => next, false);
    }, [busy, change]);
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
            const target = event.target;
            if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
            if (busy || !current.current || !(event.shiftKey ? redo.current : undo.current).length) return;
            event.preventDefault();
            if (event.shiftKey) redoEdit();
            else undoEdit();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [busy, undoEdit, redoEdit]);
    useEffect(() => {
        if (projectId && projectId === documentIdRef.current && current.current) {
            return () => {
                epoch.current++;
                operation.cancel();
            };
        }
        const controller = new AbortController();
        const version = ++epoch.current;
        operation.cancel();
        const draft = projectId ? null : createAudioProjectDraft(config.current, template);
        current.current = draft;
        setProject(draft);
        documentIdRef.current = projectId;
        setDocumentId(projectId);
        setSelectedId(draft?.chapters[0]?.segments[0]?.id || "");
        setLoading(Boolean(projectId));
        setLoadError("");
        setSaveError("");
        setExported(undefined);
        queue.current = Promise.resolve();
        undo.current = [];
        redo.current = [];
        revisionRef.current = 0;
        setRevision(0);
        setSavedRevision(0);
        setSaving(false);
        if (projectId)
            void getDesignDocument(projectId, controller.signal)
                .then((document) => {
                    controller.signal.throwIfAborted();
                    const value = readAudioProject(document.doc);
                    if (!value) throw new Error("该文档不是有效的音频工程，请选择其他工程。");
                    current.current = value;
                    setProject(value);
                    setSelectedId(value.chapters.find((entry) => entry.id === value.activeChapterId)?.segments[0]?.id || "");
                })
                .catch((cause) => {
                    if (!controller.signal.aborted) setLoadError(audioError(cause));
                })
                .finally(() => {
                    if (!controller.signal.aborted) setLoading(false);
                });
        return () => {
            controller.abort();
            if (epoch.current === version) epoch.current++;
            operation.cancel();
        };
    }, [projectId, template, draftKey, operation.cancel]);
    useEffect(() => {
        if (!dirty) return;
        const beforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", beforeUnload);
        return () => window.removeEventListener("beforeunload", beforeUnload);
    }, [dirty]);
    const persist = useCallback(async () => {
        const snapshot = current.current;
        if (!snapshot) return;
        const version = epoch.current;
        const snapshotRevision = revisionRef.current;
        setSaving(true);
        setSaveError("");
        const task = queue.current
            .catch(() => undefined)
            .then(async () => {
                if (version !== epoch.current) return;
                let id = documentIdRef.current;
                if (id) await saveDesignDocument(id, audioDocumentInput(snapshot));
                else {
                    const document = await createDesignDocument(audioDocumentInput(snapshot));
                    id = document.id;
                }
                if (version === epoch.current) {
                    documentIdRef.current = id;
                    setDocumentId(id);
                    setSavedRevision(snapshotRevision);
                    void refreshProjects.current().catch((cause) => {
                        if (version === epoch.current) setSaveError(`工程已保存，列表更新失败：${audioError(cause)}`);
                    });
                }
            });
        queue.current = task;
        try {
            await task;
        } catch (cause) {
            if (version === epoch.current) setSaveError(`工程尚未保存：${audioError(cause)}`);
            throw cause;
        } finally {
            if (queue.current === task && version === epoch.current) setSaving(false);
        }
    }, []);
    useEffect(() => {
        if (!dirty || !project) return;
        const timer = window.setTimeout(() => {
            void persist().catch(() => undefined);
        }, 1200);
        return () => window.clearTimeout(timer);
    }, [revision, dirty, project, persist]);
    useEffect(() => {
        if (documentId && documentId === documentIdRef.current && !projectId && !dirty && !saving && !busy && blocker.state === "unblocked") navigate(`?project=${encodeURIComponent(documentId)}`, { replace: true });
    }, [documentId, projectId, dirty, saving, busy, blocker.state, navigate]);
    const newSegment = (speaker: string, text: string) => ({ ...createAudioSegment(speaker, text), model: models[0] || "", settings: settingsForAudioModel(workspace.config, models[0] || "") });
    const patchSegment = (id: string, patch: Partial<Omit<AudioSegment, "id">>) => {
        if (chapter) change((value) => updateAudioSegment(value, chapter.id, id, patch));
    };

    const generateSegments = (segments: AudioSegment[]) =>
        void operation.perform(async (signal) => {
            if (!project || !chapter) return;
            if (!segments.length || segments.some((segment) => !segment.text.trim())) throw new Error("请为待生成的每段填写台词。");
            const originalProject = project.id;
            const chapterId = chapter.id;
            const version = epoch.current;
            setProgress({ done: 0, total: segments.length });
            for (const [index, segment] of segments.entries()) {
                signal.throwIfAborted();
                const model = segment.model || models[0];
                if (!model || !models.includes(model)) throw new Error(`${segment.speaker}的模型已不可用，请在右侧重新选择系统音频模型。`);
                const settings = segment.model ? segment.settings : settingsForAudioModel(workspace.config, model, segment.settings);
                const fingerprint = audioSegmentGenerationFingerprint(segment);
                const result = await generation.run({
                    mode: "audio",
                    model,
                    prompt: segment.text,
                    configOverrides: audioSettingsForModel(workspace.config, model, settings),
                    signal,
                    metadata: { ...audioGenerationMetadata(workspace.config, model, settings), ...(documentIdRef.current ? { designDocumentId: documentIdRef.current } : {}), chapterId, segmentId: segment.id },
                });
                const clip = await generatedAudioClip(result, `${project.title}-${index + 1}-${segment.speaker}`, signal);
                signal.throwIfAborted();
                if (version !== epoch.current || current.current?.id !== originalProject) return;
                const actual = current.current.chapters.find((entry) => entry.id === chapterId)?.segments.find((entry) => entry.id === segment.id);
                if (!actual || audioSegmentGenerationFingerprint(actual) !== fingerprint) throw new Error("台词或音色已改变，本次旧音频未回填，请重新生成该段。");
                change((value) => updateAudioSegment(value, chapterId, segment.id, { audio: clip }));
                setProgress({ done: index + 1, total: segments.length });
            }
        });
    const exportWork = () =>
        void operation.perform(async (signal) => {
            if (!project || !chapter) throw new Error("请先打开音频工程。");
            const segments = exportScope === "project" ? project.chapters.flatMap((entry) => entry.segments) : chapter.segments;
            const scopeName = exportScope === "project" ? "全部章节" : chapter.title;
            if (!segments.length) throw new Error("请先添加并生成台词。");
            if (segments.some((segment) => !segment.audio)) throw new Error(`${scopeName}仍有未生成或已修改的台词，请逐章生成全部待导出段落后重试。`);
            const version = epoch.current;
            const snapshot = current.current;
            const snapshotRevision = revisionRef.current;
            const voices = await Promise.all(segments.map(async (segment) => ({ blob: await audioClipBlob(segment.audio!, signal), pauseMs: segment.pauseMs, volume: segment.settings.volume ?? 1 })));
            const music = await Promise.all(project.bgm.map(async (track) => ({ ...track, blob: await audioClipBlob(track.clip, signal) })));
            const result = await mixAudioToWav(voices, music, signal);
            const clip = await uploadAudioClip(result.blob, `${project.title}-${scopeName}.wav`, result.durationMs, signal);
            signal.throwIfAborted();
            if (version === epoch.current && current.current === snapshot && revisionRef.current === snapshotRevision) setExported(clip);
        });
    const importSegments = (segments: AudioSegment[]) => {
        if (!chapter) return;
        change((value) => updateAudioChapter(value, chapter.id, { segments: [...chapter.segments.filter((segment) => segment.text.trim() || segment.audio), ...segments] }));
        setImportOpen(false);
        setImportText("");
    };
    const splitWithXiaoying = () =>
        void operation.perform(async (signal) => {
            if (!importText.trim()) throw new Error("请先粘贴或导入剧本台词。");
            const text = await assistant.ask({ prompt: `将以下剧本按角色与朗读顺序拆成台词段落，不生成音频，不调用外部工具。仅返回JSON数组 [{"speaker":"角色名或旁白","text":"原文台词"}]，保留原文，不新增剧情。最多500段。\n${importText}`, signal });
            const rows = parseAudioAgentJson<unknown>(text);
            if (!Array.isArray(rows) || !rows.length || rows.length > 500 || rows.some((entry) => !entry || typeof entry.speaker !== "string" || typeof entry.text !== "string" || !entry.text.trim()))
                throw new Error("小影的分段结构不完整，请重试或使用按段落导入。");
            importSegments(rows.map((entry) => newSegment(entry.speaker, entry.text)));
        });

    if (!project)
        return (
            <main className="audio-page audio-project-empty">
                <header>
                    <p className="audio-eyebrow">长音频工作台</p>
                    <h1>把故事，交给声音</h1>
                    <p>选择已有工程，或从一份可编辑模板开始。</p>
                </header>
                {loading ? <p role="status">正在读取工程…</p> : null}
                {loadError ? (
                    <p role="alert" className="audio-error">
                        {loadError}
                    </p>
                ) : null}
                <ProjectSelector workspace={workspace} value={projectId} onChange={(id) => navigate(`?project=${encodeURIComponent(id)}`)} />
                <div className="audio-template-grid">
                    {(Object.keys(AUDIO_TEMPLATE_LABELS) as AudioTemplate[]).map((template) => (
                        <Button key={template} disabled={loading} onClick={() => startTemplate(template)}>
                            {AUDIO_TEMPLATE_LABELS[template]}
                        </Button>
                    ))}
                </div>
            </main>
        );

    return (
        <main className="audio-studio">
            <header className="audio-studio-toolbar">
                <div className="audio-studio-title">
                    <Input aria-label="工程名称" value={project.title} disabled={busy} onChange={(event) => change((value) => ({ ...value, title: event.target.value, updatedAt: new Date().toISOString() }))} />
                    <span className={saveError ? "audio-error" : "audio-hint"} role="status">
                        {saveError || (saving ? "正在保存到服务器…" : dirty ? "尚未保存" : documentId ? "已保存到服务器" : "本地草稿 · 编辑后自动保存")}
                    </span>
                </div>
                <div className="audio-row">
                    <ProjectSelector workspace={workspace} value={documentId} onChange={(id) => navigate(`?project=${encodeURIComponent(id)}`)} />
                    <Button icon={<FileUp size={15} />} disabled={busy} onClick={() => setImportOpen(true)}>
                        导入台词
                    </Button>
                    <IconButton icon={Undo2} aria-label="撤销编辑" disabled={busy || !undo.current.length} onClick={undoEdit} />
                    <IconButton icon={Redo2} aria-label="重做编辑" disabled={busy || !redo.current.length} onClick={redoEdit} />
                    <Button icon={<Save size={15} />} disabled={busy || (!dirty && Boolean(documentId))} loading={saving} onClick={() => void persist().catch(() => undefined)}>
                        保存
                    </Button>
                </div>
            </header>
            <details className="audio-studio-templates" open>
                <summary>从模板开始</summary>
                <div className="audio-template-grid">
                    {(
                        [
                            { value: "podcast", icon: Headphones, description: "主持人与嘉宾对谈" },
                            { value: "audiobook", icon: BookAudio, description: "多角色、多章节叙事" },
                            { value: "reading", icon: FileAudio, description: "有节奏的分段朗读" },
                            { value: "blank", icon: Plus, description: "从一段空白台词开始" },
                        ] as const
                    ).map(({ value, icon: Icon, description }) => (
                        <button key={value} className="audio-template-card" disabled={busy || saving} onClick={() => startTemplate(value)}>
                            <Icon size={19} aria-hidden />
                            <span>
                                <strong>{AUDIO_TEMPLATE_LABELS[value]}</strong>
                                <small>{description}</small>
                            </span>
                        </button>
                    ))}
                </div>
            </details>
            <div className="audio-studio-body">
                <div className="audio-script-column">
                    <div className="audio-chapter-tabs" aria-label="章节">
                        {project.chapters.map((entry) => (
                            <Button key={entry.id} aria-pressed={entry.id === chapter?.id} disabled={busy} onClick={() => change((value) => ({ ...value, activeChapterId: entry.id }))}>
                                {entry.title}
                            </Button>
                        ))}
                        <Button icon={<Plus size={14} />} disabled={busy} onClick={() => change(addAudioChapter)}>
                            添加章节
                        </Button>
                    </div>
                    <div className="audio-row audio-chapter-heading">
                        <Input aria-label="章节名称" value={chapter?.title} disabled={busy} onChange={(event) => chapter && change((value) => updateAudioChapter(value, chapter.id, { title: event.target.value }))} />
                        <Button danger disabled={busy || project.chapters.length <= 1} onClick={() => chapter && change((value) => removeAudioChapter(value, chapter.id))}>
                            删除本章
                        </Button>
                    </div>
                    <div className="audio-segments">
                        {chapter?.segments.map((segment, index) => (
                            <article className={`audio-segment${selected?.id === segment.id ? " is-selected" : ""}`} key={segment.id} onFocus={() => setSelectedId(segment.id)}>
                                <div className="audio-segment-header">
                                    <span className="audio-segment-index">{String(index + 1).padStart(2, "0")}</span>
                                    <Input aria-label={`第${index + 1}段说话人`} value={segment.speaker} disabled={busy} onChange={(event) => patchSegment(segment.id, { speaker: event.target.value })} />
                                    <Button
                                        size="small"
                                        disabled={busy}
                                        onClick={() => {
                                            setSelectedId(segment.id);
                                            setPicker(true);
                                        }}
                                    >
                                        {workspace.voices.find((voice) => voice.model === segment.model && voice.value === segment.settings.voice)?.name || segment.settings.voice || "选择音色"}
                                    </Button>
                                    <IconButton icon={ArrowUp} aria-label={`上移第${index + 1}段`} disabled={busy || !index} onClick={() => change((value) => moveAudioSegment(value, chapter.id, segment.id, -1))} />
                                    <IconButton icon={ArrowDown} aria-label={`下移第${index + 1}段`} disabled={busy || index === chapter.segments.length - 1} onClick={() => change((value) => moveAudioSegment(value, chapter.id, segment.id, 1))} />
                                    <IconButton icon={Copy} aria-label={`复制第${index + 1}段`} disabled={busy} onClick={() => change((value) => duplicateAudioSegment(value, chapter.id, segment.id))} />
                                    <IconButton icon={Trash2} aria-label={`删除第${index + 1}段`} disabled={busy} onClick={() => change((value) => removeAudioSegment(value, chapter.id, segment.id))} />
                                </div>
                                <Input.TextArea
                                    aria-label={`第${index + 1}段台词`}
                                    value={segment.text}
                                    disabled={busy}
                                    autoSize={{ minRows: 3, maxRows: 14 }}
                                    placeholder="在这里写下台词…"
                                    onChange={(event) => patchSegment(segment.id, { text: event.target.value })}
                                />
                                <div className="audio-row">
                                    <small>{segment.text.length} 字</small>
                                    <label>
                                        段后停顿 <InputNumber aria-label={`第${index + 1}段停顿毫秒`} min={0} max={10000} step={50} value={segment.pauseMs} disabled={busy} onChange={(value) => patchSegment(segment.id, { pauseMs: value ?? 0 })} /> ms
                                    </label>
                                    <Button size="small" disabled={busy || !segment.text.trim() || !models.length} onClick={() => generateSegments([segment])}>
                                        {segment.audio ? "重新生成本段" : "生成本段试听"}
                                    </Button>
                                </div>
                                {segment.audio ? (
                                    <audio
                                        ref={(element) => {
                                            if (element) element.volume = Math.min(1, Math.max(0, segment.settings.volume ?? 1));
                                        }}
                                        aria-label={`${segment.speaker}单段试听`}
                                        controls
                                        src={audioClipUrl(segment.audio)}
                                    />
                                ) : (
                                    <small className="audio-hint">修改台词或音色参数后，需要重新生成本段。</small>
                                )}
                            </article>
                        ))}
                    </div>
                    <Button
                        block
                        icon={<Plus size={15} />}
                        disabled={busy}
                        onClick={() =>
                            chapter &&
                            change((value) => {
                                const next = addAudioSegment(value, chapter.id);
                                const last = next.chapters.find((entry) => entry.id === chapter.id)!.segments.at(-1)!;
                                return updateAudioSegment(next, chapter.id, last.id, { model: models[0] || "", settings: settingsForAudioModel(workspace.config, models[0] || "") });
                            })
                        }
                    >
                        添加台词段落
                    </Button>
                    <section className="audio-bgm">
                        <div className="audio-row">
                            <h2>背景配乐轨</h2>
                            <Button icon={<Music2 size={15} />} disabled={busy} onClick={() => bgmInput.current?.click()}>
                                添加配乐轨道
                            </Button>
                        </div>
                        <input
                            ref={bgmInput}
                            hidden
                            type="file"
                            accept="audio/*"
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = "";
                                if (!file) return;
                                void operation.perform(async (signal) => {
                                    if (!file.type.startsWith("audio/") || file.size > 20 * 1024 * 1024) throw new Error("配乐须为不超过20MB的音频。");
                                    const clip = await uploadAudioClip(file, file.name, undefined, signal);
                                    signal.throwIfAborted();
                                    change((value) => ({ ...value, bgm: [...value.bgm, { id: crypto.randomUUID(), clip, volume: 0.15, fadeIn: 1, fadeOut: 2, ducking: true }] }));
                                });
                            }}
                        />
                        {!project.bgm.length ? <p className="audio-hint">上传自己的配乐；导出时会真实混入所选范围的 WAV。</p> : null}
                        {project.bgm.map((track) => (
                            <div className="audio-bgm-track" key={track.id}>
                                <div className="audio-row">
                                    <strong>{track.clip.name}</strong>
                                    <small>{audioTime(track.clip.durationMs)}</small>
                                    <IconButton icon={Trash2} aria-label={`移除配乐${track.clip.name}`} disabled={busy} onClick={() => change((value) => ({ ...value, bgm: value.bgm.filter((entry) => entry.id !== track.id) }))} />
                                </div>
                                <audio controls src={audioClipUrl(track.clip)} />
                                <div className="audio-row">
                                    <label>
                                        音量{" "}
                                        <Slider
                                            aria-label="BGM音量"
                                            min={0}
                                            max={100}
                                            value={track.volume * 100}
                                            disabled={busy}
                                            onChange={(volume) => change((value) => ({ ...value, bgm: value.bgm.map((entry) => (entry.id === track.id ? { ...entry, volume: volume / 100 } : entry)) }))}
                                        />
                                    </label>
                                    <label>
                                        淡入秒数
                                        <InputNumber
                                            min={0}
                                            max={30}
                                            value={track.fadeIn}
                                            disabled={busy}
                                            onChange={(fadeIn) => change((value) => ({ ...value, bgm: value.bgm.map((entry) => (entry.id === track.id ? { ...entry, fadeIn: fadeIn ?? 0 } : entry)) }))}
                                        />
                                    </label>
                                    <label>
                                        淡出秒数
                                        <InputNumber
                                            min={0}
                                            max={30}
                                            value={track.fadeOut}
                                            disabled={busy}
                                            onChange={(fadeOut) => change((value) => ({ ...value, bgm: value.bgm.map((entry) => (entry.id === track.id ? { ...entry, fadeOut: fadeOut ?? 0 } : entry)) }))}
                                        />
                                    </label>
                                    <Checkbox checked={track.ducking} disabled={busy} onChange={(event) => change((value) => ({ ...value, bgm: value.bgm.map((entry) => (entry.id === track.id ? { ...entry, ducking: event.target.checked } : entry)) }))}>
                                        人声闪避
                                    </Checkbox>
                                </div>
                            </div>
                        ))}
                    </section>
                    {exported ? <AudioResult key={exported.id} clip={exported} label={exported.name} /> : null}
                </div>
                <aside className="audio-inspector">
                    <h2>段落设置</h2>
                    {selected ? (
                        <AudioControls
                            config={workspace.config}
                            models={models}
                            model={selected.model || models[0] || ""}
                            settings={selected.settings}
                            onModel={(model) => patchSegment(selected.id, { model, settings: settingsForAudioModel(workspace.config, model, selected.settings) })}
                            onChange={(settings) => patchSegment(selected.id, { settings })}
                            voices={workspace.voices}
                            onPickVoice={() => setPicker(true)}
                            disabled={busy}
                        />
                    ) : (
                        <p>选择一个台词段落，调整音色与表演。</p>
                    )}
                    <p className="audio-hint">每段独立生成。支持本章或全部章节按顺序导出，保留段间停顿、音量、配乐淡入淡出与人声闪避。</p>
                </aside>
            </div>
            <footer className="audio-studio-footer">
                <span>
                    {chapter?.segments.length || 0} 段台词 · {chapter?.segments.reduce((total, segment) => total + segment.text.length, 0) || 0} 字
                </span>
                <div className="audio-row audio-studio-footer-actions">
                    {busy ? (
                        <>
                            <Progress percent={progress.total ? Math.round((progress.done / progress.total) * 100) : 0} size="small" />
                            <Button onClick={operation.cancel}>取消任务</Button>
                        </>
                    ) : (
                        <>
                            <Button disabled={!models.length || !chapter?.segments.length} onClick={() => generateSegments(chapter!.segments)}>
                                生成本章
                            </Button>
                            <Select
                                aria-label="作品导出范围"
                                value={exportScope}
                                onChange={setExportScope}
                                options={[
                                    { value: "chapter", label: "本章" },
                                    { value: "project", label: "全部章节" },
                                ]}
                                classNames={{ popup: { root: "mona-dark-select-popup" } }}
                            />
                            <Button type="primary" onClick={exportWork}>
                                导出作品 · WAV
                            </Button>
                        </>
                    )}
                </div>
                {operation.error ? (
                    <p role="alert" className="audio-error">
                        {operation.error}
                    </p>
                ) : null}
            </footer>
            <VoicePicker
                open={picker}
                onClose={() => setPicker(false)}
                voices={workspace.voices}
                favorites={workspace.library.favorites}
                onFavorite={workspace.favorite}
                onSelect={(voice) => selected && patchSegment(selected.id, { model: voice.model, settings: voice.settings || { ...settingsForAudioModel(workspace.config, voice.model), voice: voice.value } })}
            />
            <AppModal title="导入剧本台词" open={importOpen} onCancel={() => !busy && setImportOpen(false)} footer={null}>
                <div className="audio-stack">
                    <p>支持 TXT / Markdown。可按空行直接分段，或由小影识别角色并保留原文顺序。</p>
                    <input
                        ref={scriptInput}
                        hidden
                        type="file"
                        accept=".txt,.md,text/plain,text/markdown"
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (!file) return;
                            if (file.size > 2 * 1024 * 1024) {
                                operation.setError("剧本文件请控制在2MB内。");
                                return;
                            }
                            void file
                                .text()
                                .then(setImportText)
                                .catch((cause) => operation.setError(audioError(cause)));
                        }}
                    />
                    <Button icon={<FileUp size={15} />} disabled={busy} onClick={() => scriptInput.current?.click()}>
                        选择 TXT / MD
                    </Button>
                    <Input.TextArea aria-label="待导入剧本" value={importText} onChange={(event) => setImportText(event.target.value)} autoSize={{ minRows: 8, maxRows: 18 }} disabled={busy} />
                    <div className="audio-row">
                        <Button
                            disabled={busy || !importText.trim()}
                            onClick={() =>
                                importSegments(
                                    importText
                                        .split(/\n\s*\n/)
                                        .map((text) => text.trim())
                                        .filter(Boolean)
                                        .map((text) => newSegment("旁白", text)),
                                )
                            }
                        >
                            按段落导入
                        </Button>
                        <Button icon={<Sparkles size={15} />} disabled={!assistant.available || !importText.trim()} loading={busy} onClick={splitWithXiaoying}>
                            小影按角色拆分并导入
                        </Button>
                    </div>
                    <CapabilityBanner capability="text" compact />
                    {operation.error ? (
                        <p role="alert" className="audio-error">
                            {operation.error}
                        </p>
                    ) : null}
                    {assistant.panel}
                </div>
            </AppModal>
            <AppModal title="工程还有未保存的编辑" open={blocker.state === "blocked"} onCancel={() => blocker.state === "blocked" && blocker.reset()} footer={null}>
                <p>保存到服务器后离开，或舍弃本次尚未保存的编辑。</p>
                <div className="audio-row">
                    <Button onClick={() => blocker.state === "blocked" && blocker.reset()}>继续编辑</Button>
                    <Button
                        danger
                        onClick={() => {
                            operation.cancel();
                            if (blocker.state === "blocked") blocker.proceed();
                        }}
                    >
                        舍弃并离开
                    </Button>
                    <Button
                        type="primary"
                        loading={saving}
                        onClick={() => {
                            operation.cancel();
                            void persist()
                                .then(() => {
                                    if (blocker.state === "blocked") blocker.proceed();
                                })
                                .catch(() => undefined);
                        }}
                    >
                        保存并离开
                    </Button>
                </div>
                {saveError ? (
                    <p role="alert" className="audio-error">
                        {saveError}
                    </p>
                ) : null}
            </AppModal>
        </main>
    );
}

function ProjectSelector({ workspace, value, onChange }: { workspace: AudioWorkspace; value: string; onChange: (value: string) => void }) {
    return (
        <Select
            className="audio-project-select"
            aria-label="选择已有音频工程"
            placeholder="打开已有工程"
            value={workspace.projects.some((project) => project.id === value) ? value : undefined}
            options={workspace.projects.map((project) => ({ value: project.id, label: project.title }))}
            onChange={onChange}
            notFoundContent={workspace.loaded ? "还没有音频工程" : "正在读取工程…"}
            classNames={{ popup: { root: "mona-dark-select-popup" } }}
        />
    );
}
