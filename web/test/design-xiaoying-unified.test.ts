import { describe, expect, test } from "bun:test";
import { isDesignTextModelVisionCapable, pickDefaultDesignModel } from "../src/pages/design/shared/capabilities";
import { uploadDesignAgentImageUrl } from "../src/pages/design/shared/use-design-xiaoying";
import { enhanceTargetSize } from "../src/pages/design/modules/enhance/enhance-model";
import type { AiConfig } from "../src/stores/use-config-store";

const nonVision = "CH_SYS::deepseek-v4-pro";
const vision = "CH_SYS::deepseek-v4.1-flash-1017";

const config = {
    textModel: nonVision,
    imageModel: "",
    videoModel: "",
    audioModel: "",
    model: nonVision,
    channels: [
        {
            id: "CH_SYS",
            name: "System",
            scope: "system",
            enabled: true,
            interfaceType: "openai",
            models: ["deepseek-v4-pro", "deepseek-v4.1-flash-1017"],
            modelCosts: [
                {
                    model: "deepseek-v4-pro",
                    capability: "text",
                    capabilityConfig: { text: { references: { maxImages: 0, maxVideos: 0, maxAudios: 0 } } },
                },
                {
                    model: "deepseek-v4.1-flash-1017",
                    capability: "text",
                    capabilityConfig: { text: { references: { maxImages: 30, maxVideos: 1, maxAudios: 0 } } },
                },
            ],
        },
    ],
} as unknown as AiConfig;

describe("design xiaoying unified", () => {
    test("requireVision prefers vision-capable system model", () => {
        expect(isDesignTextModelVisionCapable(config, vision)).toBe(true);
        expect(isDesignTextModelVisionCapable(config, nonVision)).toBe(false);
        const picked = pickDefaultDesignModel(config, [nonVision, vision], nonVision, nonVision, { requireVision: true });
        expect(picked).toBe(vision);
    });

    test("uploadDesignAgentImageUrl recognizes existing resource URLs without fetching", async () => {
        const originalFetch = globalThis.fetch;
        let fetched = false;
        globalThis.fetch = (async () => {
            fetched = true;
            throw new Error("fetch should not be called");
        }) as unknown as typeof fetch;
        try {
            const a = await uploadDesignAgentImageUrl("resource:abc123", "参考A", "reference");
            expect(a).toEqual({ resourceId: "abc123", storageKey: "resource:abc123", kind: "image", role: "reference", name: "参考A" });
            const b = await uploadDesignAgentImageUrl("/api/resources/res_99/file", "画板图", "source");
            expect(b).toEqual({ resourceId: "res_99", storageKey: "resource:res_99", kind: "image", role: "source", name: "画板图" });
            expect(fetched).toBe(false);
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    test("enhanceTargetSize honors custom dimensions", () => {
        expect(enhanceTargetSize(512, 512, "2x", { width: 1600, height: 900 })).toEqual({ width: 1600, height: 900 });
        expect(enhanceTargetSize(512, 512, "2x")).toEqual({ width: 1024, height: 1024 });
    });
});
