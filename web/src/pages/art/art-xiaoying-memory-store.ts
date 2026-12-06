import { create } from "zustand";

export type ArtBrandKit = {
    id: string;
    name: string;
    tagline: string;
    colors: string[];
    headingFont: string;
    bodyFont: string;
    logoUrl?: string;
    logos?: string[];
    fonts?: string[];
    photos?: string[];
    createdAt: string;
};

export type ArtCategorizedAsset = {
    id: string;
    category: "character" | "product" | "custom";
    name: string;
    url: string;
    images?: string[];
    storageKey?: string;
    note?: string;
    createdAt: string;
};

export type ArtClippedWebImage = {
    id: string;
    url: string;
    title: string;
    sourceUrl?: string;
    createdAt: string;
};

export type ArtPersonalSkill = {
    id: string;
    name: string;
    category: string;
    description: string;
    promptTemplate: string;
    createdAt: string;
};

export type ArtDesignCommission = {
    id: string;
    title: string;
    prompt: string;
    scheduleType: "daily" | "weekly" | "once";
    scheduleTime: string;
    weekday?: string;
    enabled: boolean;
    coverGradient: string;
    lastRunAt?: string;
    lastDocumentId?: string;
    createdAt: string;
};

export type ArtXiaoyingMemoryItem = {
    id: string;
    text: string;
    source: "profile" | "portfolio" | "chat" | "inspect";
    createdAt: string;
};

export type ArtXiaoyingPortfolioItem = {
    id: string;
    fileName: string;
    previewUrl?: string;
    palette: string[];
    styleSummary: string;
    createdAt: string;
};

export type ArtXiaoyingEvolutionLog = {
    id: string;
    title: string;
    detail: string;
    createdAt: string;
};

export type ArtXiaoyingCapabilities = {
    canvasInspect: boolean;
    designResearch: boolean;
    autoMemory: boolean;
    selfEvolveSkill: boolean;
};

export type ArtImageToolId = "quick-edit" | "upscale" | "remove-bg" | "split-layers" | "outpaint" | "erase" | "crop" | "color" | "multi-angle" | "vectorize" | "gif" | "edit-text" | "flip-rotate" | "move-subject" | "mockup";

export const DEFAULT_PINNED_IMAGE_TOOLS: ArtImageToolId[] = ["quick-edit", "upscale", "remove-bg", "split-layers"];

export const OFFICIAL_COMMISSION_TEMPLATES: ReadonlyArray<{
    id: string;
    title: string;
    subtitle: string;
    scheduleType: "daily" | "weekly";
    scheduleTime: string;
    weekday?: string;
    prompt: string;
    coverType: "radar" | "ecommerce" | "campaign";
}> = [
    {
        id: "tpl-visual-radar",
        title: "每日视觉灵感雷达",
        subtitle: "每日搜集前沿品牌排版、色彩系统与构成趋势，整理成可复用灵感画板。",
        scheduleType: "daily",
        scheduleTime: "09:00",
        prompt: "请为我执行今日「视觉灵感雷达」调研：提炼 3 组高审美当代品牌配色方案、字体层级规则与主视觉版式提案，并生成可直接落地的创意画板结构。",
        coverType: "radar",
    },
    {
        id: "tpl-ecom-tracker",
        title: "每周电商竞品图追踪",
        subtitle: "按周拆解高转化商品主图、卖点信息图与模特光影构图策略。",
        scheduleType: "weekly",
        scheduleTime: "10:00",
        weekday: "周一",
        prompt: "请执行本周「电商竞品视觉追踪」：拆解高点击率商业主图的布光、留白占比、卖点角标与场景图叙事，并规划一套可直接套用的商品视觉画板。",
        coverType: "ecommerce",
    },
    {
        id: "tpl-campaign-prep",
        title: "每日营销节点筹备",
        subtitle: "提前锁定近期节日与社媒热点，自动筹备海报封面与多尺寸宣发物料。",
        scheduleType: "daily",
        scheduleTime: "09:30",
        prompt: "请结合近期重要消费与社媒营销节点，提前筹备一套主视觉海报、小红书 3:4 封面与横版 Banner 的创意概念及版式方案。",
        coverType: "campaign",
    },
];

export const BUILTIN_LOVART_SKILLS: ReadonlyArray<{
    id: string;
    name: string;
    category: "电商" | "社交媒体" | "品牌" | "创意" | "网站";
    description: string;
    prompt: string;
}> = [
    {
        id: "logo-material-explorer",
        name: "徽标材质探索器",
        category: "品牌",
        description: "将平面徽标延展为拉丝金属、磨砂玻璃、浮雕纸张与织物刺绣等真实质感",
        prompt: "请围绕当前品牌标识或主题，规划 4 种高级物理材质（拉丝钛金属、半透磨砂亚克力、棉浆特种纸压凹、立体刺绣）徽标演绎方案。",
    },
    {
        id: "meta-ad-creative",
        name: "Meta广告创意",
        category: "社交媒体",
        description: "面向高点击转化率的多尺寸社媒信息流广告视觉组图",
        prompt: "请围绕核心卖点规划一组高点击率的社媒信息流广告创意（1:1 焦点图 + 9:16 竖版故事图），突出痛点对比与行动号召层级。",
    },
    {
        id: "amazon-listing-suite",
        name: "Amazon产品列表图片",
        category: "电商",
        description: "完整规划亚马逊白底主图、核心功能拆解图、尺寸图与生活方式场景图",
        prompt: "请为产品规划完整的电商详情组图（纯白底高光主图、核心参数爆炸图、使用场景氛围图、品质细节微距图）版式与生成提示词。",
    },
    {
        id: "lineart-hd-upscale",
        name: "线稿高清放大",
        category: "创意",
        description: "保留精准笔触结构并将草图线稿深化为超清商业插画或产品渲染",
        prompt: "请基于参考线稿结构，保持原有透视与轮廓精准度，深化光影体积、材质细节与高级配色并输出高清成图方案。",
    },
    {
        id: "restaurant-web-builder",
        name: "餐厅网站创建器",
        category: "网站",
        description: "生成兼具食欲感摄影与现代编辑排版的餐饮品牌落地页全屏视觉",
        prompt: "请设计一套现代精品餐厅品牌网页首屏与菜单画册版式，融合暗调自然光美食摄影、衬线主标题与清晰预约动线。",
    },
    {
        id: "product-mockup-studio",
        name: "物品样机",
        category: "品牌",
        description: "将平面视觉自然贴合到包装盒、帆布袋、T恤、灯箱海报与数码设备",
        prompt: "请将当前主视觉设计应用到真实摄影棚光影下的品牌周边样机（重磅帆布袋、极简礼盒、街头灯箱海报）中，保持透视与褶皱真实。",
    },
    {
        id: "video-remake-director",
        name: "视频重制",
        category: "创意",
        description: "拆解镜头节奏、首尾关键帧与运镜轨迹，快速重制高质量商业短片",
        prompt: "请拆解商业短片的首帧构图、尾帧落幅、镜头推拉运动与光影情绪，生成可直接用于视频生成的首尾帧提示词方案。",
    },
    {
        id: "amazon-aplus-content",
        name: "Amazon A+ 内容",
        category: "电商",
        description: "模块化品牌故事长图、对比矩阵表与沉浸式横幅排版",
        prompt: "请规划一套高转化的电商 A+ 品牌详情页模块（品牌故事横幅、三栏核心科技拆解、竞品参数对比视觉表）版式方案。",
    },
];

type PersistedState = {
    profileNote: string;
    capabilities: ArtXiaoyingCapabilities;
    memories: ArtXiaoyingMemoryItem[];
    portfolioItems: ArtXiaoyingPortfolioItem[];
    personalSkills: ArtPersonalSkill[];
    favoriteSkillIds: string[];
    evolutionLogs: ArtXiaoyingEvolutionLog[];
    commissions: ArtDesignCommission[];
    brandKits: ArtBrandKit[];
    categorizedAssets: ArtCategorizedAsset[];
    clippedImages: ArtClippedWebImage[];
    pinnedToolbarTools: ArtImageToolId[];
};

const STORAGE_KEY = "yingce-art-lovart2-store-v1";

const DEFAULT_PERSISTED: PersistedState = {
    profileNote: "",
    capabilities: {
        canvasInspect: true,
        designResearch: true,
        autoMemory: true,
        selfEvolveSkill: true,
    },
    memories: [],
    portfolioItems: [],
    personalSkills: [],
    favoriteSkillIds: ["logo-material-explorer", "product-mockup-studio"],
    evolutionLogs: [],
    commissions: [],
    brandKits: [],
    categorizedAssets: [],
    clippedImages: [],
    pinnedToolbarTools: DEFAULT_PINNED_IMAGE_TOOLS,
};

function loadPersisted(): PersistedState {
    if (typeof localStorage === "undefined") return DEFAULT_PERSISTED;
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_PERSISTED;
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        return {
            profileNote: typeof parsed.profileNote === "string" ? parsed.profileNote : "",
            capabilities: {
                canvasInspect: parsed.capabilities?.canvasInspect ?? true,
                designResearch: parsed.capabilities?.designResearch ?? true,
                autoMemory: parsed.capabilities?.autoMemory ?? true,
                selfEvolveSkill: parsed.capabilities?.selfEvolveSkill ?? true,
            },
            memories: Array.isArray(parsed.memories) ? parsed.memories : [],
            portfolioItems: Array.isArray(parsed.portfolioItems) ? parsed.portfolioItems : [],
            personalSkills: Array.isArray(parsed.personalSkills) ? parsed.personalSkills : [],
            favoriteSkillIds: Array.isArray(parsed.favoriteSkillIds) ? parsed.favoriteSkillIds : DEFAULT_PERSISTED.favoriteSkillIds,
            evolutionLogs: Array.isArray(parsed.evolutionLogs) ? parsed.evolutionLogs : [],
            commissions: Array.isArray(parsed.commissions) ? parsed.commissions : [],
            brandKits: Array.isArray(parsed.brandKits) ? parsed.brandKits : [],
            categorizedAssets: Array.isArray(parsed.categorizedAssets) ? parsed.categorizedAssets : [],
            clippedImages: Array.isArray(parsed.clippedImages) ? parsed.clippedImages : [],
            pinnedToolbarTools: Array.isArray(parsed.pinnedToolbarTools) && parsed.pinnedToolbarTools.length > 0 ? parsed.pinnedToolbarTools : DEFAULT_PINNED_IMAGE_TOOLS,
        };
    } catch {
        return DEFAULT_PERSISTED;
    }
}

function savePersisted(state: PersistedState) {
    if (typeof localStorage === "undefined") return;
    try {
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                profileNote: state.profileNote,
                capabilities: state.capabilities,
                memories: state.memories,
                portfolioItems: state.portfolioItems,
                personalSkills: state.personalSkills,
                favoriteSkillIds: state.favoriteSkillIds,
                evolutionLogs: state.evolutionLogs,
                commissions: state.commissions,
                brandKits: state.brandKits,
                categorizedAssets: state.categorizedAssets,
                clippedImages: state.clippedImages,
                pinnedToolbarTools: state.pinnedToolbarTools,
            }),
        );
    } catch {
        // ignore quota errors
    }
}

function uid(prefix: string) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export type ArtXiaoyingMemoryStore = PersistedState & {
    setProfileNote: (note: string) => void;
    toggleCapability: (key: keyof ArtXiaoyingCapabilities) => void;
    addMemory: (text: string, source?: ArtXiaoyingMemoryItem["source"]) => void;
    removeMemory: (id: string) => void;
    addPortfolioItem: (item: Omit<ArtXiaoyingPortfolioItem, "id" | "createdAt">) => void;
    removePortfolioItem: (id: string) => void;
    addPersonalSkill: (skill: Omit<ArtPersonalSkill, "id" | "createdAt">) => ArtPersonalSkill;
    removePersonalSkill: (id: string) => void;
    toggleFavoriteSkill: (skillId: string) => void;
    addCommission: (input: Omit<ArtDesignCommission, "id" | "createdAt" | "enabled">) => ArtDesignCommission;
    toggleCommission: (id: string) => void;
    removeCommission: (id: string) => void;
    markCommissionRun: (id: string, documentId?: string) => void;
    addBrandKit: (kit: Omit<ArtBrandKit, "id" | "createdAt">) => ArtBrandKit;
    updateBrandKit: (id: string, patch: Partial<Omit<ArtBrandKit, "id" | "createdAt">>) => void;
    removeBrandKit: (id: string) => void;
    addCategorizedAsset: (asset: Omit<ArtCategorizedAsset, "id" | "createdAt">) => ArtCategorizedAsset;
    updateCategorizedAsset: (id: string, patch: Partial<Omit<ArtCategorizedAsset, "id" | "createdAt">>) => void;
    removeCategorizedAsset: (id: string) => void;
    addClippedImage: (item: Omit<ArtClippedWebImage, "id" | "createdAt">) => ArtClippedWebImage;
    removeClippedImage: (id: string) => void;
    togglePinnedToolbarTool: (tool: ArtImageToolId) => void;
};

export const useArtXiaoyingStore = create<ArtXiaoyingMemoryStore>()((set, get) => ({
    ...loadPersisted(),

    setProfileNote: (note) => {
        const trimmed = note.trim();
        const now = new Date().toISOString();
        set((s) => {
            const nextMemories = trimmed ? [{ id: uid("mem"), text: `审美画像：${trimmed}`, source: "profile" as const, createdAt: now }, ...s.memories.filter((m) => m.source !== "profile")] : s.memories.filter((m) => m.source !== "profile");
            const nextLogs = trimmed ? [{ id: uid("log"), title: "更新个人设计画像", detail: trimmed.slice(0, 80), createdAt: now }, ...s.evolutionLogs].slice(0, 50) : s.evolutionLogs;
            const next = { ...s, profileNote: trimmed, memories: nextMemories, evolutionLogs: nextLogs };
            savePersisted(next);
            return next;
        });
    },

    toggleCapability: (key) => {
        set((s) => {
            const nextVal = !s.capabilities[key];
            const labels: Record<keyof ArtXiaoyingCapabilities, string> = {
                canvasInspect: "画布巡检",
                designResearch: "设计调研",
                autoMemory: "自动更新记忆",
                selfEvolveSkill: "自进化技能",
            };
            const nextLogs = [
                {
                    id: uid("log"),
                    title: `${nextVal ? "开启" : "关闭"}主动能力：${labels[key]}`,
                    detail: `小影将在画布协作中${nextVal ? "主动启用" : "暂停"}${labels[key]}。`,
                    createdAt: new Date().toISOString(),
                },
                ...s.evolutionLogs,
            ].slice(0, 50);
            const next = { ...s, capabilities: { ...s.capabilities, [key]: nextVal }, evolutionLogs: nextLogs };
            savePersisted(next);
            return next;
        });
    },

    addMemory: (text, source = "chat") => {
        const trimmed = text.trim();
        if (!trimmed) return;
        const now = new Date().toISOString();
        set((s) => {
            if (s.memories.some((m) => m.text === trimmed)) return s;
            const nextMemories = [{ id: uid("mem"), text: trimmed, source, createdAt: now }, ...s.memories].slice(0, 60);
            const nextLogs = [{ id: uid("log"), title: "沉淀新设计记忆", detail: trimmed.slice(0, 80), createdAt: now }, ...s.evolutionLogs].slice(0, 50);
            const next = { ...s, memories: nextMemories, evolutionLogs: nextLogs };
            savePersisted(next);
            return next;
        });
    },

    removeMemory: (id) => {
        set((s) => {
            const next = { ...s, memories: s.memories.filter((m) => m.id !== id) };
            savePersisted(next);
            return next;
        });
    },

    addPortfolioItem: (item) => {
        const now = new Date().toISOString();
        set((s) => {
            const created: ArtXiaoyingPortfolioItem = { ...item, id: uid("pf"), createdAt: now };
            const mem: ArtXiaoyingMemoryItem = {
                id: uid("mem"),
                text: `作品基因《${item.fileName}》：${item.styleSummary}（主色 ${item.palette.join(" / ")}）`,
                source: "portfolio",
                createdAt: now,
            };
            const log: ArtXiaoyingEvolutionLog = {
                id: uid("log"),
                title: `解析代表作品《${item.fileName}》`,
                detail: item.styleSummary,
                createdAt: now,
            };
            const next = {
                ...s,
                portfolioItems: [created, ...s.portfolioItems].slice(0, 24),
                memories: [mem, ...s.memories].slice(0, 60),
                evolutionLogs: [log, ...s.evolutionLogs].slice(0, 50),
            };
            savePersisted(next);
            return next;
        });
    },

    removePortfolioItem: (id) => {
        set((s) => {
            const next = { ...s, portfolioItems: s.portfolioItems.filter((p) => p.id !== id) };
            savePersisted(next);
            return next;
        });
    },

    addPersonalSkill: (skill) => {
        const now = new Date().toISOString();
        const created: ArtPersonalSkill = { ...skill, id: uid("skill"), createdAt: now };
        set((s) => {
            const log: ArtXiaoyingEvolutionLog = {
                id: uid("log"),
                title: `生成个人技能「${skill.name}」`,
                detail: skill.description || skill.promptTemplate.slice(0, 72),
                createdAt: now,
            };
            const next = {
                ...s,
                personalSkills: [created, ...s.personalSkills],
                evolutionLogs: [log, ...s.evolutionLogs].slice(0, 50),
            };
            savePersisted(next);
            return next;
        });
        return created;
    },

    removePersonalSkill: (id) => {
        set((s) => {
            const next = { ...s, personalSkills: s.personalSkills.filter((sk) => sk.id !== id) };
            savePersisted(next);
            return next;
        });
    },

    toggleFavoriteSkill: (skillId) => {
        set((s) => {
            const exists = s.favoriteSkillIds.includes(skillId);
            const favoriteSkillIds = exists ? s.favoriteSkillIds.filter((id) => id !== skillId) : [...s.favoriteSkillIds, skillId];
            const next = { ...s, favoriteSkillIds };
            savePersisted(next);
            return next;
        });
    },

    addCommission: (input) => {
        const now = new Date().toISOString();
        const created: ArtDesignCommission = { ...input, id: uid("com"), enabled: true, createdAt: now };
        set((s) => {
            const log: ArtXiaoyingEvolutionLog = {
                id: uid("log"),
                title: `新建设计委托「${input.title}」`,
                detail: `${input.scheduleType === "daily" ? "每日" : input.scheduleType === "weekly" ? `每周${input.weekday || "一"}` : "单次"} ${input.scheduleTime}`,
                createdAt: now,
            };
            const next = { ...s, commissions: [created, ...s.commissions], evolutionLogs: [log, ...s.evolutionLogs].slice(0, 50) };
            savePersisted(next);
            return next;
        });
        return created;
    },

    toggleCommission: (id) => {
        set((s) => {
            const next = { ...s, commissions: s.commissions.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c)) };
            savePersisted(next);
            return next;
        });
    },

    removeCommission: (id) => {
        set((s) => {
            const next = { ...s, commissions: s.commissions.filter((c) => c.id !== id) };
            savePersisted(next);
            return next;
        });
    },

    markCommissionRun: (id, documentId) => {
        const now = new Date().toISOString();
        set((s) => {
            const target = s.commissions.find((c) => c.id === id);
            const nextLogs = target ? [{ id: uid("log"), title: `执行设计委托「${target.title}」`, detail: "小影已生成对应创意画板工程", createdAt: now }, ...s.evolutionLogs].slice(0, 50) : s.evolutionLogs;
            const next = {
                ...s,
                commissions: s.commissions.map((c) => (c.id === id ? { ...c, lastRunAt: now, ...(documentId ? { lastDocumentId: documentId } : {}) } : c)),
                evolutionLogs: nextLogs,
            };
            savePersisted(next);
            return next;
        });
    },

    addBrandKit: (kit) => {
        const created: ArtBrandKit = { ...kit, id: uid("bk"), createdAt: new Date().toISOString() };
        set((s) => {
            const next = { ...s, brandKits: [created, ...s.brandKits] };
            savePersisted(next);
            return next;
        });
        return created;
    },

    updateBrandKit: (id, patch) => {
        set((s) => {
            const next = { ...s, brandKits: s.brandKits.map((k) => (k.id === id ? { ...k, ...patch } : k)) };
            savePersisted(next);
            return next;
        });
    },

    removeBrandKit: (id) => {
        set((s) => {
            const next = { ...s, brandKits: s.brandKits.filter((k) => k.id !== id) };
            savePersisted(next);
            return next;
        });
    },

    addCategorizedAsset: (asset) => {
        const created: ArtCategorizedAsset = { ...asset, id: uid("cat"), createdAt: new Date().toISOString() };
        set((s) => {
            const next = { ...s, categorizedAssets: [created, ...s.categorizedAssets] };
            savePersisted(next);
            return next;
        });
        return created;
    },

    updateCategorizedAsset: (id, patch) => {
        set((s) => {
            const next = { ...s, categorizedAssets: s.categorizedAssets.map((a) => (a.id === id ? { ...a, ...patch } : a)) };
            savePersisted(next);
            return next;
        });
    },

    removeCategorizedAsset: (id) => {
        set((s) => {
            const next = { ...s, categorizedAssets: s.categorizedAssets.filter((a) => a.id !== id) };
            savePersisted(next);
            return next;
        });
    },

    addClippedImage: (item) => {
        const created: ArtClippedWebImage = { ...item, id: uid("clip"), createdAt: new Date().toISOString() };
        set((s) => {
            const deduped = s.clippedImages.filter((c) => c.url !== item.url);
            const next = { ...s, clippedImages: [created, ...deduped].slice(0, 80) };
            savePersisted(next);
            return next;
        });
        return created;
    },

    removeClippedImage: (id) => {
        set((s) => {
            const next = { ...s, clippedImages: s.clippedImages.filter((c) => c.id !== id) };
            savePersisted(next);
            return next;
        });
    },

    togglePinnedToolbarTool: (tool) => {
        const current = get().pinnedToolbarTools;
        const exists = current.includes(tool);
        if (exists && current.length <= 1) return;
        const pinnedToolbarTools = exists ? current.filter((t) => t !== tool) : [...current, tool];
        set((s) => {
            const next = { ...s, pinnedToolbarTools };
            savePersisted(next);
            return next;
        });
    },
}));

export function computeXiaoyingLevel(state: Pick<PersistedState, "memories" | "personalSkills" | "portfolioItems" | "commissions">): number {
    const score = state.memories.length + state.personalSkills.length * 2 + state.portfolioItems.length * 2 + state.commissions.length;
    return Math.min(10, 1 + Math.floor(score / 3));
}

export function buildXiaoyingMemoryPromptPrefix(state: Pick<PersistedState, "profileNote" | "memories" | "capabilities" | "brandKits">): string {
    const lines: string[] = [];
    if (state.profileNote.trim()) {
        lines.push(`【用户个人审美与避雷偏好】${state.profileNote.trim()}`);
    }
    const topMemories = state.memories.filter((m) => m.source !== "profile").slice(0, 4);
    if (topMemories.length > 0) {
        lines.push(`【小影已记住的设计习惯】${topMemories.map((m) => m.text).join("；")}`);
    }
    if (state.brandKits.length > 0) {
        const kit = state.brandKits[0]!;
        const parts: string[] = [];
        const colors = (kit.colors || []).map((c) => c.trim()).filter(Boolean);
        if (colors.length > 0) parts.push(`主色 ${colors.join("/")}`);
        if (kit.headingFont?.trim()) parts.push(`标题字体 ${kit.headingFont.trim()}`);
        if (parts.length > 0) {
            lines.push(`【默认品牌套件《${kit.name || "默认"}》】${parts.join("，")}`);
        }
    }
    if (state.capabilities.designResearch) {
        lines.push("【主动设计调研已开启】请先简要结合行业优秀构图、配色与字体层级给出依据，再输出可执行方案。");
    }
    return lines.length > 0 ? `${lines.join("\n")}\n\n` : "";
}
