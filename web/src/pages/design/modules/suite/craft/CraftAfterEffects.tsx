import { useEffect, useRef, useState } from "react";
import { Button, Input, InputNumber, Slider } from "antd";
import { Pause, Play } from "lucide-react";
import { saveAs } from "file-saver";
import type { CraftEditorProps } from "./craft-types";

type Layer = {
    id: string;
    name: string;
    kind: "text" | "rect" | "circle";
    text?: string;
    color: string;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    startScale: number;
    endScale: number;
    startOpacity: number;
    endOpacity: number;
    startRot: number;
    endRot: number;
    startTime: number;
    endTime: number;
};
type AeData = { duration: number; fps: number; bg: string; layers: Layer[] };

const W = 960;
const H = 540;
const uid = () => Math.random().toString(36).slice(2, 10);

const DEFAULT: AeData = {
    duration: 5,
    fps: 30,
    bg: "#0d0e12",
    layers: [
        { id: "glow", name: "背景光晕", kind: "circle", color: "#3b82f6", startX: 480, startY: 270, endX: 480, endY: 270, startScale: 0.4, endScale: 1.6, startOpacity: 0, endOpacity: 0.35, startRot: 0, endRot: 0, startTime: 0, endTime: 3 },
        {
            id: "title",
            name: "主标题",
            kind: "text",
            text: "影策 CREATIVE",
            color: "#f5f5f7",
            startX: 480,
            startY: 300,
            endX: 480,
            endY: 250,
            startScale: 0.9,
            endScale: 1,
            startOpacity: 0,
            endOpacity: 1,
            startRot: 0,
            endRot: 0,
            startTime: 0.5,
            endTime: 1.8,
        },
        {
            id: "sub",
            name: "副标题",
            kind: "text",
            text: "Motion · Design · Story",
            color: "#a1a1aa",
            startX: 480,
            startY: 350,
            endX: 480,
            endY: 320,
            startScale: 0.5,
            endScale: 0.5,
            startOpacity: 0,
            endOpacity: 1,
            startRot: 0,
            endRot: 0,
            startTime: 1.4,
            endTime: 2.6,
        },
    ],
};

export function parseCraftAfterEffectsData(data: unknown): AeData {
    const d = data as Partial<AeData> | null;
    if (!d || typeof d !== "object" || !Array.isArray(d.layers)) return structuredClone(DEFAULT);
    return {
        duration: typeof d.duration === "number" && d.duration > 0 ? d.duration : 5,
        fps: typeof d.fps === "number" && d.fps > 0 ? d.fps : 30,
        bg: typeof d.bg === "string" ? d.bg : "#0d0e12",
        layers: d.layers as Layer[],
    };
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function render(ctx: CanvasRenderingContext2D, doc: AeData, time: number) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = doc.bg;
    ctx.fillRect(0, 0, W, H);
    for (const l of doc.layers) {
        const span = Math.max(0.001, l.endTime - l.startTime);
        const t = ease(Math.min(1, Math.max(0, (time - l.startTime) / span)));
        const opacity = Math.min(1, Math.max(0, lerp(l.startOpacity, l.endOpacity, t)));
        if (opacity <= 0) continue;
        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.translate(lerp(l.startX, l.endX, t), lerp(l.startY, l.endY, t));
        ctx.rotate((lerp(l.startRot, l.endRot, t) * Math.PI) / 180);
        const s = lerp(l.startScale, l.endScale, t);
        ctx.scale(s, s);
        ctx.fillStyle = l.color;
        if (l.kind === "text") {
            ctx.font = "700 72px -apple-system, 'PingFang SC', sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(l.text ?? "", 0, 0);
        } else if (l.kind === "rect") {
            ctx.fillRect(-100, -60, 200, 120);
        } else {
            const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 200);
            g.addColorStop(0, l.color);
            g.addColorStop(1, "transparent");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(0, 0, 200, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
}

type PresetFn = (l: Layer) => Partial<Layer>;
const PRESETS: Record<string, PresetFn> = {
    淡入上浮: (l) => ({ startOpacity: 0, endOpacity: 1, startY: l.endY + 50, startX: l.endX, startScale: l.endScale, startRot: l.endRot }),
    弹跳入场: (l) => ({ startOpacity: 0, endOpacity: 1, startScale: 0.1, endScale: l.endScale || 1, startY: l.endY - 120, startX: l.endX, startRot: l.endRot }),
    旋转揭示: (l) => ({ startOpacity: 0, endOpacity: 1, startRot: -180, endRot: 0, startScale: 0.3, endScale: l.endScale || 1, startX: l.endX, startY: l.endY }),
};

const PROPS: [string, keyof Layer, keyof Layer, number][] = [
    ["X", "startX", "endX", 1],
    ["Y", "startY", "endY", 1],
    ["缩放", "startScale", "endScale", 0.05],
    ["不透明度", "startOpacity", "endOpacity", 0.05],
    ["旋转°", "startRot", "endRot", 1],
    ["时间 s", "startTime", "endTime", 0.1],
];

export function CraftAfterEffects({ data, onChange, registerExporter, active }: CraftEditorProps) {
    const doc = parseCraftAfterEffectsData(data);
    const docRef = useRef(doc);
    docRef.current = doc;
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [time, setTime] = useState(1.8);
    const [playing, setPlaying] = useState(false);
    const [selected, setSelected] = useState<string | null>(doc.layers[1]?.id ?? null);
    const layer = doc.layers.find((l) => l.id === selected);

    useEffect(() => {
        const ctx = canvasRef.current?.getContext("2d");
        if (ctx) render(ctx, doc, time);
    });

    useEffect(() => {
        if (!playing || !active) return;
        let raf = 0;
        let last = performance.now();
        const tick = (now: number) => {
            const dt = (now - last) / 1000;
            last = now;
            setTime((t) => (t + dt) % docRef.current.duration);
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [playing, active]);

    useEffect(() => {
        if (!active) return;
        registerExporter([
            {
                label: "导出当前帧 PNG (.png)",
                run: () =>
                    new Promise<void>((resolve, reject) => {
                        const c = canvasRef.current;
                        if (!c) return reject(new Error("画布未就绪"));
                        c.toBlob((b) => (b ? (saveAs(b, "frame.png"), resolve()) : reject(new Error("PNG 导出失败"))), "image/png");
                    }),
            },
            { label: "导出合成 JSON (.ae.json)", run: () => saveAs(new Blob([JSON.stringify(docRef.current, null, 2)], { type: "application/json" }), "composition.ae.json") },
        ]);
    }, [active, registerExporter]);

    const update = (id: string, patch: Partial<Layer>) => onChange({ ...doc, layers: doc.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
    const addLayer = (kind: Layer["kind"]) => {
        const l: Layer = {
            id: uid(),
            name: kind === "text" ? "文字图层" : kind === "rect" ? "矩形图层" : "圆形图层",
            kind,
            text: kind === "text" ? "新文字" : undefined,
            color: kind === "text" ? "#f5f5f7" : "#3b82f6",
            startX: 480,
            startY: 320,
            endX: 480,
            endY: 270,
            startScale: 1,
            endScale: 1,
            startOpacity: 0,
            endOpacity: 1,
            startRot: 0,
            endRot: 0,
            startTime: Math.min(time, doc.duration - 1),
            endTime: Math.min(time + 1, doc.duration),
        };
        onChange({ ...doc, layers: [...doc.layers, l] });
        setSelected(l.id);
    };

    const border = "1px solid rgba(255,255,255,0.08)";
    const muted = { color: "#a1a1aa", fontSize: 12 } as const;

    return (
        <div style={{ display: "flex", height: "100%", background: "#0d0e12", color: "#f5f5f7" }}>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
                <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, minHeight: 0 }}>
                    <canvas ref={canvasRef} width={W} height={H} style={{ width: "100%", maxWidth: W, maxHeight: "100%", aspectRatio: "16/9", border, borderRadius: 8 }} />
                </div>
                <div style={{ background: "#14151a", borderTop: border, padding: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <Button type="primary" size="small" icon={playing ? <Pause size={14} /> : <Play size={14} />} onClick={() => setPlaying((p) => !p)} />
                        <Slider
                            style={{ flex: 1 }}
                            min={0}
                            max={doc.duration}
                            step={1 / doc.fps}
                            value={time}
                            onChange={(v) => {
                                setPlaying(false);
                                setTime(v);
                            }}
                            tooltip={{ formatter: (v) => `${(v ?? 0).toFixed(2)}s` }}
                        />
                        <span style={{ ...muted, fontFamily: "monospace", width: 90 }}>
                            {time.toFixed(2)}s / {doc.duration}s
                        </span>
                        <span style={muted}>时长</span>
                        <InputNumber size="small" min={1} max={60} value={doc.duration} onChange={(v) => v && onChange({ ...doc, duration: v })} style={{ width: 60 }} />
                    </div>
                    <div style={{ marginTop: 8, maxHeight: 140, overflowY: "auto" }}>
                        {doc.layers.map((l) => (
                            <div key={l.id} onClick={() => setSelected(l.id)} style={{ display: "flex", alignItems: "center", height: 24, cursor: "pointer", background: l.id === selected ? "rgba(59,130,246,0.12)" : "transparent", borderRadius: 4 }}>
                                <span style={{ width: 110, fontSize: 12, paddingLeft: 6, overflow: "hidden", whiteSpace: "nowrap" }}>{l.name}</span>
                                <div style={{ flex: 1, position: "relative", height: 10, background: "rgba(255,255,255,0.04)", borderRadius: 3 }}>
                                    <div
                                        style={{
                                            position: "absolute",
                                            left: `${(l.startTime / doc.duration) * 100}%`,
                                            width: `${(Math.max(0, l.endTime - l.startTime) / doc.duration) * 100}%`,
                                            top: 0,
                                            bottom: 0,
                                            background: l.color,
                                            opacity: 0.7,
                                            borderRadius: 3,
                                        }}
                                    />
                                    <div style={{ position: "absolute", left: `${(time / doc.duration) * 100}%`, top: -4, bottom: -4, width: 1, background: "#ef4444" }} />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div style={{ width: 280, background: "#14151a", borderLeft: border, padding: 12, overflowY: "auto" }}>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Button size="small" onClick={() => addLayer("text")}>
                        + 文字
                    </Button>
                    <Button size="small" onClick={() => addLayer("rect")}>
                        + 矩形
                    </Button>
                    <Button size="small" onClick={() => addLayer("circle")}>
                        + 圆形
                    </Button>
                </div>
                <div style={{ ...muted, marginTop: 10 }}>背景色</div>
                <input type="color" value={doc.bg} onChange={(e) => onChange({ ...doc, bg: e.target.value })} style={{ width: 40, height: 24, border: "none", background: "none" }} />
                {layer ? (
                    <>
                        <div style={{ ...muted, marginTop: 10 }}>图层名称 / 颜色</div>
                        <div style={{ display: "flex", gap: 6 }}>
                            <Input size="small" value={layer.name} onChange={(e) => update(layer.id, { name: e.target.value })} />
                            <input type="color" value={layer.color} onChange={(e) => update(layer.id, { color: e.target.value })} style={{ width: 36, height: 24, border: "none", background: "none" }} />
                        </div>
                        {layer.kind === "text" && (
                            <>
                                <div style={{ ...muted, marginTop: 8 }}>文字</div>
                                <Input size="small" value={layer.text} onChange={(e) => update(layer.id, { text: e.target.value })} />
                            </>
                        )}
                        <div style={{ ...muted, marginTop: 10 }}>快速动效</div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {Object.entries(PRESETS).map(([k, fn]) => (
                                <Button
                                    key={k}
                                    size="small"
                                    onClick={() => {
                                        update(layer.id, fn(layer));
                                        setTime(layer.startTime);
                                        setPlaying(true);
                                    }}
                                >
                                    {k}
                                </Button>
                            ))}
                        </div>
                        <div style={{ display: "flex", ...muted, marginTop: 12 }}>
                            <span style={{ width: 70 }}>关键帧</span>
                            <span style={{ flex: 1 }}>起始</span>
                            <span style={{ flex: 1 }}>结束</span>
                        </div>
                        {PROPS.map(([label, a, b, step]) => (
                            <div key={label} style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 6 }}>
                                <span style={{ ...muted, width: 66 }}>{label}</span>
                                <InputNumber size="small" step={step} style={{ flex: 1 }} value={layer[a] as number} onChange={(v) => v !== null && update(layer.id, { [a]: v })} />
                                <InputNumber size="small" step={step} style={{ flex: 1 }} value={layer[b] as number} onChange={(v) => v !== null && update(layer.id, { [b]: v })} />
                            </div>
                        ))}
                        <Button
                            danger
                            size="small"
                            block
                            style={{ marginTop: 12 }}
                            onClick={() => {
                                onChange({ ...doc, layers: doc.layers.filter((l) => l.id !== layer.id) });
                                setSelected(null);
                            }}
                        >
                            删除图层
                        </Button>
                    </>
                ) : (
                    <div style={{ ...muted, marginTop: 16 }}>在时间线中选择图层以编辑关键帧。</div>
                )}
            </div>
        </div>
    );
}

export default CraftAfterEffects;
