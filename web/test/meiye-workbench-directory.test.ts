import { afterAll, beforeEach, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { listWorkbenchTools, type WorkbenchKind, type WorkbenchTool } from "../src/services/api/meiye-workbench";
import { ApiError, http } from "../src/services/api/request";
import { clearResourceAccessCache } from "../src/services/api/resources";

type CatalogEntry = { key: string; kind: WorkbenchKind; categoryId: string; name: string; focus: string };
const catalog = JSON.parse(readFileSync(new URL("../../backend/internal/workbench/seed/catalog.json", import.meta.url), "utf8")) as CatalogEntry[];
const sharedKeys = ["ugc-cover-product", "short-ad-cover", "portrait-realism", "background-replace", "image-restoration", "style-transfer-reference", "vertical-product-hook"];

function catalogId(key: string) {
    // Match builtinCatalogID("tool/" + key) in backend/internal/workbench/seed.go.
    const bytes = createHash("sha1").update(Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex")).update(`yingce/workbench/tool/${key}`).digest().subarray(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function tool(entry: CatalogEntry, index = 0): WorkbenchTool {
    return { id: catalogId(entry.key), kind: entry.kind, categoryId: entry.categoryId, name: entry.name, subtitle: entry.focus, description: entry.focus, sortOrder: index, enabled: true, presets: [] };
}

function entry(key: string) {
    const found = catalog.find((item) => item.key === key);
    if (!found) throw new Error(`Missing workbench seed: ${key}`);
    return found;
}

let directory: { tools: WorkbenchTool[] } = { tools: [] };
let directoryError: Error | undefined;
const get = spyOn(http, "get").mockImplementation(async (path) => {
    if (path !== "/ecommerce/workbench/tools" && path !== "/admin/workbench/tools") throw new Error(`Unexpected GET ${path}`);
    if (directoryError) throw directoryError;
    return directory as never;
});
const post = spyOn(http, "post");

beforeEach(() => {
    directory = { tools: [] };
    directoryError = undefined;
    clearResourceAccessCache();
    get.mockClear();
    post.mockReset();
    post.mockImplementation(async (path) => {
        throw new Error(`Unexpected POST ${path}`);
    });
});

afterAll(() => {
    clearResourceAccessCache();
    get.mockRestore();
    post.mockRestore();
});

for (const kind of ["image", "video"] as const) {
    test(`电商 ${kind} 目录按真实 seed 保留商品分类和指定共享工具，并保持服务端顺序`, async () => {
        const source = catalog.filter((item) => item.kind === kind);
        directory = { tools: source.map(tool) };
        const signal = new AbortController().signal;

        const result = await listWorkbenchTools(kind, signal);
        const expected = source.filter((item) => ["ecommerce", "product"].includes(item.categoryId) || sharedKeys.includes(item.key));

        expect(result.tools.map((item) => item.id)).toEqual(expected.map((item) => catalogId(item.key)));
        expect(result.tools.length).toBeGreaterThan(0);
        for (const key of sharedKeys.filter((key) => entry(key).kind === kind)) expect(result.tools.some((item) => item.id === catalogId(key))).toBe(true);
        for (const categoryId of ["ecommerce", "product"]) {
            const category = source.filter((item) => item.categoryId === categoryId);
            expect(result.tools.filter((item) => item.categoryId === categoryId).map((item) => item.id)).toEqual(category.map((item) => catalogId(item.key)));
        }
        expect(get).toHaveBeenCalledTimes(1);
        expect(get).toHaveBeenCalledWith("/ecommerce/workbench/tools", { params: { kind }, signal });
        expect(post).not.toHaveBeenCalled();
    });

    test(`电商 ${kind} 目录在资源解析前排除短剧及通用非电商工具`, async () => {
        const source = catalog.filter((item) => item.kind === kind);
        const excluded = source.filter((item) => !["ecommerce", "product"].includes(item.categoryId) && !sharedKeys.includes(item.key));
        expect(excluded.length).toBeGreaterThan(0);
        expect(excluded.some((item) => item.key.startsWith("drama-"))).toBe(true);
        const generic = {
            ...tool(entry(kind === "image" ? "portrait-realism" : "vertical-product-hook")),
            id: catalogId(`general-noncommerce-${kind}`),
            name: "通用非电商创作工具",
            categoryId: "enhancement",
            iconResourceId: `generic-icon-${kind}`,
            coverResourceId: `generic-cover-${kind}`,
        };
        const excludedIds = new Set([...excluded.map((item) => catalogId(item.key)), generic.id]);
        directory = {
            tools: [
                ...source.map((item, index) => ({
                    ...tool(item, index),
                    ...(excludedIds.has(catalogId(item.key)) ? { iconResourceId: `excluded-icon-${item.key}`, coverResourceId: `excluded-cover-${item.key}` } : {}),
                })),
                generic,
            ],
        };

        const result = await listWorkbenchTools(kind);

        expect(result.tools.every((item) => !excludedIds.has(item.id))).toBe(true);
        if (kind === "image") {
            for (const key of ["drama-romance-poster", "drama-opening-cover", "drama-color-script"]) {
                expect(["short-video", "enhancement"]).toContain(entry(key).categoryId);
                expect(result.tools.some((item) => item.id === catalogId(key))).toBe(false);
            }
        }
        expect(get).toHaveBeenCalledTimes(1);
        expect(post).not.toHaveBeenCalled();
    });

    test(`电商 ${kind} 共享工具以稳定身份保留，同名和相同分类不扩大白名单`, async () => {
        const shared = sharedKeys.map(entry).filter((item) => item.kind === kind);
        const originals = shared.map(tool);
        const lookalikes = originals.map((item) => ({ ...item, id: catalogId(`same-name-${item.id}`) }));
        directory = { tools: [...lookalikes, ...originals] };

        const result = await listWorkbenchTools(kind);

        expect(result.tools.map((item) => item.id)).toEqual(originals.map((item) => item.id));
        expect(post).not.toHaveBeenCalled();
    });

    test(`管理端 ${kind} 返回完整目录合同，不筛分类、不改预设或解析资源`, async () => {
        const tools = catalog.filter((item) => item.kind === kind).map(tool);
        tools[0] = {
            ...tools[0],
            enabled: false,
            iconResourceId: "admin-icon",
            coverResourceId: "admin-cover",
            supportedModes: ["text", "image"],
            capabilityRequirements: { supportsImageInput: true },
            inputContract: { promptRequired: true, minTextReferences: 1, slots: [] },
            resultExample: { title: "原示例", imageResourceIds: ["admin-example"] },
            presets: [{ id: "disabled-preset", name: "停用预设", promptTemplate: "保持原合同", enabled: false }],
        };
        const response = { tools, directoryRevision: "admin-original" };
        directory = response;
        const signal = new AbortController().signal;

        const result = await listWorkbenchTools(kind, signal, true);

        expect(result).toBe(response);
        expect(result.tools).toBe(tools);
        expect(result.tools.some((item) => item.categoryId.startsWith("drama-") || item.categoryId === "storyboard")).toBe(true);
        expect(result.tools[0].presets[0].enabled).toBe(false);
        expect(get).toHaveBeenCalledTimes(1);
        expect(get).toHaveBeenCalledWith("/admin/workbench/tools", { params: { kind }, signal });
        expect(post).not.toHaveBeenCalled();
    });
}

test("电商保留工具仍解析图标和封面资源，保留直连地址并只移除明确停用的预设", async () => {
    const product = tool(entry("product-white-hero"));
    product.iconResourceId = "product-icon";
    product.coverResourceId = "product-cover";
    product.presets = [
        { id: "enabled", name: "可用", promptTemplate: "启用", enabled: true },
        { id: "implicit", name: "默认", promptTemplate: "未显式停用" },
        { id: "disabled", name: "停用", promptTemplate: "禁用", enabled: false },
    ];
    const direct = { ...tool(entry("product-soft-shadow")), iconUrl: "https://media.example.com/icon.png", coverUrl: "https://media.example.com/cover.png", iconResourceId: "unused-icon", coverResourceId: "unused-cover" };
    directory = { tools: [product, direct] };
    post.mockImplementation(async (path, input) => {
        if (path !== "/resources/access") throw new Error(`Unexpected POST ${path}`);
        const requests = input as Array<{ resourceId: string; purpose: string; variant: string }>;
        return {
            items: requests.map(({ resourceId, variant }) => ({
                resourceId,
                access: { resourceId, requestedVariant: variant, actualVariant: variant, url: `https://media.example.com/${resourceId}.png`, delivery: "platform-local", issuedAt: new Date().toISOString(), refreshAt: "", revision: "test" },
            })),
        } as never;
    });

    const result = await listWorkbenchTools("image");

    expect(result.tools[0].iconUrl).toBe("https://media.example.com/product-icon.png");
    expect(result.tools[0].coverUrl).toBe("https://media.example.com/product-cover.png");
    expect(result.tools[0].presets.map((preset) => preset.id)).toEqual(["enabled", "implicit"]);
    expect(product.presets).toHaveLength(3);
    expect(result.tools[1]).toEqual(direct);
    expect(post.mock.calls.flatMap(([, input]) => input as unknown[])).toEqual([
        { resourceId: "product-icon", purpose: "display", variant: "thumbnail" },
        { resourceId: "product-cover", purpose: "display", variant: "thumbnail" },
    ]);
});

for (const admin of [false, true]) {
    test(`${admin ? "管理端" : "电商"}目录透传取消信号并保留原取消错误`, async () => {
        const controller = new AbortController();
        const failure = new DOMException("已取消目录请求", "AbortError");
        controller.abort(failure);
        directoryError = failure;

        await expect(listWorkbenchTools("image", controller.signal, admin)).rejects.toBe(failure);

        expect(get).toHaveBeenCalledTimes(1);
        expect(get.mock.calls[0][1]?.signal).toBe(controller.signal);
        expect(post).not.toHaveBeenCalled();
    });

    test(`${admin ? "管理端" : "电商"}目录 HTTP 失败向上抛出原错误，不伪造空目录`, async () => {
        const failure = new ApiError("目录服务不可用", { status: 503, reason: "service_unavailable", retryable: true });
        directoryError = failure;

        await expect(listWorkbenchTools("video", undefined, admin)).rejects.toBe(failure);

        expect(get).toHaveBeenCalledTimes(1);
        expect(post).not.toHaveBeenCalled();
    });
}
