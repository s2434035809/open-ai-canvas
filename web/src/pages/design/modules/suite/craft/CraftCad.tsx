import { useEffect, useRef, useState } from "react";
import { Button, Select, Switch } from "antd";
import { saveAs } from "file-saver";
import type { CraftEditorProps } from "./craft-types";

type Kind = "line" | "rect" | "circle" | "dim";
type Entity = { id: string; kind: Kind; x1: number; y1: number; x2: number; y2: number; layer: string; color: string; label?: string };
type CadData = { entities: Entity[]; gridSize: number; snap: boolean };
type Mode = Kind | "select";

const W = 960;
const H = 560;
const uid = () => Math.random().toString(36).slice(2, 10);

const DEFAULT: CadData = {
    gridSize: 20,
    snap: true,
    entities: [
        { id: "wall", kind: "rect", x1: 160, y1: 100, x2: 800, y2: 460, layer: "墙体", color: "#f5f5f7" },
        { id: "part", kind: "line", x1: 480, y1: 100, x2: 480, y2: 360, layer: "隔墙", color: "#3b82f6" },
        { id: "col", kind: "circle", x1: 640, y1: 280, x2: 680, y2: 280, layer: "结构", color: "#f59e0b" },
        { id: "dim", kind: "dim", x1: 160, y1: 500, x2: 800, y2: 500, layer: "标注", color: "#22d3ee", label: "6400" },
    ],
};

export function parseCraftCadData(data: unknown): CadData {
    const d = data as Partial<CadData> | null;
    if (!d || typeof d !== "object" || !Array.isArray(d.entities)) return structuredClone(DEFAULT);
    return {
        entities: d.entities as Entity[],
        gridSize: typeof d.gridSize === "number" && d.gridSize > 0 ? d.gridSize : 20,
        snap: d.snap !== false,
    };
}

const LAYERS: Record<string, string> = { 墙体: "#f5f5f7", 隔墙: "#3b82f6", 结构: "#f59e0b", 标注: "#22d3ee", 家具: "#a78bfa" };
const DXF_COLOR: Record<string, number> = { "#f5f5f7": 7, "#3b82f6": 5, "#f59e0b": 2, "#22d3ee": 4, "#a78bfa": 6 };

function toDxf(entities: Entity[]): string {
    const out: string[] = ["0", "SECTION", "2", "ENTITIES"];
    const y = (v: number) => (H - v).toFixed(3);
    const line = (e: Entity, x1: number, y1: number, x2: number, y2: number) => out.push("0", "LINE", "8", e.layer, "62", String(DXF_COLOR[e.color] ?? 7), "10", x1.toFixed(3), "20", y(y1), "30", "0", "11", x2.toFixed(3), "21", y(y2), "31", "0");
    for (const e of entities) {
        if (e.kind === "line" || e.kind === "dim") line(e, e.x1, e.y1, e.x2, e.y2);
        if (e.kind === "rect") {
            line(e, e.x1, e.y1, e.x2, e.y1);
            line(e, e.x2, e.y1, e.x2, e.y2);
            line(e, e.x2, e.y2, e.x1, e.y2);
            line(e, e.x1, e.y2, e.x1, e.y1);
        }
        if (e.kind === "circle") out.push("0", "CIRCLE", "8", e.layer, "62", String(DXF_COLOR[e.color] ?? 7), "10", e.x1.toFixed(3), "20", y(e.y1), "30", "0", "40", Math.hypot(e.x2 - e.x1, e.y2 - e.y1).toFixed(3));
        if (e.kind === "dim" && e.label) out.push("0", "TEXT", "8", e.layer, "10", ((e.x1 + e.x2) / 2).toFixed(3), "20", y((e.y1 + e.y2) / 2 - 8), "30", "0", "40", "12", "1", e.label);
    }
    out.push("0", "ENDSEC", "0", "EOF");
    return out.join("\n");
}

function Shape({ e, selected, onPick }: { e: Entity; selected?: boolean; onPick?: () => void }) {
    const stroke = selected ? "#ef4444" : e.color;
    const common = { stroke, strokeWidth: selected ? 3 : 2, fill: "none", onMouseDown: onPick, style: { cursor: onPick ? "pointer" : undefined } };
    if (e.kind === "rect") return <rect {...common} x={Math.min(e.x1, e.x2)} y={Math.min(e.y1, e.y2)} width={Math.abs(e.x2 - e.x1)} height={Math.abs(e.y2 - e.y1)} />;
    if (e.kind === "circle") return <circle {...common} cx={e.x1} cy={e.y1} r={Math.hypot(e.x2 - e.x1, e.y2 - e.y1)} />;
    if (e.kind === "dim") {
        const len = Math.round(Math.hypot(e.x2 - e.x1, e.y2 - e.y1) * 10);
        return (
            <g onMouseDown={onPick} style={common.style}>
                <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={stroke} strokeWidth={1.5} markerStart="url(#arr)" markerEnd="url(#arr)" />
                <text x={(e.x1 + e.x2) / 2} y={(e.y1 + e.y2) / 2 - 6} fill={stroke} fontSize={13} textAnchor="middle" fontFamily="monospace">
                    {e.label ?? String(len)}
                </text>
            </g>
        );
    }
    return <line {...common} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} />;
}

export function CraftCad({ data, onChange, registerExporter, active }: CraftEditorProps) {
    const doc = parseCraftCadData(data);
    const docRef = useRef(doc);
    docRef.current = doc;
    const svgRef = useRef<SVGSVGElement>(null);
    const [mode, setMode] = useState<Mode>("line");
    const [layer, setLayer] = useState("墙体");
    const [draft, setDraft] = useState<Entity | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [history, setHistory] = useState<CadData[]>([]);

    const commit = (next: CadData) => {
        setHistory((h) => [...h.slice(-49), docRef.current]);
        onChange(next);
    };

    useEffect(() => {
        if (!active) return;
        registerExporter([
            { label: "导出 DXF 图纸 (.dxf)", run: () => saveAs(new Blob([toDxf(docRef.current.entities)], { type: "application/dxf" }), "blueprint.dxf") },
            {
                label: "导出矢量 SVG (.svg)",
                run: () => {
                    const svg = svgRef.current;
                    if (!svg) return;
                    const clone = svg.cloneNode(true) as SVGSVGElement;
                    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
                    saveAs(new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }), "blueprint.svg");
                },
            },
        ]);
    }, [active, registerExporter]);

    useEffect(() => {
        if (!active) return;
        const onKey = (ev: KeyboardEvent) => {
            if ((ev.key === "Delete" || ev.key === "Backspace") && selected && !(ev.target instanceof HTMLInputElement)) {
                commit({ ...docRef.current, entities: docRef.current.entities.filter((e) => e.id !== selected) });
                setSelected(null);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });

    const point = (ev: React.MouseEvent) => {
        const r = svgRef.current!.getBoundingClientRect();
        let x = ((ev.clientX - r.left) / r.width) * W;
        let y = ((ev.clientY - r.top) / r.height) * H;
        if (doc.snap) {
            x = Math.round(x / doc.gridSize) * doc.gridSize;
            y = Math.round(y / doc.gridSize) * doc.gridSize;
        }
        return { x, y };
    };

    const down = (ev: React.MouseEvent) => {
        if (mode === "select") {
            if (ev.target === ev.currentTarget || (ev.target as Element).getAttribute("data-bg")) setSelected(null);
            return;
        }
        const p = point(ev);
        setDraft({ id: uid(), kind: mode, x1: p.x, y1: p.y, x2: p.x, y2: p.y, layer, color: LAYERS[layer] });
    };
    const move = (ev: React.MouseEvent) => {
        if (!draft) return;
        const p = point(ev);
        setDraft({ ...draft, x2: p.x, y2: p.y });
    };
    const up = () => {
        if (draft && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 2) commit({ ...doc, entities: [...doc.entities, draft] });
        setDraft(null);
    };

    const grid = [];
    for (let x = 0; x <= W; x += doc.gridSize) grid.push(<line key={`x${x}`} x1={x} y1={0} x2={x} y2={H} stroke={x % (doc.gridSize * 5) ? "rgba(59,130,246,0.10)" : "rgba(59,130,246,0.25)"} />);
    for (let y = 0; y <= H; y += doc.gridSize) grid.push(<line key={`y${y}`} x1={0} y1={y} x2={W} y2={y} stroke={y % (doc.gridSize * 5) ? "rgba(59,130,246,0.10)" : "rgba(59,130,246,0.25)"} />);

    const modes: [Mode, string][] = [
        ["select", "选择"],
        ["line", "直线"],
        ["rect", "矩形"],
        ["circle", "圆"],
        ["dim", "标注"],
    ];
    const sel = doc.entities.find((e) => e.id === selected);

    return (
        <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "#0d0e12", color: "#f5f5f7" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", padding: 10, borderBottom: "1px solid rgba(255,255,255,0.08)", background: "#14151a", flexWrap: "wrap" }}>
                {modes.map(([m, label]) => (
                    <Button key={m} size="small" type={mode === m ? "primary" : "default"} onClick={() => setMode(m)}>
                        {label}
                    </Button>
                ))}
                <span style={{ color: "#a1a1aa", marginLeft: 12 }}>图层</span>
                <Select
                    size="small"
                    value={layer}
                    onChange={setLayer}
                    style={{ width: 110 }}
                    options={Object.entries(LAYERS).map(([k, c]) => ({
                        value: k,
                        label: (
                            <span>
                                <span style={{ display: "inline-block", width: 10, height: 10, background: c, marginRight: 6, borderRadius: 2 }} />
                                {k}
                            </span>
                        ),
                    }))}
                />
                <span style={{ color: "#a1a1aa", marginLeft: 12 }}>吸附</span>
                <Switch size="small" checked={doc.snap} onChange={(snap) => onChange({ ...doc, snap })} />
                <Select size="small" value={doc.gridSize} onChange={(gridSize) => onChange({ ...doc, gridSize })} style={{ width: 80 }} options={[10, 20, 40].map((v) => ({ value: v, label: `${v}px` }))} />
                <div style={{ flex: 1 }} />
                <Button
                    size="small"
                    disabled={!sel}
                    danger
                    onClick={() => {
                        commit({ ...doc, entities: doc.entities.filter((e) => e.id !== selected) });
                        setSelected(null);
                    }}
                >
                    删除
                </Button>
                <Button
                    size="small"
                    disabled={!history.length}
                    onClick={() => {
                        onChange(history[history.length - 1]);
                        setHistory((h) => h.slice(0, -1));
                    }}
                >
                    撤销
                </Button>
                <Button size="small" onClick={() => commit({ ...doc, entities: [] })}>
                    清空
                </Button>
            </div>
            <div style={{ flex: 1, padding: 16, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <svg
                    ref={svgRef}
                    viewBox={`0 0 ${W} ${H}`}
                    style={{ width: "100%", maxHeight: "100%", background: "#0b1220", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8, cursor: mode === "select" ? "default" : "crosshair" }}
                    onMouseDown={down}
                    onMouseMove={move}
                    onMouseUp={up}
                    onMouseLeave={up}
                >
                    <defs>
                        <marker id="arr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                            <path d="M0,0 L10,5 L0,10 z" fill="#22d3ee" />
                        </marker>
                    </defs>
                    <rect data-bg="1" x={0} y={0} width={W} height={H} fill="#0b1220" />
                    <g pointerEvents="none">{grid}</g>
                    {doc.entities.map((e) => (
                        <Shape key={e.id} e={e} selected={e.id === selected} onPick={mode === "select" ? () => setSelected(e.id) : undefined} />
                    ))}
                    {draft && <Shape e={draft} />}
                </svg>
            </div>
            <div style={{ padding: "6px 12px", color: "#a1a1aa", fontSize: 12, borderTop: "1px solid rgba(255,255,255,0.08)" }}>
                {doc.entities.length} 个图元 {sel ? `· 已选 ${sel.kind} (${sel.layer})，按 Delete 删除` : ""}
            </div>
        </div>
    );
}

export default CraftCad;
