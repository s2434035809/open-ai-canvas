import type { ReactNode } from "react";

/**
 * 1:1 Authentic Visual Assets & Custom Vector Icons for Creative Board 2.0 (`/art` & `/art/canvas`).
 * All photographic/editorial covers are served locally from `/lovart-assets/*`.
 */

export const PROFILE_COVER_URL = "/lovart-assets/profile-cover.webp";
export const CLIPPER_PROMO_URL = "/lovart-assets/clipper-promo.webp";

export interface SkillExampleAsset {
    type: "image" | "video";
    url: string;
}

export const CAMPAIGN_SPOTLIGHT_CARDS: ReadonlyArray<{
    id: string;
    title: string;
    subtitle: string;
    coverUrl: string;
    examples: ReadonlyArray<SkillExampleAsset>;
    maxUpload: number;
    uploadHint: string;
    workflowBrief: string;
    prompt: string;
}> = [
    {
        id: "camp-poster",
        title: "大促活动海报",
        subtitle: "生成高转化商业大促主视觉海报与双栏促销版式，含促销标签与主次排版。",
        coverUrl: "/lovart-assets/campaign-1.jpg",
        examples: [{ type: "image", url: "/lovart-assets/campaign-1.jpg" }],
        maxUpload: 3,
        uploadHint: "上传品牌商品图、模特主图或活动 Logo（最多 3 张）",
        workflowBrief: "1. 分析商品卖点与优惠折扣；2. 构建主视觉促销标题与商品平铺/模特双栏排版；3. 输出印刷级高清海报与延展尺寸。",
        prompt: "使用大促活动海报 Skill，生成一套高级时装质感的大促主视觉海报（含商品平铺与模特上身双栏版式，UP TO 70% OFF）",
    },
    {
        id: "camp-ad",
        title: "大促广告创意",
        subtitle: "一键生成高点击率信息流广告图组，突出优惠机制与单品微距质感。",
        coverUrl: "/lovart-assets/campaign-2.jpg",
        examples: [{ type: "image", url: "/lovart-assets/campaign-2.jpg" }],
        maxUpload: 3,
        uploadHint: "上传需要投放的信息流商品实拍图（最多 3 张）",
        workflowBrief: "1. 提取单品轮廓与影棚灰调光影；2. 编排高对比折扣标签与视觉动线；3. 输出适配社媒投放的信息流广告创意组图。",
        prompt: "使用大促广告创意 Skill，生成一组高点击率社交媒体信息流广告视觉（极简灰底商品特写搭配杂志感人物大片，30% OFF）",
    },
    {
        id: "camp-email",
        title: "大促营销邮件",
        subtitle: "规划结构完整的品牌 EDM 营销长图版式，包含 KV 头图、单品矩阵与 CTA 按钮。",
        coverUrl: "/lovart-assets/campaign-3.jpg",
        examples: [{ type: "image", url: "/lovart-assets/campaign-3.jpg" }],
        maxUpload: 5,
        uploadHint: "上传首屏主图与精选商品单品图（最多 5 张）",
        workflowBrief: "1. 规划邮件首屏 KV 与折扣横幅；2. 自动排列精选商品矩阵与价格角标；3. 保持移动端阅读节奏与品牌一致性。",
        prompt: "使用大促营销邮件 Skill，设计一整套高转化品牌 EDM 营销邮件长图版式（含首屏 KV、精选单品网格与折扣码区域）",
    },
];

export function LovartCircleMark({ size = 28 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <circle cx="14" cy="14" r="14" fill="#ffffff" />
            <path d="M5.4 13.8L7.9 13.8M6.65 12.55L6.65 15.05" stroke="#111111" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M10.2 9.4V17.6H14.5" stroke="#111111" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="19.2" cy="14.6" r="3.1" stroke="#111111" strokeWidth="2.1" />
            <path d="M17.2 9.2C18.1 8.4 20.3 8.4 21.2 9.2" stroke="#111111" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
    );
}

export function XiaoyingPixelGhost({ size = 68 }: { size?: number }) {
    return (
        <div
            style={{
                width: size,
                height: size,
                borderRadius: Math.round(size * 0.24),
                background: "#d7f5ef",
                display: "inline-grid",
                placeItems: "center",
                flexShrink: 0,
            }}
        >
            <svg width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} viewBox="0 0 32 32" fill="none" aria-hidden="true">
                <path d="M8 6H22V8H24V12H26V18H24V22H18V24H15V26H12V22H8V20H6V10H8V6Z" fill="#ffffff" />
                <path fillRule="evenodd" clipRule="evenodd" d="M8 4H22V6H24V10H26V12H28V18H26V20H24V24H18V26H15V28H10V24H8V22H6V20H4V10H6V6H8V4ZM8 6V10H6V20H8V22H12V26H15V24H18V22H24V18H26V12H24V8H22V6H8Z" fill="#111111" />
                <rect x="11" y="12" width="2.6" height="4.4" fill="#111111" />
                <rect x="17" y="12" width="2.6" height="4.4" fill="#111111" />
                <rect x="9" y="16.8" width="2.6" height="2" fill="#f9a8d4" />
                <rect x="19" y="16.8" width="2.6" height="2" fill="#f9a8d4" />
            </svg>
        </div>
    );
}

export function CanvasPeekingMascot() {
    return (
        <svg width="34" height="22" viewBox="0 0 34 22" fill="none" aria-hidden="true">
            <path d="M7 3H25V6H28V19H4V6H7V3Z" fill="#ffffff" stroke="#141414" strokeWidth="1.5" />
            <rect x="11" y="8" width="3" height="4.5" rx="0.8" fill="#111111" />
            <rect x="19" y="8" width="3" height="4.5" rx="0.8" fill="#111111" />
            <rect x="8.5" y="13" width="2.8" height="1.8" rx="0.6" fill="#f472b6" opacity="0.75" />
            <rect x="21.8" y="13" width="2.8" height="1.8" rx="0.6" fill="#f472b6" opacity="0.75" />
        </svg>
    );
}

export function IconBentoRef({ size = 16 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="2" y="2" width="5.2" height="12" rx="1.4" fill="currentColor" opacity="0.9" />
            <rect x="8.8" y="2" width="5.2" height="5.2" rx="1.4" fill="currentColor" opacity="0.9" />
            <rect x="8.8" y="8.8" width="5.2" height="5.2" rx="1.4" fill="currentColor" opacity="0.65" />
        </svg>
    );
}

export function IconThreeShapes({ size = 16 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="5.2" cy="5.2" r="2.6" stroke="currentColor" strokeWidth="1.4" />
            <path d="M11.2 2.6L13.8 7.2H8.6L11.2 2.6Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
            <rect x="4.8" y="9.4" width="4.8" height="4.8" rx="1" transform="rotate(-12 4.8 9.4)" stroke="currentColor" strokeWidth="1.4" />
        </svg>
    );
}

export function IconPinterestCircle({ size = 16, filled = false }: { size?: number; filled?: boolean }) {
    return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="8" cy="8" r="6.5" fill={filled ? "#e60023" : "currentColor"} opacity={filled ? 1 : 0.88} />
            <path
                d="M7.55 10.6C7.2 11.9 6.75 13.1 6.1 13.7C5.85 12.1 6.3 10.9 6.65 9.45C6.35 8.8 6.7 7.45 7.45 7.75C8.35 8.1 6.7 9.9 7.8 10.15C8.95 10.4 9.45 8.15 8.75 7.4C7.7 6.3 5.8 7.35 6.05 8.95C6.12 9.35 6.52 9.5 6.22 10.05C5.5 9.9 5.25 9.25 5.3 8.4C5.38 7.0 6.55 6.0 7.95 5.85C9.55 5.68 10.95 6.75 10.75 8.45C10.55 10.2 9.55 11.25 8.15 11.1C7.85 11.07 7.72 10.85 7.55 10.6Z"
                fill={filled ? "#ffffff" : "#141414"}
            />
        </svg>
    );
}

export function IconClipperBox({ size = 16 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3.2 6.2H12.8L12.1 13.4C12.04 14.0 11.55 14.4 10.95 14.4H5.05C4.45 14.4 3.96 14.0 3.9 13.4L3.2 6.2Z" fill="currentColor" opacity="0.88" />
            <path d="M5.2 2.4L6.8 6.2M10.8 2.4L9.2 6.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
    );
}

export function IconSmileyAgent({ size = 15 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.35" />
            <circle cx="5.9" cy="6.8" r="0.85" fill="currentColor" />
            <circle cx="10.1" cy="6.8" r="0.85" fill="currentColor" />
            <path d="M5.7 9.6C6.3 10.4 7.1 10.8 8 10.8C8.9 10.8 9.7 10.4 10.3 9.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
    );
}

export function MountainSunPlaceholder({ size = 76 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 80 80" fill="none" aria-hidden="true">
            <circle cx="53" cy="24" r="6.5" fill="rgba(255,255,255,0.22)" />
            <path d="M12 58L32 30L47 50L55 40L68 58H12Z" fill="rgba(255,255,255,0.22)" />
        </svg>
    );
}

/**
 * 1:1 Authentic Photographic Before/After Cards for the 5 `实用工具` on `/art` Home!
 */
export function ToolCardVisual({ kind }: { kind: "remove-bg" | "extend-video" | "upscale" | "touch-edit" | "mockup" }) {
    const srcMap: Record<typeof kind, string> = {
        "remove-bg": "/lovart-assets/tool-remove-bg.webp",
        "extend-video": "/lovart-assets/tool-extend-video.webp",
        upscale: "/lovart-assets/tool-upscale.webp",
        "touch-edit": "/lovart-assets/tool-touch-edit.webp",
        mockup: "/lovart-assets/tool-mockup.webp",
    };

    return (
        <div className="lovart-tool-visual">
            <img src={srcMap[kind]} alt="" loading="eager" decoding="async" />
        </div>
    );
}

export interface LovartShowcaseItem {
    id: string;
    title: string;
    subtitle: string;
    category: "E-commerce" | "Branding" | "Social Media" | "Website" | "Ads & Creative";
    badge?: string;
    mediaType: "image" | "video";
    coverUrl: string;
    examples?: ReadonlyArray<SkillExampleAsset>;
    maxUpload?: number;
    uploadHint?: string;
    workflowBrief?: string;
    author: string;
    uses: string;
    saves: number;
    prompt: string;
    renderArt?: () => ReactNode;
}

/**
 * 15 Authentic Skills for `/art/skills` (exact titles, descriptions, authors, metrics & high-res cover snapshots)
 */
export const LOVART_SKILLS_ITEMS: ReadonlyArray<LovartShowcaseItem> = [
    {
        id: "sk-01",
        title: "复古照片日记",
        subtitle: "用3张照片创建4种不同的极简复古日记布局：拼贴、摄影、软木板和情绪叙事。",
        category: "Social Media",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-01.jpg",
        author: "yinkeke",
        uses: "334",
        saves: 80,
        prompt: "使用「复古照片日记」Skill：创建极简复古日记拼贴画框、拍立得白边照片与手写花体英文 Golden Moments 排版",
    },
    {
        id: "sk-02",
        title: "电商促销品牌设计",
        subtitle: "一站式生成电商大促主视觉、海报与促销组件。",
        category: "E-commerce",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-02.jpg",
        author: "PaperClip07",
        uses: "1.2k",
        saves: 288,
        prompt: "使用「电商促销品牌设计」Skill：一站式生成电商大促主视觉 KV、促销横幅与高转化利益点组件",
    },
    {
        id: "sk-03",
        title: "电商直播素材",
        subtitle: "生成电商直播背景、贴片、封面与促销手举牌。",
        category: "E-commerce",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-03.jpg",
        author: "John",
        uses: "475",
        saves: 142,
        prompt: "使用「电商直播素材」Skill：生成全套电商直播间背景大屏、贴片、开播预告封面与高冲击力手举牌",
    },
    {
        id: "sk-04",
        title: "品牌识别",
        subtitle: "构建沉浸式品牌世界，延展户外广告牌、包装与导视系统。",
        category: "Branding",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-04.jpg",
        author: "JMiller",
        uses: "4.2k",
        saves: 897,
        prompt: "使用「品牌识别」Skill：从核心标志出发，构建包含户外巨幅广告牌、产品礼盒包装与视觉手册的完整品牌识别系统",
    },
    {
        id: "sk-05",
        title: "封面设计总监",
        subtitle: "创建极具视觉张力的杂志级封面和爆款视频缩略图。",
        category: "Social Media",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-05.jpg",
        author: "LiamHustle01",
        uses: "2.6k",
        saves: 981,
        prompt: "使用「封面设计总监」Skill：设计粗黑无衬线大字报标题与人物前景穿插构图的先锋封面缩略图",
    },
    {
        id: "sk-06",
        title: "视频重制",
        subtitle: "使用新产品或角色重制爆款商业视频分镜与视觉质感。",
        category: "Ads & Creative",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-06.jpg",
        examples: [{ type: "image", url: "/lovart-assets/skill-06.jpg" }],
        maxUpload: 1,
        uploadHint: "上传需要替换植入的新产品或模特角色参考图（最多 1 张）",
        workflowBrief: "1. 解析参考视频镜头构图与纯净影棚光影；2. 将画面主体替换为上传的新产品/角色并保持动态张力；3. 生成重制版主视觉与视频成片。",
        author: "Sophie_Bakes12",
        uses: "1.5k",
        saves: 429,
        prompt: "使用「视频重制」Skill：保持纯净影棚质感与节奏感多机位排版，替换为指定美妆护肤产品与模特演绎",
    },
    {
        id: "sk-07",
        title: "海报设计",
        subtitle: "从概念构思到印刷级交付创作艺术与展览海报。",
        category: "Branding",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-07.jpg",
        author: "LiamHustle01",
        uses: "3.2k",
        saves: 1024,
        prompt: "使用「海报设计」Skill：创作新古典极简主义艺术展海报，自然肌理静物居中搭配优雅衬线标题排版",
    },
    {
        id: "sk-08",
        title: "Amazon产品列表图片",
        subtitle: "打造提升转化率的跨境电商详情图与卖点拆解套图。",
        category: "E-commerce",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-08.jpg",
        author: "RainySunday22",
        uses: "7.5k",
        saves: 1120,
        prompt: "使用「Amazon产品列表图片」Skill：生成 6 张高转化商品详情套图（微距细节放大、核心功能图标与模特佩戴场景）",
    },
    {
        id: "sk-09",
        title: "营销活动生成器",
        subtitle: "创建平台原生多尺寸营销活动视觉矩阵。",
        category: "Ads & Creative",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-09.jpg",
        author: "Sophie_Bakes12",
        uses: "1.5k",
        saves: 488,
        prompt: "使用「营销活动生成器」Skill：围绕旗舰数码单品生成暗调高级金属光影全渠道发布视觉矩阵",
    },
    {
        id: "sk-10",
        title: "产品电视广告",
        subtitle: "生成电影级分镜、灯光氛围与商业成片级视觉广告。",
        category: "Ads & Creative",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-10.jpg",
        author: "Sophie_Bakes12",
        uses: "2.9k",
        saves: 639,
        prompt: "使用「产品电视广告」Skill：规划 6 格电影感商业 TVC 分镜故事板与关键帧成片",
    },
    {
        id: "sk-11",
        title: "Meta广告创意",
        subtitle: "为 Facebook、Instagram 与社交信息流优化高转化付费广告素材。",
        category: "E-commerce",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-11.jpg",
        author: "Sophie_Bakes12",
        uses: "3.0k",
        saves: 609,
        prompt: "使用「Meta广告创意」Skill：生成鲜明阳光色彩对比的夏日护肤防晒付费信息流广告套图",
    },
    {
        id: "sk-12",
        title: "动态海报生成器",
        subtitle: "精确控制电影海报光效氛围与微动态文字构图。",
        category: "Ads & Creative",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-12.jpg",
        author: "LiamHustle01",
        uses: "531",
        saves: 230,
        prompt: "使用「动态海报生成器」Skill：生成科幻悬疑剧集对峙构图海报与冷蓝粒子动态光效",
    },
    {
        id: "sk-13",
        title: "角色设定表设计",
        subtitle: "创建角色多角度三视图、转身图、服装细节与表情变体。",
        category: "Branding",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-13.jpg",
        author: "JMiller",
        uses: "3.3k",
        saves: 984,
        prompt: "使用「角色设定表设计」Skill：生成同一街头潮流角色的正侧背三视图、服装廓形与多姿态设定表",
    },
    {
        id: "sk-14",
        title: "横幅设计",
        subtitle: "平台就绪、裁剪安全的官网与社媒自适应横幅布局。",
        category: "Website",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-14.jpg",
        author: "John",
        uses: "744",
        saves: 344,
        prompt: "使用「横幅设计」Skill：生成科技金融 SaaS 官网首屏横幅与社媒多尺寸适配组图",
    },
    {
        id: "sk-15",
        title: "创作者视觉识别系统",
        subtitle: "构建高度一致的自媒体频道头像、背景横幅与封面模板。",
        category: "Social Media",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/skill-15.jpg",
        author: "JMiller",
        uses: "632",
        saves: 237,
        prompt: "使用「创作者视觉识别系统」Skill：打造统一的个人频道视觉符号、栏目色卡与系列封面",
    },
];

/**
 * 20 Authentic Staggered Masonry Showcase Works for `/art` Home (`探索`) & Canvas Inspiration Drawers!
 */
export const LOVART_SHOWCASE_ITEMS: ReadonlyArray<LovartShowcaseItem> = [
    {
        id: "sc-viral",
        title: "爆款视频复刻",
        subtitle: "拆解高完播视觉短片镜头语言与概念转场，一键复刻爆款大片。",
        category: "Ads & Creative",
        badge: "Skill 案例",
        mediaType: "video",
        coverUrl: "/lovart-assets/showcase-viral-video.jpg",
        author: "StudioK",
        uses: "2.4k",
        saves: 418,
        prompt: "复刻高张力时尚杂志堆叠火焰概念视觉短片，冷灰肌理墙背景搭配黑白时尚报刊堆叠，纪实胶片质感",
    },
    LOVART_SKILLS_ITEMS[6]!, // 海报设计 (solstice)
    LOVART_SKILLS_ITEMS[9]!, // 产品电视广告
    {
        id: "sc-ed-1",
        title: "风衣大促倒计时海报",
        subtitle: "高对比度时装大促倒计时排版与折扣角标主视觉设计。",
        category: "E-commerce",
        mediaType: "image",
        coverUrl: "/lovart-assets/showcase-editorial-1.webp",
        author: "AtelierM",
        uses: "1.9k",
        saves: 512,
        prompt: "创作一张高对比度黑白与大地色系风衣大促倒计时海报，搭配清晰活动日期与 UP TO 70% OFF 折扣字体层级",
    },
    LOVART_SKILLS_ITEMS[0]!, // 复古照片日记
    LOVART_SKILLS_ITEMS[3]!, // 品牌识别 (VOLTWAY)
    LOVART_SKILLS_ITEMS[12]!, // 角色设定表设计
    {
        id: "sc-ed-4",
        title: "秋冬服饰折扣海报",
        subtitle: "极简棚拍坐姿时装模特构图与黑五折扣字体层级设计。",
        category: "E-commerce",
        mediaType: "image",
        coverUrl: "/lovart-assets/showcase-editorial-4.webp",
        author: "NicheLab",
        uses: "1.4k",
        saves: 390,
        prompt: "设计一张极简浅灰棚拍秋冬风衣坐姿模特电商大促海报，结合醒目 BLACK FRIDAY 70% OFF 视觉排版",
    },
    LOVART_SKILLS_ITEMS[4]!, // 封面设计总监 (UNCUT)
    LOVART_SKILLS_ITEMS[7]!, // Amazon产品列表图片
    LOVART_SKILLS_ITEMS[10]!, // Meta广告创意
    {
        id: "sc-ed-2",
        title: "极简家居灯具大促海报",
        subtitle: "室内落地灯极简陈设摄影搭配高对比促销文案排版。",
        category: "E-commerce",
        mediaType: "image",
        coverUrl: "/lovart-assets/showcase-editorial-2.webp",
        author: "PackCraft",
        uses: "2.1k",
        saves: 640,
        prompt: "生成一张极简家居落地灯陈设与霓虹黄黑五促销文案结合的商业大促海报，强调明亮家居氛围与行动号召",
    },
    LOVART_SKILLS_ITEMS[5]!, // 视频重制
    LOVART_SKILLS_ITEMS[8]!, // 营销活动生成器
    LOVART_SKILLS_ITEMS[11]!, // 动态海报生成器
    LOVART_SKILLS_ITEMS[13]!, // 横幅设计 (SaaS/Website)
    {
        id: "sc-ed-7",
        title: "服装单品平铺大促主视觉",
        subtitle: "质感风衣单品局部特写平铺构图与极简折扣标题排版。",
        category: "E-commerce",
        mediaType: "image",
        coverUrl: "/lovart-assets/showcase-editorial-7.webp",
        author: "FormaType",
        uses: "1.7k",
        saves: 475,
        prompt: "设计一张服装平铺局部特写大促主视觉海报，浅米色卡其外套质感搭配简洁居中大字折扣标题",
    },
    {
        id: "sc-ed-8",
        title: "美妆大促模特特写海报",
        subtitle: "柔焦人像微距持品动作与高转化大促立体字体排版。",
        category: "Social Media",
        mediaType: "image",
        coverUrl: "/lovart-assets/showcase-editorial-8.webp",
        author: "GridFlow",
        uses: "1.1k",
        saves: 318,
        prompt: "生成一张高质感美妆大促社媒封面图，清透水光肌模特近景手持粉色唇釉搭配醒目活动日期与品牌网址标贴",
    },
    {
        id: "sc-ed-9",
        title: "彩妆买赠套盒促销图",
        subtitle: "柔和裸粉调美妆粉饼与双支唇釉静物陈列买赠促销画面。",
        category: "E-commerce",
        mediaType: "image",
        coverUrl: "/lovart-assets/showcase-editorial-9.webp",
        author: "BeautyStudio",
        uses: "1.3k",
        saves: 356,
        prompt: "设计一张美妆黑五买赠促销静物主图，浅驼粉背景平铺粉饼盒与两支粉色软管唇釉，居中突出买二赠一主题",
    },
    {
        id: "sc-ed-3",
        title: "唇釉微距质地商拍图",
        subtitle: "奶油感唇釉膏体抹痕搭配软管包装微距商业产品摄影。",
        category: "E-commerce",
        mediaType: "image",
        coverUrl: "/lovart-assets/showcase-editorial-3.webp",
        author: "GlazeLab",
        uses: "1.6k",
        saves: 412,
        prompt: "创作一张粉调美妆唇釉微距商业静物图，极简暖灰底色展示丝滑膏体抹痕与产品软管特写及规格参数排版",
    },
    {
        id: "sc-ed-6",
        title: "多色号美妆产品对比图",
        subtitle: "多款不同色号唇釉软管有序排布与选色引导商业排版。",
        category: "Social Media",
        mediaType: "image",
        coverUrl: "/lovart-assets/showcase-editorial-6.webp",
        author: "ShadeGuide",
        uses: "1.2k",
        saves: 295,
        prompt: "生成一张多色号美妆软管对比种草图，从浅粉到深莓果红斜角构图陈列，顶部标注 CHOOSE YOUR SHADE 引导选购",
    },
    {
        id: "sc-ed-10",
        title: "机能运动男装上新海报",
        subtitle: "户外极简建筑光影下的暗调机能男装品牌上新主视觉。",
        category: "Branding",
        mediaType: "image",
        coverUrl: "/lovart-assets/showcase-editorial-10.webp",
        author: "KanoStudio",
        uses: "1.5k",
        saves: 388,
        prompt: "设计一张现代机能运动男装品牌上新海报，模特身穿黑色运动夹克置身户外石阶光影，配合干练无衬线折扣标语",
    },
    {
        id: "sc-ed-11",
        title: "极简自然光影时装画报",
        subtitle: "纯净白色空间斜射窗影下的黑白极简时装杂志棚拍大片。",
        category: "Branding",
        mediaType: "image",
        coverUrl: "/lovart-assets/showcase-editorial-11.webp",
        author: "EditorialPure",
        uses: "1.8k",
        saves: 504,
        prompt: "拍摄一组极简主义黑白时装画报大片，黑色极简背心搭配白色阔腿长裤，利用纯净白墙上的斜向自然窗影营造高级感",
    },
    {
        id: "sc-ed-5",
        title: "暗调礼服大促视觉封面",
        subtitle: "冷调工作室背景黑色挂脖礼服人物构图与立体衬线促销排版。",
        category: "Social Media",
        mediaType: "image",
        coverUrl: "/lovart-assets/showcase-editorial-5.webp",
        author: "MonochromeLab",
        uses: "1.0k",
        saves: 276,
        prompt: "创作一张暗调高级礼服黑五促销社媒封面，简约黑色挂脖裙全身人像搭配 30% Black Friday OFF 衬线促销字体",
    },
];

/**
 * 1:1 Authentic Studio Cover Images for `设计委托` (`/art/schedules`)
 */
export function CommissionTemplateArt({ kind }: { kind: "radar" | "ecommerce" | "campaign" | "competitor" | "holiday" }) {
    const srcMap: Record<typeof kind, string> = {
        radar: "/lovart-assets/schedule-1-radar.webp",
        ecommerce: "/lovart-assets/schedule-2-competitor.webp",
        competitor: "/lovart-assets/schedule-2-competitor.webp",
        campaign: "/lovart-assets/schedule-3-holiday.webp",
        holiday: "/lovart-assets/schedule-3-holiday.webp",
    };

    return (
        <div className="lovart-commission-tpl-art">
            <img src={srcMap[kind]} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        </div>
    );
}

/**
 * 1:1 Authentic Bento Brand Moodboard Card for `我的素材` (`/art/assets`) right detail pane (`06_my_assets_page.png`)
 */
export function BrandKitMoodboardShowcase() {
    return (
        <div
            style={{
                width: 446,
                maxWidth: "100%",
                padding: 14,
                borderRadius: 20,
                background: "#1c1c1f",
                border: "1px solid rgba(255,255,255,0.08)",
                boxShadow: "0 24px 60px rgba(0,0,0,0.55)",
                position: "relative",
            }}
        >
            <div style={{ position: "relative", borderRadius: 12, overflow: "hidden" }}>
                <img src="/lovart-assets/assets-bento-moodboard.webp" alt="品牌套件情绪板" style={{ width: "100%", height: "auto", display: "block" }} />
                {/* Cleanly badge the olive tile's bottom-right wordmark with 小影 */}
                <div
                    style={{
                        position: "absolute",
                        left: "40.2%",
                        top: "46.8%",
                        width: "8.8%",
                        height: "6.8%",
                        background: "#2d3b07",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "flex-end",
                        gap: 3,
                        color: "#ffffff",
                        fontWeight: 700,
                        fontSize: 7.5,
                        paddingRight: 2,
                    }}
                >
                    <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#ffffff", color: "#2d3b07", fontSize: 6, display: "inline-grid", placeItems: "center", fontWeight: 800 }}>影</span>
                    <span>小影</span>
                </div>
                {/* Cleanly badge the inner construction-grid brand cell with 小影 while preserving the 3x3 guide lines */}
                <div
                    style={{
                        position: "absolute",
                        left: "56.15%",
                        top: "79.65%",
                        width: "20.65%",
                        height: "9.85%",
                        background: "#ffffff",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 6,
                        color: "#111111",
                        fontWeight: 800,
                        fontSize: 13.5,
                        letterSpacing: "-0.02em",
                    }}
                >
                    <span style={{ width: 20, height: 20, borderRadius: "50%", background: "#111111", color: "#ffffff", fontSize: 10, display: "inline-grid", placeItems: "center", fontWeight: 800 }}>影</span>
                    <span>小影</span>
                </div>
            </div>
        </div>
    );
}
