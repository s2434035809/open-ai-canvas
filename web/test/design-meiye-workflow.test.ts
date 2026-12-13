import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MEIYE_CATEGORY, ECOMMERCE_STUDIO_TOOLS, ecommerceToolPath, resolveEcommerceRoute, searchEcommerceCatalog } from "../src/pages/design/modules/ecommerce/catalog";
import { TRYON_FUNCTIONS } from "../src/pages/ecommerce/tryon/tryon-kinds";
import { defaultMeiyeOptions, meiyeDraft, meiyeOutputCount, buildMeiyeOutputs, meiyeReferences, runMeiyeSchedule, type MeiyeInput } from "../src/pages/design/modules/ecommerce/meiye-workflow";
import { ecommerceDocumentInput, readEcommerceBatch, type EcommerceBatch, type EcommerceOutput } from "../src/pages/design/modules/ecommerce/ecommerce-model";
import type { EcommerceMedia } from "../src/pages/design/modules/ecommerce/ecommerce-media";
import { MeiyeGuidance } from "../src/pages/design/modules/ecommerce/meiye-controls";
import type { EcommerceWorkspace } from "../src/pages/design/modules/ecommerce/use-ecommerce-workspace";

const input = (slot: MeiyeInput["slot"], id: string): MeiyeInput => ({ slot, media: { id, name: `${id}.png`, storageKey: `resource:${id}`, type: "image/png", dataUrl: `data:image/png;base64,${id}`, width: 900, height: 1200, blob: new Blob() } });
const plan = (fn: Parameters<typeof meiyeDraft>[0], inputs: MeiyeInput[], patch = {}) => meiyeDraft(fn, { ...defaultMeiyeOptions(), ...patch }, inputs, "保留参考细节", "auto", "2K");

describe("MeiYe workflows in Studio", () => {
    test("13 source workflows have real, distinct routes and catalog search", () => {
        expect(MEIYE_CATEGORY.tools).toHaveLength(13);
        expect(new Set(ECOMMERCE_STUDIO_TOOLS.map(ecommerceToolPath)).size).toBe(224);
        for (const tool of MEIYE_CATEGORY.tools) expect(resolveEcommerceRoute("meiye", tool.slug)).toBe(tool);
        expect(searchEcommerceCatalog("精细化换装")[0]!.tools[0]!.meiyeFunction).toBe("fine-outfit");
    });

    test("each registered workflow builds an executable prompt from its required inputs", () => {
        for (const config of TRYON_FUNCTIONS) {
            const images = config.slots.filter((slot) => slot.min > 0).map((slot) => input(slot.key, `${config.id}-${slot.key}`));
            const draft = plan(config.id, images, { consent: true, poses: ["自然正面站立"] });
            const outputs = buildMeiyeOutputs(draft, images);
            expect(outputs).toHaveLength(1);
            expect(outputs[0]!.prompt).toContain("保留参考细节");
            expect(outputs[0]!.meiyeJob!.references).toEqual(outputs[0]!.sources!.map((image) => image.storageKey!));
            expect(outputs[0]!.ratio).toBe("900:1200");
        }
    });

    test("workflow guidance shows its own requirements instead of a generic product example", () => {
        const workspace = { workflowDraft: plan("fine-outfit", []), busy: false, setInstruction() {} } as unknown as EcommerceWorkspace;
        const markup = renderToStaticMarkup(createElement(MeiyeGuidance, { workspace }));
        expect(markup).toContain("精细化换装");
        expect(markup).toContain("锁定衣领、袖口、门襟、口袋、缝线和印花位置");
        expect(markup).not.toContain("润肤乳");
    });

    test("fine outfit keeps model first and exactly the chosen garment references", () => {
        const images = [input("garment", "garment-a"), input("model", "model"), input("garment", "garment-b"), input("garment", "garment-c")];
        const [output] = buildMeiyeOutputs(plan("fine-outfit", images), images);
        const references = meiyeReferences(
            output!,
            images.map((image) => image.media),
            [output!],
        );
        expect(references.map((image) => image.id)).toEqual(["model", "garment-a", "garment-b", "garment-c"]);
        expect(output!.prompt).toContain("【精细化换装】");
    });

    test("multi outfit distributes each garment and retains roles after durable save", () => {
        const images = [input("model", "model"), input("garment", "red"), input("garment", "blue")];
        const draft = plan("multi-outfit", images);
        draft.count = meiyeOutputCount(draft);
        const outputs = buildMeiyeOutputs(draft, images);
        expect(outputs.map((output) => output.meiyeJob!.references)).toEqual([
            ["resource:model", "resource:red"],
            ["resource:model", "resource:blue"],
        ]);
        const stored = images.map(({ media }) => ({ storageKey: media.storageKey!, name: media.name, width: media.width, height: media.height, mimeType: media.type }));
        const batch: EcommerceBatch = {
            version: 1,
            toolId: "meiye/multi-outfit",
            instruction: draft.notes,
            model: "model",
            ratio: "auto",
            resolution: "2K",
            slots: [],
            outputs,
            product: stored[0],
            references: stored.slice(1),
            meiye: { options: defaultMeiyeOptions(), slots: images.map((image) => image.slot) },
            createdAt: "2026-12-11T00:00:00Z",
        };
        const document = ecommerceDocumentInput("梅野批次", batch).doc;
        const restored = readEcommerceBatch(document);
        expect(restored.meiye!.slots).toEqual(["model", "garment", "garment"]);
        expect(JSON.stringify(document)).not.toContain("data:image");
        expect(restored.outputs[1]!.meiyeJob!.references).toEqual(["resource:model", "resource:blue"]);
    });

    test("unified casting waits for the lead and puts its result in the required position", async () => {
        const images = [input("garment", "garment")];
        const draft = plan("multi-model", images, { modelSource: "ai", casting: "unified", count: 3 });
        draft.ratio = "3:4";
        const outputs = buildMeiyeOutputs(draft, images);
        const order: string[] = [];
        await runMeiyeSchedule(
            outputs,
            async (output) => {
                if (output.meiyeJob?.anchor === "follow") expect(outputs[0]!.status).toBe("completed");
                order.push(output.meiyeJob?.anchor || "none");
                const index = outputs.findIndex((item) => item.id === output.id);
                outputs[index] = { ...output, status: "completed", storageKey: `resource:result-${output.id}` };
            },
            new AbortController().signal,
        );
        expect(order).toEqual(["lead", "follow", "follow"]);
        const refs = meiyeReferences(
            outputs[1]!,
            images.map((image) => image.media),
            outputs,
        );
        expect(refs[0]!.storageKey).toBe(outputs[0]!.storageKey);
        outputs[0]!.status = "error";
        expect(() =>
            meiyeReferences(
                outputs[1]!,
                images.map((image) => image.media),
                outputs,
            ),
        ).toThrow("首张");
    });

    test("face identity anchor follows the original target, retries require original resources", () => {
        const images = [input("model", "one"), input("model", "two")];
        const draft = plan("smart-face", images, { casting: "unified", count: 2 });
        const outputs = buildMeiyeOutputs(draft, images);
        outputs[0] = { ...outputs[0]!, status: "completed", storageKey: "resource:lead" };
        expect(
            meiyeReferences(
                outputs[1]!,
                images.map((image) => image.media),
                outputs,
            ).map((ref) => ref.storageKey),
        ).toEqual(["resource:two", "resource:lead"]);
        expect(() => meiyeReferences(outputs[1]!, [] as EcommerceMedia[], outputs)).toThrow("原始素材已更换");
    });

    test("cancel stops before submitting remaining work", async () => {
        const controller = new AbortController();
        const outputs = [
            { id: "lead", meiyeJob: { references: [], anchor: "lead" } },
            { id: "follow", meiyeJob: { references: [], anchor: "follow" } },
        ] as EcommerceOutput[];
        const called: string[] = [];
        await runMeiyeSchedule(
            outputs,
            async (output) => {
                called.push(output.id);
                controller.abort();
            },
            controller.signal,
        );
        expect(called).toEqual(["lead"]);
    });
});
