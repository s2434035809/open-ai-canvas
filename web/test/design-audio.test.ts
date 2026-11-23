import { describe, expect, test } from "bun:test";

import {
    AUDIO_SUBVIEWS,
    addAudioChapter,
    addAudioSegment,
    audioDocumentInput,
    audioGenerationMetadata,
    audioModels,
    audioSegmentGenerationFingerprint,
    audioSettingsForModel,
    configuredAudioVoices,
    createAudioProject,
    createAudioProjectDraft,
    duplicateAudioSegment,
    elevenLabsStsProviderOptions,
    moveAudioSegment,
    readAudioProject,
    removeAudioChapter,
    removeAudioSegment,
    resolveAudioSubView,
    updateAudioChapter,
    updateAudioSegment,
    validateVoiceSample,
    type AudioProject,
    type AudioSettings,
} from "../src/pages/design/modules/audio/audio-model";
import { audioMixTimeline, bgmGainAt, encodeWav } from "../src/pages/design/modules/audio/audio-mixer";
import { resolveDesignCapabilities } from "../src/pages/design/shared/capabilities";
import { prepareBackendGenerationTask } from "../src/services/api/generation-task";
import { defaultConfig, encodeChannelModel, type AiConfig, type ModelChannel } from "../src/stores/use-config-store";

const settings: AudioSettings = { voice: "alloy", format: "mp3", speed: "1", language: "zh", dialect: "", instructions: "自然口语，句间停顿", mode: "tts", volume: 0.8 };

function audioChannel(id: string, protocol: NonNullable<ModelChannel["modelCosts"]>[number]["protocol"], operations?: string[]): ModelChannel {
    return {
        id,
        name: id,
        scope: "system",
        enabled: true,
        baseUrl: "https://managed.invalid",
        apiKey: "test-only-not-a-live-key",
        apiFormat: "openai",
        interfaceType: protocol,
        models: ["speech-model"],
        modelCosts: [{ model: "speech-model", capability: "audio", protocol, billingMode: "fixed_request", unitPriceMicrocredits: 0, ...(operations ? { logicalCapabilitySpec: { version: 1, capability: "audio", operations } } : {}) }],
    };
}

function audioConfig(...channels: ModelChannel[]): AiConfig {
    return { ...defaultConfig, channels, model: "", audioModel: "", models: [], audioModels: [] };
}

function projectWithAudio(): AudioProject {
    const project = createAudioProject("blank");
    const chapter = project.chapters[0];
    return {
        ...project,
        activeChapterId: chapter.id,
        chapters: [
            {
                ...chapter,
                segments: [
                    {
                        id: "segment-one",
                        speaker: "旁白",
                        text: "第一段台词。",
                        model: "managed::speech-model",
                        settings: { ...settings },
                        pauseMs: 500,
                        audio: { id: "clip-one", name: "第一段.wav", storageKey: "resource:chapter-one", mimeType: "audio/wav", durationMs: 1200, bytes: 48_000, url: "blob:temporary-audio" },
                    },
                ],
            },
        ],
        bgm: [],
    };
}

describe("音频工坊子视图", () => {
    test("八个真实子视图可直接解析，未指定或未知路径回到开始创作", () => {
        expect(AUDIO_SUBVIEWS).toEqual(["home", "tts", "studio", "voice-library", "voice-clone", "voice-design", "voice-remix", "voice-localize"]);
        for (const view of AUDIO_SUBVIEWS) expect(resolveAudioSubView(view)).toBe(view);
        expect(resolveAudioSubView()).toBe("home");
        expect(resolveAudioSubView("missing-view")).toBe("home");
    });

    test("四种模板都创建独立且可编辑的章节工程", () => {
        const projects = (["podcast", "audiobook", "reading", "blank"] as const).map(createAudioProject);
        expect(new Set(projects.map((project) => project.id)).size).toBe(4);
        for (const [index, project] of projects.entries()) {
            expect(project.template).toBe((["podcast", "audiobook", "reading", "blank"] as const)[index]);
            expect(project.title.trim().length).toBeGreaterThan(0);
            expect(project.chapters.length).toBeGreaterThan(0);
            expect(project.chapters.some((chapter) => chapter.id === project.activeChapterId)).toBe(true);
            expect(new Set(project.chapters.map((chapter) => chapter.id)).size).toBe(project.chapters.length);
        }
        const audiobook = projects[1];
        expect(audiobook.chapters.length).toBeGreaterThanOrEqual(2);
        expect(audiobook.chapters.slice(0, 2).map((chapter) => chapter.title)).toEqual(["第一章", "第二章"]);
        expect(audiobook.chapters.every((chapter) => chapter.segments.some((segment) => segment.speaker === "旁白"))).toBe(true);
        expect(new Set(audiobook.chapters.flatMap((chapter) => chapter.segments.map((segment) => segment.id))).size).toBe(audiobook.chapters.reduce((total, chapter) => total + chapter.segments.length, 0));
    });

    test("进入长音频工作台即有空白台词草稿，并按系统模型初始化真实音色参数", () => {
        const channel = audioChannel("managed-tts", "openai-audio");
        const config = audioConfig(channel);
        const model = encodeChannelModel(channel.id, "speech-model");
        const draft = createAudioProjectDraft(config);
        expect(draft.chapters).toHaveLength(1);
        expect(draft.chapters[0].title).toBe("章节 1");
        expect(draft.chapters[0].segments).toHaveLength(1);
        expect(draft.chapters[0].segments[0]).toMatchObject({ text: "", model, settings: { voice: "alloy", format: "mp3" } });
        expect(draft.bgm).toEqual([]);
        expect(readAudioProject(audioDocumentInput(draft).doc)?.chapters[0].segments[0].id).toBe(draft.chapters[0].segments[0].id);

        const unconfigured = createAudioProjectDraft(audioConfig());
        expect(unconfigured.chapters[0].segments[0].model).toBe("");
        expect(unconfigured.chapters[0].segments[0].text).toBe("");
    });
});

describe("长音频章节与段落编辑", () => {
    test("添加、重命名和删除章节不修改原工程，当前章节始终有效", () => {
        const original = projectWithAudio();
        const added = addAudioChapter(original);
        expect(original.chapters).toHaveLength(1);
        expect(added.chapters).toHaveLength(2);
        const second = added.chapters[1];
        const renamed = updateAudioChapter(added, second.id, { title: "第二章：转场" });
        expect(renamed.chapters[1].title).toBe("第二章：转场");
        expect(added.chapters[1].title).not.toBe("第二章：转场");
        const removed = removeAudioChapter({ ...renamed, activeChapterId: second.id }, second.id);
        expect(removed.chapters).toHaveLength(1);
        expect(removed.activeChapterId).toBe(removed.chapters[0].id);
    });

    test("新增、复制、排序、删除使用稳定段落 ID 并保持其他段落", () => {
        const original = projectWithAudio();
        const chapterId = original.chapters[0].id;
        const added = addAudioSegment(original, chapterId);
        expect(added.chapters[0].segments).toHaveLength(2);
        expect(original.chapters[0].segments).toHaveLength(1);
        const duplicated = duplicateAudioSegment(added, chapterId, "segment-one");
        const segments = duplicated.chapters[0].segments;
        expect(segments).toHaveLength(3);
        expect(new Set(segments.map((segment) => segment.id)).size).toBe(3);
        const copy = segments.find((segment) => segment.id !== "segment-one" && segment.text === "第一段台词。")!;
        expect(copy.speaker).toBe("旁白");
        expect(copy.settings).toEqual(settings);
        const moved = moveAudioSegment(duplicated, chapterId, "segment-one", 1);
        expect(moved.chapters[0].segments[1].id).toBe("segment-one");
        expect(duplicated.chapters[0].segments[0].id).toBe("segment-one");
        const removed = removeAudioSegment(moved, chapterId, copy.id);
        expect(removed.chapters[0].segments.map((segment) => segment.id)).not.toContain(copy.id);
        expect(removed.chapters[0].segments.map((segment) => segment.id)).toContain("segment-one");
    });

    test("边界排序不把段落移动到另一章节", () => {
        const original = projectWithAudio();
        const chapterId = original.chapters[0].id;
        expect(moveAudioSegment(original, chapterId, "segment-one", -1).chapters[0].segments.map((segment) => segment.id)).toEqual(["segment-one"]);
        expect(moveAudioSegment(original, chapterId, "segment-one", 1).chapters[0].segments.map((segment) => segment.id)).toEqual(["segment-one"]);
    });

    test("台词、模型与真实语音生成参数变化使旧试听失效", () => {
        const original = projectWithAudio();
        const chapterId = original.chapters[0].id;
        const originalFingerprint = audioSegmentGenerationFingerprint(original.chapters[0].segments[0]);
        for (const patch of [{ text: "新台词" }, { model: "managed::another-model" }]) {
            const segment = updateAudioSegment(original, chapterId, "segment-one", patch).chapters[0].segments[0];
            expect(segment.audio).toBeUndefined();
            expect(audioSegmentGenerationFingerprint(segment)).not.toBe(originalFingerprint);
        }
        const generationChanges: Partial<AudioSettings>[] = [{ voice: "nova" }, { format: "wav" }, { speed: "1.2" }, { language: "en" }, { dialect: "sichuan" }, { instructions: "有活力的产品讲解" }, { mode: "unified_edit" }];
        for (const change of generationChanges) {
            const updated = updateAudioSegment(original, chapterId, "segment-one", { settings: { ...settings, ...change, volume: 0.4 } });
            expect(updated.chapters[0].segments[0].audio).toBeUndefined();
            expect(updated.chapters[0].segments[0].settings).toMatchObject(change);
            expect(audioSegmentGenerationFingerprint(updated.chapters[0].segments[0])).not.toBe(originalFingerprint);
        }
        expect(original.chapters[0].segments[0].audio?.storageKey).toBe("resource:chapter-one");
        expect(original.chapters[0].segments[0].text).toBe("第一段台词。");
    });

    test("只编辑混音音量、段后停顿或说话人标签保留真实片段，无需重新生成", () => {
        const original = projectWithAudio();
        const chapterId = original.chapters[0].id;
        const originalFingerprint = audioSegmentGenerationFingerprint(original.chapters[0].segments[0]);
        const clip = original.chapters[0].segments[0].audio;
        for (const volume of [0, 0.4, 1]) {
            const updated = updateAudioSegment(original, chapterId, "segment-one", { settings: { ...settings, volume } });
            const segment = updated.chapters[0].segments[0];
            expect(segment.audio).toBe(clip);
            expect(segment.settings.volume).toBe(volume);
            expect(audioSegmentGenerationFingerprint(segment)).toBe(originalFingerprint);
            expect(audioSegmentGenerationFingerprint({ ...segment, settings: { ...segment.settings, mode: "unified_edit" } })).toBe(audioSegmentGenerationFingerprint({ ...segment, settings: { ...segment.settings, mode: "unified_edit", volume: 0.8 } }));
        }
        const labeled = updateAudioSegment(original, chapterId, "segment-one", { speaker: "角色甲" });
        expect(labeled.chapters[0].segments[0]).toMatchObject({ speaker: "角色甲", audio: clip });
        const mixed = updateAudioSegment(labeled, chapterId, "segment-one", { pauseMs: 900, settings: { ...settings, volume: 0.35 } });
        expect(mixed.chapters[0].segments[0]).toMatchObject({ speaker: "角色甲", pauseMs: 900, settings: { volume: 0.35 }, audio: clip });
        const restored = readAudioProject(audioDocumentInput(mixed).doc);
        expect(restored?.chapters[0].segments[0]).toMatchObject({ speaker: "角色甲", pauseMs: 900, settings: { volume: 0.35 }, audio: { storageKey: "resource:chapter-one" } });
        expect(original.chapters[0].segments[0].settings.volume).toBe(0.8);
        expect(original.chapters[0].segments[0].speaker).toBe("旁白");
    });

    test("未改变台词或设置不使试听失效，不能删空工程的最后章节", () => {
        const original = projectWithAudio();
        const chapterId = original.chapters[0].id;
        const unchanged = updateAudioSegment(original, chapterId, "segment-one", { text: "第一段台词。", settings: { ...settings } });
        expect(unchanged.chapters[0].segments[0].audio?.storageKey).toBe("resource:chapter-one");
        expect(removeAudioChapter(original, chapterId).chapters).toHaveLength(1);
    });
});

describe("真实 WAV 编码与混音时间线", () => {
    test("单声道 WAV 写出正确 RIFF、采样率、字节长度和有符号 PCM", () => {
        const buffer = encodeWav([new Float32Array([-1, 0, 1])], 24_000);
        const view = new DataView(buffer);
        const ascii = (offset: number, length: number) => String.fromCharCode(...new Uint8Array(buffer, offset, length));
        expect(buffer.byteLength).toBe(50);
        expect(ascii(0, 4)).toBe("RIFF");
        expect(view.getUint32(4, true)).toBe(42);
        expect(ascii(8, 4)).toBe("WAVE");
        expect(ascii(12, 4)).toBe("fmt ");
        expect(view.getUint16(20, true)).toBe(1);
        expect(view.getUint16(22, true)).toBe(1);
        expect(view.getUint32(24, true)).toBe(24_000);
        expect(view.getUint32(28, true)).toBe(48_000);
        expect(view.getUint16(32, true)).toBe(2);
        expect(view.getUint16(34, true)).toBe(16);
        expect(ascii(36, 4)).toBe("data");
        expect(view.getUint32(40, true)).toBe(6);
        expect([view.getInt16(44, true), view.getInt16(46, true), view.getInt16(48, true)]).toEqual([-32768, 0, 32767]);
    });

    test("双声道逐帧交织并裁切溢出，不破坏声道顺序", () => {
        const buffer = encodeWav([new Float32Array([-2, 0]), new Float32Array([2, -1])], 48_000);
        const view = new DataView(buffer);
        expect(view.getUint16(22, true)).toBe(2);
        expect(view.getUint32(28, true)).toBe(192_000);
        expect(view.getUint16(32, true)).toBe(4);
        expect(view.getUint32(40, true)).toBe(8);
        expect(Array.from({ length: 4 }, (_, index) => view.getInt16(44 + index * 2, true))).toEqual([-32768, 32767, 0, -32768]);
    });

    test("声道帧数不一致或采样率无效时明确失败", () => {
        expect(() => encodeWav([], 44_100)).toThrow("通道或采样率");
        expect(() => encodeWav([new Float32Array(1), new Float32Array(2)], 44_100)).toThrow("通道或采样率");
        expect(() => encodeWav([new Float32Array(1)], 0)).toThrow("通道或采样率");
        expect(() => encodeWav([new Float32Array(1)], Number.NaN)).toThrow("通道或采样率");
        expect(() => audioMixTimeline([Number.NaN], [])).toThrow("时长");
        expect(() => audioMixTimeline([-1], [])).toThrow("时长");
    });

    test("章节停顿只插入段间，不在结尾多导出空白", () => {
        expect(audioMixTimeline([1.2, 2.3, 0.5], [500, 1000, 9999])).toEqual([
            { start: 0, duration: 1.2, end: 1.2 },
            { start: 1.7, duration: 2.3, end: 4 },
            { start: 5, duration: 0.5, end: 5.5 },
        ]);
        expect(audioMixTimeline([], [])).toEqual([]);
        expect(audioMixTimeline([2], [5000])).toEqual([{ start: 0, duration: 2, end: 2 }]);
    });

    test("BGM 淡入淡出和人声闪避按真实时间与音量计算", () => {
        const options = { volume: 0.8, fadeIn: 2, fadeOut: 2, ducking: true };
        expect(bgmGainAt(0, 10, options, [])).toBe(0);
        expect(bgmGainAt(1, 10, options, [])).toBeCloseTo(0.4);
        expect(bgmGainAt(5, 10, options, [])).toBeCloseTo(0.8);
        expect(bgmGainAt(9, 10, options, [])).toBeCloseTo(0.4);
        expect(bgmGainAt(10, 10, options, [])).toBe(0);
        const voices = [{ start: 4, end: 6 }];
        expect(bgmGainAt(5, 10, options, voices)).toBeCloseTo(0.2);
        expect(bgmGainAt(5, 10, { ...options, ducking: false }, voices)).toBeCloseTo(0.8);
        expect(bgmGainAt(7, 10, options, voices)).toBeCloseTo(0.8);
        expect(bgmGainAt(6, 10, options, voices)).toBeCloseTo(0.8);
        expect(bgmGainAt(-1, 10, options, voices)).toBe(0);
        expect(bgmGainAt(11, 10, options, voices)).toBe(0);
    });
});

describe("系统音频协议与专属能力", () => {
    test("模型来自已启用系统音频渠道，旧的裸模型缓存不构成可用通道", () => {
        expect(audioModels({ ...audioConfig(), audioModels: ["ghost-tts"], models: ["ghost-tts"] }, "tts")).toEqual([]);
        const tts = audioChannel("tts", "elevenlabs-tts");
        const disabled = { ...audioChannel("disabled", "doubao-streaming-tts"), enabled: false };
        const custom = { ...audioChannel("custom", "openai-audio"), scope: "user" as const };
        const config = audioConfig(tts, disabled, custom);
        expect(audioModels(config, "tts")).toContain(encodeChannelModel("tts", "speech-model"));
        expect(audioModels(config, "tts")).not.toContain(encodeChannelModel("disabled", "speech-model"));
        expect(audioModels(config, "tts")).not.toContain(encodeChannelModel("custom", "speech-model"));
    });

    test("音色库聚合当前系统协议音色，并保留音色所属模型", () => {
        const config = audioConfig(audioChannel("openai", "openai-audio"), audioChannel("elevenlabs", "elevenlabs-tts"), audioChannel("doubao", "doubao-streaming-tts"));
        const voices = configuredAudioVoices(config);
        expect(voices.filter((voice) => voice.model === encodeChannelModel("openai", "speech-model")).map((voice) => voice.value)).toContain("alloy");
        expect(voices.filter((voice) => voice.model === encodeChannelModel("elevenlabs", "speech-model")).map((voice) => voice.value)).toContain("21m00Tcm4TlvDq8ikWAM");
        expect(voices.filter((voice) => voice.model === encodeChannelModel("doubao", "speech-model")).length).toBeGreaterThan(20);
        expect(new Set(voices.map((voice) => voice.id)).size).toBe(voices.length);
        expect(configuredAudioVoices(audioConfig())).toEqual([]);
    });

    test("TTS 不冒充原生克隆或 STS，原生操作由能力合同明确声明", () => {
        const tts = audioChannel("tts", "elevenlabs-tts");
        const plain = audioConfig(tts);
        expect(audioModels(plain, "sts")).toEqual([]);
        expect(audioModels(plain, "voice_clone")).toEqual([]);
        expect(audioModels(plain, "voice_design")).toEqual([]);
        expect(resolveDesignCapabilities(plain, false).available["elevenlabs-sts"]).toBe(false);
        const sts = audioChannel("sts", "elevenlabs-sts");
        const config = audioConfig(tts, sts);
        expect(audioModels(config, "sts")).toEqual([encodeChannelModel("sts", "speech-model")]);
        expect(resolveDesignCapabilities(config, false).specialistModels["elevenlabs-sts"]).toEqual([encodeChannelModel("sts", "speech-model")]);
        const native = audioConfig(audioChannel("native", "openai-audio", ["tts", "voice_clone", "voice_design", "voice_localize"]));
        expect(audioModels(native, "voice_clone")).toEqual([encodeChannelModel("native", "speech-model")]);
        expect(audioModels(native, "voice_design")).toEqual([encodeChannelModel("native", "speech-model")]);
        const otherEditProtocol = audioConfig(audioChannel("generic-edit", "openai-audio", ["unified_edit"]));
        expect(audioModels(otherEditProtocol, "sts")).toEqual([]);
        expect(resolveDesignCapabilities(otherEditProtocol, false).available["elevenlabs-sts"]).toBe(false);
        expect(resolveDesignCapabilities(otherEditProtocol, false).specialistModels["elevenlabs-sts"]).toEqual([]);
    });

    test("ElevenLabs STS 强制 unified_edit 并把真实源音频传给后端", async () => {
        const config = audioConfig(audioChannel("sts", "elevenlabs-sts"));
        const model = encodeChannelModel("sts", "speech-model");
        const overrides = audioSettingsForModel(config, model, { ...settings, mode: "tts", voice: "21m00Tcm4TlvDq8ikWAM", format: "mp3" });
        const request = { ...config, ...overrides, model, audioModel: model };
        expect(request.audioMode).toBe("unified_edit");
        expect(request.audioFormat).toBe("mp3_44100_128");
        const prepared = await prepareBackendGenerationTask({ mode: "audio", prompt: "保持源音频节奏", config: request, referenceAudios: [{ id: "source", name: "source.wav", type: "audio/wav", storageKey: "resource:source-audio" }] });
        expect(prepared.input).toMatchObject({ mode: "audio", config: { audioMode: "unified_edit", audioVoice: "21m00Tcm4TlvDq8ikWAM", audioFormat: "mp3_44100_128" }, referenceAudios: [{ storageKey: "resource:source-audio" }] });
        await expect(prepareBackendGenerationTask({ mode: "audio", prompt: "无源音频不能重塑", config: request })).rejects.toThrow("全能配音需要连接参考音频");
    });

    test("STS 指令遵循度边界与原生风格参数通过协议扩展进入实际任务", async () => {
        const config = audioConfig(audioChannel("sts", "elevenlabs-sts"));
        const model = encodeChannelModel("sts", "speech-model");
        const strong = elevenLabsStsProviderOptions({ format: "wav_44100", fidelity: 10, stability: 0.6, style: 0.75, removeBackgroundNoise: true });
        expect(strong).toEqual({ "elevenlabs-sts": { output_format: "wav_44100", voice_settings: { similarity_boost: 1, stability: 0.6, style: 0.75, use_speaker_boost: true }, remove_background_noise: true } });
        expect(elevenLabsStsProviderOptions({ format: "mp3_44100_128", fidelity: 1, stability: 0, style: 0, removeBackgroundNoise: false })["elevenlabs-sts"]).toMatchObject({
            voice_settings: { similarity_boost: 0, stability: 0, style: 0 },
            remove_background_noise: false,
        });
        const prepared = await prepareBackendGenerationTask({
            mode: "audio",
            prompt: "保留原有台词与节奏",
            config: { ...config, ...audioSettingsForModel(config, model, { ...settings, mode: "unified_edit", format: "wav_44100" }), model, audioModel: model },
            referenceAudios: [{ id: "source", name: "source.wav", type: "audio/wav", storageKey: "resource:source-audio" }],
            metadata: { providerOptions: strong },
        });
        expect(prepared.input.metadata?.providerOptions).toEqual(strong);
        expect(prepared.input.referenceAudios?.[0].storageKey).toBe("resource:source-audio");
    });

    test("ElevenLabs 输出格式与语言通过真实协议扩展传递，OpenAI 不误套命名空间", async () => {
        const cases = [
            { protocol: "elevenlabs-tts", format: "wav_44100", language: "pt-br", expected: { "elevenlabs-tts": { output_format: "wav_44100", language_code: "pt" } } },
            { protocol: "elevenlabs-sts", format: "mp3_44100_192", language: "zh-cn", expected: { "elevenlabs-sts": { output_format: "mp3_44100_192" } } },
            { protocol: "openai-audio", format: "wav", language: "en", expected: undefined },
        ] as const;
        for (const { protocol, format, language, expected } of cases) {
            const config = audioConfig(audioChannel(protocol, protocol));
            const model = encodeChannelModel(protocol, "speech-model");
            const currentSettings: AudioSettings = { ...settings, format, language };
            const metadata = audioGenerationMetadata(config, model, currentSettings);
            if (expected) expect(metadata.providerOptions).toEqual(expected);
            else expect(metadata).toEqual({});
            const prepared = await prepareBackendGenerationTask({
                mode: "audio",
                prompt: "各系统协议使用当前所选输出格式。",
                config: { ...config, ...audioSettingsForModel(config, model, currentSettings), model, audioModel: model },
                metadata,
                referenceAudios: protocol === "elevenlabs-sts" ? [{ id: "source", name: "source.wav", type: "audio/wav", storageKey: "resource:source-audio" }] : [],
            });
            expect(prepared.input.config.audioFormat).toBe(format);
            expect(prepared.input.metadata?.providerOptions).toEqual(expected);
        }
    });

    test("ElevenLabs TTS 强制纯文本模式，OpenAI 与豆包传递各自语音设置", async () => {
        for (const protocol of ["elevenlabs-tts", "openai-audio", "doubao-streaming-tts"] as const) {
            const config = audioConfig(audioChannel(protocol, protocol));
            const model = encodeChannelModel(protocol, "speech-model");
            const overrides = audioSettingsForModel(config, model, { ...settings, mode: "tts", speed: "1.25" });
            const prepared = await prepareBackendGenerationTask({
                mode: "audio",
                prompt: "今天我们慢一点说。",
                config: { ...config, ...overrides, model, audioModel: model },
                referenceAudios: [{ id: "unused", name: "unused.wav", type: "audio/wav", storageKey: "resource:unused" }],
            });
            expect(prepared.input).toMatchObject({ mode: "audio", config: { audioMode: "tts", audioSpeed: "1.25" }, referenceAudios: [] });
        }
    });
});

describe("声音样本校验与工程持久化", () => {
    test("最短三秒与最大20MiB的真实录音边界", () => {
        expect(validateVoiceSample({ bytes: 20 * 1024 * 1024, durationMs: 3000, mimeType: "audio/wav" })).toBe("");
        expect(validateVoiceSample({ bytes: 8000, durationMs: 2999, mimeType: "audio/webm" })).not.toBe("");
        expect(validateVoiceSample({ bytes: 20 * 1024 * 1024 + 1, durationMs: 5000, mimeType: "audio/mpeg" })).not.toBe("");
        expect(validateVoiceSample({ bytes: 0, durationMs: 5000, mimeType: "audio/wav" })).not.toBe("");
        expect(validateVoiceSample({ bytes: 8000, durationMs: Number.NaN, mimeType: "audio/wav" })).not.toBe("");
        expect(validateVoiceSample({ bytes: 8000, durationMs: 5000, mimeType: "image/png" })).not.toBe("");
    });

    test("保存仅包含storageKey和元数据，排除临时URL、Blob、Base64与通道密钥", () => {
        const original = projectWithAudio();
        const segment = original.chapters[0].segments[0];
        Object.assign(segment.audio!, { blob: new Blob(["audio-bytes"]), dataUrl: "data:audio/wav;base64,NOT-STORED" });
        Object.assign(segment.settings, { apiKey: "must-not-persist", channels: [{ apiKey: "must-not-persist" }] });
        const saved = audioDocumentInput(original);
        expect(saved.doc.metadata?.subModule).toBe("audio");
        const json = JSON.stringify(saved);
        expect(json).toContain("resource:chapter-one");
        expect(json).not.toContain("blob:temporary-audio");
        expect(json).not.toContain("data:audio");
        expect(json).not.toContain("must-not-persist");
        const restored = readAudioProject(saved.doc);
        expect(restored?.id).toBe(original.id);
        expect(restored?.chapters[0].segments[0]).toMatchObject({ text: "第一段台词。", speaker: "旁白", audio: { storageKey: "resource:chapter-one", durationMs: 1200 } });
        expect(restored?.chapters[0].segments[0].audio?.url).toBeUndefined();
        expect(original.chapters[0].segments[0].audio?.url).toBe("blob:temporary-audio");
    });

    test("其他模块文档不能被误读为音频工程", () => {
        const doc = audioDocumentInput(projectWithAudio()).doc;
        doc.metadata!.subModule = "art";
        expect(readAudioProject(doc)).toBeNull();
    });

    test("无账号资源引用的音频不能保存为已完成工程", () => {
        for (const storageKey of ["", "resource:", "blob:unpersisted", "data:audio/wav;base64,NOT-STORED"]) {
            const original = projectWithAudio();
            original.chapters[0].segments[0].audio!.storageKey = storageKey;
            expect(() => audioDocumentInput(original)).toThrow("上传");
        }
    });
});
