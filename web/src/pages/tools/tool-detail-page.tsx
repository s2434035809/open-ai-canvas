import { Button } from "antd";
import { lazy, Suspense } from "react";
import { useNavigate, useParams } from "react-router";

import { ToolsHubTopBar } from "@/components/layout/tools-hub-top-bar";
import { WorkspaceState } from "@/components/layout/workspace-state";
import { WorkspaceRouteLoader } from "@/components/ui/aceternity/full-screen-loader";
import { getToolById } from "./tool-registry";
import "./tools.css";

const AiPresetToolStudio = lazy(() => import("./tools/ai-preset-tool-studio").then((m) => ({ default: m.AiPresetToolStudio })));
const ProceduralPatternStudio = lazy(() => import("./tools/procedural-pattern-studio").then((m) => ({ default: m.ProceduralPatternStudio })));

export default function ToolDetailPage() {
    const { toolId } = useParams<{ toolId: string }>();
    const navigate = useNavigate();
    const tool = getToolById(toolId);

    if (!tool) {
        return (
            <main className="tools-hub-page">
                <ToolsHubTopBar active="tools" />
                <div className="tools-hub-scroll">
                    <div className="tools-hub-container">
                        <WorkspaceState
                            title="未找到该工具"
                            description="该工具可能已移除或链接不正确，返回工具中心选择其他工具。"
                            action={
                                <Button type="primary" onClick={() => navigate("/tools")}>
                                    返回工具中心
                                </Button>
                            }
                        />
                    </div>
                </div>
            </main>
        );
    }

    if (tool.runtime === "pattern" && tool.patternId) {
        return (
            <Suspense fallback={<WorkspaceRouteLoader />}>
                <ProceduralPatternStudio patternId={tool.patternId} />
            </Suspense>
        );
    }

    if (tool.runtime === "ai") {
        return (
            <Suspense fallback={<WorkspaceRouteLoader />}>
                <AiPresetToolStudio toolId={tool.id} />
            </Suspense>
        );
    }

    const ToolComponent = tool.component;
    if (!ToolComponent) return null;

    return (
        <Suspense fallback={<WorkspaceRouteLoader />}>
            <ToolComponent />
        </Suspense>
    );
}
