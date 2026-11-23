import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { Box, Clapperboard, Scissors, Video } from "lucide-react";
import { getActiveUserScope } from "@/lib/user-scope";
import { useMonaShell } from "../../shell/mona-shell-context";
import { StudioSideRail } from "../../shell/studio-side-rail";
import { CapabilityBanner } from "../../shared/capability-banner";
import { useDesignHandoffStore, type DesignHandoffItem } from "../../shared/use-design-handoff-store";
import { DramaStudio } from "./drama-studio";
import { ClipStudio } from "./clip-studio";
import { VideoRemixStudio } from "./video-remix-studio";
import { FilmStageStudio } from "./filmstage/filmstage-studio";
import { resolveTvSubApp, TV_ROOT, TV_SUB_APPS, type TvSubApp } from "./tv-model";
import "./tv.css";

const icons = { drama: Clapperboard, "video-remix": Video, clip: Scissors, filmstage: Box };
type Inbox = Array<DesignHandoffItem & { inboxId: string }>;

function TvWorkspace({ subApp, projectId, scope }: { subApp: TvSubApp; projectId?: string; scope: string }) {
    const shell = useMonaShell();
    const [collapsed, setCollapsed] = useState(subApp === "filmstage");
    const [inbox, setInbox] = useState<Inbox>([]);
    const incoming = useRef<Inbox>([]);
    useEffect(() => setCollapsed(subApp === "filmstage"), [subApp]);
    useEffect(() => {
        if (!shell) return;
        shell.setRailCompact(subApp === "filmstage");
        return () => shell.setRailCompact(false);
    }, [shell, subApp]);
    useEffect(() => {
        const drain = () => {
            const items = useDesignHandoffStore.getState().consume("tv");
            if (!items.length) return;
            incoming.current = [...incoming.current, ...items.map((item) => ({ ...item, inboxId: crypto.randomUUID() }))];
            setInbox(incoming.current);
        };
        drain();
        const unsubscribe = useDesignHandoffStore.subscribe((state, previous) => {
            if (state.pending.tv !== previous.pending.tv) drain();
        });
        return () => {
            unsubscribe();
            const unused = incoming.current;
            incoming.current = [];
            if (getActiveUserScope() === scope && unused.length)
                useDesignHandoffStore.getState().send(
                    "tv",
                    unused.map(({ inboxId: _inboxId, ...item }) => item),
                    "tv",
                );
        };
    }, [scope]);
    const removeInbox = (id: string) => {
        incoming.current = incoming.current.filter((item) => item.inboxId !== id);
        setInbox(incoming.current);
    };
    const sideRailNode = (
        <StudioSideRail title="短剧影视" collapsed={collapsed} onCollapsedChange={setCollapsed}>
            <div className="tv-rail-section-label">创作</div>
            <nav className="tv-app-navigation" aria-label="影视子应用">
                {TV_SUB_APPS.map(({ id, label }) => {
                    const Icon = icons[id];
                    return (
                        <Link key={id} to={`${TV_ROOT}/${id}`} aria-label={label} title={label} aria-current={subApp === id ? "page" : undefined}>
                            <span className="tv-nav-badge" aria-hidden>
                                <Icon size={14} strokeWidth={2} />
                            </span>
                            <span>{label}</span>
                        </Link>
                    );
                })}
            </nav>
            <p className="tv-rail-note">剧本、镜头与资产在影策项目中协同制作。</p>
            {inbox.length > 0 && (
                <div className="tv-rail-inbox">
                    <span>收到 {inbox.length} 份跨模块材料</span>
                    <Link to={`${TV_ROOT}/drama`}>进入短剧并采用</Link>
                </div>
            )}
        </StudioSideRail>
    );

    return (
        <div className="design-tv-module">
            {shell?.railSlotEl ? (
                sideRailNode
            ) : (
                <div className="tv-side-navigation">
                    {sideRailNode}
                    {collapsed && (
                        <nav className="tv-compact-navigation" aria-label="影视子应用">
                            {TV_SUB_APPS.map(({ id, label }) => {
                                const Icon = icons[id];
                                return (
                                    <Link key={id} to={`${TV_ROOT}/${id}`} aria-label={label} title={label} aria-current={subApp === id ? "page" : undefined}>
                                        <Icon size={18} aria-hidden />
                                    </Link>
                                );
                            })}
                        </nav>
                    )}
                </div>
            )}
            <div className="tv-module-content">
                <div className="tv-capability-status">
                    <CapabilityBanner capability="text" compact />
                </div>
                <div className="tv-active-app" key={`${scope}:${subApp}`}>
                    {subApp === "drama" && <DramaStudio key={projectId || "new"} projectId={projectId} inbox={inbox} removeInbox={removeInbox} />}
                    {subApp === "video-remix" && <VideoRemixStudio projectId={projectId} />}
                    {subApp === "clip" && <ClipStudio projectId={projectId} />}
                    {subApp === "filmstage" && <FilmStageStudio projectId={projectId} />}
                </div>
            </div>
        </div>
    );
}

export function DesignTvModule() {
    const { subApp, projectId } = useParams<{ subApp: string; projectId: string }>();
    const active = resolveTvSubApp(subApp);
    const scope = getActiveUserScope();
    if (!subApp || subApp !== active) return <Navigate to={`${TV_ROOT}/drama`} replace />;
    return <TvWorkspace key={scope} subApp={active} projectId={projectId} scope={scope} />;
}
