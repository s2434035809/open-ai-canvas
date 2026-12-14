import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { useState } from "react";

const dom = new Window({ url: "http://localhost/" });
const globals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
    MouseEvent: dom.MouseEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { CommerceLandingHero, CommerceLandingOptions, CommerceLandingSection, commerceLandingPanelForField } = await import("../src/pages/meiye-commerce/landing");
const landingCss = readFileSync(new URL("../src/pages/meiye-commerce/landing.css", import.meta.url), "utf8");

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});

afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

function LandingControls() {
    const [active, setActive] = useState<"scene" | "product" | "phrases" | "settings" | "creative" | null>(null);
    return (
        <>
            <CommerceLandingOptions idPrefix="commerce" active={active} onChange={setActive} hasPhrases={false} />
            <CommerceLandingSection id="commerce-scene" labelledBy="commerce-scene-toggle" open={active === "scene"} title="创作场景">
                场景控件
            </CommerceLandingSection>
            <CommerceLandingSection id="commerce-settings" labelledBy="commerce-settings-toggle" open={active === "settings"} title="生成设置">
                设置控件
            </CommerceLandingSection>
        </>
    );
}

test("高级策划台将生成所需的缺失字段导向对应配置面板", () => {
    expect(commerceLandingPanelForField("scene")).toBe("scene");
    expect(commerceLandingPanelForField("material")).toBe("scene");
    for (const field of ["photos", "name", "layout"]) expect(commerceLandingPanelForField(field)).toBe("product");
    for (const field of ["platform", "model", "ratio", "resolution"]) expect(commerceLandingPanelForField(field)).toBe("settings");
});

test("高级策划台配置栏实际展开与收起对应面板，并同步可访问状态", async () => {
    await act(async () => root.render(<LandingControls />));
    const scene = host.querySelector<HTMLButtonElement>("#commerce-scene-toggle")!;
    const settings = host.querySelector<HTMLButtonElement>("#commerce-settings-toggle")!;
    const sceneSection = host.querySelector<HTMLElement>("#commerce-scene")!;
    const settingsSection = host.querySelector<HTMLElement>("#commerce-settings")!;

    expect(scene.getAttribute("aria-expanded")).toBe("false");
    expect(sceneSection.hasAttribute("hidden")).toBe(true);
    await act(async () => scene.dispatchEvent(new dom.MouseEvent("click", { bubbles: true })));
    expect(scene.getAttribute("aria-expanded")).toBe("true");
    expect(sceneSection.hasAttribute("hidden")).toBe(false);
    expect(settingsSection.hasAttribute("hidden")).toBe(true);

    await act(async () => settings.dispatchEvent(new dom.MouseEvent("click", { bubbles: true })));
    expect(sceneSection.hasAttribute("hidden")).toBe(true);
    expect(settings.getAttribute("aria-expanded")).toBe("true");
    expect(settingsSection.hasAttribute("hidden")).toBe(false);

    await act(async () => settings.dispatchEvent(new dom.MouseEvent("click", { bubbles: true })));
    expect(settings.getAttribute("aria-expanded")).toBe("false");
    expect(settingsSection.hasAttribute("hidden")).toBe(true);
});

test("高级策划台保留原有明暗猫头鹰视频，完整比例显示且不添加顶部渐隐", async () => {
    await act(async () => root.render(<CommerceLandingHero />));
    const light = host.querySelector<HTMLVideoElement>("video.is-light")!;
    const dark = host.querySelector<HTMLVideoElement>("video.is-dark")!;
    expect(light.getAttribute("src")).toBe("/studio/aklio-hero-ecommerce.mp4");
    expect(dark.getAttribute("src")).toBe("/studio/aklio-hero-ecommerce-dark.mp4");
    for (const video of [light, dark]) {
        expect(video.hasAttribute("autoplay")).toBe(true);
        expect(video.hasAttribute("loop")).toBe(true);
        expect(video.hasAttribute("muted")).toBe(true);
        expect(video.hasAttribute("playsinline")).toBe(true);
        expect(video.getAttribute("poster")).toMatch(/^\/studio\/aklio-hero-ecommerce/);
    }
    expect(landingCss).toContain(".meiye-commerce-landing-media");
    expect(landingCss).toContain("object-fit: contain");
    expect(landingCss).not.toMatch(/background\s*:\s*linear-gradient/);
    expect(landingCss).toContain(":where(.dark, [data-theme=\"dark\"]) .meiye-commerce-landing-media.is-dark");
});
