import { createContext, useContext } from "react";

export type MonaGlobalView = "home" | "showcase" | "references" | "assets" | "projects";

export type MonaShellContextValue = {
    railSlotEl: HTMLElement | null;
    openGlobalView: (view: MonaGlobalView) => void;
    activeGlobalView: MonaGlobalView | null;
    setRailCompact: (compact: boolean) => void;
    closeGlobalView: () => void;
};

export const MonaShellContext = createContext<MonaShellContextValue | null>(null);

export function useMonaShell() {
    return useContext(MonaShellContext);
}
