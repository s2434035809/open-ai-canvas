import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Button, Checkbox, Input, InputNumber, Select, Slider } from "antd";
import { ArrowRight, AudioLines, BookAudio, BookOpen, FileAudio, Gamepad2, Headphones, Megaphone, Mic, Moon, Plus, Search, Sparkles, Star, Upload } from "lucide-react";
import { IconButton } from "@/components/ui/base/buttons";
import { audioVoiceOptionsForConfig, doubaoAudioLanguageOptions } from "@/lib/audio-generation";
import { getResourceBlob } from "@/services/api/resources";
import { designModelOptionLabel } from "@/pages/design/shared/capabilities";
import { CapabilityBanner } from "../../shared/capability-banner";
import { creativeResultBlob } from "../../shared/media";
import { useDesignGeneration } from "../../shared/use-design-generation";
import { uploadDesignAgentAttachment } from "../../shared/use-design-xiaoying";
import { AudioControls, AudioResult, VoicePicker } from "./audio-controls";
import { audioClipUrl, audioError, audioTime, generatedAudioClip, inspectAudioBlob, uploadAudioClip } from "./audio-media";
import {
    AUDIO_SCENES,
    AUDIO_TEMPLATE_LABELS,
    audioGenerationMetadata,
    audioProtocol,
    audioSegmentGenerationFingerprint,
    audioSettingsForModel,
    elevenLabsStsProviderOptions,
    parseAudioAgentJson,
    settingsForAudioModel,
    type AudioClip,
    type AudioSettings,
    type AudioTemplate,
    type AudioVoice,
} from "./audio-model";
import { AudioRecorder, type VoiceSample } from "./audio-recorder";
import { useAudioAssistant, useAudioOperation, useAudioSelection, type AudioWorkspace } from "./audio-workspace";

const AssetPicker = lazy(() => import("@/components/canvas/asset-picker-modal").then((module) => ({ default: module.AssetPickerModal })));
const ttsUrl = (id: string) => `/plugins/design/audio/tts?voice=${encodeURIComponent(id)}`;
const voiceSummary = (voices: AudioVoice[]) => voices.map(({ id, name, protocol, language, gender, scene }) => ({ voiceId: id, name, protocol, language, gender, scene }));

export function AudioHome({ workspace, onCreate, creating }: { workspace: AudioWorkspace; onCreate: (template: AudioTemplate) => Promise<void>; creating: boolean }) {
    const navigate = useNavigate();
    return (
        <main className="audio-scroll audio-home">
            <header className="audio-page-heading">
                <span className="audio-eyebrow">声音创作，从这里开始</span>
                <h1>让每一段文字，有自己的声音</h1>
                <p>用可用的系统音色开始创作，或组织一部多角色长音频。</p>
            </header>
            <div className="audio-entry-grid">
                {[
                    { id: "tts", title: "文本转语音", description: "输入台词，调整节奏与表演，生成一段配音。", icon: SpeechIcon },
                    { id: "voice-design", title: "音色设计", description: "描述你心中的声音，小影匹配可用音色。", icon: Sparkles },
                    { id: "voice-clone", title: "音色克隆", description: "上传或录制样本，查看系统克隆能力。", icon: Mic },
                ].map(({ id, title, description, icon: Icon }) => (
                    <button className="audio-entry-card" key={id} onClick={() => navigate(`/plugins/design/audio/${id}`)}>
                        <Icon size={26} aria-hidden />
                        <strong>{title}</strong>
                        <p>{description}</p>
                        <svg className="audio-entry-wave" viewBox="0 0 120 24" width="120" height="24" aria-hidden style={{ opacity: 0.35 }}>
                            {[6, 12, 18, 9, 20, 14, 7, 16, 22, 11, 17, 8, 13, 19, 10].map((h, i) => (
                                <rect key={i} x={i * 8 + 1} y={12 - h / 2} width={4} height={h} rx={2} fill="currentColor" />
                            ))}
                        </svg>
                        <span className="audio-entry-cta" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 12px", borderRadius: 999, border: "1px solid currentColor", fontSize: 12, width: "fit-content" }}>
                            <span>开始创作</span>
                            <ArrowRight size={14} aria-hidden />
                        </span>
                    </button>
                ))}
            </div>
            <section>
                <div className="audio-section-heading">
                    <h2>从长音频项目开始</h2>
                    <Link to="/plugins/design/audio/studio">查看我的工程 →</Link>
                </div>
                <div className="audio-template-grid">
                    {(["podcast", "audiobook", "reading", "blank"] as AudioTemplate[]).map((template, index) => (
                        <button key={template} disabled={creating} className="audio-template-card" onClick={() => void onCreate(template)}>
                            {[<Headphones size={25} />, <BookAudio size={25} />, <FileAudio size={25} />, <Plus size={25} />][index]}
                            <strong>{AUDIO_TEMPLATE_LABELS[template]}</strong>
                            <span>{["开场、主持人与嘉宾对谈、结语", "旁白与角色对白，多章叙事", "引言、正文与结语", "从一个章节和空白台词开始"][index]}</span>
                        </button>
                    ))}
                </div>
            </section>
            <section>
                <div className="audio-section-heading">
                    <h2>精选可用音色</h2>
                    <Link to="/plugins/design/audio/voice-library">查看全部音色 →</Link>
                </div>
                <div className="audio-featured-voices">
                    {workspace.voices.slice(0, 6).map((voice) => (
                        <VoiceCard key={voice.id} voice={voice} workspace={workspace} />
                    ))}
                    {!workspace.voices.length ? <p className="audio-empty">管理员配置系统音频模型后，可用音色会显示在这里。</p> : null}
                </div>
            </section>
        </main>
    );
}
const SpeechIcon = AudioLines;

const starterScripts = [
    { name: "睡前故事", icon: Moon, text: "有些故事，不必急着说完。放慢脚步，听一听此刻的风，也听一听自己的心。" },
    { name: "产品广告", icon: Megaphone, text: "把复杂留给设计，把简单留给生活。这一次，从每一个看得见的细节，感受更舒适的日常。" },
    { name: "游戏角色", icon: Gamepad2, text: "等等，先别走。前面就是风暴中心了，记住我交给你的暗号，千万别回头。" },
    { name: "纪录片旁白", icon: BookOpen, text: "跨越三千公里的群山与洋流，镜头记录下这片土地在黎明前最安静的呼吸。" },
];

export function AudioTts({ workspace }: { workspace: AudioWorkspace }) {
    const selection = useAudioSelection(workspace.config);
    const generation = useDesignGeneration("audio", { toolId: "tts" });
    const operation = useAudioOperation(generation.cancel);
    const assistant = useAudioAssistant();
    const [params] = useSearchParams();
    const [text, setText] = useState("");
    const [clip, setClip] = useState<AudioClip>();
    const [tab, setTab] = useState<"settings" | "history">("settings");
    const [picker, setPicker] = useState(false);
    const picked = useRef("");
    const generationKey = audioSegmentGenerationFingerprint({ text, model: selection.model, settings: selection.settings });
    useEffect(() => {
        const id = params.get("voice");
        if (!id || picked.current === id) return;
        const voice = workspace.voices.find((entry) => entry.id === id);
        if (voice) {
            picked.current = id;
            selection.selectVoice(voice);
        }
    }, [params, workspace.voices, selection]);
    useEffect(() => {
        setClip(undefined);
    }, [generationKey]);
    const generate = () =>
        operation.perform(async (signal) => {
            const result = await generation.run({
                mode: "audio",
                model: selection.model,
                prompt: text.trim(),
                configOverrides: audioSettingsForModel(workspace.config, selection.model, selection.settings),
                metadata: audioGenerationMetadata(workspace.config, selection.model, selection.settings),
                signal,
            });
            const audio = await generatedAudioClip(result, "文本配音", signal);
            signal.throwIfAborted();
            setClip(audio);
            await workspace.update((value) => ({
                ...value,
                history: [{ id: crypto.randomUUID(), prompt: text, model: selection.model, settings: { ...selection.settings }, clip: audio, createdAt: new Date().toISOString() }, ...value.history].slice(0, 100),
            }));
        });
    return (
        <main className="audio-tts-workbench">
            <section className="audio-writing audio-scroll">
                <header className="audio-tts-heading">
                    <h1>文本转语音</h1>
                </header>
                <div className="audio-script-editor">
                    <details className="audio-performance-note">
                        <summary>表演说明</summary>
                        <Input.TextArea
                            aria-label="表演说明"
                            value={selection.settings.instructions}
                            disabled={operation.busy}
                            onChange={(event) => selection.setSettings({ ...selection.settings, instructions: event.target.value })}
                            placeholder="例如：语气舒缓温暖、在逗号处稍作停顿、尾音柔和下沉..."
                            autoSize={{ minRows: 2, maxRows: 4 }}
                        />
                    </details>
                    <Input.TextArea aria-label="配音台词" value={text} disabled={operation.busy} onChange={(event) => setText(event.target.value)} placeholder="在这里写下要说的话..." autoSize={{ minRows: 8, maxRows: 14 }} />
                    <div className="audio-row audio-script-meta">
                        <Button
                            size="small"
                            type="text"
                            icon={<Sparkles size={13} />}
                            disabled={!text.trim() || !assistant.available}
                            loading={operation.busy && assistant.busy}
                            onClick={() =>
                                void operation.perform(async (signal) => {
                                    const result = await assistant.ask({ prompt: `请润色以下配音台词的口语节奏，保留原意与人称，不新增事实。仅返回可直接朗读的台词，不要标题或说明。\n${text}`, signal });
                                    signal.throwIfAborted();
                                    setText(result);
                                })
                            }
                        >
                            小影润色口语节奏
                        </Button>
                        <span>{Array.from(text).length} 字符</span>
                    </div>
                    <div className="audio-pills audio-script-starters" aria-label="快速开始示例">
                        <span className="audio-quick-label">快速开始</span>
                        <div className="audio-starter-row">
                            {starterScripts.map((script) => {
                                const Icon = script.icon;
                                return (
                                    <Button key={script.name} icon={<Icon size={13} />} disabled={operation.busy} onClick={() => setText(script.text)}>
                                        {script.name}
                                    </Button>
                                );
                            })}
                        </div>
                    </div>
                </div>
                <div className="audio-tts-submit-row">
                    {!selection.model ? (
                        <Link className="audio-config-inline" to="/settings">
                            尚未配置系统音频模型 · 前往配置 →
                        </Link>
                    ) : null}
                    {operation.busy ? <Button onClick={operation.cancel}>取消</Button> : null}
                    <Button type="primary" size="large" className="audio-generate-cta" icon={<AudioLines size={16} />} disabled={!text.trim() || !selection.model || !workspace.loaded} loading={operation.busy} onClick={() => void generate()}>
                        生成语音
                    </Button>
                </div>
                {assistant.panel}
                <OperationError operation={operation} />
                {clip ? <AudioResult key={clip.id} clip={clip} volume={selection.settings.volume} /> : null}
            </section>
            <aside className="audio-inspector audio-scroll">
                <div className="audio-tabs audio-underline-tabs" role="tablist" aria-label="配音检查器">
                    <button type="button" role="tab" aria-selected={tab === "settings"} aria-pressed={tab === "settings"} className={tab === "settings" ? "is-active" : ""} onClick={() => setTab("settings")}>
                        设置
                    </button>
                    <button type="button" role="tab" aria-selected={tab === "history"} aria-pressed={tab === "history"} className={tab === "history" ? "is-active" : ""} onClick={() => setTab("history")}>
                        历史记录
                    </button>
                </div>
                {tab === "settings" ? (
                    <AudioControls config={workspace.config} {...selection} onModel={selection.selectModel} onChange={selection.setSettings} voices={workspace.voices} onPickVoice={() => setPicker(true)} disabled={operation.busy} />
                ) : (
                    <div className="audio-history">
                        {workspace.library.history.map((entry) => (
                            <article key={entry.id}>
                                <p>{entry.prompt}</p>
                                <small>
                                    {new Date(entry.createdAt).toLocaleString()} · {designModelOptionLabel(workspace.config, entry.model)}
                                </small>
                                <audio controls preload="none" src={audioClipUrl(entry.clip)} />
                                <Button
                                    size="small"
                                    disabled={operation.busy || !selection.models.includes(entry.model)}
                                    onClick={() => {
                                        selection.selectModel(entry.model);
                                        selection.setSettings(entry.settings);
                                        setText(entry.prompt);
                                    }}
                                >
                                    复用台词与设置
                                </Button>
                                <Button size="small" danger type="text" onClick={() => void workspace.update((value) => ({ ...value, history: value.history.filter((row) => row.id !== entry.id) }))}>
                                    删除
                                </Button>
                            </article>
                        ))}
                        {!workspace.library.history.length ? <p className="audio-empty">还没有生成记录。成功生成后会保存到当前账号。</p> : null}
                    </div>
                )}
            </aside>
            <VoicePicker open={picker} onClose={() => setPicker(false)} voices={workspace.voices} onSelect={selection.selectVoice} favorites={workspace.library.favorites} onFavorite={workspace.loaded ? workspace.favorite : undefined} />
        </main>
    );
}

function VoiceCard({ voice, workspace }: { voice: AudioVoice; workspace: AudioWorkspace }) {
    const navigate = useNavigate();
    return (
        <article className="audio-voice-card">
            <div className="audio-row">
                <span className="audio-voice-symbol">
                    <AudioLines size={24} aria-hidden />
                </span>
                <IconButton
                    icon={Star}
                    aria-label={workspace.library.favorites.includes(voice.id) ? `取消收藏${voice.name}` : `收藏${voice.name}`}
                    aria-pressed={workspace.library.favorites.includes(voice.id)}
                    disabled={!workspace.loaded}
                    onClick={() => workspace.favorite(voice.id)}
                />
            </div>
            <strong>{voice.name}</strong>
            <p>
                {voice.language} · {voice.gender}
            </p>
            <small>{voice.custom ? "个人预设" : designModelOptionLabel(workspace.config, voice.model)}</small>
            <div className="audio-row">
                <span className="audio-tag">{voice.scene}</span>
                <Button size="small" onClick={() => navigate(ttsUrl(voice.id))}>
                    使用音色
                </Button>
            </div>
        </article>
    );
}

export function VoiceLibrary({ workspace }: { workspace: AudioWorkspace }) {
    const [tab, setTab] = useState("explore");
    const [favoriteOnly, setFavoriteOnly] = useState(false);
    const [query, setQuery] = useState("");
    const [language, setLanguage] = useState("");
    const [gender, setGender] = useState("");
    const [scene, setScene] = useState("全部");
    const filtered = useMemo(
        () =>
            workspace.voices.filter(
                (voice) =>
                    (tab !== "mine" || voice.custom) &&
                    (!favoriteOnly || workspace.library.favorites.includes(voice.id)) &&
                    (!query || `${voice.name} ${voice.value} ${voice.protocol}`.toLowerCase().includes(query.trim().toLowerCase())) &&
                    (!language || voice.language.includes(language)) &&
                    (!gender || voice.gender === gender) &&
                    (scene === "全部" || voice.scene === scene),
            ),
        [workspace.voices, workspace.library.favorites, tab, favoriteOnly, query, language, gender, scene],
    );
    return (
        <main className="audio-scroll audio-library">
            <header className="audio-section-heading">
                <div>
                    <span className="audio-eyebrow">声音 / 音色库</span>
                    <h1>找到故事需要的声音</h1>
                </div>
                <Link className="audio-text-link" to="/plugins/design/audio/voice-design">
                    <Plus size={16} /> 创建音色预设
                </Link>
            </header>
            <div className="audio-row audio-library-tools">
                <div className="audio-tabs" role="group" aria-label="音色库范围">
                    <Button aria-pressed={tab === "explore"} onClick={() => setTab("explore")}>
                        探索
                    </Button>
                    <Button aria-pressed={tab === "mine"} onClick={() => setTab("mine")}>
                        我的音色
                    </Button>
                </div>
                <Button icon={<Star size={15} />} aria-pressed={favoriteOnly} onClick={() => setFavoriteOnly(!favoriteOnly)}>
                    收藏
                </Button>
                <Input prefix={<Search size={15} />} aria-label="搜索音色库" placeholder="搜索名称或音色 ID" value={query} onChange={(event) => setQuery(event.target.value)} />
                <Select
                    aria-label="音色库语种"
                    value={language}
                    onChange={setLanguage}
                    options={[{ value: "", label: "全部语种" }, ...Array.from(new Set(workspace.voices.map((voice) => voice.language))).map((value) => ({ value, label: value }))]}
                    classNames={{ popup: { root: "mona-dark-select-popup" } }}
                />
                <Select
                    aria-label="音色库性别"
                    value={gender}
                    onChange={setGender}
                    options={[{ value: "", label: "全部性别" }, ...["女声", "男声", "未标注"].map((value) => ({ value, label: value }))]}
                    classNames={{ popup: { root: "mona-dark-select-popup" } }}
                />
            </div>
            <div className="audio-pills">
                {AUDIO_SCENES.map((name) => (
                    <Button key={name} size="small" aria-pressed={name === scene} onClick={() => setScene(name)}>
                        {name}
                    </Button>
                ))}
            </div>
            <p className="audio-hint">共 {filtered.length} 个可用音色。个人音色是已配置音色的参数预设；试听会进入文本转语音并实际生成。</p>
            <div className="audio-voice-grid">
                {filtered.map((voice) => (
                    <VoiceCard key={voice.id} voice={voice} workspace={workspace} />
                ))}
            </div>
            {!filtered.length ? <p className="audio-empty">暂无匹配音色。可以调整筛选，或通过音色设计保存自己的参数预设。</p> : null}
        </main>
    );
}

export function VoiceClone({ onRemix }: { onRemix: (file: File) => void }) {
    const [sample, setSample] = useState<VoiceSample | null>(null);
    const [consent, setConsent] = useState(false);
    const [name, setName] = useState("");
    const [sourceBusy, setSourceBusy] = useState(false);
    return (
        <main className="audio-scroll audio-form-page">
            <header className="audio-page-heading">
                <span className="audio-eyebrow">声音 / 音色克隆</span>
                <h1>从一段清晰的人声开始</h1>
                <p>提供你本人或已取得许可的声音样本。</p>
            </header>
            <CapabilityBanner capability="voice-clone" unavailable>
                当前设计工作台未接入原生音色克隆接口。你可以用样本进行音色重塑，或从现有音色中挑选相近的声音。
            </CapabilityBanner>
            <section className="audio-form-card">
                <label className="audio-field">
                    音色名称
                    <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="给这段声音起个名字" />
                </label>
                <AudioRecorder sample={sample} onChange={setSample} onBusyChange={setSourceBusy} />
                <Checkbox checked={consent} onChange={(event) => setConsent(event.target.checked)}>
                    我拥有该声音，或已取得声音持有者针对本次使用的明确授权。
                </Checkbox>
                <p className="audio-hint">当前工作台没有已接入的原生音色注册接口。样本只用于你主动提交的后续处理，不会被标记为已克隆的音色。上传文件不执行离线降噪；录音降噪由浏览器麦克风能力处理。</p>
                <div className="audio-row">
                    <Button
                        type="primary"
                        disabled={!sample || !consent || sourceBusy}
                        onClick={() => {
                            if (sample && consent) onRemix(new File([sample.file], name.trim() ? `${name.trim()}.${sample.file.name.split(".").pop()}` : sample.file.name, { type: sample.file.type }));
                        }}
                    >
                        用此样本做音色重塑
                    </Button>
                    <Link to="/plugins/design/audio/voice-design">匹配相近的可用音色 →</Link>
                    <Link to="/plugins/design/audio/voice-library">浏览音色库</Link>
                </div>
            </section>
        </main>
    );
}

type VoiceRecommendation = { voice: AudioVoice; speed: string; emotion: string; reason: string; clip: AudioClip; settings: AudioSettings };
const inspirations = ["温暖、沉稳，适合睡前故事的中低音", "明亮、轻快，适合新产品介绍的清晰女声", "克制、冷静，带有悬疑叙事的距离感", "自然亲切，像朋友聊天一样的播客主持人"];

export function VoiceDesign({ workspace }: { workspace: AudioWorkspace }) {
    const generation = useDesignGeneration("audio", { toolId: "voice-design" });
    const operation = useAudioOperation(generation.cancel);
    const assistant = useAudioAssistant();
    const [description, setDescription] = useState("");
    const [language, setLanguage] = useState("zh-cn");
    const [count, setCount] = useState(3);
    const [text, setText] = useState("你好，很高兴与你相遇。让我们从这一句话开始，讲述属于自己的故事。");
    const [portrait, setPortrait] = useState<File | null>(null);
    const [results, setResults] = useState<VoiceRecommendation[]>([]);
    const [saved, setSaved] = useState<string[]>([]);
    const [progress, setProgress] = useState("");
    const portraitInput = useRef<HTMLInputElement>(null);
    const assistDescription = () =>
        operation.perform(async (signal) => {
            const attachments = portrait ? [await uploadDesignAgentAttachment(portrait, "person", signal)] : undefined;
            const result = await assistant.ask({
                prompt: `请将用户的音色描述扩写为可用于选择配音音色的声学说明。描述音域、气息、节奏、情绪和表达方式，避免依据外貌断言真实声音；如有角色立绘，将视觉气质仅作为创作建议。只返回100字以内的中文说明。\n用户要求：${description || "结合角色气质给出配音方向"}\n语言：${language}`,
                attachments,
                signal,
            });
            signal.throwIfAborted();
            setDescription(result);
        });
    const generate = () =>
        operation.perform(async (signal) => {
            setResults([]);
            setSaved([]);
            setProgress("小影正在匹配当前可用音色…");
            const attachments = portrait ? [await uploadDesignAgentAttachment(portrait, "person", signal)] : undefined;
            const answer = await assistant.ask({
                prompt: `你是声音导演。仅从下面真实可用的音色库选择最多${count}个适合需求的不同voiceId，不得发明音色ID。用户要求：${description}。目标语言：${language}。角色图只作创作气质参考。严格返回JSON数组，每项为{voiceId:string,speed:number,emotion:string,reason:string}，speed范围0.5到2，reason一句话。ElevenLabs协议不接收独立语速与情绪指令，推荐该协议时speed必须为1，emotion仅作匹配已有音色的创作参考；豆包不接收独立情绪指令。\n可用音色库：${JSON.stringify(voiceSummary(workspace.voices))}`,
                attachments,
                signal,
            });
            const plan = parseAudioAgentJson<unknown>(answer);
            if (!Array.isArray(plan) || !plan.length || plan.length > count) throw new Error("小影返回的音色候选数量无效，请重试。");
            const chosen = plan.map((item: unknown) => {
                if (!item || typeof item !== "object") throw new Error("小影音色推荐格式无效。");
                const value = item as Record<string, unknown>;
                const voice = workspace.voices.find((entry) => entry.id === value.voiceId);
                if (!voice || typeof value.speed !== "number" || !Number.isFinite(value.speed) || value.speed < 0.5 || value.speed > 2 || typeof value.emotion !== "string" || typeof value.reason !== "string")
                    throw new Error("小影推荐了当前不可用的音色或无效参数，请重试。");
                return { voice, speed: String(value.speed), emotion: value.emotion, reason: value.reason };
            });
            if (new Set(chosen.map((entry) => entry.voice.id)).size !== chosen.length) throw new Error("小影返回了重复音色，请重试。");
            for (const [index, entry] of chosen.entries()) {
                signal.throwIfAborted();
                setProgress(`正在生成对比试听 ${index + 1} / ${chosen.length}`);
                const settings = { ...settingsForAudioModel(workspace.config, entry.voice.model), ...(entry.voice.settings || {}), voice: entry.voice.value, speed: entry.speed, language, instructions: `${description}\n情绪：${entry.emotion}` };
                const result = await generation.run({
                    mode: "audio",
                    model: entry.voice.model,
                    prompt: text.trim(),
                    configOverrides: audioSettingsForModel(workspace.config, entry.voice.model, settings),
                    metadata: audioGenerationMetadata(workspace.config, entry.voice.model, settings),
                    signal,
                });
                const clip = await generatedAudioClip(result, `${entry.voice.name}-试听`, signal);
                signal.throwIfAborted();
                setResults((current) => [...current, { ...entry, settings, clip }]);
            }
            setProgress("");
        });
    return (
        <main className="audio-scroll audio-form-page">
            <header className="audio-page-heading">
                <span className="audio-eyebrow">声音 / 音色设计</span>
                <h1>描述你想听到的声音</h1>
                <p>让小影从当前音色库推荐声音与表演组合，再实际生成对比试听。</p>
            </header>
            <CapabilityBanner capability="voice-design" unavailable>
                当前工作台未接入原生 Voice Design 接口。这里使用小影匹配已有音色，并将你选择的组合保存为个人预设。
            </CapabilityBanner>
            <div className="audio-design-layout">
                <section className="audio-form-card">
                    <div className="audio-row">
                        <label className="audio-field">
                            语言
                            <Select value={language} onChange={setLanguage} options={doubaoAudioLanguageOptions.filter((entry) => entry.value)} disabled={operation.busy} classNames={{ popup: { root: "mona-dark-select-popup" } }} />
                        </label>
                        <label className="audio-field">
                            候选数
                            <InputNumber aria-label="音色候选数" min={1} max={3} value={count} disabled={operation.busy} onChange={(value) => setCount(Number(value) || 1)} />
                        </label>
                    </div>
                    <label className="audio-field">
                        角色立绘（可选）
                        <input
                            ref={portraitInput}
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                if (file && file.type.startsWith("image/") && file.size <= 20 * 1024 * 1024) {
                                    setPortrait(file);
                                    operation.setError("");
                                } else if (file) operation.setError("请选择不超过 20 MB 的角色图片。");
                                event.target.value = "";
                            }}
                        />
                        <Button disabled={operation.busy} icon={<Upload size={15} />} onClick={() => portraitInput.current?.click()}>
                            {portrait?.name || "上传角色参考图"}
                        </Button>
                        {portrait ? (
                            <Button size="small" disabled={operation.busy} onClick={() => setPortrait(null)}>
                                移除参考图
                            </Button>
                        ) : null}
                    </label>
                    <label className="audio-field">
                        声音说明
                        <Input.TextArea aria-label="音色设计说明" value={description} disabled={operation.busy} onChange={(event) => setDescription(event.target.value)} placeholder="描述年龄感、音域、气息、性格与使用场景…" autoSize={{ minRows: 5 }} />
                    </label>
                    <Button icon={<Sparkles size={15} />} disabled={operation.busy || !assistant.available || (!description.trim() && !portrait)} onClick={() => void assistDescription()}>
                        优化说明{portrait ? "并分析角色气质" : ""}
                    </Button>
                    <div className="audio-pills">
                        {inspirations.map((value, index) => (
                            <Button size="small" key={value} disabled={operation.busy} onClick={() => setDescription(value)}>
                                灵感 {index + 1}
                            </Button>
                        ))}
                    </div>
                    <label className="audio-field">
                        试听台词
                        <Input.TextArea aria-label="音色设计试听台词" value={text} disabled={operation.busy} onChange={(event) => setText(event.target.value)} autoSize={{ minRows: 3 }} />
                    </label>
                    <p className="audio-hint">这是已有音色的匹配预设，不创建新的克隆音色。语种和情绪控制效果取决于实际协议；豆包流式协议不单独传表演说明。</p>
                    {assistant.panel}
                    <CapabilityBanner capability="text" compact />
                    <OperationError operation={operation} />
                    {progress && operation.busy ? <p role="status">{progress}</p> : null}
                    <div className="audio-row">
                        <Button type="primary" loading={operation.busy} disabled={!description.trim() || !text.trim() || !workspace.voices.length || !assistant.available} onClick={() => void generate()}>
                            匹配并生成 {count} 组试听
                        </Button>
                        {operation.busy ? <Button onClick={operation.cancel}>取消</Button> : null}
                    </div>
                </section>
                <section className="audio-design-results">
                    {results.map((entry) => (
                        <article className="audio-form-card" key={entry.voice.id}>
                            <h2>{entry.voice.name}</h2>
                            <p>{entry.reason}</p>
                            <span className="audio-tag">
                                {entry.voice.protocol.startsWith("elevenlabs") ? "音色匹配" : `${entry.speed} ×`} · 情绪参考：{entry.emotion}
                            </span>
                            <AudioResult clip={entry.clip} />
                            <Button
                                disabled={!workspace.loaded || saved.includes(entry.voice.id)}
                                onClick={() =>
                                    void operation.perform(async () => {
                                        await workspace.update((value) => ({
                                            ...value,
                                            presets: [...value.presets, { ...entry.voice, id: crypto.randomUUID(), name: `${entry.voice.name} · ${entry.emotion || "自定义"}`, custom: true, language, settings: entry.settings }],
                                        }));
                                        setSaved((value) => [...value, entry.voice.id]);
                                    })
                                }
                            >
                                {saved.includes(entry.voice.id) ? "已保存个人预设" : "保存为个人音色预设"}
                            </Button>
                        </article>
                    ))}
                    {!results.length ? (
                        <div className="audio-output-placeholder">
                            <Sparkles size={30} />
                            <h2>听见不同的表达</h2>
                            <p>匹配结果和真实试听会显示在这里。</p>
                        </div>
                    ) : null}
                </section>
            </div>
        </main>
    );
}

const remixDimensions = [
    { name: "年龄", values: ["保持原声年龄感", "年轻明亮", "成熟稳重"] },
    { name: "性别", values: ["跟随目标音色", "柔和细腻", "浑厚低沉"] },
    { name: "音高", values: ["自然音高", "偏低", "偏高"] },
    { name: "语速", values: ["保留原始节奏", "舒缓", "轻快"] },
    { name: "活力", values: ["自然状态", "充满活力", "安静克制"] },
    { name: "情绪", values: ["中性自然", "温暖亲切", "严肃坚定", "轻松愉快"] },
    { name: "角色扮演", values: ["自然配音", "故事旁白", "广告主持", "角色对白"] },
    { name: "表达方式", values: ["跟随原始表演", "轻声细语", "清晰有力", "娓娓道来"] },
];

export function VoiceRemix({ workspace, initialSource, onSourceConsumed }: { workspace: AudioWorkspace; initialSource: File | null; onSourceConsumed: () => void }) {
    const selection = useAudioSelection(workspace.config, "sts");
    const generation = useDesignGeneration("audio", { toolId: "voice-remix" });
    const operation = useAudioOperation(generation.cancel);
    const assistant = useAudioAssistant();
    const [sample, setSample] = useState<VoiceSample | null>(null);
    const [clip, setClip] = useState<AudioClip>();
    const [fidelity, setFidelity] = useState(7);
    const [stability, setStability] = useState(0.5);
    const [style, setStyle] = useState(0);
    const [removeBackgroundNoise, setRemoveBackgroundNoise] = useState(true);
    const [sourceBusy, setSourceBusy] = useState(false);
    const [recommendation, setRecommendation] = useState("");
    const [styles, setStyles] = useState(remixDimensions.map((dimension) => dimension.values[0]));
    const [picker, setPicker] = useState(false);
    const [assets, setAssets] = useState(false);
    const [consent, setConsent] = useState(false);
    const sourceAudio = useRef<HTMLAudioElement>(null);
    const outputAudio = useRef<HTMLAudioElement>(null);
    const consumeSource = useRef(onSourceConsumed);
    consumeSource.current = onSourceConsumed;
    const sourceError = useRef(operation.setError);
    sourceError.current = operation.setError;
    const initialConsumed = useRef(false);
    const choices = useMemo(
        () =>
            selection.models.flatMap((model) => {
                const configured = workspace.voices.filter((voice) => voice.protocol.startsWith("elevenlabs"));
                const defaults = audioVoiceOptionsForConfig({ ...workspace.config, model, audioModel: model });
                const values = new Map([...defaults.map((voice) => [voice.value, { value: voice.value, name: voice.label }] as const), ...configured.map((voice) => [voice.value, { value: voice.value, name: voice.name }] as const)]);
                return Array.from(values.values()).map((voice) => ({ ...voice, id: `${model}::${voice.value}`, model, protocol: audioProtocol(workspace.config, model), language: "多语言", gender: "未标注", scene: "角色扮演" }));
            }),
        [workspace.config, workspace.voices, selection.models],
    );
    useEffect(() => {
        if (!initialSource || initialConsumed.current) return;
        let active = true;
        void inspectAudioBlob(initialSource)
            .then((info) => {
                if (!active) return;
                setSample({ file: initialSource, url: URL.createObjectURL(initialSource), ...info });
                initialConsumed.current = true;
                consumeSource.current();
            })
            .catch((cause) => {
                if (active) {
                    sourceError.current(audioError(cause));
                    initialConsumed.current = true;
                    consumeSource.current();
                }
            });
        return () => {
            active = false;
        };
    }, [initialSource]);
    const generationKey = audioSegmentGenerationFingerprint({ text: "", model: selection.model, settings: selection.settings });
    useEffect(() => {
        setClip(undefined);
    }, [sample, generationKey, fidelity, stability, style, removeBackgroundNoise]);
    useEffect(() => {
        if (outputAudio.current) outputAudio.current.volume = Math.max(0, Math.min(1, selection.settings.volume ?? 1));
    }, [clip, selection.settings.volume]);
    const recommendVoice = () =>
        operation.perform(async (signal) => {
            const answer = await assistant.ask({
                prompt: `根据风格参考，从下列当前系统可用目标音色中推荐最匹配的一项。只返回JSON对象 {"voiceId":"原始ID","reason":"匹配依据与无法直接控制的维度"}。不得编造ID或承诺音高/年龄/语速已被修改。风格参考：${styles.map((value, index) => `${remixDimensions[index].name}：${value}`).join("；")}。可用音色：${JSON.stringify(voiceSummary(choices))}`,
                signal,
            });
            const plan = parseAudioAgentJson<{ voiceId?: string; reason?: string }>(answer);
            const voice = choices.find((entry) => entry.id === plan.voiceId);
            if (!voice || typeof plan.reason !== "string") throw new Error("小影未返回可用的目标音色，请重试。");
            signal.throwIfAborted();
            selection.selectVoice(voice);
            setRecommendation(plan.reason);
        });
    const generate = () =>
        operation.perform(async (signal) => {
            if (!sample || !consent) throw new Error("请选择授权使用的源音频并确认授权。");
            const uploaded = await uploadAudioClip(sample.file, sample.file.name, sample.durationMs, signal);
            const result = await generation.run({
                mode: "audio",
                model: selection.model,
                prompt: "将源音频转换为所选目标音色，保留源音频内容与表演。",
                referenceAudios: [{ id: uploaded.id, name: uploaded.name, type: uploaded.mimeType, url: audioClipUrl(uploaded), storageKey: uploaded.storageKey, bytes: uploaded.bytes, durationMs: uploaded.durationMs }],
                configOverrides: { ...audioSettingsForModel(workspace.config, selection.model, { ...selection.settings, instructions: "", mode: "unified_edit" }), audioMode: "unified_edit" },
                metadata: { providerOptions: elevenLabsStsProviderOptions({ format: selection.settings.format, fidelity, stability, style, removeBackgroundNoise }) },
                signal,
            });
            const audio = await generatedAudioClip(result, "音色重塑", signal);
            signal.throwIfAborted();
            setClip(audio);
        });
    return (
        <main className="audio-scroll audio-form-page audio-remix-page">
            <header className="audio-page-heading">
                <span className="audio-eyebrow">声音 / 音色重塑</span>
                <h1>保留表演，换一种声音</h1>
                <p>通过系统 ElevenLabs STS 通道，将已有配音转换为目标音色。</p>
            </header>
            <CapabilityBanner capability="elevenlabs-sts">当前没有可用音色转换通道。请管理员配置 elevenlabs-sts，或改用文本转语音创作。</CapabilityBanner>
            <div className="audio-design-layout">
                <section className="audio-form-card audio-remix-source audio-scroll">
                    <fieldset disabled={operation.busy} className="audio-fieldset">
                        <legend className="sr-only">源音频与风格</legend>
                        <AudioRecorder sample={sample} onChange={setSample} requireThreeSeconds={false} onAsset={() => setAssets(true)} onBusyChange={setSourceBusy} />
                        <Checkbox checked={consent} onChange={(event) => setConsent(event.target.checked)}>
                            我拥有或已获得该音频中声音的使用授权。
                        </Checkbox>
                        <details className="audio-remix-advanced">
                            <summary>更多风格设置</summary>
                            <label className="audio-field">
                                指令遵循度 · 目标音色相似度 <small>{fidelity} / 10</small>
                                <Slider aria-label="指令遵循偏好" min={1} max={10} value={fidelity} onChange={setFidelity} />
                            </label>
                            <p className="audio-hint">遵循度映射为协议的 similarity_boost（0–1），控制与目标音色的相似度。</p>
                            <label className="audio-field">
                                声音稳定度 <small>{Math.round(stability * 100)}%</small>
                                <Slider aria-label="声音稳定度" min={0} max={1} step={0.05} value={stability} onChange={setStability} />
                            </label>
                            <label className="audio-field">
                                风格强度 <small>{Math.round(style * 100)}%</small>
                                <Slider aria-label="风格强度" min={0} max={1} step={0.05} value={style} onChange={setStyle} />
                            </label>
                            <Checkbox checked={removeBackgroundNoise} onChange={(event) => setRemoveBackgroundNoise(event.target.checked)}>
                                通过系统 STS 通道去除源音频背景噪声
                            </Checkbox>
                            <div className="audio-style-grid">
                                {remixDimensions.map((dimension, index) => (
                                    <label className="audio-field" key={dimension.name}>
                                        {dimension.name}
                                        <Select
                                            aria-label={`重塑${dimension.name}`}
                                            value={styles[index]}
                                            onChange={(value) => setStyles((current) => current.map((entry, item) => (item === index ? value : entry)))}
                                            options={dimension.values.map((value) => ({ value, label: value }))}
                                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                                        />
                                    </label>
                                ))}
                            </div>
                            <Button icon={<Sparkles size={15} />} disabled={!assistant.available || !choices.length || operation.busy} onClick={() => void recommendVoice()}>
                                小影按风格推荐目标音色
                            </Button>
                            {recommendation ? <p role="status">{recommendation}</p> : null}
                            <p className="audio-hint">STS 保留源音频节奏和表演。八维风格是给小影挑选目标音色的创作参考；协议不提供独立年龄、性别、音高或语速开关。若需改变表演，请重录源音频或使用文本转语音。</p>
                        </details>
                    </fieldset>
                    {assistant.panel}
                    <OperationError operation={operation} />
                </section>
                <aside className="audio-form-card audio-remix-inspector">
                    <div className="audio-remix-settings audio-scroll">
                        <AudioControls config={workspace.config} {...selection} onModel={selection.selectModel} onChange={selection.setSettings} voices={choices} onPickVoice={() => setPicker(true)} disabled={operation.busy} />
                        <section className="audio-ab">
                            <h2>原声与重塑对比</h2>
                            {sample ? (
                                <label className="audio-field">
                                    原声
                                    <audio ref={sourceAudio} src={sample.url} controls onPlay={() => outputAudio.current?.pause()} />
                                </label>
                            ) : (
                                <p className="audio-hint">先添加一段源音频。</p>
                            )}
                            {clip ? (
                                <>
                                    <label className="audio-field">
                                        重塑后
                                        <audio ref={outputAudio} controls src={audioClipUrl(clip)} onPlay={() => sourceAudio.current?.pause()} />
                                    </label>
                                    <AudioResult key={clip.id} clip={clip} volume={selection.settings.volume} label="重塑结果与导出" />
                                </>
                            ) : null}
                        </section>
                    </div>
                    <div className="audio-remix-actions">
                        <Button type="primary" block size="large" loading={operation.busy} disabled={!sample || !selection.model || !selection.settings.voice || !consent || sourceBusy} onClick={() => void generate()}>
                            开始音色重塑
                        </Button>
                        {operation.busy ? <Button onClick={operation.cancel}>取消</Button> : null}
                    </div>
                </aside>
            </div>
            <VoicePicker open={picker} onClose={() => setPicker(false)} voices={choices} onSelect={selection.selectVoice} />
            {assets ? (
                <Suspense fallback={<p role="status">正在打开资产库…</p>}>
                    <AssetPicker
                        open
                        multiple={false}
                        onClose={() => setAssets(false)}
                        onInsert={async (payloads) => {
                            const asset = payloads.find((entry) => entry.kind === "audio");
                            if (!asset || asset.kind !== "audio") {
                                operation.setError("请选择音频资产。");
                                return;
                            }
                            setAssets(false);
                            await operation.perform(async (signal) => {
                                const blob = asset.storageKey ? await getResourceBlob(asset.storageKey, { signal }) : await creativeResultBlob({ dataUrl: asset.url }, signal);
                                if (!blob) throw new Error("该音频资产已不可用。");
                                if (blob.size > 20 * 1024 * 1024) throw new Error("源音频不可超过 20 MB。");
                                const info = await inspectAudioBlob(blob);
                                signal.throwIfAborted();
                                setSample({ file: new File([blob], asset.title, { type: asset.mimeType || blob.type }), url: URL.createObjectURL(blob), ...info });
                            });
                        }}
                    />
                </Suspense>
            ) : null}
        </main>
    );
}

function OperationError({ operation }: { operation: Pick<ReturnType<typeof useAudioOperation>, "error"> }) {
    return operation.error ? (
        <p role="alert" className="audio-error">
            {operation.error}
        </p>
    ) : null;
}
