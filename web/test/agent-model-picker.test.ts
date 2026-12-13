import { expect, test } from "bun:test";

test("Agent 对话和设置复用创作页模型选择器，并且只展示文本模型", async () => {
    // 面板拆分为主组件、展示组件与事件归约三个模块，源码约束覆盖整个模块组。
    const panel = (await Promise.all(["canvas-cloud-agent-panel.tsx", "canvas-cloud-agent-panel-parts.tsx", "canvas-cloud-agent-events.ts"].map((file) => Bun.file(new URL(`../src/components/canvas/${file}`, import.meta.url)).text()))).join("\n");
    const settings = await Bun.file(new URL("../src/components/canvas/canvas-cloud-agent-settings.tsx", import.meta.url)).text();
    const css = await Bun.file(new URL("../src/components/canvas/canvas-cloud-agent.css", import.meta.url)).text();
    const pickerCss = await Bun.file(new URL("../src/styles/workspace-product.css", import.meta.url)).text();
    const picker = await Bun.file(new URL("../src/components/model-picker.tsx", import.meta.url)).text();
    const inputTrigger = panel.match(/<ModelPicker[\s\S]*?compactTriggerLabel[\s\S]*?\/>/)?.[0] || "";

    expect(panel).toContain('capability="text"');
    expect(panel).toContain('variant="creation"');
    expect(panel).toContain("compactTriggerLabel");
    expect(inputTrigger).not.toContain("fullWidth");
    expect(inputTrigger).toContain("!w-fit");
    expect(panel).toContain('popoverClassName="agent-model-picker-popover"');
    expect(panel).toContain('selectableModelsByCapability(config, "text")');
    expect(panel).toContain('placeholder="选择文本模型"');

    expect(settings).toContain('capability="text"');
    expect(settings).toContain('variant="creation"');
    expect(settings).toContain('popoverClassName="agent-model-picker-popover"');
    expect(settings).toContain('placeholder="选择文本模型"');

    expect(css).toContain(".agent-model-picker-popover");
    expect(css).toContain(".agent-composer-submit > .w-fit");
    expect(css).toContain("max-width: min(15rem, 100%)");
    expect(picker).toContain("compactCreationModelLabel(config, current, showConfiguredModelName)");
    expect(picker).toContain("title={current ? pickerModelOptionLabel(config, current, showConfiguredModelName) : placeholder}");
    expect(picker).toContain("`${displayName}（${channel.name}）`");
    expect(picker).not.toContain("agent-composer-model-source");
    expect(css).toContain("z-index: var(--z-agent-overlay) !important");

    const twoPane = pickerCss.match(/\.creation-model-picker-menu\.is-model-list \.canvas-model-picker-two-pane \{[^}]+\}/)?.[0] || "";
    expect(twoPane).toContain("min-height: 0");
    // 双栏继承共享样式的拉伸布局，不能恢复按内容撑高的顶部对齐。
    expect(twoPane).not.toMatch(/align-items:\s*(?:start|flex-start)/);
    expect(twoPane).not.toContain("min-height: 300px");
});

test("Studio 创作栏的文本与图像模型触发器展示精简型号", async () => {
    const art = await Bun.file(new URL("../src/pages/design/modules/art/design-art-module.tsx", import.meta.url)).text();
    const textModel = art.match(/<ModelPicker\s+config={xiaoying\.config}[\s\S]*?\/>/)?.[0] || "";
    const mediaModel = art.match(/<ModelPicker\s+config={generation\.config}[\s\S]*?\/>/)?.[0] || "";

    expect(textModel).toContain('capability="text"');
    expect(textModel).toContain("compactTriggerLabel");
    expect(textModel).not.toContain("fullWidth");
    expect(mediaModel).toContain("compactTriggerLabel");
    expect(mediaModel).toContain("placeholder={composerMode === \"image\" ? \"选择图像模型\" : \"选择视频模型\"}");
});
