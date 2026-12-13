import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ThemeName } from "@/stores/use-theme-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { DEFAULT_CANVAS_COLOR_THEME } from "@/lib/canvas-theme";

type CanvasThemeStore = { theme: ThemeName; setTheme: (theme: ThemeName) => void };

/** 作品底色独立保存，不覆盖侧栏、工具栏和浮层使用的全局界面主题。 */
export const useCanvasThemeStore = create<CanvasThemeStore>()(
    persist(
        (set) => ({ theme: DEFAULT_CANVAS_COLOR_THEME, setTheme: (theme) => { if (theme === "light" || theme === "dark") set({ theme }); } }),
        {
            name: "yingce:canvas-theme",
            partialize: ({ theme }) => ({ theme }),
            merge: (persisted, current) => {
                const theme = (persisted as Partial<CanvasThemeStore> | null)?.theme;
                return { ...current, theme: theme === "light" || theme === "dark" ? theme : DEFAULT_CANVAS_COLOR_THEME };
            },
        },
    ),
);

export function useActiveTheme() {
    return useThemeStore((state) => state.theme);
}
