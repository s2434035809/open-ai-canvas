import { useEffect, useRef, useState, type ComponentType } from "react";
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    Bold,
    Box,
    Check,
    ChevronDown,
    ChevronRight,
    Copy,
    Crop,
    Download,
    Eraser,
    Expand,
    Film,
    FlipHorizontal2,
    FlipVertical2,
    Layers,
    Maximize2,
    MoreHorizontal,
    MousePointerClick,
    Move,
    Navigation,
    Plus,
    RotateCcw,
    RotateCw,
    Shirt,
    SlidersHorizontal,
    Sparkles,
    Trash2,
    Type,
    UserCheck,
    WandSparkles,
    X,
} from "lucide-react";

import { centeredAspectSelection, resizeSelection, translateSelection, type CropGrip } from "@/lib/canvas/image-crop-selection";
import { resolveCropPixels, type ImageCropRect } from "@/lib/canvas/image-operation-plan";
import type { MaskStroke } from "@/lib/canvas/image-mask-document";
import type { DesignElement } from "@/lib/design/contracts";
import { useArtXiaoyingStore, type ArtImageToolId } from "@/pages/art/art-xiaoying-memory-store";
import { designModelOptionLabel } from "@/pages/design/shared/capabilities";
import type { AiConfig } from "@/stores/use-config-store";
import { BUILTIN_MOCKUP_PRESETS, parseCustomSplitTargets } from "./art-image-tools-engine";
import type { ArtTouchPin } from "./design-art-types";

function InlineModelSelect({
    config,
    models,
    value,
    onChange,
    title = "选择本次 AI 调用模型",
}: {
    config?: AiConfig;
    models?: string[];
    value?: string;
    onChange?: (model: string) => void;
    title?: string;
}) {
    if (!config || !models || models.length === 0 || !onChange) return null;
    const current = value && models.includes(value) ? value : models[0] || "";
    return (
        <span className="lovart-model-pill-wrap" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
            <select
                aria-label={title}
                title={title}
                className="lovart-model-pill-select"
                value={current}
                onChange={(e) => onChange(e.target.value)}
            >
                {models.map((m) => (
                    <option key={m} value={m} style={{ background: "#18181b", color: "#fff" }}>
                        {designModelOptionLabel(config, m)}
                    </option>
                ))}
            </select>
            <ChevronDown size={12} className="lovart-model-pill-chevron" />
        </span>
    );
}

export const ALL_IMAGE_TOOLS_META: ReadonlyArray<{
    id: ArtImageToolId;
    label: string;
    icon: ComponentType<{ size?: number }>;
}> = [
    { id: "quick-edit", label: "快捷编辑", icon: WandSparkles },
    { id: "upscale", label: "变清晰", icon: Maximize2 },
    { id: "remove-bg", label: "去背景", icon: UserCheck },
    { id: "split-layers", label: "拆分图层", icon: Layers },
    { id: "outpaint", label: "扩图改比例", icon: Expand },
    { id: "erase", label: "智能消除", icon: Eraser },
    { id: "crop", label: "裁剪", icon: Crop },
    { id: "color", label: "调色", icon: SlidersHorizontal },
    { id: "multi-angle", label: "多角度", icon: Box },
    { id: "vectorize", label: "矢量化", icon: Sparkles },
    { id: "gif", label: "GIF动图", icon: Film },
    { id: "edit-text", label: "改文字", icon: Type },
    { id: "flip-rotate", label: "翻转与旋转", icon: RotateCw },
    { id: "move-subject", label: "移动位置", icon: Move },
    { id: "mockup", label: "实物效果", icon: Shirt },
];

export type ColorGradeState = { brightness: number; contrast: number; saturation: number; warmth: number };

export type ImageInlineAction =
    | { kind: "quick-edit"; instruction?: string; model?: string }
    | { kind: "upscale"; engine?: "local" | "ai"; scale?: 2 | 4; model?: string }
    | { kind: "remove-bg"; engine?: "local" | "ai"; tolerance?: number; model?: string }
    | {
          kind: "split-layers";
          engine?: "local" | "ai" | "studio";
          mode?: "auto" | "custom";
          count?: "auto" | "2" | "3" | "4" | "5";
          targets?: string[];
          includeBackground?: boolean;
          note?: string;
          model?: string;
      }
    | { kind: "outpaint"; aspect: string; anchor?: "center" | "left" | "right" | "top" | "bottom"; model?: string }
    | { kind: "erase"; instruction: string; model?: string }
    | { kind: "crop"; aspect: "free" | "1:1" | "4:3" | "3:4" | "16:9" | "9:16"; rect?: ImageCropRect }
    | ({ kind: "color" } & ColorGradeState)
    | { kind: "multi-angle"; angle: string; model?: string }
    | { kind: "vectorize"; mode?: "vtracer" | "ai"; preset?: "poster" | "photo" | "bw" | "lineart"; colors?: number; model?: string }
    | { kind: "split-svg"; splitMode: "by-color" | "by-path" | "wireframe" }
    | { kind: "gif"; mode?: "ai-gif" | "gif-pulse" | "gif-shimmer" | "gif-pan" | "video"; motionPreset?: string; prompt?: string; model?: string }
    | { kind: "edit-text"; fromText: string; toText: string; model?: string }
    | { kind: "flip-rotate"; op: "flip-h" | "flip-v" | "rot-l" | "rot-r" }
    | { kind: "move-subject"; instruction: string; model?: string }
    | {
          kind: "mockup";
          mode?: "ai-scene" | "modal";
          presetId?: string;
          baseElementId?: string;
          customNote?: string;
          model?: string;
      };

export type SubPanelKind = null | "quick-edit" | "upscale" | "remove-bg" | "split-layers" | "outpaint" | "erase" | "crop" | "color" | "multi-angle" | "vectorize" | "gif" | "edit-text" | "flip-rotate" | "move-subject" | "mockup";

export function ArtSelectedElementFloatingBar({
    element,
    left,
    top,
    width,
    touchEditActive,
    onToggleTouchEdit,
    onStartEraseMask,
    onStartCrop,
    onExtendVideo,
    initialSubPanel,
    onDownloadImage,
    onCopySvg,
    onRunImageAction,
    onPreviewColor,
    onPreviewColorState,
    onUpdateText,
    onDuplicate,
    onDelete,
    busyLabel,
    config,
    imageModels,
    videoModels,
    selectedImageModel,
    selectedVideoModel,
    onSelectImageModel,
    onSelectVideoModel,
    canvasImages,
}: {
    element: DesignElement;
    left: number;
    top: number;
    width?: number;
    touchEditActive: boolean;
    onToggleTouchEdit: () => void;
    onStartEraseMask?: () => void;
    onStartCrop?: () => void;
    onExtendVideo?: (videoEl: Extract<DesignElement, { kind: "video" }>) => void;
    initialSubPanel?: SubPanelKind;
    onDownloadImage: () => void;
    onCopySvg?: () => void;
    onRunImageAction: (action: ImageInlineAction) => void;
    onPreviewColor?: (filterCss: string | null) => void;
    onPreviewColorState?: (state: ColorGradeState | null) => void;
    onUpdateText: (patch: Partial<Extract<DesignElement, { kind: "text" }>>) => void;
    onDuplicate: () => void;
    onDelete: () => void;
    busyLabel?: string;
    config?: AiConfig;
    imageModels?: string[];
    videoModels?: string[];
    selectedImageModel?: string;
    selectedVideoModel?: string;
    onSelectImageModel?: (model: string) => void;
    onSelectVideoModel?: (model: string) => void;
    canvasImages?: Array<Extract<DesignElement, { kind: "image" }>>;
}) {
    const activeImgModel = selectedImageModel && imageModels?.includes(selectedImageModel) ? selectedImageModel : imageModels?.[0] || "";
    const activeVidModel = selectedVideoModel && videoModels?.includes(selectedVideoModel) ? selectedVideoModel : videoModels?.[0] || "";
    const barBoxWidth = width ?? element.width;
    const barStyle = { left: left + barBoxWidth / 2, top: top - 52 };
    const { pinnedToolbarTools, togglePinnedToolbarTool } = useArtXiaoyingStore();
    const [moreOpen, setMoreOpen] = useState(false);
    const [customizeOpen, setCustomizeOpen] = useState(false);
    const [subPanel, setSubPanel] = useState<SubPanelKind>(initialSubPanel ?? null);

    useEffect(() => {
        if (initialSubPanel) setSubPanel(initialSubPanel);
    }, [initialSubPanel, element.id]);

    const [quickPrompt, setQuickPrompt] = useState("");
    const [erasePrompt, setErasePrompt] = useState("");
    const [fromText, setFromText] = useState("");
    const [toText, setToText] = useState("");
    const [movePrompt, setMovePrompt] = useState("");
    const [removeBgTol, setRemoveBgTol] = useState(36);
    const [outpaintAnchor, setOutpaintAnchor] = useState<"center" | "left" | "right" | "top" | "bottom">("center");
    const [colorState, setColorState] = useState<ColorGradeState>({ brightness: 100, contrast: 100, saturation: 100, warmth: 0 });
    const [splitTab, setSplitTab] = useState<"auto" | "custom">("auto");
    const [autoSplitCount, setAutoSplitCount] = useState<"auto" | "2" | "3" | "4" | "5">("auto");
    const [splitIncludeBg, setSplitIncludeBg] = useState(true);
    const [autoSplitNote, setAutoSplitNote] = useState("");
    const [customTargets, setCustomTargets] = useState<string[]>(["文字标题", "核心主角"]);
    const [customTargetDraft, setCustomTargetDraft] = useState("");
    const [gifTab, setGifTab] = useState<"ai" | "local">("ai");
    const [gifMotionPreset, setGifMotionPreset] = useState("生动微动");
    const [gifPrompt, setGifPrompt] = useState("");
    const [mockupPresetId, setMockupPresetId] = useState<string>("preset-tote");
    const [mockupBaseId, setMockupBaseId] = useState<string>("");
    const [mockupNote, setMockupNote] = useState("");

    const addCustomTargetsFromDraft = (raw: string) => {
        const parsed = parseCustomSplitTargets(raw);
        if (!parsed.length) return;
        setCustomTargets((prev) => {
            const merged = [...prev];
            for (const item of parsed) {
                if (!merged.includes(item) && merged.length < 6) merged.push(item);
            }
            return merged;
        });
        setCustomTargetDraft("");
    };

    const FEATURED_DOT_IDS: ReadonlySet<ArtImageToolId> = new Set(["outpaint", "color", "vectorize", "gif", "flip-rotate", "move-subject"]);

    const triggerTool = (id: ArtImageToolId) => {
        setMoreOpen(false);
        setCustomizeOpen(false);
        if (id === "crop" && onStartCrop) {
            setSubPanel(null);
            onStartCrop();
            return;
        }
        if (id === "erase" && onStartEraseMask) {
            setSubPanel(null);
            onStartEraseMask();
            return;
        }
        setSubPanel((curr) => (curr === id ? null : id));
    };

    if (element.kind === "text") {
        return (
            <div className="lovart-floating-pill-wrap" style={barStyle} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                <div className="lovart-floating-pill">
                    <select value={element.fontFamily} onChange={(e) => onUpdateText({ fontFamily: e.target.value })} style={{ background: "transparent", border: 0, color: "#fff", fontSize: 12.5, outline: "none" }} aria-label="字体">
                        <option value="PingFang SC" style={{ background: "#1c1c1f" }}>
                            PingFang SC
                        </option>
                        <option value="Songti SC" style={{ background: "#1c1c1f" }}>
                            宋体衬线
                        </option>
                        <option value="Inter" style={{ background: "#1c1c1f" }}>
                            Inter
                        </option>
                        <option value="Georgia" style={{ background: "#1c1c1f" }}>
                            Georgia
                        </option>
                    </select>
                    <span className="lovart-pill-sep" />
                    <input
                        type="number"
                        min={10}
                        max={240}
                        value={Math.round(element.fontSize)}
                        onChange={(e) => onUpdateText({ fontSize: Math.max(10, Number(e.target.value) || 32) })}
                        style={{ width: 48, background: "rgba(255,255,255,0.08)", border: 0, borderRadius: 6, color: "#fff", padding: "3px 6px", fontSize: 12 }}
                        aria-label="字号"
                    />
                    <button type="button" className={`lovart-pill-icon-btn ${element.fontWeight >= 600 ? "is-active" : ""}`} onClick={() => onUpdateText({ fontWeight: element.fontWeight >= 600 ? 400 : 700 })} title="加粗">
                        <Bold size={13} />
                    </button>
                    <input
                        type="color"
                        value={element.color || "#ffffff"}
                        onChange={(e) => onUpdateText({ color: e.target.value })}
                        style={{ width: 22, height: 22, padding: 0, border: 0, background: "transparent", cursor: "pointer" }}
                        aria-label="文字颜色"
                    />
                    <button type="button" className="lovart-pill-icon-btn" onClick={() => onUpdateText({ align: element.align === "left" ? "center" : element.align === "center" ? "right" : "left" })} title="对齐方式">
                        {element.align === "center" ? <AlignCenter size={13} /> : element.align === "right" ? <AlignRight size={13} /> : <AlignLeft size={13} />}
                    </button>
                    <span className="lovart-pill-sep" />
                    <button type="button" className="lovart-pill-icon-btn" onClick={onDuplicate} title="创建副本">
                        <Copy size={13} />
                    </button>
                    <button type="button" className="lovart-pill-icon-btn" onClick={onDelete} title="删除">
                        <Trash2 size={13} />
                    </button>
                </div>
            </div>
        );
    }

    if (element.kind === "video") {
        return (
            <div className="lovart-floating-pill-wrap" style={barStyle} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                <div className="lovart-floating-pill">
                    {onExtendVideo ? (
                        <button type="button" className="lovart-pill-btn" onClick={() => onExtendVideo(element)}>
                            <Film size={13} />
                            <span>提取尾帧并延长视频</span>
                        </button>
                    ) : null}
                    <button type="button" className="lovart-pill-btn" onClick={onDuplicate}>
                        <Copy size={13} />
                        <span>创建副本</span>
                    </button>
                    <button type="button" className="lovart-pill-icon-btn" onClick={onDelete} title="删除">
                        <Trash2 size={13} />
                    </button>
                </div>
            </div>
        );
    }

    if (element.kind !== "image") {
        return (
            <div className="lovart-floating-pill-wrap" style={barStyle} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                <div className="lovart-floating-pill">
                    <button type="button" className="lovart-pill-btn" onClick={onDuplicate}>
                        <Copy size={13} />
                        <span>创建副本</span>
                    </button>
                    <button type="button" className="lovart-pill-icon-btn" onClick={onDelete} title="删除">
                        <Trash2 size={13} />
                    </button>
                </div>
            </div>
        );
    }

    if (element.kind === "image" && element.src.startsWith("data:image/svg+xml")) {
        return (
            <div className="lovart-floating-pill-wrap" style={barStyle} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                <div className="lovart-floating-pill">
                    {busyLabel ? <span className="lovart-pill-busy">{busyLabel}</span> : null}
                    <span className="lovart-pill-btn" style={{ cursor: "default", color: "#93c5fd", fontWeight: 600 }}>
                        <Sparkles size={13} />
                        <span>矢量 SVG</span>
                    </span>
                    <span className="lovart-pill-sep" />
                    <button type="button" className="lovart-pill-btn" onClick={() => onRunImageAction({ kind: "split-svg", splitMode: "by-color" })} title="将 SVG 的黑色线条层与各颜色区域拆分为独立画布图层">
                        <Layers size={13} />
                        <span>按色拆线/层</span>
                    </button>
                    <button type="button" className="lovart-pill-btn" onClick={() => onRunImageAction({ kind: "split-svg", splitMode: "wireframe" })} title="将填充路径提取为纯线条轮廓 SVG">
                        <WandSparkles size={13} />
                        <span>转线框描边</span>
                    </button>
                    <button type="button" className="lovart-pill-btn" onClick={() => onRunImageAction({ kind: "split-svg", splitMode: "by-path" })} title="将每条 SVG 路径拆分为独立可编辑图层">
                        <Box size={13} />
                        <span>拆路径</span>
                    </button>
                    <span className="lovart-pill-sep" />
                    <button type="button" className="lovart-pill-btn" onClick={onDownloadImage}>
                        <Download size={13} />
                        <span>导出 .SVG</span>
                    </button>
                    {onCopySvg ? (
                        <button type="button" className="lovart-pill-btn" onClick={onCopySvg}>
                            <Copy size={13} />
                            <span>复制 SVG 代码</span>
                        </button>
                    ) : null}
                    <button type="button" className="lovart-pill-btn" onClick={onDuplicate}>
                        <Copy size={13} />
                        <span>创建副本</span>
                    </button>
                    <button type="button" className="lovart-pill-icon-btn" onClick={onDelete} title="删除">
                        <Trash2 size={13} />
                    </button>
                </div>
            </div>
        );
    }

    const primaryTools = ALL_IMAGE_TOOLS_META.filter((t) => pinnedToolbarTools.includes(t.id));
    const overflowTools = ALL_IMAGE_TOOLS_META.filter((t) => !pinnedToolbarTools.includes(t.id));

    return (
        <div className="lovart-floating-pill-wrap" style={{ ...barStyle, top: top - 54 }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <div className="lovart-floating-pill" role="toolbar" aria-label="选中图片 AI 编辑工具栏">
                {busyLabel ? <span className="lovart-pill-busy">{busyLabel}</span> : null}

                {primaryTools.map((tool, index) => {
                    const Icon = tool.icon;
                    return (
                        <span key={tool.id} style={{ display: "inline-flex", alignItems: "center" }}>
                            {index === 1 ? <span className="lovart-pill-sep" /> : null}
                            <button type="button" className={`lovart-pill-btn ${subPanel === tool.id ? "is-active" : ""}`} onClick={() => triggerTool(tool.id)}>
                                {tool.id === "upscale" ? <span style={{ border: "1.2px solid currentColor", borderRadius: 3, padding: "0 3px", fontSize: 9, fontWeight: 700, lineHeight: 1.3 }}>HD</span> : <Icon size={13} />}
                                <span>{tool.label}</span>
                            </button>
                        </span>
                    );
                })}

                {/* ••• Overflow Menu (1:1 38_selected_img_more_menu.png) */}
                <div style={{ position: "relative" }}>
                    <button
                        type="button"
                        className={`lovart-pill-icon-btn ${moreOpen ? "is-active" : ""}`}
                        aria-label="更多图片编辑工具"
                        onClick={() => {
                            setSubPanel(null);
                            setMoreOpen((v) => !v);
                            setCustomizeOpen(false);
                        }}
                    >
                        <MoreHorizontal size={15} />
                        {!moreOpen ? <span className="lovart-pill-more-dot" /> : null}
                    </button>

                    {moreOpen ? (
                        <div className="lovart-more-dropdown" role="menu">
                            {overflowTools.map((tool) => {
                                const Icon = tool.icon;
                                const hasDot = FEATURED_DOT_IDS.has(tool.id);
                                return (
                                    <button key={tool.id} type="button" className="lovart-more-item" onClick={() => triggerTool(tool.id)}>
                                        <span style={{ position: "relative", display: "inline-grid", placeItems: "center" }}>
                                            <Icon size={14} />
                                            {hasDot ? <span style={{ position: "absolute", right: -3, top: -2, width: 5, height: 5, borderRadius: "50%", background: "#ef4444" }} /> : null}
                                        </span>
                                        <span style={{ flex: 1 }}>{tool.label}</span>
                                    </button>
                                );
                            })}
                            <div className="art-popover-divider" />
                            <button type="button" className="lovart-more-item" onClick={() => setCustomizeOpen((v) => !v)}>
                                <span style={{ flex: 1 }}>自定义工具栏</span>
                                <ChevronRight size={13} />
                            </button>

                            {customizeOpen ? (
                                <div className="lovart-customize-flyout">
                                    <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.5)", padding: "4px 8px 6px" }}>勾选常驻主工具栏</div>
                                    {ALL_IMAGE_TOOLS_META.map((tool) => {
                                        const pinned = pinnedToolbarTools.includes(tool.id);
                                        return (
                                            <button key={tool.id} type="button" className="lovart-more-item" onClick={() => togglePinnedToolbarTool(tool.id)}>
                                                <span style={{ flex: 1 }}>{tool.label}</span>
                                                {pinned ? <Check size={13} color="#60a5fa" /> : null}
                                            </button>
                                        );
                                    })}
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                </div>

                <span className="lovart-pill-sep" />

                <button type="button" className="lovart-pill-icon-btn" title={element.src.startsWith("data:image/svg+xml") ? "下载 .SVG 矢量文件" : "下载图片"} aria-label="下载图片" onClick={onDownloadImage}>
                    <Download size={14} />
                </button>

                <button
                    type="button"
                    className={`lovart-pill-icon-btn ${touchEditActive ? "is-active" : ""}`}
                    title="精准编辑 (Touch Edit：点击图片局部打点改图)"
                    aria-label="精准编辑"
                    onClick={() => {
                        setMoreOpen(false);
                        setSubPanel(null);
                        onToggleTouchEdit();
                    }}
                >
                    <Navigation size={14} />
                </button>
            </div>

            {/* Lovart 2.0 Studio Tool Popovers directly underneath the floating action pill */}
            {subPanel === "quick-edit" && (
                <div className="lovart-tool-popover is-wide" role="dialog" aria-label="快捷编辑">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <WandSparkles size={14} /> 快捷编辑
                        </span>
                        <div className="lovart-tool-popover-actions">
                            <InlineModelSelect config={config} models={imageModels} value={activeImgModel} onChange={onSelectImageModel} />
                            <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                                <X size={13} />
                            </button>
                        </div>
                    </div>
                    <input
                        autoFocus
                        className="lovart-tool-input"
                        value={quickPrompt}
                        onChange={(e) => setQuickPrompt(e.target.value)}
                        placeholder="输入改图指令（如：换成暖阳黄昏光线、提升金属质感...）"
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && quickPrompt.trim()) {
                                setSubPanel(null);
                                onRunImageAction({ kind: "quick-edit", instruction: quickPrompt.trim(), model: activeImgModel || undefined });
                                setQuickPrompt("");
                            }
                        }}
                    />
                    <div className="lovart-chip-grid">
                        {["换成暖阳黄昏光线", "提升商业质感与锐度", "改为赛博霓虹配色", "挂载到对话继续精修"].map((preset) => (
                            <button
                                key={preset}
                                type="button"
                                className="lovart-chip-btn"
                                style={{ height: 24, fontSize: 11 }}
                                onClick={() => {
                                    if (preset === "挂载到对话继续精修") {
                                        setSubPanel(null);
                                        onRunImageAction({ kind: "quick-edit" });
                                    } else {
                                        setQuickPrompt(preset);
                                    }
                                }}
                            >
                                {preset}
                            </button>
                        ))}
                    </div>
                    <div className="lovart-tool-footer">
                        <span style={{ fontSize: 11, color: "rgba(255,255,255,0.45)" }}>留空点击按钮可直接挂载至小影对话</span>
                        <button
                            type="button"
                            className="lovart-subpanel-ok"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "quick-edit", instruction: quickPrompt.trim() || undefined, model: activeImgModel || undefined });
                                setQuickPrompt("");
                            }}
                        >
                            <Sparkles size={12} /> {quickPrompt.trim() ? "立即改图" : "挂载到对话"}
                        </button>
                    </div>
                </div>
            )}

            {subPanel === "outpaint" && (
                <div className="lovart-tool-popover is-wide" role="dialog" aria-label="扩图改比例">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <Expand size={14} /> 扩图改比例
                        </span>
                        <div className="lovart-tool-popover-actions">
                            <InlineModelSelect config={config} models={imageModels} value={activeImgModel} onChange={onSelectImageModel} />
                            <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                                <X size={13} />
                            </button>
                        </div>
                    </div>
                    <div className="lovart-tool-section-label">
                        <span>先选扩图方向锚点</span>
                    </div>
                    <div className="lovart-chip-grid">
                        {(
                            [
                                ["center", "四周居中扩展"],
                                ["left", "向右拓展"],
                                ["right", "向左拓展"],
                                ["top", "向下拓展"],
                                ["bottom", "向上拓展"],
                            ] as const
                        ).map(([a, lbl]) => (
                            <button key={a} type="button" className={`lovart-chip-btn ${outpaintAnchor === a ? "is-active" : ""}`} style={{ height: 26, fontSize: 11.5 }} onClick={() => setOutpaintAnchor(a)}>
                                {lbl}
                            </button>
                        ))}
                    </div>
                    <div className="lovart-tool-section-label">
                        <span>选择目标画幅立即扩图</span>
                    </div>
                    <div className="lovart-aspect-mini-grid">
                        {(
                            [
                                ["16:9", 18, 10],
                                ["9:16", 10, 18],
                                ["1:1", 14, 14],
                                ["4:3", 16, 12],
                                ["3:4", 12, 16],
                            ] as const
                        ).map(([r, bw, bh]) => (
                            <button
                                key={r}
                                type="button"
                                className="lovart-aspect-mini-card"
                                onClick={() => {
                                    setSubPanel(null);
                                    onRunImageAction({ kind: "outpaint", aspect: r, anchor: outpaintAnchor, model: activeImgModel || undefined });
                                }}
                            >
                                <span style={{ width: bw, height: bh, border: "1.4px solid currentColor", borderRadius: 2, opacity: 0.85 }} />
                                <span>{r}</span>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {subPanel === "crop" && (
                <div className="lovart-tool-popover" role="dialog" aria-label="裁剪">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <Crop size={14} /> 裁剪画幅
                        </span>
                        <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                            <X size={13} />
                        </button>
                    </div>
                    <div className="lovart-aspect-mini-grid">
                        {(
                            [
                                ["1:1", 14, 14],
                                ["4:3", 16, 12],
                                ["3:4", 12, 16],
                                ["16:9", 18, 10],
                                ["9:16", 10, 18],
                            ] as const
                        ).map(([r, bw, bh]) => (
                            <button
                                key={r}
                                type="button"
                                className="lovart-aspect-mini-card"
                                onClick={() => {
                                    setSubPanel(null);
                                    onRunImageAction({ kind: "crop", aspect: r });
                                }}
                            >
                                <span style={{ width: bw, height: bh, border: "1.4px solid currentColor", borderRadius: 2, opacity: 0.85 }} />
                                <span>{r}</span>
                            </button>
                        ))}
                    </div>
                    {onStartCrop ? (
                        <div className="lovart-tool-footer" style={{ justifyContent: "flex-end" }}>
                            <button
                                type="button"
                                className="lovart-white-pill-btn"
                                onClick={() => {
                                    setSubPanel(null);
                                    onStartCrop();
                                }}
                            >
                                <Crop size={12} /> 打开自由拖拽裁切框
                            </button>
                        </div>
                    ) : null}
                </div>
            )}

            {subPanel === "flip-rotate" && (
                <div className="lovart-tool-popover" role="dialog" aria-label="翻转与旋转">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <RotateCw size={14} /> 翻转与旋转
                        </span>
                        <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                            <X size={13} />
                        </button>
                    </div>
                    <div className="lovart-chip-grid" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                        <button type="button" className="lovart-chip-btn" style={{ justifyContent: "center" }} onClick={() => onRunImageAction({ kind: "flip-rotate", op: "flip-h" })}>
                            <FlipHorizontal2 size={13} /> 水平镜像
                        </button>
                        <button type="button" className="lovart-chip-btn" style={{ justifyContent: "center" }} onClick={() => onRunImageAction({ kind: "flip-rotate", op: "flip-v" })}>
                            <FlipVertical2 size={13} /> 垂直翻转
                        </button>
                        <button type="button" className="lovart-chip-btn" style={{ justifyContent: "center" }} onClick={() => onRunImageAction({ kind: "flip-rotate", op: "rot-l" })}>
                            <RotateCcw size={13} /> 逆时针 90°
                        </button>
                        <button type="button" className="lovart-chip-btn" style={{ justifyContent: "center" }} onClick={() => onRunImageAction({ kind: "flip-rotate", op: "rot-r" })}>
                            <RotateCw size={13} /> 顺时针 90°
                        </button>
                    </div>
                </div>
            )}

            {subPanel === "multi-angle" && (
                <div className="lovart-tool-popover" role="dialog" aria-label="多角度重绘">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <Box size={14} /> 多角度机位重绘
                        </span>
                        <div className="lovart-tool-popover-actions">
                            <InlineModelSelect config={config} models={imageModels} value={activeImgModel} onChange={onSelectImageModel} />
                            <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                                <X size={13} />
                            </button>
                        </div>
                    </div>
                    <div className="lovart-chip-grid">
                        {["左视 45°", "右视 45°", "俯视顶拍", "微距特写", "背面视角"].map((angle) => (
                            <button
                                key={angle}
                                type="button"
                                className="lovart-chip-btn"
                                onClick={() => {
                                    setSubPanel(null);
                                    onRunImageAction({ kind: "multi-angle", angle, model: activeImgModel || undefined });
                                }}
                            >
                                <Sparkles size={11} /> {angle}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {subPanel === "erase" && (
                <div className="lovart-tool-popover is-wide" role="dialog" aria-label="智能消除">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <Eraser size={14} /> 智能消除与修补
                        </span>
                        <div className="lovart-tool-popover-actions">
                            <InlineModelSelect config={config} models={imageModels} value={activeImgModel} onChange={onSelectImageModel} />
                            <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                                <X size={13} />
                            </button>
                        </div>
                    </div>
                    <input
                        className="lovart-tool-input"
                        value={erasePrompt}
                        onChange={(e) => setErasePrompt(e.target.value)}
                        placeholder="输入要移除的对象（如：背景水印、左侧咖啡豆、多余路人）"
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && erasePrompt.trim()) {
                                setSubPanel(null);
                                onRunImageAction({ kind: "erase", instruction: erasePrompt.trim(), model: activeImgModel || undefined });
                                setErasePrompt("");
                            }
                        }}
                    />
                    <div className="lovart-tool-footer">
                        {onStartEraseMask ? (
                            <button
                                type="button"
                                className="lovart-secondary-link-btn"
                                style={{ borderColor: "rgba(239,68,68,0.42)", color: "#fca5a5" }}
                                onClick={() => {
                                    setSubPanel(null);
                                    onStartEraseMask();
                                }}
                            >
                                <Eraser size={12} /> 画笔涂抹选区
                            </button>
                        ) : (
                            <span />
                        )}
                        <button
                            type="button"
                            className="lovart-white-pill-btn"
                            disabled={!erasePrompt.trim()}
                            onClick={() => {
                                if (!erasePrompt.trim()) return;
                                setSubPanel(null);
                                onRunImageAction({ kind: "erase", instruction: erasePrompt.trim(), model: activeImgModel || undefined });
                                setErasePrompt("");
                            }}
                        >
                            <Sparkles size={12} /> 执行消除
                        </button>
                    </div>
                </div>
            )}

            {subPanel === "edit-text" && (
                <div className="lovart-tool-popover" role="dialog" aria-label="改文字">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <Type size={14} /> 无损改文字
                        </span>
                        <div className="lovart-tool-popover-actions">
                            <InlineModelSelect config={config} models={imageModels} value={activeImgModel} onChange={onSelectImageModel} />
                            <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                                <X size={13} />
                            </button>
                        </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 6 }}>
                        <input className="lovart-tool-input" value={fromText} onChange={(e) => setFromText(e.target.value)} placeholder="原文字（如 FOX）" />
                        <span style={{ color: "rgba(255,255,255,0.45)", fontSize: 12 }}>→</span>
                        <input
                            className="lovart-tool-input"
                            value={toText}
                            onChange={(e) => setToText(e.target.value)}
                            placeholder="新文字（如 CAT）"
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && toText.trim()) {
                                    setSubPanel(null);
                                    onRunImageAction({ kind: "edit-text", fromText: fromText.trim(), toText: toText.trim(), model: activeImgModel || undefined });
                                    setFromText("");
                                    setToText("");
                                }
                            }}
                        />
                    </div>
                    <div className="lovart-tool-footer" style={{ justifyContent: "flex-end" }}>
                        <button
                            type="button"
                            className="lovart-white-pill-btn"
                            disabled={!toText.trim()}
                            onClick={() => {
                                if (!toText.trim()) return;
                                setSubPanel(null);
                                onRunImageAction({ kind: "edit-text", fromText: fromText.trim(), toText: toText.trim(), model: activeImgModel || undefined });
                                setFromText("");
                                setToText("");
                            }}
                        >
                            <Sparkles size={12} /> 替换文字
                        </button>
                    </div>
                </div>
            )}

            {subPanel === "move-subject" && (
                <div className="lovart-tool-popover is-wide" role="dialog" aria-label="移动位置">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <Move size={14} /> 智能移动主体位置
                        </span>
                        <div className="lovart-tool-popover-actions">
                            <InlineModelSelect config={config} models={imageModels} value={activeImgModel} onChange={onSelectImageModel} />
                            <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                                <X size={13} />
                            </button>
                        </div>
                    </div>
                    <input
                        className="lovart-tool-input"
                        value={movePrompt}
                        onChange={(e) => setMovePrompt(e.target.value)}
                        placeholder="描述新位置（如：将主体移到右侧黄金分割点）"
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && movePrompt.trim()) {
                                setSubPanel(null);
                                onRunImageAction({ kind: "move-subject", instruction: movePrompt.trim(), model: activeImgModel || undefined });
                                setMovePrompt("");
                            }
                        }}
                    />
                    <div className="lovart-tool-footer" style={{ justifyContent: "flex-end" }}>
                        <button
                            type="button"
                            className="lovart-white-pill-btn"
                            disabled={!movePrompt.trim()}
                            onClick={() => {
                                if (!movePrompt.trim()) return;
                                setSubPanel(null);
                                onRunImageAction({ kind: "move-subject", instruction: movePrompt.trim(), model: activeImgModel || undefined });
                                setMovePrompt("");
                            }}
                        >
                            <Sparkles size={12} /> 智能移位
                        </button>
                    </div>
                </div>
            )}

            {subPanel === "upscale" && (
                <div className="lovart-tool-popover" role="dialog" aria-label="变清晰">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <Maximize2 size={14} /> 画质增强 / 变清晰
                        </span>
                        <div className="lovart-tool-popover-actions">
                            <InlineModelSelect config={config} models={imageModels} value={activeImgModel} onChange={onSelectImageModel} />
                            <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                                <X size={13} />
                            </button>
                        </div>
                    </div>
                    <div className="lovart-tool-section-label">
                        <span>AI 高频细节重绘</span>
                    </div>
                    <div className="lovart-chip-grid" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                        <button
                            type="button"
                            className="lovart-white-pill-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "upscale", engine: "ai", scale: 2, model: activeImgModel || undefined });
                            }}
                        >
                            <Sparkles size={12} /> AI 细节重绘 2x
                        </button>
                        <button
                            type="button"
                            className="lovart-chip-btn"
                            style={{ justifyContent: "center" }}
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "upscale", engine: "ai", scale: 4, model: activeImgModel || undefined });
                            }}
                        >
                            <Sparkles size={12} /> AI 超清重绘 4x
                        </button>
                    </div>
                    <div className="lovart-tool-section-label">
                        <span>本地即时超分（零消耗）</span>
                    </div>
                    <div className="lovart-chip-grid">
                        <button
                            type="button"
                            className="lovart-secondary-link-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "upscale", engine: "local", scale: 2 });
                            }}
                        >
                            本地锐化 2x
                        </button>
                        <button
                            type="button"
                            className="lovart-secondary-link-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "upscale", engine: "local", scale: 4 });
                            }}
                        >
                            本地超分 4x
                        </button>
                    </div>
                </div>
            )}

            {subPanel === "remove-bg" && (
                <div className="lovart-tool-popover" role="dialog" aria-label="去背景">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <UserCheck size={14} /> 发丝深度去背
                        </span>
                        <div className="lovart-tool-popover-actions">
                            <InlineModelSelect config={config} models={imageModels} value={activeImgModel} onChange={onSelectImageModel} />
                            <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                                <X size={13} />
                            </button>
                        </div>
                    </div>
                    <div className="lovart-tool-slider-row">
                        <span style={{ whiteSpace: "nowrap" }}>边缘容差</span>
                        <input type="range" min={12} max={90} value={removeBgTol} onChange={(e) => setRemoveBgTol(Number(e.target.value))} />
                        <span style={{ width: 26, textAlign: "right", color: "rgba(255,255,255,0.6)" }}>{removeBgTol}</span>
                    </div>
                    <div className="lovart-tool-footer">
                        <button
                            type="button"
                            className="lovart-secondary-link-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "remove-bg", engine: "local", tolerance: removeBgTol });
                            }}
                        >
                            本地极速抠图
                        </button>
                        <button
                            type="button"
                            className="lovart-white-pill-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "remove-bg", engine: "ai", model: activeImgModel || undefined });
                            }}
                        >
                            <Sparkles size={12} /> AI 发丝抠图
                        </button>
                    </div>
                </div>
            )}

            {subPanel === "split-layers" && (
                <div className="lovart-tool-popover is-wide" role="dialog" aria-label="拆分图层">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <Layers size={14} /> 拆分独立图层
                        </span>
                        <div className="lovart-tool-popover-actions">
                            <InlineModelSelect config={config} models={imageModels} value={activeImgModel} onChange={onSelectImageModel} />
                            <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                                <X size={13} />
                            </button>
                        </div>
                    </div>

                    <div className="lovart-seg-tabs" role="tablist" aria-label="拆层模式">
                        <button type="button" role="tab" aria-selected={splitTab === "auto"} className={`lovart-seg-tab ${splitTab === "auto" ? "is-active" : ""}`} onClick={() => setSplitTab("auto")}>
                            <Sparkles size={12} /> 自动拆分
                        </button>
                        <button type="button" role="tab" aria-selected={splitTab === "custom"} className={`lovart-seg-tab ${splitTab === "custom" ? "is-active" : ""}`} onClick={() => setSplitTab("custom")}>
                            <Layers size={12} /> 自定义拆分
                        </button>
                    </div>

                    {splitTab === "auto" ? (
                        <>
                            <div className="lovart-tool-section-label">
                                <span>自动拆分粒度</span>
                            </div>
                            <div className="lovart-chip-grid">
                                {(
                                    [
                                        ["auto", "智能识别 (多元素)"],
                                        ["2", "前后 2 层"],
                                        ["3", "3 层"],
                                        ["4", "4 层"],
                                        ["5", "5 层"],
                                    ] as const
                                ).map(([val, label]) => (
                                    <button key={val} type="button" className={`lovart-chip-btn ${autoSplitCount === val ? "is-active" : ""}`} onClick={() => setAutoSplitCount(val)}>
                                        {label}
                                    </button>
                                ))}
                            </div>
                            <input
                                className="lovart-tool-input"
                                value={autoSplitNote}
                                onChange={(e) => setAutoSplitNote(e.target.value)}
                                placeholder="补充拆分说明（可选，如：把主文字与徽章各自拆成透明层）"
                            />
                            <label className="lovart-tool-check-row">
                                <input type="checkbox" checked={splitIncludeBg} onChange={(e) => setSplitIncludeBg(e.target.checked)} />
                                <span>同步修补并保留纯净背景底图层</span>
                            </label>
                            <div className="lovart-tool-footer">
                                <div className="lovart-tool-footer-secondary">
                                    <button
                                        type="button"
                                        className="lovart-secondary-link-btn"
                                        onClick={() => {
                                            setSubPanel(null);
                                            onRunImageAction({ kind: "split-layers", engine: "local" });
                                        }}
                                    >
                                        本地极速前后景
                                    </button>
                                    <button
                                        type="button"
                                        className="lovart-secondary-link-btn"
                                        onClick={() => {
                                            setSubPanel(null);
                                            onRunImageAction({ kind: "split-layers", engine: "studio" });
                                        }}
                                        title="进入专业独立分层工作台进行像素级坐标精修"
                                    >
                                        专业拆层台 ↗
                                    </button>
                                </div>
                                <button
                                    type="button"
                                    className="lovart-white-pill-btn"
                                    onClick={() => {
                                        setSubPanel(null);
                                        onRunImageAction({
                                            kind: "split-layers",
                                            engine: "ai",
                                            mode: "auto",
                                            count: autoSplitCount,
                                            includeBackground: splitIncludeBg,
                                            note: autoSplitNote.trim() || undefined,
                                            model: activeImgModel || undefined,
                                        });
                                    }}
                                >
                                    <Sparkles size={12} /> 开始自动拆层
                                </button>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="lovart-tool-section-label">
                                <span>待提取图层对象（已选 {customTargets.length} 项）</span>
                                <span style={{ opacity: 0.7 }}>支持回车或逗号连续添加</span>
                            </div>
                            <div className="lovart-tool-tags">
                                {customTargets.map((item) => (
                                    <span key={item} className="lovart-tool-tag">
                                        <span>{item}</span>
                                        <button type="button" onClick={() => setCustomTargets((prev) => prev.filter((t) => t !== item))} aria-label={`移除 ${item}`}>
                                            <X size={11} />
                                        </button>
                                    </span>
                                ))}
                            </div>
                            <div style={{ display: "flex", gap: 6 }}>
                                <input
                                    className="lovart-tool-input"
                                    value={customTargetDraft}
                                    onChange={(e) => setCustomTargetDraft(e.target.value)}
                                    placeholder="输入要单独拆出的元素，如：黄色星爆徽标、咖啡杯、小狐狸"
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && customTargetDraft.trim()) {
                                            e.preventDefault();
                                            addCustomTargetsFromDraft(customTargetDraft);
                                        }
                                    }}
                                />
                                <button
                                    type="button"
                                    className="lovart-chip-btn"
                                    style={{ height: 32, flexShrink: 0 }}
                                    onClick={() => addCustomTargetsFromDraft(customTargetDraft)}
                                >
                                    <Plus size={12} /> 添加
                                </button>
                            </div>
                            <div className="lovart-chip-grid">
                                {["文字标题", "黄色徽标", "核心主角", "咖啡杯", "装饰元素"].map((preset) => (
                                    <button
                                        key={preset}
                                        type="button"
                                        className={`lovart-chip-btn ${customTargets.includes(preset) ? "is-active" : ""}`}
                                        style={{ height: 24, fontSize: 11 }}
                                        onClick={() => {
                                            setCustomTargets((prev) =>
                                                prev.includes(preset) ? prev.filter((t) => t !== preset) : prev.length < 6 ? [...prev, preset] : prev,
                                            );
                                        }}
                                    >
                                        {preset}
                                    </button>
                                ))}
                            </div>
                            <label className="lovart-tool-check-row">
                                <input type="checkbox" checked={splitIncludeBg} onChange={(e) => setSplitIncludeBg(e.target.checked)} />
                                <span>移除以上元素后额外生成纯净背景底图层</span>
                            </label>
                            <div className="lovart-tool-footer" style={{ justifyContent: "flex-end" }}>
                                <button
                                    type="button"
                                    className="lovart-white-pill-btn"
                                    disabled={customTargets.length === 0 && !customTargetDraft.trim()}
                                    onClick={() => {
                                        const pending = parseCustomSplitTargets(customTargetDraft);
                                        const finalTargets = Array.from(new Set([...customTargets, ...pending])).slice(0, 6);
                                        if (!finalTargets.length) return;
                                        setCustomTargets(finalTargets);
                                        setCustomTargetDraft("");
                                        setSubPanel(null);
                                        onRunImageAction({
                                            kind: "split-layers",
                                            engine: "ai",
                                            mode: "custom",
                                            targets: finalTargets,
                                            includeBackground: splitIncludeBg,
                                            model: activeImgModel || undefined,
                                        });
                                    }}
                                >
                                    <Sparkles size={12} />
                                    {(() => {
                                        const pending = parseCustomSplitTargets(customTargetDraft);
                                        const totalTargets = new Set([...customTargets, ...pending]).size;
                                        const totalLayers = totalTargets + (splitIncludeBg ? 1 : 0);
                                        return `拆分为 ${totalLayers} 个独立图层`;
                                    })()}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}

            {subPanel === "vectorize" && (
                <div className="lovart-tool-popover is-wide" role="dialog" aria-label="矢量化 SVG">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <Sparkles size={14} /> 矢量化转 SVG
                        </span>
                        <div className="lovart-tool-popover-actions">
                            <InlineModelSelect config={config} models={imageModels} value={activeImgModel} onChange={onSelectImageModel} />
                            <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                                <X size={13} />
                            </button>
                        </div>
                    </div>
                    <div className="lovart-tool-section-label">
                        <span>本地即时描摹 (Rust VTracer WASM)</span>
                    </div>
                    <div className="lovart-chip-grid">
                        <button
                            type="button"
                            className="lovart-chip-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "vectorize", mode: "vtracer", preset: "lineart", colors: 2 });
                            }}
                            title="仅分离深色线条与边缘轮廓，不糊成实心黑剪影"
                        >
                            提取线稿 (纯线条)
                        </button>
                        <button
                            type="button"
                            className="lovart-chip-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "vectorize", mode: "vtracer", preset: "poster", colors: 10 });
                            }}
                        >
                            镂空分色 (10色)
                        </button>
                        <button
                            type="button"
                            className="lovart-chip-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "vectorize", mode: "vtracer", preset: "photo", colors: 20 });
                            }}
                        >
                            全彩分层 (20色)
                        </button>
                        <button
                            type="button"
                            className="lovart-chip-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "vectorize", mode: "vtracer", preset: "bw", colors: 2 });
                            }}
                        >
                            黑白剪影
                        </button>
                    </div>
                    <div className="lovart-tool-footer" style={{ justifyContent: "flex-end" }}>
                        <button
                            type="button"
                            className="lovart-white-pill-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "vectorize", mode: "ai", preset: "poster", colors: 10, model: activeImgModel || undefined });
                            }}
                        >
                            <Sparkles size={12} /> AI 扁平重绘转 SVG
                        </button>
                    </div>
                </div>
            )}

            {subPanel === "gif" && (
                <div className="lovart-tool-popover is-wide" role="dialog" aria-label="GIF 动图">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <Film size={14} /> GIF 动图生成
                        </span>
                        <div className="lovart-tool-popover-actions">
                            <InlineModelSelect
                                config={config}
                                models={gifTab === "ai" ? imageModels : undefined}
                                value={activeImgModel}
                                onChange={onSelectImageModel}
                                title="选择生成 GIF 的 Image 模型"
                            />
                            <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                                <X size={13} />
                            </button>
                        </div>
                    </div>

                    <div className="lovart-seg-tabs" role="tablist" aria-label="GIF 生成方式">
                        <button type="button" role="tab" aria-selected={gifTab === "ai"} className={`lovart-seg-tab ${gifTab === "ai" ? "is-active" : ""}`} onClick={() => setGifTab("ai")}>
                            <Sparkles size={12} /> AI Image 生成 GIF
                        </button>
                        <button type="button" role="tab" aria-selected={gifTab === "local"} className={`lovart-seg-tab ${gifTab === "local" ? "is-active" : ""}`} onClick={() => setGifTab("local")}>
                            <Film size={12} /> 本地极速动效
                        </button>
                    </div>

                    {gifTab === "ai" ? (
                        <>
                            <div className="lovart-tool-section-label">
                                <span>动作风格预设</span>
                            </div>
                            <div className="lovart-chip-grid">
                                {(
                                    [
                                        ["生动微动", "主角表情眨眼微笑、周边元素柔和律动循环"],
                                        ["招手互动", "主角欢快挥手眨眼互动，装饰元素弹性跳动"],
                                        ["呼吸闪光", "主体轻盈呼吸起伏，高光线条与气氛灯闪烁"],
                                        ["镜头推拉", "电影感微距推拉与主体微动态循环"],
                                    ] as const
                                ).map(([presetLabel, presetDesc]) => (
                                    <button
                                        key={presetLabel}
                                        type="button"
                                        className={`lovart-chip-btn ${gifMotionPreset === presetLabel ? "is-active" : ""}`}
                                        onClick={() => {
                                            setGifMotionPreset(presetLabel);
                                            if (!gifPrompt.trim()) setGifPrompt(presetDesc);
                                        }}
                                    >
                                        {presetLabel}
                                    </button>
                                ))}
                            </div>
                            <input
                                className="lovart-tool-input"
                                value={gifPrompt}
                                onChange={(e) => setGifPrompt(e.target.value)}
                                placeholder="描述动图动作（如：小狐狸开心挥手眨眼，咖啡冒热气）"
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        setSubPanel(null);
                                        onRunImageAction({
                                            kind: "gif",
                                            mode: "ai-gif",
                                            motionPreset: gifMotionPreset,
                                            prompt: gifPrompt.trim() || undefined,
                                            model: activeImgModel || undefined,
                                        });
                                    }
                                }}
                            />
                            <div className="lovart-tool-footer">
                                {videoModels && videoModels.length > 0 ? (
                                    <button
                                        type="button"
                                        className="lovart-secondary-link-btn"
                                        onClick={() => {
                                            setSubPanel(null);
                                            onRunImageAction({ kind: "gif", mode: "video", prompt: gifPrompt.trim() || undefined, model: activeVidModel || undefined });
                                        }}
                                    >
                                        AI 5s 视频
                                    </button>
                                ) : (
                                    <span style={{ fontSize: 11, color: "rgba(255,255,255,0.45)" }}>由 Image 模型直出动画或智能补帧输出 .GIF</span>
                                )}
                                <button
                                    type="button"
                                    className="lovart-white-pill-btn"
                                    onClick={() => {
                                        setSubPanel(null);
                                        onRunImageAction({
                                            kind: "gif",
                                            mode: "ai-gif",
                                            motionPreset: gifMotionPreset,
                                            prompt: gifPrompt.trim() || undefined,
                                            model: activeImgModel || undefined,
                                        });
                                    }}
                                >
                                    <Sparkles size={12} /> AI 生成 .GIF 动图
                                </button>
                            </div>
                        </>
                    ) : (
                        <div className="lovart-chip-grid" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                            <button
                                type="button"
                                className="lovart-chip-btn"
                                style={{ justifyContent: "center" }}
                                onClick={() => {
                                    setSubPanel(null);
                                    onRunImageAction({ kind: "gif", mode: "gif-pulse" });
                                }}
                            >
                                微呼吸 .GIF
                            </button>
                            <button
                                type="button"
                                className="lovart-chip-btn"
                                style={{ justifyContent: "center" }}
                                onClick={() => {
                                    setSubPanel(null);
                                    onRunImageAction({ kind: "gif", mode: "gif-shimmer" });
                                }}
                            >
                                扫光 .GIF
                            </button>
                            <button
                                type="button"
                                className="lovart-chip-btn"
                                style={{ justifyContent: "center" }}
                                onClick={() => {
                                    setSubPanel(null);
                                    onRunImageAction({ kind: "gif", mode: "gif-pan" });
                                }}
                            >
                                推镜 .GIF
                            </button>
                        </div>
                    )}
                </div>
            )}

            {subPanel === "color" && (
                <div className="lovart-tool-popover" role="dialog" aria-label="调色">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <SlidersHorizontal size={14} /> 实时色彩调整
                        </span>
                        <button
                            type="button"
                            className="lovart-tool-popover-close"
                            onClick={() => {
                                setSubPanel(null);
                                onPreviewColorState?.(null);
                                onPreviewColor?.(null);
                            }}
                            aria-label="关闭"
                        >
                            <X size={13} />
                        </button>
                    </div>
                    <div className="lovart-chip-grid">
                        {(
                            [
                                ["胶片暖调", { brightness: 103, contrast: 108, saturation: 108, warmth: 18 }],
                                ["冷清高奢", { brightness: 98, contrast: 112, saturation: 82, warmth: -18 }],
                                ["通透提亮", { brightness: 112, contrast: 104, saturation: 110, warmth: 4 }],
                                ["质感黑白", { brightness: 104, contrast: 128, saturation: 0, warmth: 0 }],
                            ] as const
                        ).map(([label, preset]) => (
                            <button
                                key={label}
                                type="button"
                                className="lovart-chip-btn"
                                style={{ height: 24, fontSize: 11 }}
                                onClick={() => {
                                    setColorState({ ...preset });
                                    onPreviewColorState?.({ ...preset });
                                }}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                    {(
                        [
                            ["brightness", "曝光", 50, 150],
                            ["contrast", "对比", 50, 150],
                            ["saturation", "饱和", 0, 200],
                            ["warmth", "色温", -40, 40],
                        ] as const
                    ).map(([key, label, min, max]) => (
                        <label key={key} className="lovart-tool-slider-row">
                            <span style={{ width: 32 }}>{label}</span>
                            <input
                                type="range"
                                min={min}
                                max={max}
                                value={colorState[key]}
                                onChange={(e) => {
                                    const next = { ...colorState, [key]: Number(e.target.value) };
                                    setColorState(next);
                                    onPreviewColorState?.(next);
                                    if (!onPreviewColorState) {
                                        onPreviewColor?.(`brightness(${next.brightness}%) contrast(${next.contrast}%) saturate(${next.saturation}%)`);
                                    }
                                }}
                            />
                            <span style={{ width: 28, textAlign: "right", opacity: 0.65 }}>{colorState[key]}</span>
                        </label>
                    ))}
                    <div className="lovart-tool-footer" style={{ justifyContent: "flex-end" }}>
                        <button
                            type="button"
                            className="lovart-secondary-link-btn"
                            onClick={() => {
                                setColorState({ brightness: 100, contrast: 100, saturation: 100, warmth: 0 });
                                onPreviewColorState?.(null);
                                onPreviewColor?.(null);
                            }}
                        >
                            重置
                        </button>
                        <button
                            type="button"
                            className="lovart-white-pill-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onPreviewColorState?.(null);
                                onPreviewColor?.(null);
                                onRunImageAction({ kind: "color", ...colorState });
                            }}
                        >
                            应用调色
                        </button>
                    </div>
                </div>
            )}

            {subPanel === "mockup" && (
                <div className="lovart-tool-popover is-wide" role="dialog" aria-label="实物效果">
                    <div className="lovart-tool-popover-head">
                        <span className="lovart-tool-popover-title">
                            <Shirt size={14} /> 实物效果 · AI 商业样机
                            <InlineModelSelect config={config} models={imageModels} value={activeImgModel} onChange={onSelectImageModel} title="选择生成实物样机的 AI 图像模型" />
                        </span>
                        <button type="button" className="lovart-tool-popover-close" onClick={() => setSubPanel(null)} aria-label="关闭">
                            <X size={13} />
                        </button>
                    </div>
                    <p style={{ margin: "0 0 8px", fontSize: 11.5, color: "rgba(255,255,255,0.68)", lineHeight: 1.45 }}>
                        像 Lovart 一样将当前平面作品/Logo 一键融入真实商拍载体与自然褶皱光影中；也可指定画布中另一张实物照作为载体。
                    </p>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6, marginBottom: 8 }}>
                        {BUILTIN_MOCKUP_PRESETS.map((preset) => {
                            const selectedPreset = !mockupBaseId && mockupPresetId === preset.id;
                            return (
                                <button
                                    key={preset.id}
                                    type="button"
                                    className={`lovart-chip-btn ${selectedPreset ? "is-active" : ""}`}
                                    style={{ height: "auto", padding: "6px 8px", alignItems: "flex-start", textAlign: "left", flexDirection: "column", gap: 2 }}
                                    onClick={() => {
                                        setMockupBaseId("");
                                        setMockupPresetId(preset.id);
                                    }}
                                >
                                    <span style={{ fontSize: 11.5, fontWeight: 600 }}>{preset.label}</span>
                                    <span style={{ fontSize: 10, opacity: 0.68 }}>{preset.subtitle}</span>
                                </button>
                            );
                        })}
                    </div>
                    {(canvasImages || []).filter((c) => c.id !== element.id).length > 0 ? (
                        <label style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 8, fontSize: 11, color: "rgba(255,255,255,0.72)" }}>
                            <span>或指定画布已有照片作载体底图（可选）：</span>
                            <select
                                value={mockupBaseId}
                                onChange={(e) => setMockupBaseId(e.target.value)}
                                style={{ height: 28, borderRadius: 8, border: "1px solid rgba(255,255,255,0.12)", background: "rgba(255,255,255,0.06)", color: "#fff", fontSize: 11.5, padding: "0 8px" }}
                            >
                                <option value="" style={{ background: "#18181b" }}>
                                    AI 自动构建高质感商业实景载体
                                </option>
                                {(canvasImages || [])
                                    .filter((c) => c.id !== element.id)
                                    .map((img, i) => (
                                        <option key={img.id} value={img.id} style={{ background: "#18181b" }}>
                                            使用画布载体 {i + 1}：{img.name || `${Math.round(img.width)}×${Math.round(img.height)}`}
                                        </option>
                                    ))}
                            </select>
                        </label>
                    ) : null}
                    <input
                        className="lovart-tool-input"
                        placeholder="补充材质/颜色/光影要求（可选，如：黑色落肩T恤、清晨木桌自然光）"
                        value={mockupNote}
                        onChange={(e) => setMockupNote(e.target.value)}
                    />
                    <div className="lovart-tool-footer" style={{ justifyContent: "space-between" }}>
                        <button
                            type="button"
                            className="lovart-secondary-link-btn"
                            onClick={() => {
                                setSubPanel(null);
                                onRunImageAction({ kind: "mockup", mode: "modal", presetId: mockupPresetId });
                            }}
                        >
                            高级精调合成
                        </button>
                        <button
                            type="button"
                            className="lovart-white-pill-btn"
                            onClick={() => {
                                const note = mockupNote.trim();
                                setSubPanel(null);
                                onRunImageAction({
                                    kind: "mockup",
                                    mode: "ai-scene",
                                    presetId: mockupPresetId,
                                    baseElementId: mockupBaseId || undefined,
                                    customNote: note || undefined,
                                    model: activeImgModel || undefined,
                                });
                            }}
                        >
                            生成 AI 实物效果
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

export function ArtTouchEditOverlay({
    left,
    top,
    width,
    height,
    pins,
    onAddPin,
    onUpdatePin,
    onRemovePin,
    onSubmit,
    onCancel,
    submitting,
    config,
    imageModels,
    selectedImageModel,
    onSelectImageModel,
}: {
    left: number;
    top: number;
    width: number;
    height: number;
    pins: ArtTouchPin[];
    onAddPin: (xPct: number, yPct: number) => void;
    onUpdatePin: (id: string, instruction: string) => void;
    onRemovePin: (id: string) => void;
    onSubmit: (model?: string) => void;
    onCancel: () => void;
    submitting: boolean;
    config?: AiConfig;
    imageModels?: string[];
    selectedImageModel?: string;
    onSelectImageModel?: (model: string) => void;
}) {
    const activeModel = selectedImageModel && imageModels?.includes(selectedImageModel) ? selectedImageModel : imageModels?.[0] || "";
    return (
        <div
            className="lovart-touch-edit-layer"
            style={{ left, top, width, height }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
                e.stopPropagation();
                if (e.target !== e.currentTarget) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const xPct = Math.round(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100);
                const yPct = Math.round(((e.clientY - rect.top) / Math.max(1, rect.height)) * 100);
                onAddPin(xPct, yPct);
            }}
        >
            <div className="lovart-touch-banner">
                <MousePointerClick size={13} />
                <span>精准编辑：点击图片任意位置打点，描述局部修改要求</span>
                <button type="button" onClick={onCancel} aria-label="退出精准编辑">
                    <X size={13} />
                </button>
            </div>

            {pins.map((pin) => {
                const flipLeft = pin.xPct > 60;
                const shiftUp = pin.yPct > 80;
                return (
                    <div key={pin.id} className="lovart-touch-pin-anchor" style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%` }} onClick={(e) => e.stopPropagation()}>
                        <span className="lovart-touch-pin-badge">{pin.index}</span>
                        <div
                            className="lovart-touch-pin-card"
                            style={{
                                position: flipLeft || shiftUp ? "absolute" : "relative",
                                ...(flipLeft ? { right: 30 } : { left: flipLeft || shiftUp ? 30 : undefined }),
                                ...(shiftUp ? { bottom: 26 } : {}),
                            }}
                        >
                            <input
                                autoFocus
                                value={pin.instruction}
                                onChange={(e) => onUpdatePin(pin.id, e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" && !submitting && pins.some((p) => p.instruction.trim())) onSubmit(activeModel || undefined);
                                }}
                                placeholder={`点 #${pin.index} 要怎么改？`}
                            />
                            <button type="button" onClick={() => onRemovePin(pin.id)} aria-label="删除标记点">
                                <X size={12} />
                            </button>
                        </div>
                    </div>
                );
            })}

            {pins.length > 0 ? (
                <div
                    className="lovart-touch-submit-bar"
                    style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "5px 7px",
                        borderRadius: 999,
                        background: "rgba(26,26,30,0.94)",
                        backdropFilter: "blur(16px)",
                        border: "1px solid rgba(255,255,255,0.12)",
                        boxShadow: "0 12px 32px rgba(0,0,0,0.62)",
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <InlineModelSelect config={config} models={imageModels} value={activeModel} onChange={onSelectImageModel} />
                    <button type="button" className="lovart-white-pill-btn" style={{ whiteSpace: "nowrap", flexShrink: 0 }} disabled={submitting} onClick={() => onSubmit(activeModel || undefined)}>
                        {submitting ? "正在精准重绘..." : `提交精准修改 (${pins.length} 处)`}
                    </button>
                </div>
            ) : null}
        </div>
    );
}

export function ArtCropOverlay({
    left,
    top,
    width,
    height,
    naturalWidth,
    naturalHeight,
    onApply,
    onCancel,
}: {
    left: number;
    top: number;
    width: number;
    height: number;
    naturalWidth: number;
    naturalHeight: number;
    onApply: (rect: ImageCropRect) => void;
    onCancel: () => void;
}) {
    const [aspectPreset, setAspectPreset] = useState<"free" | "1:1" | "4:3" | "3:4" | "16:9" | "9:16">("free");
    const [box, setBox] = useState<ImageCropRect>({ x: 0.08, y: 0.08, width: 0.84, height: 0.84 });
    const dragState = useRef<{ kind: "move" | "resize"; grip?: CropGrip; startX: number; startY: number; startBox: ImageCropRect } | null>(null);

    const selectPreset = (preset: typeof aspectPreset) => {
        setAspectPreset(preset);
        if (preset === "free") return;
        const [rw, rh] = preset.split(":").map(Number);
        if (rw && rh) {
            setBox(centeredAspectSelection({ width: Math.max(1, naturalWidth), height: Math.max(1, naturalHeight) }, rw / rh));
        }
    };

    const pxInfo = resolveCropPixels({ width: Math.max(1, naturalWidth), height: Math.max(1, naturalHeight) }, box);

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const d = dragState.current;
        if (!d) return;
        const dx = (e.clientX - d.startX) / Math.max(1, width);
        const dy = (e.clientY - d.startY) / Math.max(1, height);
        if (d.kind === "move") {
            setBox(translateSelection(d.startBox, dx, dy));
        } else if (d.grip) {
            setBox(resizeSelection(d.startBox, d.grip, dx, dy, aspectPreset !== "free"));
        }
    };

    const grips: Array<{ grip: CropGrip; style: React.CSSProperties; cursor: string }> = [
        { grip: [-1, -1], style: { left: -5, top: -5 }, cursor: "nwse-resize" },
        { grip: [1, -1], style: { right: -5, top: -5 }, cursor: "nesw-resize" },
        { grip: [-1, 1], style: { left: -5, bottom: -5 }, cursor: "nesw-resize" },
        { grip: [1, 1], style: { right: -5, bottom: -5 }, cursor: "nwse-resize" },
        { grip: [0, -1], style: { left: "calc(50% - 5px)", top: -5 }, cursor: "ns-resize" },
        { grip: [0, 1], style: { left: "calc(50% - 5px)", bottom: -5 }, cursor: "ns-resize" },
        { grip: [-1, 0], style: { left: -5, top: "calc(50% - 5px)" }, cursor: "ew-resize" },
        { grip: [1, 0], style: { right: -5, top: "calc(50% - 5px)" }, cursor: "ew-resize" },
    ];

    return (
        <div
            className="lovart-touch-edit-layer"
            style={{ left, top, width, height, borderColor: "#38bdf8", background: "rgba(0,0,0,0.48)", cursor: "default" }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerMove={handlePointerMove}
            onPointerUp={() => {
                dragState.current = null;
            }}
            onClick={(e) => e.stopPropagation()}
        >
            <div className="lovart-touch-banner" style={{ background: "#0ea5e9", gap: 6 }}>
                <Crop size={13} />
                <span>拖拽裁切框 · {pxInfo.width}×{pxInfo.height}px</span>
                {(["free", "1:1", "4:3", "3:4", "16:9", "9:16"] as const).map((p) => (
                    <button
                        key={p}
                        type="button"
                        onClick={() => selectPreset(p)}
                        style={{
                            fontSize: 11,
                            padding: "1px 6px",
                            borderRadius: 999,
                            background: aspectPreset === p ? "#ffffff" : "rgba(0,0,0,0.22)",
                            color: aspectPreset === p ? "#0369a1" : "#ffffff",
                            fontWeight: aspectPreset === p ? 700 : 500,
                        }}
                    >
                        {p === "free" ? "自由" : p}
                    </button>
                ))}
                <button type="button" onClick={onCancel} aria-label="取消裁剪">
                    <X size={13} />
                </button>
            </div>

            <div
                style={{
                    position: "absolute",
                    left: `${box.x * 100}%`,
                    top: `${box.y * 100}%`,
                    width: `${box.width * 100}%`,
                    height: `${box.height * 100}%`,
                    border: "2px solid #ffffff",
                    boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.45)",
                    cursor: "move",
                    boxSizing: "border-box",
                }}
                onPointerDown={(e) => {
                    e.stopPropagation();
                    (e.currentTarget.parentElement as HTMLElement)?.setPointerCapture?.(e.pointerId);
                    dragState.current = { kind: "move", startX: e.clientX, startY: e.clientY, startBox: box };
                }}
            >
                {grips.map(({ grip, style, cursor }, i) => (
                    <span
                        key={i}
                        style={{
                            position: "absolute",
                            width: 10,
                            height: 10,
                            borderRadius: 2,
                            background: "#38bdf8",
                            border: "1.5px solid #ffffff",
                            cursor,
                            ...style,
                        }}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            (e.currentTarget.parentElement?.parentElement as HTMLElement)?.setPointerCapture?.(e.pointerId);
                            dragState.current = { kind: "resize", grip, startX: e.clientX, startY: e.clientY, startBox: box };
                        }}
                    />
                ))}
            </div>

            <div className="lovart-touch-submit-bar" style={{ display: "flex", gap: 8 }} onClick={(e) => e.stopPropagation()}>
                <button type="button" className="lovart-mini-tool" onClick={onCancel}>
                    取消
                </button>
                <button type="button" className="lovart-white-pill-btn" onClick={() => onApply(box)}>
                    确认裁剪
                </button>
            </div>
        </div>
    );
}

export function ArtEraseMaskOverlay({
    left,
    top,
    width,
    height,
    submitting,
    onSubmit,
    onCancel,
    config,
    imageModels,
    selectedImageModel,
    onSelectImageModel,
}: {
    left: number;
    top: number;
    width: number;
    height: number;
    submitting: boolean;
    onSubmit: (strokes: MaskStroke[], brushPrompt: string, displayW: number, displayH: number, engine?: "local" | "ai", model?: string) => void;
    onCancel: () => void;
    config?: AiConfig;
    imageModels?: string[];
    selectedImageModel?: string;
    onSelectImageModel?: (model: string) => void;
}) {
    const activeModel = selectedImageModel && imageModels?.includes(selectedImageModel) ? selectedImageModel : imageModels?.[0] || "";
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [strokes, setStrokes] = useState<MaskStroke[]>([]);
    const activeStrokeRef = useRef<MaskStroke | null>(null);
    const [brushSize, setBrushSize] = useState(28);
    const [eraseNote, setEraseNote] = useState("");

    const redraw = (list: MaskStroke[]) => {
        const c = canvasRef.current;
        if (!c) return;
        const ctx = c.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(239, 68, 68, 0.58)";
        ctx.fillStyle = "rgba(239, 68, 68, 0.58)";
        for (const s of list) {
            if (!s.points.length) continue;
            ctx.lineWidth = s.diameter;
            if (s.points.length === 1) {
                ctx.beginPath();
                ctx.arc(s.points[0]![0], s.points[0]![1], s.diameter / 2, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.beginPath();
                ctx.moveTo(s.points[0]![0], s.points[0]![1]);
                for (const [px, py] of s.points.slice(1)) ctx.lineTo(px, py);
                ctx.stroke();
            }
        }
    };

    const pointFromEvent = (e: React.PointerEvent<HTMLCanvasElement>): readonly [number, number] => {
        const r = e.currentTarget.getBoundingClientRect();
        return [Math.max(0, Math.min(r.width, e.clientX - r.left)), Math.max(0, Math.min(r.height, e.clientY - r.top))];
    };

    return (
        <div
            className="lovart-touch-edit-layer"
            style={{ left, top, width, height, cursor: "crosshair" }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
        >
            <div className="lovart-touch-banner" style={{ gap: 8 }}>
                <Eraser size={13} />
                <span>涂抹要消除的区域</span>
                <input
                    type="range"
                    min={10}
                    max={72}
                    value={brushSize}
                    onChange={(e) => setBrushSize(Number(e.target.value))}
                    style={{ width: 68 }}
                    title={`画笔粗细 ${brushSize}px`}
                />
                <button
                    type="button"
                    onClick={() => {
                        setStrokes([]);
                        redraw([]);
                    }}
                    style={{ fontSize: 11, padding: "2px 6px", borderRadius: 6, background: "rgba(255,255,255,0.12)" }}
                >
                    重画
                </button>
                <button type="button" onClick={onCancel} aria-label="退出涂抹消除">
                    <X size={13} />
                </button>
            </div>

            <canvas
                ref={canvasRef}
                width={Math.max(1, Math.round(width))}
                height={Math.max(1, Math.round(height))}
                style={{ width: "100%", height: "100%", display: "block", touchAction: "none" }}
                onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const pt = pointFromEvent(e);
                    const stroke: MaskStroke = { diameter: brushSize, erase: false, points: [pt] };
                    activeStrokeRef.current = stroke;
                    redraw([...strokes, stroke]);
                }}
                onPointerMove={(e) => {
                    if (!activeStrokeRef.current) return;
                    const pt = pointFromEvent(e);
                    activeStrokeRef.current = {
                        ...activeStrokeRef.current,
                        points: [...activeStrokeRef.current.points, pt],
                    };
                    redraw([...strokes, activeStrokeRef.current]);
                }}
                onPointerUp={() => {
                    if (!activeStrokeRef.current) return;
                    const finalized = [...strokes, activeStrokeRef.current];
                    activeStrokeRef.current = null;
                    setStrokes(finalized);
                    redraw(finalized);
                }}
            />

            {strokes.length > 0 ? (
                <div className="lovart-touch-submit-bar" style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 8px", borderRadius: 999, background: "rgba(24,24,27,0.92)", border: "1px solid rgba(255,255,255,0.14)" }} onClick={(e) => e.stopPropagation()}>
                    <InlineModelSelect config={config} models={imageModels} value={activeModel} onChange={onSelectImageModel} />
                    <input
                        value={eraseNote}
                        onChange={(e) => setEraseNote(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && !submitting) {
                                onSubmit(strokes, eraseNote.trim(), Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), "ai", activeModel || undefined);
                            }
                        }}
                        placeholder="补充说明（可选，如：去除背景杂物）"
                        style={{ width: 140, background: "transparent", border: 0, color: "#fff", fontSize: 12, outline: "none", paddingLeft: 6 }}
                    />
                    <button
                        type="button"
                        className="lovart-white-pill-btn"
                        disabled={submitting}
                        onClick={() => onSubmit(strokes, eraseNote.trim(), Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), "ai", activeModel || undefined)}
                    >
                        <Sparkles size={12} /> {submitting ? "AI 消除修补中..." : "AI 语义消除"}
                    </button>
                    <button
                        type="button"
                        className="lovart-pill-btn"
                        disabled={submitting}
                        onClick={() => onSubmit(strokes, eraseNote.trim(), Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), "local")}
                    >
                        本地快速修补
                    </button>
                </div>
            ) : null}
        </div>
    );
}

export function ArtCanvasContextMenu({ x, y, hasSelection, onAction }: { x: number; y: number; hasSelection: boolean; onAction: (action: string) => void }) {
    const [exportSubOpen, setExportSubOpen] = useState(false);

    const safeLeft = typeof window !== "undefined" ? Math.min(x, window.innerWidth - 220) : x;
    const safeTop = typeof window !== "undefined" ? Math.min(y, window.innerHeight - 460) : y;

    return (
        <div className="lovart-context-menu" role="menu" aria-label="画布右键菜单" style={{ left: safeLeft, top: Math.max(8, safeTop) }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <button type="button" disabled={!hasSelection} onClick={() => onAction("copy")}>
                <span>复制</span>
                <kbd>⌘C</kbd>
            </button>
            <button type="button" disabled={!hasSelection} onClick={() => onAction("cut")}>
                <span>剪切</span>
                <kbd>⌘X</kbd>
            </button>
            <button type="button" onClick={() => onAction("paste")}>
                <span>粘贴</span>
                <kbd>⌘V</kbd>
            </button>
            <button type="button" disabled={!hasSelection} onClick={() => onAction("duplicate")}>
                <span>创建副本</span>
                <kbd>⌘D</kbd>
            </button>

            <div className="art-popover-divider" />

            <button type="button" disabled={!hasSelection} onClick={() => onAction("bring-forward")}>
                <span>上移一层</span>
                <kbd>⌘]</kbd>
            </button>
            <button type="button" disabled={!hasSelection} onClick={() => onAction("send-backward")}>
                <span>下移一层</span>
                <kbd>⌘[</kbd>
            </button>
            <button type="button" disabled={!hasSelection} onClick={() => onAction("bring-front")}>
                <span>移动至顶层</span>
                <kbd>]</kbd>
            </button>
            <button type="button" disabled={!hasSelection} onClick={() => onAction("send-back")}>
                <span>移动至底层</span>
                <kbd>[</kbd>
            </button>
            <button type="button" disabled={!hasSelection} onClick={() => onAction("group")}>
                <span>创建编组</span>
                <kbd>⌘G</kbd>
            </button>
            <button type="button" disabled={!hasSelection} onClick={() => onAction("ungroup")}>
                <span>解除编组</span>
                <kbd>⌘⇧G</kbd>
            </button>
            <button type="button" onClick={() => onAction("auto-arrange")}>
                <span>自动整理</span>
                <kbd>⇧A</kbd>
            </button>

            <div className="art-popover-divider" />

            <button type="button" disabled={!hasSelection} onClick={() => onAction("merge-layers")}>
                <span>合并图层</span>
                <kbd>⌘E</kbd>
            </button>

            <div className="art-popover-divider" />

            <button type="button" disabled={!hasSelection} onClick={() => onAction("toggle-visible")}>
                <span>显示/隐藏</span>
                <kbd>⌘⇧H</kbd>
            </button>
            <button type="button" disabled={!hasSelection} onClick={() => onAction("toggle-lock")}>
                <span>锁定/解锁</span>
                <kbd>⌘⇧L</kbd>
            </button>

            <div className="art-popover-divider" />

            <div style={{ position: "relative" }} onMouseEnter={() => setExportSubOpen(true)} onMouseLeave={() => setExportSubOpen(false)}>
                <button type="button" onClick={() => onAction("export-png")}>
                    <span>导出</span>
                    <ChevronRight size={13} />
                </button>
                {exportSubOpen ? (
                    <div className="lovart-export-submenu">
                        <button type="button" onClick={() => onAction("export-png")}>
                            PNG 高清无损
                        </button>
                        <button type="button" onClick={() => onAction("export-jpeg")}>
                            JPG 图像
                        </button>
                        <button type="button" onClick={() => onAction("export-webp")}>
                            WEBP 图像
                        </button>
                        <button type="button" onClick={() => onAction("export-svg")}>
                            SVG 矢量稿
                        </button>
                        <button type="button" onClick={() => onAction("export-psd")}>
                            PSD 分层文件
                        </button>
                    </div>
                ) : null}
            </div>

            <div className="art-popover-divider" />

            <button type="button" className="is-danger" disabled={!hasSelection} onClick={() => onAction("delete")}>
                <span>删除</span>
                <kbd>⌫</kbd>
            </button>
        </div>
    );
}
