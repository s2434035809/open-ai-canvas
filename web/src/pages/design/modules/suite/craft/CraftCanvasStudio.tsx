import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Button, Input, InputNumber, Slider } from "antd";
import { ArrowDown, ArrowUp, Brush, Circle, Copy, Eye, EyeOff, ImagePlus, Minus, MousePointer2, Send, Square, Star, Trash2, Type } from "lucide-react";
import { useNavigate } from "react-router";
import { saveAs } from "file-saver";
import { useDesignHandoffStore } from "@/pages/design/shared/use-design-handoff-store";
import type { CraftEditorProps } from "./craft-types";

export type CanvasVariant = "photoshop" | "figma" | "illustrator";

export type CanvasLayer = {
    id: string;
    name: string;
    kind: "rect" | "circle" | "star" | "line" | "text" | "brush" | "image";
    x: number;
    y: number;
    w: number;
    h: number;
    fill: string;
    stroke: string;
    strokeWidth: number;
    opacity: number;
    radius?: number;
    text?: string;
    fontSize?: number;
    points?: Array<{ x: number; y: number }>;
    src?: string;
    visible: boolean;
};

export type CanvasFilters = {
    brightness: number;
    contrast: number;
    saturate: number;
    hue: number;
    blur: number;
};

export type CraftCanvasData = {
    variant: CanvasVariant;
    width: number;
    height: number;
    bg: string;
    filters: CanvasFilters;
    layers: CanvasLayer[];
};

type Tool = "select" | "rect" | "circle" | "star" | "line" | "text" | "brush";

const uid = () => Math.random().toString(36).slice(2, 10);

const DEFAULT_FILTERS: CanvasFilters = { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 };

const CANVAS_PRESETS: Array<{ label: string; width: number; height: number }> = [
    { label: "16:9 · 1280×720", width: 1280, height: 720 },
    { label: "1:1 · 1080×1080", width: 1080, height: 1080 },
    { label: "9:16 · 1080×1920", width: 1080, height: 1920 },
    { label: "海报 · 1120×680", width: 1120, height: 680 },
];

function createDefaultDoc(variant: CanvasVariant): CraftCanvasData {
    if (variant === "figma") {
        return {
            variant,
            width: 1280,
            height: 720,
            bg: "#0e0f13",
            filters: { ...DEFAULT_FILTERS },
            layers: [{ id: "figma-frame", name: "主画板 Frame", kind: "rect", x: 140, y: 60, w: 1000, h: 600, fill: "#16171f", stroke: "#2a2d3a", strokeWidth: 1.5, opacity: 1, radius: 14, visible: true }],
        };
    }
    if (variant === "illustrator") {
        return {
            variant,
            width: 1280,
            height: 720,
            bg: "#0e0f13",
            filters: { ...DEFAULT_FILTERS },
            layers: [{ id: "vec-artboard", name: "矢量画板", kind: "rect", x: 140, y: 60, w: 1000, h: 600, fill: "#16171f", stroke: "#2a2d3a", strokeWidth: 1.5, opacity: 1, radius: 8, visible: true }],
        };
    }
    return {
        variant: "photoshop",
        width: 1280,
        height: 720,
        bg: "#0e0f13",
        filters: { ...DEFAULT_FILTERS },
        layers: [{ id: "ps-artboard", name: "画布背景", kind: "rect", x: 80, y: 40, w: 1120, h: 640, fill: "#15161c", stroke: "#282b36", strokeWidth: 1.5, opacity: 1, radius: 8, visible: true }],
    };
}

export function parseCraftCanvasData(data: unknown, variant: CanvasVariant): CraftCanvasData {
    const d = data as Partial<CraftCanvasData> | null;
    if (!d || typeof d !== "object" || !Array.isArray(d.layers)) return createDefaultDoc(variant);
    const filters = d.filters && typeof d.filters === "object" ? { ...DEFAULT_FILTERS, ...d.filters } : { ...DEFAULT_FILTERS };
    return {
        variant,
        width: typeof d.width === "number" && d.width > 100 ? d.width : 1120,
        height: typeof d.height === "number" && d.height > 100 ? d.height : 680,
        bg: typeof d.bg === "string" ? d.bg : "#0e1015",
        filters,
        layers: d.layers as CanvasLayer[],
    };
}

export const parseCraftPhotoshopData = (data: unknown) => parseCraftCanvasData(data, "photoshop");
export const parseCraftFigmaData = (data: unknown) => parseCraftCanvasData(data, "figma");
export const parseCraftIllustratorData = (data: unknown) => parseCraftCanvasData(data, "illustrator");

function starPoints(cx: number, cy: number, outerR: number, innerR: number, points = 5) {
    const out: Array<[number, number]> = [];
    for (let i = 0; i < points * 2; i++) {
        const r = i % 2 === 0 ? outerR : innerR;
        const a = (Math.PI * i) / points - Math.PI / 2;
        out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    return out;
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
}

function drawLayer(ctx: CanvasRenderingContext2D, layer: CanvasLayer, imageCache: Map<string, HTMLImageElement>, selected: boolean) {
    if (!layer.visible) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity));
    if (layer.kind === "rect") {
        drawRoundedRect(ctx, layer.x, layer.y, layer.w, layer.h, layer.radius ?? 0);
        if (layer.fill && layer.fill !== "transparent") {
            ctx.fillStyle = layer.fill;
            ctx.fill();
        }
        if (layer.strokeWidth > 0 && layer.stroke !== "transparent") {
            ctx.strokeStyle = layer.stroke;
            ctx.lineWidth = layer.strokeWidth;
            ctx.stroke();
        }
    } else if (layer.kind === "circle") {
        ctx.beginPath();
        ctx.ellipse(layer.x + layer.w / 2, layer.y + layer.h / 2, Math.abs(layer.w / 2), Math.abs(layer.h / 2), 0, 0, Math.PI * 2);
        if (layer.fill && layer.fill !== "transparent") {
            ctx.fillStyle = layer.fill;
            ctx.fill();
        }
        if (layer.strokeWidth > 0 && layer.stroke !== "transparent") {
            ctx.strokeStyle = layer.stroke;
            ctx.lineWidth = layer.strokeWidth;
            ctx.stroke();
        }
    } else if (layer.kind === "star") {
        const outerR = Math.min(Math.abs(layer.w), Math.abs(layer.h)) / 2;
        const pts = starPoints(layer.x + layer.w / 2, layer.y + layer.h / 2, outerR, outerR * 0.45);
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
        ctx.closePath();
        if (layer.fill && layer.fill !== "transparent") {
            ctx.fillStyle = layer.fill;
            ctx.fill();
        }
        if (layer.strokeWidth > 0 && layer.stroke !== "transparent") {
            ctx.strokeStyle = layer.stroke;
            ctx.lineWidth = layer.strokeWidth;
            ctx.stroke();
        }
    } else if (layer.kind === "line") {
        ctx.beginPath();
        ctx.moveTo(layer.x, layer.y);
        ctx.lineTo(layer.x + layer.w, layer.y + layer.h);
        ctx.strokeStyle = layer.stroke !== "transparent" ? layer.stroke : layer.fill;
        ctx.lineWidth = Math.max(1, layer.strokeWidth || 3);
        ctx.lineCap = "round";
        ctx.stroke();
    } else if (layer.kind === "brush" && layer.points && layer.points.length > 1) {
        ctx.beginPath();
        layer.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.strokeStyle = layer.stroke !== "transparent" ? layer.stroke : layer.fill;
        ctx.lineWidth = Math.max(1, layer.strokeWidth || 6);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
    } else if (layer.kind === "text") {
        ctx.fillStyle = layer.fill || "#f5f5f7";
        ctx.font = `600 ${layer.fontSize || 24}px -apple-system, 'PingFang SC', sans-serif`;
        ctx.textBaseline = "top";
        ctx.fillText(layer.text || "", layer.x, layer.y);
    } else if (layer.kind === "image" && layer.src) {
        const img = imageCache.get(layer.src);
        if (img && img.complete && img.naturalWidth > 0) {
            ctx.drawImage(img, layer.x, layer.y, layer.w, layer.h);
        } else {
            ctx.fillStyle = "#1f222d";
            ctx.fillRect(layer.x, layer.y, layer.w, layer.h);
            ctx.fillStyle = "#a1a1aa";
            ctx.font = "14px sans-serif";
            ctx.fillText("加载图片中…", layer.x + 12, layer.y + 24);
        }
    }
    ctx.restore();

    if (selected) {
        ctx.save();
        ctx.strokeStyle = "#3b82f6";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        const bx = layer.kind === "line" ? Math.min(layer.x, layer.x + layer.w) - 4 : layer.x - 4;
        const by = layer.kind === "line" ? Math.min(layer.y, layer.y + layer.h) - 4 : layer.y - 4;
        const bw = layer.kind === "line" ? Math.abs(layer.w) + 8 : Math.max(24, Math.abs(layer.w)) + 8;
        const bh = layer.kind === "line" ? Math.abs(layer.h) + 8 : Math.max(24, Math.abs(layer.h)) + 8;
        ctx.strokeRect(bx, by, bw, bh);
        ctx.restore();
    }
}

function buildSvg(doc: CraftCanvasData): string {
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const body = doc.layers
        .filter((l) => l.visible)
        .map((l) => {
            if (l.kind === "rect") {
                return `<rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" rx="${l.radius ?? 0}" fill="${l.fill}" stroke="${l.stroke}" stroke-width="${l.strokeWidth}" opacity="${l.opacity}" />`;
            }
            if (l.kind === "circle") {
                return `<ellipse cx="${l.x + l.w / 2}" cy="${l.y + l.h / 2}" rx="${Math.abs(l.w / 2)}" ry="${Math.abs(l.h / 2)}" fill="${l.fill}" stroke="${l.stroke}" stroke-width="${l.strokeWidth}" opacity="${l.opacity}" />`;
            }
            if (l.kind === "star") {
                const outerR = Math.min(Math.abs(l.w), Math.abs(l.h)) / 2;
                const pts = starPoints(l.x + l.w / 2, l.y + l.h / 2, outerR, outerR * 0.45)
                    .map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`)
                    .join(" ");
                return `<polygon points="${pts}" fill="${l.fill}" stroke="${l.stroke}" stroke-width="${l.strokeWidth}" opacity="${l.opacity}" />`;
            }
            if (l.kind === "line") {
                return `<line x1="${l.x}" y1="${l.y}" x2="${l.x + l.w}" y2="${l.y + l.h}" stroke="${l.stroke}" stroke-width="${Math.max(1, l.strokeWidth)}" opacity="${l.opacity}" stroke-linecap="round" />`;
            }
            if (l.kind === "brush" && l.points?.length) {
                const d = l.points.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
                return `<path d="${d}" fill="none" stroke="${l.stroke}" stroke-width="${Math.max(1, l.strokeWidth)}" opacity="${l.opacity}" stroke-linecap="round" stroke-linejoin="round" />`;
            }
            if (l.kind === "text") {
                return `<text x="${l.x}" y="${l.y + (l.fontSize || 24)}" fill="${l.fill}" font-size="${l.fontSize || 24}" font-weight="600" opacity="${l.opacity}" font-family="-apple-system, 'PingFang SC', sans-serif">${esc(l.text || "")}</text>`;
            }
            if (l.kind === "image" && l.src) {
                return `<image href="${esc(l.src)}" x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" opacity="${l.opacity}" />`;
            }
            return "";
        })
        .join("\n  ");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${doc.width}" height="${doc.height}" viewBox="0 0 ${doc.width} ${doc.height}">\n  <rect width="100%" height="100%" fill="${doc.bg}" />\n  ${body}\n</svg>`;
}

function hitLayer(layer: CanvasLayer, x: number, y: number) {
    if (!layer.visible) return false;
    if (layer.kind === "line") {
        const minX = Math.min(layer.x, layer.x + layer.w) - 10;
        const maxX = Math.max(layer.x, layer.x + layer.w) + 10;
        const minY = Math.min(layer.y, layer.y + layer.h) - 10;
        const maxY = Math.max(layer.y, layer.y + layer.h) + 10;
        return x >= minX && x <= maxX && y >= minY && y <= maxY;
    }
    const w = Math.max(24, layer.w);
    const h = Math.max(24, layer.h);
    return x >= layer.x && x <= layer.x + w && y >= layer.y && y <= layer.y + h;
}

export function CraftCanvasStudio({ variant, data, onChange, file, registerExporter, active, onError }: CraftEditorProps & { variant: CanvasVariant }) {
    const navigate = useNavigate();
    const doc = parseCraftCanvasData(data, variant);
    const docRef = useRef(doc);
    docRef.current = doc;
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const imageCacheRef = useRef(new Map<string, HTMLImageElement>());
    const [, setTick] = useState(0);
    const [tool, setTool] = useState<Tool>("select");
    const [inspectorTab, setInspectorTab] = useState<"layers" | "filters">("layers");
    const [selectedId, setSelectedId] = useState<string | null>(doc.layers.length > 1 ? (doc.layers[doc.layers.length - 1]?.id ?? null) : null);
    const [draft, setDraft] = useState<CanvasLayer | null>(null);
    const dragRef = useRef<{ mode: "move" | "draw"; startX: number; startY: number; origX: number; origY: number; layerId?: string } | null>(null);
    const lastFileReqRef = useRef<number>(0);

    const selected = doc.layers.find((l) => l.id === selectedId) ?? null;

    const importImageFile = (imgFile: File) => {
        const reader = new FileReader();
        reader.onload = () => {
            const src = typeof reader.result === "string" ? reader.result : "";
            if (!src) return;
            const img = new Image();
            img.onload = () => {
                imageCacheRef.current.set(src, img);
                const maxW = docRef.current.width * 0.72;
                const maxH = docRef.current.height * 0.72;
                const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
                const w = Math.round(img.naturalWidth * scale);
                const h = Math.round(img.naturalHeight * scale);
                const layer: CanvasLayer = {
                    id: uid(),
                    name: imgFile.name.replace(/\.[^.]+$/, "") || "导入图片",
                    kind: "image",
                    x: Math.round((docRef.current.width - w) / 2),
                    y: Math.round((docRef.current.height - h) / 2),
                    w,
                    h,
                    fill: "transparent",
                    stroke: "transparent",
                    strokeWidth: 0,
                    opacity: 1,
                    src,
                    visible: true,
                };
                onChange({ ...docRef.current, layers: [...docRef.current.layers, layer] });
                setSelectedId(layer.id);
                setTick((t) => t + 1);
            };
            img.onerror = () => onError("无法读取所选图片文件。");
            img.src = src;
        };
        reader.onerror = () => onError("读取图片文件失败。");
        reader.readAsDataURL(imgFile);
    };

    useEffect(() => {
        if (!file || file.request === lastFileReqRef.current) return;
        lastFileReqRef.current = file.request;
        importImageFile(file.file);
    }, [file]);

    // Preload any persisted image layer sources
    useEffect(() => {
        for (const l of doc.layers) {
            if (l.kind === "image" && l.src && !imageCacheRef.current.has(l.src)) {
                const img = new Image();
                img.onload = () => setTick((t) => t + 1);
                img.src = l.src;
                imageCacheRef.current.set(l.src, img);
            }
        }
    }, [doc.layers]);

    const filterCss = `brightness(${doc.filters.brightness}%) contrast(${doc.filters.contrast}%) saturate(${doc.filters.saturate}%) hue-rotate(${doc.filters.hue}deg) blur(${doc.filters.blur}px)`;

    const renderToCanvas = (canvas: HTMLCanvasElement, includeSelection: boolean) => {
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.filter = filterCss;
        ctx.fillStyle = doc.bg;
        ctx.fillRect(0, 0, doc.width, doc.height);
        for (const l of doc.layers) {
            drawLayer(ctx, l, imageCacheRef.current, includeSelection && l.id === selectedId);
        }
        if (draft) drawLayer(ctx, draft, imageCacheRef.current, false);
        ctx.restore();
    };

    useEffect(() => {
        if (canvasRef.current) renderToCanvas(canvasRef.current, true);
    });

    const exportPngBlob = (): Promise<Blob> =>
        new Promise((resolve, reject) => {
            const off = document.createElement("canvas");
            off.width = docRef.current.width;
            off.height = docRef.current.height;
            renderToCanvas(off, false);
            off.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG 导出失败"))), "image/png");
        });

    useEffect(() => {
        if (!active) return;
        registerExporter([
            {
                label: "导出高清 PNG (.png)",
                run: async () => {
                    const blob = await exportPngBlob();
                    saveAs(blob, `${variant}-design.png`);
                },
            },
            {
                label: "导出矢量 SVG (.svg)",
                run: () => {
                    const svg = buildSvg(docRef.current);
                    saveAs(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), `${variant}-vector.svg`);
                },
            },
        ]);
    }, [active, registerExporter, variant]);

    const sendToArtboard = async () => {
        try {
            const blob = await exportPngBlob();
            const f = new File([blob], `${variant}-artboard.png`, { type: "image/png" });
            useDesignHandoffStore.getState().send("art", [{ kind: "image", name: f.name, file: f, url: URL.createObjectURL(blob) }], "suite");
            navigate("/plugins/design/art");
        } catch (cause) {
            onError(cause instanceof Error ? cause.message : "发送到创意画板失败");
        }
    };

    const updateLayer = (id: string, patch: Partial<CanvasLayer>) => {
        onChange({ ...doc, layers: doc.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
    };

    const moveLayerOrder = (id: string, dir: -1 | 1) => {
        const idx = doc.layers.findIndex((l) => l.id === id);
        if (idx < 0) return;
        const target = idx + dir;
        if (target < 0 || target >= doc.layers.length) return;
        const next = [...doc.layers];
        const [item] = next.splice(idx, 1);
        next.splice(target, 0, item);
        onChange({ ...doc, layers: next });
    };

    const canvasCoords = (e: PointerEvent<HTMLCanvasElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        return {
            x: ((e.clientX - rect.left) / rect.width) * doc.width,
            y: ((e.clientY - rect.top) / rect.height) * doc.height,
        };
    };

    const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
        const pt = canvasCoords(e);
        e.currentTarget.setPointerCapture(e.pointerId);
        if (tool === "select") {
            const hit = [...doc.layers].reverse().find((l) => hitLayer(l, pt.x, pt.y));
            setSelectedId(hit?.id ?? null);
            if (hit) {
                dragRef.current = { mode: "move", startX: pt.x, startY: pt.y, origX: hit.x, origY: hit.y, layerId: hit.id };
            }
            return;
        }
        if (tool === "text") {
            const layer: CanvasLayer = {
                id: uid(),
                name: "文字图层",
                kind: "text",
                x: Math.round(pt.x),
                y: Math.round(pt.y),
                w: 220,
                h: 40,
                fill: "#f5f5f7",
                stroke: "transparent",
                strokeWidth: 0,
                opacity: 1,
                text: "双击或右侧编辑文字",
                fontSize: 28,
                visible: true,
            };
            onChange({ ...doc, layers: [...doc.layers, layer] });
            setSelectedId(layer.id);
            setTool("select");
            return;
        }
        dragRef.current = { mode: "draw", startX: pt.x, startY: pt.y, origX: pt.x, origY: pt.y };
        setDraft({
            id: uid(),
            name: tool === "brush" ? "画笔路径" : tool === "rect" ? "矩形图层" : tool === "circle" ? "圆形图层" : tool === "star" ? "星形路径" : "直线路径",
            kind: tool,
            x: pt.x,
            y: pt.y,
            w: 1,
            h: 1,
            fill: tool === "line" || tool === "brush" ? "transparent" : "#3b82f6",
            stroke: tool === "line" || tool === "brush" ? "#60a5fa" : "#93c5fd",
            strokeWidth: tool === "brush" ? 6 : 2,
            opacity: 1,
            radius: tool === "rect" && variant === "figma" ? 12 : 0,
            points: tool === "brush" ? [pt] : undefined,
            visible: true,
        });
    };

    const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
        const drag = dragRef.current;
        if (!drag) return;
        const pt = canvasCoords(e);
        if (drag.mode === "move" && drag.layerId) {
            const dx = pt.x - drag.startX;
            const dy = pt.y - drag.startY;
            updateLayer(drag.layerId, { x: Math.round(drag.origX + dx), y: Math.round(drag.origY + dy) });
            return;
        }
        if (drag.mode === "draw" && draft) {
            if (draft.kind === "brush") {
                const pts = [...(draft.points || []), pt];
                const xs = pts.map((p) => p.x);
                const ys = pts.map((p) => p.y);
                setDraft({
                    ...draft,
                    points: pts,
                    x: Math.min(...xs),
                    y: Math.min(...ys),
                    w: Math.max(10, Math.max(...xs) - Math.min(...xs)),
                    h: Math.max(10, Math.max(...ys) - Math.min(...ys)),
                });
            } else if (draft.kind === "line") {
                setDraft({ ...draft, w: pt.x - drag.startX, h: pt.y - drag.startY });
            } else {
                const x = Math.min(drag.startX, pt.x);
                const y = Math.min(drag.startY, pt.y);
                setDraft({ ...draft, x, y, w: Math.max(8, Math.abs(pt.x - drag.startX)), h: Math.max(8, Math.abs(pt.y - drag.startY)) });
            }
        }
    };

    const onPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        const drag = dragRef.current;
        dragRef.current = null;
        if (drag?.mode === "draw" && draft) {
            onChange({ ...doc, layers: [...doc.layers, draft] });
            setSelectedId(draft.id);
            setDraft(null);
            if (tool !== "brush") setTool("select");
        }
    };

    const border = "1px solid rgba(255,255,255,0.08)";
    const muted = { color: "#a1a1aa", fontSize: 12 } as const;
    const toolItems: Array<{ id: Tool; label: string; icon: typeof MousePointer2 }> = [
        { id: "select", label: "选择/移动", icon: MousePointer2 },
        { id: "rect", label: variant === "figma" ? "Frame / 矩形" : "矩形", icon: Square },
        { id: "circle", label: "椭圆", icon: Circle },
        { id: "star", label: "星形矢量", icon: Star },
        { id: "line", label: "路径直线", icon: Minus },
        { id: "brush", label: "画笔", icon: Brush },
        { id: "text", label: "文字", icon: Type },
    ];

    return (
        <div style={{ display: "flex", flex: 1, minHeight: 0, height: "100%", background: "#0d0e12", color: "#f5f5f7" }}>
            {/* Left Vertical Tool Dock */}
            <aside style={{ width: 54, background: "#14151a", borderRight: border, padding: "10px 6px", display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                {toolItems.map(({ id, label, icon: Icon }) => (
                    <button
                        key={id}
                        type="button"
                        title={label}
                        aria-label={label}
                        aria-pressed={tool === id}
                        onClick={() => setTool(id)}
                        style={{
                            width: 38,
                            height: 38,
                            display: "grid",
                            placeItems: "center",
                            borderRadius: 9,
                            border: tool === id ? "1px solid #3b82f6" : "1px solid transparent",
                            background: tool === id ? "rgba(59,130,246,0.18)" : "transparent",
                            color: tool === id ? "#93c5fd" : "#d4d4d8",
                            cursor: "pointer",
                        }}
                    >
                        <Icon size={16} />
                    </button>
                ))}
                <button
                    type="button"
                    title="导入图片图层"
                    aria-label="导入图片图层"
                    onClick={() => fileInputRef.current?.click()}
                    style={{
                        width: 38,
                        height: 38,
                        display: "grid",
                        placeItems: "center",
                        borderRadius: 9,
                        border: "1px solid transparent",
                        background: "transparent",
                        color: "#d4d4d8",
                        cursor: "pointer",
                    }}
                >
                    <ImagePlus size={16} />
                </button>
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,.svg"
                    hidden
                    onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) importImageFile(f);
                    }}
                />
            </aside>

            {/* Center Interactive Canvas Stage */}
            <div
                style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                    e.preventDefault();
                    const dropped = e.dataTransfer.files?.[0];
                    if (dropped && dropped.type.startsWith("image/")) importImageFile(dropped);
                }}
            >
                <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 14px", background: "#121318", borderBottom: border, flexWrap: "wrap" }}>
                    <span style={muted}>
                        {doc.width} × {doc.height} · 图层 {doc.layers.length}
                    </span>
                    <div style={{ display: "inline-flex", gap: 4, marginLeft: 6 }}>
                        {CANVAS_PRESETS.map((preset) => {
                            const current = doc.width === preset.width && doc.height === preset.height;
                            return (
                                <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => onChange({ ...doc, width: preset.width, height: preset.height })}
                                    style={{
                                        border: current ? "1px solid rgba(59,130,246,0.55)" : "1px solid rgba(255,255,255,0.08)",
                                        background: current ? "rgba(37,99,235,0.18)" : "rgba(255,255,255,0.03)",
                                        color: current ? "#93c5fd" : "#a1a1aa",
                                        borderRadius: 6,
                                        padding: "2px 7px",
                                        fontSize: 11,
                                        cursor: "pointer",
                                    }}
                                >
                                    {preset.label.split(" · ")[0]}
                                </button>
                            );
                        })}
                    </div>
                    <div style={{ flex: 1 }} />
                    <Button size="small" icon={<ImagePlus size={13} />} onClick={() => fileInputRef.current?.click()}>
                        置入图片
                    </Button>
                    <Button size="small" type="primary" icon={<Send size={13} />} onClick={() => void sendToArtboard()}>
                        发送到创意画板
                    </Button>
                </div>
                <div style={{ flex: 1, minHeight: 0, display: "grid", placeItems: "center", padding: 18, overflow: "auto" }}>
                    <canvas
                        ref={canvasRef}
                        width={doc.width}
                        height={doc.height}
                        onPointerDown={onPointerDown}
                        onPointerMove={onPointerMove}
                        onPointerUp={onPointerUp}
                        style={{
                            width: "100%",
                            maxWidth: 960,
                            maxHeight: "100%",
                            aspectRatio: `${doc.width} / ${doc.height}`,
                            border,
                            borderRadius: 10,
                            boxShadow: "0 18px 48px rgba(0,0,0,0.48)",
                            cursor: tool === "select" ? "default" : "crosshair",
                            touchAction: "none",
                        }}
                    />
                </div>
            </div>

            {/* Right Inspector: Tabbed Layers/Properties & Image Filters (Zero Clipping) */}
            <aside style={{ width: 284, background: "#14151a", borderLeft: border, padding: 12, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, padding: 3, borderRadius: 9, background: "#0e0f13", border }}>
                    {(
                        [
                            ["layers", `图层与属性 (${doc.layers.length})`],
                            ["filters", "画质与滤镜"],
                        ] as const
                    ).map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            onClick={() => setInspectorTab(id)}
                            style={{
                                border: 0,
                                borderRadius: 7,
                                padding: "5px 8px",
                                fontSize: 12,
                                fontWeight: inspectorTab === id ? 600 : 400,
                                background: inspectorTab === id ? "#1e2029" : "transparent",
                                color: inspectorTab === id ? "#f5f5f7" : "#a1a1aa",
                                cursor: "pointer",
                            }}
                        >
                            {label}
                        </button>
                    ))}
                </div>

                {inspectorTab === "layers" ? (
                    <>
                        <div>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                                <strong style={{ fontSize: 12.5 }}>图层栈</strong>
                                <label style={{ ...muted, display: "inline-flex", alignItems: "center", gap: 6 }}>
                                    底色
                                    <input type="color" value={doc.bg} onChange={(e) => onChange({ ...doc, bg: e.target.value })} style={{ width: 24, height: 20, border: "none", background: "none" }} />
                                </label>
                            </div>
                            <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 170, overflowY: "auto" }}>
                                {[...doc.layers].reverse().map((l) => (
                                    <div
                                        key={l.id}
                                        onClick={() => setSelectedId(l.id)}
                                        style={{
                                            display: "flex",
                                            alignItems: "center",
                                            gap: 6,
                                            padding: "5px 8px",
                                            borderRadius: 7,
                                            cursor: "pointer",
                                            background: l.id === selectedId ? "rgba(59,130,246,0.16)" : "rgba(255,255,255,0.02)",
                                            border: l.id === selectedId ? "1px solid rgba(59,130,246,0.4)" : "1px solid transparent",
                                        }}
                                    >
                                        <button
                                            type="button"
                                            aria-label={l.visible ? "隐藏图层" : "显示图层"}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                updateLayer(l.id, { visible: !l.visible });
                                            }}
                                            style={{ border: 0, background: "transparent", color: l.visible ? "#d4d4d8" : "#52525b", cursor: "pointer", padding: 2 }}
                                        >
                                            {l.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                                        </button>
                                        <span style={{ flex: 1, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.name}</span>
                                        <button
                                            type="button"
                                            aria-label="上移图层"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                moveLayerOrder(l.id, 1);
                                            }}
                                            style={{ border: 0, background: "transparent", color: "#a1a1aa", cursor: "pointer", padding: 2 }}
                                        >
                                            <ArrowUp size={12} />
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="下移图层"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                moveLayerOrder(l.id, -1);
                                            }}
                                            style={{ border: 0, background: "transparent", color: "#a1a1aa", cursor: "pointer", padding: 2 }}
                                        >
                                            <ArrowDown size={12} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {selected ? (
                            <div style={{ borderTop: border, paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                                <strong style={{ fontSize: 12.5 }}>图层属性</strong>
                                <Input size="small" value={selected.name} onChange={(e) => updateLayer(selected.id, { name: e.target.value })} />
                                {selected.kind === "text" ? (
                                    <>
                                        <Input.TextArea rows={2} value={selected.text} onChange={(e) => updateLayer(selected.id, { text: e.target.value })} />
                                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                            <span style={muted}>字号</span>
                                            <InputNumber size="small" min={10} max={180} value={selected.fontSize || 24} onChange={(v) => v && updateLayer(selected.id, { fontSize: v })} />
                                        </div>
                                    </>
                                ) : null}
                                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                                    <label style={{ ...muted, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                        填充
                                        <input type="color" value={selected.fill.startsWith("#") ? selected.fill : "#3b82f6"} onChange={(e) => updateLayer(selected.id, { fill: e.target.value })} />
                                    </label>
                                    <label style={{ ...muted, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                        描边
                                        <input type="color" value={selected.stroke.startsWith("#") ? selected.stroke : "#93c5fd"} onChange={(e) => updateLayer(selected.id, { stroke: e.target.value })} />
                                    </label>
                                </div>
                                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                                    <InputNumber size="small" prefix="W" min={4} max={2000} value={Math.round(selected.w)} onChange={(v) => v !== null && updateLayer(selected.id, { w: v })} />
                                    <InputNumber size="small" prefix="H" min={0} max={2000} value={Math.round(selected.h)} onChange={(v) => v !== null && updateLayer(selected.id, { h: v })} />
                                </div>
                                <div>
                                    <div style={{ display: "flex", justifyContent: "space-between", ...muted }}>
                                        <span>不透明度</span>
                                        <span>{Math.round(selected.opacity * 100)}%</span>
                                    </div>
                                    <Slider min={0} max={100} value={Math.round(selected.opacity * 100)} onChange={(v) => updateLayer(selected.id, { opacity: v / 100 })} />
                                </div>
                                <div style={{ display: "flex", gap: 6 }}>
                                    <Button
                                        size="small"
                                        icon={<Copy size={13} />}
                                        onClick={() => {
                                            const copy: CanvasLayer = { ...selected, id: uid(), name: `${selected.name} 副本`, x: selected.x + 24, y: selected.y + 24 };
                                            onChange({ ...doc, layers: [...doc.layers, copy] });
                                            setSelectedId(copy.id);
                                        }}
                                    >
                                        复制
                                    </Button>
                                    <Button
                                        size="small"
                                        danger
                                        icon={<Trash2 size={13} />}
                                        onClick={() => {
                                            onChange({ ...doc, layers: doc.layers.filter((l) => l.id !== selected.id) });
                                            setSelectedId(null);
                                        }}
                                    >
                                        删除
                                    </Button>
                                </div>
                            </div>
                        ) : null}
                    </>
                ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                            <strong style={{ fontSize: 12.5 }}>全局画质与滤镜</strong>
                            <Button size="small" type="text" onClick={() => onChange({ ...doc, filters: { ...DEFAULT_FILTERS } })}>
                                重置
                            </Button>
                        </div>
                        {(
                            [
                                ["亮度", "brightness", 30, 200, "%"],
                                ["对比度", "contrast", 30, 200, "%"],
                                ["饱和度", "saturate", 0, 240, "%"],
                                ["色相", "hue", -180, 180, "°"],
                                ["高斯模糊", "blur", 0, 20, "px"],
                            ] as const
                        ).map(([label, key, min, max, unit]) => (
                            <div key={key}>
                                <div style={{ display: "flex", justifyContent: "space-between", ...muted }}>
                                    <span>{label}</span>
                                    <span>
                                        {doc.filters[key]}
                                        {unit}
                                    </span>
                                </div>
                                <Slider min={min} max={max} value={doc.filters[key]} onChange={(v) => onChange({ ...doc, filters: { ...doc.filters, [key]: v } })} />
                            </div>
                        ))}
                    </div>
                )}
            </aside>
        </div>
    );
}

export function CraftPhotoshop(props: CraftEditorProps) {
    return <CraftCanvasStudio {...props} variant="photoshop" />;
}
export function CraftFigma(props: CraftEditorProps) {
    return <CraftCanvasStudio {...props} variant="figma" />;
}
export function CraftIllustrator(props: CraftEditorProps) {
    return <CraftCanvasStudio {...props} variant="illustrator" />;
}
