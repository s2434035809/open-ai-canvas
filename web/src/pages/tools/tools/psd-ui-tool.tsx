import { App, Button } from "antd";
import { Archive, Copy } from "lucide-react";
import { readPsd, type Layer, type Psd } from "ag-psd";
import { zipSync } from "fflate";
import { useMemo, useState } from "react";

import { canvasToBlob, ToolUploadDropzone, ToolWorkspaceShell, triggerBlobDownload } from "../tool-workspace-shell";

type UnityNode = {
    name: string;
    componentType: "Image" | "Text" | "Container";
    x: number;
    y: number;
    width: number;
    height: number;
    visible: boolean;
    text?: string;
    spriteFile?: string;
    canvas?: HTMLCanvasElement;
};

function extractUnityNodes(layers: Layer[] | undefined, docW: number, docH: number): UnityNode[] {
    if (!layers) return [];
    const out: UnityNode[] = [];
    const walk = (list: Layer[]) => {
        for (const layer of list) {
            const left = layer.left || 0;
            const top = layer.top || 0;
            const canvas = layer.canvas as HTMLCanvasElement | undefined;
            const width = canvas?.width || Math.max(0, (layer.right || 0) - left);
            const height = canvas?.height || Math.max(0, (layer.bottom || 0) - top);
            const text = layer.text?.text;
            const isGroup = Boolean(layer.children?.length);
            const safeName = (layer.name || "Layer").replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, "_");
            // Unity UGUI anchored position relative to screen center (Y-up)
            const centerX = Math.round(left + width / 2 - docW / 2);
            const centerY = Math.round(docH / 2 - (top + height / 2));

            out.push({
                name: layer.name || "Layer",
                componentType: text ? "Text" : isGroup ? "Container" : "Image",
                x: centerX,
                y: centerY,
                width,
                height,
                visible: !layer.hidden,
                text,
                spriteFile: canvas ? `Sprites/${safeName}_${out.length + 1}.png` : undefined,
                canvas,
            });
            if (layer.children?.length) walk(layer.children);
        }
    };
    walk(layers);
    return out;
}

export default function PsdUiTool() {
    const { message } = App.useApp();
    const [psdDoc, setPsdDoc] = useState<Psd | null>(null);
    const [psdName, setPsdName] = useState("");
    const [nodes, setNodes] = useState<UnityNode[]>([]);

    const handlePsd = async (files: File[]) => {
        const f = files[0];
        if (!f) return;
        try {
            const parsed = readPsd(await f.arrayBuffer(), { skipThumbnail: true });
            const extracted = extractUnityNodes(parsed.children, parsed.width, parsed.height);
            setPsdDoc(parsed);
            setPsdName(f.name);
            setNodes(extracted);
            message.success(`已解析 ${extracted.length} 个 Unity UI 组件节点`);
        } catch (err) {
            message.error(err instanceof Error ? err.message : "无法解析该 PSD 文件");
        }
    };

    const manifestJson = useMemo(() => {
        if (!psdDoc) return "";
        return JSON.stringify(
            {
                schema: "yingce.unity-ugui.v1",
                referenceResolution: { x: psdDoc.width, y: psdDoc.height },
                nodes: nodes.map(({ canvas: _unused, ...rest }) => rest),
            },
            null,
            2,
        );
    }, [nodes, psdDoc]);

    const exportUnityZip = async () => {
        if (!psdDoc) return;
        const map: Record<string, Uint8Array> = {
            "unity-ui-manifest.json": new TextEncoder().encode(manifestJson),
        };
        for (const node of nodes) {
            if (!node.canvas || !node.spriteFile) continue;
            const blob = await canvasToBlob(node.canvas, "image/png");
            map[node.spriteFile] = new Uint8Array(await blob.arrayBuffer());
        }
        const zipped = zipSync(map, { level: 6 });
        triggerBlobDownload(new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }), `${psdName.replace(/\.psd$/i, "")}-unity-ui.zip`);
        message.success("已打包导出 Unity UI 切图 + 布局清单 ZIP");
    };

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone accept=".psd" label={psdName || "上传游戏界面 PSD 源文件"} hint="自动识别图片、文本与容器坐标，转换为 Unity UGUI 坐标清单" onFiles={handlePsd} />
            </div>

            {psdDoc ? (
                <div className="tool-ws-metric-grid">
                    <div className="tool-ws-metric">
                        <span className="tool-ws-metric-label">基准分辨率</span>
                        <span className="tool-ws-metric-val">
                            {psdDoc.width}×{psdDoc.height}
                        </span>
                    </div>
                    <div className="tool-ws-metric">
                        <span className="tool-ws-metric-label">识别组件数</span>
                        <span className="tool-ws-metric-val">{nodes.length} 个</span>
                    </div>
                </div>
            ) : null}
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas" style={{ padding: 20, alignItems: "flex-start", overflowY: "auto" }}>
            {!psdDoc ? (
                <div style={{ maxWidth: 380, width: "100%", margin: "auto" }}>
                    <ToolUploadDropzone accept=".psd" label="拖入 PSD 自动生成 Unity UGUI 切图与布局清单" onFiles={handlePsd} />
                </div>
            ) : (
                <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong style={{ fontSize: 13 }}>Unity UGUI 节点清单预览</strong>
                        <Button
                            size="small"
                            icon={<Copy className="size-3.5" />}
                            onClick={() => {
                                void navigator.clipboard.writeText(manifestJson);
                                message.success("已复制 Unity 布局 JSON");
                            }}
                        >
                            复制 JSON
                        </Button>
                    </div>
                    <pre style={{ margin: 0, padding: 14, borderRadius: 10, background: "var(--user-surface-muted)", fontSize: 12, fontFamily: "var(--font-mono)", maxHeight: "calc(100vh - 280px)", overflow: "auto" }}>{manifestJson}</pre>
                </div>
            )}
        </div>
    );

    return (
        <ToolWorkspaceShell
            title="PSD 转 Unity UI"
            description="识别 PSD 图层与文本组件，一键导出切图与 Unity UGUI 布局清单 ZIP。"
            panel={panel}
            stage={stage}
            extraActions={
                psdDoc ? (
                    <Button type="primary" icon={<Archive className="size-4" />} onClick={() => void exportUnityZip()}>
                        导出 Unity UI 包 (ZIP)
                    </Button>
                ) : null
            }
        />
    );
}
