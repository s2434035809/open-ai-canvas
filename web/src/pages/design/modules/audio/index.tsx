import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { Button } from "antd";
import { AudioLines, BookAudio, ChevronRight, FolderPlus, Home, Languages, Mic, Plus, Save, SlidersHorizontal, Sparkles, Speech, Trash2 } from "lucide-react";
import { AppModal } from "@/components/ui/product/app-modal";
import { createDesignDocument, type DesignDocumentSummary } from "@/services/api/design";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { getActiveUserScope } from "@/lib/user-scope";
import { StudioSideRail } from "../../shell/studio-side-rail";
import { CapabilityBanner } from "../../shared/capability-banner";
import { audioDocumentInput, audioModels, configuredAudioVoices, createAudioProjectDraft, resolveAudioSubView, type AudioTemplate } from "./audio-model";
import { audioError } from "./audio-media";
import { useAudioLibrary } from "./use-audio-library";
import type { AudioWorkspace } from "./audio-workspace";
import { AudioStudio } from "./studio";
import { AudioHome, AudioTts, VoiceClone, VoiceDesign, VoiceLibrary, VoiceRemix } from "./views";
import { VoiceLocalize } from "./voice-localize";
import "./audio.css";

const navigationItems = [
    { id: "home", label: "开始创作", icon: Home },
    { id: "tts", label: "文本转语音", icon: Speech },
    { id: "studio", label: "工作台", icon: BookAudio },
    { id: "voice-library", label: "音色库", icon: AudioLines },
    { id: "voice-clone", label: "音色克隆", icon: Mic },
    { id: "voice-design", label: "音色设计", icon: Sparkles },
    { id: "voice-remix", label: "音色重塑", icon: SlidersHorizontal },
    { id: "voice-localize", label: "音色本地化", icon: Languages },
] as const;

const viewLabels: Record<string, string> = {
    home: "开始创作",
    tts: "文本转语音",
    studio: "工作台",
    "voice-library": "音色库",
    "voice-clone": "音色克隆",
    "voice-design": "音色设计",
    "voice-remix": "音色重塑",
    "voice-localize": "音色本地化",
};

export function DesignAudioModule() {
    const { subView } = useParams();
    const view = resolveAudioSubView(subView);
    const navigate = useNavigate();
    const config = useEffectiveConfig();
    const library = useAudioLibrary();
    const [searchParams] = useSearchParams();
    const activeProjectId = searchParams.get("project") || "";
    const activeProject = library.projects.find((p) => p.id === activeProjectId);
    const [error, setError] = useState("");
    const [creating, setCreating] = useState(false);
    const [collapsed, setCollapsed] = useState(false);
    const [remixSource, setRemixSource] = useState<File | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<DesignDocumentSummary | null>(null);
    const [deleting, setDeleting] = useState(false);
    const scope = getActiveUserScope();
    useEffect(() => {
        setRemixSource(null);
        setError("");
    }, [scope]);
    const voices = useMemo(() => {
        const models = audioModels(config);
        return [...configuredAudioVoices(config), ...library.library.presets.filter((voice) => models.includes(voice.model))];
    }, [config, library.library.presets]);
    const workspace: AudioWorkspace = {
        ...library,
        config,
        voices,
        favorite: (id) => {
            void library.update((value) => ({ ...value, favorites: value.favorites.includes(id) ? value.favorites.filter((entry) => entry !== id) : [...value.favorites, id] })).catch((cause) => setError(audioError(cause)));
        },
    };
    const createProject = async (template: AudioTemplate) => {
        if (creating) return;
        setCreating(true);
        setError("");
        try {
            const project = createAudioProjectDraft(config, template);
            const document = await createDesignDocument(audioDocumentInput(project));
            if (getActiveUserScope() !== scope) return;
            await library.refreshProjects();
            if (getActiveUserScope() !== scope) return;
            navigate(`/plugins/design/audio/studio?project=${encodeURIComponent(document.id)}`);
        } catch (cause) {
            setError(audioError(cause));
        } finally {
            setCreating(false);
        }
    };
    return (
        <div className="design-audio-module">
            <StudioSideRail title="音频工坊" collapsed={collapsed} onCollapsedChange={setCollapsed}>
                <section className="audio-nav-group">
                    <h3>创作</h3>
                    {navigationItems.map(({ id, label, icon: Icon }) => (
                        <Link key={id} to={`/plugins/design/audio/${id}`} aria-current={view === id ? "page" : undefined}>
                            <Icon size={15} aria-hidden />
                            <span>{label}</span>
                        </Link>
                    ))}
                    <button type="button" className="audio-nav-action" disabled={creating} onClick={() => void createProject("blank")}>
                        <FolderPlus size={15} aria-hidden />
                        <span>新建项目组</span>
                    </button>
                </section>
                <section className="audio-nav-group audio-nav-projects">
                    <h3>音频工程</h3>
                    {library.projects.slice(0, 8).map((project) => (
                        <div key={project.id} className="audio-nav-project-row" style={{ display: "flex", alignItems: "center", gap: 4 }}>
                            <Link to={`/plugins/design/audio/studio?project=${encodeURIComponent(project.id)}`} style={{ flex: 1, minWidth: 0 }}>
                                <BookAudio size={14} aria-hidden />
                                <span>{project.title || "未命名音频工程"}</span>
                            </Link>
                            <button
                                type="button"
                                aria-label={`删除音频工程 ${project.title || "未命名音频工程"}`}
                                title="删除工程"
                                disabled={deleting}
                                onClick={() => setDeleteTarget(project)}
                                style={{ flexShrink: 0, width: 24, height: 24, display: "inline-flex", alignItems: "center", justifyContent: "center", border: 0, borderRadius: 6, background: "transparent", color: "#a1a1aa", cursor: "pointer" }}
                            >
                                <Trash2 size={13} />
                            </button>
                        </div>
                    ))}
                    {!library.projects.length ? <p className="audio-rail-note">新建工程后会保存在这里</p> : null}
                </section>
            </StudioSideRail>
            <div className="audio-module-content">
                <header className="audio-topbar">
                    <nav className="audio-breadcrumb" aria-label="音频工坊位置">
                        <AudioLines size={15} aria-hidden />
                        <span>音频工坊</span>
                        <ChevronRight size={13} aria-hidden />
                        <strong>{viewLabels[view] || "文本转语音"}</strong>
                    </nav>
                    <div className="audio-topbar-right">
                        <span className="audio-topbar-project">{activeProject?.title || "未命名音频项目"}</span>
                        <span className="audio-topbar-status">{library.saving ? "保存中…" : activeProject ? "已保存" : "尚未保存"}</span>
                        <button
                            type="button"
                            className="audio-topbar-icon"
                            title="新建并保存音频工程"
                            aria-label="保存音频工程"
                            disabled={creating}
                            onClick={() => void createProject("blank")}
                        >
                            <Save size={15} />
                        </button>
                        <button
                            type="button"
                            className="audio-topbar-icon"
                            title="新建空白音频工程"
                            aria-label="新建空白音频工程"
                            disabled={creating}
                            onClick={() => void createProject("blank")}
                        >
                            <Plus size={16} />
                        </button>
                    </div>
                </header>
                <div className="audio-global-status">
                    {view === "home" || view === "studio" || view === "voice-library" ? <CapabilityBanner capability="audio" compact /> : null}
                    {error || library.error ? (
                        <p className="audio-error" role="alert">
                            {error || library.error}
                        </p>
                    ) : null}
                    {library.saving ? <span role="status">正在保存个人音色与记录…</span> : null}
                    {creating ? <span role="status">正在创建长音频工程…</span> : null}
                </div>
                <div className="audio-current-view" key={`${scope}:${view}`}>
                    {view === "home" ? <AudioHome workspace={workspace} onCreate={createProject} creating={creating} /> : null}
                    {view === "tts" ? <AudioTts workspace={workspace} /> : null}
                    {view === "studio" ? <AudioStudio workspace={workspace} /> : null}
                    {view === "voice-library" ? <VoiceLibrary workspace={workspace} /> : null}
                    {view === "voice-clone" ? (
                        <VoiceClone
                            onRemix={(file) => {
                                setRemixSource(file);
                                navigate("/plugins/design/audio/voice-remix");
                            }}
                        />
                    ) : null}
                    {view === "voice-design" ? <VoiceDesign workspace={workspace} /> : null}
                    {view === "voice-remix" ? <VoiceRemix workspace={workspace} initialSource={remixSource} onSourceConsumed={() => setRemixSource(null)} /> : null}
                    {view === "voice-localize" ? <VoiceLocalize workspace={workspace} /> : null}
                </div>
            </div>
            <AppModal
                open={Boolean(deleteTarget)}
                title="删除音频工程？"
                onCancel={() => !deleting && setDeleteTarget(null)}
                footer={
                    <>
                        <Button disabled={deleting} onClick={() => setDeleteTarget(null)}>
                            取消
                        </Button>
                        <Button
                            danger
                            type="primary"
                            loading={deleting}
                            onClick={async () => {
                                if (!deleteTarget) return;
                                setDeleting(true);
                                try {
                                    await library.deleteProject(deleteTarget.id);
                                    setDeleteTarget(null);
                                } catch (cause) {
                                    setError(audioError(cause));
                                } finally {
                                    setDeleting(false);
                                }
                            }}
                        >
                            删除
                        </Button>
                    </>
                }
            >
                <p>删除「{deleteTarget?.title || "未命名音频工程"}」后无法恢复。</p>
            </AppModal>
        </div>
    );
}
