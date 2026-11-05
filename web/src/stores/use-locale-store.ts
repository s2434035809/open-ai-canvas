import { create } from "zustand";
import { persist } from "zustand/middleware";

import { detectInitialLocale, isAppLocale, writeWindowLocale, type AppLocale } from "@/i18n/locales";

type LocaleStore = {
    locale: AppLocale;
    setLocale: (locale: AppLocale) => void;
};

/** 界面语言是本设备的小型偏好，保存在 localStorage；首次访问按浏览器语言选择。 */
export const useLocaleStore = create<LocaleStore>()(
    persist(
        (set) => ({
            locale: detectInitialLocale(),
            // 写入前校验，防止非法值经同步或旧数据进入 i18next。
            setLocale: (next) =>
                set((state) => {
                    if (!isAppLocale(next) || next === state.locale) return state;
                    // 同步到 window.name：DX OS 沙箱里的 localStorage 跨 reload 不可靠。
                    writeWindowLocale(next);
                    return { locale: next };
                }),
        }),
        {
            name: "yingce:locale",
            merge: (persisted, current) => {
                const stored = (persisted || {}) as Partial<LocaleStore>;
                if (!isAppLocale(stored.locale)) return current;
                writeWindowLocale(stored.locale);
                return { ...current, locale: stored.locale };
            },
        },
    ),
);
