import { Button, Select } from "antd";
import { lazy, Suspense } from "react";
import { ArrowLeft, Bot, Clapperboard, FolderOpen, Images, Layers3, LayoutTemplate, LoaderCircle, Package, Workflow } from "lucide-react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router";

import { EmptyState } from "@/components/ui/product/empty-state";
import { MEIYE_COMMERCE_ROOT_PATH as ROOT } from "@/lib/meiye-commerce-routes";
import { MeiyeCommerceEntry } from "./entry";
import { ShopAgentHost } from "@/pages/shop/shop-agent-host";
import { useShopAgentStore } from "@/pages/shop/shop-agent-store";
import { useUserStore } from "@/stores/use-user-store";
import "@/components/mode/mode-shell.css";
import "@/pages/shop/shop.css";
import "./studio.css";

const CanvasProjects = lazy(() => import("@/pages/shop/shop-canvas-home"));
const Canvas = lazy(() => import("@/pages/shop/shop-canvas"));
const ImageStudio = lazy(() => import("@/pages/shop/shop-image"));
const DetailStudio = lazy(() => import("@/pages/shop/shop-detail"));
const BatchStudio = lazy(() => import("@/pages/shop/shop-batch"));
const Templates = lazy(() => import("@/pages/shop/shop-templates"));
const Works = lazy(() => import("@/pages/shop/shop-works"));
const AgentStudio = lazy(() => import("@/pages/meiye-commerce"));

const sections = [
    { path: "canvas", label: "电商画布", description: "素材与生成节点", icon: Workflow },
    { path: "image", label: "商品图片", description: "生图、换装与编辑", icon: Images },
    { path: "detail", label: "主图与详情套餐", description: "商品识别与整组创作", icon: Layers3 },
    { path: "batch", label: "批量换装", description: "商品与模特组合", icon: Package },
    { path: "agent", label: "电商策划", description: "分析、方案与执行", icon: Bot },
    { path: "templates", label: "视频模板", description: "浏览与预览模板", icon: LayoutTemplate, video: true },
    { path: "works", label: "我的作品", description: "已生成的图片与视频", icon: FolderOpen },
];

export default function MeiyeCommerceStudio() {
    const location = useLocation();
    const navigate = useNavigate();
    const features = useUserStore((state) => state.features);
    const videoAvailable = features.ecommerceEnabled && features.ecommerceVideoEnabled;
    const section = location.pathname.slice(ROOT.length).split("/")[1] || "agent";
    const videoSelected = section === "image" && new URLSearchParams(location.search).get("media") === "video";
    const visibleSections = sections.filter((item) => !item.video || videoAvailable);
    return (
        <div className="meiye-studio ms-scope">
            <div className="mcy-body">
                <header className="mcy-header">
                    <Link className="mcy-return" to="/" aria-label="返回 Studio" title="返回 Studio">
                        <ArrowLeft size={17} aria-hidden />
                    </Link>
                    <strong className="mcy-title">电商工作台</strong>
                    <Select
                        className="mcy-task-select"
                        aria-label="电商任务"
                        value={visibleSections.some((item) => item.path === section) ? section : "agent"}
                        onChange={(path) => navigate(`${ROOT}/${path}`)}
                        options={visibleSections.map(({ path, label, description, icon: Icon }) => ({
                            value: path,
                            label: (
                                <span className="mcy-task-label">
                                    <Icon size={16} aria-hidden />
                                    {label}
                                </span>
                            ),
                            title: description,
                        }))}
                    />
                    {section !== "agent" ? (
                        <Button className="mcy-assistant" icon={<Bot size={16} aria-hidden />} onClick={() => useShopAgentStore.getState().setOpen(true)} aria-label="打开电商 Agent">
                            电商 Agent
                        </Button>
                    ) : null}
                </header>
                {!features.ecommerceEnabled ? (
                    <p className="mcy-disabled" role="status">
                        电商创作暂未开放，仍可查看历史方案和作品。
                    </p>
                ) : null}
                <div className="mcy-stage">
                    <Suspense
                        fallback={
                            <div className="mcy-loading" role="status">
                                <LoaderCircle size={20} className="sp-spin" />
                                正在打开工作台…
                            </div>
                        }
                    >
                        <Routes>
                            <Route index element={<MeiyeCommerceEntry />} />
                            <Route path="canvas" element={<CanvasProjects />} />
                            <Route path="canvas/:projectId" element={<Canvas />} />
                            <Route
                                path="image"
                                element={videoSelected && !videoAvailable ? <EmptyState icon={Clapperboard} title="商品视频暂未开放" description="请联系管理员开启电商视频。" action={<Link to={`${ROOT}/image`}>返回商品图片</Link>} /> : <ImageStudio />}
                            />
                            <Route path="detail" element={<DetailStudio />} />
                            <Route path="batch" element={<BatchStudio />} />
                            <Route path="agent" element={<AgentStudio />} />
                            <Route path="templates" element={videoAvailable ? <Templates /> : <Navigate to={`${ROOT}/image`} replace />} />
                            <Route path="works" element={<Works />} />
                            <Route path="*" element={<Navigate to={`${ROOT}/image`} replace />} />
                        </Routes>
                    </Suspense>
                </div>
            </div>
            <ShopAgentHost active={section !== "agent"} />
        </div>
    );
}
