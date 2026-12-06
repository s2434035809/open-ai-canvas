import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Link, useBlocker, useOutletContext } from "react-router";
import { Button, Input, Slider } from "antd";
import { ArrowDown, ArrowUp, Check, Download, Eye, EyeOff, FileImage, FolderOpen, Grid2X2, Layers3, Maximize, Minus, Pencil, Plus, RotateCcw, Save, Send, Sparkles, Square, Trash2, Undo2, X } from "lucide-react";
import { IconButton } from "@/components/ui/base/buttons";
import { SegmentedControl } from "@/components/ui/base/segmented-control";
import { Select } from "@/components/ui/base/select";
import { Switch } from "@/components/ui/base/switch";
import { AppModal } from "@/components/ui/product/app-modal";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { StudioSideRail } from "@/pages/design/shell/studio-side-rail";
import { CapabilityBanner } from "@/pages/design/shared/capability-banner";
import { designModelOptionLabel } from "@/pages/design/shared/capabilities";
import type { DesignDocumentSummary } from "@/services/api/design";
import { assertLayersPixelBudget, safeLayersName, type LayersSettings } from "./layers-model";
import { downloadLayersBlob, hitTestLayer, paintLayers, type LayersRaster } from "./layers-media";
import { useLayersWorkspace } from "./use-layers-workspace";

import "./layers.css";

type AssetContext = { assets: InsertAssetPayload[]; removeAsset: (index: number) => void; clearAssets?: () => void; openAssetPicker?: () => void };
type Workspace = ReturnType<typeof useLayersWorkspace>;

function LayerStage({ workspace, openFile, openAssets }: { workspace: Workspace; openFile: () => void; openAssets: () => void }) {
    const { source, layers, preview, selectedId } = workspace;
    const viewportRef = useRef<HTMLDivElement>(null),
        canvasRef = useRef<HTMLCanvasElement>(null);
    const [viewport, setViewport] = useState({ width: 600, height: 600 });
    const [zoom, setZoom] = useState(1),
        [fit, setFit] = useState(true),
        [checker, setChecker] = useState(true);
    const dragRef = useRef<{ pointerId: number; id: string; startX: number; startY: number; x: number; y: number } | null>(null);
    const selection = layers.find((layer) => layer.id === selectedId && !layer.deleted);
    const fitScale = source ? Math.min(1, Math.max(0.01, (viewport.width - 64) / source.width), Math.max(0.01, (viewport.height - 150) / source.height)) : 1;
    const scale = fit ? fitScale : zoom;
    const changeZoom = (value: number) => {
        setZoom(Math.max(0.05, Math.min(4, value)));
        setFit(false);
    };
    useLayoutEffect(() => {
        const element = viewportRef.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => {
            if (entry) setViewport({ width: entry.contentRect.width, height: entry.contentRect.height });
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    useEffect(() => {
        setFit(true);
        setZoom(1);
    }, [source?.id]);
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !source || preview === "original") return;
        const context = canvas.getContext("2d");
        if (context) paintLayers(context, layers, source.width, source.height, preview === "single" ? selectedId : undefined);
    }, [source, layers, preview, selectedId]);
    useEffect(() => {
        const element = viewportRef.current;
        if (!element) return;
        const wheel = (event: WheelEvent) => {
            if (!source) return;
            event.preventDefault();
            changeZoom(scale * Math.exp(-event.deltaY * 0.0015));
        };
        element.addEventListener("wheel", wheel, { passive: false });
        return () => element.removeEventListener("wheel", wheel);
    }, [scale, source]);
    const point = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        return { x: (event.clientX - bounds.left) / scale, y: (event.clientY - bounds.top) / scale };
    };
    const pointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (preview !== "composite" || workspace.operation || workspace.saving || event.button !== 0) return;
        const location = point(event),
            layer = hitTestLayer(layers, location.x, location.y);
        if (!layer) return;
        workspace.setSelectedId(layer.id);
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = { pointerId: event.pointerId, id: layer.id, startX: location.x, startY: location.y, x: layer.x, y: layer.y };
    };
    const endDrag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (dragRef.current?.pointerId !== event.pointerId) return;
        dragRef.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    };
    return (
        <section className="design-layers-stage" aria-label="分层预览舞台">
            <div className="design-layers-stage-toolbar">
                <div className="design-layers-mode-pills" role="tablist" aria-label="预览方式">
                    <button type="button" role="tab" aria-selected={preview === "original"} className={preview === "original" ? "is-active" : ""} onClick={() => workspace.setPreview("original")}>
                        <FileImage size={13} aria-hidden />
                        <span>原图</span>
                    </button>
                    <button type="button" role="tab" aria-selected={preview === "composite"} className={preview === "composite" ? "is-active" : ""} disabled={!layers.length} onClick={() => workspace.setPreview("composite")}>
                        <Layers3 size={13} aria-hidden />
                        <span>合成预览</span>
                    </button>
                    <button type="button" role="tab" aria-selected={preview === "single"} className={preview === "single" ? "is-active" : ""} disabled={!selection} onClick={() => workspace.setPreview("single")}>
                        <Eye size={13} aria-hidden />
                        <span>单层预览</span>
                    </button>
                </div>
                {source ? (
                    <div className="design-layers-zoom">
                        <button type="button" className="design-layers-background-toggle" aria-pressed={checker} title={checker ? "切换为纯色底，检查图层边缘" : "切换为透明棋盘格，检查图层透明度"} onClick={() => setChecker((value) => !value)}>
                            <Grid2X2 size={13} aria-hidden="true" />
                            {checker ? "棋盘格" : "纯色底"}
                        </button>
                        <IconButton icon={Minus} size="sm" aria-label="缩小" onClick={() => changeZoom(scale / 1.2)} disabled={!source} />
                        <button
                            type="button"
                            onClick={() => {
                                setZoom(1);
                                setFit(false);
                            }}
                            disabled={!source}
                            aria-label="以原始尺寸显示"
                        >
                            {Math.round(scale * 100)}%
                        </button>
                        <IconButton icon={Plus} size="sm" aria-label="放大" onClick={() => changeZoom(scale * 1.2)} disabled={!source} />
                        <IconButton icon={Maximize} size="sm" aria-label="适应舞台" title="适应舞台" onClick={() => setFit(true)} disabled={!source} />
                    </div>
                ) : null}
            </div>
            <div
                ref={viewportRef}
                className="design-layers-viewport"
                onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                }}
                onDrop={(event) => {
                    event.preventDefault();
                    const file = event.dataTransfer.files[0];
                    if (file && !workspace.operation && !workspace.saving) void workspace.importFile(file);
                }}
            >
                {source ? (
                    <div className={`design-layers-artboard${checker ? " is-checkered" : ""}`} style={{ width: source.width * scale, height: source.height * scale }}>
                        {preview === "original" ? (
                            <img className="design-layers-original" src={source.dataUrl} alt={`原图：${source.name}`} draggable={false} />
                        ) : (
                            <canvas
                                ref={canvasRef}
                                width={source.width}
                                height={source.height}
                                aria-label={preview === "single" ? `单层预览：${selection?.name || "未选中图层"}` : "合成预览，点选并拖拽不透明区域移动图层"}
                                className="design-layers-composite"
                                onPointerDown={pointerDown}
                                onPointerMove={(event) => {
                                    const drag = dragRef.current;
                                    if (!drag || drag.pointerId !== event.pointerId || workspace.operation || workspace.saving) return;
                                    const location = point(event);
                                    workspace.updateLayer(drag.id, { x: Math.round(drag.x + location.x - drag.startX), y: Math.round(drag.y + location.y - drag.startY) });
                                }}
                                onPointerUp={endDrag}
                                onPointerCancel={endDrag}
                                onLostPointerCapture={() => {
                                    dragRef.current = null;
                                }}
                            />
                        )}
                        {preview === "composite" && selection ? (
                            <div className="design-layers-selection" aria-hidden style={{ left: selection.x * scale, top: selection.y * scale, width: selection.width * scale, height: selection.height * scale }}>
                                <span>{selection.name}</span>
                            </div>
                        ) : null}
                    </div>
                ) : (
                    <div className="design-layers-empty">
                        <Layers3 size={28} strokeWidth={1.6} className="design-layers-empty-glyph" aria-hidden />
                        <h2>开始图片分层</h2>
                        <p>上传图片或从资产中选择，分层完成后在这里调整图层</p>
                    </div>
                )}
            </div>
            {source ? (
                <div className="design-layers-stage-caption">
                    {preview === "single" && selection ? (
                        <>
                            <span>
                                {selection.name} · {selection.width} × {selection.height} · 非透明像素 {(selection.nontransparentRatio * 100).toFixed(1)}%
                            </span>
                            <button type="button" onClick={() => downloadLayersBlob(selection.blob, `${safeLayersName(selection.name)}.png`)}>
                                <Download size={13} /> 下载 PNG
                            </button>
                        </>
                    ) : (
                        <span>
                            {source.width} × {source.height}
                            {preview === "composite" ? " · 点选并拖拽图层，检查分离边缘" : " · 原图始终保留"}
                        </span>
                    )}
                </div>
            ) : null}
            <div className="design-layers-bottom-strip">
                <div className="design-layers-dock" role="toolbar" aria-label="分层素材工具">
                    <div className="design-layers-add-frame">
                        <button type="button" className="design-layers-add-btn" onClick={openFile} disabled={Boolean(workspace.operation)}>
                            <Plus size={16} />
                            <span>添加图片</span>
                        </button>
                    </div>
                    <button
                        type="button"
                        className="design-layers-dock-pill"
                        onClick={() => {
                            setFit(true);
                            if (source) workspace.setPreview(layers.length ? "composite" : "original");
                            void workspace.refreshHistory();
                        }}
                        title="刷新预览与历史"
                    >
                        <RotateCcw size={14} />
                        <span>刷新</span>
                    </button>
                    <button type="button" className="design-layers-dock-pill" onClick={openAssets} disabled={Boolean(workspace.operation)}>
                        <FolderOpen size={14} />
                        <span>资产库</span>
                    </button>
                </div>
            </div>
        </section>
    );
}

function LayerRow({ layer, index, total, workspace }: { layer: LayersRaster; index: number; total: number; workspace: Workspace }) {
    const [renaming, setRenaming] = useState(false),
        [name, setName] = useState(layer.name);
    const selected = workspace.selectedId === layer.id;
    const busy = Boolean(workspace.operation || workspace.saving);
    const rename = () => {
        if (name.trim()) workspace.updateLayer(layer.id, { name: name.trim() });
        else setName(layer.name);
        setRenaming(false);
    };
    useEffect(() => setName(layer.name), [layer.name]);
    return (
        <div className={`design-layers-row${selected ? " is-selected" : ""}${layer.deleted ? " is-deleted" : ""}`}>
            <div className="design-layers-row-main">
                <button type="button" className="design-layers-thumb is-checkered" aria-label={`选择${layer.name}`} onClick={() => workspace.setSelectedId(layer.id)} disabled={layer.deleted}>
                    <img src={layer.url} alt="" draggable={false} />
                </button>
                <div className="design-layers-layer-name">
                    {renaming ? (
                        <Input
                            size="small"
                            value={name}
                            maxLength={80}
                            autoFocus
                            disabled={busy}
                            onChange={(event) => setName(event.target.value)}
                            onBlur={rename}
                            onPressEnter={rename}
                            onKeyDown={(event) => {
                                if (event.key === "Escape") {
                                    setName(layer.name);
                                    setRenaming(false);
                                }
                            }}
                            aria-label="图层名称"
                        />
                    ) : (
                        <button
                            type="button"
                            onClick={() => workspace.setSelectedId(layer.id)}
                            onDoubleClick={() => {
                                if (!busy) setRenaming(true);
                            }}
                            title="双击重命名"
                        >
                            {layer.name}
                        </button>
                    )}
                    <span>{layer.deleted ? "已移除，可恢复" : `${layer.width} × ${layer.height}`}</span>
                </div>
                <IconButton icon={Pencil} size="sm" aria-label={`重命名${layer.name}`} onClick={() => setRenaming(true)} disabled={busy} />
                <IconButton
                    icon={layer.visible ? Eye : EyeOff}
                    size="sm"
                    aria-label={layer.visible ? `隐藏${layer.name}` : `显示${layer.name}`}
                    aria-pressed={layer.visible}
                    onClick={() => workspace.updateLayer(layer.id, { visible: !layer.visible })}
                    disabled={busy || layer.deleted}
                />
            </div>
            {selected || layer.deleted ? (
                <div className="design-layers-layer-controls">
                    {!layer.deleted ? (
                        <>
                            <div className="design-layers-opacity">
                                <span>不透明度</span>
                                <Slider min={0} max={100} value={Math.round(layer.opacity * 100)} onChange={(value) => workspace.updateLayer(layer.id, { opacity: value / 100 })} disabled={busy} aria-label="图层不透明度" />
                                <output>{Math.round(layer.opacity * 100)}%</output>
                            </div>
                            <div className="design-layers-offsets">
                                <label>
                                    X{" "}
                                    <input
                                        type="number"
                                        value={layer.x}
                                        step={1}
                                        onChange={(event) => {
                                            const value = Number(event.target.value);
                                            if (Number.isFinite(value)) workspace.updateLayer(layer.id, { x: value });
                                        }}
                                        disabled={busy}
                                    />
                                </label>
                                <label>
                                    Y{" "}
                                    <input
                                        type="number"
                                        value={layer.y}
                                        step={1}
                                        onChange={(event) => {
                                            const value = Number(event.target.value);
                                            if (Number.isFinite(value)) workspace.updateLayer(layer.id, { y: value });
                                        }}
                                        disabled={busy}
                                    />
                                </label>
                                <IconButton icon={ArrowUp} size="sm" aria-label="上移一层" disabled={index === total - 1 || busy} onClick={() => workspace.reorderLayer(layer.id, "up")} />
                                <IconButton icon={ArrowDown} size="sm" aria-label="下移一层" disabled={index === 0 || busy} onClick={() => workspace.reorderLayer(layer.id, "down")} />
                            </div>
                            <div className="design-layers-layer-actions">
                                <button
                                    type="button"
                                    onClick={() => {
                                        workspace.setSelectedId(layer.id);
                                        workspace.setPreview("single");
                                    }}
                                >
                                    <Eye size={13} />
                                    独奏
                                </button>
                                <button type="button" onClick={() => downloadLayersBlob(layer.blob, `${safeLayersName(layer.name)}.png`)}>
                                    <Download size={13} />
                                    PNG
                                </button>
                                <button type="button" disabled={busy} onClick={() => void workspace.sendLayerToEnhance(layer)}>
                                    <Sparkles size={13} />
                                    高清增强
                                </button>
                                <IconButton icon={Trash2} size="sm" aria-label={`移除${layer.name}`} onClick={() => workspace.updateLayer(layer.id, { deleted: true })} disabled={busy} />
                            </div>
                        </>
                    ) : (
                        <Button size="small" type="text" icon={<Undo2 size={13} />} onClick={() => workspace.updateLayer(layer.id, { deleted: false })} disabled={busy}>
                            恢复图层
                        </Button>
                    )}
                </div>
            ) : null}
        </div>
    );
}

export function DesignLayersModule() {
    const workspace = useLayersWorkspace();
    const assets = useOutletContext<AssetContext | undefined>();
    const fileRef = useRef<HTMLInputElement>(null);
    const [railCollapsed, setRailCollapsed] = useState(false),
        [mobileTab, setMobileTab] = useState<"preview" | "inspector">("preview"),
        [settingsOpen, setSettingsOpen] = useState(true);
    const [deleteTarget, setDeleteTarget] = useState<DesignDocumentSummary | null>(null);
    const [deleting, setDeleting] = useState(false);
    const operating = Boolean(workspace.operation),
        busy = operating || workspace.saving,
        hasLayers = workspace.layers.some((layer) => !layer.deleted);
    const blocker = useBlocker(({ currentLocation, nextLocation }) => !workspace.allowNavigation.current && workspace.dirty && currentLocation.pathname !== nextLocation.pathname);
    useEffect(() => {
        if (!workspace.dirty) return;
        const listener = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", listener);
        return () => window.removeEventListener("beforeunload", listener);
    }, [workspace.dirty]);
    useEffect(() => {
        if (!assets?.assets.length || workspace.operation || workspace.saving) return;
        const incoming = assets.assets.flatMap((item, index) => (item.kind === "image" ? [{ index, item }] : []));
        if (!incoming.length) {
            workspace.setError("请选择图片素材，图片分层暂不接收视频或音频；其他素材仍保留在素材栏");
            return;
        }
        const items = incoming.map(({ item }) => ({ kind: "image" as const, name: item.title, dataUrl: item.dataUrl, url: item.url, storageKey: item.storageKey, width: item.width, height: item.height, mimeType: item.mimeType }));
        // Transfer the whole batch; failed and later images are retained by the handoff queue.
        [...incoming].reverse().forEach(({ index }) => assets.removeAsset(index));
        void workspace.receiveItems(items);
    }, [assets?.assets, assets?.removeAsset, workspace.receiveItems, workspace.setError, workspace.operation, workspace.saving]);
    const openFile = () => {
            if (!busy) fileRef.current?.click();
        },
        openAssets = () => {
            if (!busy) assets?.openAssetPicker?.();
        };
    let pixelError = "";
    try {
        if (workspace.source && workspace.settings.count !== "auto") assertLayersPixelBudget(workspace.source.width, workspace.source.height, Number(workspace.settings.count));
    } catch (cause) {
        pixelError = cause instanceof Error ? cause.message : "超出图层处理上限";
    }
    const setSetting = <K extends keyof LayersSettings>(key: K, value: LayersSettings[K]) => workspace.setSettings((settings) => ({ ...settings, [key]: value }));
    return (
        <div className={`design-layers-workspace mobile-${mobileTab}`}>
            <input
                ref={fileRef}
                hidden
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void workspace.importFile(file);
                }}
            />
            <StudioSideRail title="图片分层" collapsed={railCollapsed} onCollapsedChange={setRailCollapsed} className="design-layers-rail">
                <span className="design-layers-caption">创作</span>
                <div className="design-layers-current">
                    <Layers3 size={15} />
                    <span>{workspace.source ? workspace.title : "当前分层项目"}</span>
                </div>
                <button type="button" className="design-layers-new-btn" onClick={() => void workspace.newProject()} disabled={busy}>
                    <Plus size={15} />
                    <span>新建分层项目</span>
                </button>
                <div className="design-layers-history-heading">
                    <span className="design-layers-caption">历史分层 ({workspace.history.length})</span>
                    <IconButton icon={RotateCcw} size="sm" aria-label="刷新历史分层" onClick={() => void workspace.refreshHistory()} />
                </div>
                {workspace.historyError ? (
                    <p className="design-layers-inline-error" role="alert">
                        {workspace.historyError}
                    </p>
                ) : null}
                {!workspace.history.length && !workspace.historyError ? <p className="design-layers-muted">保存后的分层项目会显示在这里。</p> : null}
                <nav aria-label="历史分层">
                    {workspace.history.map((item) => (
                        <div key={item.id} className={`design-layers-history-row${item.id === workspace.documentId ? " is-current" : ""}`}>
                            <Link className={item.id === workspace.documentId ? "is-current" : ""} to={`/plugins/design/layers/${item.id}`}>
                                <FileImage size={15} />
                                <span>
                                    {item.title}
                                    <small>{new Date(item.updatedAt).toLocaleDateString("zh-CN")}</small>
                                </span>
                            </Link>
                            <button type="button" className="design-layers-history-delete" aria-label={`删除分层项目 ${item.title}`} title="删除项目" disabled={busy || deleting} onClick={() => setDeleteTarget(item)}>
                                <Trash2 size={13} />
                            </button>
                        </div>
                    ))}
                </nav>
            </StudioSideRail>
            <div className="design-layers-center">
                <div className="design-layers-mobile-tabs">
                    <SegmentedControl
                        value={mobileTab}
                        onChange={setMobileTab}
                        block
                        options={[
                            { value: "preview", label: "预览画布" },
                            { value: "inspector", label: "参数与图层" },
                        ]}
                    />
                </div>
                {workspace.pendingCount ? (
                    <div className="design-layers-message">
                        <span>{workspace.pendingCount} 项素材待接收，当前项目会先保存</span>
                        <Button size="small" onClick={() => void workspace.receivePending()} disabled={busy}>
                            接收下一张
                        </Button>
                    </div>
                ) : null}
                {workspace.error ? (
                    <div className="design-layers-message is-error" role="alert">
                        <span>{workspace.error}</span>
                        <IconButton icon={X} size="sm" aria-label="关闭错误提示" onClick={() => workspace.setError("")} />
                    </div>
                ) : workspace.notice ? (
                    <div className="design-layers-message" role="status">
                        <Check size={14} />
                        <span>{workspace.notice}</span>
                    </div>
                ) : null}
                <LayerStage workspace={workspace} openFile={openFile} openAssets={openAssets} />
            </div>
            <aside className="design-layers-inspector" aria-label="图片分层检查器">
                <header>
                    <h1>
                        <span className="design-layers-title-badge" aria-hidden>
                            <Layers3 size={13} strokeWidth={2.2} />
                        </span>
                        图片分层
                    </h1>
                    <button type="button" className="design-layers-header-new" onClick={() => void workspace.newProject()} disabled={busy}>
                        <Plus size={13} />
                        <span>新建</span>
                    </button>
                </header>
                <div className="design-layers-inspector-body">
                    <label className="design-layers-field">
                        <span>项目名称</span>
                        <Input value={workspace.title} maxLength={120} onChange={(event) => workspace.setTitle(event.target.value)} disabled={busy} aria-label="项目名称" />
                    </label>
                    {workspace.source ? (
                        <div className="design-layers-source">
                            <img src={workspace.source.dataUrl} alt="原图缩略图" />
                            <div>
                                <strong>{workspace.source.name}</strong>
                                <span>
                                    {workspace.source.width} × {workspace.source.height}
                                </span>
                                <span>{(workspace.source.bytes / 1024 / 1024).toFixed(1)} MiB · 原图保留</span>
                            </div>
                        </div>
                    ) : null}
                    <details className="design-layers-settings" open={settingsOpen} onToggle={(event) => setSettingsOpen(event.currentTarget.open)}>
                        <summary>生成设置</summary>
                        <p className="design-layers-muted">AI 重建可编辑图层，原图会保留。</p>
                        {!workspace.specialistModels.length && workspace.genericModels.length > 0 ? (
                            <p className="design-layers-muted">当前使用系统通用图片模型逐层提取透明图层；可在下方调整图层数与拆分说明。</p>
                        ) : !(workspace.specialistModels.length > 0 || (workspace.settings.experimental && workspace.genericModels.length > 0)) ? (
                            <CapabilityBanner capability="image-tools-layer-decomposition" compact>
                                系统未配置专用分层协议。可联系管理员配置，或明确开启实验性通用图片模型提取。
                            </CapabilityBanner>
                        ) : null}
                        <CapabilityBanner capability="image" compact />
                        <label className="design-layers-field">
                            <span>引擎与模型{workspace.isSpecialist ? <em>专用分层协议</em> : null}</span>
                            <Select
                                ariaLabel="分层模型"
                                value={workspace.effectiveModel || undefined}
                                placeholder="请选择系统分层模型"
                                onChange={(value: string) => setSetting("model", value)}
                                disabled={busy}
                                options={[
                                    ...(workspace.specialistModels.length ? [{ label: "专用分层协议 · 推荐", options: workspace.specialistModels.map((model) => ({ value: model, label: designModelOptionLabel(workspace.config, model) })) }] : []),
                                    ...(workspace.settings.experimental && workspace.genericModels.length
                                        ? [{ label: "实验性通用图片模型", options: workspace.genericModels.map((model) => ({ value: model, label: designModelOptionLabel(workspace.config, model) })) }]
                                        : []),
                                ]}
                                classNames={{ popup: { root: "mona-dark-select-popup" } }}
                            />
                        </label>
                        <label className="design-layers-toggle">
                            <span>实验性通用图片模型提取</span>
                            <Switch size="sm" checked={workspace.settings.experimental} onChange={(value) => setSetting("experimental", value)} disabled={busy} aria-label="实验性通用图片模型提取" />
                        </label>
                        {workspace.settings.experimental ? (
                            <p className="design-layers-experiment">
                                需返回含真实透明通道的多张独立图层，系统会自动校验。实验性模式逐层调用模型，结果和边缘不保证与原图完全一致。
                                {!workspace.hasTextPlanner ? "当前无文本规划模型，请在分层说明中每行填写一层任务，首行为背景；自动决定按所填行数执行。" : "先由系统文本模型规划，再逐层提取。"}
                            </p>
                        ) : null}
                        <label className="design-layers-field">
                            <span>图层数</span>
                            <Select
                                ariaLabel="图层数"
                                value={workspace.settings.count}
                                onChange={(value: LayersSettings["count"]) => setSetting("count", value)}
                                disabled={busy}
                                options={[{ value: "auto", label: "自动决定" }, ...[2, 3, 4, 5, 6, 8].map((count) => ({ value: String(count), label: `${count} 层` }))]}
                                classNames={{ popup: { root: "mona-dark-select-popup" } }}
                            />
                        </label>
                        <label className="design-layers-field">
                            <span>分层说明（可选）</span>
                            <Input.TextArea rows={3} maxLength={3200} value={workspace.settings.instructions} onChange={(event) => setSetting("instructions", event.target.value)} placeholder="例如：人物、手持商品和背景分别拆开" disabled={busy} />
                        </label>
                        {pixelError ? (
                            <p className="design-layers-inline-error" role="alert">
                                {pixelError}
                            </p>
                        ) : null}
                    </details>
                    {workspace.layers.length ? (
                        <section className="design-layers-manager" aria-label="图层管理列表">
                            <div className="design-layers-section-heading">
                                <h2>
                                    图层 <span>{workspace.layers.filter((layer) => !layer.deleted).length}</span>
                                </h2>
                                <button type="button" onClick={workspace.resetPositions} disabled={busy}>
                                    <RotateCcw size={12} />
                                    重置所有位置
                                </button>
                            </div>
                            <p className="design-layers-muted">列表上方的图层显示在更前面。</p>
                            {workspace.layers.map((layer, index) => <LayerRow key={layer.id} layer={layer} index={index} total={workspace.layers.length} workspace={workspace} />).reverse()}
                        </section>
                    ) : null}
                    {hasLayers ? (
                        <section className="design-layers-exports" aria-label="导出与跨模块联动">
                            <Button block icon={<Send size={15} />} onClick={() => void workspace.sendToArt()} disabled={busy}>
                                作为多图层发送到创意画板
                            </Button>
                            <Button block type="primary" icon={<Download size={15} />} onClick={() => void workspace.performExport("psd")} disabled={busy}>
                                导出可编辑 PSD 文件 (.psd)
                            </Button>
                            <Button block icon={<Download size={15} />} onClick={() => void workspace.performExport("zip")} disabled={busy}>
                                打包导出 PNG 图层 (ZIP)
                            </Button>
                            <div>
                                <Button onClick={() => void workspace.performExport("composite")} disabled={busy}>
                                    导出当前合成图
                                </Button>
                                <Button onClick={() => void workspace.performExport("asset")} disabled={busy}>
                                    保存到资产库
                                </Button>
                            </div>
                        </section>
                    ) : null}
                </div>
                <footer className="design-layers-footer">
                    <div>
                        <span className="design-layers-muted" role="status">
                            {workspace.operation || (workspace.saving ? "正在保存…" : workspace.dirty ? "有未保存修改" : workspace.source ? "已保存到服务端" : "支持 JPG、PNG、WebP")}
                        </span>
                        <IconButton icon={Save} size="sm" aria-label="保存分层项目" title="保存项目" disabled={!workspace.source || workspace.saving || busy} onClick={() => void workspace.persist()} />
                    </div>
                    <Button
                        type={operating ? "default" : "primary"}
                        block
                        className="design-layers-submit-cta"
                        icon={operating ? <Square size={14} /> : <Layers3 size={15} />}
                        onClick={() => (operating ? workspace.cancel() : void workspace.generate())}
                        disabled={workspace.saving || (!operating && (!workspace.source || !workspace.effectiveModel || Boolean(pixelError)))}
                    >
                        {operating ? "取消当前操作" : "确认并开始分层"}
                    </Button>
                    <span className="design-layers-footnote">保留原始尺寸 · 所有 AI 请求经系统模型通道</span>
                </footer>
            </aside>
            <AppModal
                open={blocker.state === "blocked"}
                title="离开前保存分层项目？"
                onCancel={() => {
                    if (blocker.state === "blocked") blocker.reset();
                }}
                footer={
                    <>
                        <Button
                            onClick={() => {
                                if (blocker.state === "blocked") blocker.reset();
                            }}
                        >
                            继续编辑
                        </Button>
                        <Button
                            danger
                            onClick={() => {
                                if (blocker.state === "blocked") blocker.proceed();
                            }}
                        >
                            放弃并离开
                        </Button>
                        <Button
                            type="primary"
                            loading={workspace.saving}
                            onClick={async () => {
                                if ((await workspace.persist()) && blocker.state === "blocked") blocker.proceed();
                            }}
                        >
                            保存并离开
                        </Button>
                    </>
                }
            >
                <p>当前修改尚未保存到服务端。保存失败时会保留在当前页面。</p>
            </AppModal>
            <AppModal
                open={Boolean(deleteTarget)}
                title="删除分层项目？"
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
                                    await workspace.deleteHistoryProject(deleteTarget.id);
                                    setDeleteTarget(null);
                                } catch (cause) {
                                    workspace.setError(cause instanceof Error ? cause.message : "删除分层项目失败");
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
                <p>删除「{deleteTarget?.title || "未命名分层项目"}」后无法恢复。</p>
            </AppModal>
        </div>
    );
}

export default DesignLayersModule;
