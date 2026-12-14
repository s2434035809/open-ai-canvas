import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { App, Dropdown, Popover } from "antd";
import { ArrowUp, AudioLines, ChevronDown, Clapperboard, FileText, Film, FolderOpen, Hand, ImagePlus, LoaderCircle, MessageSquare, Music2, Plus, Shapes, SlidersHorizontal, Sparkles, Video, X, Zap } from "lucide-react";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { VoiceRecordingButton } from "@/components/conversation/voice-recording-button";
import { agentAttachmentFileKey, AGENT_ATTACHMENT_MAX } from "@/lib/canvas/agent-composer-attachments";
import { buildCanvasLaunchPrompt, type CanvasLaunchHandoff, type CanvasLaunchMode } from "@/lib/canvas/canvas-launch-handoff";
import { AGENT_PROMPT_MAX_CHARS } from "@/lib/canvas/agent-outbox";
import { promptOptimizerPlugin, PROMPT_OPTIMIZER_PLUGIN_ID } from "@/lib/plugins/builtin/prompt-optimizer";
import { useSkillLibraryAccess } from "@/lib/skill-access";
import type { AgentMediaChoice, AgentPermissionMode, AgentRunMediaSettings } from "@/services/api/agent";
import { listAddedSkills, type Skill } from "@/services/api/skills";
import { createPluginHostContext } from "@/services/plugin-host";
import { modelOptionName, resolveModelChannel, selectableModelsByCapability, useEffectiveConfig } from "@/stores/use-config-store";
import { ModelPicker } from "@/components/model-picker";
import { ImageSizePicker } from "@/components/image-size-picker";
import { modelChannelLabel } from "@/lib/model-picker-groups";
import { modelCapabilityConfigFor, normalizeImageValue, normalizeVideoValue, videoDurationOptions } from "@/lib/model-capabilities";
import { imageResolutionUsesQuality, imageSizePresets, imagePresetValue, imageQualityForTier } from "@/lib/image-size-presets";
import { creationManagedModelSelection } from "@/pages/create/creation-agent-request";
import { usePluginStore } from "@/stores/use-plugin-store";
import { useUserStore } from "@/stores/use-user-store";

const AssetPickerModal = lazy(() => import("@/components/canvas/asset-picker-modal").then((module) => ({ default: module.AssetPickerModal })));

const modes = {
    creation: {
        label: "影视创作",
        placeholder: "描述你的创作灵感，或上传参考，支持 / 调用技能",
        example: "为一部雨夜悬疑短片设计开场：一名女快递员在末班地铁里收到自己明天的求救语音。先梳理故事节拍，再规划 6 个连续镜头，注明景别、机位、动作、光线和声音，让人物与空间保持连贯。",
        starters: [
            {
                title: "影视分镜板",
                detail: "从故事到连续镜头",
                image: "/lovart-assets/sys-pack-storyboard.jpg",
                prompt: "为一支 30 秒悬疑短片做分镜：深夜便利店的店员发现监控中的自己比现实快了 10 秒。先给出故事节拍，再设计 6 个连续镜头，写清景别、机位、人物动作、声音与转场，保持场景和角色一致。",
            },
            {
                title: "短剧故事开发",
                detail: "人物、冲突与剧情节拍",
                image: "/lovart-assets/sys-pack-character.jpg",
                prompt: "开发一部都市轻悬疑短剧：一位失业录音师能从旧磁带中听见尚未发生的争吵。请梳理主角目标、对手动机、核心冲突与第一集的起承转合，写出可拍摄的开场场景，并提出后续分镜方向。",
            },
            {
                title: "电影海报创作",
                detail: "把故事提炼为主视觉",
                image: "/lovart-assets/sys-creative-layers.jpg",
                prompt: "为原创悬疑短片《最后一班》设计电影海报：午夜车厢中仅有一名乘客，玻璃倒影却挤满人。先提出 3 个构图与视觉隐喻方向，明确人物尺度、色彩、留白和中文片名位置，选定方向后再制作主视觉。",
            },
        ],
    },
    asset: {
        label: "影视资产",
        placeholder: "描述角色、场景或道具设定，或上传参考图，支持 / 调用技能",
        example: "设计一位近未来城市的女性机械修复师：28 岁，短发，左臂佩戴自制工具护具，工作服有真实使用痕迹。先整理角色视觉锚点，再制作同一比例、同一服装的正面、侧面、背面三视图，补充材质、配色和关键道具说明。",
        starters: [
            {
                title: "角色三视图",
                detail: "统一外形与服装细节",
                image: "/lovart-assets/sys-pack-character.jpg",
                prompt: "设计一位近未来城市的女性机械修复师，28 岁，短发、身形利落，旧工装与自制工具护具体现职业经历。请先确定骨相、剪影、服装结构和配色，再制作尺度一致的正面、侧面、背面角色三视图，并列出不可变化的视觉锚点。",
            },
            {
                title: "场景概念设定",
                detail: "建立空间与光色基调",
                image: "/lovart-assets/sys-pack-storyboard.jpg",
                prompt: "为悬疑短片建立一座临海小镇的废弃放映室场景资产：窄长空间、受潮木地板、旧式胶片机，海面晨光穿过破窗。请先给出平面动线、关键陈设与光色规则，再规划全景、反打和细节概念图，保证空间可连续拍摄。",
            },
            {
                title: "道具与服装资产",
                detail: "结构、材质与制作细节",
                image: "/lovart-assets/sys-creative-layers.jpg",
                prompt: "为近未来城市的机械修复师设计可复用的服装与道具资产：旧工装夹克、多功能工具护具、便携检测仪。请分别整理正背面结构、材质、磨损逻辑、尺寸关系与配色，服装和道具独立陈列，不出现人物或人台，并保持统一视觉风格。",
            },
        ],
    },
};

const permissions: Array<{ key: AgentPermissionMode; label: string }> = [
    { key: "request_approval", label: "询问" },
    { key: "auto", label: "自动执行" },
    { key: "read_only", label: "仅对话" },
];

type LocalReference = { id: string; file: File; kind: "image" | "video" | "audio"; previewUrl: string };
type SkillTrigger = { start: number; end: number; query: string };
type MediaKind = LocalReference["kind"];
const mediaTabs = [
    { key: "image", label: "图片", Icon: ImagePlus },
    { key: "video", label: "视频", Icon: Video },
    { key: "audio", label: "音频", Icon: AudioLines },
] as const;

function ParameterChoices({ label, value, options, onChange }: { label: string; value: string; options: Array<{ value: string; label: string }>; onChange: (value: string) => void }) {
    if (!options.length) return null;
    return (
        <div className="canvas-home-parameter-group" role="group" aria-label={label}>
            <span>{label}</span>
            <div>
                {options.map((option) => (
                    <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
                        {option.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

function skillTriggerAt(value: string, caret: number): SkillTrigger | null {
    const match = /(^|\s)[/、]([^\s/、]*)$/u.exec(value.slice(0, caret));
    return match ? { start: match.index + match[1].length, end: caret, query: match[2] } : null;
}

function referenceFileKind(file: File): LocalReference["kind"] | null {
    if (file.type.startsWith("image/") || (!file.type && /\.(png|jpe?g|webp|gif|avif)$/iu.test(file.name))) return "image";
    if (file.type.startsWith("video/") || (!file.type && /\.(mp4|mov|webm|m4v)$/iu.test(file.name))) return "video";
    if (file.type.startsWith("audio/") || (!file.type && /\.(mp3|wav|m4a|aac|ogg|flac)$/iu.test(file.name))) return "audio";
    return null;
}

function assetReferenceKey(payload: InsertAssetPayload) {
    return `${payload.kind}:${payload.assetId || ("officialAssetId" in payload && payload.officialAssetId) || ("url" in payload && payload.url) || ("dataUrl" in payload && payload.dataUrl) || ("content" in payload && payload.content) || payload.title}`;
}

export function CanvasHomeComposer({ disabled, onBlankCanvas, onLaunch }: { disabled: boolean; onBlankCanvas: () => void; onLaunch: (handoff: CanvasLaunchHandoff) => void }) {
    const { message } = App.useApp();
    const config = useEffectiveConfig();
    const userId = useUserStore((state) => state.user?.id);
    const canUseSkills = useSkillLibraryAccess();
    const [mode, setMode] = useState<CanvasLaunchMode>("creation");
    const [prompt, setPrompt] = useState("");
    const [permissionMode, setPermissionMode] = useState<AgentPermissionMode>("request_approval");
    const [selectedModel, setSelectedModel] = useState("");
    const [multimodalMode, setMultimodalMode] = useState<"auto" | "custom">("auto");
    const [creationModels, setCreationModels] = useState<Partial<Record<MediaKind, string>>>({});
    const [assetMediaKind, setAssetMediaKind] = useState<MediaKind>("image");
    const [assetModels, setAssetModels] = useState<Partial<Record<MediaKind, string>>>({});
    const [imageParameters, setImageParameters] = useState<Parameters<typeof normalizeImageValue>[1]>({});
    const [videoParameters, setVideoParameters] = useState<Parameters<typeof normalizeVideoValue>[1]>({});
    const [configOpen, setConfigOpen] = useState(false);
    const [parametersOpen, setParametersOpen] = useState(false);
    const [files, setFiles] = useState<LocalReference[]>([]);
    const [assetPayloads, setAssetPayloads] = useState<InsertAssetPayload[]>([]);
    const [assetPickerOpen, setAssetPickerOpen] = useState(false);
    const [dragging, setDragging] = useState(false);
    const [slash, setSlash] = useState<SkillTrigger | null>(null);
    const [slashIndex, setSlashIndex] = useState(0);
    const [optimizing, setOptimizing] = useState(false);
    const editorRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const composingRef = useRef(false);
    const launchingRef = useRef(false);
    const previewUrlsRef = useRef(new Set<string>());
    const optimizerAbortRef = useRef<AbortController | null>(null);
    const dragDepthRef = useRef(0);
    const skillMenuId = useId();
    const busy = disabled || optimizing;
    const currentMode = modes[mode];
    const textModels = useMemo(() => selectableModelsByCapability(config, "text"), [config]);
    const model = textModels.includes(selectedModel) ? selectedModel : "";
    const mediaOptions = useMemo(() => ({ image: selectableModelsByCapability(config, "image"), video: selectableModelsByCapability(config, "video"), audio: selectableModelsByCapability(config, "audio") }), [config]);
    const selectedAssetModels = Object.fromEntries(
        mediaTabs.map(({ key }) => {
            const preferred = assetModels[key] || config[`${key}Model`];
            return [key, mediaOptions[key].includes(preferred) ? preferred : mediaOptions[key][0] || ""];
        }),
    ) as Record<MediaKind, string>;
    const activeMediaModel = selectedAssetModels[assetMediaKind];
    const activeMediaLabel = mediaTabs.find((tab) => tab.key === assetMediaKind)!.label;
    const imageProfile = modelCapabilityConfigFor(config, selectedAssetModels.image).image;
    const videoProfile = modelCapabilityConfigFor(config, selectedAssetModels.video).video;
    const imageValues = imageProfile ? normalizeImageValue(imageProfile, imageParameters) : undefined;
    const videoValues = videoProfile ? normalizeVideoValue(videoProfile, videoParameters) : undefined;
    const patchImage = (next: Parameters<typeof normalizeImageValue>[1]) => setImageParameters({ ...imageValues, ...next });
    const patchVideo = (next: Parameters<typeof normalizeVideoValue>[1]) => setVideoParameters({ ...videoValues, ...next });
    const modelName = (value: string) => (resolveModelChannel(config, value).scope === "system" ? modelChannelLabel(config, value) : modelOptionName(value));
    const creationModel = (kind: MediaKind) => (mediaOptions[kind].includes(creationModels[kind] || "") ? creationModels[kind]! : "");
    const configurationCustom = Boolean(model || multimodalMode === "custom");
    const configurationSummary = [
        `Agent：${model ? modelName(model) : "自动"}`,
        ...mediaTabs.filter(({ key }) => key !== "audio" || mediaOptions.audio.length).map(({ key, label }) => `${label}：${multimodalMode === "custom" && creationModel(key) ? modelName(creationModel(key)) : "自动"}`),
    ].join("；");
    const imagePresets = imageProfile ? imageSizePresets(imageProfile) : [];
    const imageQualityTier = imagePresets.find((preset) => preset.tier === imageValues?.quality?.toLowerCase())?.tier;
    const imagePreset =
        imageProfile && imageValues
            ? imagePresets.find((preset) => {
                  if (imagePresetValue(imageProfile, preset) !== imageValues.size) return false;
                  if (imageProfile.size.parameter !== "aspect_ratio") return true;
                  if (imageProfile.resolution.supported) return !imageValues.imageResolution || preset.tier.toLowerCase() === imageValues.imageResolution.toLowerCase();
                  if (imageResolutionUsesQuality(imageProfile)) return imageQualityForTier(imageProfile, preset.tier) === imageValues.quality;
                  return !imageQualityTier || preset.tier === imageQualityTier;
              })
            : undefined;
    const imageSummary = imageValues
        ? [imageProfile?.resolution.supported ? imageValues.imageResolution?.toUpperCase() : imagePreset?.tier.toUpperCase(), imageValues.size === "auto" ? "自动比例" : imagePreset?.ratio || imageValues.size, `×${imageValues.count}`]
              .filter(Boolean)
              .join(" ")
        : "默认参数";
    const videoSummary = videoValues ? [videoValues.resolution, videoValues.ratio, videoProfile?.durationSupported === false ? undefined : `${videoValues.seconds}s`].filter(Boolean).join(" ") : "默认参数";
    const parameterSummary = assetMediaKind === "image" ? imageSummary : assetMediaKind === "video" ? videoSummary : "默认参数";
    const PermissionIcon = permissionMode === "request_approval" ? Hand : permissionMode === "auto" ? Zap : MessageSquare;
    const skillsQuery = useQuery({ queryKey: ["canvas-home-added-skills", userId], queryFn: listAddedSkills, enabled: canUseSkills && Boolean(slash), retry: false, staleTime: 60_000 });
    const skills = canUseSkills ? skillsQuery.data?.skills || [] : [];
    const skillCandidates = skills.filter((skill) => `${skill.skillName} ${skill.description || ""}`.toLocaleLowerCase().includes(slash?.query.toLocaleLowerCase() || ""));
    const activeSkillIndex = Math.min(slashIndex, Math.max(0, skillCandidates.length - 1));
    const optimizerInstallation = usePluginStore((state) => state.installations.find((item) => item.manifest.id === PROMPT_OPTIMIZER_PLUGIN_ID));
    const optimizerEnabled = usePluginStore((state) => state.pluginStates[PROMPT_OPTIMIZER_PLUGIN_ID]?.effectiveEnabled ?? Boolean(state.installations.find((item) => item.manifest.id === PROMPT_OPTIMIZER_PLUGIN_ID)?.enabled));
    const optimizer = useMemo(
        () => (optimizerEnabled && optimizerInstallation && promptOptimizerPlugin.createPromptOptimizer ? promptOptimizerPlugin.createPromptOptimizer(createPluginHostContext(promptOptimizerPlugin, optimizerInstallation, config)) : null),
        [config, optimizerEnabled, optimizerInstallation],
    );

    useEffect(
        () => () => {
            for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
            optimizerAbortRef.current?.abort();
        },
        [],
    );

    useEffect(() => {
        if (!slash || !skillCandidates.length) return;
        document.getElementById(`${skillMenuId}-${activeSkillIndex}`)?.scrollIntoView({ block: "nearest" });
    }, [activeSkillIndex, skillCandidates.length, skillMenuId, slash]);

    const focusPrompt = (value: string, caret = value.length) => {
        setPrompt(value);
        setSlash(null);
        window.requestAnimationFrame(() => {
            editorRef.current?.focus();
            editorRef.current?.setSelectionRange(caret, caret);
        });
    };

    const appendTranscription = (text: string) => {
        setPrompt((current) => `${current}${current && !/\s$/u.test(current) ? "\n" : ""}${text}`);
        setSlash(null);
        window.requestAnimationFrame(() => {
            const editor = editorRef.current;
            editor?.focus();
            editor?.setSelectionRange(editor.value.length, editor.value.length);
        });
    };

    const updateSlash = (value: string, caret: number) => {
        const next = skillTriggerAt(value, caret);
        if (next?.start === slash?.start && next?.end === slash?.end && next?.query === slash?.query) return;
        setSlash(next);
        setSlashIndex(0);
    };

    const pickSkill = (skill: Skill) => {
        if (!slash) return;
        const insertion = `@[skill:${skill.skillId}] `;
        focusPrompt(`${prompt.slice(0, slash.start)}${insertion}${prompt.slice(slash.end)}`, slash.start + insertion.length);
    };

    const addFiles = (incoming: File[]) => {
        if (busy) return;
        const added: LocalReference[] = [];
        const knownKeys = new Set(files.map((reference) => reference.id));
        const problems = new Set<string>();
        const maxMB = useUserStore.getState().runtimeLimits.resourceUploadMB || 50;
        for (const file of incoming) {
            const id = agentAttachmentFileKey(file);
            if (knownKeys.has(id)) continue;
            const kind = referenceFileKind(file);
            if (!kind) {
                problems.add("请添加图片、视频或音频文件");
                continue;
            }
            if (file.size > maxMB * 1024 * 1024) {
                problems.add(`单个参考文件不能超过 ${maxMB} MB`);
                continue;
            }
            if (files.length + assetPayloads.length + added.length >= AGENT_ATTACHMENT_MAX) {
                problems.add(`每次最多添加 ${AGENT_ATTACHMENT_MAX} 个参考`);
                break;
            }
            const previewUrl = kind === "image" ? URL.createObjectURL(file) : "";
            if (previewUrl) previewUrlsRef.current.add(previewUrl);
            knownKeys.add(id);
            added.push({ id, file, kind, previewUrl });
        }
        if (problems.size) void message.warning([...problems].join("；"));
        setFiles((current) => [...current, ...added]);
        editorRef.current?.focus();
    };

    const removeFile = (reference: LocalReference) => {
        if (reference.previewUrl) {
            URL.revokeObjectURL(reference.previewUrl);
            previewUrlsRef.current.delete(reference.previewUrl);
        }
        setFiles((current) => current.filter((item) => item.id !== reference.id));
    };

    const mediaChoice = (value: string, parameters?: Omit<AgentMediaChoice, "selection">): AgentMediaChoice | undefined => {
        if (!value || resolveModelChannel(config, value).scope !== "system") return undefined;
        try {
            return { selection: creationManagedModelSelection(config, value), selectionMode: "fixed", parameterMode: "auto", ...parameters };
        } catch {
            // Local channels do not have a server-side managed model identity.
            return undefined;
        }
    };

    const submit = () => {
        if (busy || launchingRef.current || (!prompt.trim() && !files.length && !assetPayloads.length)) return;
        if (mode === "asset" && !activeMediaModel) {
            void message.info(`请先在模型设置中配置可用的${activeMediaLabel}模型`);
            return;
        }
        if (prompt.length > AGENT_PROMPT_MAX_CHARS) {
            void message.warning(`请把创作描述缩短到 ${AGENT_PROMPT_MAX_CHARS.toLocaleString()} 字以内`);
            return;
        }
        launchingRef.current = true;
        try {
            const mediaSettings: AgentRunMediaSettings = {};
            const assetParameters =
                assetMediaKind === "image" && imageValues
                    ? { size: imageValues.size, imageResolution: imageValues.imageResolution, quality: imageValues.quality, count: Number(imageValues.count) }
                    : assetMediaKind === "video" && videoValues
                      ? { size: videoValues.ratio, quality: videoValues.resolution, ...(videoProfile?.durationSupported !== false ? { durationSeconds: Number(videoValues.seconds) } : {}) }
                      : undefined;
            if (mode === "asset") {
                if (assetMediaKind === "image" || assetMediaKind === "video") mediaSettings[assetMediaKind] = mediaChoice(activeMediaModel, { parameterMode: "manual", ...assetParameters });
                if (assetMediaKind !== "audio" && !mediaSettings[assetMediaKind]) void message.info("当前渠道无法供云端 Agent 直接调用，将自动选择可用模型；创作描述和参考会保留");
            } else if (multimodalMode === "custom") {
                mediaSettings.image = mediaChoice(creationModel("image"));
                mediaSettings.video = mediaChoice(creationModel("video"));
            }
            const settings = mediaSettings.image || mediaSettings.video ? mediaSettings : undefined;
            const assetOptions = mode === "asset" ? { assetMediaKind, assetModel: activeMediaModel, assetParameters, mediaSettings: settings } : {};
            let launchPrompt = buildCanvasLaunchPrompt(prompt, mode, assetOptions);
            if (mode === "creation" && multimodalMode === "custom" && creationModel("audio")) launchPrompt += `\n\n音频模型偏好：${modelName(creationModel("audio"))}。如当前工具不可用，请先说明。`;
            onLaunch({ mode, prompt: launchPrompt, displayPrompt: prompt.trim(), permissionMode, model, ...assetOptions, mediaSettings: settings, files: files.map((item) => item.file), assetPayloads });
        } catch (error) {
            launchingRef.current = false;
            void message.error(error instanceof Error ? error.message : "画布创建失败，请重试");
        }
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (composingRef.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (slash) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setSlashIndex((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + Math.max(1, skillCandidates.length)) % Math.max(1, skillCandidates.length));
                return;
            }
            if (event.key === "Enter") {
                event.preventDefault();
                if (skillCandidates[activeSkillIndex]) pickSkill(skillCandidates[activeSkillIndex]);
                return;
            }
            if (event.key === "Escape") {
                event.preventDefault();
                setSlash(null);
                return;
            }
        }
        if (event.key === "Tab" && !event.shiftKey && !prompt.trim()) {
            event.preventDefault();
            focusPrompt(currentMode.example);
        } else if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            submit();
        }
    };

    const optimize = async () => {
        if (!optimizer || busy) return;
        if (!prompt.trim()) {
            void message.info("先描述一点创作想法，再优化提示词");
            editorRef.current?.focus();
            return;
        }
        const controller = new AbortController();
        optimizerAbortRef.current = controller;
        setOptimizing(true);
        try {
            const result = await optimizer.optimize({ prompt: prompt.trim(), mode: "expand", generationMode: mode === "asset" && assetMediaKind === "image" ? "image" : "video", optimizerModel: model || undefined }, { signal: controller.signal });
            if (controller.signal.aborted) return;
            if (result.optimizedPrompt.trim()) focusPrompt(result.optimizedPrompt.trim());
            else void message.warning("没有收到优化后的提示词，请重试");
        } catch (error) {
            if (!controller.signal.aborted) void message.error(error instanceof Error ? error.message : "提示词优化失败，请重试");
        } finally {
            if (!controller.signal.aborted) setOptimizing(false);
        }
    };

    const renderModelRow = (label: string, capability: "text" | MediaKind, value: string, onChange: (value: string) => void) => (
        <div className="canvas-home-config-row" role="group" aria-label={`${label}${capability === "text" ? " " : ""}模型`}>
            <span>{label}</span>
            <div
                className="canvas-home-config-model-actions"
                onClick={() => {
                    if (capability !== "text") setMultimodalMode("custom");
                }}
            >
                <ModelPicker config={config} capability={capability} value={value} onChange={onChange} variant="creation" placeholder="自动" className="canvas-home-config-model" showSelectedPrice={false} showOptionPrices={false} />
                {value && (
                    <button
                        type="button"
                        className="canvas-home-model-reset"
                        aria-label={`${label} 使用自动模型`}
                        title="恢复自动选择"
                        onClick={(event) => {
                            event.stopPropagation();
                            onChange("");
                        }}
                    >
                        <X className="size-3" aria-hidden="true" />
                    </button>
                )}
            </div>
        </div>
    );
    const configuration = (
        <div className="canvas-home-config-content" aria-label="Agent 与多模态设置">
            {renderModelRow("Agent", "text", model, setSelectedModel)}
            <div className="canvas-home-config-divider" />
            <div className="canvas-home-config-heading">
                <span>多模态</span>
                <div className="canvas-home-config-segmented" role="group" aria-label="多模态模式">
                    <button
                        type="button"
                        aria-pressed={multimodalMode === "auto"}
                        onClick={() => {
                            setMultimodalMode("auto");
                            setCreationModels({});
                        }}
                    >
                        自动
                    </button>
                    <button type="button" aria-pressed={multimodalMode === "custom"} onClick={() => setMultimodalMode("custom")}>
                        自定义
                    </button>
                </div>
            </div>
            {mediaTabs
                .filter(({ key }) => key !== "audio" || mediaOptions.audio.length > 0)
                .map(({ key, label }) => (
                    <div key={key}>
                        {renderModelRow(label, key, multimodalMode === "custom" ? creationModel(key) : "", (value) => {
                            setMultimodalMode("custom");
                            setCreationModels((current) => ({ ...current, [key]: value }));
                        })}
                    </div>
                ))}
        </div>
    );
    const parameters = (
        <div className="canvas-home-config-content canvas-home-parameters-content" aria-label={`${activeMediaLabel}参数`}>
            <strong className="canvas-home-config-heading">{activeMediaLabel}参数</strong>
            {assetMediaKind === "image" && imageProfile && imageValues ? (
                <>
                    <ImageSizePicker
                        key={activeMediaModel}
                        profile={imageProfile}
                        size={imageValues.size}
                        quality={imageValues.quality}
                        imageResolution={imageValues.imageResolution}
                        declaredSizeOptions
                        onChange={(size, quality, imageResolution) => patchImage({ size, ...(quality !== undefined ? { quality } : {}), ...(imageResolution !== undefined ? { imageResolution } : {}) })}
                    />
                    {imageProfile.quality.supported && !imageResolutionUsesQuality(imageProfile) && (
                        <ParameterChoices label="图片质量" value={imageValues.quality} options={imageProfile.quality.values.map((value) => ({ value, label: value === "auto" ? "自动" : value }))} onChange={(quality) => patchImage({ quality })} />
                    )}
                    <ParameterChoices
                        label="生成张数"
                        value={imageValues.count}
                        options={[1, 2, 4].filter((count) => count <= imageProfile.maxOutputs).map((count) => ({ value: String(count), label: `×${count}` }))}
                        onChange={(count) => patchImage({ count })}
                    />
                </>
            ) : assetMediaKind === "video" && videoProfile && videoValues ? (
                <>
                    <ParameterChoices label="视频画质" value={videoValues.resolution} options={videoProfile.resolutions.map((value) => ({ value, label: value }))} onChange={(resolution) => patchVideo({ resolution })} />
                    <ParameterChoices label="视频比例" value={videoValues.ratio} options={videoProfile.ratios.map((value) => ({ value, label: value }))} onChange={(ratio) => patchVideo({ ratio })} />
                    {videoProfile.durationSupported !== false && (
                        <ParameterChoices
                            label="视频时长"
                            value={videoValues.seconds}
                            options={videoDurationOptions(videoProfile, videoValues.resolution).map((value) => ({ value: String(value), label: `${value}s` }))}
                            onChange={(seconds) => patchVideo({ seconds })}
                        />
                    )}
                </>
            ) : (
                <p className="canvas-home-parameter-note">默认参数 · 由当前模型处理音频格式与时长</p>
            )}
        </div>
    );

    return (
        <>
            <div className="canvas-home-mode-track" role="group" aria-label="创作模式">
                {(["creation", "asset"] as const).map((value) => {
                    const Icon = value === "creation" ? Clapperboard : Shapes;
                    return (
                        <button
                            key={value}
                            type="button"
                            className={`canvas-home-mode-button${mode === value ? " is-active" : ""}`}
                            aria-pressed={mode === value}
                            disabled={busy}
                            onClick={() => {
                                setMode(value);
                                setConfigOpen(false);
                                setParametersOpen(false);
                            }}
                        >
                            <Icon className="size-4" aria-hidden="true" />
                            <span>{modes[value].label}</span>
                        </button>
                    );
                })}
            </div>
            <div
                className={`miora-studio-composer canvas-home-composer${mode === "asset" ? ` is-asset-mode is-asset-${assetMediaKind}` : ""}${dragging ? " is-dragging" : ""}`}
                onDragEnter={(event) => {
                    if (!event.dataTransfer.types.includes("Files") || busy) return;
                    event.preventDefault();
                    dragDepthRef.current += 1;
                    setDragging(true);
                }}
                onDragOver={(event) => {
                    if (event.dataTransfer.types.includes("Files")) event.preventDefault();
                }}
                onDragLeave={(event) => {
                    event.preventDefault();
                    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
                    if (!dragDepthRef.current) setDragging(false);
                }}
                onDrop={(event) => {
                    if (!event.dataTransfer.types.includes("Files")) return;
                    event.preventDefault();
                    dragDepthRef.current = 0;
                    setDragging(false);
                    addFiles(Array.from(event.dataTransfer.files));
                }}
            >
                {mode === "asset" && (
                    <div className="canvas-home-asset-tabs" role="tablist" aria-label="资产类型">
                        {mediaTabs.map(({ key, label, Icon }) => (
                            <button
                                key={key}
                                type="button"
                                role="tab"
                                aria-selected={assetMediaKind === key}
                                className={`canvas-home-asset-tab${assetMediaKind === key ? " is-active" : ""}`}
                                disabled={busy}
                                onClick={() => {
                                    setAssetMediaKind(key);
                                    setParametersOpen(false);
                                }}
                            >
                                <Icon className="size-4" aria-hidden="true" />
                                <span>{label}</span>
                            </button>
                        ))}
                    </div>
                )}
                <div className="canvas-home-composer-main">
                    <button type="button" className="canvas-home-reference-upload" aria-label="上传参考图片、视频或音频" title="上传图片、视频或音频，也可以拖入或粘贴图片" disabled={busy} onClick={() => fileInputRef.current?.click()}>
                        <Plus className="size-6" aria-hidden="true" />
                    </button>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,video/*,audio/*"
                        multiple
                        hidden
                        aria-label="选择参考文件"
                        onChange={(event) => {
                            addFiles(Array.from(event.target.files || []));
                            event.target.value = "";
                        }}
                    />
                    <div className="canvas-home-editor-wrap">
                        <textarea
                            ref={editorRef}
                            className="miora-studio-composer-input canvas-home-editor"
                            aria-label={mode === "asset" ? "影视资产设定" : "影视创作灵感"}
                            aria-autocomplete="list"
                            aria-controls={slash ? skillMenuId : undefined}
                            aria-activedescendant={slash && skillCandidates.length ? `${skillMenuId}-${activeSkillIndex}` : undefined}
                            rows={3}
                            value={prompt}
                            disabled={busy}
                            placeholder={currentMode.placeholder}
                            onChange={(event) => {
                                setPrompt(event.target.value);
                                updateSlash(event.target.value, event.target.selectionStart);
                            }}
                            onSelect={(event) => {
                                if (!composingRef.current) updateSlash(event.currentTarget.value, event.currentTarget.selectionStart);
                            }}
                            onKeyDown={handleKeyDown}
                            onCompositionStart={() => {
                                composingRef.current = true;
                            }}
                            onCompositionEnd={(event) => {
                                composingRef.current = false;
                                updateSlash(event.currentTarget.value, event.currentTarget.selectionStart);
                            }}
                            onBlur={() => setSlash(null)}
                            onPaste={(event) => {
                                const images = Array.from(event.clipboardData.items)
                                    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
                                    .flatMap((item) => {
                                        const file = item.getAsFile();
                                        return file ? [file] : [];
                                    });
                                if (images.length) {
                                    event.preventDefault();
                                    addFiles(images);
                                }
                            }}
                        />
                        {!prompt && (
                            <div className="canvas-home-placeholder" aria-hidden="true">
                                <kbd>Tab</kbd>
                                <span>{currentMode.placeholder}</span>
                            </div>
                        )}
                        {slash && (
                            <div id={skillMenuId} className="canvas-home-skill-menu" role="listbox" aria-label="调用技能">
                                {!canUseSkills ? (
                                    <div role="status">当前工作区暂不可调用技能</div>
                                ) : skillsQuery.isPending ? (
                                    <div role="status">正在加载技能…</div>
                                ) : skillsQuery.isError ? (
                                    <div role="alert">{skillsQuery.error instanceof Error ? skillsQuery.error.message : "技能加载失败，请重试"}</div>
                                ) : !skillCandidates.length ? (
                                    <div role="status">{skills.length ? "没有找到匹配的技能" : "先到技能库添加技能，再使用 / 调用"}</div>
                                ) : (
                                    skillCandidates.map((skill, index) => (
                                        <button
                                            key={skill.skillId}
                                            id={`${skillMenuId}-${index}`}
                                            type="button"
                                            role="option"
                                            aria-selected={index === activeSkillIndex}
                                            className={`canvas-home-skill-option${index === activeSkillIndex ? " is-active" : ""}`}
                                            onMouseDown={(event) => event.preventDefault()}
                                            onMouseEnter={() => setSlashIndex(index)}
                                            onClick={() => pickSkill(skill)}
                                        >
                                            <Sparkles className="size-4" aria-hidden="true" />
                                            <span>
                                                <strong>{skill.skillName}</strong>
                                                <small>{skill.description}</small>
                                            </span>
                                        </button>
                                    ))
                                )}
                            </div>
                        )}
                    </div>
                </div>
                {(files.length > 0 || assetPayloads.length > 0) && (
                    <div className="canvas-home-attachments" role="list" aria-label="创作参考">
                        {files.map((reference) => (
                            <div key={reference.id} className="canvas-home-attachment" role="listitem">
                                {reference.previewUrl ? <img src={reference.previewUrl} alt="" /> : reference.kind === "video" ? <Film className="size-4" aria-hidden="true" /> : <Music2 className="size-4" aria-hidden="true" />}
                                <span className="canvas-home-attachment-name" title={reference.file.name}>
                                    {reference.file.name}
                                </span>
                                <button type="button" className="canvas-home-attachment-remove" aria-label={`移除参考 ${reference.file.name}`} disabled={busy} onClick={() => removeFile(reference)}>
                                    <X className="size-3" aria-hidden="true" />
                                </button>
                            </div>
                        ))}
                        {assetPayloads.map((payload, index) => (
                            <div key={assetReferenceKey(payload)} className="canvas-home-attachment" role="listitem">
                                {payload.kind === "image" ? (
                                    <img src={payload.dataUrl || payload.url} alt="" />
                                ) : payload.kind === "character" && payload.coverUrl ? (
                                    <img src={payload.coverUrl} alt="" />
                                ) : payload.kind === "video" ? (
                                    <Film className="size-4" aria-hidden="true" />
                                ) : payload.kind === "audio" ? (
                                    <Music2 className="size-4" aria-hidden="true" />
                                ) : (
                                    <FileText className="size-4" aria-hidden="true" />
                                )}
                                <span className="canvas-home-attachment-name" title={payload.title}>
                                    {payload.title}
                                </span>
                                <button type="button" className="canvas-home-attachment-remove" aria-label={`移除参考 ${payload.title}`} disabled={busy} onClick={() => setAssetPayloads((current) => current.filter((_, itemIndex) => itemIndex !== index))}>
                                    <X className="size-3" aria-hidden="true" />
                                </button>
                            </div>
                        ))}
                    </div>
                )}
                <div className="miora-studio-composer-bar">
                    <div className="miora-studio-composer-left">
                        {mode === "asset" ? (
                            <>
                                {activeMediaModel ? (
                                    <fieldset className="canvas-home-asset-model-control" disabled={busy}>
                                        <ModelPicker
                                            key={assetMediaKind}
                                            config={config}
                                            capability={assetMediaKind}
                                            value={activeMediaModel}
                                            onChange={(value) => setAssetModels((current) => ({ ...current, [assetMediaKind]: value }))}
                                            variant="creation"
                                            placeholder={`选择${activeMediaLabel}模型`}
                                            className="canvas-home-asset-model"
                                            showSelectedPrice={false}
                                            showOptionPrices={false}
                                        />
                                    </fieldset>
                                ) : (
                                    <span className="canvas-home-no-model" role="status">
                                        暂无可用{activeMediaLabel}模型
                                    </span>
                                )}
                                <Popover
                                    content={parameters}
                                    trigger="click"
                                    placement="bottomLeft"
                                    arrow={false}
                                    open={parametersOpen}
                                    onOpenChange={setParametersOpen}
                                    classNames={{ root: "canvas-home-config-popover", container: "canvas-home-config-surface" }}
                                >
                                    <button type="button" className="canvas-home-control canvas-home-asset-parameters" aria-label={`配置${activeMediaLabel}参数`} title={parameterSummary} disabled={busy || !activeMediaModel} aria-expanded={parametersOpen}>
                                        <SlidersHorizontal className="size-4" aria-hidden="true" />
                                        <span>{parameterSummary}</span>
                                    </button>
                                </Popover>
                            </>
                        ) : (
                            <>
                                <button type="button" className="canvas-home-control canvas-home-assets" disabled={busy} aria-label="从资产库选择参考" title="从资产库选择参考" onClick={() => setAssetPickerOpen(true)}>
                                    <FolderOpen className="size-4" aria-hidden="true" />
                                </button>
                                <Dropdown trigger={["click"]} menu={{ items: permissions, selectable: true, selectedKeys: [permissionMode], onClick: ({ key }) => setPermissionMode(key as AgentPermissionMode) }} disabled={busy}>
                                    <button type="button" className="canvas-home-control canvas-home-permission" aria-label={`执行权限：${permissions.find((item) => item.key === permissionMode)?.label}`} disabled={busy}>
                                        <PermissionIcon className="size-4" aria-hidden="true" />
                                        <span>{permissions.find((item) => item.key === permissionMode)?.label}</span>
                                        <ChevronDown className="size-3" aria-hidden="true" />
                                    </button>
                                </Dropdown>
                            </>
                        )}
                    </div>
                    <div className="miora-studio-composer-right">
                        {mode === "creation" && (
                            <Popover content={configuration} trigger="click" placement="bottomRight" arrow={false} open={configOpen} onOpenChange={setConfigOpen} classNames={{ root: "canvas-home-config-popover", container: "canvas-home-config-surface" }}>
                                <button type="button" className="canvas-home-control canvas-home-model" aria-label="Agent 与多模态配置" title={configurationSummary} disabled={busy} aria-expanded={configOpen}>
                                    <span>{configurationCustom ? "自定义" : "自动"}</span>
                                    <ChevronDown className="size-3" aria-hidden="true" />
                                </button>
                            </Popover>
                        )}
                        {optimizer && (
                            <button type="button" className="canvas-home-control canvas-home-optimize" aria-label={optimizing ? "正在优化提示词" : "优化提示词"} title="优化提示词" disabled={busy} onClick={() => void optimize()}>
                                {optimizing ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
                                <span>提示词优化</span>
                            </button>
                        )}
                        <VoiceRecordingButton className="canvas-home-control canvas-home-voice" disabled={busy} onTranscribed={appendTranscription} />
                        <button type="button" className="miora-studio-send" aria-label="发送并开始创作" title="发送并开始创作 · Enter 发送，Shift+Enter 换行" disabled={busy || (!prompt.trim() && !files.length && !assetPayloads.length)} onClick={submit}>
                            {disabled ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <ArrowUp className="size-5" aria-hidden="true" />}
                        </button>
                    </div>
                </div>
            </div>
            <div className="miora-studio-quick-row">
                <button type="button" className="miora-studio-quick-card" disabled={busy} onClick={onBlankCanvas}>
                    <span className="miora-studio-quick-thumb">
                        <img src="/lovart-assets/assets-bento-moodboard.webp" alt="" />
                    </span>
                    <span className="miora-studio-quick-copy">
                        <strong>空白画布</strong>
                        <span>自由组织图文视频</span>
                    </span>
                </button>
                {currentMode.starters.map((starter) => (
                    <button key={starter.title} type="button" className="miora-studio-quick-card" disabled={busy} onClick={() => focusPrompt(starter.prompt)}>
                        <span className="miora-studio-quick-thumb">
                            <img src={starter.image} alt="" />
                        </span>
                        <span className="miora-studio-quick-copy">
                            <strong>{starter.title}</strong>
                            <span>{starter.detail}</span>
                        </span>
                    </button>
                ))}
            </div>
            {assetPickerOpen && (
                <Suspense fallback={<span role="status">正在打开资产库…</span>}>
                    <AssetPickerModal
                        open
                        multiple
                        onClose={() => setAssetPickerOpen(false)}
                        onInsert={(payloads) => {
                            const existingKeys = new Set(assetPayloads.map(assetReferenceKey));
                            const added = payloads.filter((payload) => {
                                const key = assetReferenceKey(payload);
                                if (existingKeys.has(key)) return false;
                                existingKeys.add(key);
                                return true;
                            });
                            const available = Math.max(0, AGENT_ATTACHMENT_MAX - files.length - assetPayloads.length);
                            if (added.length > available) void message.warning(`每次最多添加 ${AGENT_ATTACHMENT_MAX} 个参考`);
                            setAssetPayloads((current) => [...current, ...added.slice(0, available)]);
                            setAssetPickerOpen(false);
                            editorRef.current?.focus();
                        }}
                    />
                </Suspense>
            )}
        </>
    );
}
