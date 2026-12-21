import { App, Button } from "antd";
import { Download } from "lucide-react";
import ImageTracer from "imagetracerjs";
import { useCallback, useEffect, useMemo, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, triggerBlobDownload, type ToolExportPayload } from "../tool-workspace-shell";

function extractSvgColors(svg: string): string[] {
    const matches = svg.match(/(?:rgb\(\d+,\d+,\d+\)|#[0-9a-fA-F]{3,6})/g) || [];
    const unique = Array.from(new Set(matches));
    return unique.slice(0, 16);
}

function rgbStringToHex(color: string): string {
    if (color.startsWith("#")) return color.length === 4 ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}` : color;
    const m = color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
    if (!m) return "#000000";
    return "#" + [Number(m[1]), Number(m[2]), Number(m[3])].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("");
}

export default function SvgEditorTool() {
    const { message } = App.useApp();
    const [rawSvg, setRawSvg] = useState("");
    const [fileName, setFileName] = useState("vector-output");
    const [colorCount, setColorCount] = useState(8);
    const [smoothness, setSmoothness] = useState(1);
    const [sourceImg, setSourceImg] = useState<{ img: HTMLImageElement; url: string; width: number; height: number } | null>(null);
    const [colorMap, setColorMap] = useState<Record<string, string>>({});
    const [tracing, setTracing] = useState(false);

    useEffect(() => {
        return () => {
            if (sourceImg?.url) URL.revokeObjectURL(sourceImg.url);
        };
    }, [sourceImg]);

    const runTrace = useCallback(
        (img: HTMLImageElement, colors: number, ltres: number) => {
            setTracing(true);
            window.setTimeout(() => {
                try {
                    const maxDim = 960;
                    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
                    const c = document.createElement("canvas");
                    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
                    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
                    const ctx = c.getContext("2d");
                    if (!ctx) return;
                    ctx.drawImage(img, 0, 0, c.width, c.height);
                    const imgData = ctx.getImageData(0, 0, c.width, c.height);
                    const svgStr = ImageTracer.imagedataToSVG(imgData, {
                        numberofcolors: colors,
                        ltres,
                        qtres: ltres,
                        pathomit: 8,
                        viewbox: true,
                    });
                    setRawSvg(svgStr);
                    setColorMap({});
                } catch {
                    message.error("矢量化失败，请尝试减少色数或更换图片");
                } finally {
                    setTracing(false);
                }
            }, 30);
        },
        [message],
    );

    const handleFiles = async (files: File[]) => {
        const file = files[0];
        if (!file) return;
        const base = file.name.replace(/\.[^/.]+$/, "");
        setFileName(base);
        if (file.name.toLowerCase().endsWith(".svg") || file.type === "image/svg+xml") {
            const text = await file.text();
            setSourceImg(null);
            setRawSvg(text);
            setColorMap({});
            message.success(`已导入矢量文件 ${file.name}`);
            return;
        }
        const loaded = await loadImageFromFile(file);
        setSourceImg(loaded);
        runTrace(loaded.img, colorCount, smoothness);
    };

    const detectedColors = useMemo(() => extractSvgColors(rawSvg), [rawSvg]);

    const finalSvg = useMemo(() => {
        let out = rawSvg;
        for (const [orig, next] of Object.entries(colorMap)) {
            if (next && orig !== next) {
                out = out.split(orig).join(next);
            }
        }
        return out;
    }, [colorMap, rawSvg]);

    const svgDataUrl = useMemo(() => {
        if (!finalSvg) return "";
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(finalSvg)}`;
    }, [finalSvg]);

    const handleDownloadSvg = () => {
        if (!finalSvg) return;
        triggerBlobDownload(new Blob([finalSvg], { type: "image/svg+xml;charset=utf-8" }), `${fileName}.svg`);
        message.success(`已导出 ${fileName}.svg`);
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!finalSvg) return null;
        // Render SVG onto high-res PNG for canvas/asset compatibility
        const img = new Image();
        const blobSvg = new Blob([finalSvg], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blobSvg);
        try {
            await new Promise<void>((resolve, reject) => {
                img.onload = () => resolve();
                img.onerror = () => reject(new Error("SVG 渲染失败"));
                img.src = url;
            });
            const w = Math.max(512, img.naturalWidth || 1024);
            const h = Math.max(512, img.naturalHeight || 1024);
            const c = document.createElement("canvas");
            c.width = w;
            c.height = h;
            const ctx = c.getContext("2d");
            if (!ctx) return null;
            ctx.drawImage(img, 0, 0, w, h);
            const pngBlob = await canvasToBlob(c, "image/png");
            return { blob: pngBlob, filename: `${fileName}-vector.png`, kind: "image", width: w, height: h };
        } finally {
            URL.revokeObjectURL(url);
        }
    }, [fileName, finalSvg]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>导入位图或 SVG</span>
                </div>
                <ToolUploadDropzone accept="image/*,.svg" label="上传 PNG/JPG 自动转矢量，或导入 .svg" hint="自动按色块生成分层矢量路径" onFiles={handleFiles} />
            </div>

            {sourceImg ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>矢量化参数</span>
                    </div>
                    <div className="tool-ws-slider-row">
                        <div className="tool-ws-slider-head">
                            <span>色层数量</span>
                            <span className="tool-ws-mono">{colorCount} 色</span>
                        </div>
                        <input type="range" className="tool-ws-range" min={2} max={24} value={colorCount} onChange={(e) => setColorCount(Number(e.target.value))} />
                    </div>
                    <div className="tool-ws-slider-row">
                        <div className="tool-ws-slider-head">
                            <span>曲线平滑度</span>
                            <span className="tool-ws-mono">{smoothness}</span>
                        </div>
                        <input type="range" className="tool-ws-range" min={0.5} max={4} step={0.5} value={smoothness} onChange={(e) => setSmoothness(Number(e.target.value))} />
                    </div>
                    <Button block loading={tracing} onClick={() => runTrace(sourceImg.img, colorCount, smoothness)}>
                        重新生成矢量
                    </Button>
                </div>
            ) : null}

            {detectedColors.length > 0 ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>色层实时换色 ({detectedColors.length})</span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>
                        {detectedColors.map((orig) => {
                            const current = colorMap[orig] || rgbStringToHex(orig);
                            return (
                                <label
                                    key={orig}
                                    style={{
                                        display: "flex",
                                        flexDirection: "column",
                                        alignItems: "center",
                                        gap: 4,
                                        padding: 6,
                                        borderRadius: 8,
                                        background: "var(--user-surface-muted)",
                                        cursor: "pointer",
                                    }}
                                >
                                    <input type="color" value={current} onChange={(e) => setColorMap((prev) => ({ ...prev, [orig]: e.target.value }))} style={{ width: 28, height: 24, border: "none", background: "transparent", cursor: "pointer" }} />
                                    <span className="tool-ws-mono" style={{ fontSize: 10 }}>
                                        {current}
                                    </span>
                                </label>
                            );
                        })}
                    </div>
                </div>
            ) : null}
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            {!finalSvg ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone accept="image/*,.svg" label="上传图片转分层 SVG，或导入现有 SVG 编辑" hint="适合 Logo、插画、图标快速矢量化与全局改色" onFiles={handleFiles} />
                </div>
            ) : (
                <img src={svgDataUrl} alt="SVG 预览" style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain" }} />
            )}
        </div>
    );

    return (
        <ToolWorkspaceShell
            title="SVG 图层编辑器"
            description="图转分层 SVG，支持导入改色并导出矢量与高清 PNG。"
            panel={panel}
            stage={stage}
            getExportPayload={getExportPayload}
            exportDisabled={!finalSvg}
            exportLabel="导出高清 PNG"
            extraActions={
                finalSvg ? (
                    <Button icon={<Download className="size-4" />} onClick={handleDownloadSvg}>
                        下载 SVG
                    </Button>
                ) : null
            }
        />
    );
}
