import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { CanvasAppearance } from "@/lib/canvas/canvas-appearance";
import type { ViewportTransform } from "@/types/canvas";

const dom = new Window({ url: "http://localhost/" });
const globals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
    CustomEvent: dom.CustomEvent,
    ResizeObserver: dom.ResizeObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const { act, StrictMode, useRef } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useThemeStore } = await import("@/stores/use-theme-store");
const { useActiveTheme, useCanvasThemeStore } = await import("@/stores/canvas/use-canvas-theme-store");
const { CanvasViewport } = await import("@/components/canvas/canvas-viewport");
const { canvasAppearanceForPreset, updateCustomCanvasAppearance } = await import("@/lib/canvas/canvas-appearance");
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
const viewport = { x: 137, y: -64, k: 1.25 };
const viewportCommits: ViewportTransform[] = [];
const onViewportChange = (next: ViewportTransform) => viewportCommits.push(next);

function ActiveTheme({ consumer }: { consumer: string }) {
    return <output data-theme-consumer={consumer}>{useActiveTheme()}</output>;
}

function Editor({ appearance }: { appearance: CanvasAppearance }) {
    const containerRef = useRef<HTMLDivElement>(null);
    return (
        <section>
            <ActiveTheme consumer="toolbar" />
            <ActiveTheme consumer="popover" />
            <CanvasViewport containerRef={containerRef} viewport={viewport} appearance={appearance} onViewportChange={onViewportChange}>
                <div data-node-id="document-content">作品内容保持原位</div>
            </CanvasViewport>
        </section>
    );
}

function Harness({ editor, appearance }: { editor: boolean; appearance: CanvasAppearance }) {
    return (
        <StrictMode>
            <ActiveTheme consumer="workspace" />
            {editor ? <Editor appearance={appearance} /> : null}
        </StrictMode>
    );
}

function savedPreferences() {
    return {
        workspace: localStorage.getItem("yingce:theme_store"),
        canvas: localStorage.getItem("yingce:canvas-theme"),
    };
}

beforeEach(() => {
    localStorage.clear();
    useThemeStore.setState({ theme: "light" });
    useCanvasThemeStore.setState({ theme: "light" });
    viewportCommits.length = 0;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    useThemeStore.setState({ theme: "light" });
    useCanvasThemeStore.setState({ theme: "light" });
    localStorage.clear();
});

afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

const render = async (editor: boolean, appearance: CanvasAppearance) => act(async () => root.render(<Harness editor={editor} appearance={appearance} />));
const activeThemes = () => Array.from(host.querySelectorAll("[data-theme-consumer]"), (element) => element.textContent);

function stageSnapshot() {
    const stage = host.querySelector<HTMLElement>("[data-canvas-viewport]");
    const world = host.querySelector<HTMLElement>("[data-canvas-world-layer]");
    const grid = host.querySelector<HTMLElement>("[data-canvas-grid-layer]");
    expect(stage).not.toBeNull();
    expect(world).not.toBeNull();
    expect(grid).not.toBeNull();
    expect(stage!.style.background).not.toBe("");
    return {
        background: stage!.style.background,
        worldTransform: world!.style.transform,
        scale: stage!.style.getPropertyValue("--canvas-live-scale"),
        gridImage: grid!.style.backgroundImage,
        gridSize: grid!.style.backgroundSize,
        gridTransform: grid!.style.transform,
        content: host.querySelector("[data-node-id]")?.textContent,
    };
}

for (const appearanceMode of ["preset", "custom"] as const) {
    test.each(["light", "dark"] as const)(`工作台 %s：编辑器实时跟随全局主题，退出与恢复偏好不回退，${appearanceMode} 底色与视口不变`, async (workspaceTheme) => {
        const canvasTheme = workspaceTheme === "light" ? "dark" : "light";
        const preset = canvasAppearanceForPreset(canvasTheme === "dark" ? "slate" : "mint");
        const appearance = appearanceMode === "preset" ? preset : updateCustomCanvasAppearance(preset, { backgroundColor: "#C4C8DA", gridColor: "#64748B", backgroundBrightness: 0, gridOpacity: 21 }, canvasTheme);
        const appearanceBefore = structuredClone(appearance);
        useThemeStore.getState().setTheme(workspaceTheme);
        useCanvasThemeStore.getState().setTheme(canvasTheme);
        const storedBefore = savedPreferences();
        await render(false, appearance);
        expect(activeThemes()).toEqual([workspaceTheme]);

        await render(true, appearance);
        expect(activeThemes()).toEqual([workspaceTheme, workspaceTheme, workspaceTheme]);
        const stageBefore = stageSnapshot();
        expect(savedPreferences()).toEqual(storedBefore);

        const nextTheme = workspaceTheme === "light" ? "dark" : "light";
        await act(async () => useThemeStore.getState().setTheme(nextTheme));
        expect(activeThemes()).toEqual([nextTheme, nextTheme, nextTheme]);
        expect(useCanvasThemeStore.getState().theme).toBe(canvasTheme);
        expect(savedPreferences().canvas).toBe(storedBefore.canvas);
        expect(JSON.parse(localStorage.getItem("yingce:canvas-theme")!).state).toEqual({ theme: canvasTheme });
        expect(appearance).toEqual(appearanceBefore);
        expect(stageSnapshot()).toEqual(stageBefore);
        expect(viewportCommits).toEqual([]);

        await render(false, appearance);
        expect(activeThemes()).toEqual([nextTheme]);
        expect(useThemeStore.getState().theme).toBe(nextTheme);
        expect(savedPreferences().canvas).toBe(storedBefore.canvas);

        const storedAfter = savedPreferences();
        await act(async () => root.unmount());
        root = createRoot(host);
        useThemeStore.setState({ theme: workspaceTheme });
        useCanvasThemeStore.setState({ theme: workspaceTheme });
        localStorage.setItem("yingce:theme_store", storedAfter.workspace!);
        localStorage.setItem("yingce:canvas-theme", storedAfter.canvas!);
        await useThemeStore.persist.rehydrate();
        await useCanvasThemeStore.persist.rehydrate();

        await render(true, appearance);
        expect(activeThemes()).toEqual([nextTheme, nextTheme, nextTheme]);
        expect(useThemeStore.getState().theme).toBe(nextTheme);
        expect(useCanvasThemeStore.getState().theme).toBe(canvasTheme);
        expect(savedPreferences()).toEqual(storedAfter);
        expect(appearance).toEqual(appearanceBefore);
        expect(stageSnapshot()).toEqual(stageBefore);
        expect(viewportCommits).toEqual([]);
    });
}
