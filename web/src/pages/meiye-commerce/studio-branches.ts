import { Bot, Clapperboard, Film, Flame, FolderOpen, Images, Layers3, LayoutTemplate, Package, Scissors, ScrollText, Workflow } from "lucide-react";
import { SHOP_VIDEO_TEMPLATES } from "@/pages/shop/shop-template-catalog";

const tools = [
    { path: "image", label: "商品生图 & 换装", description: "生图、换脸与印花", icon: Images },
    { path: "detail", label: "主图与详情", description: "识别商品，规划套图", icon: Layers3 },
    { path: "batch", label: "批量换装", description: "多商品 × 多模特", icon: Package },
    { path: "canvas", label: "电商画布", description: "120 套工作流编排", icon: Workflow },
    { path: "hot", label: "抖音爆款", description: "榜单趋势与 AI 拆解", icon: Flame },
    { path: "video", label: "视频复刻", description: "参考视频换商品模特", icon: Film },
    { path: "clip", label: "视频剪辑", description: "智能切片、字幕成片", icon: Scissors },
    { path: "script", label: "带货剧本", description: "爆款短剧与口播分镜", icon: ScrollText },
    { path: "image?media=video", label: "商品视频", description: "用商品图创作短片", icon: Clapperboard },
];

const videoOnlyPaths = new Set(["image?media=video", "video", "clip", "script"]);

export function commerceTools(videoAvailable: boolean) {
    return tools.filter((item) => videoAvailable || !videoOnlyPaths.has(item.path));
}

export function commerceBranches(videoAvailable: boolean) {
    return [
        ...commerceTools(videoAvailable),
        ...(videoAvailable && SHOP_VIDEO_TEMPLATES.length ? [{ path: "templates", label: "视频模板", icon: LayoutTemplate }] : []),
        { path: "agent", label: "高级策划", icon: Bot },
        { path: "works", label: "我的作品", icon: FolderOpen },
    ];
}
