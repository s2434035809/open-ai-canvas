import { useEffect, useRef, useState } from "react";
import { Box, Check, Copy, ExternalLink, FileCode2, Globe, HelpCircle, Layers, MessageSquare, Mic, Plus, RefreshCw, RotateCcw, Sparkles, Trash2, Type, Upload, X } from "lucide-react";

import type { DesignPage } from "@/lib/design/contracts";
import type { DesignDocumentSummary } from "@/services/api/design";
import { resolveResourceUrl } from "@/services/api/resources";
import type { AddedSkillReference } from "@/services/api/skills";
import { BUILTIN_MOCKUP_PRESETS, loadArtImageElement, renderBuiltInMockupCarrierDataUrl, renderRealMockupComposite } from "./art-image-tools-engine";
import type { ArtComment } from "./design-art-persistence";
import { clipWebpage, type ClippedWebpageResult } from "@/services/api/design-integrations";
import { ARTBOARD_QUICK_PRESETS, type ArtCustomFont, type ArtModalKind, type ArtObjectVersion, type ArtWebLayoutConfig } from "./design-art-types";

type PrimitiveKind = "box" | "sphere" | "cylinder" | "cone" | "torus";

type Scene3DObject = {
    id: string;
    name: string;
    kind: PrimitiveKind;
    pos: [number, number, number];
    rot: [number, number, number];
    scale: [number, number, number];
    size: [number, number, number];
    color: string;
    metalness: number;
};

export type ArtModalsProps = {
    modal: ArtModalKind;
    onClose: () => void;
    activeTitle: string;
    activePage: DesignPage | null;
    allPages: DesignPage[];
    documentId?: string;
    onAddArtboard: (width: number, height: number) => void;
    onAddWebReference: (url: string, title: string, selectForRound: boolean) => void;
    onClipImage: (url: string, name: string, insert: boolean, width?: number, height?: number) => void;
    customFonts: ArtCustomFont[];
    onImportFont: (file: File) => Promise<void>;
    onToggleRemoveFont: (id: string) => void;
    objectVersions: ArtObjectVersion[];
    onSaveObjectVersion: () => void;
    onRestoreObjectVersion: (version: ArtObjectVersion) => void;
    onDeleteObjectVersion: (id: string) => void;
    onInsertImageDataUrl: (dataUrl: string, width: number, height: number, name?: string) => void;
    webLayout: ArtWebLayoutConfig;
    onSaveWebLayout: (config: ArtWebLayoutConfig) => void;
    speakerNote: string;
    onSaveSpeakerNote: (note: string) => void;
    comments: ArtComment[];
    onAddComment: (text: string) => void;
    onDeleteComment: (id: string) => void;
    onSyncCloud: () => Promise<void>;
    onExportWorkspace: () => void;
    onRunAgentPrompt: (prompt: string) => void;
    onGenerateTypographyImage: (prompt: string) => void;
    onAddStyledText: (text: string, fontFamily: string, color: string, fontSize: number) => void;
    onNavigateAudio: (script: string) => void;
    skills: AddedSkillReference[];
    pinnedSkillIds: string[];
    onToggleSkill: (skillId: string) => void;
    toolbarVisibility: Record<string, boolean>;
    onToggleToolbarItem: (key: string) => void;
    onRunAiMockup?: (baseDataUrl: string, designDataUrl: string, surfaceWarp?: "flat" | "cylinder" | "fabric") => Promise<void> | void;
};

export function DesignArtModals(props: ArtModalsProps) {
    const { modal, onClose } = props;
    if (!modal) return null;

    return (
        <div
            className="art-modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            {modal === "add-artboard" && <AddArtboardModal onClose={onClose} onConfirm={props.onAddArtboard} />}
            {modal === "web-link" && <WebLinkModal onClose={onClose} onConfirm={props.onAddWebReference} onClipImage={props.onClipImage} />}
            {modal === "font-library" && <FontLibraryModal onClose={onClose} fonts={props.customFonts} onImportFont={props.onImportFont} onToggleRemove={props.onToggleRemoveFont} />}
            {modal === "object-versions" && (
                <ObjectVersionsModal
                    onClose={onClose}
                    targetName={props.activePage?.name || props.activeTitle}
                    versions={props.objectVersions}
                    onSave={props.onSaveObjectVersion}
                    onRestore={props.onRestoreObjectVersion}
                    onDelete={props.onDeleteObjectVersion}
                />
            )}
            {modal === "mockup" && (
                <MockupModal
                    onClose={onClose}
                    pages={props.allPages}
                    activePage={props.activePage}
                    activeTitle={props.activeTitle}
                    onCreate={(dataUrl, w, h) => {
                        props.onInsertImageDataUrl(dataUrl, w, h, "样机合成");
                        onClose();
                    }}
                    onRunAiMockup={props.onRunAiMockup}
                />
            )}
            {modal === "web-layout" && (
                <WebLayoutModal
                    onClose={onClose}
                    targetName={props.activePage?.name || props.activeTitle}
                    value={props.webLayout}
                    onSave={(cfg) => {
                        props.onSaveWebLayout(cfg);
                        onClose();
                    }}
                />
            )}
            {modal === "speaker-notes" && (
                <SpeakerNotesModal
                    onClose={onClose}
                    targetName={props.activePage?.name || props.activeTitle}
                    value={props.speakerNote}
                    onSave={(note) => {
                        props.onSaveSpeakerNote(note);
                        onClose();
                    }}
                />
            )}
            {modal === "studio-3d" && (
                <Studio3DModal
                    onClose={onClose}
                    onRenderToCanvas={(dataUrl) => {
                        props.onInsertImageDataUrl(dataUrl, 960, 720, "3D 渲染对象");
                        onClose();
                    }}
                    onDelegateAgent={(prompt) => {
                        props.onRunAgentPrompt(prompt);
                        onClose();
                    }}
                />
            )}
            {modal === "comments" && <CommentsModal onClose={onClose} comments={props.comments} onAdd={props.onAddComment} onDelete={props.onDeleteComment} />}
            {modal === "share-cloud" && <ShareCloudModal onClose={onClose} activeTitle={props.activeTitle} documentId={props.documentId} onSyncCloud={props.onSyncCloud} onExportWorkspace={props.onExportWorkspace} />}
            {modal === "font-gen" && (
                <FontGenModal
                    onClose={onClose}
                    onAddText={(text, family, color, size) => {
                        props.onAddStyledText(text, family, color, size);
                        onClose();
                    }}
                    onGenerateAI={(prompt) => {
                        props.onGenerateTypographyImage(prompt);
                        onClose();
                    }}
                />
            )}
            {modal === "voice-podcast" && (
                <VoicePodcastModal
                    onClose={onClose}
                    onOpenAudioStudio={(script) => {
                        props.onNavigateAudio(script);
                        onClose();
                    }}
                />
            )}
            {modal === "skill-book" && <SkillBookModal onClose={onClose} skills={props.skills} pinnedSkillIds={props.pinnedSkillIds} onToggle={props.onToggleSkill} />}
            {modal === "toolbar-settings" && <ToolbarSettingsModal onClose={onClose} visibility={props.toolbarVisibility} onToggle={props.onToggleToolbarItem} />}
        </div>
    );
}

function AddArtboardModal({ onClose, onConfirm }: { onClose: () => void; onConfirm: (w: number, h: number) => void }) {
    const [width, setWidth] = useState(1024);
    const [height, setHeight] = useState(1024);
    return (
        <div className="art-modal art-modal-sm" role="dialog" aria-modal="true" aria-label="添加画板">
            <div className="art-modal-header">
                <h3>添加画板</h3>
            </div>
            <div className="art-modal-body">
                <div className="art-modal-grid-2">
                    <label className="art-field">
                        <span>宽度（像素）</span>
                        <input type="number" min={64} max={8192} value={width} onChange={(e) => setWidth(Number(e.target.value) || 1024)} />
                    </label>
                    <label className="art-field">
                        <span>高度（像素）</span>
                        <input type="number" min={64} max={8192} value={height} onChange={(e) => setHeight(Number(e.target.value) || 1024)} />
                    </label>
                </div>
                <div className="art-preset-chips">
                    {ARTBOARD_QUICK_PRESETS.map((preset) => (
                        <button
                            key={preset.label}
                            type="button"
                            className={`art-chip-btn ${width === preset.width && height === preset.height ? "is-active" : ""}`}
                            onClick={() => {
                                setWidth(preset.width);
                                setHeight(preset.height);
                            }}
                        >
                            {preset.label}
                        </button>
                    ))}
                </div>
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    取消
                </button>
                <button
                    type="button"
                    className="art-btn-primary"
                    onClick={() => {
                        onConfirm(Math.max(64, width), Math.max(64, height));
                        onClose();
                    }}
                >
                    添加画板
                </button>
            </div>
        </div>
    );
}

function WebLinkModal({ onClose, onConfirm, onClipImage }: { onClose: () => void; onConfirm: (url: string, title: string, selectForRound: boolean) => void; onClipImage: ArtModalsProps["onClipImage"] }) {
    const [url, setUrl] = useState("");
    const [clippedPage, setClippedPage] = useState<ClippedWebpageResult | null>(null);
    const [reading, setReading] = useState(false);
    const [error, setError] = useState("");

    const handleRead = async () => {
        const clean = url.trim();
        if (!clean || reading) return;
        setReading(true);
        setError("");
        try {
            const normalized = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
            const parsed = new URL(normalized);
            if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("仅支持 HTTP 或 HTTPS 网页地址");
            setUrl(normalized);
            setClippedPage(await clipWebpage(normalized));
        } catch (cause) {
            setClippedPage(null);
            setError(cause instanceof Error ? cause.message : "网页剪藏未完成，请检查链接后重试。");
        } finally {
            setReading(false);
        }
    };

    return (
        <div className="art-modal art-modal-sm" role="dialog" aria-modal="true" aria-label="网页参考">
            <div className="art-modal-header">
                <h3>网页参考</h3>
                <button type="button" className="art-icon-close" onClick={onClose} aria-label="关闭">
                    <X size={16} />
                </button>
            </div>
            <div className="art-modal-body">
                <label className="art-field">
                    <span>公开网页地址</span>
                    <input
                        type="url"
                        value={url}
                        placeholder="https://..."
                        onChange={(e) => setUrl(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") handleRead();
                        }}
                    />
                </label>
                <button type="button" className="art-btn-secondary art-btn-block" onClick={handleRead} disabled={!url.trim() || reading}>
                    <Globe size={14} />
                    {reading ? "读取中..." : "读取网页"}
                </button>
                {error ? (
                    <p className="art-err-text" role="alert">
                        {error}
                    </p>
                ) : null}
                {clippedPage ? (
                    <div className="art-clip-result">
                        {clippedPage.proxyCoverUrl ? <img src={clippedPage.proxyCoverUrl} alt={clippedPage.title || "网页封面"} /> : null}
                        <div className="art-parsed-card">
                            {clippedPage.favicon ? <img className="art-clip-favicon" src={clippedPage.favicon} alt="" /> : <ExternalLink size={14} />}
                            <div>
                                <strong>{clippedPage.title || clippedPage.siteName || clippedPage.url}</strong>
                                <span>{clippedPage.description || "已提取网页参考，可选入当前创作轮次"}</span>
                            </div>
                        </div>
                        {clippedPage.images.length ? (
                            <div className="art-clip-image-grid">
                                {clippedPage.images.slice(0, 8).map((img) => (
                                    <div key={img.url} className="art-clip-thumb-card">
                                        <img src={img.proxyUrl || img.url} alt={img.alt || clippedPage.title} loading="lazy" />
                                        <div className="art-row-btns">
                                            <button type="button" className="art-tiny-btn" onClick={() => onClipImage(img.proxyUrl || img.url, img.alt || clippedPage.title || "网页图片", false)}>
                                                参考
                                            </button>
                                            <button
                                                type="button"
                                                className="art-tiny-btn"
                                                onClick={() => {
                                                    onClipImage(img.proxyUrl || img.url, img.alt || clippedPage.title || "网页图片", true);
                                                    onClose();
                                                }}
                                            >
                                                插画布
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : null}
                    </div>
                ) : null}
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    关闭
                </button>
                <button
                    type="button"
                    className="art-btn-primary"
                    disabled={!url.trim()}
                    onClick={() => {
                        const normalized = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
                        onConfirm(normalized, clippedPage?.title || clippedPage?.siteName || normalized, true);
                        onClose();
                    }}
                >
                    选入本轮
                </button>
            </div>
        </div>
    );
}

function FontLibraryModal({ onClose, fonts, onImportFont, onToggleRemove }: { onClose: () => void; fonts: ArtCustomFont[]; onImportFont: (file: File) => Promise<void>; onToggleRemove: (id: string) => void }) {
    const [showRemoved, setShowRemoved] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const visibleFonts = fonts.filter((f) => (showRemoved ? true : !f.removed));

    return (
        <div className="art-modal art-modal-sm" role="dialog" aria-modal="true" aria-label="字体库">
            <div className="art-modal-header">
                <div className="art-modal-title-row">
                    <h3>字体库</h3>
                    <HelpCircle size={14} className="art-help-icon" />
                </div>
                <button type="button" className="art-btn-primary" onClick={() => inputRef.current?.click()}>
                    导入字体
                </button>
                <input
                    ref={inputRef}
                    type="file"
                    accept=".ttf,.otf,.woff,.woff2"
                    hidden
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void onImportFont(file);
                        e.target.value = "";
                    }}
                />
            </div>
            <div className="art-modal-body">
                <label className="art-checkbox-row">
                    <input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} />
                    <span>显示已移除字体</span>
                </label>
                {visibleFonts.length ? (
                    <div className="art-list-stack">
                        {visibleFonts.map((font) => (
                            <div key={font.id} className="art-list-row">
                                <div>
                                    <strong style={{ fontFamily: font.family }}>{font.family}</strong>
                                    <small>{font.fileName}</small>
                                </div>
                                <button type="button" className="art-btn-ghost art-btn-xs" onClick={() => onToggleRemove(font.id)}>
                                    {font.removed ? "恢复" : "移除"}
                                </button>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="art-muted-copy">导入一份字体（.ttf / .otf / .woff2），开始在文字图层中使用。</p>
                )}
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    关闭
                </button>
            </div>
        </div>
    );
}

function ObjectVersionsModal({
    onClose,
    targetName,
    versions,
    onSave,
    onRestore,
    onDelete,
}: {
    onClose: () => void;
    targetName: string;
    versions: ArtObjectVersion[];
    onSave: () => void;
    onRestore: (version: ArtObjectVersion) => void;
    onDelete: (id: string) => void;
}) {
    return (
        <div className="art-modal art-modal-sm" role="dialog" aria-modal="true" aria-label="对象版本">
            <div className="art-modal-header">
                <div className="art-modal-title-row">
                    <h3>对象版本</h3>
                    <HelpCircle size={14} className="art-help-icon" />
                </div>
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    关闭
                </button>
            </div>
            <div className="art-modal-body">
                <div className="art-version-top">
                    <span>{targetName}</span>
                    <button type="button" className="art-btn-primary" onClick={onSave}>
                        保存所选对象版本
                    </button>
                </div>
                {versions.length ? (
                    <div className="art-list-stack">
                        {versions.map((ver, idx) => (
                            <div key={ver.id} className="art-list-row">
                                <div>
                                    <strong>
                                        版本 #{versions.length - idx} · {ver.targetName}
                                    </strong>
                                    <small>
                                        {new Date(ver.createdAt).toLocaleTimeString()} · {ver.snapshot.elements.length} 个对象
                                    </small>
                                </div>
                                <div className="art-row-btns">
                                    <button type="button" className="art-btn-secondary art-btn-xs" onClick={() => onRestore(ver)}>
                                        <RotateCcw size={12} />
                                        恢复
                                    </button>
                                    <button type="button" className="art-btn-ghost art-btn-xs" onClick={() => onDelete(ver.id)}>
                                        <Trash2 size={12} />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="art-muted-copy">还没有保存的对象版本。</p>
                )}
            </div>
        </div>
    );
}

function MockupModal({
    onClose,
    pages,
    activePage,
    activeTitle,
    onCreate,
    onRunAiMockup,
}: {
    onClose: () => void;
    pages: DesignPage[];
    activePage: DesignPage | null;
    activeTitle: string;
    onCreate: (dataUrl: string, width: number, height: number) => void;
    onRunAiMockup?: (baseDataUrl: string, designDataUrl: string, surfaceWarp?: "flat" | "cylinder" | "fabric") => Promise<void> | void;
}) {
    const canvasImages = (activePage?.elements || []).filter((e): e is Extract<DesignPage["elements"][number], { kind: "image" }> => e.kind === "image");
    const [baseSourceKey, setBaseSourceKey] = useState<string>(canvasImages.length >= 2 ? `el:${canvasImages[0]!.id}` : "preset:preset-tote");
    const [designSourceKey, setDesignSourceKey] = useState<string>(canvasImages[1]?.id ? `el:${canvasImages[1]!.id}` : canvasImages[0]?.id ? `el:${canvasImages[0]!.id}` : "upload");
    const [blendMode, setBlendMode] = useState<"multiply" | "normal" | "overlay" | "soft-light">("multiply");
    const [opacity, setOpacity] = useState(0.92);
    const [borderRadiusPct, setBorderRadiusPct] = useState(2);
    const [surfaceWarp, setSurfaceWarp] = useState<"flat" | "cylinder" | "fabric">("fabric");
    const [customBaseUrl, setCustomBaseUrl] = useState("");
    const [customDesignUrl, setCustomDesignUrl] = useState("");
    const [planeRect, setPlaneRect] = useState({ x: 0.32, y: 0.37, w: 0.36, h: 0.34 });
    const [busyAi, setBusyAi] = useState(false);
    const [modalError, setModalError] = useState("");
    const previewWrapRef = useRef<HTMLDivElement>(null);
    const dragPlaneRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
    const baseFileRef = useRef<HTMLInputElement>(null);
    const designFileRef = useRef<HTMLInputElement>(null);

    // Sync automatically if an uploaded image arrives from homepage handoff after modal mounts
    useEffect(() => {
        if (canvasImages.length > 0 && designSourceKey === "upload" && !customDesignUrl) {
            setDesignSourceKey(`el:${canvasImages[0]!.id}`);
        }
    }, [canvasImages, customDesignUrl, designSourceKey]);

    const applyCarrierSelection = (key: string) => {
        setBaseSourceKey(key);
        const preset = BUILTIN_MOCKUP_PRESETS.find((p) => `preset:${p.id}` === key);
        if (preset) {
            setPlaneRect({ ...preset.planeRect });
            setBorderRadiusPct(preset.borderRadiusPct);
            setSurfaceWarp(preset.surfaceWarp);
        }
    };

    const resolveSelectedMedia = (key: string, uploadedUrl: string): { src: string; assetId?: string } | null => {
        if (key === "upload") return uploadedUrl ? { src: uploadedUrl } : null;
        if (key.startsWith("preset:")) {
            const presetId = key.slice("preset:".length);
            const dataUrl = renderBuiltInMockupCarrierDataUrl(presetId, 1024);
            return dataUrl ? { src: dataUrl } : null;
        }
        if (key.startsWith("el:")) {
            const el = canvasImages.find((c) => `el:${c.id}` === key);
            return el ? { src: resolveResourceUrl(el.src, el.src), assetId: el.assetId } : null;
        }
        return null;
    };

    const resolvedBase = resolveSelectedMedia(baseSourceKey, customBaseUrl);
    const resolvedDesign = resolveSelectedMedia(designSourceKey, customDesignUrl);

    const buildRealComposite = async () => {
        const [baseImg, designImg] = await Promise.all([
            resolvedBase ? loadArtImageElement(resolvedBase.src, resolvedBase.assetId).catch(() => null) : Promise.resolve(null),
            resolvedDesign ? loadArtImageElement(resolvedDesign.src, resolvedDesign.assetId).catch(() => null) : Promise.resolve(null),
        ]);
        return renderRealMockupComposite({
            baseImg,
            designImg,
            title: pages[0]?.name || activeTitle,
            rect: planeRect,
            blendMode: blendMode === "normal" ? "source-over" : blendMode,
            opacity,
            borderRadiusPct,
            surfaceWarp,
            outSize: 1024,
        });
    };

    return (
        <div className="art-modal art-modal-md" role="dialog" aria-modal="true" aria-label="实物效果样机合成">
            <div className="art-modal-header">
                <h3>实物效果 / 样机合成</h3>
                <HelpCircle size={14} className="art-help-icon" />
            </div>
            <div className="art-modal-body">
                <div className="art-modal-grid-2">
                    <label className="art-field">
                        <span>载体底图（内置样机 / 画布图片）</span>
                        <select value={baseSourceKey} onChange={(e) => applyCarrierSelection(e.target.value)}>
                            {BUILTIN_MOCKUP_PRESETS.map((p) => (
                                <option key={p.id} value={`preset:${p.id}`}>
                                    内置载体：{p.label}
                                </option>
                            ))}
                            {canvasImages.map((img, i) => (
                                <option key={img.id} value={`el:${img.id}`}>
                                    画布图片 {i + 1}：{img.name || `${Math.round(img.width)}×${Math.round(img.height)}`}
                                </option>
                            ))}
                            <option value="upload">上传自定义载体底图</option>
                        </select>
                    </label>
                    <label className="art-field">
                        <span>贴图设计稿（Logo / 海报 / 图案）</span>
                        <select value={designSourceKey} onChange={(e) => setDesignSourceKey(e.target.value)}>
                            {canvasImages.map((img, i) => (
                                <option key={img.id} value={`el:${img.id}`}>
                                    画布图片 {i + 1}：{img.name || `${Math.round(img.width)}×${Math.round(img.height)}`}
                                </option>
                            ))}
                            <option value="upload">上传新设计图</option>
                        </select>
                    </label>
                </div>

                <div className="art-modal-grid-2" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
                    <label className="art-field">
                        <span>光影混合模式</span>
                        <select value={blendMode} onChange={(e) => setBlendMode(e.target.value as typeof blendMode)}>
                            <option value="multiply">正片叠底（保留明暗）</option>
                            <option value="normal">正常不透明贴合</option>
                            <option value="overlay">叠加融合</option>
                            <option value="soft-light">柔光质感</option>
                        </select>
                    </label>
                    <label className="art-field">
                        <span>透明度 ({Math.round(opacity * 100)}%)</span>
                        <input type="range" min={20} max={100} value={Math.round(opacity * 100)} onChange={(e) => setOpacity(Number(e.target.value) / 100)} />
                    </label>
                    <label className="art-field">
                        <span>贴图缩放 ({Math.round(planeRect.w * 100)}%)</span>
                        <input
                            type="range"
                            min={18}
                            max={90}
                            value={Math.round(planeRect.w * 100)}
                            onChange={(e) => {
                                const w = Number(e.target.value) / 100;
                                setPlaneRect((r) => ({ ...r, w, h: w, x: Math.max(0.05, (1 - w) / 2), y: Math.max(0.05, (1 - w) / 2) }));
                            }}
                        />
                    </label>
                </div>

                <div className="art-row-btns">
                    <button type="button" className="art-btn-secondary" onClick={() => baseFileRef.current?.click()}>
                        导入载体底图
                    </button>
                    <button type="button" className="art-btn-secondary" onClick={() => designFileRef.current?.click()}>
                        导入设计贴图
                    </button>
                    <button
                        type="button"
                        className="art-btn-secondary"
                        onClick={() => setPlaneRect({ x: 0.28, y: 0.26, w: 0.44, h: 0.44 })}
                    >
                        居中贴合
                    </button>
                        <button
                            type="button"
                            className="art-btn-secondary"
                            onClick={() => setSurfaceWarp((w) => (w === "flat" ? "fabric" : w === "fabric" ? "cylinder" : "flat"))}
                        >
                            曲面形变：{surfaceWarp === "cylinder" ? "圆柱弧面" : surfaceWarp === "fabric" ? "织物褶皱" : "平面"}
                        </button>
                        <button
                            type="button"
                            className="art-btn-secondary"
                            onClick={() => setBorderRadiusPct((v) => (v === 0 ? 4 : v === 4 ? 16 : 0))}
                        >
                            圆角：{borderRadiusPct}%
                        </button>
                    <input
                        ref={baseFileRef}
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                                const reader = new FileReader();
                                reader.onload = () => {
                                    setCustomBaseUrl(String(reader.result || ""));
                                    setBaseSourceKey("upload");
                                };
                                reader.readAsDataURL(file);
                            }
                            e.target.value = "";
                        }}
                    />
                    <input
                        ref={designFileRef}
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                                const reader = new FileReader();
                                reader.onload = () => {
                                    setCustomDesignUrl(String(reader.result || ""));
                                    setDesignSourceKey("upload");
                                };
                                reader.readAsDataURL(file);
                            }
                            e.target.value = "";
                        }}
                    />
                </div>

                <div
                    ref={previewWrapRef}
                    className="art-mockup-preview"
                    style={{ position: "relative", minHeight: 240, background: "#141418", borderRadius: 12, overflow: "hidden" }}
                    onPointerMove={(e) => {
                        const drag = dragPlaneRef.current;
                        const box = previewWrapRef.current?.getBoundingClientRect();
                        if (!drag || !box || box.width <= 0 || box.height <= 0) return;
                        const dx = (e.clientX - drag.startX) / box.width;
                        const dy = (e.clientY - drag.startY) / box.height;
                        setPlaneRect((r) => ({
                            ...r,
                            x: Math.max(0, Math.min(1 - r.w, drag.origX + dx)),
                            y: Math.max(0, Math.min(1 - r.h, drag.origY + dy)),
                        }));
                    }}
                    onPointerUp={() => {
                        dragPlaneRef.current = null;
                    }}
                >
                    {resolvedBase?.src ? <img src={resolvedBase.src} alt="样机底图" style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} draggable={false} /> : null}
                    <div
                        className="art-mockup-plane"
                        title="按住拖拽调整贴图位置"
                        style={{
                            left: `${planeRect.x * 100}%`,
                            top: `${planeRect.y * 100}%`,
                            width: `${planeRect.w * 100}%`,
                            height: `${planeRect.h * 100}%`,
                            borderRadius: `${borderRadiusPct}%`,
                            overflow: "hidden",
                            mixBlendMode: blendMode,
                            opacity,
                            cursor: "move",
                        }}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            previewWrapRef.current?.setPointerCapture?.(e.pointerId);
                            dragPlaneRef.current = { startX: e.clientX, startY: e.clientY, origX: planeRect.x, origY: planeRect.y };
                        }}
                    >
                        {resolvedDesign?.src ? (
                            <img src={resolvedDesign.src} alt="贴图设计稿" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} draggable={false} />
                        ) : (
                            <span>贴图区 · 请选择或导入设计图</span>
                        )}
                    </div>
                </div>
                {modalError ? <p style={{ margin: "8px 0 0", fontSize: 12, color: "#f87171" }}>{modalError}</p> : null}
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    取消
                </button>
                {onRunAiMockup && resolvedBase?.src && resolvedDesign?.src ? (
                    <button
                        type="button"
                        className="art-btn-secondary"
                        disabled={busyAi}
                        onClick={async () => {
                            setBusyAi(true);
                            setModalError("");
                            try {
                                await onRunAiMockup(resolvedBase.src, resolvedDesign.src, surfaceWarp);
                                onClose();
                            } catch (cause) {
                                setModalError(cause instanceof Error ? cause.message : "AI 曲面贴合未成功");
                            } finally {
                                setBusyAi(false);
                            }
                        }}
                    >
                        <Sparkles size={13} />
                        <span>{busyAi ? "AI 曲面融光中..." : "AI 曲面光影贴合"}</span>
                    </button>
                ) : null}
                <button
                    type="button"
                    className="art-btn-primary"
                    onClick={async () => {
                        const out = await buildRealComposite();
                        if (out.dataUrl) onCreate(out.dataUrl, out.width, out.height);
                    }}
                >
                    生成合成样机
                </button>
            </div>
        </div>
    );
}

function WebLayoutModal({ onClose, targetName, value, onSave }: { onClose: () => void; targetName: string; value: ArtWebLayoutConfig; onSave: (config: ArtWebLayoutConfig) => void }) {
    const [draft, setDraft] = useState<ArtWebLayoutConfig>(value);
    return (
        <div className="art-modal art-modal-sm" role="dialog" aria-modal="true" aria-label="网页布局">
            <div className="art-modal-header">
                <h3>网页布局</h3>
                <HelpCircle size={14} className="art-help-icon" />
            </div>
            <div className="art-modal-body">
                <p className="art-muted-copy">{targetName}</p>
                <label className="art-field">
                    <span>布局</span>
                    <select value={draft.layoutMode} onChange={(e) => setDraft({ ...draft, layoutMode: e.target.value as "fixed" | "responsive" })}>
                        <option value="fixed">固定像素</option>
                        <option value="responsive">响应式自适应</option>
                    </select>
                </label>
                <label className="art-field">
                    <span>页面标题</span>
                    <input value={draft.pageTitle} onChange={(e) => setDraft({ ...draft, pageTitle: e.target.value })} placeholder="输入导出网页标题" />
                </label>
                <label className="art-field">
                    <span>页面语言</span>
                    <input value={draft.pageLang} onChange={(e) => setDraft({ ...draft, pageLang: e.target.value })} />
                </label>
                <div className="art-row-between">
                    <span className="art-label-sm">链接</span>
                    <button
                        type="button"
                        className="art-btn-secondary art-btn-xs"
                        onClick={() =>
                            setDraft({
                                ...draft,
                                links: [...draft.links, { id: `link_${Date.now()}`, label: "链接按钮", href: "https://" }],
                            })
                        }
                    >
                        添加链接
                    </button>
                </div>
                {draft.links.map((link) => (
                    <div key={link.id} className="art-modal-grid-2">
                        <input
                            className="art-input-sm"
                            value={link.label}
                            placeholder="名称"
                            onChange={(e) =>
                                setDraft({
                                    ...draft,
                                    links: draft.links.map((item) => (item.id === link.id ? { ...item, label: e.target.value } : item)),
                                })
                            }
                        />
                        <input
                            className="art-input-sm"
                            value={link.href}
                            placeholder="https://..."
                            onChange={(e) =>
                                setDraft({
                                    ...draft,
                                    links: draft.links.map((item) => (item.id === link.id ? { ...item, href: e.target.value } : item)),
                                })
                            }
                        />
                    </div>
                ))}
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-ghost" onClick={() => setDraft({ layoutMode: "fixed", pageTitle: "", pageLang: "zh-CN", links: [] })}>
                    恢复默认
                </button>
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    取消
                </button>
                <button type="button" className="art-btn-primary" onClick={() => onSave(draft)}>
                    应用
                </button>
            </div>
        </div>
    );
}

function SpeakerNotesModal({ onClose, targetName, value, onSave }: { onClose: () => void; targetName: string; value: string; onSave: (note: string) => void }) {
    const [note, setNote] = useState(value);
    return (
        <div className="art-modal art-modal-sm" role="dialog" aria-modal="true" aria-label="讲者备注">
            <div className="art-modal-header">
                <h3>讲者备注</h3>
                <HelpCircle size={14} className="art-help-icon" />
            </div>
            <div className="art-modal-body">
                <p className="art-muted-copy">{targetName}</p>
                <label className="art-field">
                    <span>备注内容</span>
                    <textarea rows={5} value={note} onChange={(e) => setNote(e.target.value)} placeholder="输入本页画板的演讲提词或设计说明..." />
                </label>
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    取消
                </button>
                <button type="button" className="art-btn-primary" onClick={() => onSave(note)}>
                    应用备注
                </button>
            </div>
        </div>
    );
}

function Studio3DModal({ onClose, onRenderToCanvas, onDelegateAgent }: { onClose: () => void; onRenderToCanvas: (dataUrl: string) => void; onDelegateAgent: (prompt: string) => void }) {
    const [tab, setTab] = useState<"parametric" | "agent">("parametric");
    const [prompt, setPrompt] = useState("");
    const [sceneName, setSceneName] = useState("影策 Art 3D");
    const [primitiveToAdd, setPrimitiveToAdd] = useState<PrimitiveKind>("box");
    const [objects, setObjects] = useState<Scene3DObject[]>([
        {
            id: "obj_1",
            name: "box",
            kind: "box",
            pos: [0, 0, 0],
            rot: [0.45, 0.65, 0],
            scale: [1, 1, 1],
            size: [1, 1, 1],
            color: "#6366f1",
            metalness: 0.35,
        },
    ]);
    const [activeObjId, setActiveObjId] = useState("obj_1");
    const [orbit, setOrbit] = useState({ yaw: 0.6, pitch: 0.4 });
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const dragOrbitRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
    const activeObj = objects.find((o) => o.id === activeObjId) ?? objects[0];

    const updateObj = (patch: Partial<Scene3DObject>) => {
        if (!activeObj) return;
        setObjects((prev) => prev.map((o) => (o.id === activeObj.id ? { ...o, ...patch } : o)));
    };

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = "#222226";
        ctx.fillRect(0, 0, w, h);

        // Floor perspective grid
        ctx.strokeStyle = "rgba(255,255,255,0.08)";
        ctx.lineWidth = 1;
        const project = (x: number, y: number, z: number): [number, number, number] => {
            const cy = Math.cos(orbit.yaw);
            const sy = Math.sin(orbit.yaw);
            const cp = Math.cos(orbit.pitch);
            const sp = Math.sin(orbit.pitch);
            const x1 = x * cy - z * sy;
            const z1 = x * sy + z * cy;
            const y2 = y * cp - z1 * sp;
            const z2 = y * sp + z1 * cp + 5;
            const f = 320 / Math.max(1.2, z2);
            return [w / 2 + x1 * f, h / 2 - y2 * f, z2];
        };

        for (let i = -4; i <= 4; i++) {
            const [ax, ay] = project(i * 0.6, -0.9, -2.4);
            const [bx, by] = project(i * 0.6, -0.9, 2.4);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.stroke();
            const [cx, cy] = project(-2.4, -0.9, i * 0.6);
            const [dx, dy] = project(2.4, -0.9, i * 0.6);
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(dx, dy);
            ctx.stroke();
        }

        // Draw each 3D object
        for (const obj of objects) {
            const [px, py, pz] = obj.pos;
            const sx = obj.size[0] * obj.scale[0] * 0.65;
            const sy = obj.size[1] * obj.scale[1] * 0.65;
            const sz = obj.size[2] * obj.scale[2] * 0.65;

            if (obj.kind === "sphere") {
                const [cx, cy, depth] = project(px, py, pz);
                const r = Math.max(24, (Math.max(sx, sy) * 180) / Math.max(1.5, depth));
                const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r);
                g.addColorStop(0, "#ffffff");
                g.addColorStop(0.3, obj.color);
                g.addColorStop(1, "#09090b");
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.fill();
            } else {
                const verts: Array<[number, number, number]> = [
                    [-sx, -sy, -sz],
                    [sx, -sy, -sz],
                    [sx, sy, -sz],
                    [-sx, sy, -sz],
                    [-sx, -sy, sz],
                    [sx, -sy, sz],
                    [sx, sy, sz],
                    [-sx, sy, sz],
                ].map(([vx, vy, vz]) => {
                    const rx = obj.rot[0];
                    const ry = obj.rot[1];
                    const x1 = vx * Math.cos(ry) - vz * Math.sin(ry);
                    const z1 = vx * Math.sin(ry) + vz * Math.cos(ry);
                    const y2 = vy * Math.cos(rx) - z1 * Math.sin(rx);
                    const z2 = vy * Math.sin(rx) + z1 * Math.cos(rx);
                    return project(x1 + px, y2 + py, z2 + pz);
                });
                const faces: Array<{ idx: [number, number, number, number]; shade: number }> = [
                    { idx: [0, 1, 2, 3], shade: 0.72 },
                    { idx: [4, 5, 6, 7], shade: 1.0 },
                    { idx: [0, 1, 5, 4], shade: 0.55 },
                    { idx: [2, 3, 7, 6], shade: 1.15 },
                    { idx: [1, 2, 6, 5], shade: 0.85 },
                    { idx: [0, 3, 7, 4], shade: 0.65 },
                ];
                faces
                    .sort((a, b) => {
                        const za = a.idx.reduce((s, i) => s + verts[i][2], 0);
                        const zb = b.idx.reduce((s, i) => s + verts[i][2], 0);
                        return zb - za;
                    })
                    .forEach((face) => {
                        ctx.beginPath();
                        face.idx.forEach((vi, k) => {
                            const [vx, vy] = verts[vi];
                            if (k === 0) ctx.moveTo(vx, vy);
                            else ctx.lineTo(vx, vy);
                        });
                        ctx.closePath();
                        ctx.fillStyle = obj.color;
                        ctx.globalAlpha = Math.min(1, 0.5 + face.shade * 0.45);
                        ctx.fill();
                        ctx.globalAlpha = 1;
                        ctx.strokeStyle = obj.id === activeObj?.id ? "rgba(255,255,255,0.45)" : "rgba(255,255,255,0.18)";
                        ctx.lineWidth = 1.2;
                        ctx.stroke();
                    });
            }
        }
    }, [objects, orbit, activeObj?.id]);

    return (
        <div className="art-modal art-modal-3d" role="dialog" aria-modal="true" aria-label="3D 工作室">
            <div className="art-modal-header">
                <div className="art-modal-title-row">
                    <Box size={16} />
                    <h3>3D 工作室</h3>
                </div>
                <button type="button" className="art-icon-close" onClick={onClose} aria-label="关闭">
                    <X size={16} />
                </button>
            </div>
            <div className="art-modal-body art-3d-body">
                <label className="art-field">
                    <span>描述模型</span>
                    <textarea rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="例如：金色香水瓶、红色机器人、蓝色椅子" />
                </label>
                <div className="art-3d-tabs">
                    <button type="button" className={`art-chip-btn ${tab === "parametric" ? "is-active" : ""}`} onClick={() => setTab("parametric")}>
                        参数建模
                    </button>
                    <button type="button" className={`art-chip-btn ${tab === "agent" ? "is-active" : ""}`} onClick={() => setTab("agent")}>
                        交给 Agent 创作
                    </button>
                </div>
                <div className="art-3d-workspace">
                    <div className="art-3d-viewport">
                        <canvas
                            ref={canvasRef}
                            width={640}
                            height={440}
                            onPointerDown={(e) => {
                                dragOrbitRef.current = { x: e.clientX, y: e.clientY, yaw: orbit.yaw, pitch: orbit.pitch };
                                e.currentTarget.setPointerCapture(e.pointerId);
                            }}
                            onPointerMove={(e) => {
                                if (!dragOrbitRef.current) return;
                                setOrbit({
                                    yaw: dragOrbitRef.current.yaw + (e.clientX - dragOrbitRef.current.x) * 0.01,
                                    pitch: Math.max(-1.2, Math.min(1.2, dragOrbitRef.current.pitch + (e.clientY - dragOrbitRef.current.y) * 0.01)),
                                });
                            }}
                            onPointerUp={() => {
                                dragOrbitRef.current = null;
                            }}
                        />
                        <span className="art-3d-hint">拖拽旋转视角</span>
                    </div>
                    <div className="art-3d-inspector">
                        <label className="art-field">
                            <span>名称</span>
                            <input value={sceneName} onChange={(e) => setSceneName(e.target.value)} />
                        </label>
                        <div className="art-row-btns">
                            <select className="art-select-grow" value={primitiveToAdd} onChange={(e) => setPrimitiveToAdd(e.target.value as PrimitiveKind)}>
                                <option value="box">立方体</option>
                                <option value="sphere">球体</option>
                                <option value="cylinder">圆柱体</option>
                                <option value="cone">圆锥体</option>
                                <option value="torus">圆环</option>
                            </select>
                            <button
                                type="button"
                                className="art-btn-secondary"
                                onClick={() => {
                                    const id = `obj_${Date.now()}`;
                                    setObjects((prev) => [
                                        ...prev,
                                        {
                                            id,
                                            name: `${primitiveToAdd}_${prev.length + 1}`,
                                            kind: primitiveToAdd,
                                            pos: [(prev.length % 3) * 0.6 - 0.3, 0, 0],
                                            rot: [0.3, 0.5, 0],
                                            scale: [1, 1, 1],
                                            size: [1, 1, 1],
                                            color: "#3b82f6",
                                            metalness: 0.4,
                                        },
                                    ]);
                                    setActiveObjId(id);
                                }}
                            >
                                添加
                            </button>
                        </div>
                        <label className="art-field">
                            <span>场景对象</span>
                            <select value={activeObj?.id || ""} onChange={(e) => setActiveObjId(e.target.value)}>
                                {objects.map((o) => (
                                    <option key={o.id} value={o.id}>
                                        {o.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {activeObj ? (
                            <>
                                <div className="art-3d-group">
                                    <span>位置</span>
                                    <div className="art-modal-grid-3">
                                        {(["X", "Y", "Z"] as const).map((axis, idx) => (
                                            <label key={axis} className="art-field-mini">
                                                <span>{axis}</span>
                                                <input
                                                    type="number"
                                                    step="0.2"
                                                    value={activeObj.pos[idx]}
                                                    onChange={(e) => {
                                                        const next: [number, number, number] = [...activeObj.pos];
                                                        next[idx] = Number(e.target.value) || 0;
                                                        updateObj({ pos: next });
                                                    }}
                                                />
                                            </label>
                                        ))}
                                    </div>
                                </div>
                                <div className="art-3d-group">
                                    <span>旋转（弧度）</span>
                                    <div className="art-modal-grid-3">
                                        {(["X", "Y", "Z"] as const).map((axis, idx) => (
                                            <label key={axis} className="art-field-mini">
                                                <span>{axis}</span>
                                                <input
                                                    type="number"
                                                    step="0.1"
                                                    value={activeObj.rot[idx]}
                                                    onChange={(e) => {
                                                        const next: [number, number, number] = [...activeObj.rot];
                                                        next[idx] = Number(e.target.value) || 0;
                                                        updateObj({ rot: next });
                                                    }}
                                                />
                                            </label>
                                        ))}
                                    </div>
                                </div>
                                <div className="art-3d-group">
                                    <span>缩放</span>
                                    <div className="art-modal-grid-3">
                                        {(["X", "Y", "Z"] as const).map((axis, idx) => (
                                            <label key={axis} className="art-field-mini">
                                                <span>{axis}</span>
                                                <input
                                                    type="number"
                                                    step="0.1"
                                                    value={activeObj.scale[idx]}
                                                    onChange={(e) => {
                                                        const next: [number, number, number] = [...activeObj.scale];
                                                        next[idx] = Math.max(0.1, Number(e.target.value) || 1);
                                                        updateObj({ scale: next });
                                                    }}
                                                />
                                            </label>
                                        ))}
                                    </div>
                                </div>
                                <div className="art-modal-grid-2">
                                    <label className="art-field-mini">
                                        <span>颜色</span>
                                        <input type="color" value={activeObj.color} onChange={(e) => updateObj({ color: e.target.value })} />
                                    </label>
                                    <label className="art-field-mini">
                                        <span>金属度</span>
                                        <input type="range" min={0} max={1} step={0.05} value={activeObj.metalness} onChange={(e) => updateObj({ metalness: Number(e.target.value) })} />
                                    </label>
                                </div>
                            </>
                        ) : null}
                    </div>
                </div>
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    关闭
                </button>
                {tab === "agent" ? (
                    <button type="button" className="art-btn-primary" onClick={() => onDelegateAgent(`请以 3D 工作室渲染风格构思并生成「${prompt.trim() || sceneName}」的视觉方案与材质光线指导。`)}>
                        <Sparkles size={14} />
                        发送给小影创作
                    </button>
                ) : (
                    <button
                        type="button"
                        className="art-btn-primary"
                        onClick={() => {
                            const url = canvasRef.current?.toDataURL("image/png");
                            if (url) onRenderToCanvas(url);
                        }}
                    >
                        渲染并插入画布
                    </button>
                )}
            </div>
        </div>
    );
}

function CommentsModal({ onClose, comments, onAdd, onDelete }: { onClose: () => void; comments: ArtComment[]; onAdd: (text: string) => void; onDelete: (id: string) => void }) {
    const [draft, setDraft] = useState("");
    return (
        <div className="art-modal art-modal-sm" role="dialog" aria-modal="true" aria-label="协作评论">
            <div className="art-modal-header">
                <div className="art-modal-title-row">
                    <MessageSquare size={15} />
                    <h3>协作评论</h3>
                </div>
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    关闭
                </button>
            </div>
            <div className="art-modal-body">
                <div className="art-row-btns">
                    <input
                        className="art-input-sm art-select-grow"
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder="添加工程评审意见或画布标注..."
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && draft.trim()) {
                                onAdd(draft.trim());
                                setDraft("");
                            }
                        }}
                    />
                    <button
                        type="button"
                        className="art-btn-primary"
                        disabled={!draft.trim()}
                        onClick={() => {
                            onAdd(draft.trim());
                            setDraft("");
                        }}
                    >
                        发布
                    </button>
                </div>
                {comments.length ? (
                    <div className="art-list-stack">
                        {comments.map((c) => (
                            <div key={c.id} className="art-list-row">
                                <div>
                                    <strong>{c.text}</strong>
                                    <small>
                                        坐标 ({Math.round(c.x)}, {Math.round(c.y)}) · {new Date(c.createdAt).toLocaleString()}
                                    </small>
                                </div>
                                <button type="button" className="art-btn-ghost art-btn-xs" onClick={() => onDelete(c.id)}>
                                    <Trash2 size={12} />
                                </button>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="art-muted-copy">暂无画布评论；点击底部「评论」工具也可在画板任意位置打点标注。</p>
                )}
            </div>
        </div>
    );
}

function ShareCloudModal({ onClose, activeTitle, documentId, onSyncCloud, onExportWorkspace }: { onClose: () => void; activeTitle: string; documentId?: string; onSyncCloud: () => Promise<void>; onExportWorkspace: () => void }) {
    const [copied, setCopied] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const shareUrl = typeof window !== "undefined" ? window.location.href : "";

    return (
        <div className="art-modal art-modal-sm" role="dialog" aria-modal="true" aria-label="云工程与分享">
            <div className="art-modal-header">
                <h3>云工程与分享</h3>
                <button type="button" className="art-icon-close" onClick={onClose} aria-label="关闭">
                    <X size={16} />
                </button>
            </div>
            <div className="art-modal-body">
                <p className="art-muted-copy">
                    当前工程：<strong>{activeTitle}</strong> {documentId ? `(ID: ${documentId})` : "（尚未保存到云端）"}
                </p>
                <div className="art-row-btns">
                    <input className="art-input-sm art-select-grow" readOnly value={shareUrl} />
                    <button
                        type="button"
                        className="art-btn-secondary"
                        onClick={() => {
                            void navigator.clipboard?.writeText(shareUrl);
                            setCopied(true);
                            window.setTimeout(() => setCopied(false), 1600);
                        }}
                    >
                        {copied ? <Check size={14} /> : <Copy size={14} />}
                        {copied ? "已复制" : "复制链接"}
                    </button>
                </div>
                <div className="art-row-btns">
                    <button
                        type="button"
                        className="art-btn-primary art-select-grow"
                        disabled={syncing}
                        onClick={async () => {
                            setSyncing(true);
                            try {
                                await onSyncCloud();
                            } finally {
                                setSyncing(false);
                            }
                        }}
                    >
                        <Upload size={14} />
                        {syncing ? "同步中..." : "立即同步到影策云端"}
                    </button>
                    <button type="button" className="art-btn-secondary" onClick={onExportWorkspace}>
                        <FileCode2 size={14} />
                        导出工程 JSON
                    </button>
                </div>
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    关闭
                </button>
            </div>
        </div>
    );
}

function FontGenModal({ onClose, onAddText, onGenerateAI }: { onClose: () => void; onAddText: (text: string, family: string, color: string, size: number) => void; onGenerateAI: (prompt: string) => void }) {
    const [text, setText] = useState("影策创意");
    const [styleDesc, setStyleDesc] = useState("液态金属质感、高光立体艺术字、纯黑背景");
    const [color, setColor] = useState("#f8fafc");
    const [size, setSize] = useState(72);

    return (
        <div className="art-modal art-modal-sm" role="dialog" aria-modal="true" aria-label="字体生成">
            <div className="art-modal-header">
                <div className="art-modal-title-row">
                    <Type size={16} />
                    <h3>字体生成</h3>
                </div>
                <button type="button" className="art-icon-close" onClick={onClose} aria-label="关闭">
                    <X size={16} />
                </button>
            </div>
            <div className="art-modal-body">
                <label className="art-field">
                    <span>文字内容</span>
                    <input value={text} onChange={(e) => setText(e.target.value)} placeholder="输入标题文字" />
                </label>
                <label className="art-field">
                    <span>艺术字风格（用于 AI 字体生图）</span>
                    <textarea rows={3} value={styleDesc} onChange={(e) => setStyleDesc(e.target.value)} />
                </label>
                <div className="art-modal-grid-2">
                    <label className="art-field">
                        <span>字号</span>
                        <input type="number" min={16} max={240} value={size} onChange={(e) => setSize(Number(e.target.value) || 64)} />
                    </label>
                    <label className="art-field">
                        <span>主色</span>
                        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
                    </label>
                </div>
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    取消
                </button>
                <button type="button" className="art-btn-secondary" disabled={!text.trim()} onClick={() => onAddText(text.trim(), "'Source Han Serif SC', serif", color, size)}>
                    插入可编辑文字
                </button>
                <button type="button" className="art-btn-primary" disabled={!text.trim()} onClick={() => onGenerateAI(`艺术字体海报设计，主体文字为“${text.trim()}”，风格要求：${styleDesc}`)}>
                    <Sparkles size={14} />
                    AI 生成艺术字
                </button>
            </div>
        </div>
    );
}

function VoicePodcastModal({ onClose, onOpenAudioStudio }: { onClose: () => void; onOpenAudioStudio: (script: string) => void }) {
    const [script, setScript] = useState("");
    return (
        <div className="art-modal art-modal-sm" role="dialog" aria-modal="true" aria-label="文本配音与播客">
            <div className="art-modal-header">
                <div className="art-modal-title-row">
                    <Mic size={16} />
                    <h3>文本配音与播客</h3>
                </div>
                <button type="button" className="art-icon-close" onClick={onClose} aria-label="关闭">
                    <X size={16} />
                </button>
            </div>
            <div className="art-modal-body">
                <label className="art-field">
                    <span>口播或旁白脚本</span>
                    <textarea rows={4} value={script} onChange={(e) => setScript(e.target.value)} placeholder="输入用于视频或演示画板的旁白脚本，将直接带入影策音频工坊..." />
                </label>
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-ghost" onClick={onClose}>
                    取消
                </button>
                <button type="button" className="art-btn-primary" onClick={() => onOpenAudioStudio(script)}>
                    前往音频工坊配音
                </button>
            </div>
        </div>
    );
}

function SkillBookModal({ onClose, skills, pinnedSkillIds, onToggle }: { onClose: () => void; skills: AddedSkillReference[]; pinnedSkillIds: string[]; onToggle: (skillId: string) => void }) {
    return (
        <div className="art-modal art-modal-md" role="dialog" aria-modal="true" aria-label="Skill Book">
            <div className="art-modal-header">
                <div className="art-modal-title-row">
                    <Sparkles size={16} />
                    <h3>Skill Book · 挂载创作技能</h3>
                </div>
                <button type="button" className="art-icon-close" onClick={onClose} aria-label="关闭">
                    <X size={16} />
                </button>
            </div>
            <div className="art-modal-body">
                {skills.length ? (
                    <div className="art-skill-grid">
                        {skills.map((skill) => {
                            const active = pinnedSkillIds.includes(skill.skillId);
                            return (
                                <button key={skill.skillId} type="button" className={`art-skill-card ${active ? "is-active" : ""}`} onClick={() => onToggle(skill.skillId)}>
                                    <div className="art-row-between">
                                        <strong>{skill.skillName}</strong>
                                        {active ? <Check size={14} /> : <Plus size={14} />}
                                    </div>
                                    <span>{skill.description || "影策创作技能"}</span>
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <p className="art-muted-copy">当前技能库暂无已添加技能；你可以直接使用「工具与设置」中的 14 种内置创作工作流。</p>
                )}
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-primary" onClick={onClose}>
                    完成 ({pinnedSkillIds.length})
                </button>
            </div>
        </div>
    );
}

function ToolbarSettingsModal({ onClose, visibility, onToggle }: { onClose: () => void; visibility: Record<string, boolean>; onToggle: (key: string) => void }) {
    const items = [
        { key: "references", label: "参考" },
        { key: "assets", label: "我的素材" },
        { key: "pinterest", label: "灵感采集 / Pinterest" },
        { key: "clipper", label: "网页剪藏" },
        { key: "files", label: "文件" },
        { key: "tasks", label: "任务" },
        { key: "layers", label: "图层" },
        { key: "properties", label: "属性" },
        { key: "tools", label: "工具与设置" },
    ];
    return (
        <div className="art-modal art-modal-sm" role="dialog" aria-modal="true" aria-label="工具栏设置">
            <div className="art-modal-header">
                <h3>工具栏设置</h3>
                <button type="button" className="art-icon-close" onClick={onClose} aria-label="关闭">
                    <X size={16} />
                </button>
            </div>
            <div className="art-modal-body">
                <div className="art-list-stack">
                    {items.map((item) => (
                        <label key={item.key} className="art-checkbox-row art-list-row">
                            <span>{item.label}</span>
                            <input type="checkbox" checked={visibility[item.key] !== false} onChange={() => onToggle(item.key)} />
                        </label>
                    ))}
                </div>
            </div>
            <div className="art-modal-footer">
                <button type="button" className="art-btn-primary" onClick={onClose}>
                    完成
                </button>
            </div>
        </div>
    );
}

export function LocalProjectsSlideOver({
    open,
    onClose,
    projects,
    activeDocumentId,
    onOpenProject,
    onRefresh,
    onDeleteProject,
}: {
    open: boolean;
    onClose: () => void;
    projects: DesignDocumentSummary[];
    activeDocumentId?: string;
    onOpenProject: (id: string) => void;
    onRefresh: () => void;
    onDeleteProject: (project: DesignDocumentSummary) => void;
}) {
    const [query, setQuery] = useState("");
    if (!open) return null;
    const filtered = projects.filter((p) => (p.title || "").toLowerCase().includes(query.toLowerCase()));
    return (
        <div className="art-slideover-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <aside className="art-slideover" aria-label="本机工程">
                <header className="art-slideover-header">
                    <h3>本机工程</h3>
                    <button type="button" className="art-icon-close" onClick={onClose} aria-label="关闭">
                        <X size={16} />
                    </button>
                </header>
                <div className="art-slideover-search">
                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索工程名称..." />
                </div>
                <div className="art-slideover-list">
                    {filtered.length ? (
                        filtered.map((project) => (
                            <div key={project.id} className={`art-slideover-item ${project.id === activeDocumentId ? "is-active" : ""}`}>
                                <button
                                    type="button"
                                    className="art-slideover-item-main"
                                    onClick={() => {
                                        onOpenProject(project.id);
                                        onClose();
                                    }}
                                >
                                    {project.coverUrl ? (
                                        <img
                                            src={project.coverUrl}
                                            alt=""
                                            style={{ width: 38, height: 38, borderRadius: 8, objectFit: "cover", flexShrink: 0, background: "rgba(255,255,255,0.06)" }}
                                        />
                                    ) : (
                                        <Layers size={15} />
                                    )}
                                    <div>
                                        <strong>{project.title || "未命名工程"}</strong>
                                        <small>{project.pageCount} 个画板</small>
                                    </div>
                                </button>
                                <button type="button" className="art-icon-close" aria-label="删除工程" onClick={() => onDeleteProject(project)}>
                                    <Trash2 size={14} />
                                </button>
                            </div>
                        ))
                    ) : (
                        <p className="art-muted-copy">暂无已保存工程。</p>
                    )}
                </div>
                <footer className="art-slideover-footer">
                    <button type="button" className="art-btn-secondary art-btn-block" onClick={onRefresh}>
                        <RefreshCw size={14} />
                        刷新
                    </button>
                </footer>
            </aside>
        </div>
    );
}
