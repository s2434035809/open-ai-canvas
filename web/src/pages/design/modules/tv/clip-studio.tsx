import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, InputNumber, Select, Switch } from "antd";
import { Film, Play, Plus, Sparkles, Upload } from "lucide-react";
import { useDesignProject } from "../../shared/use-design-project";
import { useDesignXiaoying } from "../../shared/use-design-xiaoying";
import { downloadTvBlob, exportTvZip, extractTvFrames, mediaUrl, recordTvRange, tvAttachments, tvError } from "./tv-media";
import { emptyClipProject, formatTvTime, parseHighlights, parseSubtitles, parseTvAgentJson, subtitleSrt, validateClipProject, type ClipRange, type TvMedia } from "./tv-model";
import { TvField, TvMediaImport, TvNotice, TvProjectHeader } from "./tv-ui";

const clipKeys = (value: ReturnType<typeof emptyClipProject>) => (value.source ? [value.source.storageKey] : []);
const clipHref = (id: string) => `/plugins/design/tv/clip${id ? `/${id}` : ""}`;

export function ClipStudio({ projectId }: { projectId?: string }) {
    const project = useDesignProject({ subModule: "tv-clip", projectId, title: "未命名剪辑", createState: emptyClipProject, parseState: validateClipProject, storageKeys: clipKeys, projectHref: clipHref });
    const { state } = project;
    const currentProject = useRef(project);
    currentProject.current = project;
    const unavailable = project.loading || Boolean(project.loadError);
    const canEdit = () => currentProject.current.sessionKey === project.sessionKey && !currentProject.current.loading && !currentProject.current.loadError;
    const setState: typeof project.setState = (next) => {
        if (canEdit()) project.setState(next);
    };
    const xiaoying = useDesignXiaoying();
    const video = useRef<HTMLVideoElement>(null);
    const subtitleFile = useRef<HTMLInputElement>(null);
    const job = useRef<AbortController | null>(null);
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [duration, setDuration] = useState(0);
    const [time, setTime] = useState(0);
    const [previewId, setPreviewId] = useState("");
    const [loop, setLoop] = useState(true);
    useEffect(() => {
        setBusy("");
        setError("");
        setNotice("");
        setDuration(0);
        setTime(0);
        setPreviewId("");
        return () => {
            job.current?.abort();
            job.current = null;
            video.current?.pause();
        };
    }, [project.sessionKey]);
    useEffect(() => {
        setDuration(0);
        setTime(0);
        setPreviewId("");
    }, [state.source?.storageKey]);

    const run = async (label: string, action: (signal: AbortSignal) => Promise<void>) => {
        if (!canEdit()) {
            setError(project.loadError || "正在打开工程，请稍后再操作。");
            return;
        }
        if (job.current) return;
        const controller = new AbortController();
        job.current = controller;
        setBusy(label);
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
    const setSource = (source: TvMedia) => {
        setState((value) => ({ ...value, source, cues: [], highlights: [] }));
    };
    const updateRange = (id: string, patch: Partial<ClipRange>) => setState((value) => ({ ...value, highlights: value.highlights.map((item) => (item.id === id ? { ...item, ...patch } : item)) }));
    const validateRanges = () => {
        const selected = state.highlights.filter((item) => item.selected);
        if (!selected.length) throw new Error("请先勾选要导出的片段。");
        for (const item of selected) parseHighlights([{ title: item.title || "未命名片段", startSec: item.startSec, endSec: item.endSec, reason: item.reason || "手动片段", socialCopy: item.socialCopy || "手动片段" }], duration);
        return selected;
    };
    const findHighlights = () =>
        void run("小影正在寻找精彩片段", async (signal) => {
            if (!state.source || !duration) throw new Error("请先导入可播放的视频。");
            const { frames } = await extractTvFrames(state.source, 8, signal);
            const result = await xiaoying.run({
                surface: "creation",
                signal,
                attachments: tvAttachments(frames),
                prompt: `你是短视频剪辑师。根据字幕和按顺序提供的均匀关键帧寻找精彩片段。视频总长 ${duration} 秒，帧时刻 ${frames.map((frame) => frame.at.toFixed(2)).join(",")} 秒。剪辑目标：${state.goal || "完整表达冲突、转折与结局"}。文案语言：${state.language}。共 ${state.count} 个片段，目标总长约 ${state.seconds} 秒。字幕：\n${subtitleSrt(state.cues) || "未提供字幕，只依据画面，不编造对白"}\n仅返回严格 JSON 数组，最多 ${state.count} 条；每条恰好包含 {"title":"标题","startSec":0,"endSec":5,"reason":"选取原因","socialCopy":"发布文案"}。所有起止时间须在 [0,${duration}] 内，结束大于开始。不要调用任何生成工具，不要返回 Markdown 说明。`,
            });
            signal.throwIfAborted();
            if (result.status !== "completed") throw new Error(result.failureMessage || `小影尚未完成（${result.status}）。`);
            const highlights = parseHighlights(parseTvAgentJson(result.assistantText || result.summary), duration, state.count);
            setState((value) => ({ ...value, highlights: highlights.map((item) => ({ ...item, id: crypto.randomUUID(), selected: true })) }));
            setNotice(`已找到 ${highlights.length} 个精彩片段，请审阅起止时间与文案。`);
        });

    const preview = async (item: ClipRange) => {
        const player = video.current;
        if (!player || busy) return;
        if (item.startSec < 0 || item.endSec <= item.startSec || item.endSec > duration) {
            setError("请将片段起止时间调整到视频范围内。");
            return;
        }
        setError("");
        setPreviewId(item.id);
        player.currentTime = item.startSec;
        try {
            await player.play();
        } catch (cause) {
            setError(tvError(cause));
        }
    };
    const current = state.highlights.find((item) => item.id === previewId);
    const selected = state.highlights.filter((item) => item.selected);
    return (
        <section className="tv-tool tv-clip">
            <TvProjectHeader {...project} />
            <TvNotice error={error} notice={notice} />
            <div className="tv-two-columns" inert={unavailable}>
                <main className="tv-main-scroll">
                    <div className="tv-section-heading">
                        <div>
                            <h2>智能剪辑</h2>
                            <p>从时间轴中找到值得保留的内容。</p>
                        </div>
                        <TvMediaImport kinds={["video"]} label="上传视频" disabled={Boolean(busy)} onImport={setSource} />
                    </div>
                    <div className="tv-player tv-clip-player">
                        {state.source ? (
                            <>
                                <video
                                    ref={video}
                                    controls
                                    playsInline
                                    src={mediaUrl(state.source)}
                                    onLoadedMetadata={(event) => {
                                        const value = event.currentTarget.duration;
                                        if (Number.isFinite(value) && value > 0) setDuration(value);
                                        else setError("视频时长无法读取。");
                                    }}
                                    onError={() => setError("视频无法播放。请检查资源与浏览器支持的编码格式。")}
                                    onTimeUpdate={(event) => {
                                        const player = event.currentTarget;
                                        setTime(player.currentTime);
                                        if (!busy && current && player.currentTime >= current.endSec) {
                                            if (loop) {
                                                player.currentTime = current.startSec;
                                                void player.play().catch((cause) => setError(tvError(cause)));
                                            } else {
                                                player.pause();
                                                setPreviewId("");
                                            }
                                        }
                                    }}
                                />
                                <div className="tv-subtitle-overlay" aria-live="off">
                                    {state.cues
                                        .filter((cue) => cue.startSec <= time && cue.endSec > time)
                                        .map((cue) => cue.text)
                                        .join("\n")}
                                </div>
                            </>
                        ) : (
                            <div className="tv-media-empty">
                                <Film size={38} />
                                <h3>选择需要剪辑的视频</h3>
                                <p>导入字幕后，小影可以结合对白与关键帧寻找高光。</p>
                            </div>
                        )}
                    </div>
                    <div className="tv-inline tv-player-meta">
                        <span>{state.source?.name || "未选择视频"}</span>
                        <span>
                            {formatTvTime(time)} / {formatTvTime(duration)}
                        </span>
                        <div className="tv-spacer" />
                        <Switch aria-label="区间循环" checked={loop} onChange={setLoop} size="small" />
                        <span>区间循环</span>
                        <Button
                            size="small"
                            onClick={() => {
                                setPreviewId("");
                                video.current?.pause();
                            }}
                        >
                            停止预览
                        </Button>
                    </div>
                    <div className="tv-inline">
                        <Button icon={<Upload size={14} />} onClick={() => subtitleFile.current?.click()} disabled={Boolean(busy)}>
                            导入 .srt / .vtt 字幕
                        </Button>
                        <span className="tv-muted">{state.cues.length ? `${state.cues.length} 条字幕` : "可按字幕或画面分析"}</span>
                    </div>
                    <input
                        hidden
                        ref={subtitleFile}
                        type="file"
                        accept=".srt,.vtt"
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (file)
                                void run("正在读取字幕", async () => {
                                    const cues = parseSubtitles(await file.text(), file.name.toLowerCase().endsWith(".vtt") ? "vtt" : "srt");
                                    if (duration && cues.some((cue) => cue.endSec > duration + 0.1)) throw new Error("字幕超出当前视频时长，请确认字幕与视频一致。");
                                    setState((value) => ({ ...value, cues }));
                                    setNotice(`已读取 ${cues.length} 条字幕。`);
                                });
                        }}
                    />
                    <div className="tv-section-heading">
                        <h3>
                            片段审阅 <span className="tv-muted">{state.highlights.length}</span>
                        </h3>
                        <span className="tv-muted">
                            已选 {selected.length} 段 · {selected.reduce((sum, item) => sum + item.endSec - item.startSec, 0).toFixed(1)} 秒
                        </span>
                    </div>
                    {!state.highlights.length ? (
                        <p className="tv-empty-copy">让小影寻找精彩片段，或手动添加起止时间。</p>
                    ) : (
                        <div className="tv-clip-ranges">
                            {state.highlights.map((item, index) => (
                                <article key={item.id} className={`tv-range-card${previewId === item.id ? " is-selected" : ""}`}>
                                    <div className="tv-inline">
                                        <Checkbox checked={item.selected} onChange={(event) => updateRange(item.id, { selected: event.target.checked })} aria-label={`选择片段 ${index + 1}`} />
                                        <input aria-label={`片段 ${index + 1} 标题`} value={item.title} onChange={(event) => updateRange(item.id, { title: event.target.value })} />
                                        <Button size="small" icon={<Play size={13} />} disabled={Boolean(busy)} onClick={() => void preview(item)}>
                                            预览
                                        </Button>
                                        <Button
                                            size="small"
                                            danger
                                            disabled={Boolean(busy)}
                                            onClick={() => {
                                                setState((value) => ({ ...value, highlights: value.highlights.filter((range) => range.id !== item.id) }));
                                            }}
                                        >
                                            删除
                                        </Button>
                                    </div>
                                    <div className="tv-range-times">
                                        <TvField label="开始 (秒)">
                                            <InputNumber min={0} max={Math.max(0, item.endSec - 0.01)} step={0.1} value={item.startSec} onChange={(value) => value !== null && updateRange(item.id, { startSec: value })} />
                                        </TvField>
                                        <TvField label="结束 (秒)">
                                            <InputNumber min={item.startSec + 0.01} max={duration || undefined} step={0.1} value={item.endSec} onChange={(value) => value !== null && updateRange(item.id, { endSec: value })} />
                                        </TvField>
                                        <p>{item.reason || "手动添加"}</p>
                                    </div>
                                    <textarea aria-label={`片段 ${index + 1} 发布文案`} rows={2} value={item.socialCopy} placeholder="发布文案" onChange={(event) => updateRange(item.id, { socialCopy: event.target.value })} />
                                    <Button
                                        size="small"
                                        disabled={Boolean(busy)}
                                        onClick={() =>
                                            void run("正在录制区间，请保持页面可见", async (signal) => {
                                                if (!video.current) throw new Error("播放器没有就绪。");
                                                setPreviewId("");
                                                const blob = await recordTvRange(video.current, item.startSec, item.endSec, signal);
                                                downloadTvBlob(blob, `${item.title || `片段${index + 1}`}.${blob.type.includes("mp4") ? "mp4" : "webm"}`);
                                                setNotice("录制文件已导出。浏览器录制会按区间实时播放。");
                                            })
                                        }
                                    >
                                        录出此片段
                                    </Button>
                                </article>
                            ))}
                        </div>
                    )}
                    {state.cues.length > 0 && (
                        <details className="tv-subtitle-list">
                            <summary>检查字幕时间轴</summary>
                            {state.cues.map((cue, index) => (
                                <div key={index}>
                                    <time>
                                        {formatTvTime(cue.startSec)}–{formatTvTime(cue.endSec)}
                                    </time>
                                    <span>{cue.text}</span>
                                </div>
                            ))}
                        </details>
                    )}
                </main>
                <aside className="tv-control-panel">
                    <h3>剪辑参数</h3>
                    <TvField label="剪辑目标">
                        <textarea rows={4} value={state.goal} placeholder="例如：提取有悬念、情绪转折明显的片段" onChange={(event) => setState((value) => ({ ...value, goal: event.target.value }))} />
                    </TvField>
                    <TvField label="文案语言">
                        <Select
                            value={state.language}
                            options={["中文", "English", "日本語", "한국어"].map((value) => ({ value, label: value }))}
                            onChange={(language) => setState((value) => ({ ...value, language }))}
                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                        />
                    </TvField>
                    <TvField label="目标时长 (秒)">
                        <InputNumber min={1} max={3600} value={state.seconds} onChange={(seconds) => seconds !== null && setState((value) => ({ ...value, seconds }))} />
                    </TvField>
                    <TvField label="精彩片段数量">
                        <InputNumber min={1} max={10} value={state.count} onChange={(count) => count !== null && setState((value) => ({ ...value, count }))} />
                    </TvField>
                    <Button
                        icon={<Plus size={14} />}
                        disabled={!duration || Boolean(busy)}
                        onClick={() =>
                            setState((value) => ({
                                ...value,
                                highlights: [
                                    ...value.highlights,
                                    {
                                        id: crypto.randomUUID(),
                                        title: `片段 ${value.highlights.length + 1}`,
                                        startSec: Math.min(time, Math.max(0, duration - 1)),
                                        endSec: Math.min(duration, time + Math.min(value.seconds, duration)),
                                        reason: "手动添加",
                                        socialCopy: "",
                                        selected: true,
                                    },
                                ],
                            }))
                        }
                    >
                        手动添加片段
                    </Button>
                    <Button type="primary" icon={<Sparkles size={15} />} loading={Boolean(busy) && busy.includes("小影")} disabled={!duration || Boolean(busy)} onClick={findHighlights}>
                        寻找精彩片段
                    </Button>
                    <div className="tv-panel-divider" />
                    <h3>成片与导出</h3>
                    <p className="tv-muted">工程包含原视频资源引用、片段时间轴、分段字幕和发布文案，可继续在剪辑软件中制作。</p>
                    <Button
                        disabled={!selected.length || Boolean(busy)}
                        onClick={() => {
                            try {
                                const ranges = validateRanges();
                                const files: Record<string, string> = { "剪辑工程.json": JSON.stringify({ version: 1, title: project.title, ...state, highlights: ranges }, null, 2) };
                                ranges.forEach((item, index) => {
                                    const name = `${String(index + 1).padStart(2, "0")}-${item.title.replace(/[\\/:*?"<>|]/g, "_") || "片段"}`;
                                    files[`${name}.srt`] = subtitleSrt(state.cues, item.startSec, item.endSec);
                                    files[`${name}.txt`] = `${item.reason}\n\n${item.socialCopy}`;
                                });
                                exportTvZip(files, `${project.title}.zip`);
                                setError("");
                                setNotice("剪辑工程包已导出。");
                            } catch (cause) {
                                setError(tvError(cause));
                            }
                        }}
                    >
                        导出剪辑工程包
                    </Button>
                    {busy && (
                        <>
                            <p role="status" className="tv-muted">
                                {busy}
                            </p>
                            <Button onClick={() => job.current?.abort()}>取消操作</Button>
                        </>
                    )}
                </aside>
            </div>
        </section>
    );
}
