import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AudioSettingsPanel } from "../src/components/audio-settings-panel";
import { buildNodeConfig } from "../src/components/canvas/canvas-node-prompt-config";
import { canvasThemes } from "../src/lib/canvas-theme";
import { audioReferenceCapacity } from "../src/lib/model-selection";
import { canvasConnectionError } from "../src/lib/canvas/canvas-connection-policy";
import { buildGenerationConfig } from "../src/lib/canvas/canvas-project-generation";
import { canvasAudioSource, elevenLabsDefaultAudioFormat, elevenLabsDefaultAudioVoice } from "../src/lib/audio-generation";
import { prepareBackendGenerationTask, runBackendGenerationTask, type GenerationTaskDependencies } from "../src/services/api/generation-task";
import type { CreateTaskInput } from "../src/services/api/task-center";
import { createModelChannel, defaultConfig, encodeChannelModel, type AiConfig } from "../src/stores/use-config-store";
import { CanvasNodeType, type CanvasNodeData } from "../src/types/canvas";

function audioConfig(protocol: "elevenlabs-tts" | "elevenlabs-sts", audioMode: string): AiConfig {
    const modelKey = protocol === "elevenlabs-sts" ? "eleven_multilingual_sts_v2" : "eleven_multilingual_v2";
    const channel = createModelChannel({ id: "eleven", name: "ElevenLabs", baseUrl: "https://example.com", apiKey: "test-key", interfaceType: protocol, models: [modelKey] });
    channel.modelCosts = [{ model: modelKey, capability: "audio", protocol, billingMode: "fixed_request", unitPriceMicrocredits: 1 }];
    const model = encodeChannelModel(channel.id, modelKey);
    return { ...defaultConfig, channels: [channel], models: [model], audioModels: [model], model, audioModel: model, audioMode };
}
const sourceAudio = { id: "source-audio", name: "source.mp3", type: "audio/mpeg", storageKey: "resource:source-audio" };
const audioNode = (id: string, model?: string): CanvasNodeData => ({ id, type: CanvasNodeType.Audio, title: id, position: { x: 0, y: 0 }, width: 100, height: 100, metadata: { model } });

describe("ElevenLabs compatibility with upstream audio modes", () => {
    test("STS ignores a stale tts mode in both the node panel and generation config", () => {
        const config = audioConfig("elevenlabs-sts", "tts");
        const node = { ...audioNode("target", config.model), metadata: { model: config.model, audioMode: "tts" } };
        const panel = buildNodeConfig(config, node, "audio", { capability: "audio" });
        const generation = buildGenerationConfig(config, node, "audio");
        expect(panel.audioMode).toBe("unified_edit");
        expect(panel.audioVoice).toBe(elevenLabsDefaultAudioVoice);
        expect(panel.audioFormat).toBe(elevenLabsDefaultAudioFormat);
        expect(generation.audioMode).toBe("unified_edit");
        expect(audioReferenceCapacity(config, config.model)).toBe(1);
    });

    test("STS retains its required reference through preparation and execution with an empty prompt", async () => {
        const config = audioConfig("elevenlabs-sts", "tts");
        const options = { mode: "audio" as const, prompt: "", config, referenceAudios: [sourceAudio] };
        const prepared = await prepareBackendGenerationTask(options);
        expect(prepared.input).toMatchObject({ prompt: "", config: { audioMode: "unified_edit", audioVoice: elevenLabsDefaultAudioVoice, audioFormat: elevenLabsDefaultAudioFormat }, referenceAudios: [{ storageKey: "resource:source-audio" }] });
        let submitted: CreateTaskInput | undefined;
        const dependencies = {
            createId: () => "elevenlabs-sts-reference",
            submissionStore: {
                prepare: async () => {},
                submit: async (_operationId: string, _key: string, send: () => Promise<unknown>) => send(),
            },
            createTask: async (input: CreateTaskInput) => {
                submitted = input;
                throw new Error("captured submission");
            },
        } as unknown as GenerationTaskDependencies;
        await expect(runBackendGenerationTask(options, dependencies)).rejects.toThrow("captured submission");
        expect(submitted!.input).toMatchObject({ config: { audioMode: "unified_edit" }, referenceAudios: [{ storageKey: "resource:source-audio" }] });
    });

    test("STS rejects a missing reference before any task is submitted", async () => {
        await expect(prepareBackendGenerationTask({ mode: "audio", prompt: "", config: audioConfig("elevenlabs-sts", "tts") })).rejects.toThrow("全能配音需要连接参考音频");
    });

    test("TTS ignores a stale reference mode and does not send reference audio", async () => {
        const options = { mode: "audio" as const, prompt: "你好", config: audioConfig("elevenlabs-tts", "unified_edit") };
        const prepared = await prepareBackendGenerationTask(options);
        expect(prepared.input).toMatchObject({ config: { audioMode: "tts" }, referenceAudios: [] });
        const withReference = await prepareBackendGenerationTask({ ...options, referenceAudios: [sourceAudio] });
        expect(withReference.input).toMatchObject({ config: { audioMode: "tts" }, referenceAudios: [] });
    });

    test("STS panel preserves target voice and custom format controls with a reference", () => {
        const config = { ...audioConfig("elevenlabs-sts", "unified_edit"), audioVoice: "custom-voice", audioFormat: "pcm_16000" };
        const html = renderToStaticMarkup(<AudioSettingsPanel config={config} referenceAudioLabels={["音频1"]} theme={Object.values(canvasThemes)[0]} onConfigChange={() => {}} />);
        expect(html).toContain('aria-label="ElevenLabs 音色 ID"');
        expect(html).toContain('value="custom-voice"');
        expect(html).toContain('aria-label="ElevenLabs 输出格式"');
        expect(html).toContain("pcm_16000");
        expect(html).not.toContain('aria-label="音频生成模式"');
        expect(html).not.toContain('aria-label="自定义语速"');
        expect(canvasAudioSource(config, ["音频1"])).toEqual({ mode: "unified_edit", label: "换声目标：custom-voice" });
    });

    test("STS canvas permits one source audio and rejects a second", () => {
        const config = audioConfig("elevenlabs-sts", "auto");
        const nodes = [audioNode("source-1"), audioNode("source-2"), audioNode("target", config.model)];
        expect(canvasConnectionError(config, nodes, [], { fromNodeId: "source-1", toNodeId: "target" })).toBe("");
        expect(canvasConnectionError(config, nodes, [{ id: "existing", fromNodeId: "source-1", toNodeId: "target" }], { fromNodeId: "source-2", toNodeId: "target" })).toContain("最多连接 1 个参考音频");
    });
});
