import { useCallback, useEffect, useRef, useState } from "react";

import { useConsumeToolHandoff } from "../tool-handoff-store";
import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

type PaletteId = "none" | "gameboy" | "pico8" | "cyber";

const PALETTES: Record<Exclude<PaletteId, "none">, Array<[number, number, number]>> = {
    gameboy: [
        [15, 56, 15],
        [48, 98, 48],
        [139, 172, 15],
        [155, 188, 15],
    ],
    pico8: [
        [0, 0, 0],
        [29, 43, 83],
        [126, 37, 83],
        [0, 135, 81],
        [171, 82, 54],
        [95, 87, 79],
        [194, 195, 199],
        [255, 241, 232],
        [255, 0, 77],
        [255, 163, 0],
        [255, 236, 39],
        [0, 228, 54],
        [41, 173, 255],
        [131, 118, 156],
        [255, 119, 168],
        [255, 204, 170],
    ],
    cyber: [
        [13, 11, 30],
        [45, 22, 84],
        [123, 31, 162],
        [255, 42, 133],
        [0, 210, 255],
        [255, 211, 25],
        [240, 244, 255],
    ],
};

const BAYER_4X4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
];

function nearestColor(r: number, g: number, b: number, palette: Array<[number, number, number]>): [number, number, number] {
    let best = palette[0]!;
    let bestDist = Infinity;
    for (const c of palette) {
        const d = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2;
        if (d < bestDist) {
            bestDist = d;
            best = c;
        }
    }
    return best;
}

function renderPixelArt(img: HTMLImageElement, target: HTMLCanvasElement, pixelSize: number, paletteId: PaletteId, dither: boolean) {
    const outW = img.naturalWidth;
    const outH = img.naturalHeight;
    const smallW = Math.max(4, Math.round(outW / pixelSize));
    const smallH = Math.max(4, Math.round(outH / pixelSize));

    const small = document.createElement("canvas");
    small.width = smallW;
    small.height = smallH;
    const sctx = small.getContext("2d", { willReadFrequently: true });
    if (!sctx) return;
    sctx.drawImage(img, 0, 0, smallW, smallH);

    if (paletteId !== "none") {
        const pal = PALETTES[paletteId];
        const id = sctx.getImageData(0, 0, smallW, smallH);
        const d = id.data;
        for (let y = 0; y < smallH; y++) {
            for (let x = 0; x < smallW; x++) {
                const i = (y * smallW + x) * 4;
                if (d[i + 3]! < 32) continue;
                const bias = dither ? (BAYER_4X4[y & 3]![x & 3]! / 16 - 0.5) * 42 : 0;
                const [nr, ng, nb] = nearestColor(d[i]! + bias, d[i + 1]! + bias, d[i + 2]! + bias, pal);
                d[i] = nr;
                d[i + 1] = ng;
                d[i + 2] = nb;
            }
        }
        sctx.putImageData(id, 0, 0);
    }

    target.width = outW;
    target.height = outH;
    const ctx = target.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, outW, outH);
    ctx.drawImage(small, 0, 0, smallW, smallH, 0, 0, outW, outH);
}

export default function PixelArtTool() {
    const [source, setSource] = useState<{ img: HTMLImageElement; url: string; name: string } | null>(null);
    const [pixelSize, setPixelSize] = useState(8);
    const [paletteId, setPaletteId] = useState<PaletteId>("pico8");
    const [dither, setDither] = useState(true);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useConsumeToolHandoff("pixel-optimize", async (file) => {
        const loaded = await loadImageFromFile(file);
        setSource({ img: loaded.img, url: loaded.url, name: file.name });
    });

    useEffect(() => {
        return () => {
            if (source?.url) URL.revokeObjectURL(source.url);
        };
    }, [source]);

    useEffect(() => {
        if (!source || !canvasRef.current) return;
        renderPixelArt(source.img, canvasRef.current, pixelSize, paletteId, dither);
    }, [dither, paletteId, pixelSize, source]);

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!canvasRef.current || !source) return null;
        const blob = await canvasToBlob(canvasRef.current, "image/png");
        return {
            blob,
            filename: `${source.name.replace(/\.[^/.]+$/, "")}-pixel-${pixelSize}px.png`,
            kind: "image",
            width: canvasRef.current.width,
            height: canvasRef.current.height,
        };
    }, [pixelSize, source]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <ToolUploadDropzone
                    label={source ? "更换图片" : "上传图片转换为像素画"}
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setSource({ img: loaded.img, url: loaded.url, name: files[0].name });
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>像素颗粒尺寸</span>
                        <span className="tool-ws-mono">{pixelSize} px</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={2} max={32} value={pixelSize} onChange={(e) => setPixelSize(Number(e.target.value))} />
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>复古调色板</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    {(
                        [
                            { id: "none", label: "保持原色" },
                            { id: "pico8", label: "PICO-8 (16色)" },
                            { id: "gameboy", label: "GameBoy (4色)" },
                            { id: "cyber", label: "赛博霓虹 (7色)" },
                        ] as const
                    ).map((p) => (
                        <button key={p.id} type="button" className={`tool-ws-choice-btn${paletteId === p.id ? " is-active" : ""}`} onClick={() => setPaletteId(p.id)}>
                            {p.label}
                        </button>
                    ))}
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginTop: 8, cursor: "pointer" }}>
                    <input type="checkbox" checked={dither} onChange={(e) => setDither(e.target.checked)} disabled={paletteId === "none"} />
                    <span>开启 Bayer 4×4 有序像素抖动</span>
                </label>
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            {!source ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone
                        label="拖入图片一键转为像素艺术"
                        hint="支持 GameBoy / PICO-8 色板与最近邻无损导出"
                        onFiles={async (files) => {
                            if (!files[0]) return;
                            const loaded = await loadImageFromFile(files[0]);
                            setSource({ img: loaded.img, url: loaded.url, name: files[0].name });
                        }}
                    />
                </div>
            ) : (
                <canvas ref={canvasRef} style={{ maxWidth: "100%", maxHeight: "calc(100vh - 220px)", objectFit: "contain", imageRendering: "pixelated" }} />
            )}
        </div>
    );

    return <ToolWorkspaceShell title="像素画与调色板转换" description="复古像素化转换，支持经典主机色板与有序抖动。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!source} />;
}
