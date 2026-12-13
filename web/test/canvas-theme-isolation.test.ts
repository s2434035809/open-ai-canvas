import { afterEach, describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { useThemeStore } from "../src/stores/use-theme-store";
import { useCanvasThemeStore } from "../src/stores/canvas/use-canvas-theme-store";

const workspaceBefore = useThemeStore.getState().theme;
const canvasBefore = useCanvasThemeStore.getState().theme;
afterEach(() => {
    useThemeStore.setState({ theme: workspaceBefore });
    useCanvasThemeStore.setState({ theme: canvasBefore });
});

describe("canvas theme ownership", () => {
    test("default workspace aliases share the white semantic background", async () => {
        const css = await Bun.file(new URL("../src/styles/globals.css", import.meta.url)).text();
        expect(css.match(/--background:\s*(#[a-f0-9]+);/i)?.[1].toUpperCase()).toBe("#FFFFFF");
        expect(css).toContain("--user-page-bg: var(--background)");
        expect(css).not.toContain("--workspace-canvas: #f4f4f5");
        expect(css).toContain("--background: #0f0f11");
        expect(css).toContain("--user-page-bg: #151517");
    });

    test("canvas background defaults to black while allowing an explicit light tone", () => {
        expect(useCanvasThemeStore.getInitialState().theme).toBe("dark");
        useCanvasThemeStore.getState().setTheme("light");
        expect(useCanvasThemeStore.getState().theme).toBe("light");
    });
    test("editing the canvas background never mutates the workspace UI preference", () => {
        useThemeStore.setState({ theme: "light" });
        useCanvasThemeStore.getState().setTheme("dark");
        expect(useThemeStore.getState().theme).toBe("light");
        expect(useCanvasThemeStore.getState().theme).toBe("dark");
    });
    test("workspace switches cannot change canvas preference", () => {
        useCanvasThemeStore.setState({ theme: "light" });
        useThemeStore.getState().setTheme("dark");
        expect(useCanvasThemeStore.getState().theme).toBe("light");
    });
    test("rejects malformed canvas themes", () => {
        useCanvasThemeStore.setState({ theme: "light" });
        useCanvasThemeStore.getState().setTheme("invalid" as "light");
        expect(useCanvasThemeStore.getState().theme).toBe("light");
    });
    test("persistence source contract excludes transient route state", async () => {
        const source = await Bun.file(new URL("../src/stores/canvas/use-canvas-theme-store.ts", import.meta.url)).text();
        expect(source).toContain("partialize: ({ theme }) => ({ theme })");
    });
    test("主页与编辑器共用实时 UI 主题，离开和重新读取偏好后仍保持选择，作品底色不变", () => {
        const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/canvas-theme-scope.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 60_000 });
        expect(result.exitCode, new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr)).toBe(0);
    }, 65_000);
});
