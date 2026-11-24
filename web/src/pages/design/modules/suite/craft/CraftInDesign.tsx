import { useEffect, useRef, useState } from "react";
import { Button, Input, InputNumber, Select, Switch } from "antd";
import { Copy, Plus, Trash2 } from "lucide-react";
import { saveAs } from "file-saver";
import type { CraftEditorProps } from "./craft-types";

type Preset = "A4" | "画册" | "海报" | "杂志跨页";
type Frame = { id: string; kind: "headline" | "body" | "image"; x: number; y: number; w: number; h: number; text: string; fontSize: number; color: string };
type Page = { id: string; title: string; frames: Frame[] };
type InDesignData = { preset: Preset; columns: number; showGuides: boolean; pages: Page[] };

const SIZES: Record<Preset, { w: number; h: number; css: string }> = {
    A4: { w: 595, h: 842, css: "210mm 297mm" },
    画册: { w: 700, h: 700, css: "210mm 210mm" },
    海报: { w: 595, h: 892, css: "500mm 750mm" },
    杂志跨页: { w: 1190, h: 842, css: "420mm 297mm" },
};
const MARGIN = 48;
const GUTTER = 16;
const uid = () => Math.random().toString(36).slice(2, 10);

const DEFAULT: InDesignData = {
    preset: "A4",
    columns: 3,
    showGuides: true,
    pages: [
        {
            id: "p1",
            title: "封面",
            frames: [
                { id: "f1", kind: "image", x: 48, y: 48, w: 499, h: 420, text: "主视觉图像", fontSize: 14, color: "#a1a1aa" },
                { id: "f2", kind: "headline", x: 48, y: 500, w: 499, h: 120, text: "光影之间的城市叙事", fontSize: 40, color: "#111111" },
                { id: "f3", kind: "body", x: 48, y: 640, w: 320, h: 150, text: "本期专题记录十二位摄影师在城市夜色中的观察，以光为笔，重新书写日常空间的诗意与节奏。", fontSize: 12, color: "#333333" },
            ],
        },
        {
            id: "p2",
            title: "内页",
            frames: [
                { id: "f4", kind: "headline", x: 48, y: 48, w: 499, h: 70, text: "第一章 · 黄昏", fontSize: 28, color: "#111111" },
                { id: "f5", kind: "body", x: 48, y: 140, w: 155, h: 650, text: "当太阳沉入地平线，城市的轮廓开始被灯光重新勾勒。街道、橱窗与车流构成流动的画面，摄影师在快门之间捕捉转瞬即逝的温度。", fontSize: 11, color: "#333333" },
                { id: "f6", kind: "image", x: 219, y: 140, w: 328, h: 400, text: "图像占位", fontSize: 14, color: "#a1a1aa" },
            ],
        },
    ],
};

export function parseCraftInDesignData(data: unknown): InDesignData {
    const d = data as Partial<InDesignData> | null;
    if (!d || typeof d !== "object" || !Array.isArray(d.pages) || !d.pages.length) return structuredClone(DEFAULT);
    return {
        preset: d.preset && d.preset in SIZES ? d.preset : "A4",
        columns: typeof d.columns === "number" && d.columns > 0 ? d.columns : 3,
        showGuides: d.showGuides !== false,
        pages: d.pages as Page[],
    };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function pageSvg(page: Page, preset: Preset): string {
    const { w, h } = SIZES[preset];
    const frames = page.frames
        .map((f) => {
            if (f.kind === "image")
                return `<rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" fill="#e5e7eb" stroke="#9ca3af"/><line x1="${f.x}" y1="${f.y}" x2="${f.x + f.w}" y2="${f.y + f.h}" stroke="#9ca3af"/><line x1="${f.x + f.w}" y1="${f.y}" x2="${f.x}" y2="${f.y + f.h}" stroke="#9ca3af"/>`;
            return `<foreignObject x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}"><div xmlns="http://www.w3.org/1999/xhtml" style="font-family:serif;font-size:${f.fontSize}px;color:${f.color};font-weight:${f.kind === "headline" ? 700 : 400};line-height:1.4">${esc(f.text)}</div></foreignObject>`;
        })
        .join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#ffffff"/>${frames}</svg>`;
}

function toHtml(doc: InDesignData): string {
    const { w, h, css } = SIZES[doc.preset];
    const pages = doc.pages
        .map((p) => {
            const frames = p.frames
                .map((f) => {
                    const pos = `left:${(f.x / w) * 100}%;top:${(f.y / h) * 100}%;width:${(f.w / w) * 100}%;height:${(f.h / h) * 100}%`;
                    if (f.kind === "image") return `<div class="img" style="${pos}">${esc(f.text)}</div>`;
                    return `<div class="${f.kind}" style="${pos};font-size:${f.fontSize}pt;color:${f.color}">${esc(f.text)}</div>`;
                })
                .join("");
            return `<section class="page">${frames}</section>`;
        })
        .join("\n");
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(doc.pages[0]?.title ?? "版式")}</title><style>
@page{size:${css};margin:0}
*{box-sizing:border-box}body{margin:0;background:#888}
.page{position:relative;width:${css.split(" ")[0]};height:${css.split(" ")[1]};background:#fff;margin:0 auto 12px;overflow:hidden;page-break-after:always;break-after:page}
.page>div{position:absolute;font-family:"Songti SC",serif;line-height:1.45;overflow:hidden}
.headline{font-weight:700}.img{background:#e5e7eb;border:1px solid #9ca3af;display:flex;align-items:center;justify-content:center;color:#6b7280;font-family:sans-serif}
@media print{body{background:none}.page{margin:0}}
</style></head><body>
${pages}
</body></html>`;
}

export function CraftInDesign({ data, onChange, registerExporter, active }: CraftEditorProps) {
    const doc = parseCraftInDesignData(data);
    const docRef = useRef(doc);
    docRef.current = doc;
    const [pageIdx, setPageIdx] = useState(0);
    const [selected, setSelected] = useState<string | null>(null);
    const drag = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number; scale: number } | null>(null);
    const idx = Math.min(pageIdx, doc.pages.length - 1);
    const page = doc.pages[idx];
    const size = SIZES[doc.preset];
    const frame = page.frames.find((f) => f.id === selected);
    const pageIdxRef = useRef(idx);
    pageIdxRef.current = idx;

    useEffect(() => {
        if (!active) return;
        registerExporter([
            { label: "导出可打印 HTML/PDF (.html)", run: () => saveAs(new Blob([toHtml(docRef.current)], { type: "text/html;charset=utf-8" }), "layout-print.html") },
            {
                label: "导出当前页 SVG (.svg)",
                run: () => {
                    const d = docRef.current;
                    const p = d.pages[pageIdxRef.current];
                    saveAs(new Blob([pageSvg(p, d.preset)], { type: "image/svg+xml" }), `${p.title || "page"}.svg`);
                },
            },
        ]);
    }, [active, registerExporter]);

    const setPages = (pages: Page[]) => onChange({ ...doc, pages });
    const updateFrame = (id: string, patch: Partial<Frame>) => setPages(doc.pages.map((p, i) => (i === idx ? { ...p, frames: p.frames.map((f) => (f.id === id ? { ...f, ...patch } : f)) } : p)));
    const addFrame = (kind: Frame["kind"]) => {
        const f: Frame = {
            id: uid(),
            kind,
            x: MARGIN + 20,
            y: MARGIN + 20,
            w: kind === "headline" ? 360 : 200,
            h: kind === "headline" ? 70 : 220,
            text: kind === "headline" ? "新标题" : kind === "body" ? "在此输入正文内容。" : "图像占位",
            fontSize: kind === "headline" ? 28 : 12,
            color: kind === "image" ? "#a1a1aa" : "#111111",
        };
        setPages(doc.pages.map((p, i) => (i === idx ? { ...p, frames: [...p.frames, f] } : p)));
        setSelected(f.id);
    };
    const deleteFrame = () => {
        setPages(doc.pages.map((p, i) => (i === idx ? { ...p, frames: p.frames.filter((f) => f.id !== selected) } : p)));
        setSelected(null);
    };

    const colW = (size.w - MARGIN * 2 - GUTTER * (doc.columns - 1)) / doc.columns;
    const scale = Math.min(1, 560 / size.w, 680 / size.h);

    const onMove = (ev: React.MouseEvent) => {
        const d = drag.current;
        if (!d) return;
        updateFrame(d.id, { x: Math.round(d.ox + (ev.clientX - d.sx) / d.scale), y: Math.round(d.oy + (ev.clientY - d.sy) / d.scale) });
    };

    const panel = { background: "#14151a", borderColor: "rgba(255,255,255,0.08)", borderStyle: "solid", borderWidth: 0 } as const;
    const lbl = { color: "#a1a1aa", fontSize: 12, margin: "10px 0 4px" } as const;

    return (
        <div style={{ display: "flex", height: "100%", background: "#0d0e12", color: "#f5f5f7" }}>
            <div style={{ ...panel, borderRightWidth: 1, width: 150, padding: 10, overflowY: "auto" }}>
                <div style={{ display: "flex", gap: 4, marginBottom: 10 }}>
                    <Button
                        size="small"
                        icon={<Plus size={14} />}
                        title="添加页面"
                        onClick={() => {
                            setPages([...doc.pages, { id: uid(), title: `第 ${doc.pages.length + 1} 页`, frames: [] }]);
                            setPageIdx(doc.pages.length);
                        }}
                    />
                    <Button
                        size="small"
                        icon={<Copy size={14} />}
                        title="复制页面"
                        onClick={() => {
                            const c = { ...structuredClone(page), id: uid(), title: `${page.title} 副本` };
                            c.frames.forEach((f) => (f.id = uid()));
                            const pages = [...doc.pages];
                            pages.splice(idx + 1, 0, c);
                            setPages(pages);
                            setPageIdx(idx + 1);
                        }}
                    />
                    <Button
                        size="small"
                        danger
                        disabled={doc.pages.length <= 1}
                        icon={<Trash2 size={14} />}
                        title="删除页面"
                        onClick={() => {
                            setPages(doc.pages.filter((_, i) => i !== idx));
                            setPageIdx(Math.max(0, idx - 1));
                            setSelected(null);
                        }}
                    />
                </div>
                {doc.pages.map((p, i) => (
                    <div
                        key={p.id}
                        onClick={() => {
                            setPageIdx(i);
                            setSelected(null);
                        }}
                        style={{ padding: 8, marginBottom: 8, borderRadius: 6, cursor: "pointer", border: `1px solid ${i === idx ? "#3b82f6" : "rgba(255,255,255,0.08)"}`, background: i === idx ? "rgba(59,130,246,0.12)" : "transparent" }}
                    >
                        <div style={{ background: "#fff", aspectRatio: `${size.w}/${size.h}`, borderRadius: 2, marginBottom: 6 }} />
                        <div style={{ fontSize: 12 }}>
                            {i + 1}. {p.title}
                        </div>
                    </div>
                ))}
            </div>

            <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
                <div style={{ ...panel, borderBottomWidth: 1, display: "flex", gap: 8, alignItems: "center", padding: 8 }}>
                    <Select size="small" value={doc.preset} style={{ width: 110 }} onChange={(preset) => onChange({ ...doc, preset })} options={Object.keys(SIZES).map((k) => ({ value: k, label: k }))} />
                    <span style={{ color: "#a1a1aa" }}>分栏</span>
                    <InputNumber size="small" min={1} max={8} value={doc.columns} onChange={(v) => v && onChange({ ...doc, columns: v })} style={{ width: 60 }} />
                    <span style={{ color: "#a1a1aa" }}>参考线</span>
                    <Switch size="small" checked={doc.showGuides} onChange={(showGuides) => onChange({ ...doc, showGuides })} />
                    <div style={{ flex: 1 }} />
                    <Input size="small" value={page.title} style={{ width: 140 }} onChange={(e) => setPages(doc.pages.map((p, i) => (i === idx ? { ...p, title: e.target.value } : p)))} />
                </div>
                <div style={{ flex: 1, overflow: "auto", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }} onMouseMove={onMove} onMouseUp={() => (drag.current = null)} onMouseLeave={() => (drag.current = null)}>
                    <div onMouseDown={(e) => e.target === e.currentTarget && setSelected(null)} style={{ position: "relative", width: size.w * scale, height: size.h * scale, background: "#fff", boxShadow: "0 10px 40px rgba(0,0,0,0.6)", flexShrink: 0 }}>
                        {doc.showGuides && (
                            <>
                                <div style={{ position: "absolute", left: MARGIN * scale, top: MARGIN * scale, right: MARGIN * scale, bottom: MARGIN * scale, border: "1px solid #e11d8f", pointerEvents: "none" }} />
                                {Array.from({ length: doc.columns }, (_, c) => (
                                    <div
                                        key={c}
                                        style={{
                                            position: "absolute",
                                            top: MARGIN * scale,
                                            bottom: MARGIN * scale,
                                            left: (MARGIN + c * (colW + GUTTER)) * scale,
                                            width: colW * scale,
                                            borderLeft: "1px solid #06b6d4",
                                            borderRight: "1px solid #06b6d4",
                                            background: "rgba(6,182,212,0.04)",
                                            pointerEvents: "none",
                                        }}
                                    />
                                ))}
                            </>
                        )}
                        {page.frames.map((f) => (
                            <div
                                key={f.id}
                                onMouseDown={(ev) => {
                                    ev.stopPropagation();
                                    setSelected(f.id);
                                    drag.current = { id: f.id, sx: ev.clientX, sy: ev.clientY, ox: f.x, oy: f.y, scale };
                                }}
                                style={{
                                    position: "absolute",
                                    left: f.x * scale,
                                    top: f.y * scale,
                                    width: f.w * scale,
                                    height: f.h * scale,
                                    cursor: "move",
                                    overflow: "hidden",
                                    outline: f.id === selected ? "2px solid #3b82f6" : "1px dashed rgba(59,130,246,0.35)",
                                    fontSize: f.fontSize * scale,
                                    color: f.color,
                                    fontWeight: f.kind === "headline" ? 700 : 400,
                                    lineHeight: 1.4,
                                    fontFamily: "serif",
                                    ...(f.kind === "image"
                                        ? {
                                              background:
                                                  "linear-gradient(to top right, transparent calc(50% - 1px), #9ca3af, transparent calc(50% + 1px)), linear-gradient(to top left, transparent calc(50% - 1px), #9ca3af, transparent calc(50% + 1px)), #e5e7eb",
                                              display: "flex",
                                              alignItems: "center",
                                              justifyContent: "center",
                                              fontFamily: "sans-serif",
                                          }
                                        : {}),
                                }}
                            >
                                {f.text}
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div style={{ ...panel, borderLeftWidth: 1, width: 240, padding: 12, overflowY: "auto" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <Button size="small" onClick={() => addFrame("headline")}>
                        + 标题框
                    </Button>
                    <Button size="small" onClick={() => addFrame("body")}>
                        + 正文框
                    </Button>
                    <Button size="small" onClick={() => addFrame("image")}>
                        + 图像占位框
                    </Button>
                </div>
                {frame ? (
                    <>
                        <div style={lbl}>文本</div>
                        <Input.TextArea rows={4} value={frame.text} onChange={(e) => updateFrame(frame.id, { text: e.target.value })} />
                        <div style={lbl}>字号 / 颜色</div>
                        <div style={{ display: "flex", gap: 6 }}>
                            <InputNumber size="small" min={6} max={200} value={frame.fontSize} onChange={(v) => v && updateFrame(frame.id, { fontSize: v })} />
                            <input type="color" value={frame.color} onChange={(e) => updateFrame(frame.id, { color: e.target.value })} style={{ width: 40, height: 24, border: "none", background: "none" }} />
                        </div>
                        {(["x", "y", "w", "h"] as const).map((k) => (
                            <div key={k} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                                <span style={{ color: "#a1a1aa", width: 30 }}>{{ x: "X", y: "Y", w: "宽", h: "高" }[k]}</span>
                                <InputNumber size="small" style={{ flex: 1 }} value={frame[k]} onChange={(v) => v !== null && updateFrame(frame.id, { [k]: v })} />
                            </div>
                        ))}
                        <Button danger size="small" block style={{ marginTop: 12 }} onClick={deleteFrame}>
                            删除框架
                        </Button>
                    </>
                ) : (
                    <div style={{ ...lbl, marginTop: 16 }}>选择页面上的框架以编辑属性，可直接拖动定位。</div>
                )}
            </div>
        </div>
    );
}

export default CraftInDesign;
