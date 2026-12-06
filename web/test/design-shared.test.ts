import { describe, expect, test, beforeEach } from "bun:test";
import { resolve } from "node:path";

import { defaultModelCapabilityConfig, VOLCENGINE_MEDIAKIT_ENHANCE_VIDEO_PROTOCOL } from "../src/lib/model-capabilities";

import { defaultConfig, type AiConfig, type ModelChannel } from "../src/stores/use-config-store";
import { designAgentModelSelection, designShellCanvasId } from "../src/lib/design/agent";
import { designModelOptionLabel, designVideoUpscaleModels, isDesignModelRecentlyFailing, pickDefaultDesignModel, resolveDesignCapabilities } from "../src/pages/design/shared/capabilities";
import { designCapabilityMessage } from "../src/pages/design/shared/capability-banner";
import { createDesignTaskCancellation, designGenerationConfig, designGenerationMetadata } from "../src/pages/design/shared/use-design-generation";
import { useDesignHandoffStore } from "../src/pages/design/shared/use-design-handoff-store";
import { buildXiaoyingMemoryPromptPrefix } from "../src/pages/art/art-xiaoying-memory-store";
import { stripInjectedMemoryPrefix } from "../src/pages/design/shared/design-xiaoying-thread";

function channel(id: string, model: string, capability: "text" | "image" | "video" | "audio", protocol?: string): ModelChannel {
    return {
        id,
        name: id,
        scope: "system",
        enabled: true,
        baseUrl: "https://managed.invalid",
        apiKey: "configured",
        apiFormat: "openai",
        interfaceType: protocol,
        models: [model],
        modelCosts: [{ model, capability, protocol, billingMode: "fixed_request", unitPriceMicrocredits: 0 }],
    };
}

function enhancementChannel(id: string): ModelChannel {
    const entry = channel(id, "enhance-video", "video", VOLCENGINE_MEDIAKIT_ENHANCE_VIDEO_PROTOCOL);
    entry.modelCosts![0]!.capabilityConfig = defaultModelCapabilityConfig(VOLCENGINE_MEDIAKIT_ENHANCE_VIDEO_PROTOCOL);
    return entry;
}

function configWith(...channels: ModelChannel[]): AiConfig {
    return { ...defaultConfig, channels, model: "", textModel: "", imageModel: "", videoModel: "", audioModel: "" };
}

describe("design shared adapters", () => {
    test("model labels preserve brand, submodel and duplicate model identities", () => {
        const entry = channel("image", "banana-pro", "image");
        entry.models = ["banana-pro", "banana-2", "sd2-c1", "sd2-c2"];
        entry.modelCosts = entry.models.map((model) => ({
            model,
            displayName: model.startsWith("sd2") ? "Seedance 2.0" : "Nano Banana",
            channelLabel: model.startsWith("sd2") ? "Seedance 2.0" : model === "banana-pro" ? "Nano Banana Pro" : "Nano Banana 2",
        }));
        const config = configWith(entry);
        expect(designModelOptionLabel(config, "image::banana-pro")).toBe("Nano Banana · Nano Banana Pro");
        expect(designModelOptionLabel(config, "image::banana-2")).toBe("Nano Banana · Nano Banana 2");
        expect(designModelOptionLabel(config, "image::sd2-c1")).toBe("Seedance 2.0 (sd2-c1)");
        expect(designModelOptionLabel(config, "image::sd2-c2")).toBe("Seedance 2.0 (sd2-c2)");
    });
    beforeEach(() => useDesignHandoffStore.getState().clear());

    test("shared generation hook manages concurrent lifecycle and backend cancellation", () => {
        const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/design-generation.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 30000 });
        const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
        expect(result.exitCode, output).toBe(0);
        expect(output).toContain("4 pass");
        expect(output).toContain("0 fail");
    }, 35000);

    test("creation-surface xiaoying hook sends a positive credit budget and preserves streamed text", () => {
        const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/design-xiaoying.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 30000 });
        const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
        expect(result.exitCode, output).toBe(0);
        expect(output).toContain("3 pass");
        expect(output).toContain("0 fail");
    }, 35000);

    test("derives the document shell canvas id without changing the document id", () => {
        expect(designShellCanvasId("  doc-42 ")).toBe("ds-doc-42");
    });

    test("keeps plugin metadata canonical while preserving tool and project fields", () => {
        expect(
            designGenerationMetadata("art", {
                metadata: { requestId: "r1", pluginId: "wrong" },
                toolId: "generate-image",
                projectId: "doc-1",
            }),
        ).toEqual({ requestId: "r1", pluginId: "design-studio", subModule: "art", toolId: "generate-image", projectId: "doc-1" });

        expect(
            designGenerationMetadata("art", {
                metadata: { requestId: "r2", pluginId: "design-studio" },
                toolId: "vectorize",
                projectId: "doc-1",
                standalone: true,
            }),
        ).toEqual({ requestId: "r2", subModule: "art", toolId: "vectorize", projectId: "doc-1" });
    });

    test("media studios keep the selected system model when global workflows are enabled", () => {
        const config = { ...configWith(channel("image", "image-model", "image")), taskWorkflowProvider: "runninghub" as const };
        for (const subModule of ["audio", "ecommerce", "enhance", "layers"] as const) {
            const request = designGenerationConfig(config, subModule, "image::image-model", "image", {
                taskWorkflowProvider: "runninghub",
                channels: [],
                count: 2,
            });
            expect(request.taskWorkflowProvider).toBe("model");
            expect(request.model).toBe("image::image-model");
            expect(request.imageModel).toBe("image::image-model");
            expect(request.channels).toBe(config.channels);
            expect(request.count).toBe(2);
        }
        expect(designGenerationConfig(config, "art", "image::image-model", "image").taskWorkflowProvider).toBe("runninghub");
    });

    test("latches task cancellation until the task id arrives", async () => {
        const cancelled: string[] = [];
        const cancellation = createDesignTaskCancellation(async (taskId) => {
            cancelled.push(taskId);
        });
        cancellation.cancel();
        expect(cancelled).toEqual([]);
        cancellation.observe({ id: "task-1" } as never);
        expect(await cancellation.settle()).toBe("");
        expect(cancelled).toEqual(["task-1"]);
    });

    test("reports a failed server cancellation rather than a false success", async () => {
        const cancellation = createDesignTaskCancellation(async () => {
            throw new Error("server unavailable");
        });
        cancellation.observe({ id: "task-2" } as never);
        cancellation.cancel();
        expect(await cancellation.settle()).toBe("task-2: server unavailable");
    });

    test("cancels each observed task only once when a batch is stopped", async () => {
        const cancelled: string[] = [];
        const cancellation = createDesignTaskCancellation(async (taskId) => {
            cancelled.push(taskId);
        });
        cancellation.observe({ id: "task-3" } as never);
        cancellation.observe({ id: "task-3" } as never);
        cancellation.observe({ id: "task-4" } as never);
        cancellation.cancel();
        expect(await cancellation.settle()).toBe("");
        expect(cancelled).toEqual(["task-3", "task-4"]);
    });

    test("only exposes configured models and specialist protocols", () => {
        const config = configWith(
            channel("text-channel", "text-model", "text"),
            channel("image-channel", "layer-model", "image", "image-tools-layer-decomposition"),
            channel("video-channel", "video-model", "video"),
            channel("audio-channel", "sts-model", "audio", "elevenlabs-sts"),
            channel("tts-channel", "tts-model", "audio", "doubao-streaming-tts"),
        );
        const capabilities = resolveDesignCapabilities(config, false);
        expect(capabilities.available.text).toBe(true);
        expect(capabilities.available.image).toBe(true);
        expect(capabilities.available.video).toBe(true);
        expect(capabilities.available.audio).toBe(true);
        expect(capabilities.available["image-tools-layer-decomposition"]).toBe(true);
        expect(capabilities.available["elevenlabs-sts"]).toBe(true);
        expect(capabilities.available["doubao-streaming-tts"]).toBe(true);
        expect(capabilities.models.image).toHaveLength(1);
        expect(capabilities.models.audio).toHaveLength(2);
    });

    test("reports an actionable message for an unavailable capability", () => {
        expect(designCapabilityMessage("video")).toContain("视频模型");
        expect(designCapabilityMessage("video")).toContain("管理员");
    });

    test("disabled and personal channels cannot supply design generation or specialist capabilities", () => {
        const disabled = { ...channel("disabled", "tts", "audio", "doubao-streaming-tts"), enabled: false };
        const personal = { ...channel("personal", "sts", "audio", "elevenlabs-sts"), scope: "user" as const };
        const disabledText = { ...channel("disabled-text", "text", "text"), enabled: false };
        const personalImage = { ...channel("personal-image", "image", "image"), scope: "user" as const };
        const capabilities = resolveDesignCapabilities(configWith(disabled, personal, disabledText, personalImage), false);
        expect(capabilities.models).toEqual({ text: [], image: [], video: [], audio: [] });
        expect(capabilities.available.audio).toBe(false);
        expect(capabilities.available["doubao-streaming-tts"]).toBe(false);
        expect(capabilities.available["elevenlabs-sts"]).toBe(false);
    });

    test("specialist voice capabilities require a configured audio operation", () => {
        const specialist = channel("voices", "voice-tools", "audio", "openai-audio");
        specialist.modelCosts![0]!.logicalCapabilitySpec = { capability: "audio", operations: ["voice_clone", "voice_design", "voice_localize"] } as never;
        const capabilities = resolveDesignCapabilities(configWith(specialist), false);
        for (const capability of ["voice-clone", "voice-design", "voice-localize"] as const) {
            expect(capabilities.available[capability]).toBe(true);
            expect(capabilities.specialistModels[capability]).toEqual(["voices::voice-tools"]);
        }
        expect(resolveDesignCapabilities(configWith(channel("tts", "tts", "audio", "openai-audio")), false).available["voice-clone"]).toBe(false);
    });

    test("does not confuse ordinary video generation with configured video enhancement", () => {
        const ordinary = channel("video", "generate-video", "video");
        expect(resolveDesignCapabilities(configWith(ordinary), false).available["video-upscale"]).toBe(false);
        const processing = enhancementChannel("processing");
        const config = configWith(ordinary, processing);
        const capabilities = resolveDesignCapabilities(config, false);
        expect(capabilities.models.video).toEqual(["video::generate-video"]);
        expect(designVideoUpscaleModels(config)).toEqual(["processing::enhance-video"]);
        expect(capabilities.specialistModels["video-upscale"]).toEqual(["processing::enhance-video"]);
        expect(capabilities.available["video-upscale"]).toBe(true);
        expect(designCapabilityMessage("video-upscale")).toContain("视频超分增强模型");
    });

    test("disabled and non-system processing channels cannot supply video enhancement", () => {
        const disabled = { ...enhancementChannel("disabled"), enabled: false };
        const custom = { ...disabled, id: "custom", enabled: true, scope: "user" } as ModelChannel;
        expect(designVideoUpscaleModels(configWith(disabled, custom))).toEqual([]);
    });

    test("handoff bus batches items and clears them after consumption", () => {
        const store = useDesignHandoffStore.getState();
        store.send("art", [{ kind: "image", id: "asset-1", storageKey: "resource:1" }], "chat");
        store.send({ target: "art", source: "layers", items: [{ kind: "layers", id: "layer-set", layers: [{ id: "l1", dataUrl: "data:image/png;base64,x" }] }] });
        const items = useDesignHandoffStore.getState().consume("art");
        expect(items.map((item) => item.id)).toEqual(["asset-1", "layer-set"]);
        expect(useDesignHandoffStore.getState().consume("art")).toEqual([]);
    });

    test("agent model selection resolves the managed channel and model key", () => {
        const config = configWith(channel("text-channel", "text-model", "text"));
        const selected = designAgentModelSelection(config, "text-channel::text-model");
        expect(selected).toMatchObject({ channelId: "text-channel", channelModelKey: "text-model" });
    });

    describe("isDesignModelRecentlyFailing", () => {
        test("returns false when availability data is absent or contains successes", () => {
            const entry = channel("image", "image-model", "image");
            const config = configWith(entry);
            expect(isDesignModelRecentlyFailing(config, "image::image-model")).toBe(false);
            entry.modelCosts[0]!.availability = { recentResults: [] } as never;
            expect(isDesignModelRecentlyFailing(config, "image::image-model")).toBe(false);
            entry.modelCosts[0]!.availability = { recentResults: [false, true, false] } as never;
            expect(isDesignModelRecentlyFailing(config, "image::image-model")).toBe(false);
            entry.modelCosts[0]!.availability = { recentResults: [true] } as never;
            expect(isDesignModelRecentlyFailing(config, "image::image-model")).toBe(false);
        });

        test("returns true only when every recent result is false", () => {
            const entry = channel("image", "image-model", "image");
            entry.modelCosts[0]!.availability = { recentResults: [false, false, false] } as never;
            const config = configWith(entry);
            expect(isDesignModelRecentlyFailing(config, "image::image-model")).toBe(true);
        });

        test("ignores personal channels even when results are all false", () => {
            const entry = { ...channel("personal", "image-model", "image"), scope: "user" as const };
            entry.modelCosts = [{ model: "image-model", capability: "image", billingMode: "fixed_request", unitPriceMicrocredits: 0, availability: { recentResults: [false, false] } }] as never;
            const config = configWith(entry);
            expect(isDesignModelRecentlyFailing(config, "personal::image-model")).toBe(false);
        });
    });

    describe("pickDefaultDesignModel", () => {
        const healthy = channel("c1", "healthy-model", "text");
        const failing = channel("c2", "failing-model", "text");
        failing.modelCosts[0]!.availability = { recentResults: [false, false] } as never;
        const config = configWith(healthy, failing);
        const models = ["c2::failing-model", "c1::healthy-model"];

        test("always honours an explicit in-list preference", () => {
            expect(pickDefaultDesignModel(config, models, "c2::failing-model", "c1::healthy-model")).toBe("c2::failing-model");
            expect(pickDefaultDesignModel(config, models, "c1::healthy-model", "c2::failing-model")).toBe("c1::healthy-model");
        });

        test("keeps a healthy configured model", () => {
            expect(pickDefaultDesignModel(config, models, undefined, "c1::healthy-model")).toBe("c1::healthy-model");
        });

        test("skips a recently failing configured model for the first healthy candidate", () => {
            expect(pickDefaultDesignModel(config, models, undefined, "c2::failing-model")).toBe("c1::healthy-model");
        });

        test("falls back to the configured model or first entry when everything is failing", () => {
            const bad = channel("c3", "bad-model", "text");
            bad.modelCosts[0]!.availability = { recentResults: [false] } as never;
            const allBadConfig = configWith(failing, bad);
            const allBadModels = ["c2::failing-model", "c3::bad-model"];
            expect(pickDefaultDesignModel(allBadConfig, allBadModels, undefined, "c3::bad-model")).toBe("c3::bad-model");
            expect(pickDefaultDesignModel(allBadConfig, allBadModels, undefined, "not-in-list")).toBe("c2::failing-model");
            expect(pickDefaultDesignModel(allBadConfig, allBadModels, undefined, undefined)).toBe("c2::failing-model");
            expect(pickDefaultDesignModel(allBadConfig, [], undefined, undefined)).toBe("");
        });

        test("ignores preferences that are not in the model list", () => {
            expect(pickDefaultDesignModel(config, models, "ghost::model", "c1::healthy-model")).toBe("c1::healthy-model");
            expect(pickDefaultDesignModel(config, models, "ghost::model", "c2::failing-model")).toBe("c1::healthy-model");
        });
    });

    describe("Xiaoying prompt context & retry stripping", () => {
        test("buildXiaoyingMemoryPromptPrefix skips empty brand kits & stripInjectedMemoryPrefix removes injected headers cleanly", () => {
            const emptyPrefix = buildXiaoyingMemoryPromptPrefix({
                profileNote: "",
                memories: [],
                brandKits: [{ id: "k1", name: "未命名", colors: [], headingFont: "", createdAt: "" }],
                capabilities: { designResearch: false, autoMemory: true, webSearch: true, canvasInspect: true },
            });
            expect(emptyPrefix).toBe("");

            const populatedPrefix = buildXiaoyingMemoryPromptPrefix({
                profileNote: "",
                memories: [],
                brandKits: [{ id: "k1", name: "FoxBrand", colors: ["#FF6600"], headingFont: "PingFang SC", createdAt: "" }],
                capabilities: { designResearch: true, autoMemory: true, webSearch: true, canvasInspect: true },
            });
            expect(populatedPrefix).toContain("【默认品牌套件《FoxBrand》】主色 #FF6600，标题字体 PingFang SC");
            expect(populatedPrefix).toContain("【主动设计调研已开启】");

            const polluted =
                "【默认品牌套件《未命名》】主色 ，标题字体 \n" +
                "【主动设计调研已开启】请先简要结合行业优秀构图、配色与字体层级给出依据，再输出可执行方案。\n\n" +
                "用这张做一张ip海报";
            expect(stripInjectedMemoryPrefix(polluted)).toBe("用这张做一张ip海报");
        });
    });
});
