import type { ReactElement } from "react";
import { Navigate, useLocation } from "react-router";

import { MEIYE_COMMERCE_ROOT_PATH } from "@/lib/meiye-commerce-routes";

const planningParams = ["project", "focus", "new", "canvas", "agentNode", "imageModel", "reference", "kind", "imageType", "platform", "language", "instruction", "count", "resolution", "ratio", "next", "mode"];

export function MeiyeCommerceEntry({ home }: { home?: ReactElement }) {
    const { search, hash } = useLocation();
    const params = new URLSearchParams(search);
    const planning = planningParams.some((key) => params.has(key));
    const video = params.get("media") === "video";
    // 只有 /ecommerce 提供首页，旧工作台根路径仍默认打开策划。项目上下文优先于视频模式。
    if (home && !planning && !video) return home;
    const section = video && !planning ? "image" : "agent";
    return <Navigate to={{ pathname: `${MEIYE_COMMERCE_ROOT_PATH}/${section}`, search, hash }} replace />;
}
