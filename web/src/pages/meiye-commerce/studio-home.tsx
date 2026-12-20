import { message } from "antd";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { ArrowUp, ArrowUpRight, Clapperboard, Expand, LoaderCircle, Shrink, Sparkles } from "lucide-react";
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { MEIYE_COMMERCE_ROOT_PATH as ROOT } from "@/lib/meiye-commerce-routes";
import { useTryOn } from "@/pages/meiye-commerce/tryon/use-tryon";
import { BRAIN_NAME } from "@/pages/shop/script/script-brain";
import { ShopComposer } from "@/pages/shop/shop-composer";
import { SHOP_MARKET, useShopFunction, useShopScope } from "@/pages/shop/shop-context";
import { SHOP_IMAGE_FUNCTIONS } from "@/pages/shop/shop-functions";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { useUserStore } from "@/stores/use-user-store";
import { MeiyeCommerceFrame } from "./commerce-frame";
import { ShopShowcaseGallery } from "./shop-showcase-gallery";

import "@/pages/meiye-commerce/composer.css";
import "@/pages/meiye-commerce/output-gallery.css";
import "@/pages/shop/shop-home.css";
import "@/styles/studio-subpages-miora.css";

const LazyHomeVideoComposer = lazy(() => import("./studio-home-video-composer").then((mod) => ({ default: mod.HomeVideoComposer })));

type HomeMode = "image" | "video";
const MODE_KEY = "meiye.shop.home.mode";

const TOOLS = [
    { key: "chat", hint: "多图对话生成" },
    { key: "outfit", hint: "服装一键试穿" },
    { key: "background", hint: "替换图片场景" },
    { key: "upscale", hint: "提升分辨率" },
    { key: "cutout", hint: "导出透明 PNG" },
    { key: "repaint", hint: "读图后重新绘制" },
    { key: "inpaint", hint: "涂抹指定区域" },
    { key: "detail", hint: "生成商品详情页" },
];

function readMode(): HomeMode {
    try {
        return window.localStorage.getItem(MODE_KEY) === "video" ? "video" : "image";
    } catch {
        return "image";
    }
}

export default function MeiyeCommerceHome() {
    const userId = useUserStore((state) => state.user?.id);
    if (!userId) return null;
    return (
        <MeiyeCommerceFrame>
            <MeiyeShopHome />
        </MeiyeCommerceFrame>
    );
}

function MeiyeShopHome() {
    const navigate = useNavigate();
    const reduced = useReducedMotion();
    const scope = useShopScope();
    const rawBrand = useAppearanceStore((state) => state.appearance.brandName);
    const brand = !rawBrand || rawBrand === "影策" ? "Aklio" : rawBrand;
    const features = useUserStore((state) => state.features);
    const videoAvailable = features.ecommerceEnabled && features.ecommerceVideoEnabled;
    const { fn, mode: shopMode, chat, allowed, pick } = useShopFunction();
    const tryOn = useTryOn({ scope, fn, market: SHOP_MARKET });

    const [mode, setMode] = useState<HomeMode>(() => (readMode() === "video" && videoAvailable ? "video" : "image"));
    const [expanded, setExpanded] = useState(false);
    const [toolTab, setToolTab] = useState<"tools" | "video">("tools");
    const [capsule, setCapsule] = useState(false);

    const page = useRef<HTMLDivElement>(null);
    const composer = useRef<HTMLDivElement>(null);
    const videoTextarea = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        if (!videoAvailable && mode === "video") setMode("image");
    }, [videoAvailable, mode]);

    useEffect(() => {
        try {
            window.localStorage.setItem(MODE_KEY, mode);
        } catch {
            /* 忽略存储受限 */
        }
    }, [mode]);

    // 输入框滚出视野、且正在往下滑时出现底部胶囊；往上滑收起。
    useEffect(() => {
        const node = page.current;
        if (!node) return;
        let last = node.scrollTop;
        const onScroll = () => {
            const top = node.scrollTop;
            const box = composer.current?.getBoundingClientRect();
            const root = node.getBoundingClientRect();
            const hidden = box ? box.bottom < root.top + 8 : top > 360;
            if (!hidden || top < last - 2) setCapsule(false);
            else if (top > last + 2) setCapsule(true);
            last = top;
        };
        node.addEventListener("scroll", onScroll, { passive: true });
        return () => node.removeEventListener("scroll", onScroll);
    }, []);

    useEffect(() => {
        if (!expanded) return;
        const escape = (event: KeyboardEvent) => {
            if (event.key === "Escape" && !(event.target instanceof Element && event.target.closest('[role="dialog"]'))) setExpanded(false);
        };
        document.addEventListener("keydown", escape);
        return () => document.removeEventListener("keydown", escape);
    }, [expanded]);

    const focusComposer = () => {
        page.current?.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
        setCapsule(false);
        window.setTimeout(() => {
            const area = mode === "video" ? videoTextarea.current : composer.current?.querySelector<HTMLTextAreaElement>("textarea");
            area?.focus();
        }, 420);
    };

    const runImageTool = (key: string) => {
        if (key === "detail") return navigate(`${ROOT}/detail`);
        const item = SHOP_IMAGE_FUNCTIONS.find((entry) => entry.key === key);
        if (!item) return;
        if (item.board) {
            navigate(`${ROOT}/image`);
            message.info(`点开任意一张生成图，在对照台下方的工具条里使用「${item.label}」`);
            return;
        }
        if (!item.fn || (item.fn !== "chat" && !allowed.includes(item.fn))) {
            message.info(`「${item.label}」即将上线`);
            return;
        }
        pick(item.fn);
        setMode("image");
        page.current?.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
    };

    const applyImageShowcasePrompt = () => {
        pick("chat");
        setMode("image");
        focusComposer();
    };

    const composerNode = (
        <div ref={composer} className="sh-composer" data-expanded={expanded || undefined}>
            <button type="button" className="sh-expand" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)} aria-label={expanded ? "收起输入框" : "放大输入框"} title={expanded ? "收起" : "放大"}>
                {expanded ? <Shrink className="size-4" aria-hidden /> : <Expand className="size-4" aria-hidden />}
            </button>
            <AnimatePresence mode="wait" initial={false}>
                <motion.div
                    key={mode}
                    className="sh-composer-body"
                    initial={reduced ? false : { opacity: 0, y: 8, filter: "blur(4px)" }}
                    animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                    exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
                    transition={{ duration: 0.22 }}
                >
                    {mode === "image" ? (
                        <ShopComposer
                            managed
                            state={tryOn}
                            allowed={allowed}
                            mode={shopMode}
                            onPickFunction={pick}
                            onSubmitted={() => {
                                message.success("已提交，可在「作品」或「生图」中查看生成结果");
                            }}
                        />
                    ) : videoAvailable ? (
                        <Suspense
                            fallback={
                                <div className="sh-disabled">
                                    <LoaderCircle className="size-4 animate-spin inline mr-2" />
                                    正在加载{BRAIN_NAME}视频创作面板…
                                </div>
                            }
                        >
                            <LazyHomeVideoComposer textareaRef={videoTextarea} />
                        </Suspense>
                    ) : (
                        <div className="sh-disabled">商品视频暂未开放</div>
                    )}
                </motion.div>
            </AnimatePresence>
        </div>
    );

    return (
        <div ref={page} className="sp-page sh-home sh-home-aklio ms-scope">
            <div className="sh-dots" aria-hidden />
            <div className="miora-studio-page-backdrop sh-aklio-backdrop" aria-hidden="true">
                <video className="miora-studio-hero-media is-light" src="/studio/aklio-hero-ecommerce.mp4" poster="/studio/aklio-hero-ecommerce.jpg" autoPlay loop muted playsInline preload="metadata" disablePictureInPicture />
                <video className="miora-studio-hero-media is-dark" src="/studio/aklio-hero-ecommerce-dark.mp4" poster="/studio/aklio-hero-ecommerce-dark.jpg" autoPlay loop muted playsInline preload="metadata" disablePictureInPicture />
            </div>

            <div className="miora-studio-shell sh-aklio-shell">
                <section className="sh-hero">
                    <div className="miora-studio-hero-copy">
                        <h1 className="miora-studio-title">
                            让灵感变成流量
                            <br />
                            <span className="is-accent">赋能电商增长</span>
                        </h1>
                        <p className="miora-studio-subtitle">
                            {mode === "video"
                                ? `上传商品图或参考视频，交给 ${brand} ${BRAIN_NAME} 自动提炼卖点、写分镜并生成爆款带货短片。`
                                : `上传商品图或参考图，用 ${brand} 电商工作台一键完成主图、换装、详情页与高清精修。`}
                        </p>
                    </div>
                    <div className="sh-mode-bar">
                        <LayoutGroup id="sh-mode">
                            <span className="sh-mode" role="tablist" aria-label="创作类型">
                                {(
                                    [
                                        ["image", "生图", Sparkles],
                                        ["video", "视频", Clapperboard],
                                    ] as const
                                ).map(([value, label, Icon]) => (
                                    <button key={value} type="button" role="tab" aria-selected={mode === value} data-active={mode === value || undefined} onClick={() => setMode(value)}>
                                        {mode === value ? <motion.i layoutId="sh-mode-pill" className="sh-mode-pill" transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 36 }} /> : null}
                                        <span>
                                            <Icon className="sh-mode-icon size-3.5" aria-hidden />
                                            {label}
                                        </span>
                                    </button>
                                ))}
                            </span>
                        </LayoutGroup>
                    </div>
                    {expanded ? <div className="sh-composer-slot" /> : composerNode}
                </section>

                <section className="sh-tools">
                    <header>
                        {(
                            [
                                ["tools", "推荐工具"],
                                ["video", "做视频"],
                            ] as const
                        ).map(([value, label]) => (
                            <button key={value} type="button" data-active={toolTab === value || undefined} onClick={() => setToolTab(value)}>
                                {label}
                            </button>
                        ))}
                    </header>
                    <AnimatePresence mode="wait">
                        <motion.div key={toolTab} className="sh-tool-grid" data-video-only={toolTab === "video" || undefined} initial={reduced ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                            <button type="button" className="sh-feature is-brain" onClick={() => (videoAvailable ? navigate(`${ROOT}/script`) : message.info("商品视频暂未开放"))}>
                                <img src="/shop-covers/fashion.webp" alt="" />
                                <span className="sh-feature-shade" />
                                <span className="sh-feature-tag">AI 全链路</span>
                                <span className="sh-feature-arrow" aria-hidden>
                                    <ArrowUpRight className="size-3.5" />
                                </span>
                                <strong>
                                    <i className="sh-feature-spark" />
                                    {BRAIN_NAME}
                                </strong>
                                <small>上传商品图，让 AI 识别卖点、写脚本、一键出片</small>
                            </button>
                            <button type="button" className="sh-feature is-replicate" onClick={() => (videoAvailable ? navigate(`${ROOT}/video`, { state: { videoFeature: "replace" } }) : message.info("商品视频暂未开放"))}>
                                <img src="/shop-covers/watch.webp" alt="" />
                                <span className="sh-feature-shade" />
                                <span className="sh-feature-tag">爆款同款</span>
                                <span className="sh-feature-arrow" aria-hidden>
                                    <ArrowUpRight className="size-3.5" />
                                </span>
                                <strong>深度复刻</strong>
                                <small>爆款视频照着拍，商品、人物、背景一起换</small>
                            </button>
                            {toolTab === "tools" ? (
                                <div className="sh-tiles">
                                    {TOOLS.map((tile, index) => (
                                        <motion.button
                                            key={tile.key}
                                            type="button"
                                            className="sh-tile"
                                            onClick={() => runImageTool(tile.key)}
                                            initial={reduced ? false : { opacity: 0, y: 6 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ delay: 0.03 + index * 0.025 }}
                                            whileTap={reduced ? undefined : { scale: 0.96, transition: { duration: 0.12 } }}
                                        >
                                            <span className="sh-tile-cover">
                                                <img src={`/shop-covers/${tile.key}.webp`} alt="" width={112} height={112} />
                                            </span>
                                            <span className="sh-tile-copy">
                                                <strong>{tile.key === "detail" ? "详情图" : SHOP_IMAGE_FUNCTIONS.find((item) => item.key === tile.key)?.label}</strong>
                                                <small>{tile.hint}</small>
                                            </span>
                                        </motion.button>
                                    ))}
                                </div>
                            ) : null}
                        </motion.div>
                    </AnimatePresence>
                </section>

                <ShopShowcaseGallery videoAvailable={videoAvailable} onApplyImagePrompt={applyImageShowcasePrompt} />
            </div>

            <AnimatePresence>
                {capsule && !expanded ? (
                    <motion.button
                        type="button"
                        className="sh-capsule"
                        onClick={focusComposer}
                        initial={reduced ? false : { opacity: 0, y: 30, scale: 0.9, filter: "blur(8px)", x: "-50%" }}
                        animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)", x: "-50%" }}
                        exit={{ opacity: 0, y: 24, scale: 0.94, filter: "blur(6px)", x: "-50%" }}
                        transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    >
                        <span className="sh-capsule-spark" aria-hidden />
                        <span className="sh-capsule-text">{mode === "video" ? "描述想要的视频，上传商品图就能出片，输入 @ 引用素材" : chat ? "描述你要的画面，可上传参考图，输入 @ 引用图片" : "上传商品图，描述想要的效果"}</span>
                        <span className="sh-capsule-go">
                            <ArrowUp className="size-4" />
                        </span>
                    </motion.button>
                ) : null}
            </AnimatePresence>

            <AnimatePresence>
                {expanded ? (
                    <motion.div className="sh-expanded" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onPointerDown={(event) => event.target === event.currentTarget && setExpanded(false)}>
                        <motion.div className="sh-expanded-inner" initial={reduced ? false : { scale: 0.94, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: "spring", stiffness: 320, damping: 30 }}>
                            {composerNode}
                        </motion.div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}
