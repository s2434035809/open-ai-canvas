import { describe, expect, test } from "bun:test";
import { resolveDesignSuiteRoute } from "../src/pages/design/modules/suite/suite-routes";
import { parseCraftCadData } from "../src/pages/design/modules/suite/craft/CraftCad";
import { parseCraftInDesignData } from "../src/pages/design/modules/suite/craft/CraftInDesign";
import { parseCraftAfterEffectsData } from "../src/pages/design/modules/suite/craft/CraftAfterEffects";
import { parseCraftFigmaData, parseCraftIllustratorData, parseCraftPhotoshopData } from "../src/pages/design/modules/suite/craft/CraftCanvasStudio";
import { parseCraftPremiereData } from "../src/pages/design/modules/suite/craft/CraftPremiere";
import { parseCraftAuditionData } from "../src/pages/design/modules/suite/craft/CraftAudition";
import { parseCraftProject, newCraftProject } from "../src/pages/design/modules/suite/craft/craft-storage";
import { SUITE_APPS, SUITE_WORKFLOWS } from "../src/pages/design/modules/suite/suite-catalog";

describe("design suite craft parity", () => {
  test("all MONA craft tools stay inline inside 创意套件 without jumping out", () => {
    for (const tool of [
      "craft-photoshop",
      "craft-figma",
      "craft-illustrator",
      "craft-premiere",
      "craft-lightroom",
      "craft-audition",
      "craft-cad",
      "craft-indesign",
      "craft-after-effects",
    ]) {
      const route = resolveDesignSuiteRoute(tool as never);
      expect(route.href).toBeUndefined();
      expect(route.tool).toBe(tool);
    }
  });

  test("new craft projects round-trip through parseCraftProject", () => {
    for (const tool of [
      "craft-cad",
      "craft-indesign",
      "craft-after-effects",
      "craft-photoshop",
      "craft-figma",
      "craft-illustrator",
      "craft-premiere",
      "craft-audition",
    ]) {
      const project = newCraftProject(tool as never);
      expect(parseCraftProject(project as never)).toBeTruthy();
    }
  });

  test("craft data parsers return non-empty defaults", () => {
    const cad = parseCraftCadData(null) as unknown as { entities: unknown[] };
    const indesign = parseCraftInDesignData(null) as unknown as { pages: unknown[] };
    const ae = parseCraftAfterEffectsData(null) as unknown as { layers: unknown[] };
    const ps = parseCraftPhotoshopData(null);
    const fi = parseCraftFigmaData(null);
    const ai = parseCraftIllustratorData(null);
    const pr = parseCraftPremiereData(null);
    const au = parseCraftAuditionData(null);
    expect(cad.entities.length).toBeGreaterThan(0);
    expect(indesign.pages.length).toBeGreaterThan(0);
    expect(ae.layers.length).toBeGreaterThan(0);
    expect(ps.layers.length).toBeGreaterThan(0);
    expect(fi.layers.length).toBeGreaterThan(0);
    expect(ai.layers.length).toBeGreaterThan(0);
    expect(pr.clips.length).toBeGreaterThan(0);
    expect(au.tracks.length).toBeGreaterThan(0);
  });

  test("suite apps include MONA showcase presets and workflows include ComfyUI templates", () => {
    const appIds = SUITE_APPS.map((a) => a.id);
    for (const id of [
      "video-motion-clone",
      "depth-ref-image",
      "portrait-live-clip",
      "portrait-style-transfer",
      "natural-face-swap",
    ]) {
      expect(appIds).toContain(id);
    }
    const ids = (SUITE_WORKFLOWS as unknown as Array<{ id: string }>).map((w) => w.id);
    for (const id of [
      "seedvr2-upscale",
      "qwen-photo-restore",
      "garment-sketch-render",
      "interior-sketch-render",
      "qwen-pose-transfer",
      "qwen-character-multiview",
    ]) {
      expect(ids).toContain(id);
    }
  });
});
