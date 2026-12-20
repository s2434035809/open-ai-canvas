import { message } from "antd";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
    ArrowRight,
    Check,
    ChevronLeft,
    ChevronRight,
    Copy,
    Heart,
    ImagePlus,
    LoaderCircle,
    Play,
    Sparkles,
    Workflow,
    X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { MEIYE_COMMERCE_ROOT_PATH as ROOT } from "@/lib/meiye-commerce-routes";
import { KIND_DETAILS } from "@/pages/meiye-commerce/video/video-glyphs";
import { SYSTEM_WORKFLOWS } from "@/pages/shop/shop-canvas-workflows";
import { addChatFiles, updateChatDraft } from "@/pages/shop/shop-edits";
import {
    CANVAS_TEMPLATE_CATEGORIES,
    canvasTemplateCategoryLabel,
    canvasTemplateMediaUrl,
    listPublicCanvasTemplates,
    remixEcommerceWork,
    type CanvasTemplate,
} from "@/services/api/canvas-templates";
import {
    SHOWCASE_IMAGE_CASES,
    SHOWCASE_IMAGE_CATEGORIES,
    SHOWCASE_VIDEO_CASES,
    SHOWCASE_VIDEO_CATEGORIES,
    type ShowcaseImageCase,
    type ShowcaseVideoCase,
} from "./shop-showcase-data";
import "./shop-showcase-gallery.css";

/** 清理 `{argument name="..." default="..."}` 模板占位符，让用户点「做同款」时直接得到自然可读的提示词。 */
function cleanShowcasePrompt(raw: string): string {
    return raw.replace(/\{argument\s+[^}]*?default="([^"]*)"[^}]*\}/g, "$1");
}

function VideoShowcaseCard({ item, onOpen }: { item: ShowcaseVideoCase; onOpen: () => void }) {
    const videoRef = useRef<HTMLVideoElement>(null);
    return (
        <button
            type="button"
            className="sh-video-card"
            onClick={onOpen}
            onMouseEnter={() => void videoRef.current?.play().catch(() => undefined)}
            onMouseLeave={() => {
                if (!videoRef.current) return;
                videoRef.current.pause();
                videoRef.current.currentTime = 0;
            }}
        >
            <span className="sh-video-media">
                <img src={item.coverUrl} alt={item.title} loading="lazy" />
                <video ref={videoRef} src={item.videoUrl} muted loop playsInline preload="none" />
                <span className="sh-video-badge">{item.category}</span>
                <span className="sh-video-duration">
                    <Play className="size-3" />
                    {item.duration}
                </span>
            </span>
            <span className="sh-video-info">
                <strong>{item.title}</strong>
                <p>{item.description}</p>
                <span className="sh-video-meta">
                    <span>{item.date}</span>
                    <span>
                        <Heart className="size-3" />
                        {item.likes}
                    </span>
                </span>
            </span>
        </button>
    );
}

function PublicTemplateCard({ item, onOpen }: { item: CanvasTemplate; onOpen: () => void }) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const cover = canvasTemplateMediaUrl(item.coverThumbUrl || item.coverUrl);
    return (
        <button
            type="button"
            className="sh-case"
            onClick={onOpen}
            onMouseEnter={() => void videoRef.current?.play().catch(() => undefined)}
            onMouseLeave={() => {
                if (!videoRef.current) return;
                videoRef.current.pause();
                videoRef.current.currentTime = 0;
            }}
        >
            <span className="sh-case-media">
                {cover ? <img src={cover} alt={item.title} loading="lazy" /> : null}
                {item.videoUrl ? <video ref={videoRef} src={canvasTemplateMediaUrl(item.videoUrl)} muted loop playsInline preload="none" /> : null}
                {item.videoUrl ? (
                    <i className="sh-case-play">
                        <Play className="size-3" />
                    </i>
                ) : null}
                <span className="sh-case-use">一键同款</span>
            </span>
            <span className="sh-case-meta">
                <strong className="truncate">{item.title}</strong>
                <small>
                    <Heart className="size-3" /> {item.likeCount}
                </small>
            </span>
        </button>
    );
}

export function ShopShowcaseGallery({
    videoAvailable,
    onApplyImagePrompt,
}: {
    videoAvailable: boolean;
    onApplyImagePrompt: () => void;
}) {
    const navigate = useNavigate();
    const reduced = useReducedMotion();
    const [tab, setTab] = useState<"image" | "video" | "canvas">("image");
    const [filter, setFilter] = useState("全部");
    const [templates, setTemplates] = useState<CanvasTemplate[] | null>(null);
    const [activeImageIdx, setActiveImageIdx] = useState<number | null>(null);
    const [activeVideo, setActiveVideo] = useState<ShowcaseVideoCase | null>(null);
    const [copied, setCopied] = useState(false);
    const [addingRef, setAddingRef] = useState(false);
    const [remixingId, setRemixingId] = useState<string | null>(null);

    useEffect(() => {
        if (tab === "image" || templates !== null) return;
        const controller = new AbortController();
        listPublicCanvasTemplates({ pageSize: 100 }, controller.signal)
            .then((list) => setTemplates(list.items || []))
            .catch(() => !controller.signal.aborted && setTemplates([]));
        return () => controller.abort();
    }, [tab, templates]);

    const filteredImages = useMemo(
        () => (filter === "全部" ? SHOWCASE_IMAGE_CASES : SHOWCASE_IMAGE_CASES.filter((item) => item.category === filter)),
        [filter],
    );

    const filteredVideos = useMemo(
        () => (filter === "全部" ? SHOWCASE_VIDEO_CASES : SHOWCASE_VIDEO_CASES.filter((item) => item.category === filter)),
        [filter],
    );

    const publicVideoCases = useMemo(() => (templates || []).filter((item) => item.ecommerce), [templates]);
    const publicCanvasCases = useMemo(() => (templates || []).filter((item) => !item.ecommerce), [templates]);

    const featuredCanvasWorkflows = useMemo(
        () => SYSTEM_WORKFLOWS.filter((wf) => wf.cover || wf.coverThumbnail).slice(0, 12),
        [],
    );

    const canvasFilters = useMemo(() => {
        if (publicCanvasCases.length) {
            return [
                "全部",
                ...CANVAS_TEMPLATE_CATEGORIES.filter((c) => publicCanvasCases.some((item) => item.category === c.key)).map((c) => c.label),
            ];
        }
        return ["全部", "商品", "服饰"];
    }, [publicCanvasCases]);

    const activeImage = activeImageIdx !== null ? filteredImages[activeImageIdx] ?? null : null;

    useEffect(() => {
        if (activeImageIdx === null && !activeVideo) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setActiveImageIdx(null);
                setActiveVideo(null);
                return;
            }
            if (activeImageIdx !== null) {
                if (event.key === "ArrowLeft") setActiveImageIdx((i) => (i === null ? null : (i - 1 + filteredImages.length) % filteredImages.length));
                if (event.key === "ArrowRight") setActiveImageIdx((i) => (i === null ? null : (i + 1) % filteredImages.length));
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [activeImageIdx, activeVideo, filteredImages.length]);

    const copyText = async (text: string) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            message.success("提示词已复制");
            window.setTimeout(() => setCopied(false), 1600);
        } catch {
            message.error("复制失败，请手动复制");
        }
    };

    const doSameStyleImage = (item: ShowcaseImageCase) => {
        const cleaned = cleanShowcasePrompt(item.prompt);
        updateChatDraft((draft) => ({ ...draft, text: cleaned }));
        setActiveImageIdx(null);
        onApplyImagePrompt();
        message.success(`已填入「${item.title}」同款提示词`);
    };

    const useAsReference = async (item: ShowcaseImageCase) => {
        if (addingRef) return;
        setAddingRef(true);
        try {
            const response = await fetch(item.refImageUrl || item.imageUrl);
            const blob = await response.blob();
            const file = new File([blob], `${item.id}.webp`, { type: blob.type || "image/webp" });
            await addChatFiles([file]);
            setActiveImageIdx(null);
            onApplyImagePrompt();
            message.success("已添加为参考图");
        } catch {
            message.error("添加参考图失败，请重试");
        } finally {
            setAddingRef(false);
        }
    };

    const openPublicTemplate = async (item: CanvasTemplate) => {
        if (item.ecommerce) {
            if (!videoAvailable) {
                message.info("商品视频暂未开放");
                return;
            }
            if (remixingId) return;
            setRemixingId(item.id);
            try {
                const workRemix = await remixEcommerceWork(item.id);
                navigate(`${ROOT}/video`, { state: { videoFeature: "replace", workRemix } });
            } catch {
                navigate(`${ROOT}/video`, { state: { videoFeature: "replace", workPrompt: item.ecommerce.prompt } });
            } finally {
                setRemixingId(null);
            }
            return;
        }
        navigate(`${ROOT}/canvas`);
    };

    const shownWorkflows = featuredCanvasWorkflows.filter((wf) => filter === "全部" || wf.category === filter);
    const shownPublicCanvas = publicCanvasCases.filter((item) => filter === "全部" || canvasTemplateCategoryLabel(item.category) === filter);

    return (
        <section className="sh-showcase" aria-label="精选电商案例">
            <div className="sh-showcase-head">
                <div className="sh-showcase-tabs">
                    {(
                        [
                            ["image", "图片"],
                            ["video", "视频"],
                            ["canvas", "画布"],
                        ] as const
                    ).map(([value, label]) => (
                        <button
                            key={value}
                            type="button"
                            data-active={tab === value || undefined}
                            onClick={() => {
                                setTab(value);
                                setFilter("全部");
                            }}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                <button type="button" className="sh-case-center" onClick={() => navigate(`${ROOT}/works`)}>
                    我的作品 <ArrowRight className="size-3.5" aria-hidden />
                </button>
            </div>

            <div className="sh-showcase-subbar">
                <div className="sh-showcase-filters">
                    {(tab === "image" ? SHOWCASE_IMAGE_CATEGORIES : tab === "video" ? SHOWCASE_VIDEO_CATEGORIES : canvasFilters).map((label) => (
                        <button key={label} type="button" data-active={filter === label || undefined} onClick={() => setFilter(label)}>
                            {label}
                        </button>
                    ))}
                </div>
                <span className="sh-showcase-count">
                    {tab === "image"
                        ? `共 ${filteredImages.length} 组精选商业灵感`
                        : tab === "video"
                          ? `共 ${filteredVideos.length + publicVideoCases.length} 支精选带货案例`
                          : publicCanvasCases.length
                            ? `共 ${shownPublicCanvas.length} 套公开画布`
                            : `精选 ${shownWorkflows.length} / ${SYSTEM_WORKFLOWS.length} 套电商画布工作流`}
                </span>
            </div>

            {tab === "image" ? (
                <div className="sh-masonry">
                    {filteredImages.map((item, idx) => (
                        <button key={item.id} type="button" className="sh-masonry-card" onClick={() => setActiveImageIdx(idx)}>
                            <img src={item.imageUrl} alt={item.title} loading="lazy" />
                            <span className="sh-masonry-overlay">
                                <span className="sh-masonry-top">
                                    <span className="sh-masonry-cat">{item.category}</span>
                                    <span className="sh-masonry-like">
                                        <Heart className="size-3" />
                                        {item.likes}
                                    </span>
                                </span>
                                <span className="sh-masonry-foot">
                                    <span className="sh-masonry-title">{item.title}</span>
                                    <span className="sh-masonry-cta">做同款</span>
                                </span>
                            </span>
                        </button>
                    ))}
                </div>
            ) : tab === "video" ? (
                <>
                    <div className="sh-video-grid">
                        {filteredVideos.map((item) => (
                            <VideoShowcaseCard key={item.id} item={item} onOpen={() => setActiveVideo(item)} />
                        ))}
                    </div>
                    {publicVideoCases.length ? (
                        <div className="sh-case-grid">
                            {publicVideoCases.map((item) => (
                                <PublicTemplateCard
                                    key={item.id}
                                    item={{ ...item, title: `${item.title} · ${KIND_DETAILS[item.ecommerce?.replaceMode as keyof typeof KIND_DETAILS]?.title || "复刻"}` }}
                                    onOpen={() => void openPublicTemplate(item)}
                                />
                            ))}
                        </div>
                    ) : null}
                </>
            ) : templates === null ? (
                <p className="sh-case-empty">
                    <LoaderCircle className="size-4 animate-spin" />
                </p>
            ) : shownPublicCanvas.length ? (
                <div className="sh-case-grid">
                    {shownPublicCanvas.map((item) => (
                        <PublicTemplateCard key={item.id} item={item} onOpen={() => void openPublicTemplate(item)} />
                    ))}
                </div>
            ) : (
                <div className="sh-case-grid">
                    {shownWorkflows.map((wf) => (
                        <button key={wf.id} type="button" className="sh-case" onClick={() => navigate(`${ROOT}/canvas`)}>
                            <span className="sh-case-media">
                                <img src={wf.coverThumbnail || wf.cover} alt={wf.name} loading="lazy" />
                                <span className="sh-case-use">进入画布工作流</span>
                            </span>
                            <span className="sh-case-meta">
                                <strong className="truncate">{wf.name}</strong>
                                <small>{wf.category}</small>
                            </span>
                        </button>
                    ))}
                </div>
            )}

            {/* 图片案例详情与一键同款弹窗 */}
            <AnimatePresence>
                {activeImage ? (
                    <motion.div
                        className="sh-modal-backdrop"
                        initial={reduced ? false : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onPointerDown={(event) => event.target === event.currentTarget && setActiveImageIdx(null)}
                    >
                        <motion.div
                            className="sh-modal-card ms-scope"
                            role="dialog"
                            aria-modal="true"
                            aria-label={activeImage.title}
                            initial={reduced ? false : { scale: 0.96, y: 12 }}
                            animate={{ scale: 1, y: 0 }}
                            exit={reduced ? { opacity: 0 } : { scale: 0.96, y: 12 }}
                            transition={{ duration: 0.2 }}
                        >
                            <div className="sh-modal-stage">
                                <img src={activeImage.imageUrl} alt={activeImage.title} />
                                {filteredImages.length > 1 ? (
                                    <>
                                        <button
                                            type="button"
                                            className="sh-modal-nav is-prev"
                                            aria-label="上一张"
                                            onClick={() => setActiveImageIdx((i) => (i === null ? 0 : (i - 1 + filteredImages.length) % filteredImages.length))}
                                        >
                                            <ChevronLeft className="size-5" />
                                        </button>
                                        <button
                                            type="button"
                                            className="sh-modal-nav is-next"
                                            aria-label="下一张"
                                            onClick={() => setActiveImageIdx((i) => (i === null ? 0 : (i + 1) % filteredImages.length))}
                                        >
                                            <ChevronRight className="size-5" />
                                        </button>
                                        <span className="sh-modal-counter">
                                            {(activeImageIdx ?? 0) + 1} / {filteredImages.length}
                                        </span>
                                    </>
                                ) : null}
                            </div>

                            <div className="sh-modal-side">
                                <div className="sh-modal-top">
                                    <span className="sh-modal-brand">
                                        <Sparkles className="size-3.5" />
                                        Aklio 精选 · {activeImage.category}
                                    </span>
                                    <button type="button" className="sh-modal-close" aria-label="关闭详情" onClick={() => setActiveImageIdx(null)}>
                                        <X className="size-4" />
                                    </button>
                                </div>

                                <div className="sh-modal-title">
                                    <h3>{activeImage.title}</h3>
                                    <p>
                                        {activeImage.date} · 精选开源商业灵感 · ❤ {activeImage.likes}
                                    </p>
                                </div>

                                <div className="sh-modal-prompt-wrap">
                                    <div className="sh-modal-prompt-head">
                                        <span>图片提示词</span>
                                        <button type="button" className="sh-modal-copy-btn" onClick={() => void copyText(cleanShowcasePrompt(activeImage.prompt))}>
                                            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                                            {copied ? "已复制" : "复制"}
                                        </button>
                                    </div>
                                    <div className="sh-modal-prompt creation-scrollbar">{cleanShowcasePrompt(activeImage.prompt)}</div>
                                </div>

                                <div className="sh-modal-specs">
                                    <span className="sh-modal-ref">
                                        <img src={activeImage.refImageUrl} alt="" />
                                        智能参考
                                    </span>
                                    <span className="sh-modal-chip">{activeImage.model}</span>
                                    <span className="sh-modal-chip">{activeImage.aspectRatio}</span>
                                    <span className="sh-modal-chip">{activeImage.quality.toUpperCase()}</span>
                                </div>

                                <div className="sh-modal-actions">
                                    <button type="button" className="sh-modal-btn-primary" onClick={() => doSameStyleImage(activeImage)}>
                                        <Sparkles className="size-4" />
                                        做同款
                                    </button>
                                    <button type="button" className="sh-modal-btn-secondary" disabled={addingRef} onClick={() => void useAsReference(activeImage)}>
                                        <ImagePlus className="size-3.5" />
                                        {addingRef ? "上传中…" : "用作参考图"}
                                    </button>
                                    <button
                                        type="button"
                                        className="sh-modal-btn-secondary"
                                        onClick={() => {
                                            setActiveImageIdx(null);
                                            navigate(`${ROOT}/canvas`);
                                        }}
                                    >
                                        <Workflow className="size-3.5" />
                                        在画布中编辑
                                    </button>
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                ) : null}
            </AnimatePresence>

            {/* 视频案例 1080P 影院播放与同款创作弹窗 */}
            <AnimatePresence>
                {activeVideo ? (
                    <motion.div
                        className="sh-modal-backdrop"
                        initial={reduced ? false : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onPointerDown={(event) => event.target === event.currentTarget && setActiveVideo(null)}
                    >
                        <motion.div
                            className="sh-cinema-card ms-scope"
                            role="dialog"
                            aria-modal="true"
                            aria-label={activeVideo.title}
                            initial={reduced ? false : { scale: 0.96, y: 12 }}
                            animate={{ scale: 1, y: 0 }}
                            exit={reduced ? { opacity: 0 } : { scale: 0.96, y: 12 }}
                            transition={{ duration: 0.2 }}
                        >
                            <div className="sh-cinema-playlist creation-scrollbar">
                                {SHOWCASE_VIDEO_CASES.map((v) => (
                                    <button key={v.id} type="button" className="sh-cinema-thumb" data-active={v.id === activeVideo.id || undefined} onClick={() => setActiveVideo(v)}>
                                        <img src={v.coverUrl} alt="" />
                                        <span>{v.title}</span>
                                    </button>
                                ))}
                            </div>
                            <div className="sh-cinema-body">
                                <div className="sh-cinema-player">
                                    <video key={activeVideo.videoUrl} src={activeVideo.videoUrl} poster={activeVideo.coverUrl} controls autoPlay playsInline />
                                </div>
                                <div className="sh-modal-side">
                                    <div className="sh-modal-top">
                                        <span className="sh-modal-brand">{activeVideo.category} · 1080P</span>
                                        <button type="button" className="sh-modal-close" aria-label="关闭视频" onClick={() => setActiveVideo(null)}>
                                            <X className="size-4" />
                                        </button>
                                    </div>
                                    <div className="sh-modal-title">
                                        <h3>{activeVideo.title}</h3>
                                        <p>
                                            {activeVideo.date} · 时长 {activeVideo.duration} · ❤ {activeVideo.likes}
                                        </p>
                                    </div>
                                    <div className="sh-modal-prompt-wrap">
                                        <div className="sh-modal-prompt-head">
                                            <span>创意拆解与脚本方向</span>
                                            <button type="button" className="sh-modal-copy-btn" onClick={() => void copyText(activeVideo.description)}>
                                                <Copy className="size-3.5" />
                                                复制脚本
                                            </button>
                                        </div>
                                        <div className="sh-modal-prompt">{activeVideo.description}</div>
                                    </div>
                                    <div className="sh-modal-actions">
                                        <button
                                            type="button"
                                            className="sh-modal-btn-primary"
                                            onClick={() => {
                                                setActiveVideo(null);
                                                if (videoAvailable) navigate(`${ROOT}/script`);
                                                else message.info("商品视频暂未开放");
                                            }}
                                        >
                                            <Sparkles className="size-4" />
                                            用「{activeVideo.category}」创作
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </section>
    );
}
