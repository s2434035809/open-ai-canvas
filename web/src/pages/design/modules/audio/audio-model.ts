import { audioFormatOptionsForConfig, audioVoiceOptionsForConfig, normalizeAudioFormatForConfig, normalizeAudioModeForConfig, normalizeAudioSpeedValue, normalizeAudioVoiceForConfig } from "@/lib/audio-generation";
import { doubaoAudioVoiceOptions } from "@/lib/doubao-audio-voices";
import type { DesignDocument } from "@/lib/design/contracts";
import type { SaveDesignDocumentInput } from "@/services/api/design";
import { decodeChannelModel, modelOptionName, resolveModelChannel, resolveModelRequestConfig, type AiConfig } from "@/stores/use-config-store";
import { designModelsByCapability } from "../../shared/capabilities";

export const AUDIO_SUBVIEWS = ["home", "tts", "studio", "voice-library", "voice-clone", "voice-design", "voice-remix", "voice-localize"] as const;
export type AudioSubView = (typeof AUDIO_SUBVIEWS)[number];
export function resolveAudioSubView(value?: string): AudioSubView {
    return AUDIO_SUBVIEWS.includes(value as AudioSubView) ? (value as AudioSubView) : "home";
}

export type AudioSettings = {
    voice: string;
    format: string;
    speed: string;
    language: string;
    dialect: string;
    instructions: string;
    mode?: "tts" | "unified_edit";
    /** Applied to the browser preview and the lossless mix, never sent as a fabricated provider option. */
    volume?: number;
};
export type AudioClip = { id: string; name: string; storageKey: string; durationMs: number; bytes: number; mimeType: string; url?: string };
export type AudioSegment = { id: string; speaker: string; text: string; model: string; settings: AudioSettings; pauseMs: number; audio?: AudioClip };
export type AudioChapter = { id: string; title: string; segments: AudioSegment[] };
export type AudioBgmTrack = { id: string; clip: AudioClip; volume: number; fadeIn: number; fadeOut: number; ducking: boolean };
export type AudioProject = { id: string; title: string; template: AudioTemplate; activeChapterId: string; chapters: AudioChapter[]; bgm: AudioBgmTrack[]; updatedAt: string };
export type AudioTemplate = "podcast" | "audiobook" | "reading" | "blank";
export type AudioVoice = { id: string; value: string; name: string; model: string; protocol: string; language: string; gender: string; scene: string; settings?: AudioSettings; custom?: boolean };
export type AudioVoicePreset = AudioVoice & { custom: true };
export type AudioHistory = { id: string; prompt: string; model: string; settings: AudioSettings; clip: AudioClip; createdAt: string };
export type AudioLibrary = { favorites: string[]; presets: AudioVoicePreset[]; history: AudioHistory[] };
export const AUDIO_SCENES = ["全部", "旁白叙述", "社交媒体", "广告与品牌", "播客与主持", "教育学习", "客服与助理", "角色扮演", "游戏", "动画", "影视", "新闻资讯", "有声书"];
export const AUDIO_TEMPLATE_LABELS: Record<AudioTemplate, string> = { podcast: "播客", audiobook: "有声书", reading: "朗读脚本", blank: "空白项目" };
export const defaultAudioSettings: AudioSettings = { voice: "", format: "mp3", speed: "1", language: "", dialect: "", instructions: "", mode: "tts", volume: 1 };
const id = () => crypto.randomUUID();

export function audioProtocol(config: AiConfig, model: string) {
    return resolveModelRequestConfig({ ...config, model, audioModel: model }, model).interfaceType || "";
}

/** These are the extension fields declared by the installed ElevenLabs STS protocol. */
export function elevenLabsStsProviderOptions(input: { format: string; fidelity: number; stability: number; style: number; removeBackgroundNoise: boolean }) {
    return {
        "elevenlabs-sts": {
            output_format: input.format,
            voice_settings: { similarity_boost: (input.fidelity - 1) / 9, stability: input.stability, style: input.style, use_speaker_boost: true },
            remove_background_noise: input.removeBackgroundNoise,
        },
    };
}

export function audioGenerationMetadata(config: AiConfig, model: string, settings: AudioSettings): Record<string, unknown> {
    const protocol = audioProtocol(config, model);
    if (protocol !== "elevenlabs-tts" && protocol !== "elevenlabs-sts") return {};
    const options = { output_format: normalizeAudioFormatForConfig({ ...config, model, audioModel: model }, settings.format) };
    return {
        providerOptions: {
            [protocol]: protocol === "elevenlabs-tts" && settings.language ? { ...options, language_code: settings.language.split("-")[0] } : options,
        },
    };
}

export function audioModels(config: AiConfig, operation: "tts" | "sts" | "voice_clone" | "voice_design" | "voice_localize" = "tts") {
    return designModelsByCapability(config, "audio").filter((model) => {
        const protocol = audioProtocol(config, model);
        const channel = config.channels.find((entry) => entry.id === decodeChannelModel(model)?.channelId) || resolveModelChannel(config, model);
        const modelCost = channel?.modelCosts?.find((entry) => entry.model === modelOptionName(model));
        const specs = [modelCost?.logicalCapabilitySpec, ...(modelCost?.logicalCapabilityProfiles || [])].filter((spec) => spec?.capability === "audio");
        const supports = (value: string) => specs.some((spec) => spec?.operations?.includes(value));
        if (operation === "sts") return protocol === "elevenlabs-sts";
        if (operation !== "tts") return supports(operation);
        if (protocol === "elevenlabs-sts") return false;
        return !specs.length || supports("tts") || specs.some((spec) => !spec?.operations?.length);
    });
}

export function audioSettingsForModel(config: AiConfig, model: string, settings: AudioSettings): Partial<AiConfig> {
    const selected = { ...config, model, audioModel: model };
    return {
        audioMode: normalizeAudioModeForConfig(selected, settings.mode || "tts"),
        audioVoice: normalizeAudioVoiceForConfig(selected, settings.voice),
        audioFormat: normalizeAudioFormatForConfig(selected, settings.format),
        audioSpeed: normalizeAudioSpeedValue(settings.speed),
        audioLanguage: settings.language,
        audioDialect: settings.dialect,
        audioInstructions: settings.instructions,
    };
}

export function settingsForAudioModel(config: AiConfig, model: string, previous = defaultAudioSettings): AudioSettings {
    const selected = { ...config, model, audioModel: model };
    const voices = audioVoiceOptionsForConfig(selected);
    const formats = audioFormatOptionsForConfig(selected);
    return {
        ...previous,
        voice: voices.some((voice) => voice.value === previous.voice) ? previous.voice : voices[0]?.value || "",
        format: formats.some((format) => format.value === previous.format) ? previous.format : formats[0]?.value || "mp3",
        mode: audioProtocol(config, model) === "elevenlabs-sts" ? "unified_edit" : "tts",
    };
}

export function configuredAudioVoices(config: AiConfig): AudioVoice[] {
    return audioModels(config).flatMap((model) => {
        const protocol = audioProtocol(config, model);
        const selected = { ...config, model, audioModel: model };
        const options = audioVoiceOptionsForConfig(selected);
        const configured = normalizeAudioVoiceForConfig(selected, config.audioVoice);
        const entries = configured && !options.some((voice) => voice.value === configured) ? [...options, { value: configured, label: `${configured}（已配置）` }] : options;
        return entries.map((voice) => {
            const doubao = protocol === "doubao-streaming-tts" ? doubaoAudioVoiceOptions.find((entry) => entry.value === voice.value) : undefined;
            const scene = doubao?.scene.includes("教育") ? "教育学习" : doubao?.scene.includes("有声") ? "有声书" : doubao?.scene.includes("角色") ? "角色扮演" : "旁白叙述";
            return {
                id: `${model}::${voice.value}`,
                value: voice.value,
                name: voice.label,
                model,
                protocol,
                language: doubao?.language || "多语言",
                gender: voice.value.includes("female") ? "女声" : voice.value.includes("male") ? "男声" : "未标注",
                scene,
            };
        });
    });
}

export function createAudioSegment(speaker = "旁白", text = ""): AudioSegment {
    return { id: id(), speaker, text, model: "", settings: { ...defaultAudioSettings }, pauseMs: 350 };
}

export function createAudioProject(template: AudioTemplate = "blank"): AudioProject {
    const chapter: AudioChapter = {
        id: id(),
        title: template === "audiobook" ? "第一章" : "章节 1",
        segments:
            template === "podcast"
                ? [createAudioSegment("主持人 · 开场"), createAudioSegment("主持人 · 提问"), createAudioSegment("嘉宾 · 对谈"), createAudioSegment("主持人 · 结语")]
                : template === "audiobook"
                  ? [createAudioSegment("旁白"), createAudioSegment("角色 A")]
                  : template === "reading"
                    ? [createAudioSegment("旁白 · 引言"), createAudioSegment("旁白 · 正文"), createAudioSegment("旁白 · 结语")]
                    : [createAudioSegment()],
    };
    const chapters = template === "audiobook" ? [chapter, { id: id(), title: "第二章", segments: [createAudioSegment("旁白"), createAudioSegment("角色 A")] }] : [chapter];
    return { id: id(), title: `未命名${AUDIO_TEMPLATE_LABELS[template]}`, template, activeChapterId: chapter.id, chapters, bgm: [], updatedAt: new Date().toISOString() };
}
export function createAudioProjectDraft(config: AiConfig, template: AudioTemplate = "blank"): AudioProject {
    const project = createAudioProject(template);
    const models = audioModels(config);
    const model = models.includes(config.audioModel) ? config.audioModel : models[0] || "";
    return { ...project, chapters: project.chapters.map((chapter) => ({ ...chapter, segments: chapter.segments.map((segment) => ({ ...segment, model, settings: settingsForAudioModel(config, model) })) })) };
}
function editProject(project: AudioProject, chapters: AudioChapter[]): AudioProject {
    return { ...project, chapters, updatedAt: new Date().toISOString() };
}
export function addAudioChapter(project: AudioProject) {
    const chapter = { id: id(), title: `章节 ${project.chapters.length + 1}`, segments: [createAudioSegment()] };
    return { ...editProject(project, [...project.chapters, chapter]), activeChapterId: chapter.id };
}
export function updateAudioChapter(project: AudioProject, chapterId: string, patch: Partial<Pick<AudioChapter, "title" | "segments">>) {
    return editProject(
        project,
        project.chapters.map((chapter) => (chapter.id === chapterId ? { ...chapter, ...patch } : chapter)),
    );
}
export function removeAudioChapter(project: AudioProject, chapterId: string) {
    if (project.chapters.length <= 1) return project;
    const chapters = project.chapters.filter((chapter) => chapter.id !== chapterId);
    return { ...editProject(project, chapters), activeChapterId: chapters.some((chapter) => chapter.id === project.activeChapterId) ? project.activeChapterId : chapters[0].id };
}
export function addAudioSegment(project: AudioProject, chapterId: string) {
    return editProject(
        project,
        project.chapters.map((chapter) => (chapter.id === chapterId ? { ...chapter, segments: [...chapter.segments, createAudioSegment()] } : chapter)),
    );
}
export function audioSegmentGenerationFingerprint(segment: Pick<AudioSegment, "text" | "model" | "settings">) {
    const { voice, format, speed, language, dialect, instructions, mode } = segment.settings;
    return JSON.stringify([segment.text, segment.model, voice, format, speed, language, dialect, instructions, mode || "tts"]);
}
export function updateAudioSegment(project: AudioProject, chapterId: string, segmentId: string, patch: Partial<Omit<AudioSegment, "id">>) {
    return editProject(
        project,
        project.chapters.map((chapter) => ({
            ...chapter,
            segments:
                chapter.id !== chapterId
                    ? chapter.segments
                    : chapter.segments.map((segment) => {
                          if (segment.id !== segmentId) return segment;
                          const changed = audioSegmentGenerationFingerprint({ ...segment, ...patch }) !== audioSegmentGenerationFingerprint(segment);
                          return { ...segment, ...patch, ...(changed ? { audio: undefined } : {}) };
                      }),
        })),
    );
}
export function moveAudioSegment(project: AudioProject, chapterId: string, segmentId: string, direction: -1 | 1) {
    return editProject(
        project,
        project.chapters.map((chapter) => {
            if (chapter.id !== chapterId) return chapter;
            const index = chapter.segments.findIndex((segment) => segment.id === segmentId);
            if (index < 0 || index + direction < 0 || index + direction >= chapter.segments.length) return chapter;
            const segments = [...chapter.segments];
            [segments[index], segments[index + direction]] = [segments[index + direction], segments[index]];
            return { ...chapter, segments };
        }),
    );
}
export function duplicateAudioSegment(project: AudioProject, chapterId: string, segmentId: string) {
    return editProject(
        project,
        project.chapters.map((chapter) => ({
            ...chapter,
            segments: chapter.id !== chapterId ? chapter.segments : chapter.segments.flatMap((segment) => (segment.id === segmentId ? [segment, { ...segment, id: id(), settings: { ...segment.settings } }] : [segment])),
        })),
    );
}
export function removeAudioSegment(project: AudioProject, chapterId: string, segmentId: string) {
    return editProject(
        project,
        project.chapters.map((chapter) => (chapter.id === chapterId ? { ...chapter, segments: chapter.segments.filter((segment) => segment.id !== segmentId) } : chapter)),
    );
}

export function validateVoiceSample(sample: { bytes: number; durationMs: number; mimeType: string }) {
    if (!sample.mimeType.startsWith("audio/")) return "请选择音频文件。";
    if (!Number.isFinite(sample.bytes) || sample.bytes <= 0 || sample.bytes > 20 * 1024 * 1024) return "音频样本须大于 0 且不超过 20 MB。";
    if (!Number.isFinite(sample.durationMs) || sample.durationMs < 3000) return "请提供至少 3 秒的清晰人声。";
    return "";
}

function persistedClip(clip: AudioClip): AudioClip {
    if (!/^resource:[A-Za-z0-9_-]+$/.test(clip.storageKey || "")) throw new Error("音频须先上传为账号资源再保存工程。");
    return { id: clip.id, name: clip.name, storageKey: clip.storageKey, durationMs: clip.durationMs, bytes: clip.bytes, mimeType: clip.mimeType };
}
function persistedSettings(settings: AudioSettings): AudioSettings {
    return { voice: settings.voice, format: settings.format, speed: settings.speed, language: settings.language, dialect: settings.dialect, instructions: settings.instructions, mode: settings.mode, volume: settings.volume };
}
export function audioDocumentInput(project: AudioProject): SaveDesignDocumentInput {
    const persisted: AudioProject = {
        id: project.id,
        title: project.title,
        template: project.template,
        activeChapterId: project.activeChapterId,
        updatedAt: project.updatedAt,
        chapters: project.chapters.map((chapter) => ({
            id: chapter.id,
            title: chapter.title,
            segments: chapter.segments.map((segment) => ({
                id: segment.id,
                speaker: segment.speaker,
                text: segment.text,
                model: segment.model,
                settings: persistedSettings(segment.settings),
                pauseMs: segment.pauseMs,
                ...(segment.audio ? { audio: persistedClip(segment.audio) } : {}),
            })),
        })),
        bgm: project.bgm.map((track) => ({ id: track.id, volume: track.volume, fadeIn: track.fadeIn, fadeOut: track.fadeOut, ducking: track.ducking, clip: persistedClip(track.clip) })),
    };
    return {
        title: project.title,
        description: "音频工坊长音频工程",
        coverUrl: "",
        pageCount: project.chapters.length,
        doc: { schemaVersion: 1, title: project.title, preset: "audio", pages: [{ id: project.id, name: "音频工程", width: 1, height: 1, background: "transparent", elements: [] }], metadata: { subModule: "audio", audioProject: persisted } },
    };
}
export function readAudioProject(doc: DesignDocument): AudioProject | null {
    const value = doc.metadata?.audioProject as AudioProject | undefined;
    if (doc.metadata?.subModule !== "audio" || !value || !Array.isArray(value.chapters) || !value.chapters.length) return null;
    if (!value.chapters.every((chapter) => typeof chapter.id === "string" && Array.isArray(chapter.segments))) return null;
    return value;
}

export function audioLibraryDocumentInput(library: AudioLibrary): SaveDesignDocumentInput {
    const presets = library.presets.map((preset) => ({
        id: preset.id,
        value: preset.value,
        name: preset.name,
        model: preset.model,
        protocol: preset.protocol,
        language: preset.language,
        gender: preset.gender,
        scene: preset.scene,
        custom: true,
        ...(preset.settings ? { settings: persistedSettings(preset.settings) } : {}),
    }));
    const history = library.history.map((entry) => ({ id: entry.id, prompt: entry.prompt, model: entry.model, settings: persistedSettings(entry.settings), createdAt: entry.createdAt, clip: persistedClip(entry.clip) }));
    return {
        title: "我的音色与生成记录",
        description: "音频工坊个人音色预设、收藏与记录",
        coverUrl: "",
        pageCount: 1,
        doc: {
            schemaVersion: 1,
            title: "我的音色与生成记录",
            preset: "audio-library",
            pages: [{ id: "audio-library", name: "音色库", width: 1, height: 1, background: "transparent", elements: [] }],
            metadata: { subModule: "audio", audioLibrary: { favorites: library.favorites, presets, history } },
        },
    };
}

export function parseAudioAgentJson<T>(text: string): T {
    const source = text
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();
    const start = source.search(/[\[{]/);
    const end = Math.max(source.lastIndexOf("}"), source.lastIndexOf("]"));
    if (start < 0 || end < start) throw new Error("小影未返回可解析的结构化结果，请重试或手动编辑。");
    return JSON.parse(source.slice(start, end + 1)) as T;
}
