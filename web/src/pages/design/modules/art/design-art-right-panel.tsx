import { useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Download, Eye, EyeOff, FileImage, Film, FolderClock, Image as ImageIcon, Layers, LayoutGrid, Lock, LockOpen, Map as MapIcon, Maximize2, MessageCircle, Plus, RotateCcw, Send, Sparkles, Trash2, Type, X } from "lucide-react";

import type { DesignElement, DesignPage } from "@/lib/design/contracts";
import type { DesignStore } from "@/lib/design/store";
import { resolveResourceUrl } from "@/services/api/resources";
import type { GenerationTask } from "@/services/api/task-center";
import type { ArtComment } from "./design-art-persistence";
import type { ArtCanvasGeneratorNode, ArtObjectVersion, ArtRightPanelTab } from "./design-art-types";

const BG_PRESET_SWATCHES = ["#FFFFFF", "#D4D4D8", "#9CA3AF", "#6B7280", "#3F3F46", "#1A1A1A"] as const;

function hsvToHex(h: number, s: number, v: number): string {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0;
    let g = 0;
    let b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    const toHex = (n: number) =>
        Math.round((n + m) * 255)
            .toString(16)
            .padStart(2, "0")
            .toUpperCase();
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function ArtBottomRightBar({
    stageBg,
    onStageBgChange,
    rightPanel,
    onToggleRightPanel,
    showMinimap,
    onToggleMinimap,
    zoom,
    onZoomChange,
    onFitAll,
    onAutoArrange,
    allPages,
    pageIndex,
    generatorNodes,
}: {
    stageBg: string;
    onStageBgChange: (hex: string) => void;
    rightPanel: ArtRightPanelTab;
    onToggleRightPanel: (tab: Exclude<ArtRightPanelTab, null>) => void;
    showMinimap: boolean;
    onToggleMinimap: () => void;
    zoom: number;
    onZoomChange: (nextZoom: number) => void;
    onFitAll: () => void;
    onAutoArrange?: () => void;
    allPages: DesignPage[];
    pageIndex: number;
    generatorNodes: ArtCanvasGeneratorNode[];
}) {
    const [bgPickerOpen, setBgPickerOpen] = useState(false);
    const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
    const [hue, setHue] = useState(0);
    const [sat, setSat] = useState(0);
    const [val, setVal] = useState(0.1);
    const svBoxRef = useRef<HTMLDivElement | null>(null);

    const currentHex = (stageBg || "#1A1A1A").toUpperCase();

    const pickSV = (clientX: number, clientY: number) => {
        const rect = svBoxRef.current?.getBoundingClientRect();
        if (!rect) return;
        const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
        setSat(s);
        setVal(v);
        onStageBgChange(hsvToHex(hue, s, v));
    };

    const pureHueColor = useMemo(() => hsvToHex(hue, 1, 1), [hue]);

    return (
        <div className="lovart-br-cluster" onClick={(e) => e.stopPropagation()}>
            {showMinimap ? (
                <div className="lovart-minimap-floating" aria-label="小地图">
                    <div className="lovart-minimap-head">
                        <span>小地图</span>
                        <button type="button" onClick={onToggleMinimap} aria-label="关闭小地图">
                            <X size={12} />
                        </button>
                    </div>
                    <div className="lovart-minimap-stage" onClick={onFitAll} title="点击居中显示全部">
                        {allPages[pageIndex]?.elements.map((el) => (
                            <span
                                key={el.id}
                                className="lovart-minimap-dot"
                                style={{
                                    left: `${Math.max(8, Math.min(82, 20 + (el.x / 1600) * 50))}%`,
                                    top: `${Math.max(8, Math.min(82, 20 + (el.y / 1200) * 50))}%`,
                                    width: `${Math.max(10, Math.min(40, (el.width / 1600) * 45))}%`,
                                    height: `${Math.max(10, Math.min(40, (el.height / 1200) * 45))}%`,
                                }}
                            />
                        ))}
                        {generatorNodes.map((n, i) => (
                            <span key={n.id} className="lovart-minimap-dot is-gen" style={{ left: `${32 + i * 12}%`, top: "28%", width: "26%", height: "34%" }} />
                        ))}
                    </div>
                </div>
            ) : null}

            {/* HSV Canvas Background Picker (1:1 18_br_1_bg.png) */}
            {bgPickerOpen ? (
                <div className="lovart-bg-popover" role="dialog" aria-label="画布背景色">
                    <div className="lovart-bg-popover-head">
                        <strong>画布背景色</strong>
                        <button type="button" className="art-icon-btn" onClick={() => setBgPickerOpen(false)} aria-label="关闭背景色面板">
                            <X size={14} />
                        </button>
                    </div>
                    <div
                        ref={svBoxRef}
                        className="lovart-hsv-box"
                        style={{
                            background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${pureHueColor})`,
                        }}
                        onPointerDown={(e) => {
                            e.currentTarget.setPointerCapture(e.pointerId);
                            pickSV(e.clientX, e.clientY);
                        }}
                        onPointerMove={(e) => {
                            if (e.buttons === 1) pickSV(e.clientX, e.clientY);
                        }}
                    >
                        <span className="lovart-hsv-thumb" style={{ left: `${sat * 100}%`, top: `${(1 - val) * 100}%` }} />
                    </div>
                    <input
                        type="range"
                        min={0}
                        max={359}
                        value={hue}
                        className="lovart-hue-slider"
                        aria-label="色相"
                        onChange={(e) => {
                            const nextH = Number(e.target.value);
                            setHue(nextH);
                            onStageBgChange(hsvToHex(nextH, sat, val));
                        }}
                    />
                    <div className="lovart-bg-swatches">
                        {BG_PRESET_SWATCHES.map((sw) => (
                            <button key={sw} type="button" className={`lovart-bg-swatch ${currentHex === sw ? "is-active" : ""}`} style={{ background: sw }} aria-label={`背景色 ${sw}`} onClick={() => onStageBgChange(sw)} />
                        ))}
                    </div>
                    <label className="lovart-hex-input">
                        <span>#</span>
                        <input
                            value={currentHex.replace(/^#/, "")}
                            maxLength={6}
                            onChange={(e) => {
                                const cleaned = e.target.value.replace(/[^0-9a-fA-F]/g, "");
                                if (cleaned.length === 6) onStageBgChange(`#${cleaned.toUpperCase()}`);
                            }}
                        />
                    </label>
                </div>
            ) : null}

            {/* Zoom Menu */}
            {zoomMenuOpen ? (
                <div className="lovart-zoom-popover" role="menu">
                    <button
                        type="button"
                        onClick={() => {
                            onZoomChange(Math.min(3, zoom * 1.2));
                            setZoomMenuOpen(false);
                        }}
                    >
                        <span>放大</span>
                        <kbd>⌘+</kbd>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            onZoomChange(Math.max(0.2, zoom * 0.8));
                            setZoomMenuOpen(false);
                        }}
                    >
                        <span>缩小</span>
                        <kbd>⌘-</kbd>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            onFitAll();
                            setZoomMenuOpen(false);
                        }}
                    >
                        <span>显示画布所有元素</span>
                        <kbd>⇧1</kbd>
                    </button>
                    <div className="art-popover-divider" />
                    {[0.5, 1, 2].map((preset) => (
                        <button
                            key={preset}
                            type="button"
                            onClick={() => {
                                onZoomChange(preset);
                                setZoomMenuOpen(false);
                            }}
                        >
                            <span>{Math.round(preset * 100)}%</span>
                        </button>
                    ))}
                </div>
            ) : null}

            <div className="lovart-br-bar" role="toolbar" aria-label="右下角画布控制栏">
                <button
                    type="button"
                    className={`lovart-br-btn ${bgPickerOpen ? "is-active" : ""}`}
                    title="画布背景"
                    aria-label="画布背景"
                    onClick={() => {
                        setZoomMenuOpen(false);
                        setBgPickerOpen((v) => !v);
                    }}
                >
                    <span className="lovart-br-color-ring" style={{ background: currentHex }} />
                </button>
                <button type="button" className={`lovart-br-btn ${rightPanel === "layers" ? "is-active" : ""}`} title="图层" aria-label="图层" onClick={() => onToggleRightPanel("layers")}>
                    <Layers size={14} />
                </button>
                <button type="button" className={`lovart-br-btn ${rightPanel === "files" ? "is-active" : ""}`} title="生成文件" aria-label="生成文件" onClick={() => onToggleRightPanel("files")}>
                    <FolderClock size={14} />
                </button>
                <button type="button" className={`lovart-br-btn ${showMinimap ? "is-active" : ""}`} title="小地图" aria-label="小地图" onClick={onToggleMinimap}>
                    <MapIcon size={14} />
                </button>
                <span className="lovart-br-sep" />
                {onAutoArrange ? (
                    <button type="button" className="lovart-br-btn" title="整理画布（网格自动排版并居中）" aria-label="整理画布" onClick={onAutoArrange}>
                        <LayoutGrid size={14} />
                    </button>
                ) : null}
                <button type="button" className="lovart-br-btn" title="适应画布（显示全部元素 ⇧1）" aria-label="适应画布" onClick={onFitAll}>
                    <Maximize2 size={14} />
                </button>
                <span className="lovart-br-sep" />
                <button
                    type="button"
                    className="lovart-br-zoom-btn"
                    aria-label="缩放比例"
                    onClick={() => {
                        setBgPickerOpen(false);
                        setZoomMenuOpen((v) => !v);
                    }}
                >
                    {Math.round(zoom * 100)}%
                </button>
            </div>
        </div>
    );
}

export function ArtRightDockedPanel({
    tab,
    onClose,
    store,
    page,
    selectedIds,
    generatorNodes,
    onSelectGeneratorNode,
    onRemoveGeneratorNode,
    objectVersions,
    onSaveVersion,
    onRestoreVersion,
    tasks,
    onInsertTask,
    comments,
    onAddComment,
    onDeleteComment,
    onSendCommentsToXiaoying,
    onExportPsd,
    exportingPsd,
}: {
    tab: Exclude<ArtRightPanelTab, null>;
    onClose: () => void;
    store: DesignStore;
    page: DesignPage | null;
    selectedIds: string[];
    generatorNodes: ArtCanvasGeneratorNode[];
    onSelectGeneratorNode: (id: string) => void;
    onRemoveGeneratorNode: (id: string) => void;
    objectVersions: ArtObjectVersion[];
    onSaveVersion: () => void;
    onRestoreVersion: (version: ArtObjectVersion) => void;
    tasks: GenerationTask[];
    onInsertTask: (task: GenerationTask) => void;
    comments: ArtComment[];
    onAddComment: (text: string) => void;
    onDeleteComment: (id: string) => void;
    onSendCommentsToXiaoying: () => void;
    onExportPsd?: () => void;
    exportingPsd?: boolean;
}) {
    const [historyExpanded, setHistoryExpanded] = useState(true);
    const [commentDraft, setCommentDraft] = useState("");

    const sortedElements = useMemo(() => (page ? [...page.elements].sort((a, b) => b.zIndex - a.zIndex) : []), [page]);

    return (
        <aside className="lovart-right-panel" aria-label={tab === "layers" ? "图层面板" : tab === "files" ? "生成文件面板" : "评论面板"}>
            <header className="lovart-right-panel-head">
                <strong>{tab === "layers" ? "图层" : tab === "files" ? "生成文件" : "评论"}</strong>
                <button type="button" className="art-icon-btn" onClick={onClose} aria-label="关闭右侧面板">
                    <X size={15} />
                </button>
            </header>

            {tab === "layers" && (
                <div className="lovart-right-panel-body">
                    <div className="lovart-history-section">
                        <div className="lovart-history-head">
                            <button type="button" className="lovart-history-toggle" onClick={() => setHistoryExpanded((v) => !v)}>
                                <span>历史记录</span>
                                {historyExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            </button>
                            <button type="button" className="art-icon-btn" title="保存当前版本快照" onClick={onSaveVersion}>
                                <Plus size={13} />
                            </button>
                        </div>
                        {historyExpanded ? (
                            objectVersions.length === 0 ? (
                                <div className="lovart-history-empty">
                                    <ImageIcon size={24} style={{ opacity: 0.28 }} />
                                    <span>暂无历史记录</span>
                                </div>
                            ) : (
                                <div className="lovart-version-list">
                                    {objectVersions.slice(0, 8).map((ver) => (
                                        <button key={ver.id} type="button" className="lovart-version-row" onClick={() => onRestoreVersion(ver)}>
                                            <span>{ver.targetName}</span>
                                            <small>
                                                <RotateCcw size={11} /> {new Date(ver.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}
                                            </small>
                                        </button>
                                    ))}
                                </div>
                            )
                        ) : null}
                    </div>

                    <div className="lovart-layer-list">
                        {generatorNodes.map((node, idx) => (
                            <div key={node.id} className="lovart-layer-row is-gen" onClick={() => onSelectGeneratorNode(node.id)}>
                                {node.mode === "video" ? <Film size={14} /> : node.mode === "font" ? <Type size={14} /> : <FileImage size={14} />}
                                <span className="lovart-layer-name">{node.mode === "video" ? `视频生成器 ${idx + 1}` : node.mode === "font" ? `字体生成器 ${idx + 1}` : `图像生成器 ${idx + 1}`}</span>
                                <button
                                    type="button"
                                    className="art-icon-btn"
                                    aria-label="移除生成器"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onRemoveGeneratorNode(node.id);
                                    }}
                                >
                                    <Trash2 size={12} />
                                </button>
                            </div>
                        ))}

                        {sortedElements.map((el: DesignElement, idx) => {
                            const isSelected = selectedIds.includes(el.id);
                            const isHidden = Boolean((el as DesignElement & { hidden?: boolean }).hidden);
                            const label = el.name || (el.kind === "text" ? el.text.slice(0, 16) : `${el.kind === "image" ? "图片图层" : el.kind === "video" ? "视频图层" : "图形"} ${sortedElements.length - idx}`);
                            return (
                                <div key={el.id} className={`lovart-layer-row ${isSelected ? "is-selected" : ""}`} onClick={() => store.getState().select(el.id)}>
                                    {el.kind === "text" ? <Type size={14} /> : el.kind === "video" ? <Film size={14} /> : <ImageIcon size={14} />}
                                    <span className="lovart-layer-name">{label}</span>
                                    <div className="lovart-layer-actions" onClick={(e) => e.stopPropagation()}>
                                        <button type="button" className="art-icon-btn" aria-label={isHidden ? "显示图层" : "隐藏图层"} onClick={() => store.getState().updateElement(el.id, { hidden: !isHidden } as Partial<DesignElement>)}>
                                            {isHidden ? <EyeOff size={12} /> : <Eye size={12} />}
                                        </button>
                                        <button type="button" className="art-icon-btn" aria-label={el.locked ? "解锁图层" : "锁定图层"} onClick={() => store.getState().updateElement(el.id, { locked: !el.locked })}>
                                            {el.locked ? <Lock size={12} /> : <LockOpen size={12} />}
                                        </button>
                                    </div>
                                </div>
                            );
                        })}

                        {generatorNodes.length === 0 && sortedElements.length === 0 ? <div style={{ padding: "28px 16px", textAlign: "center", fontSize: 12.5, color: "rgba(255,255,255,0.42)" }}>画布暂无图层</div> : null}
                    </div>

                    {onExportPsd && sortedElements.some((el) => el.kind === "image" || el.kind === "text") ? (
                        <div style={{ padding: "10px 12px 4px", borderTop: "1px solid rgba(255,255,255,0.08)", marginTop: 8 }}>
                            <button
                                type="button"
                                className="lovart-white-pill-btn"
                                style={{ width: "100%", height: 32, fontSize: 12 }}
                                disabled={exportingPsd}
                                onClick={onExportPsd}
                                title={selectedIds.length >= 2 ? "将当前选中的多图层对齐打包导出为 Photoshop .PSD" : "将当前画布图层对齐打包导出为 Photoshop .PSD"}
                            >
                                <Download size={13} />
                                {exportingPsd
                                    ? "正在生成 .PSD 文件..."
                                    : selectedIds.length >= 2
                                      ? `导出选中 ${selectedIds.length} 层为 .PSD`
                                      : "导出分层 .PSD 文件"}
                            </button>
                        </div>
                    ) : null}
                </div>
            )}

            {tab === "files" && (
                <div className="lovart-right-panel-body" style={{ padding: 12 }}>
                    {tasks.length === 0 && generatorNodes.filter((n) => n.resultUrl).length === 0 ? (
                        <div className="lovart-history-empty" style={{ paddingTop: 48 }}>
                            <FolderClock size={26} style={{ opacity: 0.3 }} />
                            <span>暂无生成文件</span>
                        </div>
                    ) : (
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                            {tasks
                                .filter((t) => t.previewUrl)
                                .map((task) => (
                                    <button key={task.id} type="button" className="lovart-gen-file-card" onClick={() => onInsertTask(task)} title="点击置入当前画布">
                                        <img src={resolveResourceUrl(task.previewUrl || "", task.previewUrl || "")} alt="" />
                                        <span>置入画布</span>
                                    </button>
                                ))}
                        </div>
                    )}
                </div>
            )}

            {tab === "comments" && (
                <div className="lovart-right-panel-body" style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                    {comments.length > 0 ? (
                        <button type="button" className="lovart-white-pill-btn" style={{ width: "100%", height: 34, fontSize: 12.5 }} onClick={onSendCommentsToXiaoying}>
                            <Sparkles size={13} style={{ marginRight: 6, verticalAlign: -2 }} />
                            一键发给小影改稿 ({comments.length})
                        </button>
                    ) : null}
                    <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
                        {comments.length === 0 ? (
                            <div className="lovart-history-empty" style={{ paddingTop: 40 }}>
                                <MessageCircle size={24} style={{ opacity: 0.3 }} />
                                <span>暂无评论，可在底部工具栏点「评论」打点批注</span>
                            </div>
                        ) : (
                            comments.map((c, idx) => (
                                <div key={c.id} style={{ padding: 10, borderRadius: 10, background: "rgba(255,255,255,0.05)", fontSize: 12.5 }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                                        <strong>批注 #{idx + 1}</strong>
                                        <button type="button" className="art-icon-btn" onClick={() => onDeleteComment(c.id)}>
                                            <Trash2 size={12} />
                                        </button>
                                    </div>
                                    <div style={{ color: "rgba(255,255,255,0.78)" }}>{c.text}</div>
                                </div>
                            ))
                        )}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                        <input
                            value={commentDraft}
                            onChange={(e) => setCommentDraft(e.target.value)}
                            placeholder="输入修改意见..."
                            style={{ flex: 1, height: 34, borderRadius: 8, border: "1px solid rgba(255,255,255,0.12)", background: "#121214", color: "#fff", padding: "0 10px", fontSize: 12.5 }}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && commentDraft.trim()) {
                                    onAddComment(commentDraft.trim());
                                    setCommentDraft("");
                                }
                            }}
                        />
                        <button
                            type="button"
                            className="lovart-br-btn"
                            onClick={() => {
                                if (!commentDraft.trim()) return;
                                onAddComment(commentDraft.trim());
                                setCommentDraft("");
                            }}
                        >
                            <Send size={13} />
                        </button>
                    </div>
                </div>
            )}
        </aside>
    );
}
