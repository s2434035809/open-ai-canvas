import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Button, Input, InputNumber, Select } from "antd";
import { ArrowLeft, Download, Heart, ImagePlus, Play, Save, Send, Upload } from "lucide-react";
import { Link, useNavigate, useOutletContext, useSearchParams } from "react-router";
import { ModelPicker } from "@/components/model-picker";
import { modelCompatibilityError } from "@/lib/model-selection";
import { downloadBrowserMedia } from "@/services/browser-download";
import { listGenerationTasks, type GenerationTask } from "@/services/api/task-center";
import type { StudioAssetContext } from "../../shell/design-studio-shell";
import { CapabilityBanner } from "../../shared/capability-banner";
import { isRunningHubReference, runningHubFieldKey, runningHubParameterDefault } from "../../shared/design-runninghub";
import { useDesignGeneration } from "../../shared/use-design-generation";
import { useDesignHandoffStore } from "../../shared/use-design-handoff-store";
import { useDesignProject } from "../../shared/use-design-project";
import { SUITE_ROOT, type SuiteApp, type SuiteInputSlot, type SuitePreset } from "./suite-catalog";
import { importSuiteAsset, saveSuiteAsset, suiteError, suiteGeneratedMedia, suiteMediaUrl, uploadSuiteMedia, type SuiteMedia } from "./suite-media";
import { newSuiteRunnerState, readSuiteRunnerState, suiteAppSlots, suiteTaskTool, suiteTaskPrompt, validateSuiteInputSlots, type SuiteRunRecord, type SuiteRunnerState } from "./suite-runner-model";

export function SuiteMediaPreview({ media }: { media: SuiteMedia }) {
    const url = suiteMediaUrl(media);
    return media.kind === "image" ? <img src={url} alt={media.name} loading="eager" decoding="async" /> : media.kind === "video" ? <video src={url} controls playsInline preload="metadata" /> : <audio src={url} controls preload="metadata" />;
}

export function SuiteOutput({ media, onError }: { media: SuiteMedia; onError: (error: string) => void }) {
    const navigate = useNavigate();
    const [saved, setSaved] = useState(false);
    const [saving, setSaving] = useState(false);
    const handoff = (target: "art" | "suite/color" | "tv") => {
        useDesignHandoffStore.getState().send(target, [{ ...media, name: media.name, url: suiteMediaUrl(media) }], "suite");
        navigate(target === "art" ? "/art/canvas" : `/plugins/design/${target}`);
    };
    return (
        <article className="suite-output">
            <SuiteMediaPreview media={media} />
            <div className="suite-output-footer">
                <span>{media.name}</span>
                <div className="suite-inline">
                    <Button size="small" icon={<Download size={14} />} onClick={() => void downloadBrowserMedia({ fileName: media.name, storageKey: media.storageKey }).catch((cause) => onError(suiteError(cause)))}>
                        下载
                    </Button>
                    <Button
                        size="small"
                        loading={saving}
                        icon={<Save size={14} />}
                        disabled={saved}
                        onClick={() => {
                            setSaving(true);
                            void saveSuiteAsset(media)
                                .then(() => setSaved(true))
                                .catch((cause) => onError(suiteError(cause)))
                                .finally(() => setSaving(false));
                        }}
                    >
                        {saved ? "已保存资产" : "保存资产库"}
                    </Button>
                    {media.kind === "image" ? (
                        <>
                            <Button size="small" icon={<Send size={14} />} onClick={() => handoff("art")}>
                                画板
                            </Button>
                            <Button size="small" onClick={() => handoff("suite/color")}>
                                调色
                            </Button>
                            <Button size="small" onClick={() => handoff("tv")}>
                                短剧镜头
                            </Button>
                        </>
                    ) : null}
                </div>
            </div>
        </article>
    );
}

type ProjectProps = {
    state: SuiteRunnerState;
    setState: Dispatch<SetStateAction<SuiteRunnerState>>;
    title: string;
    setTitle(value: string): void;
    id?: string;
    sessionKey: number;
    error: string;
    status: string;
    saving: boolean;
    loading: boolean;
    loadError: string;
    save(): Promise<string>;
};
type RunnerProps = { app: SuiteApp; favorite: boolean; onFavorite(): void; onRan(): void; project?: ProjectProps };

export function WorkflowRunner({ app, favorite, onFavorite, onRan }: Omit<RunnerProps, "project"> & { app: SuitePreset }) {
    const [search] = useSearchParams();
    const project = useDesignProject({
        subModule: "suite-workflow",
        projectId: search.get("project") || undefined,
        title: app.title,
        createState: () => newSuiteRunnerState(app.id),
        parseState: (value) => {
            const state = readSuiteRunnerState(value);
            if (state.templateId !== app.id) throw new Error("此工程不属于当前工作流，请从最近项目重新打开。");
            return state;
        },
        storageKeys: (state) => [...Object.values(state.inputs), ...state.history.flatMap((record) => record.outputs)].map((media) => media.storageKey),
        projectHref: (id) => `${SUITE_ROOT}/workflow/${app.id}${id ? `?project=${encodeURIComponent(id)}` : ""}`,
    });
    return <SuiteRunner app={app} favorite={favorite} onFavorite={onFavorite} onRan={onRan} project={project} />;
}

export function SuiteRunner({ app, favorite, onFavorite, onRan, project }: RunnerProps) {
    const generation = useDesignGeneration("suite", { toolId: app.id, projectId: project?.id, maxConcurrent: 1 });
    const shell = useOutletContext<StudioAssetContext>();
    const [localState, setLocalState] = useState(() => newSuiteRunnerState(app.id));
    const state = project?.state || localState;
    const setState = project?.setState || setLocalState;
    const editorBlocked = Boolean(project?.loading || project?.loadError);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [uploading, setUploading] = useState("");
    const [activeSlot, setActiveSlot] = useState<SuiteInputSlot | null>(null);
    const [tab, setTab] = useState<"intro" | "results">("intro");
    const [historyPage, setHistoryPage] = useState(0);
    const [tasks, setTasks] = useState<GenerationTask[]>([]);
    const fileInput = useRef<HTMLInputElement>(null);
    const operations = useRef(new Set<AbortController>());
    const importController = useRef<AbortController | undefined>(undefined);
    const runController = useRef<AbortController | undefined>(undefined);
    const running = useRef(false);
    const slots = useMemo(() => suiteAppSlots(app), [app]);
    const fields = useMemo(() => {
        if (app.source !== "runninghub") return [];
        const seen = new Set<string>();
        return (app.workflow.fields || []).filter((field) => {
            const key = runningHubFieldKey(field);
            if (field.enabled === false || isRunningHubReference(field.source) || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }, [app]);
    const configured = generation.models[app.mode];
    const expectedSlots = slots.filter((slot) => slot.required || state.inputs[slot.key]);
    const inputSummary = {
        textCount: 1,
        imageCount: expectedSlots.filter((slot) => slot.kind === "image" && !slot.mask).length,
        videoCount: expectedSlots.filter((slot) => slot.kind === "video").length,
        audioCount: expectedSlots.filter((slot) => slot.kind === "audio").length,
        characterCount: 0,
    };
    const modelAllowed = (model: string) => configured.includes(model) && !modelCompatibilityError(generation.config, model, { capability: app.mode, input: inputSummary, videoOperation: app.source === "yingce-preset" ? app.videoOperation : undefined });
    const model = modelAllowed(state.model) ? state.model : configured.find(modelAllowed) || "";
    const update = (patch: Partial<SuiteRunnerState>) => {
        if (editorBlocked) return;
        setState((current) => ({ ...current, ...patch }));
    };
    const loadTasks = async (signal?: AbortSignal) => {
        const list = await listGenerationTasks(200, undefined, undefined, signal);
        if (!signal?.aborted) setTasks(list.filter((task) => suiteTaskTool(task) === app.id));
    };
    useEffect(() => {
        const controller = new AbortController();
        void loadTasks(controller.signal).catch((cause) => {
            if (!controller.signal.aborted) setError(suiteError(cause));
        });
        return () => controller.abort();
    }, [app.id]);
    useEffect(() => {
        const active = operations.current;
        return () => {
            for (const controller of active) controller.abort();
        };
    }, []);
    useEffect(() => {
        for (const controller of operations.current) controller.abort();
        importController.current = undefined;
        setUploading("");
        setBusy(false);
        setActiveSlot(null);
        setError("");
        setTab("intro");
        setHistoryPage(0);
    }, [project?.sessionKey]);

    const acceptMedia = async (slot: SuiteInputSlot, read: (signal: AbortSignal) => Promise<SuiteMedia>) => {
        if (editorBlocked) return false;
        importController.current?.abort();
        const controller = new AbortController();
        importController.current = controller;
        operations.current.add(controller);
        setUploading(slot.key);
        setError("");
        try {
            const media = await read(controller.signal);
            controller.signal.throwIfAborted();
            if (media.kind !== slot.kind) throw new Error(`「${slot.label}」的素材类型不匹配，请重新选择。`);
            setState((current) => ({ ...current, inputs: { ...current.inputs, [slot.key]: media } }));
            setActiveSlot(null);
            return true;
        } catch (cause) {
            if (!controller.signal.aborted) setError(suiteError(cause));
            return false;
        } finally {
            operations.current.delete(controller);
            if (importController.current === controller) {
                importController.current = undefined;
                setUploading("");
            }
        }
    };
    const run = async () => {
        if (running.current || uploading || project?.loading || project?.loadError) return;
        running.current = true;
        const controller = new AbortController();
        runController.current = controller;
        operations.current.add(controller);
        setError("");
        try {
            validateSuiteInputSlots(slots, state.inputs);
            if (app.source === "yingce-preset" && app.promptRequired && !state.prompt.trim()) throw new Error("请填写画面描述。");
            if (app.source === "runninghub" && app.workflow.fields?.some((field) => field.enabled !== false && field.source === "prompt" && field.required !== false) && !state.prompt.trim()) throw new Error("请填写工作流要求的提示词。");
            if (app.source === "yingce-preset" && !model) throw new Error("当前没有支持此应用输入的系统模型，请在后台配置对应能力。");
            setBusy(true);
            const source = slots.map((slot) => ({ slot, media: state.inputs[slot.key] })).filter((entry): entry is { slot: SuiteInputSlot; media: SuiteMedia } => Boolean(entry.media));
            const imageRef = (media: SuiteMedia, index: number) => ({
                id: media.storageKey,
                name: media.name,
                type: media.mimeType || "image/png",
                dataUrl: suiteMediaUrl(media),
                storageKey: media.storageKey,
                role: app.source === "yingce-preset" && app.videoOperation === "first_last_frame_to_video" ? (index === 0 ? ("first_frame" as const) : ("last_frame" as const)) : ("reference" as const),
                width: media.width,
                height: media.height,
            });
            const prompt = app.source === "yingce-preset" ? `${app.instruction}${state.prompt.trim() ? `\n\n用户要求：${state.prompt.trim()}` : ""}` : state.prompt.trim();
            const values = Object.fromEntries(fields.map((field) => [runningHubFieldKey(field), state.values[runningHubFieldKey(field)] ?? runningHubParameterDefault(generation.config, field)]));
            const result = await generation.run({
                signal: controller.signal,
                mode: app.mode,
                model,
                prompt,
                toolId: app.id,
                projectId: project?.id,
                referenceImages: source
                    .filter(({ slot }) => slot.kind === "image" && !slot.mask)
                    .sort((a, b) => a.slot.index - b.slot.index)
                    .map(({ media }, index) => imageRef(media, index)),
                referenceVideos: source
                    .filter(({ slot }) => slot.kind === "video")
                    .sort((a, b) => a.slot.index - b.slot.index)
                    .map(({ media }) => ({ id: media.storageKey, name: media.name, type: media.mimeType || "video/mp4", url: suiteMediaUrl(media), storageKey: media.storageKey })),
                referenceAudios: source
                    .filter(({ slot }) => slot.kind === "audio")
                    .sort((a, b) => a.slot.index - b.slot.index)
                    .map(({ media }) => ({ id: media.storageKey, name: media.name, type: media.mimeType || "audio/mpeg", url: suiteMediaUrl(media), storageKey: media.storageKey })),
                mask: source.find(({ slot }) => slot.mask) ? imageRef(source.find(({ slot }) => slot.mask)!.media, 0) : undefined,
                configOverrides: { size: state.ratio, ...(app.mode === "video" ? { videoSeconds: String(state.seconds) } : {}) },
                metadata: { ...(app.source === "yingce-preset" && app.videoOperation ? { videoEditOperation: app.videoOperation } : {}), suiteSource: app.source },
                ...(app.source === "runninghub" ? { runningHub: { workflowId: app.workflow.workflowId, kind: app.workflow.kind === "app" ? ("app" as const) : ("workflow" as const), values } } : {}),
            });
            const outputs = await suiteGeneratedMedia(result, app.title, controller.signal);
            controller.signal.throwIfAborted();
            const record: SuiteRunRecord = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), prompt: state.prompt, outputs };
            setState((current) => ({ ...current, model, history: [record, ...current.history].slice(0, 100) }));
            setTab("results");
            setHistoryPage(0);
            onRan();
            await loadTasks(controller.signal);
        } catch (cause) {
            if (!controller.signal.aborted) setError(suiteError(cause));
        } finally {
            operations.current.delete(controller);
            if (runController.current === controller) runController.current = undefined;
            running.current = false;
            if (!controller.signal.aborted) setBusy(false);
        }
    };
    const cancel = () => {
        runController.current?.abort();
        generation.cancel();
        setBusy(false);
    };
    const back = project ? `${SUITE_ROOT}/workflow` : `${SUITE_ROOT}/ai-apps`;
    return (
        <div className="suite-runner">
            <main className="suite-runner-main">
                <div className="suite-inline suite-runner-tabs">
                    <Link to={back}>
                        <ArrowLeft size={15} />
                        {project ? "返回工作流库" : "返回应用广场"}
                    </Link>
                    <Button type="text" aria-pressed={tab === "intro"} onClick={() => setTab("intro")}>
                        应用介绍
                    </Button>
                    <Button type="text" aria-pressed={tab === "results"} onClick={() => setTab("results")}>
                        我的生成
                    </Button>
                </div>
                {error || project?.error ? (
                    <p className="suite-error" role="alert">
                        {error || project?.error}
                    </p>
                ) : null}
                {project?.loading ? <p role="status">正在打开工程…</p> : null}
                {tab === "intro" ? (
                    <section className="suite-app-intro">
                        <div className="suite-intro-cover">
                            {app.cover ? (
                                <img
                                    src={app.cover}
                                    alt=""
                                    onError={(event) => {
                                        event.currentTarget.hidden = true;
                                    }}
                                />
                            ) : null}
                            <ImagePlus size={56} aria-hidden />
                        </div>
                        <h1>{app.title}</h1>
                        <p>{app.description}</p>
                        <p className="suite-meta">
                            {app.source === "runninghub" ? "RunningHub · 已配置工作流" : "影策内置 · 系统模型通道"} · {slots.length} 个输入 · 输出{app.mode === "image" ? "图片" : app.mode === "video" ? "视频" : "音频"}
                        </p>
                        {app.source === "yingce-preset" ? (
                            <details>
                                <summary>查看创作指令</summary>
                                <p>{app.instruction}</p>
                            </details>
                        ) : null}
                    </section>
                ) : (
                    <>
                        {!state.history.length ? (
                            <p className="suite-empty">运行应用后，真实生成结果会出现在这里。</p>
                        ) : (
                            <div className="suite-results-grid">
                                {state.history.slice(historyPage * 6, historyPage * 6 + 6).flatMap((record) => record.outputs.map((media) => <SuiteOutput key={`${record.id}:${media.storageKey}`} media={media} onError={setError} />))}
                            </div>
                        )}
                        {state.history.length > 6 ? (
                            <div className="suite-inline">
                                <Button disabled={!historyPage} onClick={() => setHistoryPage((page) => page - 1)}>
                                    上一页
                                </Button>
                                <span>
                                    {historyPage + 1} / {Math.ceil(state.history.length / 6)}
                                </span>
                                <Button disabled={(historyPage + 1) * 6 >= state.history.length} onClick={() => setHistoryPage((page) => page + 1)}>
                                    下一页
                                </Button>
                            </div>
                        ) : null}
                        <h2>运行记录</h2>
                        {tasks.length ? (
                            <div className="suite-task-list">
                                {tasks.map((task) => (
                                    <article key={task.id}>
                                        <div>
                                            <span>{new Date(task.createdAt).toLocaleString()}</span>
                                            <span>{{ queued: "排队中", running: "运行中", succeeded: "已完成", failed: "失败", cancelled: "已取消" }[task.status]}</span>
                                        </div>
                                        <p>{task.error || task.prompt}</p>
                                        {task.previewUrl ? (
                                            <a href={task.previewUrl} target="_blank" rel="noreferrer">
                                                打开生成结果
                                            </a>
                                        ) : null}
                                        <Link to="/tasks">查看任务</Link>
                                        <Button size="small" disabled={editorBlocked} onClick={() => update({ prompt: suiteTaskPrompt(app, task.prompt) })}>
                                            重新编辑
                                        </Button>
                                    </article>
                                ))}
                            </div>
                        ) : (
                            <p className="suite-meta">当前账号还没有此应用的运行记录。</p>
                        )}
                    </>
                )}
            </main>
            <aside className="suite-runner-inspector" aria-label="创作参数" inert={editorBlocked} aria-busy={project?.loading}>
                <div className="suite-inline">
                    <h2>{app.title}</h2>
                    <Button type="text" aria-pressed={favorite} aria-label={favorite ? "取消收藏" : "收藏应用"} icon={<Heart size={16} fill={favorite ? "currentColor" : "none"} />} onClick={onFavorite} />
                </div>
                {project ? (
                    <label>
                        工程名称
                        <Input value={project.title} onChange={(event) => project.setTitle(event.target.value)} maxLength={120} />
                        <span className="suite-meta">{project.status}</span>
                    </label>
                ) : null}
                {app.source === "yingce-preset" ? <CapabilityBanner capability={app.mode} compact /> : <CapabilityBanner capability="runninghub" compact />}
                {slots.map((slot) => (
                    <section className="suite-input-slot" key={slot.key}>
                        <label>
                            {slot.label}
                            {slot.required ? " *" : ""}
                        </label>
                        {state.inputs[slot.key] ? (
                            <>
                                <SuiteMediaPreview media={state.inputs[slot.key]!} />
                                <span className="suite-meta">{state.inputs[slot.key]!.name}</span>
                                <Button
                                    size="small"
                                    onClick={() =>
                                        setState((current) => {
                                            const inputs = { ...current.inputs };
                                            delete inputs[slot.key];
                                            return { ...current, inputs };
                                        })
                                    }
                                >
                                    移除
                                </Button>
                            </>
                        ) : null}
                        <div className="suite-inline">
                            <Button
                                size="small"
                                loading={uploading === slot.key}
                                icon={<Upload size={14} />}
                                onClick={() => {
                                    setActiveSlot(slot);
                                    if (fileInput.current) {
                                        fileInput.current.accept = `${slot.kind}/*`;
                                        fileInput.current.click();
                                    }
                                }}
                            >
                                上传素材
                            </Button>
                            <Button
                                size="small"
                                onClick={() => {
                                    setActiveSlot(slot);
                                    shell.openAssetPicker();
                                }}
                            >
                                资产库
                            </Button>
                        </div>
                        {activeSlot?.key === slot.key && shell.assets.some((asset) => asset.kind === slot.kind) ? (
                            <div className="suite-asset-options">
                                {shell.assets.map((asset, index) =>
                                    asset.kind === slot.kind ? (
                                        <Button
                                            size="small"
                                            key={index}
                                            onClick={() =>
                                                void acceptMedia(slot, (signal) => importSuiteAsset(asset, slot.kind, signal)).then((accepted) => {
                                                    if (accepted) shell.removeAsset(index);
                                                })
                                            }
                                        >
                                            采用：{asset.title || "素材"}
                                        </Button>
                                    ) : null,
                                )}
                            </div>
                        ) : null}
                    </section>
                ))}
                <input
                    hidden
                    ref={fileInput}
                    type="file"
                    onChange={(event) => {
                        const file = event.target.files?.[0];
                        const slot = activeSlot;
                        event.target.value = "";
                        if (file && slot) void acceptMedia(slot, (signal) => uploadSuiteMedia(file, slot.kind, file.name, signal));
                    }}
                />
                <label>
                    画面描述{app.source === "yingce-preset" && app.promptRequired ? " *" : ""}
                    <Input.TextArea rows={4} value={state.prompt} placeholder="补充你想调整的画面、动作或风格…" onChange={(event) => update({ prompt: event.target.value })} maxLength={24_000} />
                </label>
                {app.source === "yingce-preset" ? (
                    <>
                        <label>
                            系统模型
                            <ModelPicker
                                config={generation.config}
                                value={model}
                                onChange={(value) => update({ model: value })}
                                capability={app.mode}
                                modelFilter={modelAllowed}
                                popoverClassName="mona-model-picker-popover"
                                showSelectedPrice={false}
                                showOptionPrices={false}
                                fullWidth
                            />
                        </label>
                        {!model && configured.length ? <p className="suite-meta">已配置模型不能接收此应用要求的素材组合，请配置支持对应参考素材的模型。</p> : null}
                        <label>
                            画幅
                            <Select value={state.ratio} onChange={(ratio) => update({ ratio })} options={["1:1", "16:9", "9:16", "3:4", "4:3"].map((value) => ({ value, label: value }))} classNames={{ popup: { root: "mona-dark-select-popup" } }} />
                        </label>
                        {app.mode === "video" ? (
                            <label>
                                视频时长（秒）
                                <InputNumber min={1} max={120} value={state.seconds} onChange={(seconds) => seconds !== null && update({ seconds })} />
                            </label>
                        ) : null}
                    </>
                ) : (
                    <>
                        {fields.map((field) => {
                            const key = runningHubFieldKey(field),
                                value = state.values[key] ?? runningHubParameterDefault(generation.config, field);
                            return (
                                <label key={key}>
                                    {field.label || field.fieldName}
                                    {typeof value === "number" ? (
                                        <InputNumber
                                            value={value}
                                            min={typeof field.min === "number" ? field.min : undefined}
                                            max={typeof field.max === "number" ? field.max : undefined}
                                            onChange={(next) => next !== null && update({ values: { ...state.values, [key]: next } })}
                                        />
                                    ) : typeof value === "boolean" ? (
                                        <input type="checkbox" checked={value} onChange={(event) => update({ values: { ...state.values, [key]: event.target.checked } })} />
                                    ) : field.options?.length ? (
                                        <Select
                                            value={String(value)}
                                            options={field.options.filter((option) => typeof option === "string" || typeof option === "number").map((option) => ({ value: String(option), label: String(option) }))}
                                            onChange={(next) => update({ values: { ...state.values, [key]: next } })}
                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                        />
                                    ) : (
                                        <Input value={String(value)} onChange={(event) => update({ values: { ...state.values, [key]: event.target.value } })} />
                                    )}
                                </label>
                            );
                        })}
                    </>
                )}
                <div className="suite-run-actions">
                    {project ? (
                        <Button loading={project.saving} icon={<Save size={15} />} disabled={Boolean(project.loadError) || project.loading} onClick={() => void project.save().catch((cause) => setError(suiteError(cause)))}>
                            保存项目
                        </Button>
                    ) : null}
                    <Button type="primary" loading={busy} disabled={Boolean(uploading) || Boolean(project?.loadError) || project?.loading || (app.source === "yingce-preset" && !model)} icon={<Play size={15} />} onClick={() => void run()}>
                        开始运行
                    </Button>
                    {busy ? <Button onClick={cancel}>取消任务</Button> : null}
                </div>
                {generation.error ? (
                    <p role="alert" className="suite-error">
                        {generation.error}
                    </p>
                ) : null}
            </aside>
        </div>
    );
}
