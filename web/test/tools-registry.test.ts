import { describe, expect, test } from "bun:test";
import type { TFunction } from "i18next";

import { buildNav, workspaceNavActiveId } from "@/components/layout/workspace-sidebar-nav";
import { getToolById, TOOL_CATEGORIES, TOOL_REGISTRY } from "@/pages/tools/tool-registry";
import { clearToolImageHandoff, peekToolImageHandoff, stageToolImageHandoff } from "@/pages/tools/tool-handoff-store";
import { AI_TOOL_PRESETS } from "@/pages/tools/tools/ai-tool-presets";
import { defaultFeatureAvailability } from "@/stores/use-user-store";

describe("tools hub 82-tool registry", () => {
    test("matches exact 5-category 82-tool counts (25 + 4 + 10 + 26 + 17)", () => {
        expect(TOOL_REGISTRY.length).toBe(82);
        const byCat = Object.fromEntries(TOOL_CATEGORIES.map((c) => [c.id, TOOL_REGISTRY.filter((t) => t.category === c.id).length]));
        expect(byCat).toEqual({
            creation: 25,
            commerce: 4,
            space: 10,
            games: 26,
            patterns: 17,
        });
    });

    test("has unique ids and valid executable runtime for every tool", () => {
        const seen = new Set<string>();
        for (const tool of TOOL_REGISTRY) {
            expect(seen.has(tool.id)).toBe(false);
            seen.add(tool.id);
            expect(getToolById(tool.id)?.title).toBe(tool.title);
            if (tool.runtime === "ai") {
                expect(AI_TOOL_PRESETS[tool.id]).toBeDefined();
            } else if (tool.runtime === "pattern") {
                expect(tool.patternId).toBeDefined();
            } else {
                expect(tool.component).toBeDefined();
            }
        }
        expect(getToolById("non-existent-tool")).toBeUndefined();
    });

    test("stages and consumes cross-tool image handoffs strictly by target id", () => {
        const file = new File(["demo"], "ai-out.png", { type: "image/png" });
        stageToolImageHandoff("image-matte", file);
        expect(peekToolImageHandoff("image-upscale")).toBeNull();
        expect(peekToolImageHandoff("image-matte")?.name).toBe("ai-out.png");
        clearToolImageHandoff("image-matte");
        expect(peekToolImageHandoff("image-matte")).toBeNull();
    });

    test("consolidates tools, skills, plugins, and connectors under skills-hub navigation", () => {
        const nav = buildNav({ ...defaultFeatureAvailability, pluginCenterEnabled: true }, true, ((key: string) => key) as TFunction, true);
        const primaryIds = nav.groups[0]?.items.map((item) => item.id) ?? [];
        expect(primaryIds).toContain("skills-hub");
        expect(primaryIds).not.toContain("tools");
        expect(primaryIds).not.toContain("plugins");

        expect(workspaceNavActiveId("/tools")).toBe("skills-hub");
        expect(workspaceNavActiveId("/tools/image-upscale")).toBe("skills-hub");
        expect(workspaceNavActiveId("/skills")).toBe("skills-hub");
        expect(workspaceNavActiveId("/plugins")).toBe("skills-hub");
        expect(workspaceNavActiveId("/connectors")).toBe("skills-hub");
        expect(workspaceNavActiveId("/settings", "agent-memory")).toBe("skills-hub");
    });
});
