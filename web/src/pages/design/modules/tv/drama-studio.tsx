import { useEffect, useRef, useState } from "react";
import { Button, Input, InputNumber, Select } from "antd";
import { Link, useBlocker, useNavigate } from "react-router";
import { ArrowDown, ArrowUp, Check, Download, Film, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { AppModal } from "@/components/ui/product/app-modal";
import { resourceFileUrl, resourceIdFromStorageKey, resourceStorageKey } from "@/services/api/resources";
import { updateProject } from "@/services/api/projects";
import {
    addDramaEpisode,
    adoptDramaSegmentVideo,
    composeDramaEpisode,
    createDrama,
    createDramaCast,
    deleteDrama,
    deleteDramaEpisode,
    getDrama,
    getDramaChapter,
    getDramaEpisode,
    listDramaCast,
    listDramas,
    pauseDrama,
    saveDramaStoryboard,
    setDramaCastImage,
    setDramaCastVoice,
    updateDramaChapter,
    updateDramaSegmentReferences,
    updateDramaSettings,
    type DramaCast,
    type DramaCastKind,
    type DramaEpisodeDetail,
    type DramaListItem,
    type DramaSegment,
    type DramaSummary,
} from "@/services/api/drama";
import { downloadBrowserMedia } from "@/services/browser-download";
import { useDesignGeneration } from "../../shared/use-design-generation";
import { useDesignXiaoying } from "../../shared/use-design-xiaoying";
import type { DesignHandoffItem } from "../../shared/use-design-handoff-store";
import { CapabilityBanner } from "../../shared/capability-banner";
import { downloadTvJson, exportTvMediaPackage, importTvMedia, mediaUrl, tvAudioReferences, tvError, tvGenerationMedia, tvImageReferences } from "./tv-media";
import { blankDramaShot, DRAMA_STEPS, dramaStepState, moveDramaStoryboard, paragraphDramaShots, parseDramaProposal, parseTvAgentJson, storyboardFromShots, type DramaProposal, type DramaStoryboardShot, type TvMedia } from "./tv-model";
import { TvField, TvMediaImport, TvModelPicker, TvNotice, TvRatio, TvSteps } from "./tv-ui";

type InboxItem = DesignHandoffItem & { inboxId: string };
type ChapterText = { id: string; title: string; text: string };
type Candidate = { target: "cast" | "shot"; id: string; media: TvMedia };
const href = (id: string) => `/plugins/design/tv/drama${id ? `/${id}` : ""}`;
const imageStyle = { imageStyleId: "", imageStyleName: "", imageStylePrompt: "" };

export function DramaStudio({ projectId, inbox, removeInbox }: { projectId?: string; inbox: InboxItem[]; removeInbox: (id: string) => void }) {
    const navigate = useNavigate();
    const generation = useDesignGeneration("tv", { toolId: "drama", projectId });
    const xiaoying = useDesignXiaoying();
    const [summary, setSummary] = useState<DramaSummary>();
    const [recent, setRecent] = useState<DramaListItem[]>([]);
    const [episodeId, setEpisodeId] = useState("");
    const [detail, setDetail] = useState<DramaEpisodeDetail>();
    const [chapters, setChapters] = useState<ChapterText[]>([]);
    const [chapterId, setChapterId] = useState("");
    const [draftScript, setDraftScript] = useState("");
    const [title, setTitle] = useState("");
    const [ratio, setRatio] = useState("16:9");
    const [style, setStyle] = useState("");
    const [direction, setDirection] = useState("");
    const [casts, setCasts] = useState<DramaCast[]>([]);
    const [shots, setShots] = useState<DramaStoryboardShot[]>([]);
    const [step, setStep] = useState(0);
    const [assetTab, setAssetTab] = useState<DramaCastKind | "voice">("character");
    const [assetName, setAssetName] = useState("");
    const [assetDescription, setAssetDescription] = useState("");
    const [selectedShot, setSelectedShot] = useState(0);
    const [shotTab, setShotTab] = useState<"image" | "video">("image");
    const [imageModel, setImageModel] = useState("");
    const [videoModel, setVideoModel] = useState("");
    const [candidate, setCandidate] = useState<Candidate>();
    const [proposal, setProposal] = useState<DramaProposal>();
    const [proposalPrompt, setProposalPrompt] = useState("");
    const [episodeForm, setEpisodeForm] = useState(false);
    const [newEpisodeTitle, setNewEpisodeTitle] = useState("");
    const [newEpisodeText, setNewEpisodeText] = useState("");
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [deleteConfirm, setDeleteConfirm] = useState("");
    const [deleteDramaTarget, setDeleteDramaTarget] = useState<DramaListItem | null>(null);
    const [deletingDrama, setDeletingDrama] = useState(false);
    const [busy, setBusy] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [historyError, setHistoryError] = useState("");
    const [dirty, setDirty] = useState(false);
    const [playSegment, setPlaySegment] = useState(0);
    const [playTime, setPlayTime] = useState(0);
    const [loopSequence, setLoopSequence] = useState(false);
    const [voiceId, setVoiceId] = useState("");
    const [voiceOffset, setVoiceOffset] = useState(0);
    const job = useRef<AbortController | null>(null);
    const createdDraft = useRef<{ summary: DramaSummary; episode?: DramaEpisodeDetail } | undefined>(undefined);
    const projectRef = useRef(projectId);
    projectRef.current = projectId;
    const finalPlayer = useRef<HTMLVideoElement>(null);
    const voicePlayer = useRef<HTMLAudioElement>(null);
    const scriptInput = useRef<HTMLInputElement>(null);
    const titleInputRef = useRef<{ focus?: () => void } | null>(null);
    const chapter = chapters.find((item) => item.id === chapterId);
    const script = projectId ? chapter?.text || "" : draftScript;
    const shot = shots[selectedShot];
    const segment = shot?.id ? detail?.segments.find((item) => item.shotIds.includes(shot.id!)) : undefined;
    const activeSegments = (detail?.segments || []).filter((item) => item.videoResourceId);
    const finalSegment = activeSegments[playSegment];
    const voice = casts.find((item) => item.id === voiceId);
    const stepStates = dramaStepState(step, Boolean(script.trim()), shots.length, activeSegments.length, detail?.segments.length || 0);
    const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
    useEffect(() => {
        if (blocker.state !== "blocked") return;
        if (window.confirm("此短剧有未保存的修改，确定离开？")) blocker.proceed();
        else blocker.reset();
    }, [blocker]);

    const refreshRecent = async (signal?: AbortSignal) => {
        try {
            const result = await listDramas({ page: 1, pageSize: 50 }, signal);
            if (!signal?.aborted) {
                setRecent(result.items);
                setHistoryError("");
            }
        } catch (cause) {
            if (!signal?.aborted) setHistoryError(tvError(cause));
        }
    };
    useEffect(() => {
        const controller = new AbortController();
        void refreshRecent(controller.signal);
        return () => controller.abort();
    }, []);
    useEffect(() => () => job.current?.abort(), []);
    useEffect(() => {
        const prevent = (event: BeforeUnloadEvent) => {
            if (dirty) {
                event.preventDefault();
                event.returnValue = "";
            }
        };
        window.addEventListener("beforeunload", prevent);
        return () => window.removeEventListener("beforeunload", prevent);
    }, [dirty]);

    const applyDetail = (value: DramaEpisodeDetail, keepSource = false) => {
        setDetail(value);
        setEpisodeId(value.episode.id);
        setShots(storyboardFromShots(value.shots));
        setSelectedShot(0);
        setCandidate(undefined);
        setDirty(false);
        if (!keepSource) {
            setChapters([]);
            setChapterId("");
        }
    };
    useEffect(() => {
        const controller = new AbortController();
        setSummary(undefined);
        setDetail(undefined);
        setCasts([]);
        setChapters([]);
        setShots([]);
        setEpisodeId("");
        setDirty(false);
        setCandidate(undefined);
        setProposal(undefined);
        setError("");
        if (!projectId) {
            setTitle("");
            setDraftScript("");
            setStyle("");
            setDirection("");
            setLoading(false);
            return () => controller.abort();
        }
        setLoading(true);
        void Promise.all([getDrama(projectId, controller.signal), listDramaCast(projectId, controller.signal)])
            .then(([value, assets]) => {
                if (controller.signal.aborted) return;
                setSummary(value);
                setTitle(value.project.name);
                setRatio(value.production.settings.aspectRatio);
                setStyle(value.production.settings.styleName || "");
                setDirection(value.production.settings.stylePrompt || "");
                setCasts(assets.cast);
                setEpisodeId(value.episodes[0]?.id || "");
            })
            .catch((cause) => {
                if (!controller.signal.aborted) setError(tvError(cause));
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
        return () => {
            controller.abort();
            job.current?.abort();
        };
    }, [projectId]);
    useEffect(() => {
        if (!projectId || !episodeId) return;
        const controller = new AbortController();
        setLoading(true);
        setError("");
        void getDramaEpisode(projectId, episodeId, controller.signal)
            .then(async (value) => {
                const source = await Promise.all(
                    value.chapters.map(async (item) => {
                        const result = await getDramaChapter(projectId, item.id, controller.signal);
                        return { id: item.id, title: result.chapter.title, text: result.chapter.sourceText };
                    }),
                );
                if (controller.signal.aborted) return;
                applyDetail(value, true);
                setChapters(source);
                setChapterId(source[0]?.id || "");
            })
            .catch((cause) => {
                if (!controller.signal.aborted) setError(tvError(cause));
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, [projectId, episodeId]);
    const rendering = detail?.jobs.some((item) => item.kind === "render" && (item.status === "queued" || item.status === "running"));
    useEffect(() => {
        if (!rendering || !projectId || !episodeId) return;
        const controller = new AbortController();
        const timer = window.setInterval(() => {
            void getDramaEpisode(projectId, episodeId, controller.signal)
                .then((value) => {
                    if (!controller.signal.aborted) setDetail(value);
                })
                .catch((cause) => {
                    if (!controller.signal.aborted) setError(tvError(cause));
                });
        }, 3000);
        return () => {
            controller.abort();
            window.clearInterval(timer);
        };
    }, [rendering, projectId, episodeId]);

    const run = async (label: string, operation: (signal: AbortSignal) => Promise<void>) => {
        if (job.current) return;
        const controller = new AbortController();
        job.current = controller;
        setBusy(label);
        setError("");
        setNotice("");
        try {
            await operation(controller.signal);
        } catch (cause) {
            if (!controller.signal.aborted) setError(tvError(cause));
        } finally {
            if (job.current === controller) {
                job.current = null;
                setBusy("");
            }
        }
    };
    const checkEditable = () => {
        if (summary?.production.status === "running") throw new Error("完整项目页正在自动制作，请先暂停自动制作后编辑。");
    };
    const requireSaved = () => {
        if (!projectId || !summary || !detail) throw new Error("请先保存短剧并选择一集。");
        checkEditable();
        return { projectId, detail };
    };
    const requireClean = () => {
        const current = requireSaved();
        if (dirty) throw new Error("请先保存剧本与分镜，再绑定或生成资产。");
        return current;
    };
    const reload = async () => {
        if (!projectId || !episodeId) return;
        const [value, assets, episode] = await Promise.all([getDrama(projectId), listDramaCast(projectId), getDramaEpisode(projectId, episodeId)]);
        if (projectRef.current !== projectId) return;
        setSummary(value);
        setCasts(assets.cast);
        applyDetail(episode, true);
    };
    const editScript = (text: string) => {
        if (projectId) setChapters((items) => items.map((item) => (item.id === chapterId ? { ...item, text } : item)));
        else setDraftScript(text);
        setDirty(true);
    };
    const editShot = (index: number, patch: Partial<DramaStoryboardShot>) => {
        setShots((items) => items.map((item, at) => (at === index ? { ...item, ...patch } : item)));
        setDirty(true);
    };

    const save = async () => {
        checkEditable();
        if (!title.trim() || !script.trim()) throw new Error("请输入短剧名称和本集剧本后再保存。");
        if (!projectId) {
            const pending = createdDraft.current;
            const value =
                pending?.summary ??
                (await createDrama({
                    name: title.trim(),
                    chapters: [{ title: "第 1 集", text: script }],
                    settings: { aspectRatio: ratio, styleName: style, stylePrompt: direction, episodeMode: "chapter", chaptersPerEpisode: 1, mediaMode: "manual", reviewMode: "every" },
                    budgetMicrocredits: 0,
                    start: false,
                    sourceFormat: "script",
                    episodeMode: "chapter",
                }));
            createdDraft.current = { summary: value, episode: pending?.episode };
            const first = value.episodes[0];
            if (!first) throw new Error("短剧已创建，但服务器尚未返回第一集，请从最近项目重新打开。");
            const episode = pending?.episode ?? (await getDramaEpisode(value.project.id, first.id));
            createdDraft.current.episode = episode;
            if (pending) {
                await updateProject(value.project.id, { name: title.trim() });
                await updateDramaSettings(value.project.id, { settings: { ...value.production.settings, aspectRatio: ratio, styleName: style, stylePrompt: direction } });
                const firstChapter = episode.chapters[0];
                if (!firstChapter) throw new Error("短剧缺少剧本章节，请从最近项目重新打开。");
                await updateDramaChapter(value.project.id, firstChapter.id, { text: script });
            }
            await saveDramaStoryboard(value.project.id, episode.episode.id, { expectedRevision: episode.episode.revision, shots });
            createdDraft.current = undefined;
            setDirty(false);
            navigate(href(value.project.id));
            void refreshRecent();
            return;
        }
        const current = requireSaved();
        const beforeSave = await getDramaEpisode(projectId, current.detail.episode.id);
        if (beforeSave.episode.revision !== current.detail.episode.revision) throw new Error("本集已在其他页面更新。请保留当前稿，重新打开服务器版本后再编辑。");
        if (title.trim() !== summary!.project.name) await updateProject(projectId, { name: title.trim() });
        for (const item of chapters) {
            if (!item.text.trim()) throw new Error(`章节“${item.title}”不能为空。`);
            await updateDramaChapter(projectId, item.id, { text: item.text });
        }
        await updateDramaSettings(projectId, { settings: { ...summary!.production.settings, aspectRatio: ratio, styleName: style, stylePrompt: direction } });
        const saved = await saveDramaStoryboard(projectId, current.detail.episode.id, { expectedRevision: current.detail.episode.revision, shots });
        if (projectRef.current !== projectId) return;
        applyDetail(saved, true);
        setSummary(await getDrama(projectId));
        setNotice("剧本、设置与分镜已保存，与完整项目页实时共用。");
        void refreshRecent();
    };
    const saveStoryboard = () => void run("正在保存剧本与分镜", save);

    const propose = () =>
        void run("小影正在拆集与拆镜", async (signal) => {
            if (!proposalPrompt.trim() && !script.trim()) throw new Error("请先填写故事创意或剧本。");
            const result = await xiaoying.run({
                surface: "creation",
                signal,
                prompt: `你是短剧编剧与分镜导演。按要求提出可审阅的剧本、拆集、拆镜及资产清单。创意要求：${proposalPrompt}\n现有剧本：${script}\n画幅：${ratio}；画风：${style}；导演要求：${direction}\n严格只返回JSON对象，恰含 episodes(1–24集) 与 assets(0–100项)。episode恰含 {title,script,shots}，script每集最多12000字；shots每集1–128镜，每镜恰含 {scene,speaker,dialogue,action,shotSize,camera,imagePrompt,videoPrompt,durationSeconds}，时长1–30秒，未知台词填空。asset恰含 {kind:"character"|"scene"|"prop",name,description}。不执行生图、生视频或其他写操作，不返回说明。`,
            });
            if (result.status !== "completed") throw new Error(result.failureMessage || `小影尚未完成（${result.status}）。`);
            setProposal(parseDramaProposal(parseTvAgentJson(result.assistantText || result.summary)));
            setNotice("剧本提案已返回，请选择采用到当前集或新增剧集。");
        });
    const applyProposal = (index: number) => {
        const item = proposal?.episodes[index];
        if (!item) return;
        editScript(item.script);
        setShots(item.shots);
        setDirty(true);
        setProposal(undefined);
        setNotice(`已采用“${item.title}”到当前编辑稿，请保存。`);
    };
    const appendEpisode = (episodeTitle: string, text: string, proposedShots?: DramaStoryboardShot[]) =>
        void run("正在添加剧集", async () => {
            requireClean();
            if (!projectId) throw new Error("请先保存短剧，再添加剧集。");
            if (!text.trim()) throw new Error("新剧集正文不能为空。");
            const value = await addDramaEpisode(projectId, { title: episodeTitle.trim(), text, sourceFormat: "script" });
            if (proposedShots) await saveDramaStoryboard(projectId, value.episode.id, { expectedRevision: value.episode.revision, shots: proposedShots });
            if (projectRef.current !== projectId) return;
            setSummary(await getDrama(projectId));
            setDirty(false);
            setEpisodeId(value.episode.id);
            setEpisodeForm(false);
            setNewEpisodeText("");
            setNewEpisodeTitle("");
            setNotice("新剧集已加入真实短剧项目。");
        });
    const addAsset = () =>
        void run("正在添加资产", async () => {
            const current = requireClean();
            if (assetTab === "voice") throw new Error("请先创建或选择角色，再为角色绑定配音。");
            if (!assetName.trim() || !assetDescription.trim()) throw new Error("请填写资产名称与外观描述。");
            const result = await createDramaCast(current.projectId, { ...imageStyle, kind: assetTab, name: assetName.trim(), appearance: assetDescription, description: assetDescription, imagePrompt: assetDescription });
            setCasts((items) => [...items, result.cast]);
            setAssetName("");
            setAssetDescription("");
            setNotice("资产已加入短剧项目。");
        });
    const assignCast = async (cast: DramaCast, media: TvMedia) => {
        const current = requireClean();
        const id = resourceIdFromStorageKey(media.storageKey)!;
        if (media.kind === "audio") {
            if (cast.kind !== "character") throw new Error("配音只能绑定到角色。");
            await setDramaCastVoice(current.projectId, cast.id, { sampleResourceId: id, voiceName: media.name, restyleSegments: true });
        } else if (media.kind === "image") await setDramaCastImage(current.projectId, cast.id, id, true, { source: "canvas" });
        else throw new Error("角色与场景资产只接受图片或配音。");
        await reload();
        setNotice(media.kind === "audio" ? `已为“${cast.name}”绑定配音。` : `已采用“${cast.name}”参考图。`);
    };
    const generateCast = (cast: DramaCast) =>
        void run(`正在生成${cast.name}`, async (signal) => {
            requireClean();
            const model = imageModel || generation.models.image[0];
            if (!model) throw new Error("后台尚未配置可用的图像模型。");
            const result = await generation.run({
                mode: "image",
                model,
                signal,
                prompt: `${cast.imagePrompt || cast.appearance || cast.description}\n画面风格：${style}\n导演要求：${direction}\n只呈现${cast.name}，保持设定一致。`,
                configOverrides: { size: ratio },
                metadata: { dramaCastId: cast.id },
            });
            setCandidate({ target: "cast", id: cast.id, media: await tvGenerationMedia(result, "image", `${cast.name}.png`, signal) });
        });
    const assignShot = async (media: TvMedia, target: DramaSegment) => {
        const current = requireClean();
        const id = resourceIdFromStorageKey(media.storageKey)!;
        if (media.kind === "image") {
            const references = target.request.references.filter((item) => item.resourceId).map((item) => ({ resourceId: item.resourceId!, name: item.name }));
            await updateDramaSegmentReferences(current.projectId, current.detail.episode.id, target.index, { referenceImages: [...references.filter((item) => item.resourceId !== id), { resourceId: id, name: media.name }] });
        } else if (media.kind === "video") {
            const result = await adoptDramaSegmentVideo(current.projectId, current.detail.episode.id, target.index, { resourceId: id, cascade: false, expectedRevision: target.revision });
            if (!result.adopted && !result.unchanged) throw new Error("视频未被采用，请刷新本集后重试。");
            if (result.tailError || result.videoError || result.resumeError) setNotice(`视频已采用，后处理提示：${result.tailError || result.videoError || result.resumeError}`);
        } else throw new Error("配音请在资产步骤绑定到说话角色。");
        await reload();
        setCandidate(undefined);
        setNotice(media.kind === "image" ? "定帧已作为当前剧情段参考图保存。" : "视频已采用到当前剧情段，与完整项目页共用。");
    };
    const generateShot = () =>
        void run(`正在生成镜头${selectedShot + 1}${shotTab === "image" ? "图片" : "视频"}`, async (signal) => {
            requireSaved();
            if (!shot || !segment || dirty) throw new Error("请先保存分镜，再生成当前镜头。");
            const model = shotTab === "image" ? imageModel || generation.models.image[0] : videoModel || generation.models.video[0];
            if (!model) throw new Error(`后台尚未配置可用的${shotTab === "image" ? "图像" : "视频"}模型。`);
            const references: TvMedia[] = segment.request.references.filter((item) => item.resourceId).map((item) => ({ storageKey: resourceStorageKey(item.resourceId!), name: item.name, kind: "image" }));
            const audios: TvMedia[] = (segment.request.audioReferences || []).filter((item) => item.sent).map((item) => ({ storageKey: resourceStorageKey(item.resourceId), name: item.name, kind: "audio" }));
            const prompt =
                shotTab === "image"
                    ? shot.imagePrompt || shot.action
                    : segment.videoPrompt ||
                      detail!.shots
                          .filter((item) => segment.shotIds.includes(item.id))
                          .map((item) => `${item.action}\n${item.videoPrompt}\n${item.speaker}：${item.dialogue}`)
                          .join("\n");
            if (!prompt.trim()) throw new Error("请填写当前镜头的画面或视频提示词。");
            const result = await generation.run({
                mode: shotTab,
                model,
                signal,
                prompt: `${prompt}\n画面风格：${style}\n导演要求：${direction}`,
                referenceImages: tvImageReferences(references),
                ...(shotTab === "video" && audios.length ? { referenceAudios: tvAudioReferences(audios) } : {}),
                configOverrides: { size: ratio, ...(shotTab === "video" ? { videoSeconds: String(segment.request.seconds || Math.max(1, Math.round(segment.durationMs / 1000))) } : {}) },
                metadata: { dramaShotId: shot.id, dramaSegmentId: segment.id },
            });
            setCandidate({ target: "shot", id: segment.id, media: await tvGenerationMedia(result, shotTab, `镜头${selectedShot + 1}.${shotTab === "image" ? "png" : "mp4"}`, signal) });
        });
    const importInbox = (item: InboxItem, target: DramaCast | DramaSegment) =>
        void run("正在绑定跨模块素材", async (signal) => {
            const media = await importTvMedia(item, signal);
            if ("kind" in target) await assignCast(target, media);
            else await assignShot(media, target);
            removeInbox(item.inboxId);
        });
    const syncVoice = () => {
        const video = finalPlayer.current,
            audio = voicePlayer.current;
        if (!video || !audio) return;
        const offset = activeSegments.slice(0, playSegment).reduce((sum, item) => sum + (item.videoSeconds || item.durationMs / 1000), 0);
        const position = offset + video.currentTime - voiceOffset;
        if (position < 0 || position > audio.duration) audio.pause();
        else {
            if (Math.abs(audio.currentTime - position) > 0.25) audio.currentTime = position;
            if (!video.paused && audio.paused) void audio.play().catch((cause) => setError(tvError(cause)));
        }
    };
    useEffect(() => {
        if (loopSequence) void finalPlayer.current?.play().catch((cause) => setError(tvError(cause)));
    }, [playSegment, loopSequence]);

    return (
        <section className="tv-tool tv-drama">
            <header className="tv-project-header">
                <Film size={18} />
                <strong>短剧制作</strong>
                <span className="tv-muted">与项目工作台共用剧本、资产和镜头</span>
                <div className="tv-spacer" />
                <details className="tv-recent">
                    <summary>最近项目</summary>
                    <div>
                        {historyError ? (
                            <p role="alert">{historyError}</p>
                        ) : !recent.length ? (
                            <p>保存短剧后，这里会列出你的真实项目。</p>
                        ) : (
                            recent.map((item) => (
                                <div key={item.project.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                    <Link to={href(item.project.id)} style={{ flex: 1 }}>
                                        {item.project.name} · {item.episodeCount} 集
                                    </Link>
                                    <Link to={`/projects/${item.project.id}`} className="tv-muted">
                                        完整项目 ↗
                                    </Link>
                                    <Button
                                        size="small"
                                        type="text"
                                        danger
                                        aria-label={`删除短剧 ${item.project.name}`}
                                        icon={<Trash2 size={13} />}
                                        onClick={() => setDeleteDramaTarget(item)}
                                    />
                                </div>
                            ))
                        )}
                    </div>
                </details>
                <Button
                    icon={<Plus size={14} />}
                    onClick={() => {
                        if (dirty && !window.confirm("当前编辑尚未保存，确定新建短剧？")) return;
                        navigate(href(""));
                        createdDraft.current = undefined;
                        setDraftScript("");
                        setTitle("");
                        setShots([]);
                        setDirty(false);
                        setStep(0);
                        setNotice("已新建空白短剧，请在右侧输入剧名并编辑剧本后保存。");
                        window.setTimeout(() => titleInputRef.current?.focus?.(), 60);
                    }}
                >
                    新建短剧
                </Button>
                {projectId && <Link to={`/projects/${projectId}`}>打开完整项目 ↗</Link>}
            </header>
            <TvNotice error={error} notice={notice} />
            <div className="tv-two-columns tv-drama-layout">
                <main className={`tv-main-scroll${step === 0 ? " tv-drama-script-main" : ""}`} aria-busy={loading || Boolean(busy)}>
                    {loading && <p role="status">正在读取短剧项目…</p>}
                    {summary?.production.status === "running" && (
                        <div className="tv-notice">
                            <span>此项目正在完整工作台自动制作，暂停后可在这里编辑。</span>
                            <Button
                                onClick={() =>
                                    void run("正在暂停自动制作", async () => {
                                        setSummary(await pauseDrama(projectId!));
                                    })
                                }
                            >
                                暂停自动制作并编辑
                            </Button>
                        </div>
                    )}
                    {step === 0 && (
                        <>
                            <section className="tv-script-card">
                                <div className="tv-section-heading">
                                    <div>
                                        <h2>从剧本开始</h2>
                                        <p className="tv-muted">编辑本集故事，确认后建立分镜。</p>
                                    </div>
                                </div>
                                <input
                                    type="file"
                                    hidden
                                    ref={scriptInput}
                                    accept=".txt,.md,text/plain,text/markdown"
                                    onChange={(event) => {
                                        const file = event.target.files?.[0];
                                        event.target.value = "";
                                        if (file)
                                            void file
                                                .text()
                                                .then(editScript)
                                                .catch((cause) => setError(tvError(cause)));
                                    }}
                                />
                                {chapters.length > 1 && (
                                    <Select aria-label="编辑章节" value={chapterId} onChange={setChapterId} options={chapters.map((item) => ({ value: item.id, label: item.title }))} classNames={{ popup: { root: "mona-dark-select-popup" } }} />
                                )}
                                <textarea className="tv-script-editor" aria-label="本集剧本" placeholder="粘贴或导入本集剧本。空行分段可直接建立分镜。" value={script} onChange={(event) => editScript(event.target.value)} disabled={loading} />
                                <footer className="tv-inline tv-script-footer">
                                    <span className="tv-muted">{Array.from(script).length.toLocaleString()} 字</span>
                                    <div className="tv-spacer" />
                                    <Button onClick={() => scriptInput.current?.click()}>导入 TXT / MD</Button>
                                    <Button
                                        disabled={!script.trim()}
                                        onClick={() => {
                                            setShots(paragraphDramaShots(script));
                                            setDirty(true);
                                            setStep(2);
                                        }}
                                    >
                                        按段落建立分镜
                                    </Button>
                                </footer>
                            </section>
                            <details className="tv-ai-proposal">
                                <summary>
                                    <Sparkles size={15} aria-hidden />
                                    AI 剧本提案与拆集拆镜
                                </summary>
                                <div className="tv-ai-proposal-content">
                                    <textarea rows={3} aria-label="剧本创意要求" placeholder="例如：三集都市悬疑，每集四个镜头，保持人物与对白一致。" value={proposalPrompt} onChange={(event) => setProposalPrompt(event.target.value)} />
                                    <Button icon={<Sparkles size={14} />} disabled={Boolean(busy)} onClick={propose}>
                                        小影生成剧本提案
                                    </Button>
                                    <CapabilityBanner capability="text" compact />
                                </div>
                            </details>
                            {proposal && (
                                <section className="tv-proposal-list">
                                    <h3>审阅提案 · {proposal.episodes.length} 集</h3>
                                    {proposal.episodes.map((item, index) => (
                                        <article key={index}>
                                            <h4>
                                                {item.title} · {item.shots.length} 镜
                                            </h4>
                                            <pre>{item.script}</pre>
                                            <div className="tv-inline">
                                                <Button onClick={() => applyProposal(index)}>采用到当前集</Button>
                                                {projectId && (
                                                    <Button disabled={Boolean(busy) || dirty} onClick={() => appendEpisode(item.title, item.script, item.shots)}>
                                                        新增为剧集
                                                    </Button>
                                                )}
                                            </div>
                                        </article>
                                    ))}
                                    {proposal.assets.length > 0 && (
                                        <>
                                            <h4>资产提案 · {proposal.assets.length} 项</h4>
                                            <div className="tv-inline">
                                                {proposal.assets.map((asset, index) => (
                                                    <Button
                                                        key={index}
                                                        disabled={Boolean(busy) || !projectId}
                                                        onClick={() =>
                                                            void run("正在采用资产提案", async () => {
                                                                const current = requireSaved();
                                                                const result = await createDramaCast(current.projectId, { ...imageStyle, kind: asset.kind, name: asset.name, appearance: asset.description, description: asset.description });
                                                                setCasts((items) => [...items, result.cast]);
                                                                setProposal((value) => (value ? { ...value, assets: value.assets.filter((_, at) => at !== index) } : value));
                                                            })
                                                        }
                                                    >
                                                        + {asset.name}
                                                    </Button>
                                                ))}
                                            </div>
                                        </>
                                    )}
                                </section>
                            )}
                        </>
                    )}
                    {step === 1 && (
                        <>
                            <div className="tv-section-heading">
                                <div>
                                    <h2>短剧资产</h2>
                                    <p className="tv-muted">角色、场景、道具与声音保存到同一短剧项目。</p>
                                </div>
                            </div>
                            <nav className="tv-tabs" aria-label="短剧资产分类">
                                {(
                                    [
                                        ["character", "角色"],
                                        ["scene", "场景"],
                                        ["prop", "道具"],
                                        ["voice", "声音"],
                                    ] as const
                                ).map(([id, label]) => (
                                    <button type="button" key={id} aria-pressed={assetTab === id} onClick={() => setAssetTab(id)}>
                                        {label}
                                    </button>
                                ))}
                            </nav>
                            {!projectId ? (
                                <p className="tv-empty-copy">先保存短剧，然后为它添加资产。</p>
                            ) : (
                                <>
                                    <div className="tv-asset-grid tv-drama-assets">
                                        {casts
                                            .filter((item) => item.kind === (assetTab === "voice" ? "character" : assetTab) && !item.parentId)
                                            .map((cast) => (
                                                <article key={cast.id}>
                                                    {assetTab === "voice" ? (
                                                        cast.voiceSampleResourceId ? (
                                                            <audio src={resourceFileUrl(cast.voiceSampleResourceId)} controls />
                                                        ) : (
                                                            <div className="tv-asset-empty">为角色绑定配音样本</div>
                                                        )
                                                    ) : cast.imageResourceId ? (
                                                        <img src={resourceFileUrl(cast.imageResourceId)} alt={cast.name} />
                                                    ) : (
                                                        <div className="tv-asset-empty">{assetTab === "character" ? "角色" : assetTab === "scene" ? "场景" : "道具"}参考图</div>
                                                    )}
                                                    <strong>{cast.name}</strong>
                                                    <p>{cast.appearance || cast.description}</p>
                                                    <TvMediaImport
                                                        kinds={assetTab === "voice" ? ["audio"] : ["image"]}
                                                        onImport={(media) => run("正在绑定资产", () => assignCast(cast, media))}
                                                        disabled={Boolean(busy)}
                                                        label={assetTab === "voice" ? "上传配音" : "上传参考图"}
                                                    />
                                                    {assetTab !== "voice" && (
                                                        <Button size="small" disabled={Boolean(busy)} onClick={() => generateCast(cast)}>
                                                            系统生图
                                                        </Button>
                                                    )}
                                                    {inbox
                                                        .filter((item) => item.kind === (assetTab === "voice" ? "audio" : "image"))
                                                        .map((item) => (
                                                            <Button key={item.inboxId} size="small" disabled={Boolean(busy)} onClick={() => importInbox(item, cast)}>
                                                                采用：{item.name || "跨模块素材"}
                                                            </Button>
                                                        ))}
                                                    {candidate?.target === "cast" && candidate.id === cast.id && (
                                                        <div className="tv-candidate">
                                                            <img src={mediaUrl(candidate.media)} alt="生成候选" />
                                                            <Button
                                                                onClick={() =>
                                                                    void run("正在采用参考图", async () => {
                                                                        await assignCast(cast, candidate.media);
                                                                        setCandidate(undefined);
                                                                    })
                                                                }
                                                            >
                                                                采用此图
                                                            </Button>
                                                            <Button onClick={() => setCandidate(undefined)}>暂不采用</Button>
                                                        </div>
                                                    )}
                                                </article>
                                            ))}
                                    </div>
                                    {assetTab !== "voice" && (
                                        <div className="tv-new-asset">
                                            <h3>添加{assetTab === "character" ? "角色" : assetTab === "scene" ? "场景" : "道具"}</h3>
                                            <Input aria-label="资产名称" placeholder="资产名称" value={assetName} onChange={(event) => setAssetName(event.target.value)} />
                                            <textarea rows={3} aria-label="资产描述" placeholder="外观、服装、材质或空间描述" value={assetDescription} onChange={(event) => setAssetDescription(event.target.value)} />
                                            <Button disabled={Boolean(busy)} icon={<Plus size={14} />} onClick={addAsset}>
                                                添加到项目
                                            </Button>
                                        </div>
                                    )}
                                    {assetTab === "voice" && !casts.some((item) => item.kind === "character") && <p className="tv-empty-copy">先在角色分类创建说话角色，再绑定音频工坊配音或资产库音频。</p>}
                                </>
                            )}
                        </>
                    )}
                    {step === 2 && (
                        <>
                            <div className="tv-section-heading">
                                <div>
                                    <h2>场景与分镜</h2>
                                    <p className="tv-muted">跨剧情段移动会带上整段，保持已采用视频与镜头关联。</p>
                                </div>
                                <Button
                                    icon={<Plus size={14} />}
                                    onClick={() => {
                                        setShots((items) => [...items, blankDramaShot()]);
                                        setDirty(true);
                                    }}
                                >
                                    添加镜头
                                </Button>
                            </div>
                            {!shots.length && <p className="tv-empty-copy">在剧本步骤按段落建立分镜，或添加第一镜。</p>}
                            <div className="tv-shot-list">
                                {shots.map((item, index) => (
                                    <article className="tv-shot-card" key={item.id || `new-${index}`}>
                                        <header>
                                            <strong>镜头 {index + 1}</strong>
                                            <input aria-label={`镜头${index + 1}场景`} value={item.scene} onChange={(event) => editShot(index, { scene: event.target.value })} />
                                            <div className="tv-spacer" />
                                            <Button
                                                aria-label={`上移镜头${index + 1}`}
                                                disabled={!index}
                                                icon={<ArrowUp size={13} />}
                                                size="small"
                                                onClick={() => {
                                                    setShots(moveDramaStoryboard(shots, detail?.shots || [], index, -1));
                                                    setDirty(true);
                                                }}
                                            />
                                            <Button
                                                aria-label={`下移镜头${index + 1}`}
                                                disabled={index === shots.length - 1}
                                                icon={<ArrowDown size={13} />}
                                                size="small"
                                                onClick={() => {
                                                    setShots(moveDramaStoryboard(shots, detail?.shots || [], index, 1));
                                                    setDirty(true);
                                                }}
                                            />
                                            <Button
                                                aria-label={`删除镜头${index + 1}`}
                                                danger
                                                size="small"
                                                icon={<Trash2 size={13} />}
                                                onClick={() => {
                                                    setShots((items) => items.filter((_, at) => at !== index));
                                                    setDirty(true);
                                                }}
                                            />
                                        </header>
                                        <div className="tv-shot-fields">
                                            <TvField label="景别">
                                                <Input value={item.shotSize} onChange={(event) => editShot(index, { shotSize: event.target.value })} />
                                            </TvField>
                                            <TvField label="运镜">
                                                <Input value={item.camera} onChange={(event) => editShot(index, { camera: event.target.value })} />
                                            </TvField>
                                            <TvField label="时长（秒）">
                                                <InputNumber
                                                    min={1}
                                                    max={60}
                                                    step={0.5}
                                                    value={item.durationSeconds}
                                                    onChange={(value) => {
                                                        if (value !== null) editShot(index, { durationSeconds: value });
                                                    }}
                                                />
                                            </TvField>
                                            <TvField label="说话角色">
                                                <Input value={item.speaker} onChange={(event) => editShot(index, { speaker: event.target.value })} />
                                            </TvField>
                                        </div>
                                        <TvField label="场景资产">
                                            <Select
                                                allowClear
                                                value={item.sceneCastId || undefined}
                                                onChange={(sceneCastId) => editShot(index, { sceneCastId })}
                                                options={casts.filter((cast) => cast.kind === "scene").map((cast) => ({ value: cast.id, label: cast.name }))}
                                                classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                            />
                                        </TvField>
                                        <TvField label="人物与配音">
                                            <Select
                                                mode="multiple"
                                                value={item.castIds || []}
                                                onChange={(castIds) => editShot(index, { castIds })}
                                                options={casts.filter((cast) => cast.kind === "character" && !cast.parentId).map((cast) => ({ value: cast.id, label: `${cast.name}${cast.voiceSampleResourceId ? " · 已配音" : ""}` }))}
                                                classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                            />
                                        </TvField>
                                        <TvField label="道具资产">
                                            <Select
                                                mode="multiple"
                                                value={item.propIds || []}
                                                onChange={(propIds) => editShot(index, { propIds })}
                                                options={casts.filter((cast) => cast.kind === "prop").map((cast) => ({ value: cast.id, label: cast.name }))}
                                                classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                            />
                                        </TvField>
                                        <TvField label="画面动作">
                                            <textarea rows={2} value={item.action} onChange={(event) => editShot(index, { action: event.target.value })} />
                                        </TvField>
                                        <TvField label="画面提示词">
                                            <textarea rows={2} value={item.imagePrompt} onChange={(event) => editShot(index, { imagePrompt: event.target.value })} />
                                        </TvField>
                                        <TvField label="视频提示词">
                                            <textarea rows={2} value={item.videoPrompt} onChange={(event) => editShot(index, { videoPrompt: event.target.value })} />
                                        </TvField>
                                        <TvField label="对白">
                                            <textarea rows={2} value={item.dialogue} onChange={(event) => editShot(index, { dialogue: event.target.value })} />
                                        </TvField>
                                    </article>
                                ))}
                            </div>
                            <Button disabled={Boolean(busy) || !projectId || !detail} icon={<Save size={14} />} onClick={saveStoryboard}>
                                保存分镜
                            </Button>
                        </>
                    )}
                    {step === 3 && (
                        <>
                            <div className="tv-section-heading">
                                <div>
                                    <h2>镜头生成与采用</h2>
                                    <p className="tv-muted">图片作为参考图保存；视频按真实剧情段生成与采用。</p>
                                </div>
                            </div>
                            {!shots.length ? (
                                <p className="tv-empty-copy">先在分镜步骤建立并保存镜头。</p>
                            ) : (
                                <>
                                    <div className="tv-shot-picker">
                                        {shots.map((item, index) => (
                                            <button
                                                type="button"
                                                aria-pressed={selectedShot === index}
                                                key={item.id || index}
                                                onClick={() => {
                                                    setSelectedShot(index);
                                                    setCandidate(undefined);
                                                }}
                                            >
                                                {index + 1}
                                                <small>{item.scene}</small>
                                            </button>
                                        ))}
                                    </div>
                                    <nav className="tv-tabs" aria-label="镜头生成类型">
                                        <button type="button" aria-pressed={shotTab === "image"} onClick={() => setShotTab("image")}>
                                            图片
                                        </button>
                                        <button type="button" aria-pressed={shotTab === "video"} onClick={() => setShotTab("video")}>
                                            视频
                                        </button>
                                    </nav>
                                    {shot && (
                                        <>
                                            <h3>
                                                镜头 {selectedShot + 1} · {shot.scene}
                                            </h3>
                                            {segment && (
                                                <p className="tv-muted">
                                                    剧情段 {segment.index + 1} · {segment.shotIds.length} 镜 · {(segment.durationMs / 1000).toFixed(1)} 秒{segment.shotIds.length > 1 ? "；此段内镜头共享同一视频。" : ""}
                                                </p>
                                            )}
                                            <TvField label={shotTab === "image" ? "画面提示词" : "视频提示词"}>
                                                <textarea
                                                    rows={4}
                                                    value={shotTab === "image" ? shot.imagePrompt : shot.videoPrompt}
                                                    onChange={(event) => editShot(selectedShot, { [shotTab === "image" ? "imagePrompt" : "videoPrompt"]: event.target.value })}
                                                />
                                            </TvField>
                                            {dirty && <p className="tv-notice">当前分镜有未保存修改，请先保存再生成。</p>}
                                            <div className="tv-reference-strip">
                                                {segment?.request.references
                                                    .filter((item) => item.resourceId)
                                                    .map((item) => (
                                                        <figure key={`${item.castId}-${item.resourceId}`}>
                                                            <img src={resourceFileUrl(item.resourceId!)} alt={item.name} />
                                                            <figcaption>{item.name}</figcaption>
                                                        </figure>
                                                    ))}
                                            </div>
                                            <TvMediaImport
                                                kinds={shotTab === "image" ? ["image"] : ["video"]}
                                                disabled={Boolean(busy) || !segment || dirty}
                                                label={shotTab === "image" ? "采用本地参考图" : "采用本地视频"}
                                                onImport={(media) =>
                                                    run("正在采用镜头媒体", async () => {
                                                        if (!segment) throw new Error("请先保存分镜。");
                                                        await assignShot(media, segment);
                                                    })
                                                }
                                            />
                                            {inbox
                                                .filter((item) => item.kind === "image" || item.kind === "video")
                                                .map((item) => (
                                                    <Button
                                                        key={item.inboxId}
                                                        disabled={Boolean(busy) || !segment || dirty}
                                                        onClick={() => {
                                                            if (segment) importInbox(item, segment);
                                                        }}
                                                    >
                                                        采用跨模块素材：{item.name || "画面"}
                                                    </Button>
                                                ))}
                                            {shotTab === "video" && segment?.videoResourceId && (
                                                <div className="tv-player">
                                                    <video controls playsInline src={resourceFileUrl(segment.videoResourceId)} />
                                                </div>
                                            )}
                                            {candidate?.target === "shot" && candidate.id === segment?.id && (
                                                <div className="tv-candidate">
                                                    {candidate.media.kind === "image" ? <img src={mediaUrl(candidate.media)} alt="镜头图片候选" /> : <video controls playsInline src={mediaUrl(candidate.media)} />}
                                                    <div className="tv-inline">
                                                        <Button icon={<Check size={14} />} onClick={() => void run("正在采用镜头媒体", () => assignShot(candidate.media, segment))}>
                                                            采用此{candidate.media.kind === "image" ? "图" : "视频"}
                                                        </Button>
                                                        <Button onClick={() => setCandidate(undefined)}>暂不采用</Button>
                                                    </div>
                                                </div>
                                            )}
                                            <div className="tv-inline">
                                                <Button disabled={Boolean(busy) || !projectId || !segment || dirty} onClick={generateShot}>
                                                    生成当前{shotTab === "image" ? "图片" : "剧情段视频"}
                                                </Button>
                                                {dirty && (
                                                    <Button onClick={saveStoryboard} disabled={Boolean(busy)}>
                                                        保存分镜
                                                    </Button>
                                                )}
                                            </div>
                                            <CapabilityBanner capability={shotTab} compact />
                                        </>
                                    )}
                                </>
                            )}
                        </>
                    )}
                    {step === 4 && (
                        <>
                            <div className="tv-section-heading">
                                <div>
                                    <h2>成片检查与导出</h2>
                                    <p className="tv-muted">按剧情段顺序检查画面、配音与字幕，再导出工程或合成。</p>
                                </div>
                            </div>
                            {detail?.episode.finalResourceId && !detail.episode.finalStale && (
                                <>
                                    <h3>已合成成片</h3>
                                    <div className="tv-player">
                                        <video controls playsInline src={resourceFileUrl(detail.episode.finalResourceId)} />
                                    </div>
                                    <Button
                                        icon={<Download size={14} />}
                                        onClick={() => void downloadBrowserMedia({ storageKey: resourceStorageKey(detail.episode.finalResourceId!), fileName: `${title}-第${detail.episode.number}集.mp4` }).catch((cause) => setError(tvError(cause)))}
                                    >
                                        下载成片
                                    </Button>
                                </>
                            )}
                            {finalSegment && (
                                <>
                                    <h3>顺序预览 · 剧情段 {finalSegment.index + 1}</h3>
                                    <div className="tv-player tv-drama-sequence">
                                        <video
                                            ref={finalPlayer}
                                            key={finalSegment.videoResourceId}
                                            src={resourceFileUrl(finalSegment.videoResourceId!)}
                                            controls
                                            playsInline
                                            onPlay={syncVoice}
                                            onPause={() => voicePlayer.current?.pause()}
                                            onSeeked={syncVoice}
                                            onTimeUpdate={(event) => {
                                                setPlayTime(event.currentTarget.currentTime);
                                                syncVoice();
                                            }}
                                            onEnded={() => {
                                                if (loopSequence && playSegment < activeSegments.length - 1) setPlaySegment((value) => value + 1);
                                                else {
                                                    setLoopSequence(false);
                                                    voicePlayer.current?.pause();
                                                }
                                            }}
                                        />
                                        {detail && (
                                            <span className="tv-subtitle-overlay">
                                                {
                                                    detail.shots
                                                        .filter((item) => finalSegment.shotIds.includes(item.id))
                                                        .reduce<{ text: string; cursor: number }>(
                                                            (value, item) => ({
                                                                text: playTime >= value.cursor && playTime < value.cursor + item.durationMs / 1000 ? `${item.speaker ? `${item.speaker}：` : ""}${item.dialogue}` : value.text,
                                                                cursor: value.cursor + item.durationMs / 1000,
                                                            }),
                                                            { text: "", cursor: 0 },
                                                        ).text
                                                }
                                            </span>
                                        )}
                                    </div>
                                    <div className="tv-inline">
                                        <Select
                                            aria-label="预览剧情段"
                                            value={playSegment}
                                            onChange={(value) => {
                                                setLoopSequence(false);
                                                setPlaySegment(value);
                                            }}
                                            options={activeSegments.map((item, index) => ({ value: index, label: `剧情段 ${item.index + 1} · ${item.title || "未命名"}` }))}
                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                        />
                                        <Button
                                            aria-pressed={loopSequence}
                                            onClick={() => {
                                                setPlaySegment(0);
                                                setLoopSequence(!loopSequence);
                                            }}
                                        >
                                            顺序连播
                                        </Button>
                                    </div>
                                </>
                            )}
                            <div className="tv-audio-check">
                                <h3>配音与字幕检查</h3>
                                <div className="tv-shot-fields">
                                    <TvField label="配音轨道">
                                        <Select
                                            allowClear
                                            value={voiceId || undefined}
                                            onChange={(value) => {
                                                setVoiceId(value || "");
                                                voicePlayer.current?.pause();
                                            }}
                                            placeholder="选择已绑定配音的角色"
                                            options={casts.filter((item) => item.voiceSampleResourceId).map((item) => ({ value: item.id, label: item.name }))}
                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                        />
                                    </TvField>
                                    <TvField label="配音起点（秒）">
                                        <InputNumber min={0} step={0.1} value={voiceOffset} onChange={(value) => setVoiceOffset(value || 0)} />
                                    </TvField>
                                </div>
                                {voice?.voiceSampleResourceId && <audio ref={voicePlayer} key={voice.voiceSampleResourceId} src={resourceFileUrl(voice.voiceSampleResourceId)} controls />}
                                <p className="tv-muted">预览配音与画面同步；工程包保留角色配音和字幕，后端成片采用剧情段原音轨。</p>
                                {detail?.dialogueCheck && (
                                    <p role={detail.dialogueCheck.missingCount ? "alert" : "status"}>
                                        原文台词 {detail.dialogueCheck.sourceLines} 句，缺失 {detail.dialogueCheck.missingCount} 句。
                                    </p>
                                )}
                                {detail?.dialogueCheck?.missing.map((line, index) => (
                                    <p className="tv-missing-dialogue" key={index}>
                                        {line}
                                    </p>
                                ))}
                                <details>
                                    <summary>对白字幕清单 · {detail?.shots.filter((item) => item.dialogue).length || 0} 条</summary>
                                    {detail?.shots
                                        .filter((item) => item.dialogue)
                                        .map((item) => (
                                            <p key={item.id}>
                                                {item.position + 1}. {item.speaker}：{item.dialogue}
                                            </p>
                                        ))}
                                </details>
                            </div>
                            <ul className="tv-final-checklist">
                                {(detail?.segments || []).map((item) => (
                                    <li key={item.id}>
                                        <span>
                                            {item.videoResourceId ? "✓" : "○"} 剧情段 {item.index + 1} · {item.shotIds.length} 镜
                                        </span>
                                        <span className="tv-muted">{item.videoResourceId ? (item.videoStatus === "stale" ? "媒体待更新" : "已采用视频") : "缺少视频"}</span>
                                        {item.videoResourceId && (
                                            <Button size="small" onClick={() => void downloadBrowserMedia({ storageKey: resourceStorageKey(item.videoResourceId!), fileName: `剧情段${item.index + 1}.mp4` }).catch((cause) => setError(tvError(cause)))}>
                                                单段下载
                                            </Button>
                                        )}
                                    </li>
                                ))}
                            </ul>
                            {!detail?.segments.length && <p className="tv-empty-copy">本集尚无已保存分镜，先在分镜步骤建立镜头。</p>}
                            <div className="tv-inline">
                                <Button
                                    disabled={!detail}
                                    onClick={() =>
                                        downloadTvJson(
                                            { project: summary?.project, episode: detail?.episode, segments: detail?.segments, shots: detail?.shots, casts, audioPreview: { castId: voiceId, offsetSec: voiceOffset } },
                                            `${title || "短剧"}-镜头清单.json`,
                                        )
                                    }
                                >
                                    导出镜头清单
                                </Button>
                                <Button
                                    disabled={Boolean(busy) || !activeSegments.length}
                                    onClick={() =>
                                        void run("正在打包媒体与工程", async (signal) => {
                                            const media: TvMedia[] = [
                                                ...activeSegments.map((item) => ({ kind: "video" as const, name: `剧情段${item.index + 1}.mp4`, storageKey: resourceStorageKey(item.videoResourceId!) })),
                                                ...casts.filter((item) => item.voiceSampleResourceId).map((item) => ({ kind: "audio" as const, name: `${item.name}-配音.mp3`, storageKey: resourceStorageKey(item.voiceSampleResourceId!) })),
                                            ];
                                            await exportTvMediaPackage({ summary, detail, casts, audioPreview: { castId: voiceId, offsetSec: voiceOffset } }, media, `${title}-短剧工程.zip`, signal);
                                        })
                                    }
                                >
                                    导出工程与媒体
                                </Button>
                            </div>
                        </>
                    )}
                </main>
                <aside className="tv-control-panel tv-drama-controls">
                    <div className="tv-drama-controls-scroll">
                        <div className="tv-inline">
                            <h2>制作控制</h2>
                            <div className="tv-spacer" />
                            <Button icon={<Save size={14} />} disabled={Boolean(busy) || loading || Boolean(projectId && !summary)} onClick={() => void run("正在保存短剧", save)}>
                                保存
                            </Button>
                        </div>
                        <TvField label="短剧名称">
                            <Input
                                ref={(node) => {
                                    titleInputRef.current = node as unknown as { focus?: () => void } | null;
                                }}
                                value={title}
                                maxLength={80}
                                placeholder="为短剧命名"
                                onChange={(event) => {
                                    setTitle(event.target.value);
                                    setDirty(true);
                                }}
                            />
                        </TvField>
                        <span className="tv-muted">{dirty ? "有未保存修改" : projectId ? "已读取服务器版本" : "尚未保存"}</span>
                        <TvSteps steps={DRAMA_STEPS} current={step} completed={stepStates.map((item) => item.complete)} onChange={setStep} />
                        <TvField label="当前剧集">
                            <Select
                                disabled={!summary?.episodes.length || loading || Boolean(busy)}
                                value={episodeId || undefined}
                                placeholder="保存短剧后选择剧集"
                                onChange={(id) => {
                                    if (dirty && !window.confirm("本集有未保存修改，确定切换剧集？")) return;
                                    setEpisodeId(id);
                                    setDirty(false);
                                }}
                                options={summary?.episodes.map((item) => ({ value: item.id, label: `第 ${item.number} 集 · ${item.title}` }))}
                                classNames={{ popup: { root: "mona-dark-select-popup" } }}
                            />
                        </TvField>
                        <div className="tv-inline">
                            <Button icon={<Plus size={13} />} disabled={!projectId || Boolean(busy)} onClick={() => setEpisodeForm(true)}>
                                添加剧集
                            </Button>
                            <Button
                                danger
                                icon={<Trash2 size={13} />}
                                disabled={!detail || Boolean(busy) || (summary?.episodes.length || 0) <= 1}
                                onClick={() => {
                                    setDeleteConfirm("");
                                    setDeleteOpen(true);
                                }}
                            >
                                删除当前剧集
                            </Button>
                        </div>
                        <div className="tv-panel-divider" />
                        <TvField label="画幅">
                            <TvRatio
                                value={ratio}
                                onChange={(value) => {
                                    setRatio(value);
                                    setDirty(true);
                                }}
                            />
                        </TvField>
                        <TvField label="画面风格">
                            <Input
                                value={style}
                                placeholder="如：自然写实、复古胶片"
                                onChange={(event) => {
                                    setStyle(event.target.value);
                                    setDirty(true);
                                }}
                            />
                        </TvField>
                        <TvField label="导演风格与表演要求">
                            <textarea
                                rows={3}
                                value={direction}
                                placeholder="镜头节奏、光线、人物表演与空间关系"
                                onChange={(event) => {
                                    setDirection(event.target.value);
                                    setDirty(true);
                                }}
                            />
                        </TvField>
                        {(step === 1 || step === 3) && (
                            <>
                                <div className="tv-panel-divider" />
                                <TvField label="系统图像模型">
                                    <TvModelPicker generation={generation} capability="image" value={imageModel || generation.models.image[0] || ""} onChange={setImageModel} />
                                </TvField>
                                {step === 3 && (
                                    <TvField label="系统视频模型">
                                        <TvModelPicker generation={generation} capability="video" value={videoModel || generation.models.video[0] || ""} onChange={setVideoModel} />
                                    </TvField>
                                )}
                            </>
                        )}
                        {inbox.length > 0 && (
                            <div className="tv-incoming">
                                <h3>跨模块材料 · {inbox.length}</h3>
                                <p className="tv-muted">在资产步骤为角色绑定配音，或在镜头步骤采用画面。</p>
                                {inbox.map((item) => (
                                    <p key={item.inboxId}>
                                        {item.kind === "audio" ? "配音" : "画面"} · {item.name || "未命名材料"}
                                    </p>
                                ))}
                            </div>
                        )}
                    </div>
                    <div className="tv-control-footer">
                        {busy && <p role="status">{busy}…</p>}
                        {busy && (
                            <Button
                                onClick={() => {
                                    job.current?.abort();
                                    generation.cancel();
                                }}
                            >
                                取消当前操作
                            </Button>
                        )}
                        {step < 4 ? (
                            <Button type="primary" onClick={() => setStep(step + 1)}>
                                下一步：{DRAMA_STEPS[step + 1]}
                            </Button>
                        ) : (
                            <Button
                                type="primary"
                                icon={<Film size={14} />}
                                loading={rendering}
                                disabled={Boolean(busy) || rendering || !detail?.segments.length || activeSegments.length !== detail?.segments.length || detail.segments.some((item) => item.videoStatus === "stale")}
                                onClick={() =>
                                    void run("正在提交成片合成", async () => {
                                        const current = requireClean();
                                        const value = await composeDramaEpisode(current.projectId, current.detail.episode.id);
                                        setDetail(value);
                                        setNotice(value.episode.finalResourceId && !value.episode.finalStale ? "成片已就绪，可下载。" : "合成任务已提交，完成后会显示真实成片。");
                                    })
                                }
                            >
                                合成本集成片
                            </Button>
                        )}
                    </div>
                </aside>
            </div>
            <AppModal
                title="添加剧集"
                open={episodeForm}
                onCancel={() => setEpisodeForm(false)}
                footer={
                    <div className="tv-inline">
                        <Button onClick={() => setEpisodeForm(false)}>取消</Button>
                        <Button type="primary" disabled={Boolean(busy) || !newEpisodeText.trim()} onClick={() => appendEpisode(newEpisodeTitle, newEpisodeText)}>
                            添加剧集
                        </Button>
                    </div>
                }
            >
                <TvField label="集标题">
                    <Input value={newEpisodeTitle} onChange={(event) => setNewEpisodeTitle(event.target.value)} placeholder="可留空，按集号命名" maxLength={60} />
                </TvField>
                <TvField label="本集剧本">
                    <textarea rows={8} value={newEpisodeText} onChange={(event) => setNewEpisodeText(event.target.value)} maxLength={12000} />
                </TvField>
            </AppModal>
            <AppModal
                title="删除当前剧集"
                open={deleteOpen}
                onCancel={() => setDeleteOpen(false)}
                footer={
                    <div className="tv-inline">
                        <Button onClick={() => setDeleteOpen(false)}>取消</Button>
                        <Button
                            danger
                            type="primary"
                            disabled={Boolean(busy) || deleteConfirm.replace(/\s/g, "") !== `第${detail?.episode.number}集`}
                            onClick={() =>
                                void run("正在删除剧集", async () => {
                                    const current = requireSaved();
                                    await deleteDramaEpisode(current.projectId, current.detail.episode.id, deleteConfirm);
                                    setSummary(await getDrama(current.projectId));
                                    const next = summary?.episodes.find((item) => item.id !== episodeId);
                                    setEpisodeId(next?.id || "");
                                    setDeleteOpen(false);
                                    setNotice("当前剧集已删除。");
                                })
                            }
                        >
                            删除剧集
                        </Button>
                    </div>
                }
            >
                <p>删除后，本集分镜与采用版本将从短剧项目移除。请输入“第 {detail?.episode.number} 集”确认。</p>
                <Input aria-label="删除确认集号" value={deleteConfirm} onChange={(event) => setDeleteConfirm(event.target.value)} />
            </AppModal>
            <AppModal
                title="删除短剧项目？"
                open={Boolean(deleteDramaTarget)}
                onCancel={() => !deletingDrama && setDeleteDramaTarget(null)}
                footer={
                    <div className="tv-inline">
                        <Button disabled={deletingDrama} onClick={() => setDeleteDramaTarget(null)}>
                            取消
                        </Button>
                        <Button
                            danger
                            type="primary"
                            loading={deletingDrama}
                            onClick={async () => {
                                if (!deleteDramaTarget) return;
                                setDeletingDrama(true);
                                setError("");
                                try {
                                    const id = deleteDramaTarget.project.id;
                                    const removedName = deleteDramaTarget.project.name;
                                    await deleteDrama(id);
                                    setRecent((items) => items.filter((item) => item.project.id !== id));
                                    setDeleteDramaTarget(null);
                                    if (projectId === id) {
                                        setDirty(false);
                                        navigate(href(""));
                                    }
                                    setNotice(`已删除短剧「${removedName}」`);
                                } catch (cause) {
                                    setError(tvError(cause));
                                } finally {
                                    setDeletingDrama(false);
                                }
                            }}
                        >
                            删除
                        </Button>
                    </div>
                }
            >
                <p>删除「{deleteDramaTarget?.project.name || "未命名短剧"}」后无法恢复，包括所有剧集、分镜与角色资产。</p>
            </AppModal>
        </section>
    );
}
