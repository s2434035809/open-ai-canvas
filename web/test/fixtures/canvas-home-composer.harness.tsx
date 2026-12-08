import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { Window } from "happy-dom";
import type { CanvasLaunchHandoff } from "../../src/lib/canvas/canvas-launch-handoff";

const dom = new Window({ url: "http://localhost/canvas" });
Object.defineProperty(dom.Element.prototype, "animate", { configurable: true, value: undefined });
Object.defineProperty(dom.Element.prototype, "scrollIntoView", { configurable: true, value() {} });
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    sessionStorage: dom.sessionStorage,
    HTMLElement: dom.HTMLElement,
    HTMLAnchorElement: dom.HTMLAnchorElement,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    HTMLBodyElement: dom.HTMLBodyElement,
    HTMLHtmlElement: dom.HTMLHtmlElement,
    SVGElement: dom.SVGElement,
    Element: dom.Element,
    Node: dom.Node,
    ShadowRoot: dom.ShadowRoot,
    Event: dom.Event,
    CustomEvent: dom.CustomEvent,
    MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
}))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });

// Browser persistence and speech are platform boundaries; the composer, stores,
// menu components, skills service and optimizer provider below remain real.
const storage = { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };
mock.module("@/lib/localforage-storage", () => ({ localForageStorage: storage, localForageStorageForScope: () => storage }));
let stopSpeech = async () => "语音补充的对白";
const startSpeech = () => {};
const cancelSpeech = () => {};
mock.module("@/hooks/use-speech-recognition", () => ({ useSpeechRecognition: () => ({ supported: true, listening: true, error: null, start: startSpeech, cancel: cancelSpeech, stop: () => stopSpeech() }) }));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { App, ConfigProvider } = await import("antd");
const { CanvasHomeComposer } = await import("../../src/pages/canvas/canvas-home-composer");
const { useUserStore } = await import("../../src/stores/use-user-store");
const { useConfigStore, defaultConfig, createModelChannel, encodeChannelModel } = await import("../../src/stores/use-config-store");
const { useModelCatalogStore } = await import("../../src/stores/use-model-catalog-store");
const { defaultModelCapabilityConfig } = await import("../../src/lib/model-capabilities");
const { imagePresetForRatio } = await import("../../src/lib/image-size-presets");
const { usePluginStore } = await import("../../src/stores/use-plugin-store");
const { promptOptimizerPlugin, PROMPT_OPTIMIZER_PLUGIN_ID } = await import("../../src/lib/plugins/builtin/prompt-optimizer");
const { http } = await import("../../src/services/api/request");
const { invalidateAddedSkillsCache } = await import("../../src/services/api/skills");
const imageApi = await import("../../src/services/api/image");

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let client: InstanceType<typeof QueryClient>;
let launches: CanvasLaunchHandoff[];
let blankCount: number;
let skillsReads: number;
const systemChannelId = "home-system";
const textModel = encodeChannelModel(systemChannelId, "configured-chat");
const alternateTextModel = encodeChannelModel(systemChannelId, "alternate-chat");
const imageModel = encodeChannelModel(systemChannelId, "home-image");
const alternateImageModel = encodeChannelModel(systemChannelId, "alternate-image");
const videoModel = encodeChannelModel(systemChannelId, "home-video");
const alternateVideoModel = encodeChannelModel(systemChannelId, "alternate-video");
const audioModel = encodeChannelModel(systemChannelId, "home-audio");
const alternateAudioModel = encodeChannelModel(systemChannelId, "alternate-audio");
const defaults = defaultModelCapabilityConfig();
const imageProfile = {
    ...defaults.image!,
    size: { parameter: "aspect_ratio" as const, values: ["1:1", "16:9", "9:16"], default: "1:1", allowCustom: false, presets: (["1k", "2k"] as const).flatMap((tier) => ["1:1", "16:9", "9:16"].map((ratio) => imagePresetForRatio(tier, ratio))) },
    resolution: { supported: true, values: ["1k", "2k"], default: "1k" },
    quality: { supported: true, values: ["standard", "high"], default: "standard" },
    maxOutputs: 4,
};
const videoProfile = {
    ...defaults.video!,
    ratios: ["16:9", "9:16", "1:1"],
    defaultRatio: "16:9",
    resolutions: ["720p", "1080p"],
    defaultResolution: "720p",
    duration: { selection: "enum" as const, values: [5, 10], default: 5 },
    durationByResolution: { "1080p": { selection: "enum" as const, values: [5], default: 5 } },
};

beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    launches = [];
    blankCount = 0;
    skillsReads = 0;
    useUserStore.setState({ hydrated: true, user: { id: "canvas-home-user", username: "creator", displayName: "创作者", role: "user", status: "active" } });
    useConfigStore.setState({
        config: {
            ...defaultConfig,
            textModel,
            imageModel,
            videoModel,
            audioModel,
            channels: [
                createModelChannel({
                    id: systemChannelId,
                    name: "影策中转站",
                    scope: "system",
                    models: ["configured-chat", "alternate-chat", "home-image", "alternate-image", "home-video", "alternate-video", "home-audio", "alternate-audio"],
                    modelCosts: [
                        {
                            model: "configured-chat",
                            displayName: "影策中转站",
                            channelLabel: "GPT-6 Astra",
                            channelId: systemChannelId,
                            capability: "text",
                            billingMode: "token",
                            inputTokenPriceMicrocredits: 0,
                            outputTokenPriceMicrocredits: 0,
                            cachedTokenPriceMicrocredits: 0,
                        },
                        {
                            model: "alternate-chat",
                            displayName: "影策中转站",
                            channelLabel: "Claude Sonnet 5",
                            channelId: systemChannelId,
                            capability: "text",
                            billingMode: "token",
                            inputTokenPriceMicrocredits: 0,
                            outputTokenPriceMicrocredits: 0,
                            cachedTokenPriceMicrocredits: 0,
                        },
                        {
                            model: "home-image",
                            displayName: "影策中转站",
                            channelLabel: "GPT Image 2",
                            channelId: systemChannelId,
                            capability: "image",
                            billingMode: "fixed_request",
                            unitPriceMicrocredits: 0,
                            capabilityConfig: { version: 1, image: imageProfile },
                        },
                        {
                            model: "alternate-image",
                            displayName: "影策中转站",
                            channelLabel: "Hy Image3.5 preview",
                            channelId: systemChannelId,
                            capability: "image",
                            billingMode: "fixed_request",
                            unitPriceMicrocredits: 0,
                            capabilityConfig: { version: 1, image: imageProfile },
                        },
                        {
                            model: "home-video",
                            displayName: "影策中转站",
                            channelLabel: "Seedance 2.0",
                            channelId: systemChannelId,
                            capability: "video",
                            billingMode: "per_second",
                            unitPriceMicrocredits: 0,
                            capabilityConfig: { version: 1, video: videoProfile },
                        },
                        {
                            model: "alternate-video",
                            displayName: "影策中转站",
                            channelLabel: "Veo 3.1",
                            channelId: systemChannelId,
                            capability: "video",
                            billingMode: "per_second",
                            unitPriceMicrocredits: 0,
                            capabilityConfig: { version: 1, video: videoProfile },
                        },
                        { model: "home-audio", displayName: "影策中转站", channelLabel: "MiniMax Music 2.5", channelId: systemChannelId, capability: "audio", billingMode: "fixed_request", unitPriceMicrocredits: 0 },
                        { model: "alternate-audio", displayName: "影策中转站", channelLabel: "OpenAI TTS", channelId: systemChannelId, capability: "audio", billingMode: "fixed_request", unitPriceMicrocredits: 0 },
                    ],
                }),
            ],
        },
    });
    useModelCatalogStore.setState({ status: "ready" });
    usePluginStore.setState({ hydrated: true, installations: [], pluginStates: {}, runtimeStatuses: {} });
    invalidateAddedSkillsCache();
    spyOn(http, "get").mockImplementation(async (path) => {
        if (path === "/skills/added") {
            skillsReads += 1;
            return {
                skills: [
                    { skillId: "storyboard", skillName: "分镜导演", description: "连续镜头规划", libraryCategoryId: "film" },
                    { skillId: "character", skillName: "角色设定", description: "角色三视图与形象锚点", libraryCategoryId: "film" },
                ],
            };
        }
        throw new Error(`Unexpected API read: ${path}`);
    });
    let previewIndex = 0;
    spyOn(URL, "createObjectURL").mockImplementation(() => `blob:canvas-home-${++previewIndex}`);
    spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    stopSpeech = async () => "语音补充的对白";
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    client.clear();
    invalidateAddedSkillsCache();
    mock.restore();
});
afterAll(() => dom.happyDOM.abort());

async function render(disabled = false) {
    await act(async () =>
        root.render(
            <QueryClientProvider client={client}>
                <ConfigProvider theme={{ token: { motion: false } }}>
                    <App>
                        <CanvasHomeComposer
                            disabled={disabled}
                            onBlankCanvas={() => {
                                blankCount += 1;
                            }}
                            onLaunch={(handoff) => launches.push(handoff)}
                        />
                    </App>
                </ConfigProvider>
            </QueryClientProvider>,
        ),
    );
}
function button(label: string, scope: ParentNode = host) {
    const result = [...scope.querySelectorAll<HTMLButtonElement>("button")].find((element) => element.getAttribute("aria-label") === label || element.textContent?.trim() === label || element.querySelector("strong")?.textContent === label);
    expect(result, `button ${label}`).toBeDefined();
    return result!;
}
function editor() {
    return host.querySelector<HTMLTextAreaElement>("textarea")!;
}
async function click(label: string, scope: ParentNode = host) {
    await act(async () => button(label, scope).click());
}
async function fill(value: string) {
    const field = editor();
    await act(async () => {
        field.focus();
        Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, "value")!.set!.call(field, value);
        field.setSelectionRange(value.length, value.length);
        field.dispatchEvent(new dom.Event("input", { bubbles: true }));
    });
}
async function key(keyValue: string, options: KeyboardEventInit = {}) {
    const event = new dom.KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: keyValue, ...options });
    await act(async () => editor().dispatchEvent(event as unknown as Event));
    return event.defaultPrevented;
}
async function settleUntil(predicate: () => boolean) {
    for (let attempt = 0; attempt < 40 && !predicate(); attempt++) await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(predicate()).toBe(true);
}
async function selectMenu(label: string, choice: string) {
    await click(label);
    const option = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => !item.closest(".ant-dropdown-hidden") && item.textContent?.trim() === choice);
    await settleUntil(() => Boolean(option()));
    await act(async () => option()!.click());
}
function visible(element: Element) {
    return !element.closest(".ant-popover-hidden, .ant-popover.ant-zoom-big-leave, .ant-dropdown-hidden, [hidden]");
}
function group(label: string) {
    const result = [...document.querySelectorAll<HTMLElement>('[role="group"]')].find((element) => element.getAttribute("aria-label") === label && visible(element));
    expect(result, `group ${label}`).toBeDefined();
    return result!;
}
function modelMenu() {
    return [...document.querySelectorAll<HTMLElement>('.canvas-model-picker-menu[role="listbox"]')].find(visible);
}
async function openConfiguration() {
    const open = [...document.querySelectorAll<HTMLElement>('[role="group"][aria-label="Agent 模型"]')].some(visible);
    if (!open) await click("Agent 与多模态配置");
    await settleUntil(() => [...document.querySelectorAll<HTMLElement>('[role="group"][aria-label="Agent 模型"]')].some(visible));
}
async function openModelPicker(scope: ParentNode) {
    const trigger = scope.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]');
    expect(trigger, "real ModelPicker trigger").not.toBeNull();
    await act(async () => trigger!.click());
    await settleUntil(() => Boolean(modelMenu()));
    return modelMenu()!;
}
async function selectPickerModel(scope: ParentNode, label: string) {
    const menu = await openModelPicker(scope);
    if (!menu.querySelector('[role="option"]')) await click("影策中转站", menu);
    await settleUntil(() => Boolean([...menu.querySelectorAll<HTMLButtonElement>('[data-model-picker-item][role="option"]')].find((element) => element.textContent?.includes(label))));
    const option = [...menu.querySelectorAll<HTMLButtonElement>('[data-model-picker-item][role="option"]')].find((element) => element.textContent?.includes(label))!;
    expect(option.disabled).toBe(false);
    await act(async () => option.click());
}
async function filesEvent(kind: "drop" | "change" | "paste", files: File[]) {
    const target = kind === "change" ? host.querySelector<HTMLInputElement>('input[type="file"]')! : editor();
    const event = new dom.Event(kind, { bubbles: true, cancelable: true });
    const items = files.map((file) => ({ kind: "file", type: file.type, getAsFile: () => file }));
    if (kind === "change") Object.defineProperty(target, "files", { configurable: true, value: files });
    else if (kind === "drop") Object.defineProperty(event, "dataTransfer", { value: { types: ["Files"], files, items } });
    else Object.defineProperty(event, "clipboardData", { value: { items } });
    await act(async () => target.dispatchEvent(event as unknown as Event));
    return event.defaultPrevented;
}

test("模式切换调整提示与快捷卡，示例和空白画布各自执行真实入口", async () => {
    await render();
    expect(button("影视创作").getAttribute("aria-pressed")).toBe("true");
    expect(editor().placeholder).toBe("描述你的创作灵感，或上传参考，支持 / 调用技能");
    const placeholder = host.querySelector(".canvas-home-placeholder")!;
    expect(placeholder.firstElementChild?.tagName).toBe("KBD");
    expect(placeholder.firstElementChild?.textContent).toBe("Tab");
    expect(placeholder.textContent).not.toContain("试试示例");
    expect(button("执行权限：询问").querySelector("svg.lucide-hand")).not.toBeNull();
    expect(button("发送并开始创作").disabled).toBe(true);
    expect(await key("Tab", { shiftKey: true })).toBe(false);
    expect(editor().value).toBe("");
    expect(await key("Tab")).toBe(true);
    await settleUntil(() => document.activeElement === editor());
    expect(editor().value).toContain("6 个连续镜头");
    await fill("");
    await click("影视资产");
    expect(button("影视资产").getAttribute("aria-pressed")).toBe("true");
    expect(editor().placeholder).toContain("描述角色、场景或道具设定");
    expect(host.textContent).toContain("角色三视图");
    expect(host.textContent).not.toContain("电影海报创作");
    await key("Tab");
    expect(editor().value).toContain("正面、侧面、背面三视图");
    await click("场景概念设定");
    expect(editor().value).toContain("废弃放映室");
    expect(launches).toHaveLength(0);
    await click("空白画布");
    expect(blankCount).toBe(1);
    expect(launches).toHaveLength(0);
});

test("真实技能目录支持斜杠和顿号、键盘选择与 Escape，输入法 Enter 不误选或发送", async () => {
    await render();
    await fill("/舞");
    await settleUntil(() => host.textContent?.includes("没有找到匹配的技能") === true);
    await fill("/");
    await settleUntil(() => host.querySelectorAll('[role="option"]').length === 2);
    expect(skillsReads).toBe(1);
    await key("ArrowDown");
    expect(host.querySelector('[role="option"][aria-selected="true"]')?.textContent).toContain("角色设定");
    await act(async () => editor().dispatchEvent(new dom.Event("select", { bubbles: true })));
    expect(host.querySelector('[role="option"][aria-selected="true"]')?.textContent).toContain("角色设定");
    await act(async () => editor().dispatchEvent(new dom.CompositionEvent("compositionstart", { bubbles: true })));
    await key("Enter", { isComposing: true });
    expect(editor().value).toBe("/");
    expect(launches).toHaveLength(0);
    await act(async () => editor().dispatchEvent(new dom.CompositionEvent("compositionend", { bubbles: true })));
    expect(host.querySelector('[role="option"][aria-selected="true"]')?.textContent).toContain("角色设定");
    await key("Enter");
    expect(editor().value).toBe("@[skill:character] ");
    expect(launches).toHaveLength(0);
    await fill("新的想法 、分镜");
    await settleUntil(() => host.querySelectorAll('[role="option"]').length === 1);
    await key("Escape");
    expect(host.querySelector('[role="listbox"]')).toBeNull();
    expect(launches).toHaveLength(0);
    await fill("https://example.com");
    expect(host.querySelector('[role="listbox"]')).toBeNull();
});

test("停用账号不能加载技能，菜单说明遵守实际访问边界", async () => {
    useUserStore.setState({ user: { ...useUserStore.getState().user!, status: "disabled" } });
    await render();
    await fill("/");
    expect(host.textContent).toContain("当前工作区暂不可调用技能");
    expect(skillsReads).toBe(0);
    await key("Enter");
    expect(launches).toHaveLength(0);
});

test("真实二级模型目录区分同站点的模型名，权限与 Agent 选择在同次发送立即生效", async () => {
    await render();
    await selectMenu("执行权限：询问", "自动执行");
    expect(button("执行权限：自动执行").querySelector("svg.lucide-zap")).not.toBeNull();
    expect(button("Agent 与多模态配置").textContent).toContain("自动");
    await openConfiguration();
    const menu = await openModelPicker(group("Agent 模型"));
    expect(menu.querySelectorAll(".canvas-model-picker-brand strong")).toHaveLength(1);
    await click("影策中转站", menu);
    await settleUntil(() => menu.querySelectorAll('[data-model-picker-item][role="option"]').length === 2);
    const options = [...menu.querySelectorAll<HTMLButtonElement>('[data-model-picker-item][role="option"]')];
    expect(options.map((option) => option.textContent)).toEqual(expect.arrayContaining([expect.stringContaining("Claude Sonnet 5"), expect.stringContaining("GPT-6 Astra")]));
    expect(options.every((option) => option.textContent?.trim() !== "影策中转站")).toBe(true);
    expect(menu.textContent).not.toContain("GPT Image 2");
    expect(menu.querySelector(".canvas-model-picker-brand-icon")?.childElementCount).toBeGreaterThan(0);
    await act(async () => options.find((option) => option.textContent?.includes("GPT-6 Astra"))!.click());
    expect(button("Agent 与多模态配置").textContent).toContain("自定义");
    await fill("规划角色故事 @[skill:character]");
    expect(await key("Enter", { shiftKey: true })).toBe(false);
    await key("Enter", { isComposing: true });
    expect(launches).toHaveLength(0);
    await key("Enter");
    await key("Enter");
    expect(launches).toHaveLength(1);
    expect(launches[0]).toMatchObject({ mode: "creation", permissionMode: "auto", model: textModel, displayPrompt: "规划角色故事 @[skill:character]", files: [], assetPayloads: [] });
    expect(launches[0].prompt).toBe(launches[0].displayPrompt);
});

test("Agent 与多模态真实模型选择将图片和视频以自动参数策略写入 handoff", async () => {
    await render();
    await openConfiguration();
    await selectPickerModel(group("Agent 模型"), "Claude Sonnet 5");
    await openConfiguration();
    await selectPickerModel(group("图片模型"), "Hy Image3.5 preview");
    expect(button("自定义", group("多模态模式")).getAttribute("aria-pressed")).toBe("true");
    await openConfiguration();
    await selectPickerModel(group("视频模型"), "Veo 3.1");
    await fill("用图片和视频演绎一场雨夜对话");
    await click("发送并开始创作");
    expect(launches).toHaveLength(1);
    expect(launches[0]).toMatchObject({
        mode: "creation",
        model: alternateTextModel,
        mediaSettings: {
            image: { selection: { channelId: systemChannelId, channelModelKey: "alternate-image" }, parameterMode: "auto" },
            video: { selection: { channelId: systemChannelId, channelModelKey: "alternate-video" }, parameterMode: "auto" },
        },
    });
    expect(launches[0].mediaSettings?.image?.count).toBeUndefined();
    expect(launches[0].mediaSettings?.video?.durationSeconds).toBeUndefined();
});

test("切回多模态自动和 Agent 自动后恢复自动胶囊，发送不残留自定义媒体设置", async () => {
    await render();
    await openConfiguration();
    await selectPickerModel(group("Agent 模型"), "GPT-6 Astra");
    await openConfiguration();
    await selectPickerModel(group("图片模型"), "GPT Image 2");
    await openConfiguration();
    await click("Agent 使用自动模型", document);
    await click("自动", group("多模态模式"));
    expect(button("Agent 与多模态配置").textContent).toContain("自动");
    await act(async () => document.body.dispatchEvent(new dom.MouseEvent("mousedown", { bubbles: true })));
    expect(button("Agent 与多模态配置").getAttribute("aria-expanded")).toBe("false");
    await settleUntil(() => ![...document.querySelectorAll<HTMLElement>('[role="group"][aria-label="Agent 模型"]')].some(visible));
    await openConfiguration();
    expect(button("自动", group("多模态模式")).getAttribute("aria-pressed")).toBe("true");
    await fill("自动规划一支城市短片");
    await click("发送并开始创作");
    expect(launches[0].model).toBe("");
    expect(launches[0].mediaSettings?.image).toBeUndefined();
    expect(launches[0].mediaSettings?.video).toBeUndefined();
});

test("影视资产图片使用真实模型和能力参数，原始描述与参考文件完整随启动传递", async () => {
    await render();
    await click("影视资产");
    expect(button("图片").getAttribute("role")).toBe("tab");
    expect(button("图片").getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector('[aria-label="执行权限：询问"]')).toBeNull();
    expect(host.querySelector('[aria-label="从资产库选择参考"]')).toBeNull();
    expect(host.querySelector('[aria-label="Agent 与多模态配置"]')).toBeNull();
    expect(button("选择图片模型").textContent).toContain("GPT Image 2");
    await selectPickerModel(button("选择图片模型").parentElement!, "Hy Image3.5 preview");
    expect(button("选择图片模型").textContent).toContain("Hy Image3.5 preview");
    await click("配置图片参数");
    await settleUntil(() => Boolean(document.querySelector(".image-size-picker")));
    await click("2K", document.querySelector(".image-size-picker")!);
    await click("16:9", document.querySelector(".image-size-picker")!);
    await click("high", group("图片质量"));
    await click("×4", group("生成张数"));
    expect(button("配置图片参数").textContent).toContain("2K 16:9 ×4");
    const image = new File(["reference"], "角色参考.png", { type: "image/png" });
    await filesEvent("change", [image]);
    await fill("设计角色三视图 @[skill:character]");
    await click("发送并开始创作");
    expect(launches).toHaveLength(1);
    expect(launches[0]).toMatchObject({
        mode: "asset",
        assetMediaKind: "image",
        assetModel: alternateImageModel,
        displayPrompt: "设计角色三视图 @[skill:character]",
        files: [image],
        mediaSettings: { image: { selection: { channelId: systemChannelId, channelModelKey: "alternate-image" }, parameterMode: "manual", size: "16:9", imageResolution: "2k", quality: "high", count: 4 } },
    });
    expect(launches[0].mediaSettings?.video).toBeUndefined();
    expect(launches[0].prompt).toContain("图片");
    expect(launches[0].prompt).toContain("16:9");
    expect(launches[0].prompt).toContain("设计角色三视图 @[skill:character]");
});

test("影视资产视频标签按画质读取真实时长能力，并传递手动视频选择与参数", async () => {
    await render();
    await click("影视资产");
    await click("视频");
    expect(button("视频").getAttribute("aria-selected")).toBe("true");
    expect(button("图片").getAttribute("aria-selected")).toBe("false");
    expect(button("选择视频模型").textContent).toContain("Seedance 2.0");
    await selectPickerModel(button("选择视频模型").parentElement!, "Veo 3.1");
    await click("配置视频参数");
    await settleUntil(() => [...document.querySelectorAll('[role="group"][aria-label="视频时长"]')].some(visible));
    await click("10s", group("视频时长"));
    expect(button("配置视频参数").textContent).toContain("720p 16:9 10s");
    await click("1080p", group("视频画质"));
    expect(group("视频时长").textContent).not.toContain("10s");
    await click("9:16", group("视频比例"));
    expect(button("配置视频参数").textContent).toContain("1080p 9:16 5s");
    await fill("生成角色转身展示的可复用视频");
    await click("发送并开始创作");
    expect(launches[0]).toMatchObject({
        mode: "asset",
        assetMediaKind: "video",
        assetModel: alternateVideoModel,
        displayPrompt: "生成角色转身展示的可复用视频",
        mediaSettings: { video: { selection: { channelId: systemChannelId, channelModelKey: "alternate-video" }, parameterMode: "manual", size: "9:16", quality: "1080p", durationSeconds: 5 } },
    });
    expect(launches[0].mediaSettings?.image).toBeUndefined();
    expect(launches[0].prompt).toContain("视频");
    expect(launches[0].prompt).toContain("1080p");
});

test("影视资产音频标签保留具体模型与默认参数，切回创作隐藏文件夹标签", async () => {
    await render();
    await click("影视资产");
    await click("音频");
    expect(button("音频").getAttribute("aria-selected")).toBe("true");
    expect(button("选择音频模型").textContent).toContain("MiniMax Music 2.5");
    await selectPickerModel(button("选择音频模型").parentElement!, "OpenAI TTS");
    expect(button("配置音频参数").textContent).toContain("默认参数");
    await click("影视创作");
    expect(host.querySelector('[role="tab"]')).toBeNull();
    await click("影视资产");
    expect(button("音频").getAttribute("aria-selected")).toBe("true");
    expect(button("选择音频模型").textContent).toContain("OpenAI TTS");
    await fill("制作雨夜街头背景声与角色旁白");
    await click("发送并开始创作");
    expect(launches[0]).toMatchObject({ mode: "asset", assetMediaKind: "audio", assetModel: alternateAudioModel, displayPrompt: "制作雨夜街头背景声与角色旁白" });
    expect(launches[0].mediaSettings?.image).toBeUndefined();
    expect(launches[0].mediaSettings?.video).toBeUndefined();
    expect(launches[0].prompt).toContain("音频资产");
});

test("质量映射分辨率的图片模型选择 4K 后摘要与传出质量保持一致", async () => {
    const mappedImageProfile = {
        ...imageProfile,
        size: { ...imageProfile.size, presets: (["1k", "2k", "4k"] as const).flatMap((tier) => ["1:1", "16:9", "9:16"].map((ratio) => imagePresetForRatio(tier, ratio))) },
        resolution: { supported: false, values: [], default: "auto" },
        quality: { supported: true, values: ["low", "medium", "high"], default: "low" },
        resolutionUsesQuality: true,
    };
    const current = useConfigStore.getState().config;
    useConfigStore.setState({
        config: {
            ...current,
            channels: current.channels.map((channel) => ({
                ...channel,
                modelCosts: channel.modelCosts?.map((cost) => (cost.model === "home-image" ? { ...cost, protocol: "gemini-image", capabilityConfig: { version: 1, image: mappedImageProfile } } : cost)),
            })),
        },
    });
    await render();
    await click("影视资产");
    await click("配置图片参数");
    await settleUntil(() => Boolean(document.querySelector(".image-size-picker")));
    await click("4K", document.querySelector(".image-size-picker")!);
    expect(button("配置图片参数").textContent).toContain("4K 1:1 ×1");
    expect(document.querySelector('[role="group"][aria-label="图片质量"]')).toBeNull();
    await fill("生成电影主场景的高精度概念资产");
    await click("发送并开始创作");
    expect(launches[0].mediaSettings?.image).toMatchObject({ selection: { channelId: systemChannelId, channelModelKey: "home-image" }, parameterMode: "manual", size: "1:1", quality: "high", count: 1 });
    expect(launches[0].prompt).toContain("画质或档位 high");
    expect(launches[0].prompt).toContain("画面尺寸或比例 1:1");
});

test("直接使用 quality 档位的图片模型保留 4K 选择和比例，不退回首个预设", async () => {
    const tierImageProfile = {
        ...imageProfile,
        size: { ...imageProfile.size, presets: (["1k", "2k", "4k"] as const).flatMap((tier) => ["1:1", "16:9", "9:16"].map((ratio) => imagePresetForRatio(tier, ratio))) },
        resolution: { supported: false, values: [], default: "auto" },
        quality: { supported: false, values: [], default: "auto" },
    };
    const current = useConfigStore.getState().config;
    useConfigStore.setState({
        config: {
            ...current,
            channels: current.channels.map((channel) => ({
                ...channel,
                modelCosts: channel.modelCosts?.map((cost) => (cost.model === "home-image" ? { ...cost, capabilityConfig: { version: 1, image: tierImageProfile } } : cost)),
            })),
        },
    });
    await render();
    await click("影视资产");
    await click("配置图片参数");
    await settleUntil(() => Boolean(document.querySelector(".image-size-picker")));
    await click("4K", document.querySelector(".image-size-picker")!);
    await click("16:9", document.querySelector(".image-size-picker")!);
    expect(button("配置图片参数").textContent).toContain("4K 16:9 ×1");
    await fill("制作超宽银幕的场景气氛图");
    await click("发送并开始创作");
    expect(launches[0].mediaSettings?.image).toMatchObject({ selection: { channelId: systemChannelId, channelModelKey: "home-image" }, parameterMode: "manual", size: "16:9", quality: "4k", count: 1 });
    expect(launches[0].prompt).toContain("画质或档位 4k");
    expect(launches[0].prompt).toContain("画面尺寸或比例 16:9");
});

test("无音频模型时给出真实空态，本地自定义图片渠道无法转为受管选择也不阻塞启动", async () => {
    const localImage = encodeChannelModel("local-home", "local-image");
    useConfigStore.setState({
        config: {
            ...defaultConfig,
            imageModel: localImage,
            channels: [
                createModelChannel({
                    id: "local-home",
                    name: "本地自定义",
                    scope: "user",
                    models: ["local-image"],
                    modelCosts: [{ model: "local-image", capability: "image", billingMode: "fixed_request", unitPriceMicrocredits: 0, capabilityConfig: { version: 1, image: imageProfile } }],
                }),
            ],
        },
    });
    await render();
    await click("影视资产");
    await click("音频");
    expect(host.textContent).toContain("暂无可用音频模型");
    await click("图片");
    await fill("按本地模型制作道具资产");
    await click("发送并开始创作");
    expect(launches).toHaveLength(1);
    expect(launches[0]).toMatchObject({ mode: "asset", assetMediaKind: "image", assetModel: localImage, displayPrompt: "按本地模型制作道具资产" });
    expect(launches[0].mediaSettings?.image).toBeUndefined();
});

test("本地选图、音视频拖放与粘贴图可逐个删除，只有附件也可以发送", async () => {
    await render();
    const image = new File(["png"], "角色.png", { type: "image/png" });
    const video = new File(["video"], "动作.mp4", { type: "video/mp4" });
    const audio = new File(["audio"], "声音.wav", { type: "audio/wav" });
    const pasted = new File(["clipboard"], "clipboard.png", { type: "image/png" });
    await filesEvent("change", [image]);
    expect(await filesEvent("drop", [video, audio])).toBe(true);
    expect(await filesEvent("paste", [pasted])).toBe(true);
    expect(host.querySelectorAll('[role="listitem"]')).toHaveLength(4);
    await click("移除参考 角色.png");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:canvas-home-1");
    expect(host.querySelectorAll('[role="listitem"]')).toHaveLength(3);
    expect(button("发送并开始创作").disabled).toBe(false);
    await click("发送并开始创作");
    expect(launches).toHaveLength(1);
    expect(launches[0].files).toEqual([video, audio, pasted]);
    expect(launches[0].prompt).toContain("参考素材");
    expect(launches[0].displayPrompt).toBe("");
});

test("真实优化插件的结果回填输入区，禁用插件时隐藏入口", async () => {
    await render();
    expect(host.querySelector('[aria-label="优化提示词"]')).toBeNull();
    await act(async () => usePluginStore.setState({ installations: [{ manifest: promptOptimizerPlugin.manifest, enabled: true, config: {}, installedAt: "fixture", updatedAt: "fixture" }] }));
    const optimize = spyOn(imageApi, "requestToolResponse").mockResolvedValue({
        content: "",
        toolCalls: [
            { id: "optimized", type: "function", function: { name: "optimize_prompt", arguments: JSON.stringify({ optimizedPrompt: "雨夜街口，人物走入暖色便利店，镜头缓慢跟随。", negativePrompt: "", changes: [], assumptions: [], variants: [] }) } },
        ],
    });
    await fill("雨夜便利店");
    await click("优化提示词");
    await settleUntil(() => editor().value.startsWith("雨夜街口"));
    expect(optimize).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(optimize.mock.calls[0][1])).toContain("雨夜便利店");
    expect(launches).toHaveLength(0);
    await act(async () => usePluginStore.setState({ pluginStates: { [PROMPT_OPTIMIZER_PLUGIN_ID]: { effectiveEnabled: false } as never } }));
    expect(host.querySelector('[aria-label="优化提示词"]')).toBeNull();
});

test("实际语音组件在转写异步返回时追加最新输入，忙碌期间禁用全部发送操作", async () => {
    await render();
    await fill("开始录音时的内容");
    let resolveSpeech!: (text: string) => void;
    stopSpeech = () =>
        new Promise((resolve) => {
            resolveSpeech = resolve;
        });
    await click("实时对话");
    await settleUntil(() => Boolean(host.querySelector('[aria-label="停止并转写"]')));
    await click("停止并转写");
    await fill("录音期间继续输入的内容");
    await act(async () => resolveSpeech("刚转写的内容"));
    await settleUntil(() => editor().value.includes("刚转写的内容"));
    expect(editor().value).toBe("录音期间继续输入的内容\n刚转写的内容");
    await render(true);
    expect(editor().disabled).toBe(true);
    expect(button("发送并开始创作").disabled).toBe(true);
    expect(button("从资产库选择参考").disabled).toBe(true);
    await click("发送并开始创作");
    expect(launches).toHaveLength(0);
});
