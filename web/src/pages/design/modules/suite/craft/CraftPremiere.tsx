import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Input, InputNumber, Select, Slider } from "antd";
import { ArrowLeft, ArrowRight, ExternalLink, Film, Pause, Play, Plus, Scissors, Trash2, Upload } from "lucide-react";
import { useNavigate } from "react-router";
import { saveAs } from "file-saver";
import type { CraftEditorProps } from "./craft-types";

export type PremiereClip = {
    id: string;
    name: string;
    kind: "title" | "image" | "video";
    duration: number;
    color: string;
    subtitle: string;
    transition: "cut" | "fade" | "dissolve";
    volume: number;
    speed: number;
    src?: string;
};

export type PremiereData = {
    fps: number;
    aspect: "16:9" | "9:16" | "1:1";
    clips: PremiereClip[];
};

const uid = () => Math.random().toString(36).slice(2, 10);

const DEFAULT_PREMIERE: PremiereData = {
    fps: 30,
    aspect: "16:9",
    clips: [
        { id: "clip-1", name: "镜 01 · 城市夜色开场", kind: "title", duration: 3.5, color: "#1d4ed8", subtitle: "第一幕 · 霓虹雨夜", transition: "fade", volume: 100, speed: 1 },
        { id: "clip-2", name: "镜 02 · 主体人物推近", kind: "title", duration: 4.0, color: "#7c3aed", subtitle: "缓慢推进至人物特写", transition: "dissolve", volume: 100, speed: 1 },
        { id: "clip-3", name: "镜 03 · 片尾定格落版", kind: "title", duration: 3.0, color: "#0f766e", subtitle: "影策 · PREMIERE TIMELINE", transition: "cut", volume: 100, speed: 1 },
    ],
};

export function parseCraftPremiereData(data: unknown): PremiereData {
    const d = data as Partial<PremiereData> | null;
    if (!d || typeof d !== "object" || !Array.isArray(d.clips) || !d.clips.length) return structuredClone(DEFAULT_PREMIERE);
    return {
        fps: typeof d.fps === "number" && d.fps > 0 ? d.fps : 30,
        aspect: d.aspect === "9:16" || d.aspect === "1:1" ? d.aspect : "16:9",
        clips: d.clips as PremiereClip[],
    };
}

export function CraftPremiere({ data, onChange, file, registerExporter, active, onError }: CraftEditorProps) {
    const navigate = useNavigate();
    const doc = parseCraftPremiereData(data);
    const docRef = useRef(doc);
    docRef.current = doc;
    const [time, setTime] = useState(0.8);
    const [playing, setPlaying] = useState(false);
    const [selectedId, setSelectedId] = useState<string>(doc.clips[0]?.id ?? "");
    const [localUrls, setLocalUrls] = useState<Record<string, string>>({});
    const uploadRef = useRef<HTMLInputElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const lastFileReq = useRef<number>(0);

    const totalDuration = useMemo(
        () =>
            Math.max(
                0.5,
                doc.clips.reduce((sum, c) => sum + c.duration, 0),
            ),
        [doc.clips],
    );

    const ranges = useMemo(() => {
        let cursor = 0;
        return doc.clips.map((clip) => {
            const start = cursor;
            cursor += clip.duration;
            return { clip, start, end: cursor };
        });
    }, [doc.clips]);

    const activeRange = ranges.find((r) => time >= r.start && time < r.end) || ranges[ranges.length - 1];
    const selectedClip = doc.clips.find((c) => c.id === selectedId) || activeRange?.clip || doc.clips[0];

    const addMediaFile = (f: File) => {
        const isVideo = f.type.startsWith("video/");
        const isImage = f.type.startsWith("image/");
        if (!isVideo && !isImage) {
            onError("请导入视频（MP4/WebM/MOV）或图片素材。");
            return;
        }
        const id = uid();
        const url = URL.createObjectURL(f);
        setLocalUrls((prev) => ({ ...prev, [id]: url }));
        const clip: PremiereClip = {
            id,
            name: f.name.replace(/\.[^.]+$/, ""),
            kind: isVideo ? "video" : "image",
            duration: isVideo ? 5 : 3.5,
            color: isVideo ? "#2563eb" : "#db2777",
            subtitle: f.name,
            transition: "cut",
            volume: 100,
            speed: 1,
        };
        onChange({ ...docRef.current, clips: [...docRef.current.clips, clip] });
        setSelectedId(id);
    };

    useEffect(() => {
        if (!file || file.request === lastFileReq.current) return;
        lastFileReq.current = file.request;
        addMediaFile(file.file);
    }, [file]);

    useEffect(() => {
        if (!playing || !active) return;
        let raf = 0;
        let last = performance.now();
        const tick = (now: number) => {
            const dt = (now - last) / 1000;
            last = now;
            setTime((t) => {
                const next = t + dt;
                return next >= totalDuration ? 0 : next;
            });
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [playing, active, totalDuration]);

    useEffect(() => {
        const v = videoRef.current;
        if (!v || !activeRange || activeRange.clip.kind !== "video") return;
        const localTime = Math.max(0, (time - activeRange.start) * activeRange.clip.speed);
        if (Math.abs(v.currentTime - localTime) > 0.35) {
            v.currentTime = localTime;
        }
        v.volume = Math.max(0, Math.min(1, activeRange.clip.volume / 100));
        if (playing && v.paused) void v.play().catch(() => undefined);
        if (!playing && !v.paused) v.pause();
    }, [playing, time, activeRange]);

    useEffect(() => {
        if (!active) return;
        registerExporter([
            {
                label: "导出剪辑时间线 JSON (.premiere.json)",
                run: () => saveAs(new Blob([JSON.stringify(docRef.current, null, 2)], { type: "application/json" }), "timeline.premiere.json"),
            },
        ]);
    }, [active, registerExporter]);

    const updateClip = (id: string, patch: Partial<PremiereClip>) => {
        onChange({ ...doc, clips: doc.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
    };

    const moveClip = (id: string, dir: -1 | 1) => {
        const idx = doc.clips.findIndex((c) => c.id === id);
        if (idx < 0 || idx + dir < 0 || idx + dir >= doc.clips.length) return;
        const next = [...doc.clips];
        const [item] = next.splice(idx, 1);
        next.splice(idx + dir, 0, item);
        onChange({ ...doc, clips: next });
    };

    const splitActive = () => {
        if (!activeRange) return;
        const offset = time - activeRange.start;
        if (offset < 0.4 || activeRange.clip.duration - offset < 0.4) return;
        const first: PremiereClip = { ...activeRange.clip, duration: Number(offset.toFixed(2)) };
        const second: PremiereClip = {
            ...activeRange.clip,
            id: uid(),
            name: `${activeRange.clip.name} (B)`,
            duration: Number((activeRange.clip.duration - offset).toFixed(2)),
        };
        const idx = doc.clips.findIndex((c) => c.id === activeRange.clip.id);
        const next = [...doc.clips];
        next.splice(idx, 1, first, second);
        onChange({ ...doc, clips: next });
        setSelectedId(second.id);
    };

    const border = "1px solid rgba(255,255,255,0.08)";
    const muted = { color: "#a1a1aa", fontSize: 12 } as const;
    const activeSrc = activeRange ? localUrls[activeRange.clip.id] || activeRange.clip.src : undefined;

    return (
        <div style={{ display: "flex", flex: 1, minHeight: 0, height: "100%", background: "#0d0e12", color: "#f5f5f7" }}>
            <input
                ref={uploadRef}
                type="file"
                accept="video/*,image/*"
                hidden
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) addMediaFile(f);
                }}
            />
            {/* Main Monitor + Multi-Track Timeline */}
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", background: "#121318", borderBottom: border, flexWrap: "wrap" }}>
                    <Button size="small" icon={<Upload size={13} />} onClick={() => uploadRef.current?.click()}>
                        导入视频 / 图片
                    </Button>
                    <Button
                        size="small"
                        icon={<Plus size={13} />}
                        onClick={() => {
                            const clip: PremiereClip = {
                                id: uid(),
                                name: `字幕卡 ${doc.clips.length + 1}`,
                                kind: "title",
                                duration: 3,
                                color: "#3b82f6",
                                subtitle: "新分镜标题卡",
                                transition: "cut",
                                volume: 100,
                                speed: 1,
                            };
                            onChange({ ...doc, clips: [...doc.clips, clip] });
                            setSelectedId(clip.id);
                        }}
                    >
                        添加字幕卡
                    </Button>
                    <Button size="small" icon={<Scissors size={13} />} onClick={splitActive}>
                        按播放头分割
                    </Button>
                    <div style={{ flex: 1 }} />
                    <Select
                        size="small"
                        value={doc.aspect}
                        onChange={(aspect) => onChange({ ...doc, aspect })}
                        options={[
                            { value: "16:9", label: "16:9 横屏" },
                            { value: "9:16", label: "9:16 竖屏" },
                            { value: "1:1", label: "1:1 方形" },
                        ]}
                        classNames={{ popup: { root: "mona-dark-select-popup" } }}
                    />
                    <Button size="small" icon={<ExternalLink size={13} />} onClick={() => navigate("/plugins/design/tv/clip")}>
                        智能剪辑完整模式
                    </Button>
                </div>

                {/* Monitor Stage */}
                <div style={{ flex: 1, minHeight: 0, display: "grid", placeItems: "center", padding: 18 }}>
                    <div
                        style={{
                            position: "relative",
                            height: "100%",
                            maxHeight: 390,
                            aspectRatio: doc.aspect === "9:16" ? "9 / 16" : doc.aspect === "1:1" ? "1 / 1" : "16 / 9",
                            maxWidth: "100%",
                            borderRadius: 10,
                            border,
                            overflow: "hidden",
                            background: activeRange?.clip.kind === "title" ? `radial-gradient(circle at 30% 25%, ${activeRange.clip.color}55, #0e1017 75%)` : "#090a0d",
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent: "center",
                            padding: 20,
                            textAlign: "center",
                        }}
                    >
                        {activeRange?.clip.kind === "video" && activeSrc ? (
                            <video ref={videoRef} src={activeSrc} playsInline muted={activeRange.clip.volume === 0} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />
                        ) : activeRange?.clip.kind === "image" && activeSrc ? (
                            <img src={activeSrc} alt={activeRange.clip.name} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />
                        ) : (
                            <>
                                <Film size={28} style={{ opacity: 0.7, marginBottom: 10 }} />
                                <h3 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{activeRange?.clip.name || "时间线空闲"}</h3>
                            </>
                        )}
                        {activeRange?.clip.subtitle ? (
                            <div
                                style={{
                                    position: "absolute",
                                    bottom: 18,
                                    left: 18,
                                    right: 18,
                                    padding: "6px 14px",
                                    borderRadius: 8,
                                    background: "rgba(9, 10, 14, 0.72)",
                                    fontSize: 14,
                                    color: "#f5f5f7",
                                }}
                            >
                                {activeRange.clip.subtitle}
                            </div>
                        ) : null}
                    </div>
                </div>

                {/* Playback + Track Timeline */}
                <div style={{ background: "#14151a", borderTop: border, padding: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <Button type="primary" size="small" icon={playing ? <Pause size={14} /> : <Play size={14} />} onClick={() => setPlaying((p) => !p)} />
                        <Slider
                            style={{ flex: 1 }}
                            min={0}
                            max={totalDuration}
                            step={0.05}
                            value={Math.min(time, totalDuration)}
                            onChange={(v) => {
                                setPlaying(false);
                                setTime(v);
                            }}
                        />
                        <span style={{ ...muted, fontFamily: "monospace", minWidth: 108 }}>
                            {time.toFixed(2)}s / {totalDuration.toFixed(2)}s
                        </span>
                    </div>
                    <div style={{ position: "relative", display: "flex", gap: 4, marginTop: 10, minHeight: 54, padding: 6, background: "#0e0f14", borderRadius: 8, border, overflowX: "auto" }}>
                        {ranges.map(({ clip, start }) => (
                            <button
                                key={clip.id}
                                type="button"
                                onClick={() => {
                                    setSelectedId(clip.id);
                                    setTime(start + 0.05);
                                }}
                                style={{
                                    flex: `${Math.max(0.5, clip.duration)} 0 90px`,
                                    padding: "8px 10px",
                                    borderRadius: 6,
                                    border: clip.id === selectedClip?.id ? "1.5px solid #93c5fd" : "1px solid rgba(255,255,255,0.12)",
                                    background: `${clip.color}44`,
                                    color: "#f5f5f7",
                                    textAlign: "left",
                                    cursor: "pointer",
                                    overflow: "hidden",
                                }}
                            >
                                <div style={{ fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{clip.name}</div>
                                <div style={{ fontSize: 11, color: "#d4d4d8" }}>
                                    {clip.duration.toFixed(1)}s · {clip.transition}
                                </div>
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Right Clip Inspector */}
            <aside style={{ width: 280, background: "#14151a", borderLeft: border, padding: 14, overflowY: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
                <strong style={{ fontSize: 13 }}>片段属性</strong>
                {selectedClip ? (
                    <>
                        <div style={muted}>片段名称</div>
                        <Input size="small" value={selectedClip.name} onChange={(e) => updateClip(selectedClip.id, { name: e.target.value })} />
                        <div style={muted}>字幕 / 标注</div>
                        <Input size="small" value={selectedClip.subtitle} onChange={(e) => updateClip(selectedClip.id, { subtitle: e.target.value })} />
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                            <div>
                                <div style={muted}>时长 (秒)</div>
                                <InputNumber size="small" min={0.5} max={120} step={0.5} style={{ width: "100%" }} value={selectedClip.duration} onChange={(v) => v && updateClip(selectedClip.id, { duration: v })} />
                            </div>
                            <div>
                                <div style={muted}>倍速</div>
                                <InputNumber size="small" min={0.25} max={4} step={0.25} style={{ width: "100%" }} value={selectedClip.speed} onChange={(v) => v && updateClip(selectedClip.id, { speed: v })} />
                            </div>
                        </div>
                        <div style={muted}>转场方式</div>
                        <Select
                            size="small"
                            value={selectedClip.transition}
                            onChange={(transition) => updateClip(selectedClip.id, { transition })}
                            options={[
                                { value: "cut", label: "硬切 (Cut)" },
                                { value: "dissolve", label: "叠化 (Dissolve)" },
                                { value: "fade", label: "黑场淡入 (Fade)" },
                            ]}
                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                        />
                        <div>
                            <div style={{ display: "flex", justifyContent: "space-between", ...muted }}>
                                <span>音量</span>
                                <span>{selectedClip.volume}%</span>
                            </div>
                            <Slider min={0} max={150} value={selectedClip.volume} onChange={(volume) => updateClip(selectedClip.id, { volume })} />
                        </div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                            <Button size="small" icon={<ArrowLeft size={13} />} onClick={() => moveClip(selectedClip.id, -1)}>
                                左移
                            </Button>
                            <Button size="small" icon={<ArrowRight size={13} />} onClick={() => moveClip(selectedClip.id, 1)}>
                                右移
                            </Button>
                            <Button
                                size="small"
                                danger
                                icon={<Trash2 size={13} />}
                                disabled={doc.clips.length <= 1}
                                onClick={() => {
                                    const remaining = doc.clips.filter((c) => c.id !== selectedClip.id);
                                    onChange({ ...doc, clips: remaining });
                                    setSelectedId(remaining[0]?.id ?? "");
                                }}
                            >
                                删除片段
                            </Button>
                        </div>
                    </>
                ) : null}
            </aside>
        </div>
    );
}
