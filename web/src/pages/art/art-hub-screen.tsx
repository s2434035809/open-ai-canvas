import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWorkspaceMobileSheet, WorkspaceResponsivePanel } from "@/components/ui/product/workspace-mobile-sheet";
import {
    AlarmClock,
    ArrowUp,
    Blocks,
    Bookmark,
    Bot,
    Box,
    Brain,
    Check,
    ChevronDown,
    ChevronRight,
    Copy,
    Crop,
    Edit3,
    Eraser,
    Expand,
    FileSearch,
    FolderOpen,
    Gift,
    Globe,
    Heart,
    Home,
    Image as ImageIcon,
    Info,
    Layers,
    LayoutGrid,
    Lightbulb,
    List,
    MessageSquare,
    Move,
    Palette,
    Paperclip,
    Play,
    Plus,
    RotateCw,
    ScanEye,
    ScrollText,
    Search,
    Share2,
    ShoppingBag,
    SlidersHorizontal,
    Sparkles,
    Trash2,
    Type,
    Upload,
    User,
    Video,
    WandSparkles,
    X,
} from "lucide-react";
import { Link, useNavigate } from "react-router";

import { captureVideoFrames } from "@/lib/canvas/canvas-video-frame";
import { createDesignDocument as createBlankDesignDocument } from "@/lib/design/document";
import { designModelOptionLabel, designModelsByCapability } from "@/pages/design/shared/capabilities";
import { useDesignHandoffStore } from "@/pages/design/shared/use-design-handoff-store";
import { createDesignDocument as createRemoteDesignDocument, deleteDesignDocument, getDesignDocument, listDesignDocuments, type DesignDocumentSummary } from "@/services/api/design";
import { clipWebpage, designMediaProxyUrl, type ClippedWebpageResult } from "@/services/api/design-integrations";
import { listAddedSkills, listSkills, type Skill } from "@/services/api/skills";
import { ArtClipperInstallModal } from "./art-clipper-modal";
import { useClipperExtensionStatus } from "./use-clipper-extension-status";
import { usePinterestFeed } from "./use-pinterest-feed";
import { useConfigStore, useEffectiveConfig } from "@/stores/use-config-store";
import { useGlobalAgentStore } from "@/stores/use-global-agent-store";
import { useUserStore } from "@/stores/use-user-store";
import {
    BrandKitMoodboardShowcase,
    CAMPAIGN_SPOTLIGHT_CARDS,
    CLIPPER_PROMO_URL,
    CommissionTemplateArt,
    IconClipperBox,
    IconSmileyAgent,
    IconThreeShapes,
    LOVART_SHOWCASE_ITEMS,
    LOVART_SKILLS_ITEMS,
    PROFILE_COVER_URL,
    type SkillExampleAsset,
    ToolCardVisual,
    XiaoyingPixelGhost,
} from "./art-lovart-visuals";
import { skillAccent, skillGlyph } from "@/pages/skills/skill-catalog";
import { BUILTIN_LOVART_SKILLS, computeXiaoyingLevel, OFFICIAL_COMMISSION_TEMPLATES, useArtXiaoyingStore, type ArtCategorizedAsset } from "./art-xiaoying-memory-store";
import "./art-hub.css";
import "@/styles/studio-subpages-miora.css";

export type ArtHubSection = "home" | "projects" | "skills" | "assets" | "profile" | "schedules" | "xiaoying";

const ART_QUICK_LINKS = [
    { to: "/art/canvas", title: "新建空白画板", detail: "自由排版与绘制", image: "sys-creative-layers.jpg" },
    { to: "/art/projects", title: "我的画板", detail: "继续编辑项目", image: "sys-web-ui.jpg" },
    { to: "/art/skills", title: "技能库", detail: "选择设计技能", image: "sys-brand-craft.jpg" },
    { to: "/art/assets", title: "素材库", detail: "管理品牌素材", image: "assets-bento-moodboard.webp" },
];

const SKILL_CATEGORY_OPTIONS = [
    { id: "For you", label: "推荐" },
    { id: "drama", label: "影视短剧" },
    { id: "E-commerce", label: "电商设计" },
    { id: "Branding", label: "品牌识别" },
    { id: "Social Media", label: "社交媒体" },
    { id: "Website", label: "网页与界面" },
    { id: "Ads & Creative", label: "广告与创意" },
] as const;

const SKILL_GLYPH_GRADIENTS: Record<string, string> = {
    blue: "linear-gradient(135deg, #1d4ed8 0%, #0ea5e9 100%)",
    orange: "linear-gradient(135deg, #c2410c 0%, #f59e0b 100%)",
    pink: "linear-gradient(135deg, #be185d 0%, #f43f5e 100%)",
    green: "linear-gradient(135deg, #047857 0%, #10b981 100%)",
    violet: "linear-gradient(135deg, #6d28d9 0%, #a855f7 100%)",
    cyan: "linear-gradient(135deg, #0e7490 0%, #06b6d4 100%)",
};

function classifySystemSkillCategory(sk: Skill): string {
    const text = `${sk.skillName || ""} ${sk.description || ""} ${sk.tag || ""}`.toLowerCase();
    if (sk.tag === "ecommerce" || /(电商|商品|主图|详情页|直播|大促|amazon|带货|套图|产品)/.test(text)) return "E-commerce";
    if (/(品牌|logo|标志|包装|名片|视觉识别|品牌插画|角色设定|世界观)/.test(text)) return "Branding";
    if (/(网站|网页|官网|ui|前端|横幅|banner|落地页|界面)/.test(text)) return "Website";
    if (sk.tag === "drama" || sk.tag === "audio" || /(短剧|分镜|剧本|导演|编剧|微表情|叙事|故事开发|成片|配音|演员|影视)/.test(text)) return "drama";
    if (sk.tag === "social" || /(小红书|社媒|自媒体|tiktok|instagram|信息流|封面|爆款)/.test(text)) return "Social Media";
    return "Ads & Creative";
}

const STRICT_PACK_COVERS: ReadonlyArray<{ pattern: RegExp; url: string }> = [
    { pattern: /^(?:ai\s*表演实验室|ai演员微表情导演)/i, url: "/lovart-assets/sys-pack-actor.jpg" },
    { pattern: /(?:分镜语法|故事板|分镜故事板)/i, url: "/lovart-assets/sys-pack-storyboard.jpg" },
    { pattern: /^(?:剧本工业化机器|剧本撰写)/i, url: "/lovart-assets/sys-pack-script.jpg" },
    { pattern: /(?:相声手艺|脱口秀手艺)/i, url: "/lovart-assets/sys-pack-comedy.jpg" },
    { pattern: /(?:视听理论基础|混剪|剪辑)/i, url: "/lovart-assets/sys-pack-editing.jpg" },
    { pattern: /(?:15秒视觉特效|视觉提示词工程|vfx)/i, url: "/lovart-assets/sys-pack-vfx.jpg" },
    { pattern: /(?:角色锻造工坊|角色设计)/i, url: "/lovart-assets/sys-pack-character.jpg" },
    { pattern: /^徽标材质探索器$/i, url: "/lovart-assets/sys-brand-craft.jpg" },
    { pattern: /^物品样机$/i, url: "/lovart-assets/tool-mockup.webp" },
    { pattern: /^amazon\s*a\+\s*内容$/i, url: "/lovart-assets/sys-ecommerce-suite.jpg" },
];

const CATEGORY_STUDIO_META: Record<string, { badge: string; gradient: string; accent: string; tags: string[] }> = {
    drama: { badge: "影视导演工坊", gradient: "linear-gradient(145deg, #1b1829 0%, #121216 62%, #1d1522 100%)", accent: "#a855f7", tags: ["分镜与叙事", "工作流规范"] },
    "E-commerce": { badge: "电商增长引擎", gradient: "linear-gradient(145deg, #16202c 0%, #121216 62%, #13221f 100%)", accent: "#38bdf8", tags: ["商品主视觉", "转化组件"] },
    Branding: { badge: "品牌识别工坊", gradient: "linear-gradient(145deg, #241b16 0%, #121216 62%, #231d13 100%)", accent: "#f59e0b", tags: ["视觉规范", "系统延展"] },
    "Social Media": { badge: "社媒爆款工坊", gradient: "linear-gradient(145deg, #271521 0%, #121216 62%, #1f1426 100%)", accent: "#f43f5e", tags: ["封面构图", "平台适配"] },
    Website: { badge: "数字界面工坊", gradient: "linear-gradient(145deg, #132127 0%, #121216 62%, #151b29 100%)", accent: "#06b6d4", tags: ["首屏版式", "UI 系统"] },
    "Ads & Creative": { badge: "视觉创意工坊", gradient: "linear-gradient(145deg, #191d28 0%, #121216 62%, #1d1924 100%)", accent: "#818cf8", tags: ["广告概念", "提示词工艺"] },
};

/**
 * Only return a photographic cover when a curated domain illustration matches the skill 1:1 (each bespoke asset consumed at most once).
 * Never assign unrelated fashion/perfume/billboard images as generic fallbacks!
 */
function resolveSkillGeneratedCover(title: string, _category: string, usedCounts?: Map<string, number>): string {
    const t = title.trim();
    for (const rule of STRICT_PACK_COVERS) {
        if (!rule.pattern.test(t)) continue;
        if (!usedCounts) return rule.url;
        if ((usedCounts.get(rule.url) ?? 0) === 0) {
            usedCounts.set(rule.url, 1);
            return rule.url;
        }
    }
    return "";
}

function isReliableSkillUrl(u: string): boolean {
    const trimmed = u.trim();
    if (!trimmed) return false;
    // raw.githubusercontent.com 404s and vlabvod.com 403 hotlink-blocked streams must not trigger mismatched fallbacks
    if (/raw\.githubusercontent\.com|vlabvod\.com|example\.invalid/i.test(trimmed)) return false;
    return true;
}

function resolveSkillCoverMedia(sk: Skill): { url: string; type: "image" | "video" } {
    const imgItem = sk.showcaseMedia?.find((item) => item.type === "image" && isReliableSkillUrl(item.showcaseUrl || ""));
    if (imgItem?.showcaseUrl) return { url: imgItem.showcaseUrl.trim(), type: "image" };
    const vidItem = sk.showcaseMedia?.find((item) => isReliableSkillUrl(item.showcaseUrl || ""));
    if (vidItem?.showcaseUrl) {
        const u = vidItem.showcaseUrl.trim();
        const isVid = vidItem.type === "video" || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(u);
        return { url: u, type: isVid ? "video" : "image" };
    }
    return { url: "", type: "image" };
}

function SkillBlueprintCover({ title, subtitle, category, size = "card" }: { title: string; subtitle?: string; category: string; size?: "card" | "modal" }) {
    const meta = CATEGORY_STUDIO_META[category] || CATEGORY_STUDIO_META["Ads & Creative"]!;
    const glyph = skillGlyph(title);
    const isModal = size === "modal";
    return (
        <div
            style={{
                width: "100%",
                height: "100%",
                background: meta.gradient,
                position: "relative",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                padding: isModal ? "24px 26px" : "14px 16px",
                color: "#f4f4f5",
                overflow: "hidden",
                boxSizing: "border-box",
            }}
        >
            <div
                aria-hidden="true"
                style={{
                    position: "absolute",
                    inset: 0,
                    backgroundImage: "radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)",
                    backgroundSize: isModal ? "18px 18px" : "14px 14px",
                    opacity: 0.45,
                    pointerEvents: "none",
                }}
            />
            <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span
                    style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: isModal ? 11.5 : 10.5,
                        fontWeight: 600,
                        padding: isModal ? "3px 10px" : "2px 8px",
                        borderRadius: 999,
                        background: "rgba(255,255,255,0.07)",
                        border: `1px solid ${meta.accent}44`,
                        color: "#e4e4e7",
                    }}
                >
                    <span style={{ width: 6, height: 6, borderRadius: 999, background: meta.accent }} />
                    {meta.badge}
                </span>
                <span
                    style={{
                        width: isModal ? 34 : 26,
                        height: isModal ? 34 : 26,
                        borderRadius: 8,
                        background: `${meta.accent}24`,
                        border: `1px solid ${meta.accent}55`,
                        color: "#ffffff",
                        display: "grid",
                        placeItems: "center",
                        fontSize: isModal ? 15 : 12,
                        fontWeight: 700,
                        flexShrink: 0,
                    }}
                >
                    {glyph}
                </span>
            </div>

            <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: isModal ? 8 : 5 }}>
                <div
                    style={{
                        fontSize: isModal ? 22 : 15,
                        fontWeight: 700,
                        lineHeight: 1.25,
                        letterSpacing: "-0.01em",
                        color: "#ffffff",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                    }}
                >
                    {title}
                </div>
                {subtitle ? (
                    <div
                        style={{
                            fontSize: isModal ? 13 : 11.5,
                            lineHeight: 1.45,
                            color: "rgba(255,255,255,0.68)",
                            display: "-webkit-box",
                            WebkitLineClamp: isModal ? 3 : 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                        }}
                    >
                        {subtitle}
                    </div>
                ) : null}
            </div>

            <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                {meta.tags.map((tag) => (
                    <span
                        key={tag}
                        style={{
                            fontSize: isModal ? 11 : 10,
                            padding: isModal ? "3px 9px" : "2px 7px",
                            borderRadius: 6,
                            background: "rgba(0,0,0,0.34)",
                            border: "1px solid rgba(255,255,255,0.1)",
                            color: "rgba(255,255,255,0.75)",
                        }}
                    >
                        {tag}
                    </span>
                ))}
            </div>
        </div>
    );
}

function ArtSkillThumb({
    title,
    subtitle,
    category,
    coverUrl,
    fallbackCover,
    coverType = "image",
    variant = "mini",
}: {
    title: string;
    subtitle?: string;
    category: string;
    coverUrl?: string;
    fallbackCover?: string;
    coverType?: "image" | "video";
    variant?: "mini" | "card";
}) {
    const [failed, setFailed] = useState(false);
    const [fallbackFailed, setFallbackFailed] = useState(false);
    useEffect(() => {
        setFailed(false);
        setFallbackFailed(false);
    }, [coverUrl, title, category]);

    const generatedCover = fallbackCover || "";
    const showPrimary = Boolean(coverUrl && !failed);
    const isVideoSrc = Boolean(coverUrl && /\.(mp4|webm|mov|m4v|m3u8)(\?|$)/i.test(coverUrl));

    if (variant === "mini") {
        const imgSrc = showPrimary && !isVideoSrc ? coverUrl : !fallbackFailed ? generatedCover : "";
        if (imgSrc) {
            return (
                <img
                    src={imgSrc}
                    alt=""
                    loading="lazy"
                    onError={() => {
                        if (imgSrc === coverUrl) setFailed(true);
                        else setFallbackFailed(true);
                    }}
                    style={{ width: 34, height: 34, borderRadius: 8, objectFit: "cover", flexShrink: 0, background: "#141418" }}
                />
            );
        }
        const catMeta = CATEGORY_STUDIO_META[category] || CATEGORY_STUDIO_META["Ads & Creative"]!;
        return (
            <span
                style={{
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    background: catMeta.gradient,
                    border: `1px solid ${catMeta.accent}55`,
                    color: catMeta.accent,
                    display: "grid",
                    placeItems: "center",
                    flexShrink: 0,
                }}
            >
                <ScrollText size={16} strokeWidth={1.9} />
            </span>
        );
    }

    if (showPrimary && coverType === "video" && isVideoSrc) {
        return <video src={coverUrl} poster={generatedCover || undefined} muted playsInline preload="metadata" onError={() => setFailed(true)} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />;
    }
    const cardSrc = showPrimary ? coverUrl : !fallbackFailed ? generatedCover : "";
    if (cardSrc) {
        return (
            <img
                src={cardSrc}
                alt={title}
                loading="eager"
                decoding="async"
                onError={() => {
                    if (cardSrc === coverUrl) setFailed(true);
                    else setFallbackFailed(true);
                }}
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
        );
    }
    return <SkillBlueprintCover title={title} subtitle={subtitle} category={category} size="card" />;
}

const TAB_PROMPTS = ["让小影设计一张美丽的婚礼海报", "创建一个温馨的咖啡厅风格菜单海报", "规划一套高转化的精品香氛电商品牌套图", "设计一张现代东方美学茶叶礼盒实物样机与排版封面"];

const MORE_TOOLS_LIST = [
    { id: "quick-edit", label: "快捷编辑", icon: WandSparkles },
    { id: "erase", label: "智能消除", icon: Eraser },
    { id: "crop", label: "裁剪", icon: Crop },
    { id: "outpaint", label: "扩图改比例", icon: Expand },
    { id: "color", label: "调色", icon: SlidersHorizontal },
    { id: "edit-text", label: "改文字", icon: Type },
    { id: "multi-angle", label: "多角度", icon: Box },
    { id: "vectorize", label: "矢量化", icon: Sparkles },
    { id: "move-subject", label: "移动位置", icon: Move },
    { id: "flip-rotate", label: "翻转与旋转", icon: RotateCw },
    { id: "split-layers", label: "拆分图层", icon: Layers },
    { id: "gif", label: "GIF动图", icon: Video },
] as const;

export function ArtHubScreen({ initialSection = "home" }: { initialSection?: ArtHubSection }) {
    const navigate = useNavigate();
    const user = useUserStore((s) => s.user);
    const config = useEffectiveConfig();
    const imageModels = useMemo(() => designModelsByCapability(config, "image"), [config]);
    const videoModels = useMemo(() => designModelsByCapability(config, "video"), [config]);

    const memoryStore = useArtXiaoyingStore();
    const xiaoyingLevel = useMemo(() => computeXiaoyingLevel(memoryStore), [memoryStore]);

    const [projects, setProjects] = useState<DesignDocumentSummary[]>([]);
    const [loadingProjects, setLoadingProjects] = useState(true);
    const [projectViewMode, setProjectViewMode] = useState<"grid" | "list">("grid");

    // Home states
    const [heroPrompt, setHeroPrompt] = useState("");
    const [showStickyComposer, setShowStickyComposer] = useState(false);
    const [stickyPlusOpen, setStickyPlusOpen] = useState(false);
    const [promptIdx, setPromptIdx] = useState(0);
    const [moreToolsOpen, setMoreToolsOpen] = useState(false);
    const [homeFeedTab, setHomeFeedTab] = useState<"explore" | "assets" | "clipper" | "pinterest">("explore");
    const [exploreFilter, setExploreFilter] = useState("For you");
    const [activeHeroCatPanel, setActiveHeroCatPanel] = useState<string | null>(null);
    const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
    const [modelPopoverTab, setModelPopoverTab] = useState<"image" | "video">("image");
    const [autoModelPref, setAutoModelPref] = useState(true);
    const [plusMenuOpen, setPlusMenuOpen] = useState(false);
    const [plusSubmenu, setPlusSubmenu] = useState<"skills" | "connectors" | "assets" | null>(null);
    const setHoveredPlusSubmenu = (submenu: typeof plusSubmenu) => {
        if (window.matchMedia("(min-width: 761px) and (hover: hover)").matches) {
            setPlusSubmenu(submenu);
        }
    };
    const [heroSkillSearch, setHeroSkillSearch] = useState("");
    const [heroSkillCategory, setHeroSkillCategory] = useState<string>("all");
    const [heroSkillsExpanded, setHeroSkillsExpanded] = useState(false);
    const [addedSkills, setAddedSkills] = useState<Skill[]>([]);
    const [librarySkills, setLibrarySkills] = useState<Skill[]>([]);
    const [createdYingceSkills, setCreatedYingceSkills] = useState<Skill[]>([]);
    const [selectedHeroSkill, setSelectedHeroSkill] = useState<{
        id: string;
        title: string;
        subtitle?: string;
        prompt: string;
        coverUrl?: string;
        backendSkillId?: string;
        workflowBrief?: string;
    } | null>(null);
    const [heroAttachments, setHeroAttachments] = useState<Array<{ id: string; name: string; url: string }>>([]);
    const heroUploadInputRef = useRef<HTMLInputElement | null>(null);
    const heroTextareaRef = useRef<HTMLTextAreaElement | null>(null);
    const heroSheetContainer = useWorkspaceMobileSheet(true, heroTextareaRef);

    // Skills states
    const [skillTab, setSkillTab] = useState<"explore" | "favorites" | "personal">("explore");
    const [skillCategory, setSkillCategory] = useState("For you");
    const [skillSearchOpen, setSkillSearchOpen] = useState(false);
    const [skillSearch, setSkillSearch] = useState("");
    const [skillCreateMenuOpen, setSkillCreateMenuOpen] = useState(false);
    const [newSkillModal, setNewSkillModal] = useState(false);
    const [skillForm, setSkillForm] = useState({ name: "", category: "Branding", description: "", promptTemplate: "" });

    // My Assets Split-Pane states (1:1 Inline Structured Editor matching Image 3)
    const [assetTab, setAssetTab] = useState<"brand" | "character" | "product" | "custom">("brand");
    const [selectedBrandKitId, setSelectedBrandKitId] = useState<string | null>(null);
    const [editingHubKitId, setEditingHubKitId] = useState<string | null>(null);
    const [editingHubCatId, setEditingHubCatId] = useState<string | null>(null);
    const [hubFontPickerOpen, setHubFontPickerOpen] = useState(false);
    const [newBrandModal, setNewBrandModal] = useState(false);
    const [brandForm, setBrandForm] = useState({ name: "", tagline: "", c1: "#e9fb82", c2: "#2e3b0b", c3: "#18181b", headingFont: "PingFang SC" });
    const hubKitLogoRef = useRef<HTMLInputElement | null>(null);
    const hubKitPhotoRef = useRef<HTMLInputElement | null>(null);

    // Home 4-Tabs Interactive states (`探索 | 我的素材 | 灵感采集 | Pinterest`)
    const [homeAssetSubTab, setHomeAssetSubTab] = useState<"brand" | "character" | "product" | "custom">("brand");
    const [homeClipUrl, setHomeClipUrl] = useState("");
    const [homeClipLoading, setHomeClipLoading] = useState(false);
    const [homeClipError, setHomeClipError] = useState("");
    const [homeClippedResult, setHomeClippedResult] = useState<ClippedWebpageResult | null>(null);
    const [hubClipperModalOpen, setHubClipperModalOpen] = useState(false);
    const hubClipperStatus = useClipperExtensionStatus();
    const { query: homePinQuery, setQuery: setHomePinQuery, resultQuery: homePinResultQuery, pins: homePins, loading: homePinLoading, error: homePinError, search: handleHomePinSearch } = usePinterestFeed(homeFeedTab === "pinterest");

    // Two-Column Skill Pre-flight Launch Modal (`Image 5: 海报设计 / 开始制作`)
    const [skillLaunchModal, setSkillLaunchModal] = useState<{
        id: string;
        title: string;
        subtitle: string;
        category?: string;
        author: string;
        uses: string;
        saves: number;
        coverUrl: string;
        coverType: "image" | "video";
        examples: SkillExampleAsset[];
        prompt: string;
        maxUpload: number;
        uploadHint: string;
        workflowBrief: string;
        backendSkillId?: string;
    } | null>(null);
    const [skillPreviewIdx, setSkillPreviewIdx] = useState(0);
    const [skillModalMediaFailed, setSkillModalMediaFailed] = useState(false);
    useEffect(() => {
        setSkillModalMediaFailed(false);
    }, [skillLaunchModal?.id, skillPreviewIdx]);
    const [skillUploadedFiles, setSkillUploadedFiles] = useState<Array<{ name: string; dataUrl: string }>>([]);
    const [skillExtraNote, setSkillExtraNote] = useState("");
    const [skillDragOver, setSkillDragOver] = useState(false);
    const skillUploadInputRef = useRef<HTMLInputElement | null>(null);

    // Profile states
    const [profileTab, setProfileTab] = useState<"works" | "skills">("works");
    const [publishedDocIds, setPublishedDocIds] = useState<string[]>([]);
    const [pickWorkModal, setPickWorkModal] = useState(false);

    // Design Commission Modal (1:1 matching 08_schedules_new_modal.png)
    const [newCommissionModal, setNewCommissionModal] = useState(false);
    const [commissionForm, setCommissionForm] = useState({
        title: "",
        prompt: "",
        scheduleType: "daily" as "daily" | "weekly" | "once",
        scheduleTime: "09:00",
        weekday: "周一",
        pushTarget: "new",
        creditCap: "",
    });

    // Xiaoying Persona states
    const [learnedTab, setLearnedTab] = useState<"memories" | "skills" | "logs">("memories");
    const [profileEditorOpen, setProfileEditorOpen] = useState(false);
    const [profileDraft, setProfileDraft] = useState(memoryStore.profileNote);

    const mainScrollRef = useRef<HTMLElement | null>(null);
    const toolUploadInputRef = useRef<HTMLInputElement | null>(null);
    const pendingToolIdRef = useRef<string>("");
    const portfolioInputRef = useRef<HTMLInputElement | null>(null);
    const categorizedAssetInputRef = useRef<HTMLInputElement | null>(null);

    const refreshProjects = useCallback(async () => {
        setLoadingProjects(true);
        try {
            const res = await listDesignDocuments();
            const artDocs = res.items.filter((item) => !item.subModule || item.subModule === "art");
            setProjects(artDocs);
        } catch {
            setProjects([]);
        } finally {
            setLoadingProjects(false);
        }
    }, []);

    const refreshGlobalSkills = useCallback(() => {
        void Promise.allSettled([listAddedSkills(), listSkills({ scope: "created", pageSize: 200, sort: "updated" }), listSkills({ scope: "mine", pageSize: 200, sort: "updated" }), listSkills({ scope: "public", pageSize: 200, sort: "popular" })]).then(
            ([addedRes, createdRes, mineRes, publicRes]) => {
                if (addedRes.status === "fulfilled") setAddedSkills(addedRes.value.skills || []);
                if (createdRes.status === "fulfilled") setCreatedYingceSkills(createdRes.value.skills || []);
                const mergedLib: Skill[] = [];
                const seenIds = new Set<string>();
                for (const src of [createdRes, mineRes, publicRes]) {
                    if (src.status !== "fulfilled") continue;
                    for (const sk of src.value.skills || []) {
                        if (seenIds.has(sk.skillId)) continue;
                        seenIds.add(sk.skillId);
                        mergedLib.push(sk);
                    }
                }
                if (mergedLib.length > 0) setLibrarySkills(mergedLib);
            },
        );
    }, []);

    useEffect(() => {
        void refreshProjects();
        refreshGlobalSkills();
        const onSkillsChanged = () => refreshGlobalSkills();
        window.addEventListener("canvas-skills-changed", onSkillsChanged);
        window.addEventListener("focus", onSkillsChanged);
        return () => {
            window.removeEventListener("canvas-skills-changed", onSkillsChanged);
            window.removeEventListener("focus", onSkillsChanged);
        };
    }, [refreshGlobalSkills, refreshProjects]);

    const mergedHeroSkills = useMemo(() => {
        const list: Array<{
            id: string;
            title: string;
            subtitle: string;
            prompt: string;
            coverUrl: string;
            fallbackCover?: string;
            coverType: "image" | "video";
            examples: SkillExampleAsset[];
            category: string;
            badge: string;
            isAdded?: boolean;
            author?: string;
            uses?: string;
            saves?: number;
            maxUpload?: number;
            uploadHint?: string;
            workflowBrief?: string;
            backendSkillId?: string;
        }> = [];
        const seen = new Set<string>();
        const seenTitles = new Set<string>();
        // Pre-seed cover usage counts with LOVART_SKILLS_ITEMS so backend/builtin skills pick fresh uncolliding covers first
        const usedCoverCounts = new Map<string, number>();
        LOVART_SKILLS_ITEMS.forEach((sk) => {
            if (sk.coverUrl) usedCoverCounts.set(sk.coverUrl, (usedCoverCounts.get(sk.coverUrl) ?? 0) + 1);
        });
        const pushUnique = (item: (typeof list)[number]) => {
            const idKey = item.id.toLowerCase();
            const normTitle = item.title.trim().toLowerCase();
            if (seen.has(idKey) || (normTitle && seenTitles.has(normTitle))) return;
            seen.add(idKey);
            if (normTitle) seenTitles.add(normTitle);
            list.push(item);
        };

        memoryStore.personalSkills.forEach((ps) => {
            const genCover = resolveSkillGeneratedCover(ps.name, ps.category || "Branding", usedCoverCounts);
            pushUnique({
                id: ps.id,
                title: ps.name,
                subtitle: ps.description || ps.category || "个人创建技能",
                prompt: ps.promptTemplate || ps.name,
                coverUrl: genCover,
                fallbackCover: genCover,
                coverType: "image",
                examples: [{ type: "image", url: genCover }],
                category: "custom",
                badge: "我的",
                author: "我创建的",
                uses: "1",
                saves: 0,
                maxUpload: 5,
                uploadHint: "上传参考图片或设计素材（最多 5 张）",
                workflowBrief: ps.promptTemplate || ps.description || `执行「${ps.name}」创作工作流`,
            });
        });

        LOVART_SKILLS_ITEMS.forEach((sk) => {
            pushUnique({
                id: sk.id,
                title: sk.title,
                subtitle: sk.subtitle,
                prompt: sk.prompt,
                coverUrl: sk.coverUrl,
                fallbackCover: sk.coverUrl,
                coverType: sk.mediaType,
                examples: sk.examples ? [...sk.examples] : [{ type: sk.mediaType, url: sk.coverUrl }],
                category: sk.category,
                badge: "精选",
                isAdded: true,
                author: sk.author,
                uses: sk.uses,
                saves: sk.saves,
                maxUpload: sk.maxUpload ?? 5,
                uploadHint: sk.uploadHint,
                workflowBrief: sk.workflowBrief,
            });
        });

        const builtinCatMap: Record<string, string> = { 电商: "E-commerce", 品牌: "Branding", 社交媒体: "Social Media", 网站: "Website", 创意: "Ads & Creative" };
        BUILTIN_LOVART_SKILLS.forEach((sk) => {
            const cat = builtinCatMap[sk.category] || "Branding";
            const genCover = resolveSkillGeneratedCover(sk.name, cat, usedCoverCounts);
            pushUnique({
                id: sk.id,
                title: sk.name,
                subtitle: sk.description,
                prompt: sk.prompt,
                coverUrl: genCover,
                fallbackCover: genCover || undefined,
                coverType: "image",
                examples: genCover ? [{ type: "image", url: genCover }] : [],
                category: cat,
                badge: "内置",
                author: "影策内置",
                uses: "100+",
                saves: 24,
                maxUpload: 5,
                uploadHint: "上传相关参考素材（最多 5 张）",
                workflowBrief: sk.prompt,
            });
        });

        [...createdYingceSkills, ...addedSkills, ...librarySkills].forEach((sk) => {
            const media = resolveSkillCoverMedia(sk);
            const cat = classifySystemSkillCategory(sk);
            const strictCover = media.url ? "" : resolveSkillGeneratedCover(sk.skillName, cat, usedCoverCounts);
            const isMineCreated = Boolean(sk.isOwner || createdYingceSkills.some((c) => c.skillId === sk.skillId));
            if (media.url && media.type === "image") {
                usedCoverCounts.set(media.url, (usedCoverCounts.get(media.url) ?? 0) + 1);
            }
            const rawExamples: SkillExampleAsset[] = (sk.showcaseMedia || [])
                .filter((m) => isReliableSkillUrl(m.showcaseUrl || ""))
                .map((m) => ({
                    type: m.type === "video" || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(m.showcaseUrl) ? ("video" as const) : ("image" as const),
                    url: m.showcaseUrl.trim(),
                }));
            const resolvedCover = media.url || strictCover;
            const examples: SkillExampleAsset[] = rawExamples.length > 0 ? rawExamples : resolvedCover ? [{ type: "image", url: resolvedCover }] : [];
            pushUnique({
                id: sk.skillId,
                title: sk.skillName,
                subtitle: sk.description || sk.tag || "影策系统技能",
                prompt: `使用「${sk.skillName}」技能执行创作`,
                coverUrl: resolvedCover,
                fallbackCover: strictCover || undefined,
                coverType: media.url ? media.type : "image",
                examples,
                category: cat,
                badge: isMineCreated ? "自建" : sk.isAdded ? "已添加" : "系统",
                isAdded: Boolean(sk.isAdded || isMineCreated),
                author: sk.effectiveUser?.name || "影策官方",
                uses: String(sk.addedCount || 0),
                saves: sk.likeCount || 0,
                maxUpload: 5,
                uploadHint: "上传与该技能匹配的参考图、主体图或素材（最多 5 张）",
                workflowBrief: sk.instruction?.trim() || sk.description?.trim() || `按「${sk.skillName}」系统技能规范完成设计创作`,
                backendSkillId: sk.skillId,
            });
        });

        return list;
    }, [addedSkills, createdYingceSkills, librarySkills, memoryStore.personalSkills]);

    // Curated 6 boutique showcase skills per category for Home Explore ("用 Skill 快速开始", "只填精品展示就好")
    const boutiqueHomeSkills = useMemo(() => {
        const scoreBoutique = (item: (typeof mergedHeroSkills)[number]) => {
            let s = 0;
            if (item.coverUrl) s += 80;
            if (item.badge === "精选") s += 50;
            if (item.coverUrl && item.coverType === "image") s += 30;
            if (item.isAdded) s += 20;
            if (item.badge === "已添加") s += 15;
            if (item.category === "custom") s -= 20;
            return s;
        };
        const candidates = mergedHeroSkills.filter((s) => s.category !== "custom" && (exploreFilter === "For you" || s.category === exploreFilter));
        return [...candidates].sort((a, b) => scoreBoutique(b) - scoreBoutique(a)).slice(0, 6);
    }, [exploreFilter, mergedHeroSkills]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setPlusMenuOpen(false);
                setPlusSubmenu(null);
                setModelPopoverOpen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    useEffect(() => {
        const timer = window.setInterval(() => setPromptIdx((i) => (i + 1) % TAB_PROMPTS.length), 5000);
        return () => window.clearInterval(timer);
    }, []);

    useEffect(() => {
        const onClipPush = (event: MessageEvent) => {
            const data = event.data as { type?: string; items?: Array<{ url?: string; name?: string }>; pageTitle?: string; pageUrl?: string } | null;
            if (!data || data.type !== "yingce:clipper-push" || !Array.isArray(data.items) || !data.items.length) return;
            const storeMem = useArtXiaoyingStore.getState();
            let added = 0;
            data.items.slice(0, 12).forEach((entry, idx) => {
                const rawUrl = entry.url?.trim();
                if (!rawUrl) return;
                const safeUrl = (typeof window !== "undefined" && rawUrl.startsWith(window.location.origin)) || rawUrl.startsWith("data:") || rawUrl.startsWith("/api/") ? rawUrl : designMediaProxyUrl(rawUrl);
                const label = entry.name?.trim() || `${data.pageTitle || "网页采集"} ${idx + 1}`;
                storeMem.addClippedImage({ url: safeUrl, title: label, sourceUrl: data.pageUrl || rawUrl });
                added += 1;
            });
            if (added > 0) {
                setHomeFeedTab("clipper");
            }
        };
        window.addEventListener("message", onClipPush);
        return () => window.removeEventListener("message", onClipPush);
    }, []);

    const createAndOpenProject = useCallback(
        async (options?: { title?: string; prompt?: string; tool?: string; skill?: string }) => {
            if (heroAttachments.length > 0 && !sessionStorage.getItem("yingce:art:skill-launch-refs")) {
                sessionStorage.setItem("yingce:art:skill-launch-refs", JSON.stringify(heroAttachments.map((a) => ({ url: a.url, name: a.name }))));
            }
            const docTitle = options?.title?.trim() || "Untitled";
            try {
                const doc = createBlankDesignDocument(docTitle);
                doc.pages[0] = { ...doc.pages[0]!, name: "页面 1", width: 1024, height: 1024, background: "transparent" };
                doc.metadata = { subModule: "art", comments: [], doodles: [] };
                const saved = await createRemoteDesignDocument({
                    title: docTitle,
                    description: "创意画板无限画布工程",
                    coverUrl: "",
                    pageCount: doc.pages.length,
                    doc,
                });
                const qs = new URLSearchParams();
                if (options?.prompt) qs.set("prompt", options.prompt);
                if (options?.tool) qs.set("tool", options.tool);
                if (options?.skill) qs.set("skill", options.skill);
                const suffix = qs.toString() ? `?${qs.toString()}` : "";
                navigate(`/art/canvas/${encodeURIComponent(saved.id)}${suffix}`);
            } catch {
                const qs = new URLSearchParams({ new: "1" });
                if (options?.prompt) qs.set("prompt", options.prompt);
                if (options?.tool) qs.set("tool", options.tool);
                if (options?.skill) qs.set("skill", options.skill);
                navigate(`/art/canvas?${qs.toString()}`);
            }
        },
        [heroAttachments, navigate],
    );

    const submitHeroComposer = useCallback(() => {
        const topic = heroPrompt.trim();
        if (selectedHeroSkill) {
            try {
                sessionStorage.setItem(
                    "yingce:art:skill-launch-payload",
                    JSON.stringify({
                        id: selectedHeroSkill.id,
                        backendSkillId: selectedHeroSkill.backendSkillId,
                        title: selectedHeroSkill.title,
                        prompt: selectedHeroSkill.prompt,
                        workflowBrief: selectedHeroSkill.workflowBrief || selectedHeroSkill.subtitle || selectedHeroSkill.prompt,
                    }),
                );
            } catch {
                /* ignore */
            }
            const combinedPrompt = topic ? `${selectedHeroSkill.prompt}\n\n具体要求：${topic}` : selectedHeroSkill.prompt;
            void createAndOpenProject({
                title: (topic || selectedHeroSkill.title).slice(0, 18) || "Untitled",
                prompt: combinedPrompt,
                skill: selectedHeroSkill.backendSkillId || selectedHeroSkill.id,
            });
            return;
        }
        const p = topic || TAB_PROMPTS[promptIdx];
        void createAndOpenProject({ title: p?.slice(0, 18) || "Untitled", prompt: p });
    }, [createAndOpenProject, heroPrompt, promptIdx, selectedHeroSkill]);

    const videoUploadInputRef = useRef<HTMLInputElement | null>(null);

    const handleLaunchTool = (toolId: string) => {
        pendingToolIdRef.current = toolId;
        if (toolId === "extend-video") {
            videoUploadInputRef.current?.click();
            return;
        }
        toolUploadInputRef.current?.click();
    };

    const handleToolFileChosen = async (file: File | undefined) => {
        const toolId = pendingToolIdRef.current || "quick-edit";
        if (toolId === "extend-video") {
            if (file && file.type.startsWith("video/")) {
                try {
                    const { frames } = await captureVideoFrames(file, [999_999_999]);
                    const last = frames[0];
                    if (last?.blob) {
                        const dataUrl = await new Promise<string>((resolve) => {
                            const r = new FileReader();
                            r.onload = () => resolve(typeof r.result === "string" ? r.result : "");
                            r.readAsDataURL(last.blob);
                        });
                        if (dataUrl) {
                            sessionStorage.setItem("yingce:art:extend-video-handoff", JSON.stringify({ lastFrameDataUrl: dataUrl, fileName: file.name }));
                        }
                    }
                } catch {
                    /* graceful fallback if video codec unsupported */
                }
                const videoUrl = URL.createObjectURL(file);
                useDesignHandoffStore.getState().send("art", [{ kind: "video", name: file.name, file, url: videoUrl }], "art");
            }
            await createAndOpenProject({ title: file ? `${file.name.replace(/\.[^.]+$/, "")} 续写` : "视频延长", tool: "extend-video" });
            return;
        }
        if (file) {
            const url = URL.createObjectURL(file);
            let dataUrl: string | undefined;
            if (file.type.startsWith("image/") && file.size <= 14 * 1024 * 1024) {
                dataUrl = await new Promise<string | undefined>((resolve) => {
                    const r = new FileReader();
                    r.onload = () => resolve(typeof r.result === "string" ? r.result : undefined);
                    r.onerror = () => resolve(undefined);
                    r.readAsDataURL(file);
                });
            }
            const dims = await new Promise<{ width?: number; height?: number }>((resolve) => {
                const probe = new Image();
                probe.onload = () => resolve({ width: probe.naturalWidth || undefined, height: probe.naturalHeight || undefined });
                probe.onerror = () => resolve({});
                probe.src = dataUrl || url;
            });
            useDesignHandoffStore.getState().send("art", [{ kind: "image", name: file.name, file, url, dataUrl, width: dims.width, height: dims.height }], "art");
        }
        await createAndOpenProject({ title: file ? file.name.replace(/\.[^.]+$/, "") : "Untitled", tool: toolId });
    };

    const handlePortfolioUpload = async (file: File | undefined) => {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = typeof reader.result === "string" ? reader.result : "";
            const img = new Image();
            img.onload = () => {
                const c = document.createElement("canvas");
                c.width = 24;
                c.height = 24;
                const ctx = c.getContext("2d");
                const palette = ["#18181b", "#e4e4e7", "#3b82f6"];
                if (ctx) {
                    ctx.drawImage(img, 0, 0, 24, 24);
                    const px1 = ctx.getImageData(4, 4, 1, 1).data;
                    const px2 = ctx.getImageData(12, 12, 1, 1).data;
                    const px3 = ctx.getImageData(20, 20, 1, 1).data;
                    const toHex = (p: Uint8ClampedArray) => `#${[p[0], p[1], p[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
                    palette[0] = toHex(px1);
                    palette[1] = toHex(px2);
                    palette[2] = toHex(px3);
                }
                const ratioLabel = img.width > img.height ? "横版宽幅构图" : img.height > img.width ? "竖版海报构图" : "方版均衡构图";
                memoryStore.addPortfolioItem({
                    fileName: file.name,
                    previewUrl: dataUrl,
                    palette,
                    styleSummary: `${ratioLabel}（${img.width}×${img.height}），克制视觉留白与主次对比层级`,
                });
            };
            img.src = dataUrl;
        };
        reader.readAsDataURL(file);
    };

    const handleCategorizedUpload = (file: File | undefined, category: ArtCategorizedAsset["category"]) => {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === "string") {
                memoryStore.addCategorizedAsset({
                    category,
                    name: file.name.replace(/\.[^.]+$/, ""),
                    url: reader.result,
                });
            }
        };
        reader.readAsDataURL(file);
    };

    const displayName = user?.displayName || user?.username || "创作者";
    const activeBrandKit = memoryStore.brandKits.find((k) => k.id === selectedBrandKitId) || memoryStore.brandKits[0] || null;

    const formatZhDate = (iso: string) => {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return "近期更新";
        return `更新于 ${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
    };

    const filteredShowcase = useMemo(() => LOVART_SHOWCASE_ITEMS.filter((item) => exploreFilter === "For you" || item.category === exploreFilter), [exploreFilter]);

    const openSkillPreFlight = useCallback(
        (item: {
            id: string;
            title: string;
            subtitle?: string;
            category?: string;
            author?: string;
            uses?: string;
            saves?: number;
            coverUrl: string;
            coverType?: "image" | "video";
            examples?: ReadonlyArray<SkillExampleAsset>;
            prompt: string;
            maxUpload?: number;
            uploadHint?: string;
            workflowBrief?: string;
            backendSkillId?: string;
        }) => {
            const ownExamples: SkillExampleAsset[] =
                item.examples && item.examples.length > 0
                    ? item.examples.filter((ex) => Boolean(ex.url?.trim()) && isReliableSkillUrl(ex.url))
                    : item.coverUrl && isReliableSkillUrl(item.coverUrl)
                      ? [{ type: item.coverType || "image", url: item.coverUrl }]
                      : [];
            setSkillLaunchModal({
                id: item.id,
                title: item.title,
                subtitle: item.subtitle || "从概念构思到商业级成品一键交付",
                category: item.category,
                author: item.author || "影策官方",
                uses: item.uses || "3.2k",
                saves: item.saves ?? 1024,
                coverUrl: item.coverUrl && isReliableSkillUrl(item.coverUrl) ? item.coverUrl : ownExamples[0]?.url || "",
                coverType: item.coverType || ownExamples[0]?.type || "image",
                examples: ownExamples,
                prompt: item.prompt,
                maxUpload: item.maxUpload ?? 5,
                uploadHint: item.uploadHint || `最多上传 ${item.maxUpload ?? 5} 张，每张不超过 10 MB`,
                workflowBrief: item.workflowBrief || item.subtitle || item.prompt,
                backendSkillId: item.backendSkillId,
            });
            setSkillPreviewIdx(0);
            setSkillUploadedFiles([]);
            setSkillExtraNote("");
        },
        [],
    );

    const handleSkillFilesAdd = useCallback(
        (fileList: FileList | File[] | null) => {
            const limit = skillLaunchModal?.maxUpload ?? 5;
            const files = Array.from(fileList || []).filter((f) => f.type.startsWith("image/") && f.size <= 10 * 1024 * 1024);
            if (!files.length) return;
            files.forEach((file) => {
                const reader = new FileReader();
                reader.onload = () => {
                    if (typeof reader.result === "string") {
                        setSkillUploadedFiles((prev) => (prev.length >= limit ? prev : [...prev, { name: file.name, dataUrl: reader.result as string }]));
                    }
                };
                reader.readAsDataURL(file);
            });
        },
        [skillLaunchModal?.maxUpload],
    );

    const handleHomeClipFetch = useCallback(
        async (rawUrl = homeClipUrl) => {
            const trimmed = rawUrl.trim();
            if (!trimmed) return;
            setHomeClipLoading(true);
            setHomeClipError("");
            try {
                const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
                const res = await clipWebpage(normalized);
                setHomeClippedResult(res);
            } catch (err) {
                setHomeClipError(err instanceof Error ? err.message : "网页图片抓取失败，请检查链接是否可访问");
            } finally {
                setHomeClipLoading(false);
            }
        },
        [homeClipUrl],
    );

    return (
        <div
            className="lovart-hub-shell"
            data-testid="lovart-art-hub"
            onClick={() => {
                setPlusMenuOpen(false);
                setPlusSubmenu(null);
                setModelPopoverOpen(false);
                setStickyPlusOpen(false);
            }}
        >
            <input
                ref={videoUploadInputRef}
                type="file"
                accept="video/*"
                hidden
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    void handleToolFileChosen(f);
                }}
            />
            <input
                ref={heroUploadInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    e.target.value = "";
                    files.slice(0, 6).forEach((file) => {
                        const reader = new FileReader();
                        reader.onload = () => {
                            const url = typeof reader.result === "string" ? reader.result : "";
                            if (url) {
                                setHeroAttachments((prev) => [...prev, { id: `${Date.now()}-${Math.random()}`, name: file.name, url }]);
                            }
                        };
                        reader.readAsDataURL(file);
                    });
                }}
            />
            <input
                ref={toolUploadInputRef}
                type="file"
                accept="image/*,video/*"
                hidden
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    void handleToolFileChosen(f);
                }}
            />
            <input
                ref={portfolioInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    void handlePortfolioUpload(f);
                }}
            />
            <input
                ref={categorizedAssetInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (assetTab !== "brand") handleCategorizedUpload(f, assetTab);
                }}
            />

            {/* Integrated Top Sub-Navigation Bar inside Main Workspace Shell */}
            <header className="lovart-hub-topbar" aria-label="创意画板导航">
                <nav className="lovart-hub-top-tabs">
                    <Link to="/art" className={`lovart-hub-top-tab ${initialSection === "home" ? "is-active" : ""}`}>
                        <Home size={14} strokeWidth={1.9} />
                        <span>首页</span>
                    </Link>
                    <Link to="/art/projects" className={`lovart-hub-top-tab ${initialSection === "projects" ? "is-active" : ""}`}>
                        <FolderOpen size={14} strokeWidth={1.9} />
                        <span>项目</span>
                    </Link>
                    <Link to="/art/skills" className={`lovart-hub-top-tab ${initialSection === "skills" ? "is-active" : ""}`}>
                        <ScrollText size={14} strokeWidth={1.9} />
                        <span>技能</span>
                    </Link>
                    <Link to="/art/assets" className={`lovart-hub-top-tab ${initialSection === "assets" ? "is-active" : ""}`}>
                        <IconThreeShapes size={14} />
                        <span>我的素材</span>
                    </Link>
                    <Link to="/art/profile" className={`lovart-hub-top-tab ${initialSection === "profile" ? "is-active" : ""}`}>
                        <User size={14} strokeWidth={1.9} />
                        <span>个人主页</span>
                    </Link>
                    <Link to="/art/schedules" className={`lovart-hub-top-tab ${initialSection === "schedules" ? "is-active" : ""}`}>
                        <AlarmClock size={14} strokeWidth={1.9} />
                        <span>设计委托</span>
                    </Link>
                    <Link to="/art/xiaoying" className={`lovart-hub-top-tab ${initialSection === "xiaoying" ? "is-active" : ""}`}>
                        <Bot size={14} strokeWidth={1.9} />
                        <span>小影</span>
                        <span className="lovart-lv-badge">Beta</span>
                    </Link>
                </nav>

                <div className="lovart-hub-top-actions">
                    {projects.slice(0, 1).map((doc) => (
                        <button key={doc.id} type="button" className="lovart-recent-chip-btn" title={`继续编辑：${doc.title || "Untitled"}`} onClick={() => navigate(`/art/canvas/${encodeURIComponent(doc.id)}`)}>
                            <span style={{ opacity: 0.55 }}>最近</span>
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{doc.title || "Untitled"}</span>
                        </button>
                    ))}
                    <button type="button" className="lovart-top-new-btn" title="新建项目" aria-label="新建项目" onClick={() => void createAndOpenProject()}>
                        <Plus size={15} strokeWidth={2.2} />
                        <span>新建项目</span>
                    </button>
                </div>
            </header>

            {/* Right Main Content */}
            <main
                ref={mainScrollRef}
                className={`lovart-hub-main ${initialSection === "home" ? "miora-studio-page creation-scrollbar" : initialSection === "assets" ? "is-flush" : ""}`}
                onScroll={(e) => {
                    if (initialSection === "home") {
                        setShowStickyComposer(e.currentTarget.scrollTop > 320);
                    }
                }}
            >
                {/* ==================== 1. HOME VIEW ==================== */}
                {initialSection === "home" && (
                    <>
                        <div className="miora-studio-page-backdrop" aria-hidden="true">
                            <div className="miora-studio-hero-window">
                                <video className="miora-studio-hero-media is-light" src="/studio/aklio-hero-art.mp4" poster="/studio/aklio-hero-art.jpg" autoPlay loop muted playsInline preload="auto" disablePictureInPicture />
                                <video className="miora-studio-hero-media is-dark" src="/studio/aklio-hero-art-dark.mp4" poster="/studio/aklio-hero-art-dark.jpg" autoPlay loop muted playsInline preload="auto" disablePictureInPicture />
                            </div>
                        </div>
                        <div className="lovart-hub-container">
                            <section className="lovart-home-hero miora-art-hero miora-studio-hero">
                                <div className="miora-studio-hero-copy">
                                    <h1 className="miora-studio-title">
                                        把灵感落成画板
                                        <br />
                                        <span className="is-accent">高审美视觉工坊</span>
                                    </h1>
                                    <p className="miora-studio-subtitle">从海报排版、品牌视觉套件到情绪板与多图精修，一句话启动创意画板工作流。</p>
                                </div>
                                <div className="lovart-hero-composer miora-studio-composer">
                                    {selectedHeroSkill || heroAttachments.length > 0 ? (
                                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                            {selectedHeroSkill ? (
                                                <span data-testid="hero-selected-skill-chip" className="lovart-hero-skill-pill" title={selectedHeroSkill.title}>
                                                    <ScrollText size={13} style={{ opacity: 0.78, flexShrink: 0 }} />
                                                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{selectedHeroSkill.title}</span>
                                                    <button
                                                        type="button"
                                                        aria-label="移除已调用技能"
                                                        onClick={() => setSelectedHeroSkill(null)}
                                                        style={{
                                                            width: 15,
                                                            height: 15,
                                                            borderRadius: 999,
                                                            border: 0,
                                                            background: "rgba(255,255,255,0.12)",
                                                            color: "rgba(255,255,255,0.8)",
                                                            display: "grid",
                                                            placeItems: "center",
                                                            cursor: "pointer",
                                                            flexShrink: 0,
                                                        }}
                                                    >
                                                        <X size={9} />
                                                    </button>
                                                </span>
                                            ) : null}
                                            {heroAttachments.map((att) => (
                                                <div key={att.id} style={{ position: "relative", width: 46, height: 46, borderRadius: 9, overflow: "hidden", border: "1px solid rgba(255,255,255,0.16)", background: "#141418" }}>
                                                    <img src={att.url} alt={att.name} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
                                                    <button
                                                        type="button"
                                                        aria-label="移除附件"
                                                        onClick={() => setHeroAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                                                        style={{
                                                            position: "absolute",
                                                            top: 2,
                                                            right: 2,
                                                            width: 16,
                                                            height: 16,
                                                            borderRadius: 999,
                                                            border: 0,
                                                            background: "rgba(0,0,0,0.72)",
                                                            color: "#fff",
                                                            display: "grid",
                                                            placeItems: "center",
                                                            cursor: "pointer",
                                                        }}
                                                    >
                                                        <X size={10} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    ) : null}
                                    <div className="lovart-hero-input-wrap">
                                        {!heroPrompt ? (
                                            <div className="lovart-hero-ghost">
                                                <span>{selectedHeroSkill ? `已调用「${selectedHeroSkill.title}」，输入主题或直接发送…` : TAB_PROMPTS[promptIdx]}</span>
                                                {!selectedHeroSkill ? <span className="lovart-tab-kbd">Tab</span> : null}
                                            </div>
                                        ) : null}
                                        <textarea
                                            ref={heroTextareaRef}
                                            rows={2}
                                            value={heroPrompt}
                                            aria-label="输入创意设计需求"
                                            onChange={(e) => {
                                                const next = e.target.value;
                                                setHeroPrompt(next);
                                                if (next === "/") {
                                                    setPlusMenuOpen(true);
                                                    setPlusSubmenu("skills");
                                                }
                                            }}
                                            onKeyDown={(e) => {
                                                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                                if (e.key === "Tab" && !heroPrompt && !selectedHeroSkill) {
                                                    e.preventDefault();
                                                    setHeroPrompt(TAB_PROMPTS[promptIdx] || "");
                                                } else if (e.key === "Enter" && !e.shiftKey) {
                                                    e.preventDefault();
                                                    submitHeroComposer();
                                                }
                                            }}
                                        />
                                    </div>
                                    <div className="lovart-hero-bar">
                                        <div style={{ position: "relative" }} onClick={(e) => e.stopPropagation()}>
                                            <button
                                                type="button"
                                                className="lovart-circle-btn"
                                                aria-label="添加参考或技能"
                                                aria-expanded={plusMenuOpen}
                                                onClick={() => {
                                                    setModelPopoverOpen(false);
                                                    setPlusSubmenu(null);
                                                    setPlusMenuOpen((v) => !v);
                                                }}
                                            >
                                                <Plus size={17} />
                                            </button>
                                            <WorkspaceResponsivePanel container={heroSheetContainer} open={plusMenuOpen} onClose={() => setPlusMenuOpen(false)} title="添加参考或技能">
                                                <div
                                                    className="lovart-hero-add-menu"
                                                    role="menu"
                                                    aria-label="首页创作菜单"
                                                    style={{
                                                        position: "absolute",
                                                        bottom: "calc(100% + 10px)",
                                                        left: -6,
                                                        width: 204,
                                                        background: "rgba(28, 28, 32, 0.96)",
                                                        backdropFilter: "blur(16px)",
                                                        WebkitBackdropFilter: "blur(16px)",
                                                        border: "1px solid rgba(255,255,255,0.12)",
                                                        borderRadius: 14,
                                                        padding: 6,
                                                        zIndex: 60,
                                                        boxShadow: "0 18px 46px rgba(0,0,0,0.72)",
                                                    }}
                                                >
                                                    <button
                                                        type="button"
                                                        className="lovart-hub-nav-item"
                                                        style={{ width: "100%", height: 36 }}
                                                        onMouseEnter={() => setHoveredPlusSubmenu(null)}
                                                        onClick={() => {
                                                            setPlusMenuOpen(false);
                                                            setPlusSubmenu(null);
                                                            heroUploadInputRef.current?.click();
                                                        }}
                                                    >
                                                        <Paperclip size={14} />
                                                        <span>上传文件</span>
                                                    </button>
                                                    <div style={{ height: 1, background: "rgba(255,255,255,0.08)", margin: "4px 6px" }} />
                                                    <div style={{ position: "relative" }} onMouseEnter={() => setHoveredPlusSubmenu("skills")}>
                                                        <button
                                                            type="button"
                                                            className="lovart-hub-nav-item"
                                                            aria-expanded={plusSubmenu === "skills"}
                                                            aria-controls="lovart-hero-skills-submenu"
                                                            style={{ width: "100%", height: 36, background: plusSubmenu === "skills" ? "rgba(255,255,255,0.08)" : undefined }}
                                                            onClick={() => setPlusSubmenu("skills")}
                                                        >
                                                            <ScrollText size={14} />
                                                            <span style={{ flex: 1 }}>技能</span>
                                                            <ChevronRight size={13} style={{ opacity: 0.5 }} />
                                                        </button>
                                                        {plusSubmenu === "skills" ? (
                                                            <div
                                                                id="lovart-hero-skills-submenu"
                                                                className="lovart-hero-submenu"
                                                                aria-label="选择技能子菜单"
                                                                style={{
                                                                    position: "absolute",
                                                                    top: heroSkillsExpanded ? -92 : -48,
                                                                    left: "calc(100% + 8px)",
                                                                    width: heroSkillsExpanded ? 560 : 352,
                                                                    maxWidth: "calc(100vw - 290px)",
                                                                    background: "rgba(26, 26, 30, 0.98)",
                                                                    backdropFilter: "blur(16px)",
                                                                    WebkitBackdropFilter: "blur(16px)",
                                                                    border: "1px solid rgba(255,255,255,0.12)",
                                                                    borderRadius: 14,
                                                                    padding: 10,
                                                                    zIndex: 65,
                                                                    boxShadow: "0 18px 46px rgba(0,0,0,0.75)",
                                                                    display: "flex",
                                                                    flexDirection: "column",
                                                                    gap: 8,
                                                                }}
                                                            >
                                                                <div className="lovart-hero-skills-toolbar" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                                                    <div
                                                                        className="lovart-hero-skills-search"
                                                                        style={{
                                                                            flex: 1,
                                                                            display: "flex",
                                                                            alignItems: "center",
                                                                            gap: 6,
                                                                            height: 30,
                                                                            borderRadius: 8,
                                                                            border: "1px solid rgba(255,255,255,0.1)",
                                                                            background: "rgba(255,255,255,0.04)",
                                                                            padding: "0 8px",
                                                                        }}
                                                                    >
                                                                        <Search size={13} style={{ opacity: 0.55, flexShrink: 0 }} />
                                                                        <input
                                                                            value={heroSkillSearch}
                                                                            onChange={(e) => setHeroSkillSearch(e.target.value)}
                                                                            placeholder={`搜索全部 ${mergedHeroSkills.length} 个技能，点击直接传入输入框…`}
                                                                            style={{
                                                                                flex: 1,
                                                                                minWidth: 0,
                                                                                border: 0,
                                                                                background: "transparent",
                                                                                color: "#fff",
                                                                                fontSize: 12,
                                                                                outline: "none",
                                                                            }}
                                                                        />
                                                                    </div>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setHeroSkillsExpanded((v) => !v)}
                                                                        style={{
                                                                            height: 30,
                                                                            padding: "0 10px",
                                                                            borderRadius: 8,
                                                                            border: "1px solid rgba(255,255,255,0.12)",
                                                                            background: heroSkillsExpanded ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.05)",
                                                                            color: "#f4f4f5",
                                                                            fontSize: 11.5,
                                                                            fontWeight: 500,
                                                                            whiteSpace: "nowrap",
                                                                            cursor: "pointer",
                                                                        }}
                                                                    >
                                                                        {heroSkillsExpanded ? "收起单列" : `展开全部 (${mergedHeroSkills.length})`}
                                                                    </button>
                                                                </div>
                                                                <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                                                                    {[
                                                                        { id: "all", label: "全部" },
                                                                        { id: "drama", label: "影视短剧" },
                                                                        { id: "E-commerce", label: "电商设计" },
                                                                        { id: "Branding", label: "品牌识别" },
                                                                        { id: "Social Media", label: "社交媒体" },
                                                                        { id: "Website", label: "网页与界面" },
                                                                        { id: "Ads & Creative", label: "广告与创意" },
                                                                        { id: "custom", label: "我的" },
                                                                    ].map((cat) => {
                                                                        const activeCat = heroSkillCategory === cat.id;
                                                                        return (
                                                                            <button
                                                                                key={cat.id}
                                                                                type="button"
                                                                                onClick={() => setHeroSkillCategory(cat.id)}
                                                                                style={{
                                                                                    height: 24,
                                                                                    padding: "0 8px",
                                                                                    borderRadius: 999,
                                                                                    border: 0,
                                                                                    background: activeCat ? "var(--miora-brand, #fa7014)" : "var(--user-surface-muted)",
                                                                                    color: activeCat ? "#ffffff" : "var(--user-ink-muted)",
                                                                                    fontSize: 11,
                                                                                    fontWeight: activeCat ? 600 : 500,
                                                                                    cursor: "pointer",
                                                                                }}
                                                                            >
                                                                                {cat.label}
                                                                            </button>
                                                                        );
                                                                    })}
                                                                </div>
                                                                <div
                                                                    className="lovart-hero-skills-list"
                                                                    data-testid="hero-skills-scroll-list"
                                                                    style={{
                                                                        maxHeight: heroSkillsExpanded ? 372 : 292,
                                                                        overflowY: "auto",
                                                                        overscrollBehavior: "contain",
                                                                        display: heroSkillsExpanded ? "grid" : "flex",
                                                                        gridTemplateColumns: heroSkillsExpanded ? "repeat(2, minmax(0, 1fr))" : undefined,
                                                                        flexDirection: heroSkillsExpanded ? undefined : "column",
                                                                        gap: 4,
                                                                        paddingRight: 2,
                                                                    }}
                                                                >
                                                                    {mergedHeroSkills
                                                                        .filter((sk) => heroSkillCategory === "all" || sk.category === heroSkillCategory)
                                                                        .filter((sk) => {
                                                                            const q = heroSkillSearch.trim().toLowerCase();
                                                                            if (!q) return true;
                                                                            return sk.title.toLowerCase().includes(q) || sk.subtitle.toLowerCase().includes(q);
                                                                        })
                                                                        .map((sk) => {
                                                                            const isActive = selectedHeroSkill?.id === sk.id;
                                                                            return (
                                                                                <button
                                                                                    key={`${sk.category}-${sk.id}`}
                                                                                    type="button"
                                                                                    onClick={() => {
                                                                                        setSelectedHeroSkill({
                                                                                            id: sk.id,
                                                                                            title: sk.title,
                                                                                            subtitle: sk.subtitle,
                                                                                            prompt: sk.prompt,
                                                                                            coverUrl: sk.coverUrl || undefined,
                                                                                            backendSkillId: sk.backendSkillId,
                                                                                            workflowBrief: sk.workflowBrief,
                                                                                        });
                                                                                        if (heroPrompt === "/") setHeroPrompt("");
                                                                                        setHeroSkillSearch("");
                                                                                        setPlusMenuOpen(false);
                                                                                        setPlusSubmenu(null);
                                                                                        requestAnimationFrame(() => heroTextareaRef.current?.focus());
                                                                                    }}
                                                                                    style={{
                                                                                        width: "100%",
                                                                                        display: "flex",
                                                                                        alignItems: "center",
                                                                                        gap: 10,
                                                                                        padding: "6px 8px",
                                                                                        borderRadius: 10,
                                                                                        border: isActive ? "1px solid rgba(56, 189, 248, 0.45)" : "1px solid transparent",
                                                                                        background: isActive ? "rgba(56, 189, 248, 0.14)" : "rgba(255,255,255,0.02)",
                                                                                        color: "#fff",
                                                                                        textAlign: "left",
                                                                                        cursor: "pointer",
                                                                                    }}
                                                                                >
                                                                                    <ArtSkillThumb title={sk.title} category={sk.category} coverUrl={sk.coverUrl} fallbackCover={sk.fallbackCover} coverType={sk.coverType} variant="mini" />
                                                                                    <div style={{ flex: 1, minWidth: 0 }}>
                                                                                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                                                                            <span style={{ fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sk.title}</span>
                                                                                            {sk.badge ? (
                                                                                                <span style={{ fontSize: 10, padding: "1px 5px", borderRadius: 999, background: "rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.75)", flexShrink: 0 }}>
                                                                                                    {sk.badge}
                                                                                                </span>
                                                                                            ) : null}
                                                                                        </div>
                                                                                        <div style={{ fontSize: 11, color: "rgba(255,255,255,0.5)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sk.subtitle}</div>
                                                                                    </div>
                                                                                    {isActive ? <Check size={14} style={{ color: "#38bdf8", flexShrink: 0 }} /> : null}
                                                                                </button>
                                                                            );
                                                                        })}
                                                                </div>
                                                                <div className="lovart-hero-skills-footer" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 4, borderTop: "1px solid rgba(255,255,255,0.08)" }}>
                                                                    <span style={{ fontSize: 11, color: "rgba(255,255,255,0.45)" }}>点任意技能即可直接传入上方输入框</span>
                                                                    <button
                                                                        type="button"
                                                                        className="lovart-hub-nav-item"
                                                                        style={{ width: "auto", height: 26, padding: "0 8px", color: "rgba(255,255,255,0.72)", fontSize: 11.5 }}
                                                                        onClick={() => {
                                                                            setPlusMenuOpen(false);
                                                                            setPlusSubmenu(null);
                                                                            navigate("/art/skills");
                                                                        }}
                                                                    >
                                                                        <span>创建 / 管理技能 →</span>
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        ) : null}
                                                    </div>

                                                    <div style={{ position: "relative" }} onMouseEnter={() => setHoveredPlusSubmenu("connectors")}>
                                                        <button
                                                            type="button"
                                                            className="lovart-hub-nav-item"
                                                            aria-expanded={plusSubmenu === "connectors"}
                                                            aria-controls="lovart-hero-connectors-submenu"
                                                            style={{ width: "100%", height: 36, background: plusSubmenu === "connectors" ? "rgba(255,255,255,0.08)" : undefined }}
                                                            onClick={() => setPlusSubmenu("connectors")}
                                                        >
                                                            <Blocks size={14} />
                                                            <span style={{ flex: 1 }}>连接器</span>
                                                            <ChevronRight size={13} style={{ opacity: 0.5 }} />
                                                        </button>
                                                        {plusSubmenu === "connectors" ? (
                                                            <div
                                                                id="lovart-hero-connectors-submenu"
                                                                className="lovart-hero-submenu"
                                                                aria-label="选择连接器子菜单"
                                                                style={{
                                                                    position: "absolute",
                                                                    top: -6,
                                                                    left: "calc(100% + 6px)",
                                                                    width: 212,
                                                                    background: "rgba(28, 28, 32, 0.98)",
                                                                    border: "1px solid rgba(255,255,255,0.12)",
                                                                    borderRadius: 13,
                                                                    padding: 6,
                                                                    zIndex: 65,
                                                                    boxShadow: "0 16px 40px rgba(0,0,0,0.7)",
                                                                }}
                                                            >
                                                                <button
                                                                    type="button"
                                                                    className="lovart-hub-nav-item"
                                                                    style={{ width: "100%", height: 34 }}
                                                                    onClick={() => {
                                                                        setPlusMenuOpen(false);
                                                                        setPlusSubmenu(null);
                                                                        setHomeFeedTab("clipper");
                                                                        setHubClipperModalOpen(true);
                                                                    }}
                                                                >
                                                                    <Globe size={13} />
                                                                    <span>小影剪藏（网页抓图）</span>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="lovart-hub-nav-item"
                                                                    style={{ width: "100%", height: 34 }}
                                                                    onClick={() => {
                                                                        setPlusMenuOpen(false);
                                                                        setPlusSubmenu(null);
                                                                        setHomeFeedTab("pinterest");
                                                                    }}
                                                                >
                                                                    <Search size={13} />
                                                                    <span>Pinterest 灵感库</span>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="lovart-hub-nav-item"
                                                                    style={{ width: "100%", height: 34 }}
                                                                    onClick={() => {
                                                                        setPlusMenuOpen(false);
                                                                        setPlusSubmenu(null);
                                                                        setHomeFeedTab("clipper");
                                                                    }}
                                                                >
                                                                    <Paperclip size={13} />
                                                                    <span>网页链接 / 灵感采集</span>
                                                                </button>
                                                            </div>
                                                        ) : null}
                                                    </div>

                                                    <div style={{ position: "relative" }} onMouseEnter={() => setHoveredPlusSubmenu("assets")}>
                                                        <button
                                                            type="button"
                                                            className="lovart-hub-nav-item"
                                                            style={{ width: "100%", height: 36, background: plusSubmenu === "assets" ? "rgba(255,255,255,0.08)" : undefined }}
                                                            onClick={() => {
                                                                setPlusMenuOpen(false);
                                                                setPlusSubmenu(null);
                                                                navigate("/art/assets");
                                                            }}
                                                        >
                                                            <IconThreeShapes size={14} />
                                                            <span>添加素材</span>
                                                        </button>
                                                    </div>
                                                </div>
                                            </WorkspaceResponsivePanel>
                                        </div>

                                        <div style={{ display: "flex", alignItems: "center", gap: 8, position: "relative" }} onClick={(e) => e.stopPropagation()}>
                                            <button
                                                type="button"
                                                className="lovart-circle-btn"
                                                title="模型偏好"
                                                aria-label="模型偏好"
                                                aria-expanded={modelPopoverOpen}
                                                onClick={() => {
                                                    setPlusMenuOpen(false);
                                                    setPlusSubmenu(null);
                                                    setModelPopoverOpen((v) => !v);
                                                }}
                                                style={{ position: "relative" }}
                                            >
                                                <Box size={16} />
                                                {!autoModelPref ? <span style={{ position: "absolute", top: 5, right: 5, width: 6, height: 6, borderRadius: 999, background: "#38bdf8" }} /> : null}
                                            </button>
                                            <WorkspaceResponsivePanel container={heroSheetContainer} open={modelPopoverOpen} onClose={() => setModelPopoverOpen(false)} title="模型偏好">
                                                <div
                                                    role="dialog"
                                                    aria-label="模型偏好设置"
                                                    className="lovart-hero-model-popover"
                                                    style={{
                                                        position: "absolute",
                                                        top: "calc(100% + 10px)",
                                                        right: 0,
                                                        width: 312,
                                                        background: "#1c1c20",
                                                        border: "1px solid rgba(255,255,255,0.12)",
                                                        borderRadius: 16,
                                                        padding: 14,
                                                        zIndex: 60,
                                                        boxShadow: "0 20px 52px rgba(0,0,0,0.72)",
                                                    }}
                                                >
                                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                                                        <strong style={{ fontSize: 13.5, color: "#ffffff" }}>模型偏好</strong>
                                                        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "rgba(255,255,255,0.72)" }}>
                                                            <span>自动</span>
                                                            <button type="button" className={`lovart-switch ${autoModelPref ? "is-on" : ""}`} aria-label="自动选择模型" onClick={() => setAutoModelPref((v) => !v)}>
                                                                <span />
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <div className="lovart-model-mode-tabs" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", background: "#121214", borderRadius: 9, padding: 3, marginBottom: 12 }}>
                                                        {(["image", "video"] as const).map((tab) => (
                                                            <button
                                                                key={tab}
                                                                type="button"
                                                                aria-pressed={modelPopoverTab === tab}
                                                                onClick={() => setModelPopoverTab(tab)}
                                                                style={{
                                                                    height: 28,
                                                                    borderRadius: 7,
                                                                    border: 0,
                                                                    background: modelPopoverTab === tab ? "#27272a" : "transparent",
                                                                    color: modelPopoverTab === tab ? "#ffffff" : "rgba(255,255,255,0.58)",
                                                                    fontSize: 12.5,
                                                                    fontWeight: modelPopoverTab === tab ? 600 : 500,
                                                                    cursor: "pointer",
                                                                }}
                                                            >
                                                                {tab === "image" ? "Image" : "Video"}
                                                            </button>
                                                        ))}
                                                    </div>
                                                    <div style={{ fontSize: 11, color: "rgba(255,255,255,0.45)", margin: "0 0 6px 2px" }}>{modelPopoverTab === "image" ? "Image" : "Video"}</div>
                                                    <div style={{ maxHeight: 248, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                                                        {(modelPopoverTab === "image" ? imageModels : videoModels).map((m) => {
                                                            const active = (modelPopoverTab === "image" ? config.imageModel : config.videoModel) === m && !autoModelPref;
                                                            return (
                                                                <button
                                                                    key={m}
                                                                    type="button"
                                                                    aria-pressed={active}
                                                                    onClick={() => {
                                                                        setAutoModelPref(false);
                                                                        useConfigStore.getState().updateConfig(modelPopoverTab === "image" ? "imageModel" : "videoModel", m);
                                                                        setModelPopoverOpen(false);
                                                                    }}
                                                                    style={{
                                                                        display: "flex",
                                                                        alignItems: "center",
                                                                        gap: 10,
                                                                        padding: "9px 10px",
                                                                        borderRadius: 10,
                                                                        border: active ? "1px solid rgba(255,255,255,0.28)" : "1px solid transparent",
                                                                        background: active ? "rgba(255,255,255,0.09)" : "transparent",
                                                                        color: "#fff",
                                                                        textAlign: "left",
                                                                        cursor: "pointer",
                                                                    }}
                                                                >
                                                                    <Sparkles size={15} style={{ flexShrink: 0, opacity: active ? 1 : 0.72 }} />
                                                                    <div style={{ flex: 1, minWidth: 0 }}>
                                                                        <div style={{ fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{designModelOptionLabel(config, m)}</div>
                                                                        <div style={{ fontSize: 11, color: "rgba(255,255,255,0.48)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>影策系统通道 · 点击即用</div>
                                                                    </div>
                                                                    {active ? <Check size={14} style={{ flexShrink: 0, color: "#86efac" }} /> : <ChevronRight size={14} style={{ flexShrink: 0, opacity: 0.45 }} />}
                                                                </button>
                                                            );
                                                        })}
                                                        {(modelPopoverTab === "image" ? imageModels : videoModels).length === 0 ? (
                                                            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.5)", padding: 8 }}>小影将自动调度系统后台已启用的图像/视频通道</div>
                                                        ) : null}
                                                    </div>
                                                </div>
                                            </WorkspaceResponsivePanel>
                                            <button type="button" className="miora-studio-send" aria-label="开始创作" title="开始创作 · Enter 发送，Shift+Enter 换行" onClick={submitHeroComposer}>
                                                <ArrowUp size={16} strokeWidth={2.4} />
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className="lovart-hero-pills">
                                    <button type="button" className="lovart-cat-pill is-accent" onClick={() => navigate("/art/skills")}>
                                        <Gift size={13} />
                                        <span>大促 Skills</span>
                                        <ChevronRight size={13} />
                                    </button>
                                    {(
                                        [
                                            { id: "ecommerce", label: "电商", icon: ShoppingBag },
                                            { id: "social", label: "社交媒体", icon: Heart },
                                            { id: "brand", label: "品牌", icon: LayoutGrid },
                                            { id: "creative", label: "创意", icon: Palette },
                                            { id: "website", label: "网站", icon: Globe },
                                        ] as const
                                    ).map(({ id, label, icon: Icon }) => (
                                        <button
                                            key={id}
                                            type="button"
                                            className={`lovart-cat-pill ${activeHeroCatPanel === id ? "is-active" : ""}`}
                                            style={activeHeroCatPanel === id ? { background: "rgba(255,255,255,0.14)", color: "#fff", borderColor: "rgba(255,255,255,0.28)" } : undefined}
                                            onClick={() => setActiveHeroCatPanel((cur) => (cur === id ? null : id))}
                                        >
                                            <Icon size={13} />
                                            <span>{label}</span>
                                        </button>
                                    ))}
                                </div>

                                {activeHeroCatPanel ? (
                                    <div
                                        data-testid="hero-category-template-panel"
                                        style={{
                                            marginTop: 12,
                                            width: "100%",
                                            maxWidth: 680,
                                            background: "rgba(24,24,28,0.96)",
                                            border: "1px solid rgba(255,255,255,0.12)",
                                            borderRadius: 18,
                                            padding: "10px 12px",
                                            boxShadow: "0 18px 46px rgba(0,0,0,0.55)",
                                            textAlign: "left",
                                        }}
                                    >
                                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                                {(
                                                    [
                                                        { id: "ecommerce", label: "电商", icon: ShoppingBag },
                                                        { id: "social", label: "社交媒体", icon: Heart },
                                                        { id: "brand", label: "品牌", icon: LayoutGrid },
                                                        { id: "creative", label: "创意", icon: Palette },
                                                        { id: "website", label: "网站", icon: Globe },
                                                    ] as const
                                                ).map(({ id, label, icon: Icon }) => (
                                                    <button
                                                        key={id}
                                                        type="button"
                                                        title={label}
                                                        onClick={() => setActiveHeroCatPanel(id)}
                                                        style={{
                                                            width: 28,
                                                            height: 28,
                                                            borderRadius: 8,
                                                            border: 0,
                                                            background: activeHeroCatPanel === id ? "rgba(255,255,255,0.14)" : "transparent",
                                                            color: activeHeroCatPanel === id ? "#fff" : "rgba(255,255,255,0.55)",
                                                            display: "grid",
                                                            placeItems: "center",
                                                            cursor: "pointer",
                                                        }}
                                                    >
                                                        <Icon size={13.5} />
                                                    </button>
                                                ))}
                                            </div>
                                            <button type="button" className="lovart-rail-icon-btn" aria-label="关闭模板推荐" onClick={() => setActiveHeroCatPanel(null)}>
                                                <X size={14} />
                                            </button>
                                        </div>
                                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                                            {(
                                                (
                                                    {
                                                        ecommerce: [
                                                            { skillTitle: "Amazon产品列表图片", text: "用「Amazon产品列表图片」生成完整详情页套图、微距卖点图与模块文案" },
                                                            { skillTitle: "电商促销品牌设计", text: "用「电商促销品牌设计」生成大促主视觉 KV、促销横幅与核心优惠标签" },
                                                            { skillTitle: "电商直播素材", text: "用「电商直播素材」设计直播间背景大屏、开播预告封面与利益点手举牌" },
                                                        ],
                                                        social: [
                                                            { skillTitle: "封面设计总监", text: "用「封面设计总监」打造高点击率竖版杂志感主视觉与吸睛标题排版" },
                                                            { skillTitle: "复古照片日记", text: "用「复古照片日记」生成极简胶片拼贴与软木板情绪叙事组图" },
                                                            { skillTitle: "创作者视觉识别系统", text: "用「创作者视觉识别系统」构建统一自媒体频道头像、横幅与系列封面" },
                                                        ],
                                                        brand: [
                                                            { skillTitle: "品牌识别", text: "用「品牌识别」构建完整品牌标志、户外广告牌与商业礼盒包装系统" },
                                                            { skillTitle: "海报设计", text: "用「海报设计」创作新古典极简主义艺术展览海报与印刷级排版" },
                                                            { skillTitle: "角色设定表设计", text: "用「角色设定表设计」输出品牌 IP 三视图、姿态与表情规范设定表" },
                                                        ],
                                                        creative: [
                                                            { skillTitle: "产品电视广告", text: "用「产品电视广告」规划 6 格电影级商业短片分镜故事板与关键帧" },
                                                            { skillTitle: "动态海报生成器", text: "用「动态海报生成器」生成科幻悬疑剧集对峙构图海报与电影氛围光效" },
                                                            { skillTitle: "视频重制", text: "用「视频重制」保持经典镜头节奏并替换为全新商品或角色演绎" },
                                                        ],
                                                        website: [
                                                            { skillTitle: "横幅设计", text: "用「横幅设计」输出高审美 SaaS 官网首屏与多尺寸社媒自适应横幅" },
                                                            { skillTitle: "营销活动生成器", text: "用「营销活动生成器」策划全渠道品牌新品官网落地页与投放视觉矩阵" },
                                                            { skillTitle: "Meta广告创意", text: "用「Meta广告创意」优化高转化着陆页头图与信息流视觉对比测试稿" },
                                                        ],
                                                    } as Record<string, Array<{ skillTitle: string; text: string }>>
                                                )[activeHeroCatPanel] || []
                                            ).map((tpl) => (
                                                <button
                                                    key={tpl.skillTitle}
                                                    type="button"
                                                    onClick={() => {
                                                        const matched = mergedHeroSkills.find((s) => s.title === tpl.skillTitle);
                                                        if (matched) {
                                                            setSelectedHeroSkill({
                                                                id: matched.id,
                                                                title: matched.title,
                                                                subtitle: matched.subtitle,
                                                                prompt: matched.prompt,
                                                                coverUrl: matched.coverUrl || undefined,
                                                                backendSkillId: matched.backendSkillId,
                                                                workflowBrief: matched.workflowBrief,
                                                            });
                                                        }
                                                        setHeroPrompt(tpl.text);
                                                        setActiveHeroCatPanel(null);
                                                        heroTextareaRef.current?.focus();
                                                    }}
                                                    style={{
                                                        display: "flex",
                                                        alignItems: "center",
                                                        gap: 8,
                                                        padding: "8px 10px",
                                                        borderRadius: 10,
                                                        border: 0,
                                                        background: "transparent",
                                                        color: "rgba(255,255,255,0.88)",
                                                        fontSize: 12.5,
                                                        textAlign: "left",
                                                        cursor: "pointer",
                                                    }}
                                                    onMouseEnter={(e) => {
                                                        e.currentTarget.style.background = "rgba(255,255,255,0.08)";
                                                    }}
                                                    onMouseLeave={(e) => {
                                                        e.currentTarget.style.background = "transparent";
                                                    }}
                                                >
                                                    <span className="lovart-hero-skill-pill" style={{ height: 22, padding: "0 7px", fontSize: 11.5 }}>
                                                        <ScrollText size={11} style={{ opacity: 0.8 }} />
                                                        <span>{tpl.skillTitle}</span>
                                                    </span>
                                                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "rgba(255,255,255,0.72)" }}>{tpl.text}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ) : null}
                                <nav className="miora-studio-quick-row" aria-label="创意画板快捷入口">
                                    {ART_QUICK_LINKS.map(({ to, title, detail, image }) => (
                                        <Link key={to} to={to} className="miora-studio-quick-card">
                                            <span className="miora-studio-quick-thumb">
                                                <img src={`/lovart-assets/${image}`} alt="" />
                                            </span>
                                            <span className="miora-studio-quick-copy">
                                                <strong>{title}</strong>
                                                <span>{detail}</span>
                                            </span>
                                        </Link>
                                    ))}
                                </nav>
                            </section>

                            <section className="miora-studio-section" aria-label="画板内容">
                                <div className="miora-studio-tab-bar" role="tablist" aria-label="画板内容">
                                    {(
                                        [
                                            ["explore", "探索"],
                                            ["assets", "我的素材"],
                                            ["clipper", "灵感采集"],
                                            ["pinterest", "Pinterest"],
                                        ] as const
                                    ).map(([id, label]) => (
                                        <button key={id} type="button" role="tab" aria-selected={homeFeedTab === id} className={`miora-studio-tab${homeFeedTab === id ? " is-active" : ""}`} onClick={() => setHomeFeedTab(id)}>
                                            {label}
                                        </button>
                                    ))}
                                </div>
                                {homeFeedTab === "explore" && (
                                    <div className="miora-studio-controls">
                                        <div className="miora-studio-pills" role="group" aria-label="按设计类型筛选">
                                            {SKILL_CATEGORY_OPTIONS.map(({ id, label }) => (
                                                <button key={id} type="button" aria-pressed={exploreFilter === id} onClick={() => setExploreFilter(id)} className={`miora-studio-filter-pill${exploreFilter === id ? " is-active" : ""}`}>
                                                    {label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </section>

                            {/* Practical Tools: 5 Photographic Before/After Cards + 12 More Tools */}
                            <section hidden={homeFeedTab !== "explore"}>
                                <div className="lovart-section-head">
                                    <h2>实用工具</h2>
                                    <button type="button" className="lovart-more-tools-btn" onClick={() => setMoreToolsOpen((v) => !v)}>
                                        <span>更多工具</span>
                                        <ChevronDown size={14} style={{ transform: moreToolsOpen ? "rotate(180deg)" : undefined, transition: "transform 0.15s" }} />
                                    </button>
                                </div>

                                <div className="lovart-tool-cards-grid">
                                    <button type="button" className="lovart-tool-card" onClick={() => handleLaunchTool("remove-bg")}>
                                        <ToolCardVisual kind="remove-bg" />
                                        <span>发丝去背</span>
                                    </button>
                                    <button type="button" className="lovart-tool-card" onClick={() => handleLaunchTool("extend-video")}>
                                        <ToolCardVisual kind="extend-video" />
                                        <span>延长视频</span>
                                    </button>
                                    <button type="button" className="lovart-tool-card" onClick={() => handleLaunchTool("upscale")}>
                                        <ToolCardVisual kind="upscale" />
                                        <span>变清晰</span>
                                    </button>
                                    <button type="button" className="lovart-tool-card" onClick={() => handleLaunchTool("touch-edit")}>
                                        <ToolCardVisual kind="touch-edit" />
                                        <span>精准编辑</span>
                                    </button>
                                    <button type="button" className="lovart-tool-card" onClick={() => handleLaunchTool("mockup")}>
                                        <ToolCardVisual kind="mockup" />
                                        <span>实物效果</span>
                                    </button>
                                </div>

                                {moreToolsOpen ? (
                                    <div className="lovart-more-tools-grid">
                                        {MORE_TOOLS_LIST.map(({ id, label, icon: Icon }) => (
                                            <button key={id} type="button" className="lovart-mini-tool" onClick={() => handleLaunchTool(id)}>
                                                <Icon size={14} />
                                                <span>{label}</span>
                                            </button>
                                        ))}
                                    </div>
                                ) : null}
                            </section>

                            {homeFeedTab === "explore" && (
                                <>
                                    {/* 1:1 `用 Skill 快速开始 >` 6-Card Horizontal Strip (`03_home_explore_feed_1.png`) */}
                                    <div className="lovart-section-head" style={{ marginBottom: 12 }}>
                                        <button
                                            type="button"
                                            onClick={() => navigate("/art/skills")}
                                            style={{ display: "inline-flex", alignItems: "center", gap: 4, border: 0, background: "transparent", padding: 0, color: "#f4f4f5", fontSize: 15, fontWeight: 600, cursor: "pointer" }}
                                        >
                                            <span>用 Skill 快速开始</span>
                                            <ChevronRight size={15} style={{ opacity: 0.7 }} />
                                        </button>
                                    </div>
                                    <div className="lovart-quick-skills-strip">
                                        {boutiqueHomeSkills.map((sk) => (
                                            <div
                                                key={sk.id}
                                                className="lovart-quick-skill-card"
                                                onClick={() =>
                                                    openSkillPreFlight({
                                                        id: sk.id,
                                                        title: sk.title,
                                                        subtitle: sk.subtitle,
                                                        category: sk.category,
                                                        author: sk.author,
                                                        uses: sk.uses,
                                                        saves: sk.saves,
                                                        coverUrl: sk.coverUrl,
                                                        coverType: sk.coverType,
                                                        examples: sk.examples,
                                                        prompt: sk.prompt,
                                                        maxUpload: sk.maxUpload,
                                                        uploadHint: sk.uploadHint,
                                                        workflowBrief: sk.workflowBrief,
                                                        backendSkillId: sk.backendSkillId,
                                                    })
                                                }
                                            >
                                                <div className="lovart-quick-skill-thumb">
                                                    <ArtSkillThumb title={sk.title} subtitle={sk.subtitle} category={sk.category} coverUrl={sk.coverUrl} fallbackCover={sk.fallbackCover} coverType={sk.coverType} variant="card" />
                                                    <div className="lovart-masonry-hover-cta">
                                                        <span className="lovart-white-pill-btn" style={{ height: 28, padding: "0 12px", fontSize: 11.5 }}>
                                                            开始制作
                                                        </span>
                                                    </div>
                                                </div>
                                                <strong>{sk.title}</strong>
                                                <small>{sk.subtitle}</small>
                                            </div>
                                        ))}
                                    </div>

                                    {/* 1:1 Campaign Spotlight Hero Banner (matching home_more_tools.png) */}
                                    <div className="lovart-campaign-banner">
                                        <div className="lovart-campaign-left">
                                            <h3 style={{ fontSize: 25, fontWeight: 500, color: "#e9888b", margin: "0 0 10px", fontFamily: "Georgia, 'Songti SC', serif", letterSpacing: "-0.01em" }}>让你的品牌大促营销脱颖而出</h3>
                                            <button
                                                type="button"
                                                onClick={() => navigate("/art/skills")}
                                                style={{
                                                    background: "transparent",
                                                    border: 0,
                                                    padding: 0,
                                                    color: "rgba(255,255,255,0.58)",
                                                    fontSize: 13.5,
                                                    display: "inline-flex",
                                                    alignItems: "center",
                                                    gap: 4,
                                                    cursor: "pointer",
                                                    alignSelf: "flex-start",
                                                }}
                                            >
                                                <span>发现适合大促营销的 Skills</span>
                                                <ChevronRight size={14} />
                                            </button>
                                        </div>
                                        <div className="lovart-campaign-cards">
                                            {CAMPAIGN_SPOTLIGHT_CARDS.map((card) => (
                                                <button key={card.id} type="button" className="lovart-campaign-card" onClick={() => openSkillPreFlight(card)}>
                                                    <div className="lovart-campaign-card-thumb">
                                                        <img src={card.coverUrl} alt={card.title} loading="eager" decoding="async" />
                                                    </div>
                                                    <span>{card.title}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* 4-Column Masonry Showcase Waterfall -> Opens Two-Column Skill Launch Modal (`Image 5`) */}
                                    <div className="lovart-section-head" style={{ marginBottom: 14 }}>
                                        <h2>创意画板精选</h2>
                                        <button type="button" className="lovart-more-tools-btn" onClick={() => navigate("/art/skills")}>
                                            <span>全部设计 Skills</span>
                                            <ChevronRight size={14} />
                                        </button>
                                    </div>

                                    <div className="lovart-masonry-columns">
                                        {filteredShowcase.map((item, idx) => (
                                            <div
                                                key={`${item.id}-${idx}`}
                                                className="lovart-masonry-card"
                                                onClick={() =>
                                                    openSkillPreFlight({
                                                        id: item.id,
                                                        title: item.title,
                                                        subtitle: item.subtitle || `基于「${item.title}」专业工作流从概念到成品自动排版交付`,
                                                        author: item.author,
                                                        uses: item.uses,
                                                        saves: item.saves,
                                                        coverUrl: item.coverUrl,
                                                        coverType: item.mediaType,
                                                        examples: item.examples,
                                                        prompt: item.prompt,
                                                        maxUpload: item.maxUpload,
                                                        uploadHint: item.uploadHint,
                                                        workflowBrief: item.workflowBrief,
                                                    })
                                                }
                                            >
                                                <div className="lovart-masonry-art">
                                                    <img src={item.coverUrl} alt={item.title} style={{ width: "100%", height: "auto", display: "block" }} loading={idx < 8 ? "eager" : "lazy"} decoding="async" />
                                                    <span className="lovart-masonry-media-badge">{item.mediaType === "video" ? <Play size={10} /> : <ImageIcon size={11} />}</span>
                                                    <div className="lovart-masonry-hover-cta">
                                                        <span className="lovart-white-pill-btn">开始制作</span>
                                                    </div>
                                                </div>
                                                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                                                    <strong style={{ fontSize: 13, fontWeight: 500, color: "#f4f4f5" }}>{item.title}</strong>
                                                    {item.badge ? <span className="lovart-skill-case-tag">{item.badge}</span> : null}
                                                </div>
                                            </div>
                                        ))}

                                        {/* Authentic Clipper Promo Card embedded in Masonry (home_scrolled_1100.png) */}
                                        <div
                                            className="lovart-masonry-card"
                                            style={{
                                                borderRadius: 14,
                                                background: "#19191b",
                                                border: "1px solid rgba(255,255,255,0.06)",
                                                padding: "18px 14px 20px",
                                                textAlign: "center",
                                            }}
                                            onClick={() => setHomeFeedTab("clipper")}
                                        >
                                            <div style={{ borderRadius: 10, overflow: "hidden", marginBottom: 16 }}>
                                                <img src={CLIPPER_PROMO_URL} alt="随处捕捉灵感" style={{ width: "100%", height: "auto", display: "block" }} loading="lazy" />
                                            </div>
                                            <strong style={{ fontSize: 14, fontWeight: 600, color: "#ffffff", display: "block", marginBottom: 6 }}>随处捕捉灵感</strong>
                                            <p style={{ fontSize: 12, color: "rgba(255,255,255,0.48)", margin: "0 0 14px" }}>网页图片一键传入参考素材</p>
                                            <span className="lovart-white-pill-btn" style={{ height: 32, padding: "0 16px", fontSize: 12.5 }}>
                                                打开网页采集
                                            </span>
                                        </div>
                                    </div>
                                </>
                            )}

                            {/* TAB 2: 我的素材 (`homeFeedTab === "assets"` — Rich Bento Showcase + Category Filter & Cards, fixing Image 6!) */}
                            {homeFeedTab === "assets" && (
                                <div>
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20, flexWrap: "wrap", gap: 10 }}>
                                        <div style={{ display: "flex", gap: 6 }}>
                                            {(
                                                [
                                                    ["brand", "品牌套件"],
                                                    ["character", "角色"],
                                                    ["product", "产品"],
                                                    ["custom", "自定义"],
                                                ] as const
                                            ).map(([id, label]) => (
                                                <button
                                                    key={id}
                                                    type="button"
                                                    onClick={() => setHomeAssetSubTab(id)}
                                                    style={{
                                                        height: 30,
                                                        padding: "0 14px",
                                                        borderRadius: 999,
                                                        border: 0,
                                                        background: homeAssetSubTab === id ? "rgba(255,255,255,0.12)" : "transparent",
                                                        color: homeAssetSubTab === id ? "#fff" : "rgba(255,255,255,0.52)",
                                                        fontSize: 12.5,
                                                        cursor: "pointer",
                                                    }}
                                                >
                                                    {label}
                                                </button>
                                            ))}
                                        </div>
                                        <button type="button" className="lovart-mini-tool" onClick={() => navigate("/art/assets")}>
                                            <Plus size={13} />
                                            <span>打开我的素材工作台</span>
                                        </button>
                                    </div>

                                    {(homeAssetSubTab === "brand" ? memoryStore.brandKits.length === 0 : memoryStore.categorizedAssets.filter((a) => a.category === homeAssetSubTab).length === 0) ? (
                                        <div className="lovart-home-feature-showcase">
                                            <div className="lovart-home-feature-visual">
                                                <BrandKitMoodboardShowcase />
                                            </div>
                                            <div className="lovart-home-feature-copy">
                                                <h3>{homeAssetSubTab === "brand" ? "保持品牌视觉风格始终一致" : `沉淀可复用的${homeAssetSubTab === "character" ? "角色设定" : homeAssetSubTab === "product" ? "产品实拍" : "自定义视觉"}资产`}</h3>
                                                <p>
                                                    {homeAssetSubTab === "brand"
                                                        ? "集中管理品牌描述、Logo、标准色板、字体与情绪板照片，在画布对话中一键添加到小影上下文。"
                                                        : "上传多角度主体照片与外观特征说明，跨画布创作时一键添加到对话保持角色与商品外观统一。"}
                                                </p>
                                                <div style={{ display: "flex", gap: 10 }}>
                                                    <button type="button" className="lovart-white-pill-btn" onClick={() => navigate("/art/assets")}>
                                                        <Plus size={14} style={{ marginRight: 4 }} />
                                                        <span>{homeAssetSubTab === "brand" ? "创建品牌套件" : "立即新建素材"}</span>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ) : homeAssetSubTab === "brand" ? (
                                        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16 }}>
                                            {memoryStore.brandKits.map((kit) => (
                                                <div key={kit.id} style={{ borderRadius: 16, background: "#1b1b1e", border: "1px solid rgba(255,255,255,0.08)", padding: 18 }}>
                                                    <strong style={{ fontSize: 15, display: "block", marginBottom: 6 }}>{kit.name || "未命名"}</strong>
                                                    <p style={{ fontSize: 12.5, color: "rgba(255,255,255,0.5)", margin: "0 0 12px" }}>{kit.tagline || "品牌视觉套件"}</p>
                                                    <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
                                                        {kit.colors.map((c, i) => (
                                                            <span key={i} style={{ width: 24, height: 24, borderRadius: 6, background: c, border: "1px solid rgba(255,255,255,0.18)" }} />
                                                        ))}
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className="lovart-white-pill-btn"
                                                        style={{ width: "100%", height: 32, fontSize: 12.5 }}
                                                        onClick={() => void createAndOpenProject({ title: `${kit.name} 设计`, prompt: `请严格遵循品牌套件「${kit.name}」${kit.colors.length ? `（主色 ${kit.colors.join("/")}）` : ""}进行创作：` })}
                                                    >
                                                        带入画布对话
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 16 }}>
                                            {memoryStore.categorizedAssets
                                                .filter((a) => a.category === homeAssetSubTab)
                                                .map((asset) => (
                                                    <div key={asset.id} style={{ borderRadius: 14, overflow: "hidden", background: "#1b1b1e", border: "1px solid rgba(255,255,255,0.08)" }}>
                                                        {asset.url ? <img src={asset.url} alt={asset.name} style={{ width: "100%", aspectRatio: "1", objectFit: "cover", display: "block" }} /> : null}
                                                        <div style={{ padding: 12 }}>
                                                            <strong style={{ fontSize: 13.5, display: "block", marginBottom: 8 }}>{asset.name}</strong>
                                                            <button
                                                                type="button"
                                                                className="lovart-mini-tool"
                                                                style={{ width: "100%", justifyContent: "center" }}
                                                                onClick={() => {
                                                                    if (asset.url) sessionStorage.setItem("yingce:art:skill-launch-refs", JSON.stringify([{ url: asset.url, name: asset.name }]));
                                                                    void createAndOpenProject({ title: asset.name, prompt: `请结合参考素材「${asset.name}」${asset.note ? `（${asset.note}）` : ""}进行视觉创作：` });
                                                                }}
                                                            >
                                                                带入画布对话
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* TAB 3: 灵感采集 (`homeFeedTab === "clipper"` — Live Web Image Extractor Plugin + Promo Card + Clipped Masonry!) */}
                            {homeFeedTab === "clipper" && (
                                <div>
                                    <div className="lovart-home-feature-showcase" style={{ marginBottom: 24 }}>
                                        <div className="lovart-home-feature-visual" style={{ maxWidth: 360 }}>
                                            <img src={CLIPPER_PROMO_URL} alt="随处收藏灵感" style={{ width: "100%", borderRadius: 14, display: "block" }} />
                                        </div>
                                        <div className="lovart-home-feature-copy">
                                            <h3>网页图片抓取与灵感采集插件</h3>
                                            <p>粘贴任意网页链接或图片直链，一键提取图片并传入画布参考素材；还可安装 Chrome / Edge 浏览器扩展，在任意网站悬停图片一键保存。</p>
                                            <div style={{ display: "flex", gap: 8, width: "100%", maxWidth: 520, marginBottom: 12 }}>
                                                <input
                                                    value={homeClipUrl}
                                                    onChange={(e) => setHomeClipUrl(e.target.value)}
                                                    placeholder="输入网页链接或图片直链提取图片，例如 https://www.apple.com.cn"
                                                    onKeyDown={(e) => {
                                                        if (e.key === "Enter" && homeClipUrl.trim()) void handleHomeClipFetch();
                                                    }}
                                                    style={{
                                                        flex: 1,
                                                        height: 38,
                                                        borderRadius: 10,
                                                        border: "1px solid rgba(255,255,255,0.14)",
                                                        background: "#121215",
                                                        color: "#fff",
                                                        padding: "0 14px",
                                                        fontSize: 13,
                                                        outline: "none",
                                                    }}
                                                />
                                                <button type="button" className="lovart-white-pill-btn" disabled={!homeClipUrl.trim() || homeClipLoading} onClick={() => void handleHomeClipFetch()}>
                                                    {homeClipLoading ? "正在抓取…" : "抓取网页图片"}
                                                </button>
                                            </div>
                                            {homeClipError ? <p style={{ color: "#f87171", fontSize: 12.5, margin: "0 0 10px" }}>{homeClipError}</p> : null}
                                            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 12, color: "rgba(255,255,255,0.55)" }}>
                                                <button
                                                    type="button"
                                                    onClick={() => setHubClipperModalOpen(true)}
                                                    style={{
                                                        display: "inline-flex",
                                                        alignItems: "center",
                                                        gap: 6,
                                                        height: 32,
                                                        padding: "0 14px",
                                                        borderRadius: 999,
                                                        background: hubClipperStatus.installed ? "rgba(34,197,94,0.16)" : "rgba(255,255,255,0.1)",
                                                        border: hubClipperStatus.installed ? "1px solid rgba(34,197,94,0.4)" : "1px solid rgba(255,255,255,0.18)",
                                                        color: hubClipperStatus.installed ? "#86efac" : "#ffffff",
                                                        fontWeight: 600,
                                                        fontSize: 12.5,
                                                        cursor: "pointer",
                                                    }}
                                                >
                                                    <IconClipperBox size={13} /> {hubClipperStatus.installed ? `✓ 浏览器采集插件已就绪${hubClipperStatus.autoDetected ? ` (v${hubClipperStatus.version})` : ""} · 用法/更新` : "安装浏览器采集插件 (.zip)"}
                                                </button>
                                                <span>悬停网页任意图片显示「Save to 影策」保存按钮，支持需登录网页</span>
                                            </div>
                                            <ArtClipperInstallModal open={hubClipperModalOpen} onClose={() => setHubClipperModalOpen(false)} />
                                        </div>
                                    </div>

                                    {homeClippedResult ? (
                                        <div style={{ marginBottom: 28 }}>
                                            <div className="lovart-section-head" style={{ marginBottom: 12 }}>
                                                <h2>
                                                    已从「{homeClippedResult.title || homeClippedResult.siteName || homeClippedResult.url}」抓取 {homeClippedResult.images.length} 张图片
                                                </h2>
                                                {homeClippedResult.images.length > 0 ? (
                                                    <button
                                                        type="button"
                                                        className="lovart-white-pill-btn"
                                                        onClick={() => {
                                                            const topImgs = homeClippedResult.images.slice(0, 5).map((img, i) => ({ url: img.proxyUrl || img.url, name: img.alt || `网页参考${i + 1}` }));
                                                            topImgs.forEach((it) => memoryStore.addClippedImage({ url: it.url, title: it.name, sourceUrl: homeClippedResult.url }));
                                                            sessionStorage.setItem("yingce:art:skill-launch-refs", JSON.stringify(topImgs));
                                                            void createAndOpenProject({ title: homeClippedResult.title || "网页灵感参考", prompt: "请参考我从网页抓取的这组视觉图片风格与构图进行创作：" });
                                                        }}
                                                    >
                                                        将前 {Math.min(5, homeClippedResult.images.length)} 张传入参考并开启画布
                                                    </button>
                                                ) : null}
                                            </div>
                                            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 14 }}>
                                                {homeClippedResult.images.map((img, idx) => {
                                                    const u = img.proxyUrl || img.url;
                                                    return (
                                                        <div key={`${u}-${idx}`} style={{ borderRadius: 12, overflow: "hidden", background: "#1b1b1e", border: "1px solid rgba(255,255,255,0.08)" }}>
                                                            <img src={u} alt={img.alt || ""} style={{ width: "100%", height: 168, objectFit: "cover", display: "block" }} loading="lazy" />
                                                            <div style={{ padding: 10, display: "flex", gap: 6 }}>
                                                                <button
                                                                    type="button"
                                                                    className="lovart-mini-tool"
                                                                    style={{ flex: 1, justifyContent: "center", fontSize: 12 }}
                                                                    onClick={() => memoryStore.addClippedImage({ url: u, title: img.alt || homeClippedResult.title || "网页采集", sourceUrl: homeClippedResult.url })}
                                                                >
                                                                    收藏灵感
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="lovart-white-pill-btn"
                                                                    style={{ flex: 1, height: 30, fontSize: 12 }}
                                                                    onClick={() => {
                                                                        memoryStore.addClippedImage({ url: u, title: img.alt || "网页参考", sourceUrl: homeClippedResult.url });
                                                                        sessionStorage.setItem("yingce:art:skill-launch-refs", JSON.stringify([{ url: u, name: img.alt || "网页参考图" }]));
                                                                        void createAndOpenProject({ title: homeClippedResult.title || "网页灵感创作", prompt: "请以这张网页图片作为视觉参考进行创作：" });
                                                                    }}
                                                                >
                                                                    传入参考创作
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ) : null}

                                    {memoryStore.clippedImages.length > 0 ? (
                                        <>
                                            <div className="lovart-section-head" style={{ marginBottom: 12 }}>
                                                <h2>已收藏的网页参考素材（{memoryStore.clippedImages.length}）</h2>
                                            </div>
                                            <div className="lovart-masonry-columns">
                                                {memoryStore.clippedImages.map((clip) => (
                                                    <div key={clip.id} className="lovart-masonry-card">
                                                        <div className="lovart-masonry-art">
                                                            <img src={clip.url} alt={clip.title} style={{ width: "100%", height: "auto", display: "block" }} loading="lazy" />
                                                            <div className="lovart-masonry-hover-cta">
                                                                <button
                                                                    type="button"
                                                                    className="lovart-white-pill-btn"
                                                                    onClick={() => {
                                                                        sessionStorage.setItem("yingce:art:skill-launch-refs", JSON.stringify([{ url: clip.url, name: clip.title }]));
                                                                        void createAndOpenProject({ title: clip.title, prompt: `请以「${clip.title}」作为视觉参考进行创作：` });
                                                                    }}
                                                                >
                                                                    传入画布参考
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </>
                                    ) : null}
                                </div>
                            )}

                            {/* TAB 4: Pinterest (`homeFeedTab === "pinterest"` — Live Search + Hot Tags + 4-Col Masonry!) */}
                            {homeFeedTab === "pinterest" && (
                                <div>
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 18, flexWrap: "wrap" }}>
                                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                            {["极简海报", "包装设计", "电商主图", "时尚人像", "建筑空间", "品牌排版"].map((tag) => (
                                                <button
                                                    key={tag}
                                                    type="button"
                                                    onClick={() => void handleHomePinSearch(tag)}
                                                    style={{
                                                        height: 30,
                                                        padding: "0 14px",
                                                        borderRadius: 999,
                                                        border: 0,
                                                        background: homePinQuery === tag ? "rgba(255,255,255,0.12)" : "transparent",
                                                        color: homePinQuery === tag ? "#fff" : "rgba(255,255,255,0.55)",
                                                        fontSize: 12.5,
                                                        cursor: "pointer",
                                                    }}
                                                >
                                                    {tag}
                                                </button>
                                            ))}
                                        </div>
                                        <div style={{ display: "flex", gap: 8 }}>
                                            <input
                                                aria-label="Pinterest 搜索词"
                                                value={homePinQuery}
                                                onChange={(e) => setHomePinQuery(e.target.value)}
                                                placeholder="搜索 Pinterest 视觉灵感…"
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter" && homePinQuery.trim()) void handleHomePinSearch(homePinQuery);
                                                }}
                                                style={{
                                                    width: 240,
                                                    height: 34,
                                                    borderRadius: 999,
                                                    border: "1px solid rgba(255,255,255,0.12)",
                                                    background: "#1b1b1e",
                                                    color: "#fff",
                                                    padding: "0 14px",
                                                    fontSize: 12.5,
                                                    outline: "none",
                                                }}
                                            />
                                            <button type="button" className="lovart-mini-tool" disabled={homePinLoading || !homePinQuery.trim()} onClick={() => void handleHomePinSearch(homePinQuery)}>
                                                <Search size={13} />
                                                <span>{homePinLoading ? "搜索中…" : "搜索"}</span>
                                            </button>
                                        </div>
                                    </div>

                                    {homePinError ? <p className="art-err-text" role="alert">{homePinError}</p> : null}
                                    {homePinLoading && !homePins.length ? <p className="art-muted-copy" role="status">正在加载 Pinterest 图片…</p> : null}
                                    {!homePinLoading && !homePinError && !homePins.length ? <p className="art-muted-copy" role="status">未找到「{homePinResultQuery}」的图片，试试其他关键词。</p> : null}
                                    <div className="lovart-masonry-columns">
                                        {homePins.map((pin) => ({
                                            id: pin.id,
                                            title: pin.title || "Pinterest 灵感",
                                            coverUrl: pin.proxyImageUrl || pin.proxyThumbUrl,
                                        })).map((pin) => (
                                            <div
                                                key={pin.id}
                                                className="lovart-masonry-card"
                                                onClick={() => {
                                                    sessionStorage.setItem("yingce:art:skill-launch-refs", JSON.stringify([{ url: pin.coverUrl, name: pin.title }]));
                                                    void createAndOpenProject({ title: pin.title, prompt: `请参考这张灵感图「${pin.title}」的构图、色调与光影氛围进行创作：` });
                                                }}
                                            >
                                                <div className="lovart-masonry-art">
                                                    <img src={pin.coverUrl} alt={pin.title} style={{ width: "100%", height: "auto", display: "block" }} loading="lazy" />
                                                    <div className="lovart-masonry-hover-cta">
                                                        <span className="lovart-white-pill-btn">传入参考创作</span>
                                                    </div>
                                                </div>
                                                <div style={{ marginTop: 6, fontSize: 12.5, color: "rgba(255,255,255,0.75)" }}>{pin.title}</div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Sticky Bottom Floating Pill Composer when scrolled down (matching Lovart 2.0 synced composer + Skill pill) */}
                            {showStickyComposer ? (
                                <div className="lovart-sticky-bottom-composer" data-testid="sticky-bottom-composer" onClick={(e) => e.stopPropagation()}>
                                    {selectedHeroSkill || heroAttachments.length > 0 ? (
                                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                            {selectedHeroSkill ? (
                                                <span className="lovart-hero-skill-pill" title={selectedHeroSkill.title}>
                                                    <ScrollText size={13} style={{ opacity: 0.78, flexShrink: 0 }} />
                                                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{selectedHeroSkill.title}</span>
                                                    <button
                                                        type="button"
                                                        aria-label="移除已调用技能"
                                                        onClick={() => setSelectedHeroSkill(null)}
                                                        style={{
                                                            width: 15,
                                                            height: 15,
                                                            borderRadius: 999,
                                                            border: 0,
                                                            background: "rgba(255,255,255,0.12)",
                                                            color: "rgba(255,255,255,0.8)",
                                                            display: "grid",
                                                            placeItems: "center",
                                                            cursor: "pointer",
                                                        }}
                                                    >
                                                        <X size={9} />
                                                    </button>
                                                </span>
                                            ) : null}
                                            {heroAttachments.map((att) => (
                                                <span
                                                    key={att.id}
                                                    style={{
                                                        display: "inline-flex",
                                                        alignItems: "center",
                                                        gap: 5,
                                                        height: 26,
                                                        padding: "0 6px 0 4px",
                                                        borderRadius: 7,
                                                        background: "rgba(255,255,255,0.06)",
                                                        border: "1px solid rgba(255,255,255,0.12)",
                                                        fontSize: 11,
                                                        color: "#e4e4e7",
                                                    }}
                                                >
                                                    <img src={att.url} alt="" style={{ width: 16, height: 16, borderRadius: 4, objectFit: "cover" }} />
                                                    <span style={{ maxWidth: 80, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{att.name}</span>
                                                    <button
                                                        type="button"
                                                        aria-label="移除附件"
                                                        onClick={() => setHeroAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                                                        style={{ border: 0, background: "transparent", color: "rgba(255,255,255,0.65)", cursor: "pointer", padding: 0, display: "grid", placeItems: "center" }}
                                                    >
                                                        <X size={10} />
                                                    </button>
                                                </span>
                                            ))}
                                        </div>
                                    ) : null}
                                    <input
                                        value={heroPrompt}
                                        onChange={(e) => setHeroPrompt(e.target.value)}
                                        placeholder={selectedHeroSkill ? `已调用「${selectedHeroSkill.title}」，输入补充想法…` : "告诉 小影 你的设计想法"}
                                        onKeyDown={(e) => {
                                            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                            if (e.key === "Enter" && !e.shiftKey) {
                                                e.preventDefault();
                                                submitHeroComposer();
                                            }
                                        }}
                                    />
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", position: "relative" }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: 6, position: "relative" }}>
                                            <button type="button" className="lovart-circle-btn" style={{ width: 28, height: 28 }} aria-label="吸底栏添加参考或技能" onClick={() => setStickyPlusOpen((v) => !v)}>
                                                <Plus size={15} />
                                            </button>
                                            {stickyPlusOpen ? (
                                                <div
                                                    style={{
                                                        position: "absolute",
                                                        bottom: "calc(100% + 10px)",
                                                        left: 0,
                                                        width: 280,
                                                        background: "rgba(26,26,30,0.98)",
                                                        border: "1px solid rgba(255,255,255,0.12)",
                                                        borderRadius: 14,
                                                        padding: 8,
                                                        zIndex: 70,
                                                        boxShadow: "0 18px 46px rgba(0,0,0,0.78)",
                                                        display: "flex",
                                                        flexDirection: "column",
                                                        gap: 6,
                                                    }}
                                                >
                                                    <button
                                                        type="button"
                                                        className="lovart-hub-nav-item"
                                                        style={{ width: "100%", height: 34 }}
                                                        onClick={() => {
                                                            setStickyPlusOpen(false);
                                                            heroUploadInputRef.current?.click();
                                                        }}
                                                    >
                                                        <Paperclip size={13} />
                                                        <span>上传参考图片</span>
                                                    </button>
                                                    <div style={{ fontSize: 11, color: "rgba(255,255,255,0.46)", padding: "2px 6px" }}>快速切换 Skill</div>
                                                    <div style={{ maxHeight: 210, overflowY: "auto", display: "flex", flexDirection: "column", gap: 3 }}>
                                                        {mergedHeroSkills.slice(0, 18).map((sk) => (
                                                            <button
                                                                key={`sticky-${sk.id}`}
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedHeroSkill({
                                                                        id: sk.id,
                                                                        title: sk.title,
                                                                        subtitle: sk.subtitle,
                                                                        prompt: sk.prompt,
                                                                        coverUrl: sk.coverUrl || undefined,
                                                                        backendSkillId: sk.backendSkillId,
                                                                        workflowBrief: sk.workflowBrief,
                                                                    });
                                                                    setStickyPlusOpen(false);
                                                                }}
                                                                style={{
                                                                    display: "flex",
                                                                    alignItems: "center",
                                                                    gap: 8,
                                                                    padding: "5px 6px",
                                                                    borderRadius: 8,
                                                                    border: 0,
                                                                    background: selectedHeroSkill?.id === sk.id ? "rgba(255,255,255,0.12)" : "transparent",
                                                                    color: "#f4f4f5",
                                                                    fontSize: 12,
                                                                    textAlign: "left",
                                                                    cursor: "pointer",
                                                                }}
                                                            >
                                                                <ArtSkillThumb title={sk.title} category={sk.category} coverUrl={sk.coverUrl} fallbackCover={sk.fallbackCover} coverType={sk.coverType} variant="mini" />
                                                                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sk.title}</span>
                                                                {selectedHeroSkill?.id === sk.id ? <Check size={13} /> : null}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            ) : null}
                                        </div>
                                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                            <button type="button" className="lovart-circle-btn" style={{ width: 28, height: 28 }} title="小影 Agent" onClick={() => navigate("/art/xiaoying")}>
                                                <IconSmileyAgent size={15} />
                                            </button>
                                            <button type="button" className="lovart-send-btn" style={{ width: 30, height: 30 }} aria-label="发送创意" onClick={submitHeroComposer}>
                                                <ArrowUp size={15} strokeWidth={2.4} />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ) : null}
                        </div>
                    </>
                )}

                {/* ==================== 2. PROJECTS VIEW (1:1 matching 12_lovart_projects_grid.png) ==================== */}
                {initialSection === "projects" && (
                    <div className="lovart-hub-container">
                        <div className="lovart-page-topbar" style={{ justifyContent: "flex-start", gap: 12 }}>
                            <h1 style={{ fontSize: 22 }}>项目</h1>
                            <button type="button" className="lovart-rail-icon-btn" title={projectViewMode === "grid" ? "切换列表视图" : "切换网格视图"} onClick={() => setProjectViewMode((m) => (m === "grid" ? "list" : "grid"))}>
                                {projectViewMode === "grid" ? <List size={16} /> : <LayoutGrid size={16} />}
                            </button>
                        </div>

                        {projectViewMode === "grid" ? (
                            <div className="lovart-projects-grid">
                                <div>
                                    <button type="button" className="lovart-project-new-card" style={{ width: "100%" }} onClick={() => void createAndOpenProject()} aria-label="新建项目卡片">
                                        <Plus size={24} strokeWidth={1.6} />
                                    </button>
                                    <div style={{ marginTop: 8, fontSize: 13.5, fontWeight: 500 }}>新建项目</div>
                                </div>
                                {loadingProjects
                                    ? null
                                    : projects.map((doc) => (
                                          <div key={doc.id} className="lovart-project-card">
                                              <div className="lovart-project-thumb" onClick={() => navigate(`/art/canvas/${encodeURIComponent(doc.id)}`)}>
                                                  {doc.coverUrl ? (
                                                      <img src={doc.coverUrl} alt={doc.title || "项目预览"} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} loading="lazy" />
                                                  ) : (
                                                      <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", color: "rgba(255,255,255,0.28)" }}>
                                                          <Palette size={24} />
                                                      </div>
                                                  )}
                                              </div>
                                              <div className="lovart-project-meta">
                                                  <div style={{ minWidth: 0 }}>
                                                      <strong>{doc.title || "Untitled"}</strong>
                                                      <small>{formatZhDate(doc.updatedAt)}</small>
                                                  </div>
                                                  <div style={{ display: "flex", gap: 2 }}>
                                                      <button
                                                          type="button"
                                                          className="lovart-rail-icon-btn"
                                                          title="创建副本"
                                                          onClick={async () => {
                                                              const detail = await getDesignDocument(doc.id);
                                                              const copyTitle = `${doc.title || "Untitled"} 副本`;
                                                              const clonedDoc = { ...detail.doc, title: copyTitle, metadata: { ...(detail.doc.metadata || {}), subModule: "art" } };
                                                              await createRemoteDesignDocument({
                                                                  title: copyTitle,
                                                                  description: detail.description,
                                                                  coverUrl: detail.coverUrl,
                                                                  pageCount: clonedDoc.pages.length,
                                                                  doc: clonedDoc,
                                                              });
                                                              void refreshProjects();
                                                          }}
                                                      >
                                                          <Copy size={13} />
                                                      </button>
                                                      <button
                                                          type="button"
                                                          className="lovart-rail-icon-btn"
                                                          title="删除项目"
                                                          onClick={async () => {
                                                              await deleteDesignDocument(doc.id);
                                                              void refreshProjects();
                                                          }}
                                                      >
                                                          <Trash2 size={13} />
                                                      </button>
                                                  </div>
                                              </div>
                                          </div>
                                      ))}
                            </div>
                        ) : (
                            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                {projects.map((doc) => (
                                    <div
                                        key={doc.id}
                                        onClick={() => navigate(`/art/canvas/${encodeURIComponent(doc.id)}`)}
                                        style={{
                                            padding: "12px 16px",
                                            borderRadius: 12,
                                            background: "#19191b",
                                            border: "1px solid rgba(255,255,255,0.07)",
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "space-between",
                                            cursor: "pointer",
                                        }}
                                    >
                                        <strong>{doc.title || "Untitled"}</strong>
                                        <span style={{ fontSize: 12, color: "rgba(255,255,255,0.45)" }}>{formatZhDate(doc.updatedAt)}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* ==================== 3. SKILLS VIEW (1:1 matching 05_skills_page.png) ==================== */}
                {initialSection === "skills" && (
                    <div className="lovart-hub-container">
                        <div className="lovart-page-topbar">
                            <h1>技能</h1>
                            <div style={{ position: "relative" }}>
                                <button type="button" className="lovart-white-pill-btn" onClick={() => setSkillCreateMenuOpen((v) => !v)}>
                                    <span>创建</span>
                                    <ChevronDown size={14} />
                                </button>
                                {skillCreateMenuOpen ? (
                                    <div
                                        style={{
                                            position: "absolute",
                                            top: 40,
                                            right: 0,
                                            width: 176,
                                            background: "#1f1f23",
                                            border: "1px solid rgba(255,255,255,0.12)",
                                            borderRadius: 12,
                                            padding: 6,
                                            zIndex: 50,
                                        }}
                                    >
                                        <button
                                            type="button"
                                            className="lovart-hub-nav-item"
                                            style={{ width: "100%", height: 34 }}
                                            onClick={() => {
                                                setSkillCreateMenuOpen(false);
                                                setNewSkillModal(true);
                                            }}
                                        >
                                            <Plus size={14} />
                                            <span>手动创建 Skill</span>
                                        </button>
                                        <button
                                            type="button"
                                            className="lovart-hub-nav-item"
                                            style={{ width: "100%", height: 34 }}
                                            onClick={() => {
                                                setSkillCreateMenuOpen(false);
                                                void createAndOpenProject({ prompt: "帮我沉淀一套可复用的个人品牌视觉 Skill 流程：" });
                                            }}
                                        >
                                            <Bot size={14} />
                                            <span>与小影对话创建</span>
                                        </button>
                                    </div>
                                ) : null}
                            </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid rgba(255,255,255,0.08)", marginBottom: 16 }}>
                            <div style={{ display: "flex", gap: 22 }}>
                                {(
                                    [
                                        ["explore", "探索"],
                                        ["favorites", "收藏"],
                                        ["personal", "个人"],
                                    ] as const
                                ).map(([id, label]) => (
                                    <button key={id} type="button" className={`lovart-underline-tab ${skillTab === id ? "is-active" : ""}`} onClick={() => setSkillTab(id)}>
                                        {label}
                                    </button>
                                ))}
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                {skillSearchOpen ? (
                                    <input
                                        autoFocus
                                        value={skillSearch}
                                        onChange={(e) => setSkillSearch(e.target.value)}
                                        placeholder="搜索技能..."
                                        style={{
                                            height: 28,
                                            borderRadius: 8,
                                            border: "1px solid rgba(255,255,255,0.14)",
                                            background: "#1c1c1f",
                                            color: "#fff",
                                            padding: "0 10px",
                                            fontSize: 12.5,
                                            outline: "none",
                                        }}
                                    />
                                ) : null}
                                <button type="button" className="lovart-rail-icon-btn" aria-label="搜索技能" onClick={() => setSkillSearchOpen((v) => !v)}>
                                    <Search size={15} />
                                </button>
                                <button type="button" className="lovart-rail-icon-btn" aria-label="筛选技能">
                                    <SlidersHorizontal size={15} />
                                </button>
                            </div>
                        </div>

                        {skillTab !== "personal" ? (
                            <>
                                <div style={{ display: "flex", gap: 6, marginBottom: 20, flexWrap: "wrap" }}>
                                    {SKILL_CATEGORY_OPTIONS.map(({ id, label }) => (
                                        <button
                                            key={id}
                                            type="button"
                                            onClick={() => setSkillCategory(id)}
                                            style={{
                                                height: 30,
                                                padding: "0 14px",
                                                borderRadius: 999,
                                                border: 0,
                                                background: skillCategory === id ? "rgba(255,255,255,0.12)" : "transparent",
                                                color: skillCategory === id ? "#fff" : "rgba(255,255,255,0.52)",
                                                fontSize: 12.5,
                                                cursor: "pointer",
                                            }}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>

                                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 20 }}>
                                    {mergedHeroSkills
                                        .filter((s) => (skillTab === "favorites" ? memoryStore.favoriteSkillIds.includes(s.id) : true))
                                        .filter((s) => skillCategory === "For you" || s.category === skillCategory)
                                        .filter((s) => !skillSearch.trim() || s.title.toLowerCase().includes(skillSearch.toLowerCase()) || s.subtitle.toLowerCase().includes(skillSearch.toLowerCase()))
                                        .map((sk) => {
                                            const fav = memoryStore.favoriteSkillIds.includes(sk.id);
                                            return (
                                                <div key={`${sk.category}-${sk.id}`} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                                    <div
                                                        className="lovart-masonry-art"
                                                        style={{ aspectRatio: "4 / 3", cursor: "pointer", background: "#1e1e21" }}
                                                        onClick={() =>
                                                            openSkillPreFlight({
                                                                id: sk.id,
                                                                title: sk.title,
                                                                subtitle: sk.subtitle,
                                                                category: sk.category,
                                                                author: sk.author,
                                                                uses: sk.uses,
                                                                saves: sk.saves,
                                                                coverUrl: sk.coverUrl,
                                                                coverType: sk.coverType,
                                                                examples: sk.examples,
                                                                prompt: sk.prompt,
                                                                maxUpload: sk.maxUpload,
                                                                uploadHint: sk.uploadHint,
                                                                workflowBrief: sk.workflowBrief,
                                                                backendSkillId: sk.backendSkillId,
                                                            })
                                                        }
                                                    >
                                                        <ArtSkillThumb title={sk.title} subtitle={sk.subtitle} category={sk.category} coverUrl={sk.coverUrl} fallbackCover={sk.fallbackCover} coverType={sk.coverType} variant="card" />
                                                        <span className="lovart-masonry-media-badge">{sk.coverType === "video" ? <Play size={10} /> : <ImageIcon size={11} />}</span>
                                                        <div className="lovart-masonry-hover-cta">
                                                            <span className="lovart-white-pill-btn">试用此技能</span>
                                                        </div>
                                                    </div>
                                                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                                        <strong style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sk.title}</strong>
                                                        {sk.badge ? <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 999, background: "rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.72)", flexShrink: 0 }}>{sk.badge}</span> : null}
                                                    </div>
                                                    <p style={{ fontSize: 12.5, color: "rgba(255,255,255,0.48)", margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{sk.subtitle}</p>
                                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: "rgba(255,255,255,0.42)" }}>
                                                        <span>
                                                            {sk.author || "影策"} · 👤 {sk.uses || "0"} · 🔖 {(sk.saves || 0) + (fav ? 1 : 0)}
                                                        </span>
                                                        <button type="button" className="lovart-rail-icon-btn" style={{ width: 24, height: 24 }} title="收藏技能" onClick={() => memoryStore.toggleFavoriteSkill(sk.id)}>
                                                            <Bookmark size={13} fill={fav ? "#ffffff" : "none"} />
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                </div>
                            </>
                        ) : (
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 18 }}>
                                <button type="button" className="lovart-project-new-card" onClick={() => setNewSkillModal(true)}>
                                    <span>+ 创建个人 Skill</span>
                                </button>
                                <button type="button" className="lovart-project-new-card" onClick={() => navigate("/skills")}>
                                    <span>↗ 前往影策主站技能库同步 / 创建</span>
                                </button>
                                {createdYingceSkills.map((sk) => (
                                    <div key={`yingce-${sk.skillId}`} style={{ borderRadius: 14, background: "#19191b", border: "1px solid rgba(56,189,248,0.22)", padding: 18, display: "flex", flexDirection: "column", gap: 8 }}>
                                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                                            <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sk.skillName}</strong>
                                            <span style={{ fontSize: 10.5, padding: "2px 7px", borderRadius: 999, background: "rgba(56,189,248,0.16)", color: "#7dd3fc", flexShrink: 0 }}>影策同步</span>
                                        </div>
                                        <p style={{ fontSize: 12.5, color: "rgba(255,255,255,0.55)", margin: 0, flex: 1 }}>{sk.description || "自动从影策技能库同步"}</p>
                                        <button type="button" className="lovart-white-pill-btn" style={{ width: "100%" }} onClick={() => void createAndOpenProject({ title: sk.skillName, prompt: `使用「${sk.skillName}」技能执行创作`, skill: sk.skillId })}>
                                            在画布运行
                                        </button>
                                    </div>
                                ))}
                                {memoryStore.personalSkills.map((sk) => (
                                    <div key={sk.id} style={{ borderRadius: 14, background: "#19191b", border: "1px solid rgba(255,255,255,0.08)", padding: 18 }}>
                                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                                            <strong>{sk.name}</strong>
                                            <button type="button" className="lovart-rail-icon-btn" onClick={() => memoryStore.removePersonalSkill(sk.id)}>
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                        <p style={{ fontSize: 12.5, color: "rgba(255,255,255,0.55)" }}>{sk.description || sk.promptTemplate}</p>
                                        <button type="button" className="lovart-white-pill-btn" style={{ width: "100%" }} onClick={() => void createAndOpenProject({ title: sk.name, prompt: sk.promptTemplate })}>
                                            在画布运行
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* ==================== 4. MY ASSETS SPLIT-PANE VIEW (1:1 Inline Structured Creation matching Image 3 & 06_my_assets_page.png) ==================== */}
                {initialSection === "assets" && (
                    <div className="lovart-assets-split">
                        <input
                            ref={hubKitLogoRef}
                            type="file"
                            accept="image/*"
                            multiple
                            hidden
                            onChange={(e) => {
                                const files = Array.from(e.target.files || []);
                                e.target.value = "";
                                const kitId = editingHubKitId || activeBrandKit?.id;
                                if (!kitId || !files.length) return;
                                files.forEach((f) => {
                                    const r = new FileReader();
                                    r.onload = () => {
                                        if (typeof r.result === "string") {
                                            const latest = useArtXiaoyingStore.getState().brandKits.find((k) => k.id === kitId);
                                            const logos = [...(latest?.logos || []), r.result];
                                            memoryStore.updateBrandKit(kitId, { logos, logoUrl: logos[0] });
                                        }
                                    };
                                    r.readAsDataURL(f);
                                });
                            }}
                        />
                        <input
                            ref={hubKitPhotoRef}
                            type="file"
                            accept="image/*"
                            multiple
                            hidden
                            onChange={(e) => {
                                const files = Array.from(e.target.files || []);
                                e.target.value = "";
                                const kitId = editingHubKitId || activeBrandKit?.id;
                                if (!kitId || !files.length) return;
                                files.forEach((f) => {
                                    const r = new FileReader();
                                    r.onload = () => {
                                        if (typeof r.result === "string") {
                                            const latest = useArtXiaoyingStore.getState().brandKits.find((k) => k.id === kitId);
                                            const photos = [...(latest?.photos || []), r.result];
                                            memoryStore.updateBrandKit(kitId, { photos });
                                        }
                                    };
                                    r.readAsDataURL(f);
                                });
                            }}
                        />

                        <div className="lovart-assets-left" style={{ display: "flex", flexDirection: "column" }}>
                            <h1 style={{ fontSize: 18, fontWeight: 600, margin: "0 0 14px" }}>我的素材</h1>
                            <div className="lovart-underline-tabs" style={{ marginTop: 0, gap: 18 }}>
                                {(
                                    [
                                        ["brand", "品牌套件"],
                                        ["character", "角色"],
                                        ["product", "产品"],
                                        ["custom", "自定义"],
                                    ] as const
                                ).map(([id, label]) => (
                                    <button
                                        key={id}
                                        type="button"
                                        className={`lovart-underline-tab ${assetTab === id ? "is-active" : ""}`}
                                        onClick={() => {
                                            setAssetTab(id);
                                            setEditingHubKitId(null);
                                            setEditingHubCatId(null);
                                        }}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>

                            {assetTab === "brand" && editingHubKitId && memoryStore.brandKits.some((k) => k.id === editingHubKitId) ? (
                                (() => {
                                    const kit = memoryStore.brandKits.find((k) => k.id === editingHubKitId)!;
                                    const logos = kit.logos || (kit.logoUrl ? [kit.logoUrl] : []);
                                    const fonts = kit.fonts || (kit.headingFont ? [kit.headingFont] : []);
                                    const photos = kit.photos || [];
                                    return (
                                        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: 12 }}>
                                                <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1 }}>
                                                    <button type="button" className="lovart-rail-icon-btn" onClick={() => setEditingHubKitId(null)} aria-label="返回列表">
                                                        <ChevronRight size={15} style={{ transform: "rotate(180deg)" }} />
                                                    </button>
                                                    <input
                                                        value={kit.name}
                                                        onChange={(e) => memoryStore.updateBrandKit(kit.id, { name: e.target.value })}
                                                        placeholder="未命名"
                                                        style={{ flex: 1, background: "transparent", border: 0, outline: "none", color: "#fff", fontSize: 14, fontWeight: 600 }}
                                                    />
                                                </div>
                                                <button
                                                    type="button"
                                                    className="lovart-rail-icon-btn"
                                                    title="删除套件"
                                                    onClick={() => {
                                                        memoryStore.removeBrandKit(kit.id);
                                                        setEditingHubKitId(null);
                                                    }}
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>

                                            <div style={{ paddingBottom: 14, borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                                                <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>描述</div>
                                                <input
                                                    value={kit.tagline}
                                                    onChange={(e) => memoryStore.updateBrandKit(kit.id, { tagline: e.target.value })}
                                                    placeholder="添加描述..."
                                                    style={{ width: "100%", height: 36, borderRadius: 9, border: "1px solid rgba(255,255,255,0.08)", background: "rgba(255,255,255,0.05)", color: "#fff", padding: "0 12px", fontSize: 12.5, outline: "none" }}
                                                />
                                            </div>

                                            <div style={{ padding: "14px 0", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>Logo</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => hubKitLogoRef.current?.click()}
                                                        style={{ border: 0, background: "transparent", color: "rgba(255,255,255,0.7)", fontSize: 12, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                                                    >
                                                        <Plus size={13} /> 添加
                                                    </button>
                                                </div>
                                                {logos.length > 0 ? (
                                                    <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                                                        {logos.map((u, idx) => (
                                                            <img key={idx} src={u} alt="" style={{ width: 48, height: 48, borderRadius: 8, objectFit: "contain", background: "#141417", border: "1px solid rgba(255,255,255,0.12)" }} />
                                                        ))}
                                                    </div>
                                                ) : null}
                                            </div>

                                            <div style={{ padding: "14px 0", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>颜色</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => memoryStore.updateBrandKit(kit.id, { colors: [...kit.colors, ["#e9fb82", "#3b82f6", "#18181b", "#f97316"][kit.colors.length % 4]!] })}
                                                        style={{ border: 0, background: "transparent", color: "rgba(255,255,255,0.7)", fontSize: 12, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                                                    >
                                                        <Plus size={13} /> 添加
                                                    </button>
                                                </div>
                                                {kit.colors.length > 0 ? (
                                                    <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                                                        {kit.colors.map((c, idx) => (
                                                            <input
                                                                key={idx}
                                                                type="color"
                                                                value={c}
                                                                onChange={(e) => {
                                                                    const next = [...kit.colors];
                                                                    next[idx] = e.target.value;
                                                                    memoryStore.updateBrandKit(kit.id, { colors: next });
                                                                }}
                                                                style={{ width: 30, height: 26, border: 0, padding: 0, background: "transparent", cursor: "pointer" }}
                                                            />
                                                        ))}
                                                    </div>
                                                ) : null}
                                            </div>

                                            <div style={{ padding: "14px 0", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>字体</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => setHubFontPickerOpen((v) => !v)}
                                                        style={{ border: 0, background: "transparent", color: "rgba(255,255,255,0.7)", fontSize: 12, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                                                    >
                                                        <Plus size={13} /> 添加
                                                    </button>
                                                </div>
                                                {hubFontPickerOpen ? (
                                                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                                                        {["PingFang SC", "Songti SC", "Georgia", "Helvetica Neue", "Inter"].map((fn) => (
                                                            <button
                                                                key={fn}
                                                                type="button"
                                                                className="lovart-mini-tool"
                                                                style={{ height: 26, fontSize: 11.5 }}
                                                                onClick={() => {
                                                                    const next = Array.from(new Set([...fonts, fn]));
                                                                    memoryStore.updateBrandKit(kit.id, { fonts: next, headingFont: next[0] || fn });
                                                                    setHubFontPickerOpen(false);
                                                                }}
                                                            >
                                                                {fn}
                                                            </button>
                                                        ))}
                                                    </div>
                                                ) : null}
                                                {fonts.length > 0 ? <div style={{ marginTop: 8, fontSize: 12, color: "rgba(255,255,255,0.7)" }}>{fonts.join(" · ")}</div> : null}
                                            </div>

                                            <div style={{ padding: "14px 0", flex: 1 }}>
                                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>照片</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => hubKitPhotoRef.current?.click()}
                                                        style={{ border: 0, background: "transparent", color: "rgba(255,255,255,0.7)", fontSize: 12, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                                                    >
                                                        <Plus size={13} /> 添加
                                                    </button>
                                                </div>
                                                {photos.length > 0 ? (
                                                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginTop: 10 }}>
                                                        {photos.map((p, idx) => (
                                                            <img key={idx} src={p} alt="" style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 8 }} />
                                                        ))}
                                                    </div>
                                                ) : null}
                                            </div>

                                            <button
                                                type="button"
                                                className="lovart-white-pill-btn"
                                                style={{ width: "100%", marginTop: 12 }}
                                                onClick={() => {
                                                    const refs = [...logos.slice(0, 2).map((u) => ({ url: u, name: `${kit.name}-Logo` })), ...photos.slice(0, 3).map((u) => ({ url: u, name: `${kit.name}-视觉` }))];
                                                    if (refs.length) sessionStorage.setItem("yingce:art:skill-launch-refs", JSON.stringify(refs));
                                                    void createAndOpenProject({
                                                        title: `${kit.name || "品牌"} 设计`,
                                                        prompt: `请严格遵循品牌套件「${kit.name || "未命名"}」${kit.tagline ? `（${kit.tagline}）` : ""}${kit.colors.length ? `，标准色 ${kit.colors.join(" / ")}` : ""}进行创作：`,
                                                    });
                                                }}
                                            >
                                                添加到对话
                                            </button>
                                        </div>
                                    );
                                })()
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        className="lovart-project-new-card"
                                        style={{ height: 58, borderRadius: 12, fontSize: 13.5, marginBottom: 14 }}
                                        onClick={() => {
                                            if (assetTab === "brand") {
                                                const created = memoryStore.addBrandKit({
                                                    name: "未命名",
                                                    tagline: "",
                                                    colors: [],
                                                    headingFont: "",
                                                    bodyFont: "",
                                                    logos: [],
                                                    fonts: [],
                                                    photos: [],
                                                });
                                                setSelectedBrandKitId(created.id);
                                                setEditingHubKitId(created.id);
                                            } else {
                                                categorizedAssetInputRef.current?.click();
                                            }
                                        }}
                                    >
                                        <Plus size={15} style={{ marginRight: 6 }} />
                                        <span>{assetTab === "brand" ? "创建品牌套件" : "新建"}</span>
                                    </button>

                                    {assetTab === "brand" ? (
                                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                            {memoryStore.brandKits.map((kit) => (
                                                <div
                                                    key={kit.id}
                                                    onClick={() => {
                                                        setSelectedBrandKitId(kit.id);
                                                        setEditingHubKitId(kit.id);
                                                    }}
                                                    style={{
                                                        padding: "12px 14px",
                                                        borderRadius: 12,
                                                        background: activeBrandKit?.id === kit.id ? "rgba(255,255,255,0.09)" : "rgba(255,255,255,0.03)",
                                                        border: "1px solid rgba(255,255,255,0.08)",
                                                        cursor: "pointer",
                                                        display: "flex",
                                                        alignItems: "center",
                                                        justifyContent: "space-between",
                                                    }}
                                                >
                                                    <div>
                                                        <strong style={{ fontSize: 13.5, display: "block" }}>{kit.name || "未命名"}</strong>
                                                        <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
                                                            {kit.colors.map((c, idx) => (
                                                                <span key={idx} style={{ width: 14, height: 14, borderRadius: 4, background: c }} />
                                                            ))}
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className="lovart-rail-icon-btn"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            memoryStore.removeBrandKit(kit.id);
                                                        }}
                                                    >
                                                        <Trash2 size={13} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                                            {memoryStore.categorizedAssets
                                                .filter((a) => a.category === assetTab)
                                                .map((asset) => (
                                                    <div key={asset.id} onClick={() => setEditingHubCatId(asset.id)} style={{ borderRadius: 10, overflow: "hidden", border: "1px solid rgba(255,255,255,0.08)", background: "#1b1b1e", cursor: "pointer" }}>
                                                        {asset.url ? <img src={asset.url} alt={asset.name} style={{ width: "100%", aspectRatio: "1", objectFit: "cover" }} /> : null}
                                                        <div style={{ padding: "6px 8px", display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11.5 }}>
                                                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{asset.name}</span>
                                                            <button
                                                                type="button"
                                                                className="lovart-rail-icon-btn"
                                                                style={{ width: 22, height: 22 }}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    memoryStore.removeCategorizedAsset(asset.id);
                                                                }}
                                                            >
                                                                <Trash2 size={12} />
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        <div className="lovart-assets-right">
                            {assetTab === "brand" && activeBrandKit ? (
                                <div style={{ width: "100%", maxWidth: 560, borderRadius: 20, background: "var(--user-surface-raised)", border: "1px solid var(--user-border)", padding: 28 }}>
                                    <h2 style={{ margin: "0 0 6px", fontSize: 22 }}>{activeBrandKit.name || "未命名"}</h2>
                                    <p style={{ color: "var(--user-ink-muted)", margin: "0 0 20px", fontSize: 13.5 }}>
                                        {activeBrandKit.tagline || (activeBrandKit.headingFont ? `标准字体：${activeBrandKit.headingFont}` : "在左侧添加描述、Logo、品牌色与参考照片")}
                                    </p>
                                    {activeBrandKit.colors.length > 0 ? (
                                        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 24 }}>
                                            {activeBrandKit.colors.map((c, idx) => (
                                                <div key={idx} style={{ height: 86, borderRadius: 12, background: c, padding: 10, display: "flex", alignItems: "flex-end", border: "1px solid rgba(255,255,255,0.15)" }}>
                                                    <span style={{ padding: "2px 6px", borderRadius: 4, background: "rgba(0,0,0,0.55)", fontSize: 11 }}>{c}</span>
                                                </div>
                                            ))}
                                        </div>
                                    ) : null}
                                    <button
                                        type="button"
                                        className="lovart-white-pill-btn"
                                        onClick={() =>
                                            void createAndOpenProject({
                                                title: `${activeBrandKit.name || "品牌"} 品牌设计`,
                                                prompt: `请严格遵循品牌套件「${activeBrandKit.name || "未命名"}」${activeBrandKit.colors.length ? `（主色 ${activeBrandKit.colors.join("/")}）` : ""}进行创作：`,
                                            })
                                        }
                                    >
                                        添加到画布对话
                                    </button>
                                </div>
                            ) : editingHubCatId && memoryStore.categorizedAssets.some((a) => a.id === editingHubCatId) ? (
                                (() => {
                                    const target = memoryStore.categorizedAssets.find((a) => a.id === editingHubCatId)!;
                                    return (
                                        <div style={{ width: "100%", maxWidth: 500, borderRadius: 20, background: "#1b1b1e", border: "1px solid rgba(255,255,255,0.09)", padding: 28 }}>
                                            {target.url ? <img src={target.url} alt={target.name} style={{ width: "100%", maxHeight: 260, objectFit: "contain", borderRadius: 12, marginBottom: 16, background: "#121214" }} /> : null}
                                            <input
                                                value={target.name}
                                                onChange={(e) => memoryStore.updateCategorizedAsset(target.id, { name: e.target.value })}
                                                style={{ width: "100%", background: "transparent", border: 0, outline: "none", color: "#fff", fontSize: 20, fontWeight: 600, marginBottom: 10 }}
                                            />
                                            <textarea
                                                rows={2}
                                                value={target.note || ""}
                                                onChange={(e) => memoryStore.updateCategorizedAsset(target.id, { note: e.target.value })}
                                                placeholder="添加特征或使用说明..."
                                                style={{ width: "100%", borderRadius: 10, border: "1px solid rgba(255,255,255,0.1)", background: "rgba(255,255,255,0.04)", color: "#fff", padding: 10, fontSize: 13, marginBottom: 16 }}
                                            />
                                            <button
                                                type="button"
                                                className="lovart-white-pill-btn"
                                                onClick={() => {
                                                    if (target.url) sessionStorage.setItem("yingce:art:skill-launch-refs", JSON.stringify([{ url: target.url, name: target.name }]));
                                                    void createAndOpenProject({ title: target.name, prompt: `请以「${target.name}」${target.note ? `（${target.note}）` : ""}作为固定主体进行创作：` });
                                                }}
                                            >
                                                添加到对话
                                            </button>
                                        </div>
                                    );
                                })()
                            ) : (
                                <>
                                    <BrandKitMoodboardShowcase />
                                    <h2 style={{ fontSize: 20, fontWeight: 600, margin: "26px 0 8px" }}>{assetTab === "brand" ? "保持品牌风格一致" : `沉淀常用${assetTab === "character" ? "角色" : assetTab === "product" ? "产品" : "自定义"}资产`}</h2>
                                    <p style={{ fontSize: 13.5, color: "rgba(255,255,255,0.48)", margin: "0 0 20px" }}>{assetTab === "brand" ? "创建品牌套件，生成时保持风格一致" : "上传一次即可在所有无限画布中一键添加到对话"}</p>
                                    <button
                                        type="button"
                                        className="lovart-white-pill-btn"
                                        onClick={() => {
                                            if (assetTab === "brand") {
                                                const created = memoryStore.addBrandKit({
                                                    name: "未命名",
                                                    tagline: "",
                                                    colors: [],
                                                    headingFont: "",
                                                    bodyFont: "",
                                                    logos: [],
                                                    fonts: [],
                                                    photos: [],
                                                });
                                                setSelectedBrandKitId(created.id);
                                                setEditingHubKitId(created.id);
                                            } else {
                                                categorizedAssetInputRef.current?.click();
                                            }
                                        }}
                                    >
                                        新建
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                )}

                {/* ==================== 5. PROFILE VIEW (1:1 matching 07_profile_page.png) ==================== */}
                {initialSection === "profile" && (
                    <div className="lovart-hub-container">
                        {/* Authentic Impasto Oil-Painted Cerulean Cover Banner (`07_profile_page.png`) */}
                        <div
                            style={{
                                height: 200,
                                borderRadius: 18,
                                overflow: "hidden",
                                border: "1px solid rgba(255,255,255,0.08)",
                                background: "#235c91",
                            }}
                        >
                            <img src={PROFILE_COVER_URL} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                        </div>

                        {/* Overlapping Avatar + Actions Row */}
                        <div style={{ padding: "0 16px" }}>
                            <div
                                style={{
                                    position: "relative",
                                    zIndex: 2,
                                    width: 92,
                                    height: 92,
                                    borderRadius: "50%",
                                    background: "#2584f4",
                                    border: "5px solid #141414",
                                    marginTop: -46,
                                    display: "grid",
                                    placeItems: "center",
                                    fontSize: 30,
                                    fontWeight: 800,
                                    color: "#ffffff",
                                }}
                            >
                                {displayName.slice(0, 1).toUpperCase()}
                            </div>

                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
                                <div>
                                    <h1 style={{ fontSize: 26, fontWeight: 700, margin: "0 0 8px" }}>{displayName}</h1>
                                    <div style={{ fontSize: 13, color: "rgba(255,255,255,0.52)", display: "flex", gap: 14 }}>
                                        <span>
                                            <b style={{ color: "#fff" }}>0</b> 关注者
                                        </span>
                                        <span>·</span>
                                        <span>
                                            <b style={{ color: "#fff" }}>0</b> 正在关注
                                        </span>
                                        <span>·</span>
                                        <span>
                                            <b style={{ color: "#fff" }}>{memoryStore.personalSkills.length}</b> 技能使用
                                        </span>
                                        <span>·</span>
                                        <span>
                                            <b style={{ color: "#fff" }}>{publishedDocIds.length}</b> 作品点赞
                                        </span>
                                    </div>
                                </div>

                                <div style={{ display: "flex", gap: 8 }}>
                                    <button type="button" className="lovart-mini-tool" style={{ width: 36, justifyContent: "center", padding: 0 }} title="分享主页" onClick={() => void navigator.clipboard?.writeText(window.location.href)}>
                                        <Share2 size={14} />
                                    </button>
                                    <button
                                        type="button"
                                        className="lovart-mini-tool"
                                        onClick={() => {
                                            setProfileDraft(memoryStore.profileNote);
                                            setProfileEditorOpen(true);
                                        }}
                                    >
                                        <Edit3 size={13} />
                                        <span>编辑资料</span>
                                    </button>
                                </div>
                            </div>

                            <div className="lovart-underline-tabs" style={{ marginTop: 22 }}>
                                <button type="button" className={`lovart-underline-tab ${profileTab === "works" ? "is-active" : ""}`} onClick={() => setProfileTab("works")}>
                                    作品
                                </button>
                                <button type="button" className={`lovart-underline-tab ${profileTab === "skills" ? "is-active" : ""}`} onClick={() => setProfileTab("skills")}>
                                    技能
                                </button>
                            </div>

                            {profileTab === "works" ? (
                                publishedDocIds.length === 0 ? (
                                    <div style={{ padding: "68px 20px", textAlign: "center" }}>
                                        <div style={{ width: 64, height: 52, margin: "0 auto 14px", borderRadius: 10, border: "1.5px solid rgba(255,255,255,0.15)", display: "grid", placeItems: "center", color: "rgba(255,255,255,0.3)" }}>
                                            <ImageIcon size={24} />
                                        </div>
                                        <div style={{ fontSize: 13.5, color: "rgba(255,255,255,0.68)", marginBottom: 14 }}>发布我的第一件作品</div>
                                        <button type="button" className="lovart-white-pill-btn" onClick={() => setPickWorkModal(true)}>
                                            从项目挑选作品
                                        </button>
                                    </div>
                                ) : (
                                    <div className="lovart-projects-grid">
                                        {projects
                                            .filter((p) => publishedDocIds.includes(p.id))
                                            .map((doc) => (
                                                <div key={doc.id} className="lovart-project-card" onClick={() => navigate(`/art/canvas/${encodeURIComponent(doc.id)}`)}>
                                                    <div className="lovart-project-thumb">
                                                        {doc.coverUrl ? (
                                                            <img src={doc.coverUrl} alt={doc.title || "项目封面"} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} loading="lazy" />
                                                        ) : (
                                                            <Palette size={26} style={{ opacity: 0.45 }} />
                                                        )}
                                                    </div>
                                                    <strong>{doc.title || "Untitled"}</strong>
                                                </div>
                                            ))}
                                    </div>
                                )
                            ) : (
                                <div style={{ padding: "48px 20px", textAlign: "center" }}>
                                    <button type="button" className="lovart-white-pill-btn" onClick={() => setNewSkillModal(true)}>
                                        + 发布个人技能
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* ==================== 6. DESIGN COMMISSIONS VIEW (1:1 matching 13_lovart_design_commission.png) ==================== */}
                {initialSection === "schedules" && (
                    <div className="lovart-narrow-wrap">
                        <div className="lovart-page-topbar">
                            <h1>
                                <span>设计委托</span>
                                <Info size={15} style={{ opacity: 0.45 }} />
                            </h1>
                            <button type="button" className="lovart-white-pill-btn" onClick={() => setNewCommissionModal(true)}>
                                新建委托
                            </button>
                        </div>

                        {memoryStore.commissions.length > 0 ? (
                            <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 36 }}>
                                {memoryStore.commissions.map((item) => (
                                    <div
                                        key={item.id}
                                        style={{
                                            borderRadius: 16,
                                            background: "#19191b",
                                            border: "1px solid rgba(255,255,255,0.09)",
                                            padding: "16px 20px",
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "space-between",
                                            gap: 16,
                                        }}
                                    >
                                        <div style={{ minWidth: 0, flex: 1 }}>
                                            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                                                <strong style={{ fontSize: 15 }}>{item.title}</strong>
                                                <span style={{ fontSize: 11.5, padding: "2px 8px", borderRadius: 999, background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.75)" }}>
                                                    {item.scheduleType === "daily" ? `每天 ${item.scheduleTime}` : item.scheduleType === "weekly" ? `每周${item.weekday || "一"} ${item.scheduleTime}` : `单次 ${item.scheduleTime}`}
                                                </span>
                                            </div>
                                            <p style={{ fontSize: 12.5, color: "rgba(255,255,255,0.52)", margin: 0 }}>{item.prompt}</p>
                                            {item.lastRunAt ? <small style={{ display: "inline-block", marginTop: 6, color: "#60a5fa", fontSize: 11.5 }}>最近由小影执行：{new Date(item.lastRunAt).toLocaleString("zh-CN")}</small> : null}
                                        </div>
                                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                            <button
                                                type="button"
                                                className="lovart-mini-tool"
                                                onClick={async () => {
                                                    memoryStore.markCommissionRun(item.id);
                                                    await createAndOpenProject({ title: item.title, prompt: item.prompt });
                                                }}
                                            >
                                                <Play size={13} />
                                                <span>立即交给小影执行</span>
                                            </button>
                                            <button type="button" className={`lovart-switch ${item.enabled ? "is-on" : ""}`} aria-label="启停委托" onClick={() => memoryStore.toggleCommission(item.id)}>
                                                <span />
                                            </button>
                                            <button type="button" className="lovart-rail-icon-btn" aria-label="删除委托" onClick={() => memoryStore.removeCommission(item.id)}>
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : null}

                        <div className="lovart-commission-hero">
                            <h2>设计委托给 小影</h2>
                            <p>长活、慢活、每周都要做的活。定好一次，齐活。</p>
                        </div>

                        <div className="lovart-commission-tpl-grid">
                            {OFFICIAL_COMMISSION_TEMPLATES.map((tpl) => (
                                <button
                                    key={tpl.id}
                                    type="button"
                                    className="lovart-commission-tpl-card"
                                    onClick={() => {
                                        setCommissionForm({
                                            title: tpl.title,
                                            prompt: tpl.prompt,
                                            scheduleType: tpl.scheduleType,
                                            scheduleTime: tpl.scheduleTime,
                                            weekday: tpl.weekday || "周一",
                                            pushTarget: "new",
                                            creditCap: "",
                                        });
                                        setNewCommissionModal(true);
                                    }}
                                >
                                    <div className="lovart-commission-tpl-head">
                                        <span>{tpl.title}</span>
                                        <Plus size={16} style={{ opacity: 0.75 }} />
                                    </div>
                                    <CommissionTemplateArt kind={tpl.coverType} />
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* ==================== 7. XIAOYING PERSONA & MEMORY CENTER (1:1 matching 14_lovart_arti_persona.png) ==================== */}
                {initialSection === "xiaoying" && (
                    <div className="lovart-narrow-wrap">
                        <div className="lovart-persona-card">
                            <div className="lovart-persona-top">
                                <div className="lovart-persona-avatar">
                                    <XiaoyingPixelGhost size={68} />
                                </div>
                                <div style={{ flex: 1 }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                                        <strong style={{ fontSize: 22 }}>小影</strong>
                                        <span className="lovart-lv-badge">Lv.{xiaoyingLevel}</span>
                                    </div>
                                    <div style={{ fontSize: 13.5, color: "rgba(255,255,255,0.52)", display: "inline-flex", alignItems: "center", gap: 6 }}>
                                        <span>从零开始。越用，越像你</span>
                                        <Info size={13} />
                                    </div>
                                </div>
                            </div>

                            <button
                                type="button"
                                className="lovart-persona-row"
                                onClick={() => {
                                    setProfileDraft(memoryStore.profileNote);
                                    setProfileEditorOpen(true);
                                }}
                            >
                                <span className="lovart-persona-row-icon">
                                    <Bot size={17} />
                                </span>
                                <div style={{ flex: 1 }}>
                                    <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 3 }}>说说你自己</div>
                                    <div style={{ fontSize: 12.5, color: "rgba(255,255,255,0.52)" }}>{memoryStore.profileNote || "你讨厌什么，比你喜欢什么更重要。比如，二房东奶油风装修。"}</div>
                                </div>
                                <ChevronRight size={16} style={{ opacity: 0.45 }} />
                            </button>

                            <button type="button" className="lovart-persona-row" onClick={() => portfolioInputRef.current?.click()}>
                                <span className="lovart-persona-row-icon">
                                    <Upload size={17} />
                                </span>
                                <div style={{ flex: 1 }}>
                                    <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 3 }}>上传作品</div>
                                    <div style={{ fontSize: 12.5, color: "rgba(255,255,255,0.52)" }}>
                                        {memoryStore.portfolioItems.length > 0 ? `已学习 ${memoryStore.portfolioItems.length} 份代表作，已掌握你的排版与配色习惯` : "作品、简历，什么都行。它读完，你的排版、配色和字体习惯，全有数。"}
                                    </div>
                                </div>
                                <ChevronRight size={16} style={{ opacity: 0.45 }} />
                            </button>
                        </div>

                        <h2 style={{ fontSize: 14.5, fontWeight: 600, marginBottom: 14 }}>我能主动做的</h2>
                        <div className="lovart-cap-grid">
                            <div className="lovart-cap-card">
                                <div style={{ display: "flex", gap: 12 }}>
                                    <span className="lovart-persona-row-icon">
                                        <ScanEye size={16} />
                                    </span>
                                    <div>
                                        <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>画布巡检</strong>
                                        <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.52)", lineHeight: 1.5 }}>小影会定期翻看你的画布，发现问题提前告诉你。</span>
                                    </div>
                                </div>
                                <button type="button" className={`lovart-switch ${memoryStore.capabilities.canvasInspect ? "is-on" : ""}`} aria-label="画布巡检开关" onClick={() => memoryStore.toggleCapability("canvasInspect")}>
                                    <span />
                                </button>
                            </div>

                            <div className="lovart-cap-card">
                                <div style={{ display: "flex", gap: 12 }}>
                                    <span className="lovart-persona-row-icon">
                                        <FileSearch size={16} />
                                    </span>
                                    <div>
                                        <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>设计调研</strong>
                                        <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.52)", lineHeight: 1.5 }}>新项目？我帮你全网找参考。竞品、配色、案例，整理成报告，齐活。</span>
                                    </div>
                                </div>
                                <button type="button" className={`lovart-switch ${memoryStore.capabilities.designResearch ? "is-on" : ""}`} aria-label="设计调研开关" onClick={() => memoryStore.toggleCapability("designResearch")}>
                                    <span />
                                </button>
                            </div>

                            <div className="lovart-cap-card">
                                <div style={{ display: "flex", gap: 12 }}>
                                    <span className="lovart-persona-row-icon">
                                        <Brain size={16} />
                                    </span>
                                    <div>
                                        <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>自动更新记忆</strong>
                                        <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.52)", lineHeight: 1.5 }}>说过的偏好、传过的作品集，小影都记着，不用再交代。</span>
                                    </div>
                                </div>
                                <button type="button" className={`lovart-switch ${memoryStore.capabilities.autoMemory ? "is-on" : ""}`} aria-label="自动更新记忆开关" onClick={() => memoryStore.toggleCapability("autoMemory")}>
                                    <span />
                                </button>
                            </div>

                            <div className="lovart-cap-card">
                                <div style={{ display: "flex", gap: 12 }}>
                                    <span className="lovart-persona-row-icon">
                                        <ScrollText size={16} />
                                    </span>
                                    <div>
                                        <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>自进化技能</strong>
                                        <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.52)", lineHeight: 1.5 }}>你做顺手的流程，小影会存成技能，用得上时主动提给你。</span>
                                    </div>
                                </div>
                                <button type="button" className={`lovart-switch ${memoryStore.capabilities.selfEvolveSkill ? "is-on" : ""}`} aria-label="自进化技能开关" onClick={() => memoryStore.toggleCapability("selfEvolveSkill")}>
                                    <span />
                                </button>
                            </div>

                            <div className="lovart-cap-card" style={{ cursor: "pointer" }} onClick={() => void createAndOpenProject({ tool: "comment" })}>
                                <div style={{ display: "flex", gap: 12 }}>
                                    <span className="lovart-persona-row-icon">
                                        <MessageSquare size={16} />
                                    </span>
                                    <div>
                                        <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>反馈改稿</strong>
                                        <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.52)", lineHeight: 1.5 }}>同事、甲方在画布上留的意见，一键发给小影，它直接改。</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                            <h2 style={{ fontSize: 14.5, fontWeight: 600, margin: 0 }}>我学会的</h2>
                            <button
                                type="button"
                                className="lovart-mini-tool"
                                onClick={() => {
                                    useGlobalAgentStore.getState().setPage({
                                        label: "创意画板 · 小影记忆中心",
                                        context: { route: "/art/xiaoying" } as never,
                                    });
                                    useGlobalAgentStore.getState().requestPrefill({
                                        text: "小影，请记住我接下来的设计审美偏好，并在后续画布创作中遵循：",
                                        autoSubmit: false,
                                    });
                                }}
                            >
                                <MessageSquare size={13} />
                                <span>通过对话修改记忆</span>
                            </button>
                        </div>
                        <div className="lovart-underline-tabs" style={{ marginTop: 0 }}>
                            {(
                                [
                                    ["memories", "记忆"],
                                    ["skills", "自进化技能"],
                                    ["logs", "进化日志"],
                                ] as const
                            ).map(([id, label]) => (
                                <button key={id} type="button" className={`lovart-underline-tab ${learnedTab === id ? "is-active" : ""}`} onClick={() => setLearnedTab(id)}>
                                    {label}
                                </button>
                            ))}
                        </div>

                        {learnedTab === "memories" && (
                            <div style={{ minHeight: 160 }}>
                                {memoryStore.memories.length === 0 ? (
                                    <div style={{ padding: "56px 20px", textAlign: "center", color: "rgba(255,255,255,0.5)" }}>
                                        <div style={{ marginBottom: 14, fontSize: 13.5 }}>暂无记忆</div>
                                        <button type="button" className="lovart-mini-tool" style={{ margin: "0 auto" }} onClick={() => setProfileEditorOpen(true)}>
                                            去完善
                                        </button>
                                    </div>
                                ) : (
                                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                                        {memoryStore.memories.map((m) => (
                                            <div
                                                key={m.id}
                                                style={{
                                                    padding: "12px 16px",
                                                    borderRadius: 12,
                                                    background: "#19191b",
                                                    border: "1px solid rgba(255,255,255,0.07)",
                                                    display: "flex",
                                                    alignItems: "center",
                                                    justifyContent: "space-between",
                                                }}
                                            >
                                                <span style={{ fontSize: 13.5 }}>{m.text}</span>
                                                <button type="button" className="lovart-rail-icon-btn" onClick={() => memoryStore.removeMemory(m.id)}>
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {learnedTab === "skills" && (
                            <div style={{ minHeight: 160 }}>
                                {memoryStore.personalSkills.length === 0 ? (
                                    <div style={{ padding: "56px 20px", textAlign: "center", color: "rgba(255,255,255,0.5)" }}>
                                        <div style={{ marginBottom: 14, fontSize: 13.5 }}>暂无自进化技能</div>
                                        <button type="button" className="lovart-mini-tool" style={{ margin: "0 auto" }} onClick={() => setNewSkillModal(true)}>
                                            + 添加常用工作流技能
                                        </button>
                                    </div>
                                ) : (
                                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                                        {memoryStore.personalSkills.map((sk) => (
                                            <div key={sk.id} style={{ padding: "12px 16px", borderRadius: 12, background: "#19191b", border: "1px solid rgba(255,255,255,0.07)" }}>
                                                <strong>{sk.name}</strong>
                                                <div style={{ fontSize: 12.5, color: "rgba(255,255,255,0.55)", marginTop: 4 }}>{sk.promptTemplate}</div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {learnedTab === "logs" && (
                            <div style={{ minHeight: 160, display: "flex", flexDirection: "column", gap: 10 }}>
                                {memoryStore.evolutionLogs.length === 0 ? (
                                    <div style={{ padding: "56px 20px", textAlign: "center", color: "rgba(255,255,255,0.5)", fontSize: 13.5 }}>暂无进化日志</div>
                                ) : (
                                    memoryStore.evolutionLogs.map((log) => (
                                        <div key={log.id} style={{ padding: "12px 16px", borderRadius: 12, background: "#19191b", border: "1px solid rgba(255,255,255,0.07)" }}>
                                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
                                                <strong>{log.title}</strong>
                                                <small style={{ color: "rgba(255,255,255,0.42)" }}>{new Date(log.createdAt).toLocaleTimeString("zh-CN")}</small>
                                            </div>
                                            <div style={{ fontSize: 12.5, color: "rgba(255,255,255,0.56)", marginTop: 4 }}>{log.detail}</div>
                                        </div>
                                    ))
                                )}
                            </div>
                        )}
                    </div>
                )}
            </main>

            {/* ==================== MODAL: 创建设计委托 (1:1 matching 08_schedules_new_modal.png) ==================== */}
            {newCommissionModal && (
                <div className="lovart-modal-backdrop" onClick={() => setNewCommissionModal(false)}>
                    <div className="lovart-modal-card" onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
                            <strong style={{ fontSize: 16 }}>创建设计委托</strong>
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                <button
                                    type="button"
                                    style={{ background: "transparent", border: 0, color: "var(--user-ink-muted)", fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}
                                    onClick={() => {
                                        const tpl = OFFICIAL_COMMISSION_TEMPLATES[0]!;
                                        setCommissionForm((f) => ({ ...f, title: tpl.title, prompt: tpl.prompt, scheduleType: tpl.scheduleType, scheduleTime: tpl.scheduleTime }));
                                    }}
                                >
                                    <LayoutGrid size={13} />
                                    <span>从模板创建</span>
                                </button>
                                <span style={{ width: 1, height: 12, background: "var(--user-border)" }} />
                                <button type="button" className="lovart-rail-icon-btn" onClick={() => setNewCommissionModal(false)}>
                                    <X size={16} />
                                </button>
                            </div>
                        </div>

                        <div className="lovart-field">
                            <label>名称</label>
                            <div style={{ display: "flex", gap: 8 }}>
                                <span style={{ width: 38, height: 38, borderRadius: 10, background: "var(--user-surface-muted)", border: "1px solid var(--user-border)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                                    <Lightbulb size={16} />
                                </span>
                                <input value={commissionForm.title} onChange={(e) => setCommissionForm((f) => ({ ...f, title: e.target.value }))} placeholder="请输入名称" />
                            </div>
                        </div>

                        <div className="lovart-field">
                            <label>指令</label>
                            <div style={{ borderRadius: 12, background: "var(--user-surface-muted)", border: "1px solid var(--user-border)", padding: 12 }}>
                                <textarea
                                    rows={3}
                                    value={commissionForm.prompt}
                                    onChange={(e) => setCommissionForm((f) => ({ ...f, prompt: e.target.value }))}
                                    placeholder="请描述这个设计委托要做什么..."
                                    style={{ background: "transparent", border: 0, padding: 0 }}
                                />
                                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                                    <button type="button" className="lovart-circle-btn" style={{ width: 26, height: 26 }} onClick={() => handleLaunchTool("quick-edit")}>
                                        <Plus size={15} />
                                    </button>
                                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, color: "var(--user-ink)" }}>
                                        <IconSmileyAgent size={14} />
                                        <span>小影 Agent</span>
                                        <ChevronDown size={12} style={{ opacity: 0.6 }} />
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="lovart-field">
                            <label>执行时间</label>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                                <select value={commissionForm.scheduleType} onChange={(e) => setCommissionForm((f) => ({ ...f, scheduleType: e.target.value as "daily" | "weekly" | "once" }))}>
                                    <option value="daily">每天</option>
                                    <option value="weekly">每周</option>
                                    <option value="once">单次执行</option>
                                </select>
                                <select value={commissionForm.scheduleTime} onChange={(e) => setCommissionForm((f) => ({ ...f, scheduleTime: e.target.value }))}>
                                    {["08:00", "09:00", "10:00", "12:00", "14:00", "18:00", "20:00"].map((t) => (
                                        <option key={t} value={t}>
                                            {t}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div className="lovart-field">
                            <label>任务推送至</label>
                            <select value={commissionForm.pushTarget} onChange={(e) => setCommissionForm((f) => ({ ...f, pushTarget: e.target.value }))}>
                                <option value="new">新建项目</option>
                                {projects.slice(0, 6).map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.title || "Untitled"}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="lovart-field">
                            <label>积分消耗上限</label>
                            <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                                <input value={commissionForm.creditCap} onChange={(e) => setCommissionForm((f) => ({ ...f, creditCap: e.target.value }))} placeholder="请输入积分消耗上限" style={{ paddingRight: 110 }} />
                                <span style={{ position: "absolute", right: 12, fontSize: 12, color: "var(--user-ink-soft)" }}>当前积分：99</span>
                            </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 18 }}>
                            <button
                                type="button"
                                style={{
                                    background: "transparent",
                                    border: 0,
                                    color: commissionForm.prompt.trim() ? "var(--user-ink)" : "var(--user-ink-soft)",
                                    fontSize: 12.5,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 6,
                                    cursor: commissionForm.prompt.trim() ? "pointer" : "default",
                                }}
                                onClick={() => {
                                    if (!commissionForm.prompt.trim()) return;
                                    setNewCommissionModal(false);
                                    void createAndOpenProject({ title: commissionForm.title.trim() || "设计委托试运行", prompt: commissionForm.prompt.trim() });
                                }}
                            >
                                <Play size={13} />
                                <span>点击试运行</span>
                            </button>

                            <div style={{ display: "flex", gap: 10 }}>
                                <button type="button" className="lovart-mini-tool" onClick={() => setNewCommissionModal(false)}>
                                    取消
                                </button>
                                <button
                                    type="button"
                                    className="lovart-white-pill-btn"
                                    style={{ opacity: commissionForm.title.trim() && commissionForm.prompt.trim() ? 1 : 0.4 }}
                                    onClick={() => {
                                        if (!commissionForm.title.trim() || !commissionForm.prompt.trim()) return;
                                        memoryStore.addCommission({
                                            title: commissionForm.title.trim(),
                                            prompt: commissionForm.prompt.trim(),
                                            scheduleType: commissionForm.scheduleType,
                                            scheduleTime: commissionForm.scheduleTime,
                                            weekday: commissionForm.weekday,
                                            coverGradient: "radar",
                                        });
                                        setCommissionForm({ title: "", prompt: "", scheduleType: "daily", scheduleTime: "09:00", weekday: "周一", pushTarget: "new", creditCap: "" });
                                        setNewCommissionModal(false);
                                    }}
                                >
                                    创建
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL: 说说你自己 */}
            {profileEditorOpen && (
                <div className="lovart-modal-backdrop" onClick={() => setProfileEditorOpen(false)}>
                    <div className="lovart-modal-card" onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                            <strong style={{ fontSize: 16 }}>说说你自己（小影长期审美记忆）</strong>
                            <button type="button" className="lovart-rail-icon-btn" onClick={() => setProfileEditorOpen(false)}>
                                <X size={16} />
                            </button>
                        </div>
                        <div className="lovart-field">
                            <label>你偏爱的风格、色调、字体，以及明确讨厌的元素</label>
                            <textarea rows={4} value={profileDraft} onChange={(e) => setProfileDraft(e.target.value)} placeholder="例如：偏爱极简瑞士网格排版、自然侧逆光与低饱和高级灰；拒绝高饱和廉价霓虹发光字与过度拥挤角标。" />
                        </div>
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                            <button type="button" className="lovart-mini-tool" onClick={() => setProfileEditorOpen(false)}>
                                取消
                            </button>
                            <button
                                type="button"
                                className="lovart-white-pill-btn"
                                onClick={() => {
                                    memoryStore.setProfileNote(profileDraft);
                                    setProfileEditorOpen(false);
                                }}
                            >
                                保存到小影记忆
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL: 创建品牌套件 */}
            {newBrandModal && (
                <div className="lovart-modal-backdrop" onClick={() => setNewBrandModal(false)}>
                    <div className="lovart-modal-card" onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                            <strong style={{ fontSize: 16 }}>创建品牌套件</strong>
                            <button type="button" className="lovart-rail-icon-btn" onClick={() => setNewBrandModal(false)}>
                                <X size={16} />
                            </button>
                        </div>
                        <div className="lovart-field">
                            <label>品牌名称</label>
                            <input value={brandForm.name} onChange={(e) => setBrandForm((f) => ({ ...f, name: e.target.value }))} placeholder="例如：NORVEN Studio" />
                        </div>
                        <div className="lovart-field">
                            <label>品牌调性口号</label>
                            <input value={brandForm.tagline} onChange={(e) => setBrandForm((f) => ({ ...f, tagline: e.target.value }))} placeholder="极简建筑感 · 自然低饱和" />
                        </div>
                        <div className="lovart-field">
                            <label>品牌标准色板</label>
                            <div style={{ display: "flex", gap: 10 }}>
                                <input type="color" value={brandForm.c1} onChange={(e) => setBrandForm((f) => ({ ...f, c1: e.target.value }))} style={{ width: 56, height: 38, padding: 2 }} />
                                <input type="color" value={brandForm.c2} onChange={(e) => setBrandForm((f) => ({ ...f, c2: e.target.value }))} style={{ width: 56, height: 38, padding: 2 }} />
                                <input type="color" value={brandForm.c3} onChange={(e) => setBrandForm((f) => ({ ...f, c3: e.target.value }))} style={{ width: 56, height: 38, padding: 2 }} />
                            </div>
                        </div>
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                            <button type="button" className="lovart-mini-tool" onClick={() => setNewBrandModal(false)}>
                                取消
                            </button>
                            <button
                                type="button"
                                className="lovart-white-pill-btn"
                                onClick={() => {
                                    if (!brandForm.name.trim()) return;
                                    memoryStore.addBrandKit({
                                        name: brandForm.name.trim(),
                                        tagline: brandForm.tagline.trim(),
                                        colors: [brandForm.c1, brandForm.c2, brandForm.c3],
                                        headingFont: brandForm.headingFont,
                                        bodyFont: "PingFang SC",
                                    });
                                    setNewBrandModal(false);
                                }}
                            >
                                保存品牌套件
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL: 创建个人技能 */}
            {newSkillModal && (
                <div className="lovart-modal-backdrop" onClick={() => setNewSkillModal(false)}>
                    <div className="lovart-modal-card" onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                            <strong style={{ fontSize: 16 }}>创建个人 Skill</strong>
                            <button type="button" className="lovart-rail-icon-btn" onClick={() => setNewSkillModal(false)}>
                                <X size={16} />
                            </button>
                        </div>
                        <div className="lovart-field">
                            <label>技能名称</label>
                            <input value={skillForm.name} onChange={(e) => setSkillForm((f) => ({ ...f, name: e.target.value }))} placeholder="例如：高定护肤冷调主图公式" />
                        </div>
                        <div className="lovart-field">
                            <label>一句话说明</label>
                            <input value={skillForm.description} onChange={(e) => setSkillForm((f) => ({ ...f, description: e.target.value }))} placeholder="用于快速复现品牌统一质感" />
                        </div>
                        <div className="lovart-field">
                            <label>执行指令模板</label>
                            <textarea rows={3} value={skillForm.promptTemplate} onChange={(e) => setSkillForm((f) => ({ ...f, promptTemplate: e.target.value }))} placeholder="输入该技能的标准视觉提示词与排版要求..." />
                        </div>
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                            <button type="button" className="lovart-mini-tool" onClick={() => setNewSkillModal(false)}>
                                取消
                            </button>
                            <button
                                type="button"
                                className="lovart-white-pill-btn"
                                onClick={() => {
                                    if (!skillForm.name.trim() || !skillForm.promptTemplate.trim()) return;
                                    memoryStore.addPersonalSkill({
                                        name: skillForm.name.trim(),
                                        category: skillForm.category,
                                        description: skillForm.description.trim(),
                                        promptTemplate: skillForm.promptTemplate.trim(),
                                    });
                                    setSkillForm({ name: "", category: "Branding", description: "", promptTemplate: "" });
                                    setNewSkillModal(false);
                                    setSkillTab("personal");
                                }}
                            >
                                保存个人技能
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL: 从项目挑选作品发布到个人主页 */}
            {pickWorkModal && (
                <div className="lovart-modal-backdrop" onClick={() => setPickWorkModal(false)}>
                    <div className="lovart-modal-card" onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                            <strong style={{ fontSize: 16 }}>从项目挑选作品展示</strong>
                            <button type="button" className="lovart-rail-icon-btn" onClick={() => setPickWorkModal(false)}>
                                <X size={16} />
                            </button>
                        </div>
                        {projects.length === 0 ? (
                            <p style={{ color: "rgba(255,255,255,0.55)", fontSize: 13.5 }}>暂无画板项目，请先新建项目创作。</p>
                        ) : (
                            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 260, overflowY: "auto", marginBottom: 16 }}>
                                {projects.map((p) => {
                                    const selected = publishedDocIds.includes(p.id);
                                    return (
                                        <button
                                            key={p.id}
                                            type="button"
                                            className="lovart-hub-nav-item"
                                            style={{ justifyContent: "space-between", background: selected ? "rgba(59,130,246,0.18)" : "rgba(255,255,255,0.04)" }}
                                            onClick={() => setPublishedDocIds((ids) => (ids.includes(p.id) ? ids.filter((x) => x !== p.id) : [...ids, p.id]))}
                                        >
                                            <span>{p.title || "Untitled"}</span>
                                            <span style={{ fontSize: 12, color: selected ? "#60a5fa" : "rgba(255,255,255,0.45)" }}>{selected ? "已展示" : "点击展示"}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                        <div style={{ display: "flex", justifyContent: "flex-end" }}>
                            <button type="button" className="lovart-white-pill-btn" onClick={() => setPickWorkModal(false)}>
                                完成
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ==================== MODAL: 1:1 Two-Column Skill Pre-Flight Launch Modal (`Image 5: 海报设计 / 开始制作`) ==================== */}
            {skillLaunchModal && (
                <div className="lovart-modal-backdrop" onClick={() => setSkillLaunchModal(null)}>
                    <div className="lovart-skill-launch-modal" role="dialog" aria-label={skillLaunchModal.title} onClick={(e) => e.stopPropagation()}>
                        <input
                            ref={skillUploadInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            hidden
                            onChange={(e) => {
                                handleSkillFilesAdd(e.target.files);
                                e.target.value = "";
                            }}
                        />

                        {/* Left Column: Title + Author + Share/Save + Preview Stage + 5 Example Thumbnails */}
                        <div className="lovart-skill-launch-left">
                            <h2 style={{ fontSize: 20, fontWeight: 600, margin: "0 0 12px", color: "#ffffff" }}>{skillLaunchModal.title}</h2>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                    <span style={{ width: 24, height: 24, borderRadius: "50%", background: "linear-gradient(135deg, #f59e0b, #ea580c)", display: "grid", placeItems: "center", fontSize: 11, fontWeight: 700, color: "#fff" }}>
                                        {skillLaunchModal.author.slice(0, 1).toUpperCase()}
                                    </span>
                                    <strong style={{ fontSize: 13, color: "#f4f4f5" }}>{skillLaunchModal.author}</strong>
                                </div>
                                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                    <button type="button" className="lovart-mini-tool" style={{ height: 28, padding: "0 10px" }} title="复制链接分享" onClick={() => void navigator.clipboard?.writeText(window.location.href)}>
                                        <Share2 size={13} />
                                    </button>
                                    <button type="button" className="lovart-mini-tool" style={{ height: 28, padding: "0 10px", gap: 5 }} onClick={() => memoryStore.toggleFavoriteSkill(skillLaunchModal.id)}>
                                        <Bookmark size={13} fill={memoryStore.favoriteSkillIds.includes(skillLaunchModal.id) ? "#ffffff" : "none"} />
                                        <span style={{ fontSize: 12 }}>
                                            {skillLaunchModal.saves >= 1000 ? `${(skillLaunchModal.saves / 1000).toFixed(0)}k` : skillLaunchModal.saves + (memoryStore.favoriteSkillIds.includes(skillLaunchModal.id) ? 1 : 0)}
                                        </span>
                                    </button>
                                </div>
                            </div>

                            <p style={{ fontSize: 13, color: "rgba(255,255,255,0.78)", margin: "0 0 4px" }}>{skillLaunchModal.subtitle}</p>
                            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.42)", marginBottom: 14 }}>已使用 {skillLaunchModal.uses} 次</div>

                            <div style={{ fontSize: 12.5, fontWeight: 600, color: "rgba(255,255,255,0.88)", marginBottom: 8 }}>{skillLaunchModal.examples.length > 0 ? "效果示例" : "技能工作流蓝图"}</div>
                            {(() => {
                                const activeEx = skillLaunchModal.examples[skillPreviewIdx] || skillLaunchModal.examples[0] || (skillLaunchModal.coverUrl ? { type: skillLaunchModal.coverType, url: skillLaunchModal.coverUrl } : null);
                                const isActiveVideo = Boolean(activeEx?.url && activeEx.type === "video" && /\.(mp4|webm|mov|m4v|m3u8)(\?|$)/i.test(activeEx.url));
                                return (
                                    <div className="lovart-skill-launch-stage">
                                        {activeEx && activeEx.url && !skillModalMediaFailed ? (
                                            isActiveVideo ? (
                                                <video src={activeEx.url} poster={skillLaunchModal.coverType === "image" ? skillLaunchModal.coverUrl : undefined} controls autoPlay muted loop playsInline onError={() => setSkillModalMediaFailed(true)} />
                                            ) : (
                                                <img src={activeEx.url} alt={skillLaunchModal.title} onError={() => setSkillModalMediaFailed(true)} />
                                            )
                                        ) : (
                                            <SkillBlueprintCover title={skillLaunchModal.title} subtitle={skillLaunchModal.workflowBrief || skillLaunchModal.subtitle} category={skillLaunchModal.category || "Ads & Creative"} size="modal" />
                                        )}
                                    </div>
                                );
                            })()}

                            {skillLaunchModal.examples.length > 1 ? (
                                <div className="lovart-skill-launch-thumbs">
                                    {skillLaunchModal.examples.map((ex, idx) => (
                                        <button key={`${ex.url}-${idx}`} type="button" className={`lovart-skill-launch-thumb ${skillPreviewIdx === idx ? "is-active" : ""}`} onClick={() => setSkillPreviewIdx(idx)}>
                                            {ex.type === "video" && /\.(mp4|webm|mov|m4v|m3u8)(\?|$)/i.test(ex.url) ? (
                                                <>
                                                    <video src={ex.url} muted playsInline preload="metadata" />
                                                    <span style={{ position: "absolute", right: 3, bottom: 3, width: 16, height: 16, borderRadius: 999, background: "rgba(0,0,0,0.72)", color: "#fff", display: "grid", placeItems: "center" }}>
                                                        <Play size={9} fill="#fff" />
                                                    </span>
                                                </>
                                            ) : (
                                                <img src={ex.url} alt={`示例 ${idx + 1}`} />
                                            )}
                                        </button>
                                    ))}
                                </div>
                            ) : null}
                        </div>

                        {/* Right Column: `开始制作` + Upload Dropzone (up to 5 images) + `补充描述` + White `开始制作` CTA */}
                        <div className="lovart-skill-launch-right">
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 18 }}>
                                <strong style={{ fontSize: 18, color: "#ffffff" }}>开始制作</strong>
                                <button type="button" className="lovart-rail-icon-btn" aria-label="关闭弹窗" onClick={() => setSkillLaunchModal(null)}>
                                    <X size={17} />
                                </button>
                            </div>

                            <div style={{ fontSize: 13, fontWeight: 500, color: "rgba(255,255,255,0.88)", marginBottom: 8 }}>上传文件</div>
                            <div
                                className={`lovart-skill-dropzone ${skillDragOver ? "is-dragover" : ""}`}
                                onClick={() => skillUploadInputRef.current?.click()}
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    setSkillDragOver(true);
                                }}
                                onDragLeave={() => setSkillDragOver(false)}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    setSkillDragOver(false);
                                    handleSkillFilesAdd(e.dataTransfer.files);
                                }}
                            >
                                <Upload size={18} style={{ opacity: 0.65 }} />
                                <span>点击/拖拽上传</span>
                            </div>
                            <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.38)", marginTop: 6, marginBottom: 16 }}>{skillLaunchModal.uploadHint}</div>

                            {skillUploadedFiles.length > 0 ? (
                                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
                                    {skillUploadedFiles.map((f, idx) => (
                                        <div key={idx} style={{ position: "relative", width: 54, height: 54, borderRadius: 8, overflow: "hidden", border: "1px solid rgba(255,255,255,0.16)" }}>
                                            <img src={f.dataUrl} alt={f.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                                            <button
                                                type="button"
                                                onClick={() => setSkillUploadedFiles((prev) => prev.filter((_, i) => i !== idx))}
                                                style={{
                                                    position: "absolute",
                                                    top: 2,
                                                    right: 2,
                                                    width: 16,
                                                    height: 16,
                                                    borderRadius: 999,
                                                    border: 0,
                                                    background: "rgba(0,0,0,0.75)",
                                                    color: "#fff",
                                                    display: "grid",
                                                    placeItems: "center",
                                                    cursor: "pointer",
                                                }}
                                            >
                                                <X size={10} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            ) : null}

                            <div style={{ fontSize: 13, fontWeight: 500, color: "rgba(255,255,255,0.88)", marginBottom: 8 }}>补充描述</div>
                            <textarea rows={3} value={skillExtraNote} onChange={(e) => setSkillExtraNote(e.target.value)} placeholder="有什么想补充的吗？" className="lovart-skill-note-input" />

                            <div style={{ marginTop: "auto", paddingTop: 18 }}>
                                <button
                                    type="button"
                                    className="lovart-skill-submit-btn"
                                    onClick={() => {
                                        const modal = skillLaunchModal;
                                        setSkillLaunchModal(null);
                                        if (skillUploadedFiles.length > 0) {
                                            try {
                                                sessionStorage.setItem("yingce:art:skill-launch-refs", JSON.stringify(skillUploadedFiles.map((f) => ({ url: f.dataUrl, name: f.name }))));
                                            } catch {
                                                /* ignore quota */
                                            }
                                        }
                                        try {
                                            sessionStorage.setItem(
                                                "yingce:art:skill-launch-payload",
                                                JSON.stringify({
                                                    id: modal.id,
                                                    backendSkillId: modal.backendSkillId,
                                                    title: modal.title,
                                                    prompt: modal.prompt,
                                                    workflowBrief: modal.workflowBrief,
                                                }),
                                            );
                                        } catch {
                                            /* ignore quota */
                                        }
                                        const finalPrompt = skillExtraNote.trim() ? `${modal.prompt}\n补充要求：${skillExtraNote.trim()}` : modal.prompt;
                                        void createAndOpenProject({
                                            title: modal.title,
                                            prompt: finalPrompt,
                                            skill: modal.backendSkillId || modal.id,
                                        });
                                    }}
                                >
                                    开始制作
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
