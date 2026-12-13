import source from "./catalog.generated.json";
import { TRYON_FUNCTIONS, type TryOnFunction } from "@/pages/ecommerce/tryon/tryon-kinds";

export const ECOMMERCE_ARCHETYPES = ["multi-slot-image", "single-image-edit", "model-tryon", "ecommerce-video", "text-and-listing", "local-utility", "one-sentence-agent"] as const;
export type EcommerceArchetype = (typeof ECOMMERCE_ARCHETYPES)[number];
export type EcommerceTool = { id: string; slug: string; name: string; categorySlug: string; categoryName: string; archetype: EcommerceArchetype; description: string; isLearning: boolean; meiyeFunction?: TryOnFunction };
export type EcommerceCategory = { id: string; slug: string; name: string; tools: EcommerceTool[] };

const categorySlugs = [
    "product",
    "model",
    "pod",
    "image-tools",
    "commerce-tools",
    "variants",
    "listing",
    "marketing",
    "graphic",
    "materials",
    "image-creation",
    "learning",
    "model-gallery",
    "templates",
    "batch",
    "exclusive-model",
    "image-edit",
    "ctr",
    "video",
    "agent",
];
const toolSlugs: Record<string, string> = {
    商品套图: "product-set",
    电商详情页: "detail-page",
    万物上身: "try-on",
    ROI计算器: "roi",
    图片压缩: "compress",
    批量改尺寸: "resize",
    无损改尺寸: "resize-lossless",
    图片切图: "slice",
    多图拼接: "stitch",
    格式转换: "convert",
    一句话作图: "one-sentence",
    对话作图: "conversation",
    跨境上市: "listing",
    点击率预测: "ctr",
    图生视频: "image-to-video",
};

export function ecommerceArchetype(category: string, name: string): EcommerceArchetype {
    if (["ROI计算器", "图片压缩", "批量改尺寸", "无损改尺寸", "图片切图", "多图拼接", "格式转换", "图案裁剪"].includes(name)) return "local-utility";
    if (category === "AI 视频") return "ecommerce-video";
    if (/一句话|对话作图/.test(name)) return "one-sentence-agent";
    if (category === "学习中心" || category === "点击率预测" || /Listing|AI文案|标题|信息挖掘|评价分析|合规|说明书|侵权检测|点击率|投前检测|商品采集|链接出图上架/.test(name)) return "text-and-listing";
    if (category === "模特图" || /万物上身|模特|试衣|试戴|试穿|面料上身|手持商品/.test(name)) return "model-tryon";
    if (/套图|详情页|SKU|A\+|整套|系列|矩阵|多尺寸|裂变|多视角|三视图|套系|批量生图|平台套图|多品拆套|多种换|海量模板|包装系列/.test(name)) return "multi-slot-image";
    return "single-image-edit";
}

const descriptions: Record<EcommerceArchetype, string> = {
    "multi-slot-image": "按用途规划整组图片，统一商品细节并逐张控制尺寸。",
    "single-image-edit": "保留商品外观与关键信息，按要求完成精修和创意编辑。",
    "model-tryon": "选择现有模特预设或参考图，制作自然可信的商品展示。",
    "ecommerce-video": "以商品参考图和镜头要求创建视频，使用系统视频模型。",
    "text-and-listing": "由小影分析商品事实，生成可编辑的结构化分析与多语言文案。",
    "local-utility": "在当前浏览器完成计算或图片处理。",
    "one-sentence-agent": "描述需求，小影先规划出图方案，再由你确认并生成。",
};

export const ECOMMERCE_CATEGORIES: EcommerceCategory[] = Object.entries(source).map(([heading, names], index) => {
    const name = heading.replace(/\s+\d+$/, "");
    const slug = categorySlugs[index]!;
    const used = new Set<string>();
    const tools = names.map((toolName, toolIndex): EcommerceTool => {
        const base = toolSlugs[toolName] || `tool-${String(toolIndex + 1).padStart(2, "0")}`;
        const toolSlug = used.has(base) ? `${base}-${toolIndex + 1}` : base;
        used.add(toolSlug);
        const archetype = ecommerceArchetype(name, toolName);
        return { id: `${slug}/${toolSlug}`, slug: toolSlug, name: toolName, categorySlug: slug, categoryName: name, archetype, description: descriptions[archetype], isLearning: slug === "learning" };
    });
    return { id: slug, slug, name, tools };
});
export const ECOMMERCE_TOOLS = ECOMMERCE_CATEGORIES.flatMap((category) => category.tools);
export const ECOMMERCE_SCENE_TOOLS = ECOMMERCE_TOOLS.filter((tool) => !tool.isLearning);

// The generated scene catalog retains its original source. MeiYe's specialized
// workflows are registered separately and use the same Studio generation engine.
export const MEIYE_CATEGORY: EcommerceCategory = {
    id: "meiye",
    slug: "meiye",
    name: "梅野模特与服装",
    tools: TRYON_FUNCTIONS.map((fn) => ({ id: `meiye/${fn.id}`, slug: fn.id, name: fn.label, categorySlug: "meiye", categoryName: "梅野模特与服装", archetype: "model-tryon", description: fn.description, isLearning: false, meiyeFunction: fn.id })),
};
export const ECOMMERCE_STUDIO_CATEGORIES = [MEIYE_CATEGORY, ...ECOMMERCE_CATEGORIES];
export const ECOMMERCE_STUDIO_TOOLS = ECOMMERCE_STUDIO_CATEGORIES.flatMap((category) => category.tools);

export function resolveEcommerceRoute(categorySlug?: string, toolSlug?: string): EcommerceTool | undefined {
    if (!categorySlug && !toolSlug) return ECOMMERCE_TOOLS[0];
    return ECOMMERCE_STUDIO_CATEGORIES.find((category) => category.slug === categorySlug)?.tools.find((tool) => tool.slug === toolSlug);
}

export function searchEcommerceCatalog(query: string, favoriteIds?: readonly string[]): EcommerceCategory[] {
    const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return ECOMMERCE_STUDIO_CATEGORIES.map((category) => ({
        ...category,
        tools: category.tools.filter((tool) => (!favoriteIds || favoriteIds.includes(tool.id)) && words.every((word) => `${category.name} ${tool.name}`.toLocaleLowerCase().includes(word))),
    })).filter((category) => category.tools.length > 0);
}

export function ecommerceToolPath(tool: EcommerceTool) {
    return `/plugins/design/ecommerce/${tool.categorySlug}/${tool.slug}`;
}
