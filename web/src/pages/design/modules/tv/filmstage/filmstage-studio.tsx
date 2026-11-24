import { useEffect, useRef, useState } from "react";
import { Button, InputNumber, Select, Switch } from "antd";
import { useNavigate } from "react-router";
import { Box, Camera, Film, ImagePlus, Maximize2, Move, Pause, Play, Plus, Redo2, RotateCw, Sparkles, Undo2, Upload } from "lucide-react";
import { getResourceBlob } from "@/services/api/resources";
import { downloadBrowserMedia } from "@/services/browser-download";
import { saveRemoteAssetsNow } from "@/services/user-data-sync";
import { useAssetStore } from "@/stores/use-asset-store";
import { useDesignProject } from "../../../shared/use-design-project";
import { useDesignXiaoying } from "../../../shared/use-design-xiaoying";
import { useDesignHandoffStore } from "../../../shared/use-design-handoff-store";
import { mediaUrl, tvError, uploadTvMedia } from "../tv-media";
import { parseTvAgentJson } from "../tv-model";
import { TvField, TvMediaImport, TvNotice, TvProjectHeader } from "../tv-ui";
import { createFilmStageRenderer } from "./filmstage-renderer";
import {
    createFilmStageProject,
    FilmStageSceneSchema,
    filmStagePreset,
    filmStageStorageKeys,
    interpolateFilmStageTransform,
    newStageObject,
    parseFilmStageProject,
    STAGE_OBJECTS,
    STAGE_PRESETS,
    STAGE_RATIOS,
    writeStageKeyframe,
    type FilmStageProject,
    type StageObject,
    type StageObjectKind,
    type StageOutput,
    type StageTransform,
    type StageVector,
} from "./filmstage-scene";

const stageHref = (id: string) => `/plugins/design/tv/filmstage${id ? `/${id}` : ""}`;
const propertyNames = { position: "位置", rotation: "旋转 (°)", scale: "缩放" } as const;

export function FilmStageStudio({ projectId }: { projectId?: string }) {
    const project = useDesignProject({ subModule: "tv-filmstage", projectId, title: "未命名片场", createState: createFilmStageProject, parseState: parseFilmStageProject, storageKeys: filmStageStorageKeys, projectHref: stageHref });
    const { state } = project;
    const currentProject = useRef(project);
    currentProject.current = project;
    const unavailable = project.loading || Boolean(project.loadError);
    const canEdit = () => currentProject.current.sessionKey === project.sessionKey && !currentProject.current.loading && !currentProject.current.loadError;
    const setState: typeof project.setState = (next) => {
        if (canEdit()) project.setState(next);
    };
    const navigate = useNavigate();
    const xiaoying = useDesignXiaoying();
    const host = useRef<HTMLDivElement>(null);
    const renderer = useRef<ReturnType<typeof createFilmStageRenderer> | null>(null);
    const job = useRef<AbortController | null>(null);
    const [selectedId, setSelectedId] = useState("camera-a");
    const [leftTab, setLeftTab] = useState("场景");
    const [rightTab, setRightTab] = useState("小影 Agent");
    const [cameraView, setCameraView] = useState(false);
    const [tool, setTool] = useState<"translate" | "rotate">("translate");
    const [autoKey, setAutoKey] = useState(false);
    const [time, setTime] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [prompt, setPrompt] = useState("");
    const [agentMessages, setAgentMessages] = useState<Array<{ id: string; role: "user" | "assistant"; text: string }>>([]);
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const [webglError, setWebglError] = useState("");
    const [notice, setNotice] = useState("");
    const [undo, setUndo] = useState<FilmStageProject[]>([]);
    const [redo, setRedo] = useState<FilmStageProject[]>([]);
    const [dragKey, setDragKey] = useState<{ id: string; time: number }>();
    const selected = state.scene.objects.find((object) => object.id === selectedId);
    const currentTransform = selected ? interpolateFilmStageTransform(selected.keyframes, time, selected.transform) : undefined;

    const commit = (next: FilmStageProject) => {
        if (!canEdit()) return;
        setUndo((values) => [...values.slice(-29), state]);
        setRedo([]);
        setState(next);
    };
    const editObject = (id: string, transform: StageTransform) => {
        const scene = {
            ...state.scene,
            objects: state.scene.objects.map((object) =>
                object.id !== id
                    ? object
                    : autoKey
                      ? writeStageKeyframe(object, time, transform)
                      : { ...object, transform, ...(object.keyframes.some((key) => Math.abs(key.time - time) < 0.005) ? { keyframes: writeStageKeyframe(object, time, transform).keyframes } : {}) },
            ),
        };
        commit({ ...state, scene: FilmStageSceneSchema.parse(scene) });
    };
    const onEdit = useRef(editObject);
    onEdit.current = editObject;
    useEffect(() => {
        if (!host.current) return;
        try {
            renderer.current = createFilmStageRenderer(host.current, (id, transform) => {
                try {
                    onEdit.current(id, transform);
                } catch (cause) {
                    setError(tvError(cause));
                }
            });
        } catch (cause) {
            setWebglError(`无法启动 3D 视口：${tvError(cause)}。请开启浏览器硬件加速后重试。`);
        }
        return () => {
            job.current?.abort();
            renderer.current?.dispose();
            renderer.current = null;
        };
    }, []);
    useEffect(() => {
        renderer.current?.update(state.scene);
    }, [state.scene]);
    useEffect(() => {
        renderer.current?.configure({ camera: cameraView, selected: selectedId, tool, time });
    }, [cameraView, selectedId, time, tool]);
    useEffect(() => {
        if (!state.scene.objects.some((object) => object.id === selectedId)) setSelectedId(state.scene.activeCameraId);
    }, [selectedId, state.scene]);
    useEffect(() => {
        setTime(0);
        setPlaying(false);
        setUndo([]);
        setRedo([]);
        setDragKey(undefined);
        setBusy("");
        setError("");
        setNotice("");
        return () => {
            job.current?.abort();
            job.current = null;
        };
    }, [project.sessionKey]);
    useEffect(() => {
        if (!playing) return;
        const started = performance.now() - time * 1000;
        let frame = 0;
        const tick = (now: number) => {
            const elapsed = (now - started) / 1000;
            setTime(Math.min(elapsed, state.scene.duration));
            if (elapsed >= state.scene.duration) setPlaying(false);
            else frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
        // Playback captures its start position; changes to the slider stop playback.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [playing, state.scene.duration]);
    useEffect(() => {
        const controller = new AbortController();
        let objectUrl = "";
        if (!state.background) renderer.current?.setBackground(null, false);
        else
            void getResourceBlob(state.background, { signal: controller.signal })
                .then((blob) => {
                    if (controller.signal.aborted) return;
                    if (!blob) throw new Error("背景资源不可读取。");
                    objectUrl = URL.createObjectURL(blob);
                    const image = new Image();
                    image.onload = () => {
                        if (!controller.signal.aborted) renderer.current?.setBackground(image, state.panorama);
                    };
                    image.onerror = () => {
                        if (!controller.signal.aborted) setError("背景图片无法解码。");
                    };
                    image.src = objectUrl;
                })
                .catch((cause) => {
                    if (!controller.signal.aborted) setError(tvError(cause));
                });
        return () => {
            controller.abort();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [state.background, state.panorama]);

    const run = async (label: string, action: (signal: AbortSignal) => Promise<void>) => {
        if (!canEdit()) {
            setError(project.loadError || "正在打开工程，请稍后再操作。");
            return;
        }
        if (job.current) return;
        const controller = new AbortController();
        job.current = controller;
        setBusy(label);
        setPlaying(false);
        setError("");
        setNotice("");
        try {
            await action(controller.signal);
        } catch (cause) {
            if (!controller.signal.aborted) setError(tvError(cause));
        } finally {
            if (job.current === controller) {
                job.current = null;
                setBusy("");
            }
        }
    };
    const addObject = (kind: StageObjectKind) => {
        if (state.scene.objects.length >= 96) {
            setError("单个场景最多 96 个物体。");
            return;
        }
        const object = newStageObject(kind, state.scene.objects.filter((value) => value.kind === kind).length);
        commit({ ...state, scene: { ...state.scene, objects: [...state.scene.objects, object] } });
        setSelectedId(object.id);
    };
    const patchObject = (patch: Partial<StageObject>) => {
        if (!selected) return;
        try {
            commit({ ...state, scene: FilmStageSceneSchema.parse({ ...state.scene, objects: state.scene.objects.map((object) => (object.id === selected.id ? { ...object, ...patch } : object)) }) });
        } catch (cause) {
            setError(tvError(cause));
        }
    };
    const renderOutput = (kind: "image" | "video") =>
        void run(kind === "image" ? "正在截取高清定帧" : "正在录制预演，请保持页面可见", async (signal) => {
            const view = renderer.current;
            if (!view) throw new Error("3D 视口尚未就绪。");
            const output = kind === "image" ? await view.snapshot() : await view.record(setTime, signal);
            const name = `${project.title}-${kind === "image" ? `${time.toFixed(2)}秒.png` : `预演.${output.blob.type.includes("mp4") ? "mp4" : "webm"}`}`;
            const media = await uploadTvMedia(output.blob, kind, name, signal);
            signal.throwIfAborted();
            const item: StageOutput = { ...media, kind, width: output.width, height: output.height };
            setState((value) => ({ ...value, outputs: [...value.outputs, item] }));
            setLeftTab("产出");
            setNotice(kind === "image" ? "高清定帧已存入产出。" : "动态预演已存入产出，可下载视频。");
        });
    const askXiaoying = () =>
        void run("小影正在搭建片场", async (signal) => {
            const trimmed = prompt.trim();
            if (!trimmed) throw new Error("请描述想要的场景与镜头运动。");
            setAgentMessages((items) => [...items, { id: crypto.randomUUID(), role: "user", text: trimmed }]);
            try {
                const result = await xiaoying.run({
                    surface: "creation",
                    signal,
                    prompt: `你是 3D 片场导演。根据要求返回一个完整场景 JSON，直接驱动 Three.js。要求：${prompt}\n当前场景：${JSON.stringify(state.scene)}\n只返回严格 JSON，顶层恰好包含 duration(1–30 秒)、ratio(${Object.keys(STAGE_RATIOS).join("/")})、activeCameraId、objects(1–96项)。物体字段为 id(唯一字母数字_-，最长64)、name(1–120字)、kind(${Object.keys(STAGE_OBJECTS).join("/")})、transform:{position:[x,y,z],rotation:[x,y,z],scale:[x,y,z]}、keyframes:[{time,position,rotation,scale}]、color(#rrggbb)、visible(boolean)；camera 必须有 fov(15–100)，其余不得有 fov。position ±100；rotation 是角度 ±360；scale .05–30。activeCameraId 必须指向已有 camera。每轨最多60个关键帧，time在[0,duration]内严格递增。人物朝向正Z，摄像机朝向负Z，可通过Y旋转调整，Y向上。仅使用规定几何物体，不调用媒体生成工具，不返回解释。`,
                });
                signal.throwIfAborted();
                if (result.status !== "completed") throw new Error(result.failureMessage || `小影尚未完成（${result.status}）。`);
                const scene = FilmStageSceneSchema.parse(parseTvAgentJson(result.assistantText || result.summary));
                commit({ ...state, scene });
                setTime(0);
                setSelectedId(scene.activeCameraId);
                setNotice("场景结构已通过校验，并更新到 3D 视口。");
                setAgentMessages((items) => [...items, { id: crypto.randomUUID(), role: "assistant", text: result.assistantText || result.summary || "已更新 3D 片场调度。" }]);
            } catch (cause) {
                if (!signal.aborted) setAgentMessages((items) => [...items, { id: crypto.randomUUID(), role: "assistant", text: cause instanceof Error ? cause.message : String(cause) }]);
                throw cause;
            }
        });
    const send = (output: StageOutput, target: "art" | "tv") => {
        if (output.kind !== "image") return;
        useDesignHandoffStore.getState().send(target, [{ ...output, metadata: { purpose: target === "tv" ? "drama-shot" : "filmstage-frame", filmstageProjectId: project.id } }], "tv");
        navigate(target === "art" ? "/plugins/design/art" : "/plugins/design/tv/drama");
    };
    const saveAsset = (output: StageOutput) =>
        void run("正在保存资产", async (signal) => {
            const blob = await getResourceBlob(output.storageKey, { signal });
            if (!blob) throw new Error("产出资源不可读取。");
            const url = mediaUrl(output);
            const common = {
                title: output.name,
                coverUrl: output.kind === "image" ? url : "",
                source: "design-studio",
                tags: ["设计工作台", "3D片场"],
                status: "draft" as const,
                metadata: { pluginId: "design-studio", subModule: "tv", toolId: "filmstage", projectId: project.id },
            };
            useAssetStore
                .getState()
                .addAsset(
                    output.kind === "image"
                        ? { ...common, kind: "image", data: { dataUrl: url, storageKey: output.storageKey, width: output.width, height: output.height, bytes: blob.size, mimeType: blob.type } }
                        : { ...common, kind: "video", data: { url, storageKey: output.storageKey, width: output.width, height: output.height, bytes: blob.size, mimeType: blob.type, durationMs: state.scene.duration * 1000 } },
                );
            await saveRemoteAssetsNow();
            signal.throwIfAborted();
            setNotice("已保存到资产库。");
        });

    return (
        <section className="tv-tool tv-filmstage">
            <TvProjectHeader
                {...project}
                newLabel="新建片场"
                recentLabel="最近项目"
                beforeSave={
                    <div className="tv-header-undo-group">
                        <button
                            type="button"
                            className="tv-header-icon-btn"
                            aria-label="撤销"
                            title="撤销"
                            disabled={!undo.length || Boolean(busy)}
                            onClick={() => {
                                const previous = undo[undo.length - 1];
                                if (previous) {
                                    setRedo((values) => [...values, state]);
                                    setUndo((values) => values.slice(0, -1));
                                    setState(previous);
                                }
                            }}
                        >
                            <Undo2 size={15} />
                        </button>
                        <button
                            type="button"
                            className="tv-header-icon-btn"
                            aria-label="重做"
                            title="重做"
                            disabled={!redo.length || Boolean(busy)}
                            onClick={() => {
                                const next = redo[redo.length - 1];
                                if (next) {
                                    setUndo((values) => [...values, state]);
                                    setRedo((values) => values.slice(0, -1));
                                    setState(next);
                                }
                            }}
                        >
                            <Redo2 size={15} />
                        </button>
                    </div>
                }
            />
            <TvNotice error={error || webglError} notice={notice} />
            {busy && (
                <div className="tv-inline tv-notice">
                    <span role="status">{busy}</span>
                    <Button onClick={() => job.current?.abort()}>取消操作</Button>
                </div>
            )}
            <div className="tv-filmstage-layout" inert={Boolean(busy) || unavailable}>
                <aside className="tv-stage-left">
                    <nav className="tv-tabs tv-stage-tabs" aria-label="片场素材面板">
                        {["场景", "3D 素材", "产出"].map((tab) => (
                            <button type="button" key={tab} aria-pressed={leftTab === tab} onClick={() => setLeftTab(tab)}>
                                {tab}
                            </button>
                        ))}
                    </nav>
                    <div className="tv-stage-panel-scroll">
                        {leftTab === "场景" && (
                            <>
                                <div className="tv-preset-scenes">
                                    {STAGE_PRESETS.map((name, index) => (
                                        <button
                                            key={name}
                                            type="button"
                                            disabled={Boolean(busy)}
                                            onClick={() => {
                                                commit({ ...state, scene: filmStagePreset(index) });
                                                setTime(0);
                                            }}
                                        >
                                            <Box size={15} className="tv-preset-cube" aria-hidden />
                                            <span>{name}</span>
                                        </button>
                                    ))}
                                </div>
                                <div className="tv-stage-add-row">
                                    <button type="button" className="tv-add-actor-btn" onClick={() => addObject("actor")}>
                                        <Plus size={14} />
                                        <span>添加人物</span>
                                    </button>
                                    <Select<StageObjectKind>
                                        size="small"
                                        className="tv-add-prop-select"
                                        placeholder="场景"
                                        value={undefined}
                                        onChange={(kind) => addObject(kind)}
                                        options={Object.entries(STAGE_OBJECTS)
                                            .filter(([kind]) => kind !== "camera" && kind !== "actor")
                                            .map(([value, label]) => ({ value: value as StageObjectKind, label: `+ ${label}` }))}
                                        classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                    />
                                </div>
                                <div className="tv-scene-tree" role="tree" aria-label="场景大纲">
                                    {state.scene.objects
                                        .filter((object) => object.kind !== "camera")
                                        .map((object) => (
                                            <button type="button" role="treeitem" aria-selected={selectedId === object.id} key={object.id} onClick={() => setSelectedId(object.id)}>
                                                <Box size={13} className="tv-tree-icon" aria-hidden />
                                                <span>{object.name}</span>
                                                <small>{object.visible ? "" : "隐藏"}</small>
                                            </button>
                                        ))}
                                </div>
                                <div className="tv-section-heading tv-camera-heading">
                                    <h3>机位</h3>
                                    <button type="button" className="tv-header-icon-btn" aria-label="添加机位" title="添加机位" onClick={() => addObject("camera")}>
                                        <Plus size={14} />
                                    </button>
                                </div>
                                <div className="tv-scene-tree tv-camera-tree" role="tree" aria-label="机位列表">
                                    {state.scene.objects
                                        .filter((object) => object.kind === "camera")
                                        .map((camera) => (
                                            <button
                                                type="button"
                                                role="treeitem"
                                                aria-selected={selectedId === camera.id || state.scene.activeCameraId === camera.id}
                                                key={camera.id}
                                                onClick={() => {
                                                    setSelectedId(camera.id);
                                                    commit({ ...state, scene: { ...state.scene, activeCameraId: camera.id } });
                                                }}
                                            >
                                                <Camera size={13} className="tv-tree-icon" aria-hidden />
                                                <span>{camera.name}</span>
                                                <small>{state.scene.ratio}</small>
                                            </button>
                                        ))}
                                </div>
                                <div className="tv-bg-section">
                                    <h3>背景</h3>
                                    <label className="tv-bg-check">
                                        <input type="checkbox" checked={state.panorama} onChange={(e) => commit({ ...state, panorama: e.target.checked })} />
                                        <span>全景背景</span>
                                    </label>
                                    <TvMediaImport kinds={["image"]} onImport={(media) => commit({ ...state, background: media.storageKey })} label="选择背景图" />
                                    {state.background && (
                                        <Button size="small" onClick={() => commit({ ...state, background: undefined })}>
                                            移除背景
                                        </Button>
                                    )}
                                </div>
                            </>
                        )}
                        {leftTab === "3D 素材" && (
                            <>
                                <h3>几何素材</h3>
                                <p className="tv-muted">几何素材可通过属性精确调整比例、颜色与朝向。</p>
                                <div className="tv-geometry-grid">
                                    {Object.entries(STAGE_OBJECTS).map(([kind, label]) => (
                                        <Button key={kind} onClick={() => addObject(kind as StageObjectKind)}>
                                            {label}
                                        </Button>
                                    ))}
                                </div>
                            </>
                        )}
                        {leftTab === "产出" && (
                            <>
                                <h3>定帧与动态预演</h3>
                                {!state.outputs.length && <p className="tv-empty-copy">从当前机位截取定帧，或沿时间轴导出动态预演。</p>}
                                {state.outputs.map((output, index) => (
                                    <article className="tv-stage-output" key={`${output.storageKey}-${index}`}>
                                        {output.kind === "image" ? <img src={mediaUrl(output)} alt={output.name} /> : <video src={mediaUrl(output)} controls playsInline />}
                                        <strong>{output.name}</strong>
                                        <div className="tv-inline">
                                            <Button size="small" onClick={() => void downloadBrowserMedia({ storageKey: output.storageKey, fileName: output.name }).catch((cause) => setError(tvError(cause)))}>
                                                下载
                                            </Button>
                                            <Button size="small" disabled={Boolean(busy)} onClick={() => saveAsset(output)}>
                                                存资产库
                                            </Button>
                                        </div>
                                        {output.kind === "image" && (
                                            <div className="tv-inline">
                                                <Button size="small" onClick={() => send(output, "art")}>
                                                    发往画板
                                                </Button>
                                                <Button size="small" onClick={() => send(output, "tv")}>
                                                    发往短剧镜头
                                                </Button>
                                            </div>
                                        )}
                                        <Button size="small" danger onClick={() => setState((value) => ({ ...value, outputs: value.outputs.filter((_, at) => at !== index) }))}>
                                            从工程移除
                                        </Button>
                                    </article>
                                ))}
                            </>
                        )}
                    </div>
                </aside>
                <main className="tv-stage-center">
                    <div className="tv-stage-toolbar tv-stage-view-toolbar">
                        <div className="tv-tabs tv-view-pills">
                            <button type="button" aria-pressed={!cameraView} onClick={() => setCameraView(false)}>
                                场景视图
                            </button>
                            <button type="button" aria-pressed={cameraView} onClick={() => setCameraView(true)}>
                                机位视图
                            </button>
                        </div>
                        <div className="tv-spacer" />
                        <div className="tv-gizmo-tools">
                            <button type="button" className="tv-gizmo-btn" aria-label="移动" title="移动" aria-pressed={tool === "translate"} onClick={() => setTool("translate")}>
                                <Move size={14} />
                            </button>
                            <button type="button" className="tv-gizmo-btn" aria-label="旋转" title="旋转" aria-pressed={tool === "rotate"} onClick={() => setTool("rotate")}>
                                <RotateCw size={14} />
                            </button>
                            <button type="button" className="tv-gizmo-btn" aria-label="重置视角" title="重置视角" onClick={() => renderer.current?.reset()}>
                                <Maximize2 size={14} />
                            </button>
                        </div>
                    </div>
                    <div className="tv-stage-viewport" ref={host}>
                        {webglError && <p role="alert">{webglError}</p>}
                    </div>
                    <div className="tv-stage-toolbar tv-stage-output-toolbar">
                        <Select
                            aria-label="画幅"
                            value={state.scene.ratio}
                            onChange={(ratio) => commit({ ...state, scene: { ...state.scene, ratio } })}
                            options={Object.keys(STAGE_RATIOS).map((value) => ({ value, label: value }))}
                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                        />
                        <Button className="tv-capture-btn" icon={<Camera size={14} />} disabled={Boolean(busy) || Boolean(webglError)} onClick={() => renderOutput("image")}>
                            截取定帧
                        </Button>
                        <Button type="primary" className="tv-export-white-cta" icon={<Film size={14} />} disabled={Boolean(busy) || Boolean(webglError)} onClick={() => renderOutput("video")}>
                            导出预演
                        </Button>
                    </div>
                    <section className="tv-stage-timeline" aria-label="关键帧时间轴">
                        <header className="tv-timeline-bar">
                            <button
                                type="button"
                                className="tv-timeline-play-btn"
                                aria-label={playing ? "暂停" : "播放"}
                                onClick={() => {
                                    if (time >= state.scene.duration) setTime(0);
                                    setPlaying(!playing);
                                }}
                                disabled={Boolean(busy)}
                            >
                                {playing ? <Pause size={14} /> : <Play size={14} />}
                            </button>
                            <label className="tv-autokey-check">
                                <input type="checkbox" aria-label="自动关键帧" checked={autoKey} onChange={(e) => setAutoKey(e.target.checked)} />
                                <span>◇ 自动关键帧</span>
                            </label>
                            <output>
                                {time.toFixed(2)} 秒 / {state.scene.duration.toFixed(2)} 秒
                            </output>
                            <input
                                className="tv-timeline-scrubber"
                                aria-label="时间轴播放位置"
                                type="range"
                                min={0}
                                max={state.scene.duration}
                                step={0.01}
                                value={time}
                                onChange={(event) => {
                                    setPlaying(false);
                                    setTime(Number(event.target.value));
                                }}
                            />
                            <Button
                                size="small"
                                className="tv-add-key-btn"
                                disabled={!selected || Boolean(busy)}
                                onClick={() => {
                                    if (selected && currentTransform) {
                                        try {
                                            patchObject({ keyframes: writeStageKeyframe(selected, time, currentTransform).keyframes });
                                        } catch (cause) {
                                            setError(tvError(cause));
                                        }
                                    }
                                }}
                            >
                                + 关键帧
                            </Button>
                        </header>
                        <div className="tv-timeline-tracks">
                            {state.scene.objects.map((object) => (
                                <div className={`tv-timeline-track${object.id === selectedId ? " is-selected" : ""}`} key={object.id}>
                                    <button type="button" onClick={() => setSelectedId(object.id)}>
                                        {object.name}
                                    </button>
                                    <div
                                        className="tv-timeline-track-line"
                                        onDragOver={(event) => event.preventDefault()}
                                        onDrop={(event) => {
                                            event.preventDefault();
                                            if (!dragKey || dragKey.id !== object.id) return;
                                            const rect = event.currentTarget.getBoundingClientRect();
                                            const nextTime = Math.round(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * state.scene.duration * 100) / 100;
                                            const key = object.keyframes.find((key) => key.time === dragKey.time);
                                            if (key) {
                                                const base = { ...object, keyframes: object.keyframes.filter((key) => key.time !== dragKey.time) };
                                                commit({ ...state, scene: { ...state.scene, objects: state.scene.objects.map((entry) => (entry.id === object.id ? writeStageKeyframe(base, nextTime, key) : entry)) } });
                                            }
                                            setDragKey(undefined);
                                        }}
                                    >
                                        {object.keyframes.map((key) => (
                                            <button
                                                type="button"
                                                draggable
                                                disabled={Boolean(busy)}
                                                className="tv-keyframe"
                                                style={{ left: `${(key.time / state.scene.duration) * 100}%` }}
                                                aria-label={`${object.name} ${key.time.toFixed(2)}秒关键帧；右键删除`}
                                                title={`${key.time.toFixed(2)} 秒；右键删除`}
                                                key={key.time}
                                                onDragStart={() => setDragKey({ id: object.id, time: key.time })}
                                                onClick={() => {
                                                    setSelectedId(object.id);
                                                    setTime(key.time);
                                                    setPlaying(false);
                                                }}
                                                onContextMenu={(event) => {
                                                    event.preventDefault();
                                                    commit({
                                                        ...state,
                                                        scene: { ...state.scene, objects: state.scene.objects.map((entry) => (entry.id === object.id ? { ...entry, keyframes: entry.keyframes.filter((entry) => entry.time !== key.time) } : entry)) },
                                                    });
                                                }}
                                            >
                                                ◆
                                            </button>
                                        ))}
                                        <span className="tv-playhead" style={{ left: `${(time / state.scene.duration) * 100}%` }} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>
                </main>
                <aside className="tv-stage-right">
                    <nav className="tv-tabs tv-stage-tabs" aria-label="片场设置">
                        {["小影 Agent", "属性"].map((tab) => (
                            <button type="button" key={tab} aria-pressed={rightTab === tab} onClick={() => setRightTab(tab)}>
                                {tab}
                            </button>
                        ))}
                    </nav>
                    {rightTab === "小影 Agent" ? (
                        <div className="tv-agent-dock-panel">
                            <header className="tv-agent-subhead">
                                <Sparkles size={15} aria-hidden />
                                <strong>小影 Agent</strong>
                            </header>
                            <div className="tv-agent-stream">
                                {agentMessages.length > 0 ? (
                                    agentMessages.map((message) => (
                                        <div
                                            key={message.id}
                                            className={`tv-agent-msg tv-agent-msg-${message.role}`}
                                            style={{
                                                alignSelf: message.role === "user" ? "flex-end" : "flex-start",
                                                maxWidth: "85%",
                                                margin: "4px 0",
                                                padding: "8px 12px",
                                                borderRadius: 12,
                                                background: message.role === "user" ? "#2563eb" : "#1d1f26",
                                                color: "#f3f4f6",
                                                fontSize: 13,
                                                lineHeight: 1.5,
                                                whiteSpace: "pre-wrap",
                                                wordBreak: "break-word",
                                            }}
                                        >
                                            {message.text}
                                        </div>
                                    ))
                                ) : (
                                    <p className="tv-agent-guide">描述场景、人物、动作和镜头怎么动...</p>
                                )}
                            </div>
                            <div className="tv-agent-composer-wrap">
                                <div className="tv-agent-composer">
                                    <textarea aria-label="片场搭景要求" rows={4} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="描述场景、人物、动作和镜头怎么动..." />
                                    <div className="tv-agent-composer-foot">
                                        <div className="tv-agent-composer-icons">
                                            <button type="button" className="tv-header-icon-btn" title="添加人物" aria-label="快速添加人物" onClick={() => addObject("actor")}>
                                                <Upload size={14} />
                                            </button>
                                            <button type="button" className="tv-header-icon-btn" title="截取当前定帧" aria-label="截取当前定帧" onClick={() => renderOutput("image")}>
                                                <ImagePlus size={14} />
                                            </button>
                                        </div>
                                        <button type="button" className="tv-agent-submit-btn" disabled={!prompt.trim() || Boolean(busy)} onClick={askXiaoying}>
                                            <Sparkles size={13} />
                                            <span>让 Agent 搭景</span>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="tv-stage-panel-scroll">
                            <TvField label="时间轴长度 (秒)">
                                <InputNumber
                                    min={1}
                                    max={30}
                                    value={state.scene.duration}
                                    disabled={Boolean(busy)}
                                    onChange={(duration) => {
                                        if (duration !== null) {
                                            if (state.scene.objects.some((object) => object.keyframes.some((key) => key.time > duration))) {
                                                setError("时间轴末端之后还有关键帧，请先移动或删除这些关键帧。");
                                                return;
                                            }
                                            commit({ ...state, scene: { ...state.scene, duration } });
                                            setTime(Math.min(time, duration));
                                        }
                                    }}
                                />
                            </TvField>
                            {selected && currentTransform ? (
                                <>
                                    <TvField label="对象名称">
                                        <input value={selected.name} maxLength={120} onChange={(event) => patchObject({ name: event.target.value })} />
                                    </TvField>
                                    <div className="tv-inline">
                                        <Switch size="small" checked={selected.visible} onChange={(visible) => patchObject({ visible })} />
                                        <span>显示对象</span>
                                        <input aria-label="对象颜色" type="color" value={selected.color} onChange={(event) => patchObject({ color: event.target.value })} />
                                    </div>
                                    {(Object.keys(propertyNames) as Array<keyof StageTransform>).map((field) => (
                                        <TvField key={field} label={propertyNames[field]}>
                                            <div className="tv-vector-input">
                                                {["X", "Y", "Z"].map((label, index) => (
                                                    <label key={label}>
                                                        <span>{label}</span>
                                                        <InputNumber
                                                            size="small"
                                                            value={currentTransform[field][index]}
                                                            min={field === "scale" ? 0.05 : field === "position" ? -100 : -360}
                                                            max={field === "scale" ? 30 : field === "position" ? 100 : 360}
                                                            step={field === "rotation" ? 1 : 0.1}
                                                            onChange={(value) => {
                                                                if (value === null) return;
                                                                const vector = [...currentTransform[field]] as StageVector;
                                                                vector[index] = value;
                                                                try {
                                                                    editObject(selected.id, { ...currentTransform, [field]: vector });
                                                                } catch (cause) {
                                                                    setError(tvError(cause));
                                                                }
                                                            }}
                                                        />
                                                    </label>
                                                ))}
                                            </div>
                                        </TvField>
                                    ))}
                                    {selected.kind === "camera" && (
                                        <TvField label="FOV (°)">
                                            <InputNumber min={15} max={100} value={selected.fov} onChange={(fov) => fov !== null && patchObject({ fov })} />
                                        </TvField>
                                    )}
                                    <h4>关键帧</h4>
                                    {selected.keyframes.length === 0 && <p className="tv-muted">打开自动关键帧或点击添加关键帧。</p>}
                                    {selected.keyframes.map((key) => (
                                        <div className="tv-inline" key={key.time}>
                                            <button
                                                type="button"
                                                className="tv-link-button"
                                                onClick={() => {
                                                    setTime(key.time);
                                                    setPlaying(false);
                                                }}
                                            >
                                                {key.time.toFixed(2)} 秒
                                            </button>
                                            <div className="tv-spacer" />
                                            <Button size="small" onClick={() => patchObject({ keyframes: selected.keyframes.filter((entry) => entry.time !== key.time) })}>
                                                删除
                                            </Button>
                                        </div>
                                    ))}
                                    <Button
                                        danger
                                        disabled={selected.kind === "camera" && state.scene.objects.filter((object) => object.kind === "camera").length < 2}
                                        onClick={() => {
                                            const objects = state.scene.objects.filter((object) => object.id !== selected.id);
                                            const activeCameraId = state.scene.activeCameraId === selected.id ? objects.find((object) => object.kind === "camera")!.id : state.scene.activeCameraId;
                                            commit({ ...state, scene: { ...state.scene, objects, activeCameraId } });
                                        }}
                                    >
                                        删除对象
                                    </Button>
                                </>
                            ) : (
                                <p>在场景大纲中选择对象。</p>
                            )}
                        </div>
                    )}
                </aside>
            </div>
        </section>
    );
}
