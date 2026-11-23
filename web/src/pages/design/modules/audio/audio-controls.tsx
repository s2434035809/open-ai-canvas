import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Input, Select, Slider } from "antd";
import { ArrowRight, AudioLines, ChevronDown, Download, Library, Search, Star } from "lucide-react";
import { useNavigate } from "react-router";
import { AppDrawer } from "@/components/ui/product/app-drawer";
import { IconButton } from "@/components/ui/base/buttons";
import { audioFormatOptionsForConfig, doubaoAudioLanguageOptions, normalizeAudioSpeedValue } from "@/lib/audio-generation";
import type { AiConfig } from "@/stores/use-config-store";
import { designModelOptionLabel } from "@/pages/design/shared/capabilities";
import { downloadBrowserMedia } from "@/services/browser-download";
import { useDesignHandoffStore } from "../../shared/use-design-handoff-store";
import { audioClipUrl, audioError, audioTime, saveAudioAsset } from "./audio-media";
import { AUDIO_SCENES, audioProtocol, audioSettingsForModel, type AudioClip, type AudioSettings, type AudioVoice } from "./audio-model";

export function VoicePicker({ open, onClose, voices, onSelect, favorites = [], onFavorite }: { open: boolean; onClose: () => void; voices: AudioVoice[]; onSelect: (voice: AudioVoice) => void; favorites?: string[]; onFavorite?: (id: string) => void }) {
    const [query, setQuery] = useState("");
    const [scene, setScene] = useState("全部");
    const [language, setLanguage] = useState("");
    const [gender, setGender] = useState("");
    const filtered = useMemo(
        () =>
            voices.filter(
                (voice) =>
                    (!query || `${voice.name} ${voice.value} ${voice.protocol}`.toLowerCase().includes(query.toLowerCase())) &&
                    (!language || voice.language.includes(language)) &&
                    (!gender || voice.gender === gender) &&
                    (scene === "全部" || voice.scene === scene),
            ),
        [voices, query, scene, language, gender],
    );
    return (
        <AppDrawer open={open} onClose={onClose} title="选择音色" size={620} rootClassName="mona-dark-drawer">
            <Input aria-label="搜索音色" prefix={<Search size={15} />} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索名称、音色 ID 或协议" />
            <div className="audio-row audio-filters">
                <Select
                    aria-label="筛选语种"
                    value={language}
                    onChange={setLanguage}
                    options={[{ value: "", label: "全部语种" }, ...["中文", "英语", "日语", "多语言"].map((value) => ({ value, label: value }))]}
                    classNames={{ popup: { root: "mona-dark-select-popup" } }}
                />
                <Select
                    aria-label="筛选性别"
                    value={gender}
                    onChange={setGender}
                    options={[{ value: "", label: "全部性别" }, ...["女声", "男声", "未标注"].map((value) => ({ value, label: value }))]}
                    classNames={{ popup: { root: "mona-dark-select-popup" } }}
                />
            </div>
            <div className="audio-pills">
                {AUDIO_SCENES.map((name) => (
                    <Button size="small" key={name} aria-pressed={name === scene} onClick={() => setScene(name)}>
                        {name}
                    </Button>
                ))}
            </div>
            <div className="audio-voice-grid">
                {filtered.map((voice) => (
                    <article className="audio-voice-card" key={voice.id}>
                        <AudioLines size={24} aria-hidden />
                        <div>
                            <strong>{voice.name}</strong>
                            <p>
                                {voice.language} · {voice.gender}
                            </p>
                            <small>{voice.protocol}</small>
                        </div>
                        <div className="audio-row">
                            {onFavorite ? <IconButton icon={Star} aria-label={favorites.includes(voice.id) ? "取消收藏音色" : "收藏音色"} aria-pressed={favorites.includes(voice.id)} onClick={() => onFavorite(voice.id)} /> : null}
                            <Button
                                size="small"
                                onClick={() => {
                                    onSelect(voice);
                                    onClose();
                                }}
                            >
                                使用音色
                            </Button>
                        </div>
                    </article>
                ))}
            </div>
            {!filtered.length ? <p className="audio-empty">没有符合条件的可用音色，请调整筛选或配置系统音频通道。</p> : null}
            <p className="audio-hint">音色来自当前系统已配置协议。豆包列表对应 1.0 音色代际；实际可用范围受管理员所配模型与账号授权限制。</p>
        </AppDrawer>
    );
}

export function AudioControls({
    config,
    models,
    model,
    settings,
    onModel,
    onChange,
    voices,
    onPickVoice,
    disabled = false,
}: {
    config: AiConfig;
    models: string[];
    model: string;
    settings: AudioSettings;
    onModel: (model: string) => void;
    onChange: (settings: AudioSettings) => void;
    voices: AudioVoice[];
    onPickVoice: () => void;
    disabled?: boolean;
}) {
    const protocol = model ? audioProtocol(config, model) : "";
    const selectedConfig = { ...config, ...audioSettingsForModel(config, model, settings), model, audioModel: model };
    const voice = voices.find((entry) => entry.model === model && entry.value === settings.voice);
    const elevenLabs = protocol === "elevenlabs-tts" || protocol === "elevenlabs-sts";
    const instructionsSupported = Boolean(model) && !elevenLabs && protocol !== "doubao-streaming-tts";
    const speed = Number(normalizeAudioSpeedValue(settings.speed));
    const formats = audioFormatOptionsForConfig(selectedConfig).filter((option) => !option.value.startsWith("pcm"));
    return (
        <section className="audio-controls" aria-label="语音生成设置">
            <div className="audio-field">
                <span>音色</span>
                <button type="button" className="audio-voice-trigger" onClick={onPickVoice} disabled={disabled || !voices.length} aria-label="选择配音音色">
                    <span className="audio-voice-orb" aria-hidden />
                    <span className="audio-voice-label">
                        <strong>{voice?.name || settings.voice || "选择音色"}</strong>
                        {voice?.language ? <small>{voice.language}</small> : null}
                    </span>
                    <ChevronDown size={15} aria-hidden />
                </button>
            </div>
            {protocol === "elevenlabs-tts" ? (
                <label className="audio-field">
                    语言
                    <Select aria-label="配音语种" value={settings.language} disabled={disabled} options={doubaoAudioLanguageOptions} onChange={(language) => onChange({ ...settings, language })} classNames={{ popup: { root: "mona-dark-select-popup" } }} />
                </label>
            ) : (
                <div className="audio-field">
                    <span>语言</span>
                    <Select aria-label="配音语种" value="auto" disabled options={[{ value: "auto", label: "自动" }]} classNames={{ popup: { root: "mona-dark-select-popup" } }} />
                </div>
            )}
            <div className="audio-field">
                <div className="audio-field-head">
                    <span>模型</span>
                    <button type="button" className={`audio-auto-pill ${!model || model === models[0] ? "is-active" : ""}`} disabled={disabled || !models.length} onClick={() => models[0] && onModel(models[0])}>
                        自动
                    </button>
                </div>
                {models.length ? (
                    <div className="audio-model-cards" role="radiogroup" aria-label="系统音频模型">
                        {models.map((value) => {
                            const active = value === model;
                            const p = audioProtocol(config, value);
                            return (
                                <button key={value} type="button" role="radio" aria-checked={active} disabled={disabled} className={`audio-model-card ${active ? "is-active" : ""}`} onClick={() => onModel(value)}>
                                    <strong>{designModelOptionLabel(config, value)}</strong>
                                    <div className="audio-model-tags">
                                        <span>英语</span>
                                        <span>中文</span>
                                        {p.includes("elevenlabs") || p.includes("multilingual") ? <span>+49 种语言</span> : null}
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <span className="audio-hint">配置系统音频模型后，可用通道将展示在此处。</span>
                )}
            </div>
            <div className="audio-field-head audio-control-heading">
                <h3>播放设置</h3>
                <button type="button" className="audio-reset-link" disabled={disabled} onClick={() => onChange({ ...settings, speed: "1", volume: 1 })}>
                    重置
                </button>
            </div>
            <label className="audio-field audio-slider-field">
                <span className="audio-control-value">
                    <span>语速</span>
                    <span className="audio-val-badge">{Number(speed.toFixed(2))} ×</span>
                </span>
                <Slider aria-label="配音语速" min={0.25} max={4} step={0.05} value={speed} disabled={disabled || elevenLabs} onChange={(value) => onChange({ ...settings, speed: normalizeAudioSpeedValue(String(value)) })} />
            </label>
            <label className="audio-field audio-slider-field">
                <span className="audio-control-value">
                    <span>音量</span>
                    <span className="audio-val-badge">{Math.round((settings.volume ?? 1) * 100)} %</span>
                </span>
                <Slider aria-label="试听与混音音量" min={0} max={100} value={Math.round((settings.volume ?? 1) * 100)} disabled={disabled} onChange={(value) => onChange({ ...settings, volume: value / 100 })} />
            </label>
            <details className="audio-more-settings">
                <summary>更多设置</summary>
                <label className="audio-field">
                    音频格式
                    <Select aria-label="生成音频格式" value={settings.format} options={formats} disabled={disabled || !model} onChange={(format) => onChange({ ...settings, format })} classNames={{ popup: { root: "mona-dark-select-popup" } }} />
                </label>
                {instructionsSupported ? (
                    <label className="audio-field">
                        声音指令
                        <Input.TextArea
                            aria-label="声音指令"
                            value={settings.instructions}
                            disabled={disabled}
                            autoSize={{ minRows: 2, maxRows: 4 }}
                            placeholder="例如：自然、亲切，在转折处停顿"
                            onChange={(event) => onChange({ ...settings, instructions: event.target.value })}
                        />
                    </label>
                ) : (
                    <p className="audio-hint">{elevenLabs ? "当前协议沿用音色或原声的语速与表演。" : "通过台词标点与音色安排表演。"}</p>
                )}
            </details>
        </section>
    );
}

export function AudioResult({ clip, volume = 1, label = "创作结果" }: { clip: AudioClip; volume?: number; label?: string }) {
    const navigate = useNavigate();
    const audio = useRef<HTMLAudioElement>(null);
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");
    const [saved, setSaved] = useState(false);
    const [saving, setSaving] = useState(false);
    const activeClip = useRef(clip.id);
    activeClip.current = clip.id;
    useEffect(() => {
        setSaved(false);
        setSaving(false);
        setNotice("");
        setError("");
    }, [clip.id, clip.storageKey]);
    useEffect(() => {
        if (audio.current) audio.current.volume = Math.max(0, Math.min(1, volume));
    }, [volume]);
    return (
        <section className="audio-result" aria-label={label}>
            <div className="audio-row">
                <strong>{label}</strong>
                <small>{audioTime(clip.durationMs)}</small>
            </div>
            <audio ref={audio} controls preload="metadata" src={audioClipUrl(clip)} />
            <div className="audio-row audio-result-actions">
                <Button
                    icon={<Download size={14} />}
                    onClick={() => {
                        setError("");
                        void downloadBrowserMedia({ storageKey: clip.storageKey, url: audioClipUrl(clip), fileName: clip.name }).catch((cause) => setError(audioError(cause)));
                    }}
                >
                    下载音频
                </Button>
                <Button
                    icon={<Library size={14} />}
                    disabled={saved}
                    loading={saving}
                    onClick={() => {
                        const id = clip.id;
                        setSaving(true);
                        setError("");
                        void saveAudioAsset(clip)
                            .then(() => {
                                if (activeClip.current === id) {
                                    setSaved(true);
                                    setNotice("已保存到账号资产库");
                                }
                            })
                            .catch((cause) => {
                                if (activeClip.current === id) setError(audioError(cause));
                            })
                            .finally(() => {
                                if (activeClip.current === id) setSaving(false);
                            });
                    }}
                >
                    {saved ? "已存入资产库" : "存入资产库"}
                </Button>
                <Button
                    icon={<ArrowRight size={14} />}
                    onClick={() => {
                        useDesignHandoffStore.getState().send("tv", [{ id: clip.id, kind: "audio", name: clip.name, storageKey: clip.storageKey, url: audioClipUrl(clip), mimeType: clip.mimeType, metadata: { durationMs: clip.durationMs } }], "audio");
                        navigate("/plugins/design/tv");
                    }}
                >
                    发送到短剧
                </Button>
            </div>
            {notice ? <p role="status">{notice}</p> : null}
            {error ? (
                <p role="alert" className="audio-error">
                    {error}
                </p>
            ) : null}
        </section>
    );
}
