import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const globals = source("styles/globals.css");
const panel = source("components/canvas/canvas-cloud-agent-panel.tsx");

function numericToken(name: string) {
    const match = globals.match(new RegExp(`${name}:\\s*(\\d+)\\s*;`));
    expect(match, `缺少数值层级 token ${name}`).not.toBeNull();
    return Number(match![1]);
}

test("全局小影、子浮层、子弹窗和全局通知使用严格递增的独立层级", () => {
    const levels = ["--z-agent-launcher", "--z-agent-launcher-toggle", "--z-agent-panel", "--z-agent-overlay", "--z-agent-modal", "--z-global-toast", "--z-max"].map(numericToken);
    expect(levels).toEqual([1600, 1601, 1610, 1660, 1700, 1850, 2000]);
    expect(levels[0]).toBeGreaterThan(1500);
    for (let index = 1; index < levels.length; index++) expect(levels[index]).toBeGreaterThan(levels[index - 1]!);
    // 旧 toast token 还供页面内状态层使用，不能把整页浮层一起抬到 Agent 上面。
    expect(numericToken("--z-toast")).toBe(500);
    for (const selector of [".ant-message", ".ant-notification"]) {
        const rule = globals.match(new RegExp(`${selector.replaceAll(".", "\\.")}[^{}]*\\{([^}]+)\\}`, "g"))?.find((item) => item.includes("--z-global-toast"));
        expect(rule, `${selector} 应使用全局通知层`).toBeDefined();
        expect(rule).toMatch(/z-index:\s*var\(--z-global-toast\)\s*!important/);
    }
});

test("悬浮球、切换按钮、面板及模型选择器绑定对应语义层级", () => {
    const parts = source("components/canvas/canvas-cloud-agent-panel-parts.tsx");
    const css = source("components/canvas/canvas-cloud-agent.css");
    expect(parts).toMatch(/canvas-agent-launcher\s[^"`]*z-\[var\(--z-agent-launcher\)\]/);
    expect(parts).toMatch(/canvas-agent-launcher-toggle\s[^"`]*z-\[var\(--z-agent-launcher-toggle\)\]/);
    expect(panel).toContain("canvas-agent-panel fixed z-[var(--z-agent-panel)]");
    expect(css).toMatch(/\.agent-model-picker-popover[^{}]*\{[^}]*z-index:\s*var\(--z-agent-overlay\)\s*!important/);
    expect(source("components/canvas/canvas-cloud-agent-connectors.tsx")).toContain("z-[var(--z-agent-overlay)]");
});

test("body Portal 保留无 DOM 分支，并且只覆写面板的 AntD popup 层级", () => {
    expect(panel).toMatch(/import\s*\{[^}]*createPortal[^}]*\}\s*from\s*"react-dom"/);
    expect(panel).toMatch(/typeof document\s*(?:===|!==)\s*"undefined"/);
    expect(panel).toContain("document.body");
    expect(panel.match(/createPortal\(/g)?.length).toBeGreaterThanOrEqual(3);
    expect(panel).toMatch(/<ConfigProvider\s+theme=\{\{\s*token:\s*\{\s*zIndexPopupBase:\s*1660\s*\}\s*\}\}/);
    expect(panel).toContain("<AnimatePresence onExitComplete={panelLayout.clearLauncherAnchor}>");
    const history = source("components/canvas/canvas-agent-history.tsx");
    expect(history).toMatch(/getPopupContainer=\{\(\)\s*=>\s*document\.body\}/);
    expect(history).not.toContain('trigger.closest<HTMLElement>(".canvas-agent-panel")');
});

test("小影触发的三个弹窗显式传递 modal 层级，各自保留可选 zIndex 接口", () => {
    for (const component of ["AgentAssetPickerModal", "CanvasAgentSkillLibraryModal", "SkillRecommendationsModal"]) {
        expect(panel).toMatch(new RegExp(`<${component}\\b[\\s\\S]*?zIndex=\\{1700\\}`));
    }
    for (const path of ["components/canvas/asset-picker-modal.tsx", "components/canvas/canvas-agent-skill-library-modal.tsx", "components/skills/skill-recommendations-modal.tsx"]) {
        const modal = source(path);
        expect(modal, path).toMatch(/zIndex\?:\s*number/);
        expect(modal, path).toContain("zIndex={zIndex}");
    }
});

test("小影设置中的记忆、MCP 编辑及确认弹窗沿调用链保留 modal 层级", () => {
    const settings = source("components/canvas/canvas-cloud-agent-settings.tsx");
    expect(settings).toMatch(/<AgentMemoryPane\b[^>]*modalZIndex=\{1700\}/);
    expect(settings).toMatch(/<MCPManager\b[^>]*modalZIndex=\{1700\}/);
    const memory = source("pages/settings/agent-memory-pane.tsx");
    for (const component of ["MemoryEditor", "MemoryHistory"]) expect(memory).toMatch(new RegExp(`<${component}\\b[^>]*zIndex=\\{modalZIndex\\}`));
    expect(memory).toContain("zIndex: modalZIndex");
    const manager = source("components/mcp/mcp-manager.tsx");
    for (const component of ["MCPConnectionEditor", "MCPTemplateEditor"]) expect(manager).toMatch(new RegExp(`<${component}\\b[^>]*zIndex=\\{modalZIndex\\}`));
    expect(manager.match(/zIndex:\s*modalZIndex/g)?.length).toBe(2);
    for (const path of ["components/mcp/mcp-connection-editor.tsx", "components/mcp/mcp-template-editor.tsx"]) expect(source(path), path).toContain("zIndex={zIndex}");
});

test("手工 Portal 的引用菜单和预览、模型选择器使用小影层级并保持公共组件可选配置", () => {
    const composer = source("components/canvas/canvas-cloud-agent-composer.tsx");
    expect(composer).toContain('popupZIndex="var(--z-agent-overlay)"');
    expect(composer).toContain("previewZIndex={1700}");
    expect(composer).toMatch(/<CanvasImagePreview\b[^>]*zIndex=\{1700\}/);
    const textarea = source("components/canvas/canvas-resource-mention-textarea.tsx");
    expect(textarea).toMatch(/popupZIndex\?:\s*CSSProperties\["zIndex"\]/);
    expect(textarea).toMatch(/previewZIndex\?:\s*number/);
    expect(textarea).toContain("zIndex: popupZIndex");
    expect(textarea).toMatch(/<MentionMenu\b[\s\S]*?zIndex=\{popupZIndex\}/);
    expect(textarea).toMatch(/<MentionHoverPreview\b[^>]*zIndex=\{popupZIndex\}/);
    expect(textarea).toMatch(/<InlineReferencePreview\b[^>]*zIndex=\{previewZIndex\}/);
    for (const path of ["components/canvas/canvas-mention-menu.tsx", "components/canvas/canvas-mention-hover-preview.tsx"]) expect(source(path), path).toMatch(/style=\{\{\s*zIndex,/);
    for (const path of ["components/canvas/canvas-mention-chips.tsx", "components/canvas/canvas-image-preview.tsx"]) expect(source(path), path).toContain("zIndex={zIndex}");
    for (const path of ["components/canvas/canvas-cloud-agent-panel.tsx", "components/canvas/canvas-cloud-agent-settings.tsx", "components/canvas/canvas-agent-image-approval-settings.tsx", "components/canvas/canvas-agent-video-approval-settings.tsx"])
        expect(source(path), path).toContain("popoverZIndex={1660}");
    const picker = source("components/model-picker.tsx");
    expect(picker).toMatch(/popoverZIndex\?:\s*number/);
    expect(picker).toContain("zIndex={popoverZIndex}");
});

test("仅内置小影的 Design Studio 隐藏全局入口，电商与设置页隐藏规则仅作用手机", () => {
    const designRoute = panel.match(/const inDesignStudio\s*=\s*([^;]+);/)?.[1];
    expect(designRoute).toContain("/plugins/design");
    expect(designRoute).not.toContain("/art");
    const css = source("styles/studio-luxury-refresh.css");
    const stack: Array<{ selector: string; start: number }> = [];
    const hiddenRules: Array<{ selector: string; parents: string[] }> = [];
    let selectorStart = 0;
    for (let index = 0; index < css.length; index++) {
        if (css[index] === "{") {
            stack.push({ selector: css.slice(selectorStart, index).trim(), start: index + 1 });
            selectorStart = index + 1;
        } else if (css[index] === "}") {
            const rule = stack.pop();
            if (rule && rule.selector.includes(".canvas-agent-launcher") && /\.(?:ecs-page|settings-page)/.test(rule.selector) && /display:\s*none\s*!important/.test(css.slice(rule.start, index))) {
                hiddenRules.push({ selector: rule.selector, parents: stack.map((parent) => parent.selector) });
            }
            selectorStart = index + 1;
        }
    }
    expect(hiddenRules.length).toBeGreaterThan(0);
    for (const rule of hiddenRules)
        expect(
            rule.parents.some((parent) => /@media\s*\(max-width:\s*767px\)/.test(parent)),
            rule.selector,
        ).toBe(true);
});

test("真实小影面板 Portal、内嵌入口、主题继承与停靠交互", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/agent-global-elevation.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 30000 });
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    expect(result.exitCode, output).toBe(0);
    expect(output).toContain("0 fail");
}, 35000);
