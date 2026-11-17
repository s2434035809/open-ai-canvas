import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VideoSettingsPanel } from "../src/components/video-settings-panel";
import { agentVideoSettingsForModel } from "../src/lib/canvas/agent-media-approval";
import { canvasThemes } from "../src/lib/canvas-theme";
import { preserveVideoSettings, videoSettingIssues } from "../src/lib/media-settings";
import { defaultModelCapabilityConfig, type VideoCapabilityConfig } from "../src/lib/model-capabilities";
import type { ModelProtocol } from "../src/lib/model-protocols";
import { createModelChannel, defaultConfig, encodeChannelModel } from "../src/stores/use-config-store";

function profile(): VideoCapabilityConfig {
    return {
        ...defaultModelCapabilityConfig("minimax-video").video!,
        duration: { selection: "range", min: 1, max: 15, step: 1, default: 5 },
        resolutions: ["768p", "1080p"],
        defaultResolution: "768p",
        durationByResolution: {
            "768p": { selection: "range", min: 2, max: 20, step: 2, default: 6 },
            "1080p": { selection: "enum", values: [5, 10], default: 10 },
        },
        generateAudio: { supported: true, default: false },
        watermark: { supported: false, default: false },
    };
}

function configFor(video: VideoCapabilityConfig, protocol: ModelProtocol = "minimax-video") {
    const channel = createModelChannel({
        id: "duration",
        scope: "system",
        interfaceType: protocol,
        models: ["video"],
        modelCosts: [{ model: "video", capability: "video", protocol, capabilityConfig: { version: 1, video }, unitPriceMicrocredits: 0 }],
    });
    const model = encodeChannelModel(channel.id, "video");
    return { ...defaultConfig, channels: [channel], model, videoModel: model, vquality: "768p", videoSeconds: "20" };
}

test("video settings select the duration rule after resolving the actual resolution", () => {
    const video = profile();
    expect(preserveVideoSettings(video, { seconds: "20", resolution: "768" })).toMatchObject({ seconds: "20", resolution: "768p" });
    expect(preserveVideoSettings(video, { seconds: "20", resolution: "1080" })).toMatchObject({ seconds: "10", resolution: "1080p" });
    expect(preserveVideoSettings(video, { seconds: "20", resolution: "unsupported" })).toMatchObject({ seconds: "20", resolution: "768p" });
    expect(preserveVideoSettings(video, { resolution: "1080p" }).seconds).toBe("10");
    expect(preserveVideoSettings(video, { resolution: "768p" }).seconds).toBe("6");
    expect(videoSettingIssues(video, { seconds: "20", resolution: "768p" })).toEqual([]);
});

test("malformed duration remains visible and validation explains the selected resolution", () => {
    const video = profile();
    expect(preserveVideoSettings(video, { seconds: "7.5", resolution: "1080p" }).seconds).toBe("7.5");
    expect(videoSettingIssues(video, { seconds: "7.5", resolution: "1080p" })[0]).toMatchObject({ field: "videoSeconds", value: "7.5", suggested: "10" });
    expect(videoSettingIssues(video, { seconds: "7.5", resolution: "1080p" })[0].message).toContain("5、10");
    expect(preserveVideoSettings(video, { seconds: "broken", resolution: "768p" }).seconds).toBe("broken");
    expect(videoSettingIssues(video, { seconds: "broken", resolution: "768p" })[0].message).toContain("2–20 秒（步长 2）");
});

test("an invalid per-resolution default is reported instead of inventing another value", () => {
    const video = profile();
    video.durationByResolution!["1080p"].default = 9;
    expect(preserveVideoSettings(video, { resolution: "1080p" }).seconds).toBe("9");
    expect(videoSettingIssues(video, { resolution: "1080p" })[0].field).toBe("videoSeconds");
    expect(videoSettingIssues({ ...video, durationSupported: false }, { seconds: "broken", resolution: "1080p" })).toEqual([]);
});

test("automatic resolution uses the protocol contract before selecting duration", () => {
    const video = profile();
    expect(preserveVideoSettings(video, { resolution: "auto" }, "openai-video")).toMatchObject({ resolution: "auto", seconds: "5" });
    expect(preserveVideoSettings(video, { resolution: "auto" }, "volcengine-ark-video")).toMatchObject({ resolution: "768p", seconds: "6" });
});

test("Agent video approval shares per-resolution adaptation and preserves strict values", () => {
    const config = configFor(profile());
    expect(agentVideoSettingsForModel(config, config.model, { quality: "1080", durationSeconds: 20, videoGenerateAudio: true, videoWatermark: true })).toMatchObject({
        quality: "1080p",
        durationSeconds: 10,
        videoGenerateAudio: true,
        videoWatermark: false,
    });
    expect(agentVideoSettingsForModel(config, config.model, { quality: "1080p", durationSeconds: 7.5 }).durationSeconds).toBe(7.5);
    expect(agentVideoSettingsForModel(config, config.model, { quality: "768p" }).durationSeconds).toBe(6);
});

test("Agent approval preserves automatic resolution and only retains Ark upload choice for Ark", () => {
    const ordinary = configFor(profile(), "newapi-channel-2");
    const ark = configFor(profile(), "volcengine-ark-video");
    const settings = { quality: "auto", videoArkPrivateAssetUpload: true };
    expect(agentVideoSettingsForModel(ordinary, ordinary.model, settings)).toMatchObject({ quality: "auto", durationSeconds: 5, videoGenerateAudio: false, videoWatermark: false, videoArkPrivateAssetUpload: undefined });
    expect(agentVideoSettingsForModel(ark, ark.model, settings)).toMatchObject({ quality: "768p", durationSeconds: 6, videoGenerateAudio: false, videoWatermark: false, videoArkPrivateAssetUpload: true });
});

test("the actual video panel renders the selected resolution range and step", () => {
    const html = renderToStaticMarkup(createElement(VideoSettingsPanel, { config: configFor(profile()), theme: canvasThemes.dark, onConfigChange: () => {} }));
    expect(html).toContain('max="20"');
    expect(html).toContain('step="2"');
    expect(html).not.toContain('max="15"');
});

test("JiMeng duration control uses its resolved default resolution rule", () => {
    const html = renderToStaticMarkup(createElement(VideoSettingsPanel, { config: configFor(profile(), "volcengine-jimeng-video"), theme: canvasThemes.dark, onConfigChange: () => {} }));
    expect(html).toContain('max="20"');
    expect(html).toContain('step="2"');
    expect(html).not.toContain('max="15"');
});

test("JiMeng duration control uses a selected resolution instead of the profile default", () => {
    const config = { ...configFor(profile(), "volcengine-jimeng-video"), vquality: "1080p", videoSeconds: "10" };
    const html = renderToStaticMarkup(createElement(VideoSettingsPanel, { config, theme: canvasThemes.dark, onConfigChange: () => {} }));
    expect(html).toContain(">10s<");
    expect(html).not.toContain('max="20"');
});
