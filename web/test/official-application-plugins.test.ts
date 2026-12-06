import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { OFFICIAL_APPLICATION_PLUGIN_IDS, isOfficialApplicationPluginId } from "../src/lib/plugins/official-applications";
import { getRegisteredPlugin } from "../src/lib/plugins/plugin-registry";
import { ART_BOARD_ROOT_PATH, DESIGN_STUDIO_MODULES, DESIGN_STUDIO_PLUGIN_ID, DESIGN_STUDIO_ROOT_PATH, isArtBoardPath, isDesignStudioPath } from "../src/lib/plugins/design-studio-registry";
import "../src/lib/plugins/builtin";

describe("official application plugin classification", () => {
    test("classifies the remaining built-in application plugins", () => {
        expect(isOfficialApplicationPluginId("editor-shell")).toBe(false);
        expect(getRegisteredPlugin("editor-shell")).toBeUndefined();
        for (const id of OFFICIAL_APPLICATION_PLUGIN_IDS) expect(getRegisteredPlugin(id)?.manifest.apiVersion).toBe("yingce.plugin/v1");
        expect(isOfficialApplicationPluginId("ai-art-critique")).toBe(true);
        expect(isOfficialApplicationPluginId("prompt-optimizer")).toBe(true);
        expect(isOfficialApplicationPluginId("eagle-asset-connector")).toBe(true);
        expect(isOfficialApplicationPluginId("runninghub-workflow-provider")).toBe(true);
        expect(isOfficialApplicationPluginId("user-feedback")).toBe(true);
    });

    test("does not treat uploaded or unknown plugins as official applications", () => {
        expect(isOfficialApplicationPluginId("some-uploaded-plugin")).toBe(false);
        expect(isOfficialApplicationPluginId("")).toBe(false);
        expect(isOfficialApplicationPluginId("portfolio-studio")).toBe(false);
        expect(isOfficialApplicationPluginId("portrait-clearance")).toBe(false);
        expect(isOfficialApplicationPluginId("media-conversion")).toBe(false);
        expect(isOfficialApplicationPluginId("comfyui-workflow-provider")).toBe(false);
    });

    test("exposes a single de-duplicated id list", () => {
        const ids = [...OFFICIAL_APPLICATION_PLUGIN_IDS];
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toHaveLength(5);
        expect(ids).toContain("user-feedback");
    });

    test("discovers Design Studio from its installed package and removes the standalone creative applications", () => {
        expect(DESIGN_STUDIO_PLUGIN_ID).toBe("design-studio");
        for (const id of [DESIGN_STUDIO_PLUGIN_ID, "creative-art", "creative-chat", "creative-audio", "creative-commerce", "creative-upscale", "creative-tv", "creative-layers"]) {
            expect(getRegisteredPlugin(id)).toBeUndefined();
            expect(isOfficialApplicationPluginId(id)).toBe(false);
        }
    });

    test("maps seven modules under Design Studio host route and extracts Creative Board to standalone /art", () => {
        expect(DESIGN_STUDIO_ROOT_PATH).toBe("/plugins/design");
        expect(ART_BOARD_ROOT_PATH).toBe("/art");
        const modulePaths = Object.fromEntries(DESIGN_STUDIO_MODULES.map(({ id, path }) => [id, path]));
        expect(modulePaths).toEqual({
            chat: "/plugins/design/chat",
            audio: "/plugins/design/audio",
            ecommerce: "/plugins/design/ecommerce",
            enhance: "/plugins/design/enhance",
            tv: "/plugins/design/tv/drama",
            suite: "/plugins/design/suite/ai-apps",
            layers: "/plugins/design/layers",
        });
        expect(isDesignStudioPath(DESIGN_STUDIO_ROOT_PATH)).toBe(true);
        for (const path of Object.values(modulePaths)) expect(isDesignStudioPath(path)).toBe(true);
        expect(isArtBoardPath("/art")).toBe(true);
        expect(isArtBoardPath("/art/canvas/doc-1")).toBe(true);
        expect(isArtBoardPath("/art/schedules")).toBe(true);
        expect(isArtBoardPath("/artwork")).toBe(false);
        expect(isDesignStudioPath("/plugins/design-draft")).toBe(false);
        expect(isDesignStudioPath("/plugins/creative/art")).toBe(false);
    });

    test("both plugin pages consume the shared list instead of a local copy", () => {
        const adminPage = readFileSync(resolve(import.meta.dir, "../src/pages/admin/plugins/plugins-page.tsx"), "utf8");
        const userPage = readFileSync(resolve(import.meta.dir, "../src/pages/plugins/index.tsx"), "utf8");

        expect(adminPage).toContain("isOfficialApplicationPluginId");
        expect(userPage).toContain("isOfficialApplicationPluginId");

        // No page may reintroduce a hand-maintained id array.
        expect(adminPage).not.toContain("const officialApplicationIds = new Set([");
        expect(userPage).not.toContain("function isOfficialApplicationPlugin(pluginId: string) {");
    });
});
