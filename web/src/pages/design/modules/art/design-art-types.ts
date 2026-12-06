import type { DesignElement, DesignPage } from "@/lib/design/contracts";

export type ArtDrawerTab = "references" | "assets" | "pinterest" | "clipper" | "files" | "tasks" | "layers" | "properties" | "tools" | "more-tools";

export type ArtPropertySubTab = "props" | "tools" | "color" | "view";
export type ArtMoreToolsSubTab = "image" | "video" | "document" | "more";
export type ArtComposerMode = "agent" | "agent-plus" | "image" | "video";
export type ArtRightPanelTab = null | "layers" | "files" | "comments";
export type ArtCanvasTool = "select" | "pan" | "comment" | "draw" | "frame" | "text" | "rect" | "ellipse" | "line";
export type ArtReferenceFilter = "all" | "image" | "video" | "audio" | "document";

export type ArtReferenceItem = {
    id: string;
    name: string;
    kind: "image" | "video" | "audio" | "document";
    src: string;
    sourceLabel?: string;
    url?: string;
    selectedForRound?: boolean;
    createdAt: string;
};

export type ArtObjectVersion = {
    id: string;
    targetName: string;
    pageId: string;
    createdAt: string;
    snapshot: DesignPage;
};

export type ArtWebLayoutConfig = {
    layoutMode: "fixed" | "responsive";
    pageTitle: string;
    pageLang: string;
    links: Array<{ id: string; label: string; href: string }>;
};

export type ArtCustomFont = {
    id: string;
    family: string;
    fileName: string;
    removed?: boolean;
    addedAt: string;
};

export type ArtCanvasGeneratorNode = {
    id: string;
    mode: "image" | "video" | "font";
    x: number;
    y: number;
    width: number;
    height: number;
    prompt: string;
    quality?: "自动" | "高" | "中" | "低";
    count?: number;
    aspect: string;
    duration: string;
    resolution: string;
    model: string;
    refImage?: string;
    refName?: string;
    tailRefImage?: string;
    status: "idle" | "running" | "done" | "error";
    progressText?: string;
    resultUrl?: string;
    error?: string;
};

export type ArtTouchPin = {
    id: string;
    index: number;
    xPct: number;
    yPct: number;
    instruction: string;
};

export type ArtModalKind = null | "add-artboard" | "web-link" | "font-library" | "object-versions" | "mockup" | "web-layout" | "speaker-notes" | "studio-3d" | "comments" | "share-cloud" | "font-gen" | "voice-podcast" | "skill-book" | "toolbar-settings";

export type ArtWorkflowItem = {
    id: string;
    label: string;
    category: string;
    prompt: string;
};

export const ART_WORKFLOW_ITEMS: readonly ArtWorkflowItem[] = [
    {
        id: "ugc-tryon",
        label: "UGC 上身图",
        category: "电商",
        prompt: "请基于当前参考图与画布内容规划一组真实自然光感的 UGC 达人上身图与社媒配图方案。",
    },
    {
        id: "personal-method",
        label: "选择要发布的个人方法",
        category: "方法",
        prompt: "请总结当前工程的版式结构、字体层级与配色规则，整理为可复用的个人视觉方法模板。",
    },
    {
        id: "public-method",
        label: "公开方法",
        category: "方法",
        prompt: "请结合高转化商业设计公开方法，为当前画布提出 3 套清晰可落地的视觉排版方案。",
    },
    {
        id: "seedance-video",
        label: "视频创作工作流",
        category: "视频",
        prompt: "请围绕当前画布主视觉拆解动态镜头语言、运镜节奏和关键帧提示词，便于直接生成视频。",
    },
    {
        id: "storyboard",
        label: "分镜故事板",
        category: "影视",
        prompt: "请根据当前画布内容规划一组连贯的分镜故事板，提出镜头顺序、主体位置和画面节奏方案。",
    },
    {
        id: "instagram-post",
        label: "Instagram 帖子",
        category: "社媒",
        prompt: "请为当前画布规划高点击率的 Instagram 竖版 / 方形轮播帖子版式方案，兼顾封面冲击力与留白。",
    },
    {
        id: "cross-platform",
        label: "跨平台适配",
        category: "适配",
        prompt: "请为当前画布规划适配小红书 3:4、公众号首图、海报 9:16 与横版 16:9 的跨平台版式方案。",
    },
    {
        id: "amazon-set",
        label: "亚马逊产品套图",
        category: "电商",
        prompt: "请围绕当前产品素材规划完整的亚马逊商品套图（主图、卖点信息图、场景图、细节对比图）版式方案。",
    },
    {
        id: "web-to-inspo",
        label: "网页变灵感",
        category: "灵感",
        prompt: "请提炼当前网页参考与画布元素的色彩体系、排版网格和组件节奏，转化为新的视觉提案。",
    },
    {
        id: "product-marketing",
        label: "产品营销组图",
        category: "营销",
        prompt: "请围绕当前画布和素材规划一组产品营销视觉，先提出可应用的版式方案，并说明每张图的主题与文案层级。",
    },
    {
        id: "interior-design",
        label: "室内设计",
        category: "空间",
        prompt: "请根据当前画布参考提出室内空间概念视觉方向与材质拼板（Moodboard）版式方案。",
    },
    {
        id: "slide-by-slide",
        label: "逐页演示",
        category: "演示",
        prompt: "请将当前主题规划为结构清晰的逐页演示文稿版式，明确每页标题、信息重点与视觉配图区域。",
    },
    {
        id: "draft-from-material",
        label: "根据材料拟定页稿",
        category: "演示",
        prompt: "请基于已上传参考材料提炼核心观点，自动拟定清晰的多页画板信息结构与文案草稿。",
    },
    {
        id: "quick-start",
        label: "快速开始",
        category: "入门",
        prompt: "请基于当前画布尺寸快速给出 3 套不同风格（极简高级、潮流海报、商业展示）的可应用版式方案。",
    },
];

export const ARTBOARD_QUICK_PRESETS = [
    { label: "1024 × 1024", width: 1024, height: 1024 },
    { label: "1920 × 1080", width: 1920, height: 1080 },
    { label: "2048 × 2048", width: 2048, height: 2048 },
] as const;

export const STAGE_BG_SWATCHES = [
    { id: "obsidian", label: "深邃暗黑", value: "#121214" },
    { id: "graphite", label: "暗灰舞台", value: "#1c1c20" },
    { id: "mist", label: "浅灰舞台", value: "#eceef2" },
    { id: "paper", label: "纯净亮白", value: "#f7f8fa" },
] as const;

export const COLOR_SWATCHES = ["#111113", "#1e1e24", "#ffffff", "#f4f4f6", "#3b82f6", "#6366f1", "#8b5cf6", "#ec4899", "#ef4444", "#f97316", "#f59e0b", "#10b981", "#06b6d4", "#0f172a", "transparent"] as const;

export const CURATED_INSPIRATION_CARDS = [
    {
        id: "inspo-1",
        title: "东方极简香氛视觉",
        tag: "品牌海报",
        palette: ["#151518", "#d6c5a3", "#8b7355"],
        prompt: "极简东方香氛玻璃瓶，暗调石材台面，柔和侧逆光，高级杂志感留白排版",
    },
    {
        id: "inspo-2",
        title: "科技硬件工业渲染",
        tag: "产品摄影",
        palette: ["#0d1117", "#3b82f6", "#94a3b8"],
        prompt: "磨砂钛金属便携设备悬浮渲染，冷调轮廓光，极简暗色摄影棚，商业主视觉",
    },
    {
        id: "inspo-3",
        title: "先锋杂志字体封面",
        tag: "编辑排版",
        palette: ["#1f1c18", "#e11d48", "#fafaf9"],
        prompt: "瑞士网格先锋平面海报，高对比黑红白几何色块，强烈视觉中心与负空间",
    },
    {
        id: "inspo-4",
        title: "自然光感生活美学",
        tag: "社媒图文",
        palette: ["#f5f0e6", "#c29b70", "#4a3f35"],
        prompt: "午后百叶窗光影洒在亚麻布与陶瓷杯上，温暖胶片颗粒感，清新生活方式封面",
    },
] as const;

export type ArtClipboardPayload = {
    source: "yingce-design-art";
    elements: DesignElement[];
};
