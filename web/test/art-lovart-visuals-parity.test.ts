import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { CAMPAIGN_SPOTLIGHT_CARDS, CLIPPER_PROMO_URL, LOVART_SHOWCASE_ITEMS, LOVART_SKILLS_ITEMS, PROFILE_COVER_URL } from "../src/pages/art/art-lovart-visuals";

const PUBLIC_DIR = path.resolve(import.meta.dir, "../public");

function assertPublicAssetExists(urlPath: string) {
    expect(urlPath.startsWith("/lovart-assets/")).toBe(true);
    const full = path.join(PUBLIC_DIR, urlPath.replace(/^\//, ""));
    expect(fs.existsSync(full)).toBe(true);
    expect(fs.statSync(full).size).toBeGreaterThan(0);
}

describe("Creative Board 2.0 Showcase & Skill Visual Parity", () => {
    test("all local cover assets referenced by Lovart visuals exist on disk", () => {
        assertPublicAssetExists(PROFILE_COVER_URL);
        assertPublicAssetExists(CLIPPER_PROMO_URL);
        for (const card of CAMPAIGN_SPOTLIGHT_CARDS) {
            assertPublicAssetExists(card.coverUrl);
        }
        for (const skill of LOVART_SKILLS_ITEMS) {
            assertPublicAssetExists(skill.coverUrl);
        }
        for (const item of LOVART_SHOWCASE_ITEMS) {
            assertPublicAssetExists(item.coverUrl);
        }
    });

    test("LOVART_SHOWCASE_ITEMS has unique covers and accurate non-mismatched titles", () => {
        const covers = LOVART_SHOWCASE_ITEMS.map((it) => it.coverUrl);
        expect(new Set(covers).size).toBe(covers.length);

        const titles = LOVART_SHOWCASE_ITEMS.map((it) => it.title);
        expect(new Set(titles).size).toBe(titles.length);

        // Regression guards: never label standing-lamp / cosmetics / trench-coat promo images with unrelated topics
        const byCover = new Map(LOVART_SHOWCASE_ITEMS.map((it) => [it.coverUrl, it]));
        expect(byCover.get("/lovart-assets/showcase-editorial-2.webp")?.title).not.toContain("饮品");
        expect(byCover.get("/lovart-assets/showcase-editorial-4.webp")?.title).not.toContain("香氛");
        expect(byCover.get("/lovart-assets/showcase-editorial-7.webp")?.title).not.toContain("展览");
        expect(byCover.get("/lovart-assets/showcase-editorial-8.webp")?.title).not.toContain("九宫格");
        expect(byCover.get("/lovart-assets/showcase-editorial-9.webp")?.title).not.toContain("数字产品");

        expect(byCover.get("/lovart-assets/showcase-editorial-2.webp")?.title).toContain("灯具");
        expect(byCover.get("/lovart-assets/showcase-editorial-8.webp")?.title).toContain("美妆");
        expect(byCover.get("/lovart-assets/showcase-editorial-9.webp")?.title).toContain("彩妆");
    });
});
