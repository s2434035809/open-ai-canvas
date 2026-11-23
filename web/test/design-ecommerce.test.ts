import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ECOMMERCE_ARCHETYPES, ECOMMERCE_CATEGORIES, ECOMMERCE_SCENE_TOOLS, ECOMMERCE_TOOLS, ecommerceToolPath, resolveEcommerceRoute, searchEcommerceCatalog, type EcommerceTool } from "../src/pages/design/modules/ecommerce/catalog";
import {
    addEcommerceSlot,
    calculateEcommerceRoi,
    createEcommerceHandoff,
    createEcommerceSlots,
    ecommerceDocumentInput,
    ecommerceModelIdentity,
    parseEcommerceAgentSlots,
    readEcommerceBatch,
    removeEcommerceSlot,
    resizeEcommerceSlots,
    resolveEcommerceSlotSize,
    updateEcommerceSlot,
    type EcommerceBatch,
    type EcommerceOutput,
} from "../src/pages/design/modules/ecommerce/ecommerce-model";
import { ecommerceSliceRegions, ecommerceSourceImage, type EcommerceMedia } from "../src/pages/design/modules/ecommerce/ecommerce-media";
import { commerceModelById } from "../src/pages/ecommerce/model-catalog";
import { useDesignHandoffStore, type DesignHandoffTarget } from "../src/pages/design/shared/use-design-handoff-store";
import { EcommerceExamples } from "../src/pages/design/modules/ecommerce/ecommerce-examples";

const sourceCatalog = JSON.parse(readFileSync(new URL("../../docs/design-studio-mona-spec/data/ecommerce-20-categories-catalog.json", import.meta.url), "utf8")) as Record<string, string[]>;
const tool = (name: string, category = "product"): EcommerceTool => {
    const value = ECOMMERCE_TOOLS.find((entry) => entry.categorySlug === category && entry.name === name);
    if (!value) throw new Error(`测试目录缺少 ${category}/${name}`);
    return value;
};
const completed: EcommerceOutput = {
    id: "result-one",
    slotId: "main-slot",
    name: "商品主图.png",
    kind: "image",
    status: "completed",
    prompt: "自然侧光，保留商品标识",
    ratio: "1:1",
    resolution: "2K",
    storageKey: "resource:product-result",
    url: "blob:temporary-result",
    width: 2048,
    height: 2048,
    mimeType: "image/png",
    bytes: 4096,
    taskId: "real-task-id",
};

beforeEach(() => useDesignHandoffStore.getState().clear());

describe("完整电商场景目录", () => {
    test("20 大类逐项等于规范源数据，206 生产场景和 5 学习入口全部保留", () => {
        const sourceEntries = Object.entries(sourceCatalog);
        expect(sourceEntries).toHaveLength(20);
        expect(ECOMMERCE_CATEGORIES).toHaveLength(20);
        for (const [[heading, names], category] of sourceEntries.map((entry, index) => [entry, ECOMMERCE_CATEGORIES[index]] as const)) {
            expect(category.name).toBe(heading.replace(/\s+\d+$/, ""));
            expect(category.tools.map((entry) => entry.name)).toEqual(names);
            expect(category.tools).toHaveLength(Number(heading.match(/\d+$/)?.[0]));
            for (const entry of category.tools) {
                expect(entry.categorySlug).toBe(category.slug);
                expect(entry.categoryName).toBe(category.name);
            }
        }
        // The specification's 206 counts production scenes; its JSON additionally
        // contains five learning links. Neither set may be silently truncated.
        expect(ECOMMERCE_TOOLS).toHaveLength(211);
        expect(ECOMMERCE_SCENE_TOOLS).toHaveLength(206);
        expect(ECOMMERCE_TOOLS.filter((entry) => entry.isLearning)).toHaveLength(5);
        expect(ECOMMERCE_SCENE_TOOLS.every((entry) => !entry.isLearning)).toBe(true);
        expect(ECOMMERCE_CATEGORIES.find((entry) => entry.slug === "learning")?.tools.map((entry) => entry.name)).toEqual(sourceCatalog["学习中心 5"]);
    });

    test("重复显示名称保留独立 ID 与路由，不因去重丢掉场景", () => {
        expect(new Set(ECOMMERCE_TOOLS.map((entry) => entry.id)).size).toBe(211);
        expect(new Set(ECOMMERCE_TOOLS.map(ecommerceToolPath)).size).toBe(211);
        for (const [category, name] of [
            ["model", "万物上身"],
            ["image-tools", "AI 抠图"],
        ]) {
            const duplicates = ECOMMERCE_TOOLS.filter((entry) => entry.categorySlug === category && entry.name === name);
            expect(duplicates).toHaveLength(2);
            expect(duplicates[0].id).not.toBe(duplicates[1].id);
            expect(duplicates[0].slug).not.toBe(duplicates[1].slug);
        }
    });

    test("7 种可运行表单原型全部覆盖，系统视频目录的11类均走视频原型", () => {
        expect(ECOMMERCE_ARCHETYPES).toEqual(["multi-slot-image", "single-image-edit", "model-tryon", "ecommerce-video", "text-and-listing", "local-utility", "one-sentence-agent"]);
        expect(new Set(ECOMMERCE_SCENE_TOOLS.map((entry) => entry.archetype))).toEqual(new Set(ECOMMERCE_ARCHETYPES));
        expect(tool("商品套图").archetype).toBe("multi-slot-image");
        expect(tool("电商详情页").archetype).toBe("multi-slot-image");
        expect(tool("商品白底图", "image-tools").archetype).toBe("single-image-edit");
        expect(tool("万物上身", "model").archetype).toBe("model-tryon");
        expect(tool("跨境 Listing 生成", "listing").archetype).toBe("text-and-listing");
        expect(tool("ROI计算器", "commerce-tools").archetype).toBe("local-utility");
        expect(tool("一句话作图", "agent").archetype).toBe("one-sentence-agent");
        const videos = ECOMMERCE_CATEGORIES.find((entry) => entry.slug === "video")!.tools;
        expect(videos).toHaveLength(11);
        expect(videos.every((entry) => entry.archetype === "ecommerce-video")).toBe(true);
    });

    test("所有深层链接可往返，非法类目与工具明确返回未知", () => {
        expect(resolveEcommerceRoute()).toBe(ECOMMERCE_TOOLS[0]);
        for (const entry of ECOMMERCE_TOOLS) {
            expect(resolveEcommerceRoute(entry.categorySlug, entry.slug)).toBe(entry);
            expect(ecommerceToolPath(entry)).toBe(`/plugins/design/ecommerce/${entry.categorySlug}/${entry.slug}`);
        }
        expect(resolveEcommerceRoute("missing", "product-set")).toBeUndefined();
        expect(resolveEcommerceRoute("product", "missing")).toBeUndefined();
    });

    test("搜索支持类目、中文、多词与大小写，收藏筛选与搜索组合生效", () => {
        expect(searchEcommerceCatalog("  ").flatMap((category) => category.tools)).toHaveLength(211);
        const listing = searchEcommerceCatalog("listing").flatMap((category) => category.tools);
        expect(listing.length).toBeGreaterThan(0);
        expect(listing.map((entry) => entry.id)).toEqual(searchEcommerceCatalog("LISTING").flatMap((category) => category.tools.map((entry) => entry.id)));
        expect(searchEcommerceCatalog("跨境上架")[0].tools).toHaveLength(7);
        expect(searchEcommerceCatalog("图片工具 压缩").flatMap((category) => category.tools.map((entry) => entry.name))).toEqual(["图片压缩"]);
        const saved = tool("商品套图");
        expect(searchEcommerceCatalog("", [saved.id]).flatMap((category) => category.tools.map((entry) => entry.id))).toEqual([saved.id]);
        expect(searchEcommerceCatalog("视频", [saved.id])).toEqual([]);
        expect(searchEcommerceCatalog("完全没有这种工具")).toEqual([]);
    });
});

describe("电商示例按当前创作场景展示", () => {
    const renderExamples = (selected: EcommerceTool) => renderToStaticMarkup(createElement(EcommerceExamples, { tool: selected, busy: false, onUse() {} }));

    test("详情页与商品套图展示各自用途和引导", () => {
        const set = renderExamples(tool("商品套图"));
        const detail = renderExamples(tool("电商详情页"));
        for (const label of ["商品主图", "使用场景", "卖点版式", "细节特写"]) expect(set).toContain(`<strong>${label}</strong>`);
        for (const label of ["首屏主视觉", "核心卖点", "场景对比", "规格参数"]) expect(detail).toContain(`<strong>${label}</strong>`);
        expect(detail).toContain("按阅读顺序规划详情页");
        expect(detail).not.toContain("<strong>商品主图</strong>");
        for (const markup of [set, detail]) {
            expect(markup).toContain("原始参考 · 绘制样品");
            expect(markup).toContain("实际创作以任务返回为准");
            expect(markup.match(/<figcaption>/g)).toHaveLength(4);
        }
    });

    test("试穿、视频、上架文案和本地工具保留各自的操作方向", () => {
        for (const [selected, labels, description] of [
            [tool("万物上身", "model"), ["商品参考", "上身正面", "穿搭场景", "材质细节"], "选择模特或人物参考"],
            [tool("图生视频", "video"), ["开场展示", "使用镜头", "卖点镜头", "细节定格"], "系统视频模型"],
            [tool("跨境 Listing 生成", "listing"), ["商品信息", "标题方向", "卖点结构", "规格文案"], "目标市场与语言"],
            [tool("图片压缩", "image-tools"), ["原图检查", "处理范围", "尺寸与格式", "结果核对"], "当前浏览器中执行"],
        ] as const) {
            const markup = renderExamples(selected);
            for (const label of labels) expect(markup).toContain(`<strong>${label}</strong>`);
            expect(markup).toContain(description);
            expect(markup).toContain(selected.name);
        }
    });
});

describe("动态用途槽位和逐张尺寸", () => {
    test("商品套图默认4槽、详情页6槽，单图编辑保留1槽", () => {
        const set = createEcommerceSlots(tool("商品套图"));
        expect(set.map((slot) => slot.purpose)).toEqual(["商品主图", "卖点展示", "使用场景", "细节特写"]);
        expect(new Set(set.map((slot) => slot.id)).size).toBe(4);
        expect(createEcommerceSlots(tool("电商详情页"))).toHaveLength(6);
        expect(createEcommerceSlots(tool("商品白底图", "image-tools"))).toHaveLength(1);
        expect(createEcommerceSlots(tool("商品SKU图")).map((slot) => slot.purpose)).toEqual(["SKU 正面", "SKU 背面", "SKU 细节", "规格对比"]);
    });

    test("槽位增删改不可变，逐张覆盖不污染其他用途", () => {
        const original = createEcommerceSlots(tool("商品套图"));
        const added = addEcommerceSlot(original);
        expect(original).toHaveLength(4);
        expect(added).toHaveLength(5);
        const changed = updateEcommerceSlot(added, added[0].id, { purpose: "手机竖版首图", prompt: "保留包装文字", ratio: "3:4", resolution: "4K" });
        expect(changed[0]).toMatchObject({ id: original[0].id, purpose: "手机竖版首图", ratio: "3:4", resolution: "4K" });
        expect(changed[1]).toEqual(original[1]);
        expect(original[0].ratio).toBeUndefined();
        const removed = removeEcommerceSlot(changed, changed[0].id);
        expect(removed).toHaveLength(4);
        expect(removed.some((slot) => slot.id === changed[0].id)).toBe(false);
        expect(changed).toHaveLength(5);
    });

    test("生成张数扩缩使用真实槽位，保留前 N 项用途、提示词和逐张覆盖", () => {
        const selected = tool("商品套图");
        const original = createEcommerceSlots(selected);
        const edited = updateEcommerceSlot(original, original[0].id, { purpose: "竖版主视觉", prompt: "保留标签", ratio: "3:4", resolution: "4K" });
        const expanded = resizeEcommerceSlots(edited, 7, selected);
        expect(expanded).toHaveLength(7);
        for (const [index, slot] of edited.entries()) expect(expanded[index]).toBe(slot);
        expect(expanded.slice(4).map((slot) => slot.purpose)).toEqual(["用途 5", "用途 6", "用途 7"]);
        expect(new Set(expanded.map((slot) => slot.id)).size).toBe(7);
        const reduced = resizeEcommerceSlots(expanded, 2, selected);
        expect(reduced).toEqual(edited.slice(0, 2));
        expect(reduced[0]).toBe(edited[0]);
        expect(resolveEcommerceSlotSize(reduced[0], { ratio: "1:1", resolution: "2K" })).toEqual({ ratio: "3:4", resolution: "4K", width: 3072, height: 4096 });
        expect(original).toHaveLength(4);
        expect(original[0].ratio).toBeUndefined();
        expect(expanded).toHaveLength(7);
        const singleTool = tool("商品白底图", "image-tools");
        expect(resizeEcommerceSlots(createEcommerceSlots(singleTool), 3, singleTool).map((slot) => slot.purpose)).toEqual(["商品白底图", "商品白底图 2", "商品白底图 3"]);
        for (const count of [0, 21, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => resizeEcommerceSlots(edited, count, selected)).toThrow("1–20");
    });

    test("批量上限20槽，至少保留1槽", () => {
        let slots = createEcommerceSlots(tool("商品套图"));
        while (slots.length < 20) slots = addEcommerceSlot(slots);
        expect(() => addEcommerceSlot(slots)).toThrow("20");
        expect(() => removeEcommerceSlot([slots[0]], slots[0].id)).toThrow("至少保留");
    });

    test("逐张比例和分辨率独立覆盖全局值，尺寸按最长边计算", () => {
        const defaults = { ratio: "1:1", resolution: "2K" };
        expect(resolveEcommerceSlotSize({}, defaults)).toEqual({ ratio: "1:1", resolution: "2K", width: 2048, height: 2048 });
        expect(resolveEcommerceSlotSize({ ratio: "3:4", resolution: "4K" }, defaults)).toEqual({ ratio: "3:4", resolution: "4K", width: 3072, height: 4096 });
        expect(resolveEcommerceSlotSize({ ratio: "16:9" }, defaults)).toEqual({ ratio: "16:9", resolution: "2K", width: 2048, height: 1152 });
        expect(resolveEcommerceSlotSize({ resolution: "1K" }, defaults)).toEqual({ ratio: "1:1", resolution: "1K", width: 1024, height: 1024 });
        expect(defaults).toEqual({ ratio: "1:1", resolution: "2K" });
        for (const ratio of ["0:1", "-1:2", "NaN:3", "1", "1:2:3"]) expect(() => resolveEcommerceSlotSize({ ratio }, defaults)).toThrow("比例");
        expect(() => resolveEcommerceSlotSize({ resolution: "8K" }, defaults)).toThrow("分辨率");
    });

    test("小影方案按结构化结果创建独立槽位，拒绝空用途与提示词", () => {
        const planned = parseEcommerceAgentSlots('```json\n{"slots":[{"purpose":" 主图 ","prompt":" 保留瓶身细节 ","ratio":"1:1"},{"purpose":"细节","prompt":"展示纹理"}]}\n```');
        expect(planned).toHaveLength(2);
        expect(planned[0]).toMatchObject({ purpose: "主图", prompt: "保留瓶身细节", ratio: "1:1" });
        expect(planned[0].id).not.toBe(planned[1].id);
        expect(() => parseEcommerceAgentSlots("[]")).toThrow("1–20");
        expect(() => parseEcommerceAgentSlots('[{"purpose":" ","prompt":"商品"}]')).toThrow("缺少");
        expect(() => parseEcommerceAgentSlots('[{"purpose":"主图","prompt":""}]')).toThrow("缺少");
    });
});

describe("试衣模特身份", () => {
    test("真实模特目录的童男、童女和男女假人身份完整进入生成说明", () => {
        for (const [id, age, gender, kind] of [
            ["cn-girl", "儿童", "女性 / 女装", "真人商业模特"],
            ["us-boy", "儿童", "男性 / 男装", "真人商业模特"],
            ["mannequin-woman", "成年", "女性 / 女装", "服装陈列假人，不是真人"],
            ["mannequin-man", "成年", "男性 / 男装", "服装陈列假人，不是真人"],
            ["mannequin-girl", "儿童", "女性 / 女装", "服装陈列假人，不是真人"],
            ["mannequin-boy", "儿童", "男性 / 男装", "服装陈列假人，不是真人"],
        ]) {
            const profile = commerceModelById(id)!;
            expect(profile).toBeDefined();
            const prompt = ecommerceModelIdentity(profile);
            expect(prompt).toContain(`${profile.name}（${id}）`);
            expect(prompt).toContain(`年龄方向：${age}`);
            expect(prompt).toContain(`性别 / 服装方向：${gender}`);
            expect(prompt).toContain(`类型：${kind}`);
            expect(prompt).toContain(`地区方向：${profile.country}`);
            expect(prompt).toContain(profile.description);
        }
    });
});

describe("ROI 财务计算器", () => {
    test("净收入、平台费、总成本、利润、ROI、ROAS和保本值使用同一财务口径", () => {
        const value = calculateEcommerceRoi({ price: 100, unitCost: 30, platformFeePercent: 10, adSpend: 200, orders: 10, refundPercent: 10, otherCost: 50 });
        expect(value.grossRevenue).toBe(1000);
        expect(value.revenue).toBe(900);
        expect(value.platformFees).toBe(90);
        expect(value.productCost).toBe(300);
        expect(value.totalCost).toBe(640);
        expect(value.profit).toBe(260);
        expect(value.roi).toBeCloseTo(260 / 640);
        expect(value.roas).toBeCloseTo(900 / 200);
        expect(value.profitMargin).toBeCloseTo(260 / 900);
        expect(value.breakEvenOrders).toBe(5);
        expect(value.breakEvenRoas).toBeCloseTo(90 / 51);
    });

    test("亏损和无广告投入如实表达，不把除零结果显示为盈利", () => {
        const loss = calculateEcommerceRoi({ price: 20, unitCost: 30, platformFeePercent: 0, adSpend: 0, orders: 1 });
        expect(loss.profit).toBe(-10);
        expect(loss.roi).toBeCloseTo(-1 / 3);
        expect(loss.roas).toBeNull();
        expect(loss.breakEvenOrders).toBeNull();
        expect(loss.breakEvenRoas).toBeNull();
        const empty = calculateEcommerceRoi({ price: 100, unitCost: 0, platformFeePercent: 0, adSpend: 0, orders: 0 });
        expect(empty.profit).toBe(0);
        expect(empty.roi).toBeNull();
        expect(empty.roas).toBeNull();
        expect(empty.profitMargin).toBeNull();
    });

    test("退货率100%仍计入实际商品和投放成本；拒绝非法金额与费率", () => {
        const fullRefund = calculateEcommerceRoi({ price: 100, unitCost: 30, platformFeePercent: 10, adSpend: 100, orders: 2, refundPercent: 100 });
        expect(fullRefund.revenue).toBe(0);
        expect(fullRefund.platformFees).toBe(0);
        expect(fullRefund.profit).toBe(-160);
        const valid = { price: 100, unitCost: 30, platformFeePercent: 10, adSpend: 100, orders: 2 };
        for (const patch of [{ price: -1 }, { adSpend: Number.NaN }, { orders: Number.POSITIVE_INFINITY }, { platformFeePercent: 101 }, { refundPercent: 101 }, { otherCost: -2 }])
            expect(() => calculateEcommerceRoi({ ...valid, ...patch })).toThrow("有效");
    });
});

describe("浏览器本地图片计算", () => {
    test("奇数尺寸切图精确覆盖全部像素，无重叠、缝隙或多余像素", () => {
        const regions = ecommerceSliceRegions(7, 5, 2, 3);
        expect(regions).toEqual([
            { x: 0, y: 0, width: 2, height: 2 },
            { x: 2, y: 0, width: 2, height: 2 },
            { x: 4, y: 0, width: 3, height: 2 },
            { x: 0, y: 2, width: 2, height: 3 },
            { x: 2, y: 2, width: 2, height: 3 },
            { x: 4, y: 2, width: 3, height: 3 },
        ]);
        expect(regions.reduce((area, region) => area + region.width * region.height, 0)).toBe(35);
        expect(ecommerceSliceRegions(1, 1, 1, 1)).toEqual([{ x: 0, y: 0, width: 1, height: 1 }]);
    });

    test("切图限制实际像素和最大100片，避免生成零尺寸图块", () => {
        expect(ecommerceSliceRegions(100, 100, 10, 10)).toHaveLength(100);
        for (const values of [
            [10, 10, 0, 1],
            [10, 10, 1, 11],
            [100, 100, 11, 10],
            [10, 10, 1.5, 2],
        ])
            expect(() => ecommerceSliceRegions(...(values as [number, number, number, number]))).toThrow("切图");
    });
});

describe("电商结果交接与生成记录", () => {
    test("结果通过真实跨模块总线发送到画板、增强、分层和专业调色", () => {
        const targets: DesignHandoffTarget[] = ["art", "enhance", "layers", "suite/color"];
        for (const target of targets) {
            const item = createEcommerceHandoff(completed, target);
            useDesignHandoffStore.getState().send(target, [item], "ecommerce");
        }
        expect(useDesignHandoffStore.getState().consume("tv")).toEqual([]);
        for (const target of targets) {
            const received = useDesignHandoffStore.getState().consume(target);
            expect(received).toHaveLength(1);
            expect(received[0]).toMatchObject({
                kind: "image",
                name: "商品主图.png",
                storageKey: "resource:product-result",
                width: 2048,
                height: 2048,
                mimeType: "image/png",
                metadata: { subModule: "ecommerce", slotId: "main-slot", prompt: "自然侧光，保留商品标识" },
            });
            expect(useDesignHandoffStore.getState().consume(target)).toEqual([]);
        }
    });

    test("未完成或无真实资源的结果不可交接，视频不被当成图片发送", () => {
        expect(() => createEcommerceHandoff({ ...completed, status: "running" }, "art")).toThrow("先完成");
        expect(() => createEcommerceHandoff({ ...completed, storageKey: undefined, url: undefined }, "enhance")).toThrow("先完成");
        expect(() => createEcommerceHandoff({ ...completed, kind: "video" }, "layers")).toThrow("仅接收图片");
        expect(createEcommerceHandoff({ ...completed, kind: "video", mimeType: "video/mp4" }, "enhance").kind).toBe("video");
    });

    test("生成记录保存storageKey、槽位与真实任务，不持久化临时结果URL", () => {
        const batch: EcommerceBatch = {
            version: 1,
            toolId: tool("商品套图").id,
            instruction: "春季商品套图",
            product: { storageKey: "resource:product-source", name: "商品原图.png", width: 1200, height: 1200, mimeType: "image/png" },
            references: [{ storageKey: "resource:style-reference", name: "风格参考.png", width: 800, height: 600, mimeType: "image/png" }],
            model: "system::image-model",
            ratio: "1:1",
            resolution: "2K",
            slots: [{ id: "main-slot", purpose: "商品主图", prompt: completed.prompt }],
            outputs: [{ ...completed }],
            analysis: "保留已有商品事实",
            createdAt: "2026-11-20T10:00:00.000Z",
        };
        const saved = ecommerceDocumentInput("春季商品套图", batch);
        expect(saved.doc.metadata?.subModule).toBe("ecommerce");
        const json = JSON.stringify(saved);
        expect(json).toContain("resource:product-source");
        expect(json).toContain("resource:product-result");
        expect(json).toContain("real-task-id");
        expect(json).not.toContain("blob:temporary-result");
        expect(json).not.toContain("data:image");
        const restored = readEcommerceBatch(saved.doc);
        expect(restored.toolId).toBe(batch.toolId);
        expect(restored.slots).toEqual(batch.slots);
        expect(restored.outputs[0].storageKey).toBe(completed.storageKey);
        expect(restored.outputs[0].url).toBeUndefined();
        expect(batch.outputs[0].url).toBe("blob:temporary-result");
        saved.doc.metadata!.subModule = "audio";
        expect(() => readEcommerceBatch(saved.doc)).toThrow("不是有效");
    });

    test("每次结果保留独立原图快照，当前商品变更和持久化不串原图", () => {
        const media: EcommerceMedia = { id: "source-a", name: "原商品 A.png", type: "image/png", width: 1200, height: 900, dataUrl: "blob:original-a", blob: new Blob(["source-a"], { type: "image/png" }), storageKey: "resource:source-a" };
        const firstSource = ecommerceSourceImage(media);
        expect(firstSource).not.toBe(media);
        expect(firstSource.url).toBeUndefined();
        media.storageKey = "resource:source-b";
        media.name = "新商品 B.png";
        const secondSource = ecommerceSourceImage(media);
        expect(firstSource).toMatchObject({ id: "source-a", name: "原商品 A.png", storageKey: "resource:source-a" });
        expect(secondSource).toMatchObject({ name: "新商品 B.png", storageKey: "resource:source-b" });
        const batch: EcommerceBatch = {
            version: 1,
            toolId: tool("商品套图").id,
            instruction: "当前已经切换到商品 B",
            product: { storageKey: "resource:source-b", name: "新商品 B.png", width: 1200, height: 900, mimeType: "image/png" },
            model: "system::image-model",
            ratio: "1:1",
            resolution: "2K",
            slots: [{ id: completed.slotId, purpose: "商品主图", prompt: "" }],
            outputs: [
                { ...completed, sources: [{ ...firstSource, url: "blob:legacy-original-a" }] },
                { ...completed, id: "result-two", storageKey: "resource:result-b", sources: [secondSource] },
            ],
            createdAt: "2026-11-20T10:00:00.000Z",
        };
        const saved = ecommerceDocumentInput("包含两次真实原图的记录", batch);
        const restored = readEcommerceBatch(saved.doc);
        expect(restored.product?.storageKey).toBe("resource:source-b");
        expect(restored.outputs.map((output) => output.sources?.[0].storageKey)).toEqual(["resource:source-a", "resource:source-b"]);
        expect(restored.outputs[0].sources?.[0]).toMatchObject({ name: "原商品 A.png", width: 1200, height: 900, mimeType: "image/png" });
        expect(restored.outputs[0].sources?.[0].url).toBeUndefined();
        expect(JSON.stringify(saved)).not.toContain("blob:");
        expect(JSON.stringify(saved)).not.toContain("data:image");
        expect(batch.outputs[0].sources?.[0].url).toBe("blob:legacy-original-a");
        const temporarySource = ecommerceSourceImage({ ...media, storageKey: undefined, dataUrl: "blob:unsaved-source" });
        expect(temporarySource.url).toBe("blob:unsaved-source");
        expect(() => ecommerceDocumentInput("未上传原图不可保存", { ...batch, outputs: [{ ...completed, sources: [temporarySource] }] })).toThrow("结果原图尚未上传");
    });
});
