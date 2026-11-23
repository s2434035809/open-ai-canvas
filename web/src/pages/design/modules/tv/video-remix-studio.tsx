import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Select, Switch } from "antd";
import { ArrowLeft, ArrowRight, Film, Sparkles } from "lucide-react";
import { downloadBrowserMedia } from "@/services/browser-download";
import { useDesignProject } from "../../shared/use-design-project";
import { useDesignGeneration } from "../../shared/use-design-generation";
import { useDesignXiaoying } from "../../shared/use-design-xiaoying";
import { exportTvMediaPackage, extractTvFrames, mediaUrl, tvAttachments, tvError, tvGenerationMedia, tvImageReferences } from "./tv-media";
import { emptyRemixProject, formatTvTime, parseRemixShots, parseTvAgentJson, REMIX_STEPS, validateRemixProject, type RemixProject, type RemixShot, type TvMedia } from "./tv-model";
import { TvField, TvMediaImport, TvModelPicker, TvNotice, TvProjectHeader, TvRatio, TvSteps } from "./tv-ui";

const remixKeys = (value: RemixProject) => [
    ...(value.source ? [value.source.storageKey] : []),
    ...value.frames.map((item) => item.storageKey),
    ...value.replacements.map((item) => item.storageKey),
    ...value.shots.flatMap((shot) => [shot.image?.storageKey, shot.video?.storageKey].filter((key): key is string => Boolean(key))),
];
const remixHref = (id: string) => `/plugins/design/tv/video-remix${id ? `/${id}` : ""}`;

export function VideoRemixStudio({ projectId }: { projectId?: string }) {
    const project = useDesignProject({ subModule: "tv-remix", projectId, title: "未命名复刻", createState: emptyRemixProject, parseState: validateRemixProject, storageKeys: remixKeys, projectHref: remixHref });
    const { state } = project;
    const currentProject = useRef(project);
    currentProject.current = project;
    const unavailable = project.loading || Boolean(project.loadError);
    const canEdit = () => currentProject.current.sessionKey === project.sessionKey && !currentProject.current.loading && !currentProject.current.loadError;
    const setState: typeof project.setState = (next) => {
        if (canEdit()) project.setState(next);
    };
    const generation = useDesignGeneration("tv", { projectId: project.id, toolId: "video-remix" });
    const xiaoying = useDesignXiaoying();
    const [step, setStep] = useState(0);
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [duration, setDuration] = useState(0);
    const [ratio, setRatio] = useState("16:9");
    const [imageModel, setImageModel] = useState("");
    const [videoModel, setVideoModel] = useState("");
    const [confirmed, setConfirmed] = useState<number[]>([]);
    const [candidate, setCandidate] = useState<{ index: number; media: TvMedia }>();
    const [playIndex, setPlayIndex] = useState(0);
    const [linked, setLinked] = useState(true);
    const referencePlayer = useRef<HTMLVideoElement>(null);
    const outputPlayer = useRef<HTMLVideoElement>(null);
    const job = useRef<AbortController | null>(null);
    useEffect(() => {
        setStep(0);
        setBusy("");
        setError("");
        setNotice("");
        setDuration(0);
        setConfirmed([]);
        setCandidate(undefined);
        setPlayIndex(0);
        return () => {
            job.current?.abort();
            job.current = null;
        };
    }, [project.sessionKey]);
    useEffect(() => {
        setDuration(0);
        setConfirmed([]);
        setCandidate(undefined);
        setPlayIndex(0);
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
    const updateShot = (index: number, patch: Partial<RemixShot>) => {
        setConfirmed((items) => items.filter((value) => value !== index));
        setState((value) => ({ ...value, shots: value.shots.map((shot, at) => (at === index ? { ...shot, ...patch } : shot)) }));
    };
    const analyze = () =>
        void run("抽帧并交给小影拉片", async (signal) => {
            if (!state.source) throw new Error("请先导入参考视频。");
            const extracted = await extractTvFrames(state.source, 8, signal);
            signal.throwIfAborted();
            setState((value) => ({ ...value, frames: extracted.frames }));
            const result = await xiaoying.run({
                surface: "creation",
                signal,
                attachments: tvAttachments(extracted.frames),
                prompt: `你是电影拉片分析师。8 张图是同一视频按时间均匀抽取的参考帧。总时长 ${extracted.duration} 秒；帧时刻依次为 ${extracted.frames.map((frame) => frame.at.toFixed(2)).join(",")} 秒。依据可见内容拆出可用于复刻的镜头表。不要猜测听不到的台词，未知对白填空。只返回严格 JSON 数组，每条恰好为 {"startSec":0,"endSec":3,"shotSize":"景别","camera":"运镜","action":"画面动作","dialogue":"台词或空串","prompt":"可用于复刻的完整画面提示词"}。时间须在视频范围内、正序、不得重叠；最多 128 镜。不要调用媒体生成工具，不要返回说明。`,
            });
            signal.throwIfAborted();
            if (result.status !== "completed") throw new Error(result.failureMessage || `小影尚未完成（${result.status}）。`);
            const shots = parseRemixShots(parseTvAgentJson(result.assistantText || result.summary), extracted.duration);
            setState((value) => ({ ...value, frames: extracted.frames, shots }));
            setDuration(extracted.duration);
            setStep(1);
            setConfirmed([]);
            setNotice(`已分析 ${shots.length} 个镜头，请配置替换内容。`);
        });
    const generate = (index: number, kind: "image" | "video") =>
        void run(`正在生成镜头 ${index + 1} ${kind === "image" ? "图片" : "视频"}`, async (signal) => {
            const shot = state.shots[index]!;
            if (!confirmed.includes(index)) throw new Error("请先确认该镜头提示词。");
            const model = kind === "image" ? imageModel || generation.models.image[0] : videoModel || generation.models.video[0];
            if (!model) throw new Error(`后台尚未配置可用的${kind === "image" ? "图像" : "视频"}模型。`);
            const frame = state.frames.find((frame) => frame.at >= shot.startSec && frame.at <= shot.endSec) ?? state.frames[0];
            const references = [shot.image, ...state.replacements, frame].filter((item): item is TvMedia => Boolean(item));
            const result = await generation.run({
                mode: kind,
                model,
                signal,
                prompt: `${shot.prompt}\n动作：${shot.action}\n运镜：${shot.camera}\n${shot.dialogue ? `对白：${shot.dialogue}\n` : ""}替换要求：${state.rewrite || "保持原镜头叙事结构"}\n画面风格：${state.style || "依据参考素材"}。参考图中的新角色或商品替换原片主体。`,
                referenceImages: tvImageReferences(references),
                configOverrides: { size: ratio, ...(kind === "video" ? { videoSeconds: String(Math.max(1, Math.round(shot.endSec - shot.startSec))) } : {}) },
                metadata: { remixShotIndex: index },
            });
            const media = await tvGenerationMedia(result, kind, `镜头${index + 1}.${kind === "image" ? "png" : "mp4"}`, signal);
            signal.throwIfAborted();
            setCandidate({ index, media });
            setNotice("生成结果已返回，请预览并采用。");
        });
    const adopted = state.shots.filter((shot) => shot.video);
    const playing = state.shots[playIndex];
    return (
        <section className="tv-tool tv-remix">
            <TvProjectHeader {...project} />
            <TvSteps steps={REMIX_STEPS} current={step} onChange={setStep} />
            <TvNotice error={error} notice={notice} />
            <div className="tv-two-columns" inert={unavailable}>
                <main className="tv-main-scroll">
                    <div className="tv-section-heading">
                        <div>
                            <h2>{REMIX_STEPS[step]}</h2>
                            <p>{step === 0 ? "从参考片中保留叙事、节奏与运镜。" : step === 1 ? "定义新的角色、商品与视觉风格。" : step === 2 ? "逐镜审阅提示词，再提交系统模型生成。" : "检查参考与新片，导出已采用素材。"}</p>
                        </div>
                    </div>
                    {step === 0 && (
                        <>
                            <TvMediaImport kinds={["video"]} label="上传参考视频" disabled={Boolean(busy)} onImport={(source) => setState({ ...emptyRemixProject(), source })} />
                            <div className="tv-player">
                                {state.source ? (
                                    <video
                                        controls
                                        playsInline
                                        src={mediaUrl(state.source)}
                                        onLoadedMetadata={(event) => {
                                            if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration);
                                        }}
                                        onError={() => setError("参考视频无法播放。")}
                                    />
                                ) : (
                                    <div className="tv-media-empty">
                                        <Film size={40} />
                                        <h3>选择参考视频</h3>
                                        <p>自动抽取 8 个关键帧，小影据此整理镜头结构。</p>
                                    </div>
                                )}
                            </div>
                            <Button type="primary" icon={<Sparkles size={15} />} disabled={!state.source || Boolean(busy)} onClick={analyze}>
                                抽帧并分析镜头
                            </Button>
                            {state.frames.length > 0 && (
                                <div className="tv-frame-strip">
                                    {state.frames.map((frame) => (
                                        <figure key={frame.storageKey}>
                                            <img src={mediaUrl(frame)} alt={`关键帧 ${frame.at.toFixed(2)} 秒`} />
                                            <figcaption>{formatTvTime(frame.at)}</figcaption>
                                        </figure>
                                    ))}
                                </div>
                            )}
                        </>
                    )}
                    {step === 1 && (
                        <>
                            <section className="tv-paper">
                                <h3>替换角色或商品</h3>
                                <p className="tv-muted">参考素材会随逐镜生成请求一起送到影策系统模型。</p>
                                <TvMediaImport kinds={["image"]} label="添加替换图" disabled={Boolean(busy)} onImport={(media) => setState((value) => ({ ...value, replacements: [...value.replacements, media] }))} />
                                <div className="tv-asset-grid">
                                    {state.replacements.map((item, index) => (
                                        <article key={`${item.storageKey}-${index}`}>
                                            <img src={mediaUrl(item)} alt={item.name} />
                                            <strong>{item.name}</strong>
                                            <Button size="small" onClick={() => setState((value) => ({ ...value, replacements: value.replacements.filter((_, at) => at !== index) }))}>
                                                移除
                                            </Button>
                                        </article>
                                    ))}
                                </div>
                            </section>
                            <TvField label="替换内容说明">
                                <textarea rows={5} value={state.rewrite} placeholder="描述需要替换的角色、商品及需要保留的内容" onChange={(event) => setState((value) => ({ ...value, rewrite: event.target.value }))} />
                            </TvField>
                            <TvField label="视觉风格">
                                <textarea rows={3} value={state.style} placeholder="例如：自然日光、胶片颗粒、克制的色彩" onChange={(event) => setState((value) => ({ ...value, style: event.target.value }))} />
                            </TvField>
                        </>
                    )}
                    {step === 2 &&
                        (!state.shots.length ? (
                            <p className="tv-empty-copy">先在参考视频步骤运行镜头分析。</p>
                        ) : (
                            <div className="tv-shot-list">
                                {state.shots.map((shot, index) => (
                                    <article className="tv-shot-card" key={index}>
                                        <header>
                                            <h3>镜头 {index + 1}</h3>
                                            <span>
                                                {formatTvTime(shot.startSec)}–{formatTvTime(shot.endSec)}
                                            </span>
                                            <span>
                                                {shot.shotSize} · {shot.camera}
                                            </span>
                                        </header>
                                        <div className="tv-remix-shot-body">
                                            <div>
                                                {shot.image ? <img src={mediaUrl(shot.image)} alt={`镜头${index + 1}`} /> : <div className="tv-shot-thumb">{index + 1}</div>}
                                                {shot.video && <video controls playsInline src={mediaUrl(shot.video)} />}
                                            </div>
                                            <div>
                                                <TvField label="画面提示词">
                                                    <textarea rows={4} value={shot.prompt} onChange={(event) => updateShot(index, { prompt: event.target.value })} />
                                                </TvField>
                                                <TvField label="动作 / 运镜">
                                                    <div className="tv-inline">
                                                        <input aria-label={`镜头${index + 1}动作`} value={shot.action} onChange={(event) => updateShot(index, { action: event.target.value })} />
                                                        <input aria-label={`镜头${index + 1}运镜`} value={shot.camera} onChange={(event) => updateShot(index, { camera: event.target.value })} />
                                                    </div>
                                                </TvField>
                                                <TvField label="对白">
                                                    <input value={shot.dialogue} onChange={(event) => updateShot(index, { dialogue: event.target.value })} />
                                                </TvField>
                                            </div>
                                        </div>
                                        <footer className="tv-inline">
                                            <Checkbox checked={confirmed.includes(index)} onChange={(event) => setConfirmed((items) => (event.target.checked ? [...items, index] : items.filter((value) => value !== index)))}>
                                                确认此镜头
                                            </Checkbox>
                                            <div className="tv-spacer" />
                                            <Button disabled={!confirmed.includes(index) || Boolean(busy)} onClick={() => generate(index, "image")}>
                                                生成图片
                                            </Button>
                                            <Button disabled={!confirmed.includes(index) || Boolean(busy)} onClick={() => generate(index, "video")}>
                                                生成视频
                                            </Button>
                                        </footer>
                                        {candidate?.index === index && (
                                            <div className="tv-candidate">
                                                <h4>待采用结果</h4>
                                                {candidate.media.kind === "image" ? <img src={mediaUrl(candidate.media)} alt="待采用镜头" /> : <video controls playsInline src={mediaUrl(candidate.media)} />}
                                                <Button
                                                    type="primary"
                                                    onClick={() => {
                                                        const media = candidate.media;
                                                        setState((value) => ({ ...value, shots: value.shots.map((entry, at) => (at === index ? { ...entry, [media.kind]: media } : entry)) }));
                                                        setCandidate(undefined);
                                                        setNotice(`已采用镜头 ${index + 1} 的${media.kind === "image" ? "图片" : "视频"}。`);
                                                    }}
                                                >
                                                    采用
                                                </Button>
                                                <Button onClick={() => setCandidate(undefined)}>放弃此结果</Button>
                                            </div>
                                        )}
                                    </article>
                                ))}
                            </div>
                        ))}
                    {step === 3 && (
                        <>
                            <div className="tv-inline">
                                <h3>A/B 对比</h3>
                                <div className="tv-spacer" />
                                <Switch checked={linked} onChange={setLinked} size="small" />
                                <span>联动播放</span>
                            </div>
                            <div className="tv-ab-players">
                                <figure>
                                    <figcaption>参考视频</figcaption>
                                    <div className="tv-player">
                                        {state.source ? <video ref={referencePlayer} src={mediaUrl(state.source)} controls playsInline muted onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)} /> : <p>未选择参考视频</p>}
                                    </div>
                                </figure>
                                <figure>
                                    <figcaption>新片 · 镜头 {playIndex + 1}</figcaption>
                                    <div className="tv-player">
                                        {playing?.video ? (
                                            <video
                                                ref={outputPlayer}
                                                key={playing.video.storageKey}
                                                src={mediaUrl(playing.video)}
                                                controls
                                                playsInline
                                                onPlay={() => {
                                                    if (linked && referencePlayer.current) {
                                                        referencePlayer.current.currentTime = playing.startSec + (outputPlayer.current?.currentTime || 0);
                                                        void referencePlayer.current.play().catch((cause) => setError(tvError(cause)));
                                                    }
                                                }}
                                                onPause={() => {
                                                    if (linked) referencePlayer.current?.pause();
                                                }}
                                                onSeeked={(event) => {
                                                    if (linked && referencePlayer.current) referencePlayer.current.currentTime = playing.startSec + event.currentTarget.currentTime;
                                                }}
                                                onEnded={() => {
                                                    const next = state.shots.findIndex((shot, index) => index > playIndex && shot.video);
                                                    if (next >= 0) {
                                                        setPlayIndex(next);
                                                        window.setTimeout(() => {
                                                            void outputPlayer.current?.play().catch((cause) => setError(tvError(cause)));
                                                        }, 0);
                                                    }
                                                }}
                                            />
                                        ) : (
                                            <p>此镜头尚未采用视频。</p>
                                        )}
                                    </div>
                                </figure>
                            </div>
                            <Select
                                aria-label="预览镜头"
                                value={playIndex}
                                onChange={setPlayIndex}
                                options={state.shots.map((shot, index) => ({ value: index, label: `镜头 ${index + 1}${shot.video ? " · 已采用" : " · 缺少视频"}` }))}
                                classNames={{ popup: { root: "mona-dark-select-popup" } }}
                            />
                            <p className="tv-muted">
                                已采用 {adopted.length} / {state.shots.length} 个视频镜头。各片段可顺序预览，工程包包含真实媒体与分镜清单。
                            </p>
                            <div className="tv-export-list">
                                {state.shots.map((shot, index) => (
                                    <div className="tv-inline" key={index}>
                                        <span>
                                            镜头 {index + 1} · {formatTvTime(shot.endSec - shot.startSec)}
                                        </span>
                                        <div className="tv-spacer" />
                                        {shot.image && (
                                            <Button size="small" onClick={() => void downloadBrowserMedia({ storageKey: shot.image!.storageKey, fileName: shot.image!.name }).catch((cause) => setError(tvError(cause)))}>
                                                下载图片
                                            </Button>
                                        )}
                                        {shot.video ? (
                                            <Button size="small" onClick={() => void downloadBrowserMedia({ storageKey: shot.video!.storageKey, fileName: shot.video!.name }).catch((cause) => setError(tvError(cause)))}>
                                                下载视频
                                            </Button>
                                        ) : (
                                            <span className="tv-muted">缺少已采用视频</span>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </main>
                <aside className="tv-control-panel">
                    <h3>复刻设置</h3>
                    <TvField label="输出画幅">
                        <TvRatio value={ratio} onChange={setRatio} />
                    </TvField>
                    <TvField label="系统图像模型">
                        <TvModelPicker generation={generation} capability="image" value={imageModel || generation.models.image[0] || ""} onChange={setImageModel} />
                    </TvField>
                    <TvField label="系统视频模型">
                        <TvModelPicker generation={generation} capability="video" value={videoModel || generation.models.video[0] || ""} onChange={setVideoModel} />
                    </TvField>
                    <div className="tv-panel-divider" />
                    <p className="tv-muted">
                        当前 {state.shots.length} 镜 · 已确认 {confirmed.length} 镜 · 已采用 {adopted.length} 段视频
                    </p>
                    <Button
                        type="primary"
                        disabled={!state.shots.length || !adopted.length || Boolean(busy)}
                        onClick={() =>
                            void run("正在打包复刻工程与媒体", async (signal) => {
                                await exportTvMediaPackage(
                                    { version: 1, title: project.title, ...state },
                                    state.shots.flatMap((shot) => [shot.image, shot.video].filter((item): item is TvMedia => Boolean(item))),
                                    `${project.title}.zip`,
                                    signal,
                                );
                                setNotice("复刻工程与真实媒体已导出。");
                            })
                        }
                    >
                        导出工程与媒体
                    </Button>
                    <div className="tv-spacer" />
                    <div className="tv-inline">
                        <Button icon={<ArrowLeft size={14} />} disabled={step === 0 || Boolean(busy)} onClick={() => setStep(step - 1)}>
                            上一步
                        </Button>
                        <Button icon={<ArrowRight size={14} />} disabled={step === 3 || Boolean(busy) || (step < 2 && !state.shots.length)} onClick={() => setStep(step + 1)}>
                            下一步
                        </Button>
                    </div>
                    {busy && (
                        <>
                            <p role="status" className="tv-muted">
                                {busy}
                            </p>
                            <Button
                                onClick={() => {
                                    job.current?.abort();
                                    generation.cancel();
                                }}
                            >
                                取消操作
                            </Button>
                        </>
                    )}
                </aside>
            </div>
        </section>
    );
}
