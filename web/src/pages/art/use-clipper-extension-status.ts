import { useEffect, useState } from "react";

const MANUAL_CONFIRMED_KEY = "yingce:art:clipper-ext-confirmed";

function readClipperExtVersion(): string {
    if (typeof document === "undefined") return "";
    const attr = document.documentElement.getAttribute("data-yingce-clipper")?.trim();
    if (attr) return attr;
    try {
        return localStorage.getItem(MANUAL_CONFIRMED_KEY)?.trim() || "";
    } catch {
        return "";
    }
}

export function markClipperExtensionConfirmed(version = "已启用"): void {
    try {
        localStorage.setItem(MANUAL_CONFIRMED_KEY, version);
    } catch {
        /* ignore */
    }
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("yingce:clipper-manual-confirm", { detail: version }));
    }
}

export function clearClipperExtensionConfirmed(): void {
    try {
        localStorage.removeItem(MANUAL_CONFIRMED_KEY);
    } catch {
        /* ignore */
    }
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("yingce:clipper-manual-confirm", { detail: "" }));
    }
}

/**
 * Detects whether the 影策 Chrome/Edge Clipper extension is active on the current page
 * via DOM marker (`data-yingce-clipper`), `postMessage` handshake, or user confirmation.
 */
export function useClipperExtensionStatus(): { installed: boolean; version: string; autoDetected: boolean } {
    const [detectedVersion, setDetectedVersion] = useState<string>(() => (typeof document !== "undefined" ? document.documentElement.getAttribute("data-yingce-clipper")?.trim() || "" : ""));
    const [manualVersion, setManualVersion] = useState<string>(() => readClipperExtVersion());

    useEffect(() => {
        if (typeof window === "undefined") return;
        const onMessage = (event: MessageEvent) => {
            const data = event.data as { type?: string; version?: string } | null;
            if (data?.type === "yingce:clipper-installed" && data.version) {
                setDetectedVersion(data.version);
            }
        };
        const onManual = (event: Event) => {
            setManualVersion(String((event as CustomEvent<string>).detail || ""));
        };
        window.addEventListener("message", onMessage);
        window.addEventListener("yingce:clipper-manual-confirm", onManual);
        window.postMessage({ type: "yingce:clipper-ping" }, "*");
        const checkAttr = document.documentElement.getAttribute("data-yingce-clipper")?.trim();
        if (checkAttr) setDetectedVersion(checkAttr);
        return () => {
            window.removeEventListener("message", onMessage);
            window.removeEventListener("yingce:clipper-manual-confirm", onManual);
        };
    }, []);

    const version = detectedVersion || manualVersion;
    return {
        installed: Boolean(version),
        version: detectedVersion || manualVersion,
        autoDetected: Boolean(detectedVersion),
    };
}
