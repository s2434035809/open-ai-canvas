import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { buildNav, workspaceNavActiveId } from "../src/components/layout/workspace-sidebar-nav";
import { parseCloudAgentFormAnswer } from "../src/components/canvas/canvas-cloud-agent-chat-ui";
import { buildXiaoyingMemoryPromptPrefix, computeXiaoyingLevel, useArtXiaoyingStore } from "../src/pages/art/art-xiaoying-memory-store";
import { projectCreationAgentConversation } from "../src/pages/create/creation-agent-conversation";
import { LOVART_ASPECT_GRID, normalizeBackendAspect } from "../src/pages/design/modules/art/design-art-gen-popover";
import { ALL_IMAGE_TOOLS_META } from "../src/pages/design/modules/art/design-art-selection-bar";
import { extractActiveCreationAgentQuestion } from "../src/pages/design/shared/design-xiaoying-thread";
import { defaultFeatureAvailability } from "../src/stores/use-user-store";
import type { TFunction } from "i18next";

describe("Lovart 2.0 standalone Creative Board parity", () => {
    test("mounts Creative Board (/art) directly below Short Drama (/projects) in primary sidebar", () => {
        const navSource = readFileSync(resolve(import.meta.dir, "../src/components/layout/workspace-sidebar-nav.tsx"), "utf8");
        const projectsIdx = navSource.indexOf('toolItem("projects", "/projects"');
        const artIdx = navSource.indexOf('id: "art", title: t("nav.sidebar.art")');
        const ecommerceIdx = navSource.indexOf('id: "ecommerce"');
        expect(projectsIdx).toBeGreaterThan(-1);
        expect(artIdx).toBeGreaterThan(projectsIdx);
        expect(ecommerceIdx).toBeGreaterThan(artIdx);

        expect(workspaceNavActiveId("/art")).toBe("art");
        expect(workspaceNavActiveId("/art/schedules")).toBe("art");
        expect(workspaceNavActiveId("/art/xiaoying")).toBe("art");
        expect(workspaceNavActiveId("/art/canvas/doc-123")).toBe("art");
    });

    test("keeps the four Studio destinations and removes the standalone Design Studio entry", () => {
        const nav = buildNav({ ...defaultFeatureAvailability, shortDramaEnabled: true, ecommerceEnabled: true }, false, ((key: string) => key) as TFunction, false);
        const studio = nav.groups.find((group) => group.kind === "studio");
        const ids = nav.groups.flatMap((group) => group.items.map((item) => item.id));

        expect(studio?.items.map((item) => item.id)).toEqual(["canvas", "projects", "art", "ecommerce"]);
        expect(ids).not.toContain("design");
    });

    test("persists Xiaoying persona memories, design commissions, brand kits, and custom toolbar", () => {
        const s = useArtXiaoyingStore.getState();
        s.setProfileNote("偏爱瑞士网格与克制留白，讨厌高饱和廉价霓虹发光字");
        expect(useArtXiaoyingStore.getState().profileNote).toContain("瑞士网格");

        const com = s.addCommission({
            title: "每日视觉灵感雷达",
            prompt: "每日提炼 3 组前沿品牌配色方案",
            scheduleType: "daily",
            scheduleTime: "09:00",
            coverGradient: "radar",
        });
        expect(useArtXiaoyingStore.getState().commissions.some((c) => c.id === com.id)).toBe(true);

        const kit = s.addBrandKit({
            name: "NORVEN",
            tagline: "极简建筑美学",
            colors: ["#18181b", "#2563eb", "#f4f4f5"],
            headingFont: "PingFang SC",
            bodyFont: "PingFang SC",
        });
        expect(useArtXiaoyingStore.getState().brandKits.some((k) => k.id === kit.id)).toBe(true);

        const prefix = buildXiaoyingMemoryPromptPrefix(useArtXiaoyingStore.getState());
        expect(prefix).toContain("用户个人审美与避雷偏好");
        expect(prefix).toContain("NORVEN");

        expect(computeXiaoyingLevel(useArtXiaoyingStore.getState())).toBeGreaterThanOrEqual(1);

        s.togglePinnedToolbarTool("outpaint");
        expect(useArtXiaoyingStore.getState().pinnedToolbarTools).toContain("outpaint");
        s.togglePinnedToolbarTool("outpaint");
    });

    test("exposes Lovart 2.0 12-card aspect grid and all 15 in-place AI image editing tools", () => {
        expect(LOVART_ASPECT_GRID).toHaveLength(12);
        expect(normalizeBackendAspect("16:9(4k)")).toBe("16:9");
        expect(normalizeBackendAspect("9:16(2k)")).toBe("9:16");
        expect(normalizeBackendAspect("1:1(2k)")).toBe("1:1");
        expect(ALL_IMAGE_TOOLS_META).toHaveLength(15);
    });

    test("preserves built-in Yingce AgentQuestionBar form field types, defaults, and form_answer payloads", () => {
        const at = "2026-11-26T00:00:00Z";
        const conv = projectCreationAgentConversation({ id: "s1", surface: "creation", title: "Amazon产品列表图片", status: "active", revision: 1, createdAt: at, updatedAt: at }, [
            {
                id: "run-1",
                sessionId: "s1",
                surface: "creation",
                status: "completed",
                revision: 2,
                eventCount: 2,
                model: "claude-sonnet-4-5",
                userPrompt: "帮我做 6 张 Amazon 产品套图",
                createdAt: at,
                updatedAt: at,
                events: [
                    {
                        runId: "run-1",
                        eventId: "ev-1",
                        seq: 1,
                        type: "user_question",
                        createdAt: at,
                        payload: {
                            questionId: "q-amz",
                            kind: "form",
                            round: 1,
                            maxRounds: 2,
                            question: "这 6 张套图要基于真实商品外观来做",
                            fields: [
                                { id: "product_desc", title: "商品是什么（品类 + 主要用途）", type: "textarea", required: true, defaultValue: "便携咖啡机" },
                                { id: "upload_note", title: "商品图上传说明", type: "text", required: true, defaultValue: "正面白底实拍" },
                                {
                                    id: "site_lang",
                                    title: "投放站点与语言",
                                    type: "single_select",
                                    options: [
                                        { id: "us_en", label: "美国站 / 英文", recommended: true },
                                        { id: "eu_en", label: "欧洲站 / 英文" },
                                    ],
                                },
                            ],
                        },
                    },
                    { runId: "run-1", eventId: "ev-2", seq: 2, type: "run_status", createdAt: at, payload: { status: "completed" } },
                ],
            },
        ]);
        const activeQ = extractActiveCreationAgentQuestion(conv);
        expect(activeQ?.questionId).toBe("q-amz");
        expect(activeQ?.fields?.[0]).toMatchObject({ id: "product_desc", type: "textarea", defaultValue: "便携咖啡机", required: true });
        expect(activeQ?.fields?.[1]).toMatchObject({ id: "upload_note", type: "text", defaultValue: "正面白底实拍", required: true });
        expect(activeQ?.fields?.[2]?.options?.[0]).toMatchObject({ id: "us_en", label: "美国站 / 英文", recommended: true });

        const parsed = parseCloudAgentFormAnswer(
            JSON.stringify({
                type: "form_answer",
                questionId: "q-amz",
                answers: { product_desc: "便携咖啡机", site_lang: "us_en" },
                displayAnswers: { product_desc: "便携咖啡机", site_lang: "美国站 / 英文" },
                fieldTitles: { product_desc: "商品是什么", site_lang: "投放站点与语言" },
            }),
        );
        expect(parsed?.questionId).toBe("q-amz");
        expect(parsed?.displayAnswers?.site_lang).toBe("美国站 / 英文");
    });

    test("supports structured Brand Kit fields (logos/fonts/photos), web clipper items, and Agent interjection + tool step projection", () => {
        const s = useArtXiaoyingStore.getState();
        const kit = s.addBrandKit({
            name: "未命名",
            tagline: "",
            colors: [],
            headingFont: "",
            bodyFont: "",
            logos: [],
            fonts: [],
            photos: [],
        });
        s.updateBrandKit(kit.id, {
            name: "SOLSTICE",
            tagline: "极简东方杂志排版",
            colors: ["#111113", "#e9888b"],
            logos: ["data:image/png;base64,iVBORw0KGgo="],
            fonts: ["Songti SC", "Georgia"],
            photos: ["https://example.com/photo1.jpg"],
        });
        const updated = useArtXiaoyingStore.getState().brandKits.find((k) => k.id === kit.id);
        expect(updated?.name).toBe("SOLSTICE");
        expect(updated?.logos).toHaveLength(1);
        expect(updated?.fonts).toEqual(["Songti SC", "Georgia"]);
        expect(updated?.photos).toHaveLength(1);

        const clip = s.addClippedImage({ url: "https://example.com/hero.jpg", title: "网页主视觉", sourceUrl: "https://example.com" });
        expect(useArtXiaoyingStore.getState().clippedImages.some((c) => c.id === clip.id)).toBe(true);

        const at = "2026-11-26T08:00:00Z";
        const conv = projectCreationAgentConversation({ id: "s2", surface: "creation", title: "海报创作", status: "active", revision: 2, createdAt: at, updatedAt: at }, [
            {
                id: "run-live",
                sessionId: "s2",
                surface: "creation",
                status: "running",
                revision: 3,
                eventCount: 3,
                model: "claude-sonnet-4-5",
                userPrompt: "设计一张电影感海报",
                createdAt: at,
                updatedAt: at,
                events: [
                    { runId: "run-live", eventId: "e1", seq: 1, type: "tool_completed", createdAt: at, payload: { callId: "c1", toolName: "skill_read_file", summary: "已读取海报设计技能" } },
                    { runId: "run-live", eventId: "e2", seq: 2, type: "user_interjection_delivered", createdAt: at, payload: { messageId: "interject-1", text: "主标题改成日语竖排" } },
                    { runId: "run-live", eventId: "e3", seq: 3, type: "assistant_delta", createdAt: at, payload: { messageId: "cont-1", text: "收到你的插话，已调整为日语竖排主标题。" } },
                ],
            },
        ]);
        const primaryAssistant = conv.messages.find((m) => m.id === "run-live:assistant");
        expect(primaryAssistant?.agentToolSteps?.[0]?.toolName).toBe("skill_read_file");
        const interjectionMsg = conv.messages.find((m) => m.id === "interject-1");
        expect(interjectionMsg?.agentInterjection).toBe("delivered");
    });

    test("builds a complete Manifest V3 Chrome extension zip bundle and handles direct image URLs in clipWebpage", async () => {
        const { buildYingceClipperExtensionFiles } = await import("@/pages/art/art-clipper-extension");
        const { clipWebpage } = await import("@/services/api/design-integrations");

        const files = await buildYingceClipperExtensionFiles("http://localhost:13000");
        expect(files["yingce-clipper-extension/manifest.json"]).toBeDefined();
        expect(files["yingce-clipper-extension/background.js"]).toBeDefined();
        expect(files["yingce-clipper-extension/content.js"]).toBeDefined();
        expect(files["yingce-clipper-extension/popup.html"]).toBeDefined();
        expect(files["yingce-clipper-extension/popup.js"]).toBeDefined();

        const manifestText = new TextDecoder().decode(files["yingce-clipper-extension/manifest.json"]);
        const manifest = JSON.parse(manifestText);
        expect(manifest.manifest_version).toBe(3);
        expect(manifest.background?.service_worker).toBe("background.js");
        expect(manifest.permissions).toContain("contextMenus");
        expect(manifest.host_permissions).toContain("http://localhost:13000/*");
        expect(manifest.content_scripts?.[0]?.all_frames).toBe(true);

        const backgroundJsText = new TextDecoder().decode(files["yingce-clipper-extension/background.js"]);
        expect(backgroundJsText).toContain('"image", "link", "page", "frame"');
        expect(backgroundJsText).toContain("YINGCE_GET_CONTEXT_IMAGE");
        expect(backgroundJsText).toContain("YINGCE_CLIPPER_PUSH");

        const contentJsText = new TextDecoder().decode(files["yingce-clipper-extension/content.js"]);
        expect(contentJsText).toContain("elementsFromPoint");
        expect(contentJsText).toContain("YINGCE_CLIP_SEND");
        expect(contentJsText).toContain("YINGCE_CLIPPER_PUSH");
        expect(contentJsText).toContain("YINGCE_TOGGLE_PICKER");
        expect(contentJsText).toContain("YINGCE_CONTEXT_TARGET");
        expect(contentJsText).toContain("data-yingce-clipper");
        expect(contentJsText).toContain("isYingceHost");
        expect(contentJsText).toContain("isPointOccludedOrForm");

        const popupJsText = new TextDecoder().decode(files["yingce-clipper-extension/popup.js"]);
        expect(popupJsText).toContain("chrome.scripting.insertCSS");

        const direct = await clipWebpage("https://example.com/poster-demo.webp");
        expect(direct.images).toHaveLength(1);
        expect(direct.images[0]?.url).toBe("https://example.com/poster-demo.webp");

        const { createImageElement } = await import("@/lib/design/document");
        const inserted = createImageElement({ src: "https://example.com/tall-poster.jpg" });
        expect(inserted.fit).toBe("contain");
    });
});
