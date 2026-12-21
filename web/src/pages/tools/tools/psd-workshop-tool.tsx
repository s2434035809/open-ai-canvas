import { App, Button } from "antd";
import { Archive, Download, Eye, EyeOff } from "lucide-react";
import { readPsd, writePsd, type Layer, type Psd } from "ag-psd";
import { zipSync } from "fflate";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, ToolUploadDropzone, ToolWorkspaceShell, triggerBlobDownload, type ToolExportPayload } from "../tool-workspace-shell";

type FlatLayer = {
    id: string;
    name: string;
    depth: number;
    visible: boolean;
    opacity: number;
    left: number;
    top: number;
    width: number;
    height: number;
    canvas?: HTMLCanvasElement;
    raw: Layer;
};

function flattenLayers(layers: Layer[] | undefined, depth = 0, prefix = "L"): FlatLayer[] {
    if (!layers) return [];
    const out: FlatLayer[] = [];
    // PSD children are bottom-to-top; reverse for familiar top-to-bottom inspector order
    [...layers].reverse().forEach((layer, idx) => {
        const id = `${prefix}-${idx}`;
        const canvas = layer.canvas as HTMLCanvasElement | undefined;
        out.push({
            id,
            name: layer.name || `图层 ${idx + 1}`,
            depth,
            visible: !layer.hidden,
            opacity: typeof layer.opacity === "number" ? layer.opacity : 1,
            left: layer.left || 0,
            top: layer.top || 0,
            width: canvas?.width || (layer.right || 0) - (layer.left || 0),
            height: canvas?.height || (layer.bottom || 0) - (layer.top || 0),
            canvas,
            raw: layer,
        });
        if (layer.children?.length) {
            out.push(...flattenLayers(layer.children, depth + 1, id));
        }
    });
    return out;
}

export default function PsdWorkshopTool() {
    const { message } = App.useApp();
    const [psdDoc, setPsdDoc] = useState<Psd | null>(null);
    const [psdName, setPsdName] = useState("");
    const [layers, setLayers] = useState<FlatLayer[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [viewMode, setViewMode] = useState<"composite" | "selected">("composite");
    const canvasRef = useRef<HTMLCanvasElement>(null);

    const handlePsdFiles = async (files: File[]) => {
        const file = files[0];
        if (!file) return;
        try {
            const buffer = await file.arrayBuffer();
            const parsed = readPsd(buffer, { skipThumbnail: true });
            const flat = flattenLayers(parsed.children);
            setPsdDoc(parsed);
            setPsdName(file.name);
            setLayers(flat);
            setSelectedId(flat.find((l) => l.canvas)?.id || null);
            message.success(`已解析 ${file.name}（${parsed.width}×${parsed.height}，共 ${flat.length} 个图层）`);
        } catch (err) {
            message.error(err instanceof Error ? err.message : "无法解析该 PSD 文件");
        }
    };

    const renderPreview = useCallback(() => {
        if (!psdDoc || !canvasRef.current) return;
        const canvas = canvasRef.current;
        canvas.width = psdDoc.width;
        canvas.height = psdDoc.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (viewMode === "selected" && selectedId) {
            const target = layers.find((l) => l.id === selectedId);
            if (target?.canvas) {
                ctx.globalAlpha = target.opacity;
                ctx.drawImage(target.canvas, target.left, target.top);
                ctx.globalAlpha = 1;
            }
            return;
        }

        // Paint bottom-to-top
        const paintList = [...layers].reverse();
        let drewAny = false;
        for (const layer of paintList) {
            if (!layer.visible || !layer.canvas) continue;
            ctx.save();
            ctx.globalAlpha = layer.opacity;
            ctx.drawImage(layer.canvas, layer.left, layer.top);
            ctx.restore();
            drewAny = true;
        }
        if (!drewAny && psdDoc.canvas) {
            ctx.drawImage(psdDoc.canvas as HTMLCanvasElement, 0, 0);
        }
    }, [layers, psdDoc, selectedId, viewMode]);

    useEffect(() => {
        renderPreview();
    }, [renderPreview]);

    const toggleLayerVisible = (id: string) => {
        setLayers((prev) =>
            prev.map((layer) => {
                if (layer.id !== id) return layer;
                layer.raw.hidden = layer.visible;
                return { ...layer, visible: !layer.visible };
            }),
        );
    };

    const handleExportAllZip = async () => {
        const exportable = layers.filter((l) => l.canvas);
        if (!exportable.length) {
            message.warning("该 PSD 未包含可导出的像素图层");
            return;
        }
        const map: Record<string, Uint8Array> = {};
        for (let i = 0; i < exportable.length; i++) {
            const layer = exportable[i]!;
            if (!layer.canvas) continue;
            const blob = await canvasToBlob(layer.canvas, "image/png");
            const safeName = `${String(i + 1).padStart(2, "0")}_${layer.name.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, "_")}.png`;
            map[safeName] = new Uint8Array(await blob.arrayBuffer());
        }
        const zipped = zipSync(map, { level: 6 });
        triggerBlobDownload(new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }), `${psdName.replace(/\.psd$/i, "")}-layers.zip`);
        message.success(`已打包导出 ${exportable.length} 个透明 PNG 图层`);
    };

    const handleExportModifiedPsd = () => {
        if (!psdDoc) return;
        const buf = writePsd(psdDoc);
        triggerBlobDownload(new Blob([buf], { type: "application/octet-stream" }), `${psdName.replace(/\.psd$/i, "")}-edited.psd`);
        message.success("已重新打包导出修改后的 PSD");
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!psdDoc || !canvasRef.current) return null;
        if (viewMode === "selected" && selectedId) {
            const target = layers.find((l) => l.id === selectedId);
            if (target?.canvas) {
                const blob = await canvasToBlob(target.canvas, "image/png");
                return { blob, filename: `${target.name}.png`, kind: "image", width: target.canvas.width, height: target.canvas.height };
            }
        }
        const blob = await canvasToBlob(canvasRef.current, "image/png");
        return {
            blob,
            filename: `${psdName.replace(/\.psd$/i, "") || "psd-composite"}.png`,
            kind: "image",
            width: canvasRef.current.width,
            height: canvasRef.current.height,
        };
    }, [layers, psdDoc, psdName, selectedId, viewMode]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>PSD 源文件</span>
                    {psdDoc ? (
                        <span className="tool-ws-mono">
                            {psdDoc.width}×{psdDoc.height}
                        </span>
                    ) : null}
                </div>
                <ToolUploadDropzone accept=".psd" label={psdName || "拖入 .psd 文件解析图层"} hint="基于 ag-psd 纯本地解析，安全不上传" onFiles={handlePsdFiles} />
            </div>

            {psdDoc ? (
                <>
                    <div className="tool-ws-section">
                        <div className="tool-ws-section-label">
                            <span>视图模式</span>
                        </div>
                        <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                            <button type="button" className={`tool-ws-choice-btn${viewMode === "composite" ? " is-active" : ""}`} onClick={() => setViewMode("composite")}>
                                合成视图
                            </button>
                            <button type="button" className={`tool-ws-choice-btn${viewMode === "selected" ? " is-active" : ""}`} onClick={() => setViewMode("selected")}>
                                仅看选中层
                            </button>
                        </div>
                    </div>

                    <div className="tool-ws-section">
                        <div className="tool-ws-section-label">
                            <span>图层树 ({layers.length})</span>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 340, overflowY: "auto" }}>
                            {layers.map((layer) => (
                                <div
                                    key={layer.id}
                                    onClick={() => setSelectedId(layer.id)}
                                    style={{
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "space-between",
                                        gap: 6,
                                        padding: "6px 8px",
                                        paddingLeft: 8 + layer.depth * 14,
                                        borderRadius: 6,
                                        cursor: "pointer",
                                        background: selectedId === layer.id ? "var(--control-selected-bg, var(--user-surface-muted))" : "transparent",
                                        border: selectedId === layer.id ? "1px solid var(--control-selected-border, var(--user-border-strong))" : "1px solid transparent",
                                        fontSize: 12,
                                    }}
                                >
                                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", opacity: layer.visible ? 1 : 0.45 }}>{layer.name}</span>
                                    <button
                                        type="button"
                                        aria-label={layer.visible ? "隐藏图层" : "显示图层"}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            toggleLayerVisible(layer.id);
                                        }}
                                        style={{ border: "none", background: "transparent", cursor: "pointer", color: "var(--user-ink-muted)", display: "inline-flex" }}
                                    >
                                        {layer.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                </>
            ) : null}
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            {!psdDoc ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone accept=".psd" label="拖入 Photoshop .psd 文件" hint="即时浏览图层树、开关显隐、单层导出透明 PNG 或整包 ZIP" onFiles={handlePsdFiles} />
                </div>
            ) : (
                <canvas ref={canvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain" }} />
            )}
        </div>
    );

    return (
        <ToolWorkspaceShell
            title="PSD 图层工坊"
            description="本地解析 PSD 图层，控制显隐并批量导出透明图层或重新打包。"
            panel={panel}
            stage={stage}
            getExportPayload={getExportPayload}
            exportDisabled={!psdDoc}
            exportLabel={viewMode === "selected" ? "导出选中层 PNG" : "导出合成 PNG"}
            extraActions={
                psdDoc ? (
                    <>
                        <Button icon={<Archive className="size-4" />} onClick={() => void handleExportAllZip()}>
                            导出全部层 ZIP
                        </Button>
                        <Button icon={<Download className="size-4" />} onClick={handleExportModifiedPsd}>
                            另存 PSD
                        </Button>
                    </>
                ) : null
            }
        />
    );
}
