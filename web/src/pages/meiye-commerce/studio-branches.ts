import { Bot, Clapperboard, FolderOpen, Images, Layers3, LayoutTemplate, Package, Workflow } from "lucide-react";
import { SHOP_VIDEO_TEMPLATES } from "@/pages/shop/shop-template-catalog";

const tools = [
    { path: "image", label: "商品生图 & 换装", description: "生图、换脸与印花", icon: Images },
    { path: "detail", label: "主图与详情", description: "识别商品，规划套图", icon: Layers3 },
    { path: "batch", label: "批量换装", description: "多商品 × 多模特", icon: Package },
    { path: "canvas", label: "电商画布", description: "编排节点工作流", icon: Workflow },
    { path: "image?media=video", label: "商品视频", description: "用商品图创作短片", icon: Clapperboard },
];

export function commerceTools(videoAvailable: boolean) {
    return tools.filter((item) => videoAvailable || item.path !== "image?media=video");
}

export function commerceBranches(videoAvailable: boolean) {
    return [
        ...commerceTools(videoAvailable),
        ...(videoAvailable && SHOP_VIDEO_TEMPLATES.length ? [{ path: "templates", label: "视频模板", icon: LayoutTemplate }] : []),
        { path: "agent", label: "高级策划", icon: Bot },
        { path: "works", label: "我的作品", icon: FolderOpen },
    ];
}
