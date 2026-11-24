import { useEffect, useRef, useState } from "react";
import { Button, Input, Slider } from "antd";
import { AudioLines, ExternalLink, Pause, Play, Plus, Trash2, Upload, Volume2, VolumeX } from "lucide-react";
import { useNavigate } from "react-router";
import { saveAs } from "file-saver";
import type { CraftEditorProps } from "./craft-types";

export type AuditionTrack = {
    id: string;
    name: string;
    color: string;
    volume: number;
    pan: number;
    muted: boolean;
    solo: boolean;
    freq: number;
    duration: number;
    peaks: number[];
};

export type AuditionData = {
    bpm: number;
    eqLow: number;
    eqMid: number;
    eqHigh: number;
    tracks: AuditionTrack[];
};

const uid = () => Math.random().toString(36).slice(2, 10);

function makeSyntheticPeaks(seed: number, len = 96): number[] {
    return Array.from({ length: len }, (_, i) => {
        const wave = Math.abs(Math.sin(i * 0.27 + seed) * 0.55 + Math.cos(i * 0.13 + seed * 1.7) * 0.35);
        return Number(Math.max(0.12, Math.min(0.98, wave)).toFixed(2));
    });
}

const DEFAULT_AUDITION: AuditionData = {
    bpm: 120,
    eqLow: 0,
    eqMid: 0,
    eqHigh: 0,
    tracks: [
        { id: "trk-voice", name: "人声旁白轨 · Vocal", color: "#3b82f6", volume: 100, pan: 0, muted: false, solo: false, freq: 261.6, duration: 6, peaks: makeSyntheticPeaks(1.2) },
        { id: "trk-bgm", name: "氛围铺底音乐 · BGM", color: "#8b5cf6", volume: 72, pan: -15, muted: false, solo: false, freq: 196.0, duration: 6, peaks: makeSyntheticPeaks(3.4) },
        { id: "trk-sfx", name: "环境音效轨 · SFX", color: "#10b981", volume: 80, pan: 20, muted: false, solo: false, freq: 329.6, duration: 6, peaks: makeSyntheticPeaks(5.8) },
    ],
};

export function parseCraftAuditionData(data: unknown): AuditionData {
    const d = data as Partial<AuditionData> | null;
    if (!d || typeof d !== "object" || !Array.isArray(d.tracks) || !d.tracks.length) return structuredClone(DEFAULT_AUDITION);
    return {
        bpm: typeof d.bpm === "number" && d.bpm > 20 ? d.bpm : 120,
        eqLow: typeof d.eqLow === "number" ? d.eqLow : 0,
        eqMid: typeof d.eqMid === "number" ? d.eqMid : 0,
        eqHigh: typeof d.eqHigh === "number" ? d.eqHigh : 0,
        tracks: d.tracks as AuditionTrack[],
    };
}

function encodeWav(buffer: AudioBuffer): Blob {
    const numCh = buffer.numberOfChannels;
    const len = buffer.length * numCh * 2;
    const arr = new ArrayBuffer(44 + len);
    const view = new DataView(arr);
    const writeStr = (off: number, str: string) => {
        for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + len, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * numCh * 2, true);
    view.setUint16(32, numCh * 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, len, true);
    let offset = 44;
    for (let i = 0; i < buffer.length; i++) {
        for (let ch = 0; ch < numCh; ch++) {
            const sample = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i]));
            view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
            offset += 2;
        }
    }
    return new Blob([arr], { type: "audio/wav" });
}

function WaveformBar({ peaks, color, progress }: { peaks: number[]; color: string; progress: number }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const c = canvasRef.current;
        if (!c) return;
        const ctx = c.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        const barW = c.width / Math.max(1, peaks.length);
        peaks.forEach((p, idx) => {
            const h = Math.max(4, p * (c.height - 10));
            const x = idx * barW;
            const y = (c.height - h) / 2;
            ctx.fillStyle = idx / peaks.length <= progress ? color : `${color}55`;
            ctx.fillRect(x + 1, y, Math.max(1.5, barW - 2), h);
        });
        const px = progress * c.width;
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(px, 0, 1.5, c.height);
    }, [peaks, color, progress]);
    return <canvas ref={canvasRef} width={640} height={52} style={{ width: "100%", height: 52, display: "block" }} />;
}

export function CraftAudition({ data, onChange, file, registerExporter, active, onError }: CraftEditorProps) {
    const navigate = useNavigate();
    const doc = parseCraftAuditionData(data);
    const docRef = useRef(doc);
    docRef.current = doc;
    const [selectedId, setSelectedId] = useState(doc.tracks[0]?.id ?? "");
    const [playing, setPlaying] = useState(false);
    const [time, setTime] = useState(0);
    const audioBuffersRef = useRef(new Map<string, AudioBuffer>());
    const ctxRef = useRef<AudioContext | null>(null);
    const uploadRef = useRef<HTMLInputElement>(null);
    const lastFileReq = useRef<number>(0);

    const maxDuration = Math.max(2, ...doc.tracks.map((t) => t.duration));
    const selectedTrack = doc.tracks.find((t) => t.id === selectedId) || doc.tracks[0];

    const stopAudio = () => {
        if (ctxRef.current) {
            void ctxRef.current.close().catch(() => undefined);
            ctxRef.current = null;
        }
        setPlaying(false);
    };

    useEffect(() => () => stopAudio(), []);

    const importAudioFile = async (f: File) => {
        try {
            const ac = new AudioContext();
            const buf = await ac.decodeAudioData(await f.arrayBuffer());
            await ac.close();
            const ch = buf.getChannelData(0);
            const buckets = 96;
            const step = Math.max(1, Math.floor(ch.length / buckets));
            const peaks = Array.from({ length: buckets }, (_, i) => {
                let peak = 0;
                for (let j = i * step; j < Math.min(ch.length, (i + 1) * step); j++) peak = Math.max(peak, Math.abs(ch[j]));
                return Number(Math.max(0.08, peak).toFixed(2));
            });
            const id = uid();
            audioBuffersRef.current.set(id, buf);
            const track: AuditionTrack = {
                id,
                name: f.name.replace(/\.[^.]+$/, ""),
                color: "#f59e0b",
                volume: 100,
                pan: 0,
                muted: false,
                solo: false,
                freq: 220,
                duration: Number(buf.duration.toFixed(2)),
                peaks,
            };
            onChange({ ...docRef.current, tracks: [...docRef.current.tracks, track] });
            setSelectedId(id);
        } catch {
            onError("无法解码该音频文件，请使用 MP3 / WAV / M4A / OGG。");
        }
    };

    useEffect(() => {
        if (!file || file.request === lastFileReq.current) return;
        lastFileReq.current = file.request;
        void importAudioFile(file.file);
    }, [file]);

    const togglePlay = () => {
        if (playing) {
            stopAudio();
            return;
        }
        try {
            const ac = new AudioContext();
            ctxRef.current = ac;
            const low = ac.createBiquadFilter();
            low.type = "lowshelf";
            low.frequency.value = 180;
            low.gain.value = doc.eqLow;
            const mid = ac.createBiquadFilter();
            mid.type = "peaking";
            mid.frequency.value = 1000;
            mid.gain.value = doc.eqMid;
            const high = ac.createBiquadFilter();
            high.type = "highshelf";
            high.frequency.value = 4800;
            high.gain.value = doc.eqHigh;
            low.connect(mid);
            mid.connect(high);
            high.connect(ac.destination);

            const hasSolo = doc.tracks.some((t) => t.solo);
            for (const trk of doc.tracks) {
                if (trk.muted || (hasSolo && !trk.solo)) continue;
                const gain = ac.createGain();
                gain.gain.value = (trk.volume / 100) * 0.25;
                gain.connect(low);
                const decoded = audioBuffersRef.current.get(trk.id);
                if (decoded) {
                    const src = ac.createBufferSource();
                    src.buffer = decoded;
                    src.connect(gain);
                    src.start(0, Math.min(time, Math.max(0, decoded.duration - 0.1)));
                } else {
                    const osc = ac.createOscillator();
                    osc.type = "sine";
                    osc.frequency.value = trk.freq;
                    osc.connect(gain);
                    osc.start();
                    osc.stop(ac.currentTime + Math.max(0.2, trk.duration - time));
                }
            }
            setPlaying(true);
        } catch {
            onError("浏览器音频引擎启动失败。");
        }
    };

    useEffect(() => {
        if (!playing || !active) return;
        let raf = 0;
        let last = performance.now();
        const tick = (now: number) => {
            const dt = (now - last) / 1000;
            last = now;
            setTime((t) => {
                const next = t + dt;
                if (next >= maxDuration) {
                    stopAudio();
                    return 0;
                }
                return next;
            });
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [playing, active, maxDuration]);

    useEffect(() => {
        if (!active) return;
        registerExporter([
            {
                label: "导出混音 WAV (.wav)",
                run: async () => {
                    const sr = 44100;
                    const dur = Math.min(30, Math.max(2, ...docRef.current.tracks.map((t) => t.duration)));
                    const offline = new OfflineAudioContext(2, Math.floor(sr * dur), sr);
                    const hasSolo = docRef.current.tracks.some((t) => t.solo);
                    for (const trk of docRef.current.tracks) {
                        if (trk.muted || (hasSolo && !trk.solo)) continue;
                        const gain = offline.createGain();
                        gain.gain.value = (trk.volume / 100) * 0.25;
                        gain.connect(offline.destination);
                        const decoded = audioBuffersRef.current.get(trk.id);
                        if (decoded) {
                            const src = offline.createBufferSource();
                            src.buffer = decoded;
                            src.connect(gain);
                            src.start(0);
                        } else {
                            const osc = offline.createOscillator();
                            osc.frequency.value = trk.freq;
                            osc.connect(gain);
                            osc.start(0);
                            osc.stop(Math.min(dur, trk.duration));
                        }
                    }
                    const rendered = await offline.startRendering();
                    saveAs(encodeWav(rendered), "audition-mixdown.wav");
                },
            },
        ]);
    }, [active, registerExporter]);

    const updateTrack = (id: string, patch: Partial<AuditionTrack>) => {
        onChange({ ...doc, tracks: doc.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
    };

    const border = "1px solid rgba(255,255,255,0.08)";
    const muted = { color: "#a1a1aa", fontSize: 12 } as const;
    const progress = maxDuration > 0 ? Math.min(1, time / maxDuration) : 0;

    return (
        <div style={{ display: "flex", flex: 1, minHeight: 0, height: "100%", background: "#0d0e12", color: "#f5f5f7" }}>
            <input
                ref={uploadRef}
                type="file"
                accept="audio/*"
                hidden
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void importAudioFile(f);
                }}
            />
            {/* Multi-Track Waveform Stage */}
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", background: "#121318", borderBottom: border, flexWrap: "wrap" }}>
                    <Button type="primary" size="small" icon={playing ? <Pause size={14} /> : <Play size={14} />} onClick={togglePlay}>
                        {playing ? "停止试听" : "多轨混音试听"}
                    </Button>
                    <Button size="small" icon={<Upload size={13} />} onClick={() => uploadRef.current?.click()}>
                        导入音轨
                    </Button>
                    <Button
                        size="small"
                        icon={<Plus size={13} />}
                        onClick={() => {
                            const id = uid();
                            const trk: AuditionTrack = {
                                id,
                                name: `新建音轨 ${doc.tracks.length + 1}`,
                                color: "#06b6d4",
                                volume: 90,
                                pan: 0,
                                muted: false,
                                solo: false,
                                freq: 293.7,
                                duration: 6,
                                peaks: makeSyntheticPeaks(doc.tracks.length * 2.1 + 0.7),
                            };
                            onChange({ ...doc, tracks: [...doc.tracks, trk] });
                            setSelectedId(id);
                        }}
                    >
                        新增空轨
                    </Button>
                    <span style={{ ...muted, fontFamily: "monospace" }}>
                        {time.toFixed(2)}s / {maxDuration.toFixed(2)}s · {doc.bpm} BPM
                    </span>
                    <div style={{ flex: 1 }} />
                    <Button size="small" icon={<ExternalLink size={13} />} onClick={() => navigate("/plugins/design/audio/studio")}>
                        音频工坊完整模式
                    </Button>
                </div>

                <div style={{ padding: "8px 16px 0" }}>
                    <Slider
                        min={0}
                        max={maxDuration}
                        step={0.05}
                        value={time}
                        onChange={(v) => {
                            stopAudio();
                            setTime(v);
                        }}
                    />
                </div>

                <div style={{ flex: 1, overflowY: "auto", padding: "8px 16px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
                    {doc.tracks.map((trk) => (
                        <div
                            key={trk.id}
                            onClick={() => setSelectedId(trk.id)}
                            style={{
                                display: "grid",
                                gridTemplateColumns: "200px minmax(0, 1fr)",
                                gap: 12,
                                padding: 12,
                                borderRadius: 10,
                                background: trk.id === selectedTrack?.id ? "#181a24" : "#13141a",
                                border: trk.id === selectedTrack?.id ? "1px solid rgba(59,130,246,0.5)" : border,
                                cursor: "pointer",
                            }}
                        >
                            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                    <AudioLines size={14} style={{ color: trk.color, flexShrink: 0 }} />
                                    <span style={{ fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{trk.name}</span>
                                </div>
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                    <Button
                                        size="small"
                                        type={trk.muted ? "primary" : "default"}
                                        danger={trk.muted}
                                        icon={trk.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            updateTrack(trk.id, { muted: !trk.muted });
                                        }}
                                    >
                                        M
                                    </Button>
                                    <Button
                                        size="small"
                                        type={trk.solo ? "primary" : "default"}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            updateTrack(trk.id, { solo: !trk.solo });
                                        }}
                                    >
                                        S
                                    </Button>
                                    <span style={muted}>{trk.volume}%</span>
                                </div>
                            </div>
                            <div style={{ background: "#0b0c10", borderRadius: 8, padding: "4px 8px", border }}>
                                <WaveformBar peaks={trk.peaks} color={trk.muted ? "#52525b" : trk.color} progress={progress} />
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* Right Mixer + 3-Band Master EQ */}
            <aside style={{ width: 280, background: "#14151a", borderLeft: border, padding: 14, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
                {selectedTrack ? (
                    <>
                        <strong style={{ fontSize: 13 }}>音轨混音参数</strong>
                        <Input size="small" value={selectedTrack.name} onChange={(e) => updateTrack(selectedTrack.id, { name: e.target.value })} />
                        <div>
                            <div style={{ display: "flex", justifyContent: "space-between", ...muted }}>
                                <span>轨道音量</span>
                                <span>{selectedTrack.volume}%</span>
                            </div>
                            <Slider min={0} max={150} value={selectedTrack.volume} onChange={(volume) => updateTrack(selectedTrack.id, { volume })} />
                        </div>
                        <div>
                            <div style={{ display: "flex", justifyContent: "space-between", ...muted }}>
                                <span>声像平衡 (Pan)</span>
                                <span>{selectedTrack.pan === 0 ? "居中" : selectedTrack.pan < 0 ? `左 ${Math.abs(selectedTrack.pan)}` : `右 ${selectedTrack.pan}`}</span>
                            </div>
                            <Slider min={-100} max={100} value={selectedTrack.pan} onChange={(pan) => updateTrack(selectedTrack.id, { pan })} />
                        </div>
                        <Button
                            size="small"
                            danger
                            icon={<Trash2 size={13} />}
                            disabled={doc.tracks.length <= 1}
                            onClick={() => {
                                const remaining = doc.tracks.filter((t) => t.id !== selectedTrack.id);
                                onChange({ ...doc, tracks: remaining });
                                setSelectedId(remaining[0]?.id ?? "");
                            }}
                        >
                            删除此音轨
                        </Button>
                    </>
                ) : null}

                <div style={{ borderTop: border, paddingTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong style={{ fontSize: 13 }}>母带三段均衡器 (EQ)</strong>
                        <Button size="small" type="text" onClick={() => onChange({ ...doc, eqLow: 0, eqMid: 0, eqHigh: 0 })}>
                            归零
                        </Button>
                    </div>
                    {(
                        [
                            ["低频 Low (180Hz)", "eqLow"],
                            ["中频 Mid (1kHz)", "eqMid"],
                            ["高频 High (4.8kHz)", "eqHigh"],
                        ] as const
                    ).map(([label, key]) => (
                        <div key={key}>
                            <div style={{ display: "flex", justifyContent: "space-between", ...muted }}>
                                <span>{label}</span>
                                <span>{doc[key] > 0 ? `+${doc[key]}` : doc[key]} dB</span>
                            </div>
                            <Slider min={-12} max={12} value={doc[key]} onChange={(val) => onChange({ ...doc, [key]: val })} />
                        </div>
                    ))}
                </div>
            </aside>
        </div>
    );
}
