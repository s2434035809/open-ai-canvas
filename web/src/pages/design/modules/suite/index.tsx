import { lazy, Suspense, useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import {
    BookOpen,
    Boxes,
    Clapperboard,
    Compass,
    FileSpreadsheet,
    FileText,
    Film,
    Image as ImageIcon,
    Layers,
    Palette,
    PenTool,
    Presentation,
    SlidersHorizontal,
    Sparkles,
    Sun,
    Workflow,
    type LucideIcon,
} from "lucide-react";
import { getActiveUserScope } from "@/lib/user-scope";
import { StudioSideRail } from "../../shell/studio-side-rail";
import { SUITE_ROOT } from "./suite-catalog";
import { resolveDesignSuiteRoute } from "./suite-routes";
import "./suite.css";

const Catalog = lazy(() => import("./catalog").then(({ SuiteCatalog }) => ({ default: SuiteCatalog })));
const Realtime = lazy(() => import("./realtime").then(({ RealtimeStudio }) => ({ default: RealtimeStudio })));
const Color = lazy(() => import("./color/ColorStudio"));
const Craft = lazy(() => import("./craft/CraftStudio").then(({ CraftStudio }) => ({ default: CraftStudio })));

const monaSuiteNav: Array<{ id: string; label: string; to: string; icon: LucideIcon }> = [
    { id: "craft-photoshop", label: "Photoshop", to: `${SUITE_ROOT}/craft-photoshop`, icon: ImageIcon },
    { id: "ai-apps", label: "AI 应用", to: `${SUITE_ROOT}/ai-apps`, icon: Boxes },
    { id: "realtime", label: "实时绘制", to: `${SUITE_ROOT}/realtime`, icon: Sparkles },
    { id: "color", label: "专业调色", to: `${SUITE_ROOT}/color`, icon: Palette },
    { id: "workflow", label: "工作流", to: `${SUITE_ROOT}/workflow`, icon: Workflow },
    { id: "craft-cad", label: "CAD", to: `${SUITE_ROOT}/craft-cad`, icon: Compass },
    { id: "craft-ppt", label: "PPT", to: `${SUITE_ROOT}/craft-ppt`, icon: Presentation },
    { id: "craft-indesign", label: "InDesign", to: `${SUITE_ROOT}/craft-indesign`, icon: BookOpen },
    { id: "craft-after-effects", label: "After Effects", to: `${SUITE_ROOT}/craft-after-effects`, icon: Film },
    { id: "craft-figma", label: "Figma", to: `${SUITE_ROOT}/craft-figma`, icon: PenTool },
    { id: "craft-illustrator", label: "Illustrator", to: `${SUITE_ROOT}/craft-illustrator`, icon: PenTool },
    { id: "craft-premiere", label: "Premiere", to: `${SUITE_ROOT}/craft-premiere`, icon: Clapperboard },
    { id: "craft-excel", label: "Excel", to: `${SUITE_ROOT}/craft-excel`, icon: FileSpreadsheet },
    { id: "craft-lightroom", label: "Lightroom", to: `${SUITE_ROOT}/craft-lightroom`, icon: Sun },
    { id: "craft-pdf", label: "PDF", to: `${SUITE_ROOT}/craft-pdf`, icon: FileText },
    { id: "craft-word", label: "Word", to: `${SUITE_ROOT}/craft-word`, icon: Layers },
    { id: "craft-audition", label: "Audition", to: `${SUITE_ROOT}/craft-audition`, icon: SlidersHorizontal },
];

export function DesignSuiteModule() {
    const { toolSlug, itemId } = useParams<{ toolSlug: string; itemId: string }>();
    const route = resolveDesignSuiteRoute(toolSlug, itemId);
    const [collapsed, setCollapsed] = useState(false);
    const scope = getActiveUserScope();
    if (route.href) return <Navigate to={route.href} replace />;
    return (
        <div className="design-suite-module">
            <StudioSideRail title="创意套件" collapsed={collapsed} onCollapsedChange={setCollapsed}>
                <section className="suite-nav-group">
                    <h3>创作</h3>
                    {monaSuiteNav.map(({ id, label, to, icon: Icon }) => (
                        <Link key={id} to={to} aria-current={route.tool === id ? "page" : undefined}>
                            <span className="suite-mono-badge" aria-hidden>
                                <Icon size={12} strokeWidth={2.1} />
                            </span>
                            <span>{label}</span>
                        </Link>
                    ))}
                </section>
            </StudioSideRail>
            <div className="suite-module-content" data-tool={route.tool} key={`${scope}:${route.tool}`}>
                <Suspense
                    fallback={
                        <p className="suite-loading" role="status">
                            正在打开创作工具…
                        </p>
                    }
                >
                    {route.tool === "ai-apps" || route.tool === "workflow" ? <Catalog key={`${route.tool}:${route.itemId || ""}`} kind={route.tool} itemId={route.itemId} /> : null}
                    {route.tool === "realtime" ? <Realtime projectId={route.itemId} /> : null}
                    {route.tool === "color" ? <Color projectId={route.itemId} /> : null}
                    {route.tool.startsWith("craft-") ? <Craft toolSlug={route.tool} /> : null}
                </Suspense>
            </div>
        </div>
    );
}
