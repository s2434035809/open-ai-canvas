import { lazy, Suspense } from "react";
import { Clapperboard, LoaderCircle } from "lucide-react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router";

import { EmptyState } from "@/components/ui/product/empty-state";
import { MEIYE_COMMERCE_ROOT_PATH as ROOT } from "@/lib/meiye-commerce-routes";
import { useUserStore } from "@/stores/use-user-store";
import { MeiyeCommerceFrame } from "./commerce-frame";
import { MeiyeCommerceEntry } from "./entry";

const CanvasProjects = lazy(() => import("@/pages/shop/shop-canvas-home"));
const Canvas = lazy(() => import("@/pages/shop/shop-canvas"));
const HotStudio = lazy(() => import("@/pages/shop/shop-hot"));
const VideoStudio = lazy(() => import("@/pages/shop/shop-video"));
const ClipStudio = lazy(() => import("@/pages/shop/shop-clip"));
const ScriptStudio = lazy(() => import("@/pages/shop/shop-script"));
const ImageStudio = lazy(() => import("@/pages/shop/shop-image"));
const DetailStudio = lazy(() => import("@/pages/shop/shop-detail"));
const BatchStudio = lazy(() => import("@/pages/shop/shop-batch"));
const Templates = lazy(() => import("@/pages/shop/shop-templates"));
const Works = lazy(() => import("@/pages/shop/shop-works"));
const AgentStudio = lazy(() => import("@/pages/meiye-commerce"));

export default function MeiyeCommerceStudio() {
    const location = useLocation();
    const features = useUserStore((state) => state.features);
    const videoAvailable = features.ecommerceEnabled && features.ecommerceVideoEnabled;
    const section = location.pathname.slice(ROOT.length).split("/")[1] || "agent";
    const videoSelected = section === "image" && new URLSearchParams(location.search).get("media") === "video";
    return (
        <MeiyeCommerceFrame>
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
                    <Route path="hot" element={<HotStudio />} />
                    <Route
                        path="video"
                        element={videoAvailable ? <VideoStudio /> : <EmptyState icon={Clapperboard} title="视频复刻暂未开放" description="请联系管理员开启电商视频。" action={<Link to={`${ROOT}/image`}>返回商品图片</Link>} />}
                    />
                    <Route
                        path="clip"
                        element={videoAvailable ? <ClipStudio /> : <EmptyState icon={Clapperboard} title="视频剪辑暂未开放" description="请联系管理员开启电商视频。" action={<Link to={`${ROOT}/image`}>返回商品图片</Link>} />}
                    />
                    <Route
                        path="script"
                        element={videoAvailable ? <ScriptStudio /> : <EmptyState icon={Clapperboard} title="带货剧本暂未开放" description="请联系管理员开启电商视频。" action={<Link to={`${ROOT}/image`}>返回商品图片</Link>} />}
                    />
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
        </MeiyeCommerceFrame>
    );
}
