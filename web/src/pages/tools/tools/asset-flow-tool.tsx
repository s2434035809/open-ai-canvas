import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

/**
 * 将正视图方形地砖/素材一键投影为标准 2:1 等距斜视角（Isometric Diamond）菱形砖，可选侧面厚度。
 */
function renderIsometricDiamond(img: HTMLImageElement, canvas: HTMLCanvasElement, size: number, thickness: number) {
    const w = size;
    const topH = Math.round(size / 2);
    const totalH = topH + thickness;
    canvas.width = w;
    canvas.height = totalH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, totalH);

    // Top diamond face: scale Y by 0.5 and rotate 45deg
    ctx.save();
    ctx.translate(w / 2, topH / 2);
    ctx.scale(1, 0.5);
    ctx.rotate(Math.PI / 4);
    const side = w / Math.SQRT2;
    ctx.drawImage(img, -side / 2, -side / 2, side, side);
    ctx.restore();

    if (thickness > 0) {
        // Left shaded bevel
        ctx.fillStyle = "rgba(30, 41, 59, 0.72)";
        ctx.beginPath();
        ctx.moveTo(0, topH / 2);
        ctx.lineTo(w / 2, topH);
        ctx.lineTo(w / 2, topH + thickness);
        ctx.lineTo(0, topH / 2 + thickness);
        ctx.closePath();
        ctx.fill();

        // Right deeper shaded bevel
        ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
        ctx.beginPath();
        ctx.moveTo(w, topH / 2);
        ctx.lineTo(w / 2, topH);
        ctx.lineTo(w / 2, topH + thickness);
        ctx.lineTo(w, topH / 2 + thickness);
        ctx.closePath();
        ctx.fill();
    }
}

export default function AssetFlowTool() {
    const [source, setSource] = useState<{ img: HTMLImageElement; url: string; name: string } | null>(null);
    const [tileWidth, setTileWidth] = useState(512);
    const [thickness, setThickness] = useState(48);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        return () => {
            if (source?.url) URL.revokeObjectURL(source.url);
        };
    }, [source]);

    useEffect(() => {
        if (!source || !canvasRef.current) return;
        renderIsometricDiamond(source.img, canvasRef.current, tileWidth, thickness);
    }, [source, thickness, tileWidth]);

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!canvasRef.current || !source) return null;
        const blob = await canvasToBlob(canvasRef.current, "image/png");
        return {
            blob,
            filename: `${source.name.replace(/\.[^/.]+$/, "")}-iso-2to1.png`,
            kind: "image",
            width: canvasRef.current.width,
            height: canvasRef.current.height,
        };
    }, [source]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone
                    label={source ? `原贴图：${source.name}` : "上传正方形地面/砖块纹理"}
                    hint="自动投影为标准 2:1 菱形等距斜视游戏地砖"
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setSource({ img: loaded.img, url: loaded.url, name: files[0].name });
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>菱形宽度</span>
                </div>
                <div className="tool-ws-choice-grid">
                    {[256, 512, 1024].map((w) => (
                        <button key={w} type="button" className={`tool-ws-choice-btn${tileWidth === w ? " is-active" : ""}`} onClick={() => setTileWidth(w)}>
                            {w}px
                        </button>
                    ))}
                </div>
                <div className="tool-ws-slider-row" style={{ marginTop: 8 }}>
                    <div className="tool-ws-slider-head">
                        <span>地块侧面厚度</span>
                        <span className="tool-ws-mono">{thickness}px</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0} max={180} value={thickness} onChange={(e) => setThickness(Number(e.target.value))} />
                </div>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            {!source ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone
                        label="拖入方形地面贴图转换为 2:1 斜视菱形地砖"
                        onFiles={async (files) => {
                            if (!files[0]) return;
                            const loaded = await loadImageFromFile(files[0]);
                            setSource({ img: loaded.img, url: loaded.url, name: files[0].name });
                        }}
                    />
                </div>
            ) : (
                <canvas ref={canvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain" }} />
            )}
        </div>
    );

    return <ToolWorkspaceShell title="斜视与散切" description="将方形贴图转为标准 2:1 菱形等距斜视地块并带立体厚度导出。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!source} exportLabel="导出 2:1 菱形砖" />;
}
