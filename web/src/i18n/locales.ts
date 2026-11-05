/** 界面支持的语言。code 同时用作 i18next 语言、<html lang> 和 Intl 区域设置。 */
// label 是各语言的自称（看不懂当前语言也能找回来），short 用于顶栏按钮，english 作为副标题。
export const SUPPORTED_LOCALES = [
    { code: "zh-CN", label: "简体中文", short: "中文", english: "Chinese (Simplified)" },
    { code: "en-US", label: "English", short: "EN", english: "English" },
    { code: "fr-FR", label: "Français", short: "FR", english: "French" },
    { code: "de-DE", label: "Deutsch", short: "DE", english: "German" },
    { code: "ja-JP", label: "日本語", short: "日本語", english: "Japanese" },
    { code: "ko-KR", label: "한국어", short: "한국어", english: "Korean" },
] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number]["code"];

export const DEFAULT_LOCALE: AppLocale = "zh-CN";

declare global {
    interface Window {
        /** DX OS 注入 dxos-bootstrap.js 时设置的标记：当前页面运行在不透明源沙箱 iframe 里。 */
        __YINGCE_DXOS__?: boolean;
    }
}

export function isAppLocale(value: unknown): value is AppLocale {
    return SUPPORTED_LOCALES.some((locale) => locale.code === value);
}

/** 把浏览器语言（如 en、ja-JP、zh-TW）映射到支持的语言；按语言主标签匹配，匹配不到返回 undefined。 */
export function matchAppLocale(value: string | undefined | null): AppLocale | undefined {
    const normalized = (value || "").trim().toLowerCase();
    if (!normalized) return undefined;
    const exact = SUPPORTED_LOCALES.find((locale) => locale.code.toLowerCase() === normalized);
    if (exact) return exact.code;
    const primary = normalized.split(/[-_]/)[0];
    return SUPPORTED_LOCALES.find((locale) => locale.code.toLowerCase().split("-")[0] === primary)?.code;
}

/**
 * DX OS 的第三方应用 iframe 不带 allow-same-origin，localStorage 会抛 SecurityError 并被
 * dxos-bootstrap.js 换成内存实现，整页刷新后偏好就没了。window.name 属于浏览上下文而不是
 * 文档源，跨同 iframe 的 reload 仍会保留，因此把语言偏好同时镜像到这里。
 */
const WINDOW_NAME_LOCALE = /(?:^|&)yingce:locale=([^&]*)/;

export function readWindowLocale(): AppLocale | undefined {
    if (typeof window === "undefined" || typeof window.name !== "string") return undefined;
    const matched = window.name.match(WINDOW_NAME_LOCALE);
    if (!matched) return undefined;
    let value: string;
    try {
        value = decodeURIComponent(matched[1]);
    } catch {
        value = matched[1];
    }
    return isAppLocale(value) ? value : undefined;
}

export function writeWindowLocale(locale: AppLocale): void {
    if (typeof window === "undefined") return;
    // 保留 window.name 里其他用途的内容，只替换本应用的偏好段。
    const rest = (typeof window.name === "string" ? window.name : "").replace(WINDOW_NAME_LOCALE, "").replace(/^&+|&+$/g, "");
    window.name = rest ? `${rest}&yingce:locale=${encodeURIComponent(locale)}` : `yingce:locale=${encodeURIComponent(locale)}`;
}

/** 首次访问时按浏览器语言偏好选择界面语言，都不支持时回退简体中文。 */
export function detectBrowserLocale(languages: readonly string[] | undefined = typeof navigator === "undefined" ? undefined : navigator.languages): AppLocale {
    for (const language of languages || []) {
        const matched = matchAppLocale(language);
        if (matched) return matched;
    }
    return DEFAULT_LOCALE;
}

/**
 * 初始化语言：先用手动选择（window.name，刷新后仍有效），再按浏览器语言。
 * DX OS 宿主进程固定带 --lang=en-US，直接按 navigator 检测会让中文应用首次进入即变英文，
 * 所以嵌入 DX OS 时首次进入固定简体中文。
 */
export function detectInitialLocale(languages: readonly string[] | undefined = typeof navigator === "undefined" ? undefined : navigator.languages): AppLocale {
    const remembered = readWindowLocale();
    if (remembered) return remembered;
    if (typeof window !== "undefined" && window.__YINGCE_DXOS__) return DEFAULT_LOCALE;
    return detectBrowserLocale(languages);
}
