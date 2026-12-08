import { describe, expect, it } from "bun:test";
import { buildCanvasLaunchPrompt, consumeCanvasLaunchHandoff, deriveCanvasTitleFromPrompt, scheduleCanvasLaunchHandoff, setCanvasLaunchHandoff, type CanvasLaunchHandoff } from "@/lib/canvas/canvas-launch-handoff";
import type { AgentRunMediaSettings } from "@/services/api/agent";

function launchFixture(): CanvasLaunchHandoff {
    return {
        mode: "creation",
        prompt: "雨夜追逐",
        displayPrompt: "雨夜追逐",
        permissionMode: "request_approval",
        model: "",
        files: [new File(["image"], "reference.png", { type: "image/png" })],
        assetPayloads: [{ kind: "text", title: "场景", content: "天台" }],
    };
}

describe("Canvas launch handoff", () => {
    it("uses the user's words for the title, without skill mentions or extra whitespace", () => {
        expect(deriveCanvasTitleFromPrompt("  @[skill:cinematic-shot] 雨夜\n  天台追逐  ", "creation", 3)).toBe("雨夜 天台追逐");
        expect(deriveCanvasTitleFromPrompt("@[skill:character-sheet]\n", "asset", 4)).toBe("影视资产 4");
        expect(deriveCanvasTitleFromPrompt("  ", "creation", 5)).toBe("影视创作 5");
    });

    it("truncates long titles without splitting a Unicode character", () => {
        const title = deriveCanvasTitleFromPrompt("🎬".repeat(30), "creation", 1);
        expect(Array.from(title)).toHaveLength(24);
        expect(title).toBe(`${"🎬".repeat(23)}…`);
    });

    it("passes files, asset payloads and run settings in memory and consumes each canvas once", () => {
        const file = new File(["reference"], "reference.png", { type: "image/png" });
        const handoff: CanvasLaunchHandoff = {
            mode: "asset",
            prompt: buildCanvasLaunchPrompt("设计巡山人的服装", "asset"),
            displayPrompt: "设计巡山人的服装",
            permissionMode: "auto",
            model: "channel::text-model",
            files: [file],
            assetPayloads: [{ kind: "text", title: "背景设定", content: "高寒山区" }],
        };
        setCanvasLaunchHandoff("launch-main", handoff);
        setCanvasLaunchHandoff("launch-other", { ...handoff, mode: "creation" });
        expect(consumeCanvasLaunchHandoff("unknown-canvas")).toBeUndefined();
        const received = consumeCanvasLaunchHandoff("launch-main");
        expect(received).toBe(handoff);
        expect(received?.files[0]).toBe(file);
        expect(consumeCanvasLaunchHandoff("launch-main")).toBeUndefined();
        expect(consumeCanvasLaunchHandoff("launch-other")?.mode).toBe("creation");
    });

    it("retains the selected asset modality, model and manual image/video settings", () => {
        const mediaSettings: AgentRunMediaSettings = {
            image: { selection: { logicalModelId: "image-model" }, selectionMode: "fixed", parameterMode: "manual", size: "16:9", imageResolution: "2k", quality: "high", count: 2 },
            video: { selection: { channelId: "video-channel", channelModelKey: "video-model" }, selectionMode: "fixed", parameterMode: "manual", size: "1920x1080", quality: "1080P", durationSeconds: 5 },
        };
        const handoff: CanvasLaunchHandoff = {
            ...launchFixture(),
            mode: "asset",
            assetMediaKind: "video",
            assetModel: "video-channel::video-model",
            assetParameters: { size: "1920x1080", quality: "1080P", durationSeconds: 5 },
            mediaSettings,
        };
        setCanvasLaunchHandoff("media-launch", handoff);
        expect(consumeCanvasLaunchHandoff("media-launch")).toMatchObject({ assetMediaKind: "video", assetModel: "video-channel::video-model", assetParameters: { size: "1920x1080", quality: "1080P", durationSeconds: 5 }, mediaSettings: { image: { imageResolution: "2k", quality: "high" }, video: mediaSettings.video } });
        expect(consumeCanvasLaunchHandoff("media-launch")).toBeUndefined();
    });

    it("keeps creation requests intact and adds asset guidance only to the submitted prompt", () => {
        const request = "@[skill:character-sheet] 设计一位航海家";
        expect(buildCanvasLaunchPrompt(request, "creation")).toBe(request);
        const assetPrompt = buildCanvasLaunchPrompt(request, "asset");
        expect(assetPrompt).toContain("当前任务是影视资产设定");
        expect(assetPrompt).toContain("三视图");
        expect(assetPrompt).toEndWith(`用户需求：\n${request}`);
        expect(request).toBe("@[skill:character-sheet] 设计一位航海家");
    });

    it("binds image assets to the chosen model and all manual generation parameters", () => {
        const options: Pick<CanvasLaunchHandoff, "assetMediaKind" | "assetModel" | "mediaSettings"> = {
            assetMediaKind: "image",
            assetModel: "image-channel::image-model",
            mediaSettings: { image: { selection: { logicalModelId: "managed-image" }, selectionMode: "fixed", parameterMode: "manual", size: "3:2", imageResolution: "2k", quality: "high", count: 4 } },
        };
        const prompt = buildCanvasLaunchPrompt("设计雨夜小巷", "asset", options);
        expect(prompt).toContain("本次资产模态：图片（image）");
        expect(prompt).toContain("用户选择的图片模型：image-channel::image-model");
        expect(prompt).toContain("画面尺寸或比例 3:2；分辨率 2k；画质或档位 high；生成数量 4");
        expect(prompt).toContain("严格使用这些设置");
        expect(prompt).toEndWith("用户需求：\n设计雨夜小巷");
        expect(buildCanvasLaunchPrompt("设计雨夜小巷", "creation", options)).toBe("设计雨夜小巷");
    });

    it("uses video and audio instructions without imposing image-only asset views", () => {
        const videoPrompt = buildCanvasLaunchPrompt("雨夜追逐", "asset", {
            assetMediaKind: "video",
            assetModel: "video-channel::video-model",
            mediaSettings: { video: { selection: { channelId: "video-channel", channelModelKey: "video-model" }, selectionMode: "fixed", parameterMode: "manual", size: "16:9", quality: "720p", durationSeconds: 10 } },
        });
        expect(videoPrompt).toContain("本次资产模态：视频（video）");
        expect(videoPrompt).toContain("用户选择的视频模型：video-channel::video-model");
        expect(videoPrompt).toContain("画面尺寸或比例 16:9；画质或档位 720p；时长 10 秒");
        expect(videoPrompt).toContain("时间连续性");
        expect(videoPrompt).not.toContain("三视图");
        const audioPrompt = buildCanvasLaunchPrompt("", "asset", { assetMediaKind: "audio", assetModel: "audio-channel::audio-model" });
        expect(audioPrompt).toContain("本次资产模态：音频（audio）");
        expect(audioPrompt).toContain("用户选择的音频模型：audio-channel::audio-model");
        expect(audioPrompt).toContain("声音设计和使用场景");
        expect(audioPrompt).not.toContain("三视图");
        expect(audioPrompt).not.toContain("视觉方案");
    });

    it("retains explicit asset parameters even when the selected local model has no managed selection", () => {
        const localPrompt = buildCanvasLaunchPrompt("角色定妆照", "asset", { assetMediaKind: "image", assetModel: "local-channel::local-image", assetParameters: { size: "4:3", imageResolution: "4k", quality: "high", count: 2 } });
        expect(localPrompt).toContain("用户选择的图片模型：local-channel::local-image");
        expect(localPrompt).toContain("画面尺寸或比例 4:3；分辨率 4k；画质或档位 high；生成数量 2");
        const manualPrompt = buildCanvasLaunchPrompt("空镜头", "asset", {
            assetMediaKind: "video",
            assetParameters: { size: "9:16", quality: "1080p", durationSeconds: 5 },
            mediaSettings: { video: { selection: { logicalModelId: "video" }, selectionMode: "fixed", parameterMode: "manual", size: "16:9", quality: "720p", durationSeconds: 10 } },
        });
        expect(manualPrompt).toContain("画面尺寸或比例 9:16；画质或档位 1080p；时长 5 秒");
        expect(manualPrompt).not.toContain("时长 10 秒");
    });

    it("provides an actionable request for attachment-only launches in either mode", () => {
        expect(buildCanvasLaunchPrompt(" \n", "creation")).toContain("参考素材");
        expect(buildCanvasLaunchPrompt("", "asset")).toContain("基于参考素材梳理影视资产设定");
    });

    it("defers consumption past StrictMode cleanup and waits for both uploads and asset insertion exactly once", async () => {
        const handoff: CanvasLaunchHandoff = {
            ...launchFixture(),
            mode: "asset",
            assetMediaKind: "video",
            assetModel: "video-channel::video-model",
            prompt: buildCanvasLaunchPrompt("雨夜追逐", "asset", { assetMediaKind: "video", assetModel: "video-channel::video-model" }),
            mediaSettings: { video: { selection: { channelId: "video-channel", channelModelKey: "video-model" }, selectionMode: "fixed", parameterMode: "manual", size: "16:9", quality: "720p", durationSeconds: 5 } },
        };
        setCanvasLaunchHandoff("strict-launch", handoff);
        let finishUpload!: (id: string | null) => void;
        let finishAssets!: (ids: string[]) => void;
        let insertions = 0;
        let sent: { handoff: CanvasLaunchHandoff; ids: string[] } | undefined;
        const actions = {
            isCurrent: () => true,
            insertFiles: () => {
                insertions++;
                return {
                    nodeIds: ["upload-one"],
                    uploads: [
                        new Promise<string | null>((resolve) => {
                            finishUpload = resolve;
                        }),
                    ],
                };
            },
            insertAssets: () =>
                new Promise<string[]>((resolve) => {
                    finishAssets = resolve;
                }),
            onReady: (value: CanvasLaunchHandoff, ids: string[]) => {
                sent = { handoff: value, ids };
            },
            onFailure: () => {
                throw new Error("Unexpected launch failure");
            },
        };
        const firstSetup = scheduleCanvasLaunchHandoff("strict-launch", actions);
        firstSetup.cancel();
        const secondSetup = scheduleCanvasLaunchHandoff("strict-launch", actions);
        await firstSetup.completion;
        expect(insertions).toBe(1);
        await scheduleCanvasLaunchHandoff("strict-launch", actions).completion;
        expect(insertions).toBe(1);
        finishAssets(["asset-one", "asset-two"]);
        await Promise.resolve();
        expect(sent).toBeUndefined();
        finishUpload("upload-one");
        await secondSetup.completion;
        expect(sent).toEqual({ handoff, ids: ["upload-one", "asset-one", "asset-two"] });
        expect(consumeCanvasLaunchHandoff("strict-launch")).toBeUndefined();
    });

    it("does not submit an in-flight launch after its canvas unmounts or user scope changes", async () => {
        for (const cause of ["unmount", "scope-change"]) {
            const id = `cancel-${cause}`;
            setCanvasLaunchHandoff(id, { ...launchFixture(), assetPayloads: [] });
            let current = true;
            let finishUpload!: (id: string | null) => void;
            const effects: string[] = [];
            const launch = scheduleCanvasLaunchHandoff(id, {
                isCurrent: () => current,
                insertFiles: () => ({
                    nodeIds: ["old-canvas-node"],
                    uploads: [
                        new Promise<string | null>((resolve) => {
                            finishUpload = resolve;
                        }),
                    ],
                }),
                insertAssets: async () => [],
                onReady: () => {
                    effects.push("sent");
                },
                onFailure: () => {
                    effects.push("failed");
                },
            });
            await Promise.resolve();
            if (cause === "unmount") launch.cancel();
            else current = false;
            finishUpload("old-canvas-node");
            await launch.completion;
            expect(effects).toEqual([]);
        }
    });

    it("reports failed uploads with recoverable node IDs and never auto-submits a partial reference set", async () => {
        const handoff = launchFixture();
        setCanvasLaunchHandoff("upload-failed", handoff);
        let sent = false;
        let failure: { handoff: CanvasLaunchHandoff; ids: string[]; error: unknown } | undefined;
        await scheduleCanvasLaunchHandoff("upload-failed", {
            isCurrent: () => true,
            insertFiles: () => ({ nodeIds: ["failed-upload"], uploads: [Promise.resolve(null)] }),
            insertAssets: async () => ["ready-asset"],
            onReady: () => {
                sent = true;
            },
            onFailure: (value, ids, error) => {
                failure = { handoff: value, ids, error };
            },
        }).completion;
        expect(sent).toBe(false);
        expect(failure?.handoff).toBe(handoff);
        expect(failure?.ids).toEqual(["failed-upload", "ready-asset"]);
        expect(failure?.error).toBeInstanceOf(Error);
    });

    it("reports asset preparation and final readiness failures through the same visible recovery path", async () => {
        for (const failAt of ["assets", "readiness"]) {
            const id = `failure-${failAt}`;
            setCanvasLaunchHandoff(id, launchFixture());
            let errorMessage = "";
            await scheduleCanvasLaunchHandoff(id, {
                isCurrent: () => true,
                insertFiles: () => ({ nodeIds: ["reference"], uploads: [Promise.resolve("reference")] }),
                insertAssets: async () => {
                    if (failAt === "assets") throw new Error("素材不可用");
                    return ["asset"];
                },
                onReady: () => {
                    throw new Error("素材仍保存在本地");
                },
                onFailure: (_handoff, _ids, error) => {
                    errorMessage = (error as Error).message;
                },
            }).completion;
            expect(errorMessage).toBe(failAt === "assets" ? "素材不可用" : "素材仍保存在本地");
        }
    });
});
