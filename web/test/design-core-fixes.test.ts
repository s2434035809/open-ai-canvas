import { expect, test } from "bun:test";
import { defaultConfig, type AiConfig } from "../src/stores/use-config-store";
import { defaultModelCapabilityConfig } from "../src/lib/model-capabilities";
import { enhanceImageConfig } from "../src/pages/design/modules/enhance/enhance-model";
import { defaultLayersPlan } from "../src/pages/design/modules/layers/layers-model";
import { artMediaGenerationIntent } from "../src/pages/design/modules/art/art-media-intent";
import { imageParameterRequest } from "../src/lib/image-parameters";

test("explicit assistant media commands dispatch image/video while analysis stays chat", () => {
    for (const prompt of ["帮我生成一张猫咪", "画一只猫", "生成海报图片"]) expect(artMediaGenerationIntent(prompt)).toBe("image");
    expect(artMediaGenerationIntent("生成一段视频")).toBe("video");
    for (const prompt of ["分析这张图片", "分析这张图片的画面", "这幅插画图片有哪些问题", "不要生成图片", "请调整标题布局", "如何生成图片"]) expect(artMediaGenerationIntent(prompt)).toBeNull();
});

test("fallback layer plans work without instructions and preserve explicit layer counts", () => {
    expect(defaultLayersPlan("auto", "").map((item) => [item.name, item.background])).toEqual([
        ["背景层", "opaque"],
        ["前景主体", "transparent"],
    ]);
    const plan = defaultLayersPlan("4", "人物和背景拆开");
    expect(plan).toHaveLength(4);
    expect(plan[0]!.prompt).toContain("补全完整背景");
    expect(plan.slice(1).every((item) => item.background === "transparent" && item.prompt.includes("互不重叠"))).toBe(true);
});

test("enhancement chooses supported pixels/ratios and preserves resolution casing", () => {
    const capability = defaultModelCapabilityConfig("openai-image", "gpt-image-2.5");
    capability.image!.size.values = ["1024x1024", "1536x1024", "1024x1536", "2048x3072", "auto"];
    capability.image!.resolution = { supported: true, values: ["1k", "2k", "4k"], default: "1k" };
    const config: AiConfig = {
        ...defaultConfig,
        channels: [{ id: "image", name: "图片", scope: "system", enabled: true, apiFormat: "openai", baseUrl: "", apiKey: "", models: ["gpt-image-2.5"], modelCosts: [{ model: "gpt-image-2.5", capabilityConfig: capability }] }],
    };
    expect(enhanceImageConfig(config, "image::gpt-image-2.5", { width: 1350, height: 1800 })).toMatchObject({ size: "1024x1536", imageResolution: "1k" });
    expect(enhanceImageConfig(config, "image::gpt-image-2.5", { width: 3072, height: 4096 })).toMatchObject({ size: "2048x3072", imageResolution: "4k" });
    capability.image!.size.values = ["1:1", "16:9", "9:16", "3:4"];
    capability.image!.resolution.values = ["1K", "2K", "4K"];
    expect(enhanceImageConfig(config, "image::gpt-image-2.5", { width: 1536, height: 2048 })).toMatchObject({ size: "3:4", imageResolution: "2K" });

    capability.image!.parameters = [
        { name: "size", label: "尺寸", type: "string", values: ["1:1", "3:4"], default: "1:1" },
        { name: "imageResolution", label: "分辨率", type: "string", values: ["1K", "2K", "4K"], default: "1K" },
        { name: "count", label: "数量", type: "integer", min: 1, max: 1, default: 1 },
    ];
    config.imageParameters = JSON.stringify({ size: "1350x1800", imageResolution: "unsupported", count: 8 });
    const selected = enhanceImageConfig(config, "image::gpt-image-2.5", { width: 3072, height: 4096 });
    expect(imageParameterRequest(capability.image!, { ...config, ...selected }, true)).toEqual({ size: "3:4", imageResolution: "4K", count: 1 });
});
