import { test, expect } from "bun:test";
import { matchCommerceAdminModel } from "../src/pages/ecommerce/admin-models";
import { createModelChannel, type AiConfig } from "../src/stores/use-config-store";

const config = {
    channels: [
        createModelChannel({
            id: "CHANNEL_000031",
            scope: "system",
            models: ["trae-cn/deepseek-v4.1-flash", "other-text"],
            modelCosts: [
                {
                    model: "trae-cn/deepseek-v4.1-flash",
                    capability: "text",
                    billingMode: "fixed_request",
                    unitPriceMicrocredits: 0,
                    channelModelId: "MODEL_000544",
                    channelId: "CHANNEL_000031",
                    modelKey: "trae-cn/deepseek-v4.1-flash",
                    logicalModelId: "LOGICAL_000544",
                },
                { model: "other-text", capability: "text", billingMode: "fixed_request", unitPriceMicrocredits: 0, channelModelId: "MODEL_000545", channelId: "CHANNEL_000031", modelKey: "other-text", logicalModelId: "LOGICAL_000545" },
            ],
        }),
    ],
} as unknown as AiConfig;
const choices = ["CHANNEL_000031::trae-cn/deepseek-v4.1-flash", "CHANNEL_000031::other-text"];

test("按 channelModelId 匹配后台直连模型，即使 channelId/modelKey 已过期", () => {
    expect(matchCommerceAdminModel(config, choices, { channelModelId: "MODEL_000544", channelId: "CHANNEL_OLD", modelKey: "old-model" })).toBe(choices[0]);
});

test("缺少 channelModelId 时回退到 channelId + modelKey", () => {
    expect(matchCommerceAdminModel(config, choices, { channelId: "CHANNEL_000031", modelKey: "other-text" })).toBe(choices[1]);
});

test("最后回退到逻辑模型 ID", () => {
    expect(matchCommerceAdminModel(config, choices, { logicalModelId: "LOGICAL_000544" })).toBe(choices[0]);
});

test("后台模型不在目录中时不返回错误候选", () => {
    expect(matchCommerceAdminModel(config, choices, { channelModelId: "MODEL_MISSING", channelId: "CHANNEL_MISSING", modelKey: "missing-model" })).toBe("");
});
