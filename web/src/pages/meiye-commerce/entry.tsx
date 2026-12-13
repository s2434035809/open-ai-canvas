import { Navigate, useLocation } from "react-router";

import { MEIYE_COMMERCE_ROOT_PATH } from "@/lib/meiye-commerce-routes";

const planningParams = ["project", "focus", "new", "canvas", "agentNode", "imageModel", "reference", "kind", "imageType", "platform", "language", "instruction", "count", "resolution", "ratio", "next", "mode"];

export function MeiyeCommerceEntry() {
    const { search, hash } = useLocation();
    const params = new URLSearchParams(search);
    const section = params.get("media") === "video" && !planningParams.some((key) => params.has(key)) ? "image" : "agent";
    return <Navigate to={{ pathname: `${MEIYE_COMMERCE_ROOT_PATH}/${section}`, search, hash }} replace />;
}
