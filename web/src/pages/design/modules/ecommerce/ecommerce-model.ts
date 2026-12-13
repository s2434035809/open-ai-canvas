import type { DesignDocument } from "@/lib/design/contracts";
import type { DesignHandoffItem, DesignHandoffTarget } from "@/pages/design/shared/use-design-handoff-store";
import type { SaveDesignDocumentInput } from "@/services/api/design";
import type { CommerceModelProfile } from "@/pages/ecommerce/model-catalog";
import type { EcommerceTool } from "./catalog";
import type { EcommerceLocalOptions } from "./ecommerce-media";
import type { MeiyeStoredDraft } from "./meiye-workflow";

export type EcommerceSlot = { id: string; purpose: string; prompt: string; ratio?: string; resolution?: string };
export type EcommerceSourceImage = { id: string; storageKey?: string; url?: string; name: string; width: number; height: number; mimeType: string };
export type EcommerceOutput = {
    id: string;
    slotId: string;
    name: string;
    kind: "image" | "video";
    status: "queued" | "running" | "completed" | "error" | "cancelled";
    prompt: string;
    ratio: string;
    resolution: string;
    storageKey?: string;
    url?: string;
    width?: number;
    height?: number;
    mimeType?: string;
    bytes?: number;
    error?: string;
    taskId?: string;
    assetId?: string;
    sources?: EcommerceSourceImage[];
    meiyeJob?: { references: string[]; anchor?: "lead" | "follow"; anchorAt?: "first" | "last" };
};
export type EcommerceStoredInput = { storageKey: string; name: string; width: number; height: number; mimeType: string };
export type EcommerceBatch = {
    version: 1;
    toolId: string;
    instruction: string;
    product?: EcommerceStoredInput;
    references?: EcommerceStoredInput[];
    model: string;
    ratio: string;
    resolution: string;
    slots: EcommerceSlot[];
    outputs: EcommerceOutput[];
    analysis?: string;
    meiye?: MeiyeStoredDraft;
    settings?: { outputLanguage: string; background: string; quality: string; modelPreset: string; pose: string; videoSeconds: string; localOptions?: EcommerceLocalOptions };
    sourceVideo?: { storageKey: string; name: string; mimeType: string; bytes?: number };
    createdAt: string;
};

const createId = () => crypto.randomUUID();
export const MAX_ECOMMERCE_OUTPUTS = 20;
export function createEcommerceSlots(tool: Pick<EcommerceTool, "name" | "archetype">): EcommerceSlot[] {
    const purposes = /详情页/.test(tool.name)
        ? ["首屏主视觉", "核心卖点", "材质与细节", "使用场景", "尺寸参数", "购买说明"]
        : tool.archetype === "multi-slot-image"
          ? /SKU/.test(tool.name)
              ? ["SKU 正面", "SKU 背面", "SKU 细节", "规格对比"]
              : ["商品主图", "卖点展示", "使用场景", "细节特写"]
          : [tool.name];
    return purposes.map((purpose) => ({ id: createId(), purpose, prompt: "" }));
}
export function addEcommerceSlot(slots: EcommerceSlot[]): EcommerceSlot[] {
    if (slots.length >= MAX_ECOMMERCE_OUTPUTS) throw new Error("每批最多 20 个用途槽位");
    return [...slots, { id: createId(), purpose: `用途 ${slots.length + 1}`, prompt: "" }];
}
export function updateEcommerceSlot(slots: EcommerceSlot[], id: string, patch: Partial<Omit<EcommerceSlot, "id">>): EcommerceSlot[] {
    return slots.map((slot) => (slot.id === id ? { ...slot, ...patch } : slot));
}
export function removeEcommerceSlot(slots: EcommerceSlot[], id: string): EcommerceSlot[] {
    if (slots.length <= 1) throw new Error("至少保留一个用途槽位");
    return slots.filter((slot) => slot.id !== id);
}
export function resizeEcommerceSlots(slots: EcommerceSlot[], count: number, tool: Pick<EcommerceTool, "name" | "archetype">): EcommerceSlot[] {
    if (!Number.isInteger(count) || count < 1 || count > MAX_ECOMMERCE_OUTPUTS) throw new Error("每批生成数量必须为 1–20");
    return Array.from({ length: count }, (_, index) => slots[index] || { id: createId(), purpose: tool.archetype === "multi-slot-image" || tool.archetype === "one-sentence-agent" ? `用途 ${index + 1}` : `${tool.name} ${index + 1}`, prompt: "" });
}

export function ecommerceModelIdentity(profile: CommerceModelProfile): string {
    const age = { child: "儿童", adult: "成年", mature: "银发成熟" }[profile.age];
    const gender = profile.gender === "female" ? "女性 / 女装" : "男性 / 男装";
    return `模特预设：${profile.name}（${profile.id}）；类型：${profile.kind === "mannequin" ? "服装陈列假人，不是真人" : "真人商业模特"}；年龄方向：${age}；性别 / 服装方向：${gender}；地区方向：${profile.country}；人物说明：${profile.description}。`;
}

export function resolveEcommerceSlotSize(slot: Pick<EcommerceSlot, "ratio" | "resolution">, defaults: { ratio: string; resolution: string }) {
    const ratio = slot.ratio || defaults.ratio;
    const resolution = slot.resolution || defaults.resolution;
    const parts = ratio.split(":").map(Number);
    if (parts.length !== 2 || parts.some((part) => !Number.isFinite(part) || part <= 0)) throw new Error("比例必须为正数，例如 1:1");
    const longEdge = { "1K": 1024, "2K": 2048, "4K": 4096 }[resolution];
    if (!longEdge) throw new Error("请选择有效分辨率");
    const [x, y] = parts;
    return { ratio, resolution, width: Math.max(1, Math.round((longEdge * x!) / Math.max(x!, y!))), height: Math.max(1, Math.round((longEdge * y!) / Math.max(x!, y!))) };
}

export type EcommerceRoiInput = { price: number; unitCost: number; platformFeePercent: number; adSpend: number; orders: number; refundPercent?: number; otherCost?: number };
export function calculateEcommerceRoi(input: EcommerceRoiInput) {
    const { price, unitCost, platformFeePercent, adSpend, orders, refundPercent = 0, otherCost = 0 } = input;
    if ([price, unitCost, platformFeePercent, adSpend, orders, refundPercent, otherCost].some((value) => !Number.isFinite(value) || value < 0) || platformFeePercent > 100 || refundPercent > 100)
        throw new Error("请输入有效的非负金额，费率与退货率不能超过 100%");
    const grossRevenue = price * orders;
    const revenue = grossRevenue * (1 - refundPercent / 100);
    const platformFees = (revenue * platformFeePercent) / 100;
    const productCost = orders * unitCost;
    const contribution = revenue - platformFees - productCost;
    const profit = contribution - adSpend - otherCost;
    const totalCost = productCost + platformFees + adSpend + otherCost;
    const unitContribution = price * (1 - refundPercent / 100) * (1 - platformFeePercent / 100) - unitCost;
    return {
        grossRevenue,
        revenue,
        platformFees,
        productCost,
        totalCost,
        profit,
        roi: totalCost > 0 ? profit / totalCost : null,
        roas: adSpend > 0 ? revenue / adSpend : null,
        profitMargin: revenue > 0 ? profit / revenue : null,
        breakEvenOrders: unitContribution > 0 ? Math.ceil((adSpend + otherCost) / unitContribution) : null,
        breakEvenRoas: price > 0 && unitContribution > 0 ? (price * (1 - refundPercent / 100)) / unitContribution : null,
    };
}

export function createEcommerceHandoff(result: EcommerceOutput, target: DesignHandoffTarget): DesignHandoffItem {
    if (result.status !== "completed" || (!result.storageKey && !result.url)) throw new Error("请先完成并保存生成结果");
    if (result.kind !== "image" && target !== "tv" && target !== "enhance") throw new Error("此工作台仅接收图片");
    return { kind: result.kind, name: result.name, storageKey: result.storageKey, url: result.url, width: result.width, height: result.height, mimeType: result.mimeType, metadata: { subModule: "ecommerce", slotId: result.slotId, prompt: result.prompt } };
}

export function ecommerceDocumentInput(title: string, batch: EcommerceBatch): SaveDesignDocumentInput {
    // Durable documents contain resource references, never object URLs or base64.
    const outputs = batch.outputs.map(({ url: _url, sources, ...output }) => ({
        ...output,
        ...(sources
            ? {
                  sources: sources.map(({ url: _sourceUrl, ...source }) => {
                      if (!source.storageKey) throw new Error("结果原图尚未上传，不能保存生成记录");
                      return source;
                  }),
              }
            : {}),
    }));
    return { title, description: "电商视觉生成批次", coverUrl: "", pageCount: 0, doc: { schemaVersion: 1, title, preset: "ecommerce", pages: [], metadata: { subModule: "ecommerce", ecommerce: { ...batch, outputs } } } };
}
export function readEcommerceBatch(document: DesignDocument): EcommerceBatch {
    const value = document.metadata?.ecommerce as EcommerceBatch | undefined;
    if (document.metadata?.subModule !== "ecommerce" || !value || value.version !== 1 || typeof value.toolId !== "string" || !Array.isArray(value.slots) || !Array.isArray(value.outputs)) throw new Error("此记录不是有效的电商生成批次");
    return value;
}

export function parseEcommerceAgentSlots(text: string): EcommerceSlot[] {
    const match = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    const value = JSON.parse(match ? match[1]! : text.trim());
    const slots = Array.isArray(value) ? value : value.slots;
    if (!Array.isArray(slots) || slots.length < 1 || slots.length > 20) throw new Error("小影未返回 1–20 个有效用途槽位，请调整需求后重试");
    return slots.map((slot: unknown) => {
        if (!slot || typeof slot !== "object" || !("purpose" in slot) || typeof slot.purpose !== "string" || !slot.purpose.trim() || !("prompt" in slot) || typeof slot.prompt !== "string" || !slot.prompt.trim())
            throw new Error("小影方案缺少用途或提示词，请重试");
        return { id: createId(), purpose: slot.purpose.trim(), prompt: slot.prompt.trim(), ...("ratio" in slot && typeof slot.ratio === "string" ? { ratio: slot.ratio } : {}) };
    });
}
