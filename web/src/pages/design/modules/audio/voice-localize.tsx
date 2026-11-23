import { useState } from "react";
import { Button, Input, Select } from "antd";
import { AudioLines, Languages, Sparkles } from "lucide-react";
import { doubaoAudioLanguageOptions } from "@/lib/audio-generation";
import { CapabilityBanner } from "../../shared/capability-banner";
import { useDesignGeneration } from "../../shared/use-design-generation";
import { AudioControls, AudioResult, VoicePicker } from "./audio-controls";
import { audioGenerationMetadata, audioSettingsForModel, audioProtocol, type AudioClip } from "./audio-model";
import { audioError, generatedAudioClip } from "./audio-media";
import { useAudioAssistant, useAudioOperation, useAudioSelection, type AudioWorkspace } from "./audio-workspace";

const languages = doubaoAudioLanguageOptions.filter((language) => language.value);

export function VoiceLocalize({ workspace }: { workspace: AudioWorkspace }) {
    const { config, voices } = workspace;
    const selection = useAudioSelection(config);
    const generation = useDesignGeneration("audio", { toolId: "voice-localize" });
    const assistant = useAudioAssistant();
    const operation = useAudioOperation(generation.cancel);
    const [name, setName] = useState("");
    const [source, setSource] = useState("");
    const [targetLanguage, setTargetLanguage] = useState("en");
    const [translation, setTranslation] = useState("");
    const [adopted, setAdopted] = useState("");
    const [voicePickerOpen, setVoicePickerOpen] = useState(false);
    const [clip, setClip] = useState<AudioClip | null>(null);
    const [resultLanguage, setResultLanguage] = useState("");
    const [stage, setStage] = useState("");
    const [notice, setNotice] = useState("");

    const languageLabel = languages.find((language) => language.value === targetLanguage)?.label || targetLanguage;
    const voice = voices.find((entry) => entry.model === selection.model && entry.value === selection.settings.voice);
    const protocol = selection.model ? audioProtocol(config, selection.model) : "";
    const translationFingerprint = JSON.stringify([source.trim(), targetLanguage, translation.trim()]);
    const ready = Boolean(translation.trim() && adopted === translationFingerprint);
    const busy = operation.busy || assistant.busy;
    const error = operation.error || generation.error;

    const translate = () =>
        void operation
            .perform(async (signal) => {
                generation.resetError();
                setNotice("");
                setStage("小影正在整理口语译文…");
                if (!source.trim()) throw new Error("先填写需要本地化的源台词。");
                const text = await assistant.ask({
                    surface: "creation",
                    signal,
                    prompt: `你是影策音频工坊的配音本地化编辑。将下面的源台词翻译为${languageLabel}地道口语，保留人名、品牌、事实与情绪；自然调整句序和停顿，尽量保持与原文接近的朗读时长。不要声称已经匹配口型或音频时长。仅返回适合直接朗读的译文，不要解释、标题、引号或 Markdown。\n\n源台词：\n${source.trim()}`,
                });
                signal.throwIfAborted();
                setTranslation(text);
                setAdopted("");
                setStage("");
                setNotice("译文已整理，请检查并采用后生成。");
            })
            .finally(() => setStage(""));

    const generate = () =>
        void operation
            .perform(async (signal) => {
                generation.resetError();
                setNotice("");
                if (!ready) throw new Error("先检查目标台词并点击「采用译文」。");
                if (!selection.models.includes(selection.model)) throw new Error("先选择当前系统可用的语音合成模型。");
                if (!selection.settings.voice.trim()) throw new Error("先选择或填写此系统通道可用的音色。");
                const settings = { ...selection.settings, mode: "tts" as const, language: targetLanguage, dialect: "" };
                setStage("正在使用同一音色合成本地化音频…");
                const result = await generation.run({
                    mode: "audio",
                    model: selection.model,
                    prompt: translation.trim(),
                    configOverrides: audioSettingsForModel(config, selection.model, settings),
                    signal,
                    metadata: { ...audioGenerationMetadata(config, selection.model, settings), targetLanguage },
                });
                signal.throwIfAborted();
                setStage("正在读取生成音频…");
                const created = await generatedAudioClip(result, name.trim() || `${languageLabel}配音`, signal);
                signal.throwIfAborted();
                setClip(created);
                setResultLanguage(languageLabel);
                try {
                    await workspace.update((library) => ({
                        ...library,
                        history: [{ id: crypto.randomUUID(), prompt: translation.trim(), model: selection.model, settings, clip: created, createdAt: new Date().toISOString() }, ...library.history],
                    }));
                    signal.throwIfAborted();
                    setNotice("本地化音频已生成，已保存到生成记录。");
                } catch (cause) {
                    signal.throwIfAborted();
                    operation.setError(`音频已生成，但生成记录尚未保存：${audioError(cause)}`);
                }
                setStage("");
            })
            .finally(() => setStage(""));

    return (
        <div className="audio-form-view">
            <section className="audio-form">
                <header>
                    <h2>音色本地化</h2>
                    <p className="audio-hint">先确认口语译文，再使用同一音色生成目标语种配音。</p>
                </header>
                <CapabilityBanner capability="voice-localize" compact unavailable>
                    当前工作台未接入原生音色本地化。此处先翻译台词，再用系统可用音色合成目标语种配音。
                </CapabilityBanner>
                <div className="audio-row">
                    <label className="audio-field">
                        源音色
                        <Button icon={<AudioLines size={18} />} onClick={() => setVoicePickerOpen(true)} disabled={busy || !voices.length}>
                            {voice?.name || selection.settings.voice || "选择可用音色"}
                        </Button>
                    </label>
                    <label className="audio-field">
                        目标语言
                        <Select aria-label="目标语言" value={targetLanguage} disabled={busy} onChange={setTargetLanguage} options={languages} classNames={{ popup: { root: "mona-dark-select-popup" } }} />
                    </label>
                </div>
                <label className="audio-field">
                    项目名称
                    <Input aria-label="本地化项目名称" value={name} disabled={busy} onChange={(event) => setName(event.target.value)} placeholder="例如：产品介绍·英语配音" maxLength={100} />
                </label>
                <label className="audio-field">
                    源台词
                    <Input.TextArea aria-label="源台词" value={source} disabled={busy} onChange={(event) => setSource(event.target.value)} autoSize={{ minRows: 5, maxRows: 10 }} placeholder="填写原始台词，保留需要沿用的人名和品牌名" />
                </label>
                <div className="audio-row">
                    <small className="audio-hint">{source.length} 字</small>
                    <Button icon={<Sparkles size={15} />} loading={busy && assistant.busy} disabled={busy || !source.trim() || !assistant.available} onClick={translate}>
                        小影口语化翻译
                    </Button>
                </div>
                {!assistant.available ? <p className="audio-hint">系统尚未配置小影文本模型，可直接填写目标语种台词。</p> : null}
                <label className="audio-field">
                    {languageLabel}台词
                    <Input.TextArea aria-label="目标语种台词" value={translation} disabled={busy} onChange={(event) => setTranslation(event.target.value)} autoSize={{ minRows: 6, maxRows: 12 }} placeholder="小影译文会显示在这里，也可手动填写或调整" />
                </label>
                <div className="audio-row">
                    <span className="audio-hint" role="status">
                        {ready ? "已采用当前译文" : translation.trim() ? "检查译文后采用；修改原文或语言需重新确认" : "填写译文后即可确认"}
                    </span>
                    <Button
                        disabled={busy || !translation.trim() || ready}
                        onClick={() => {
                            setAdopted(translationFingerprint);
                            setNotice("");
                            operation.setError("");
                        }}
                    >
                        采用译文
                    </Button>
                </div>
                <details>
                    <summary>模型与声音设置</summary>
                    <AudioControls
                        config={config}
                        models={selection.models}
                        model={selection.model}
                        settings={selection.settings}
                        onModel={selection.selectModel}
                        onChange={selection.setSettings}
                        voices={voices}
                        onPickVoice={() => setVoicePickerOpen(true)}
                        disabled={busy}
                    />
                </details>
                <p className="audio-hint">
                    {protocol === "doubao-streaming-tts" ? "豆包流式通道按目标台词识别语种；不单独传语言与表演指令，实际支持范围取决于所选音色。" : "目标语言由台词与所选模型决定；部分音色仅支持指定语种，请先试听。"} 此流程保留音色
                    ID，不创建新音色，也不保证口型或时长匹配。
                </p>
                {assistant.panel}
                {error ? (
                    <p className="audio-error" role="alert">
                        {error}
                    </p>
                ) : null}
                {notice ? (
                    <p className="audio-hint" role="status">
                        {notice}
                    </p>
                ) : null}
                {stage ? (
                    <p className="audio-hint" role="status">
                        {stage}
                    </p>
                ) : null}
                <div className="audio-actions">
                    <Button type="primary" icon={<Languages size={16} />} disabled={busy || !ready || !selection.model || !selection.settings.voice} loading={busy && !assistant.busy} onClick={generate}>
                        生成本地化音频
                    </Button>
                    {busy ? <Button onClick={operation.cancel}>取消</Button> : null}
                </div>
            </section>
            <section className="audio-localize-result">
                {clip ? (
                    <AudioResult clip={clip} volume={selection.settings.volume} label={`${resultLanguage}配音作品`} />
                ) : (
                    <div className="audio-empty">
                        <Languages size={28} aria-hidden />
                        <h3>本地化配音会显示在这里</h3>
                        <p>选择音色与目标语言，确认译文后生成并试听。</p>
                    </div>
                )}
            </section>
            <VoicePicker open={voicePickerOpen} onClose={() => setVoicePickerOpen(false)} voices={voices} onSelect={selection.selectVoice} favorites={workspace.library.favorites} onFavorite={workspace.favorite} />
        </div>
    );
}
