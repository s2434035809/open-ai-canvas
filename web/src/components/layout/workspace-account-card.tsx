import { useState } from "react";
import { Button, Popover } from "antd";
import { Bell, ChevronRight, Coins, Gift, Globe, LogOut, MessageSquarePlus, Palette, RefreshCw, Settings, ShieldCheck } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { currentLocale, switchLocale } from "@/i18n";
import { SUPPORTED_LOCALES } from "@/i18n/locales";
import { useWalletBalance } from "@/hooks/use-wallet-balance";
import { useWorkspaceLogout } from "@/hooks/use-workspace-logout";
import { useUserStore } from "@/stores/use-user-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { TopbarFeedbackButton } from "@/components/feedback/topbar-feedback-button";
import { SystemAnnouncementCenter } from "@/components/layout/system-announcement-center";
import { UserAvatar } from "./user-avatar";
import { UserGroupAvatarRing, UserGroupBadge } from "./user-group-badge";
import "./workspace-account-card.css";

/** 同一账户卡片用于顶部和侧栏左下角弹出菜单（1:1 复刻参考网站深色会员头部 + 白色充值按钮 + 悬停子菜单）。 */
export function WorkspaceAccountCard({ onWallet, onNavigate, onSpaceCredits }: { onWallet: () => void; onNavigate: () => void; onSpaceCredits?: () => void }) {
    const user = useUserStore((state) => state.user);
    const creditsEnabled = useUserStore((state) => state.features.creditsEnabled);
    const referralAvailable = useUserStore((state) => state.referralAvailable);
    const { availableMicrocredits, account, refreshing, refresh } = useWalletBalance(user?.id, creditsEnabled);
    const { handleLogout, loggingOut } = useWorkspaceLogout();
    const theme = useThemeStore((state) => state.theme);
    const setTheme = useThemeStore((state) => state.setTheme);
    const { t } = useTranslation();
    const [autoThemeActive, setAutoThemeActive] = useState(false);

    if (!user) return null;
    const name = user.displayName || user.username;
    const accountLabel = user.email || `@${user.username}`;
    const activeLocale = currentLocale();
    const currentLanguageLabel = SUPPORTED_LOCALES.find((locale) => locale.code === activeLocale)?.label;
    const formatCompact = (value: number) => (value / 1_000_000).toLocaleString(activeLocale, { maximumFractionDigits: 2 });
    const balance = availableMicrocredits === null ? null : formatCompact(availableMicrocredits);
    const loadingBalance = balance === null && refreshing;
    const isDark = theme === "dark";
    const poolParts: string[] = [];
    if (account && ((account.imageAvailableMicrocredits || 0) > 0 || (account.videoAvailableMicrocredits || 0) > 0)) {
        poolParts.push(`通用 ${formatCompact(account.availableMicrocredits)}`);
        if ((account.imageAvailableMicrocredits || 0) > 0) poolParts.push(`图片 ${formatCompact(account.imageAvailableMicrocredits || 0)}`);
        if ((account.videoAvailableMicrocredits || 0) > 0) poolParts.push(`视频 ${formatCompact(account.videoAvailableMicrocredits || 0)}`);
    }

    const applyThemeOption = (opt: "light" | "dark" | "auto") => {
        if (opt === "auto") {
            setAutoThemeActive(true);
            const prefersDark = typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
            setTheme(prefersDark ? "dark" : "light");
            return;
        }
        setAutoThemeActive(false);
        setTheme(opt);
    };

    const currentAppearanceLabel = autoThemeActive ? "自动" : isDark ? "深色" : "浅色";

    const appearanceSubmenu = (
        <div className="workspace-account-submenu-portal" role="menu" aria-label="选择外观">
            <button type="button" role="menuitemradio" aria-checked={!autoThemeActive && !isDark} className={`workspace-account-submenu-item ${!autoThemeActive && !isDark ? "is-active" : ""}`} onClick={() => applyThemeOption("light")}>
                浅色
            </button>
            <button type="button" role="menuitemradio" aria-checked={!autoThemeActive && isDark} className={`workspace-account-submenu-item ${!autoThemeActive && isDark ? "is-active" : ""}`} onClick={() => applyThemeOption("dark")}>
                深色
            </button>
            <button type="button" role="menuitemradio" aria-checked={autoThemeActive} className={`workspace-account-submenu-item ${autoThemeActive ? "is-active" : ""}`} onClick={() => applyThemeOption("auto")}>
                自动
            </button>
        </div>
    );

    const languageSubmenu = (
        <div className="workspace-account-submenu-portal" role="menu" aria-label="选择语言">
            {SUPPORTED_LOCALES.map((locale) => (
                <button
                    key={locale.code}
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeLocale === locale.code}
                    className={`workspace-account-submenu-item ${activeLocale === locale.code ? "is-active" : ""}`}
                    onClick={() => switchLocale(locale.code)}
                >
                    {locale.label}
                </button>
            ))}
        </div>
    );

    return (
        <section className="workspace-account-card" aria-label={t("shell.account.region")}>
            {/* 1:1 Miora Always-Dark Hero Member Header */}
            <header className="workspace-account-card-hero">
                <div className="workspace-account-card-hero-top">
                    <UserGroupAvatarRing>
                        <UserAvatar user={user} className="workspace-account-card-avatar" />
                    </UserGroupAvatarRing>
                    <UserGroupBadge />
                </div>
                <div className="workspace-account-card-hero-identity">
                    <strong title={name}>{name}</strong>
                    <span title={accountLabel}>{accountLabel}</span>
                </div>
                {creditsEnabled ? (
                    <div className="workspace-account-card-hero-credits">
                        <button type="button" className="workspace-account-card-hero-credits-row" disabled={loadingBalance} aria-busy={loadingBalance} onClick={balance === null ? () => void refresh() : onWallet}>
                            <span className="workspace-account-card-hero-balance">
                                <strong>{balance ?? "—"}</strong>
                                <span>积分</span>
                                {balance === null ? <RefreshCw className={refreshing ? "motion-safe:animate-spin" : undefined} aria-hidden /> : <ChevronRight aria-hidden />}
                            </span>
                            <span className="workspace-account-card-hero-plan">{user.role === "admin" ? "Pro" : "Free"}</span>
                        </button>
                        <div className="workspace-account-card-hero-bar" aria-hidden="true">
                            <span />
                        </div>
                        <button type="button" className="workspace-account-card-hero-cta" onClick={onWallet}>
                            <Coins aria-hidden />
                            <span>{t("shell.account.topup")}</span>
                        </button>
                        {poolParts.length ? <span className="truncate text-[11px] text-white/60">{poolParts.join(" · ")}</span> : null}
                    </div>
                ) : null}
            </header>

            <nav className="workspace-account-card-actions" aria-label={t("shell.account.actions")}>
                {onSpaceCredits ? (
                    <button type="button" className="workspace-topbar-account-space-credits" onClick={onSpaceCredits}>
                        <Coins aria-hidden />
                        <span>查看各空间额度</span>
                        <ChevronRight className="workspace-account-card-row-arrow ml-auto" aria-hidden />
                    </button>
                ) : null}
                <Link to="/settings?section=profile" onClick={onNavigate}>
                    <Settings aria-hidden />
                    <span>{t("shell.account.settings")}</span>
                </Link>

                {/* Hover Submenu Portal: 外观 */}
                <Popover placement="rightBottom" trigger={["hover", "click"]} arrow={false} mouseEnterDelay={0.05} mouseLeaveDelay={0.15} classNames={{ root: "workspace-account-submenu-popover" }} content={appearanceSubmenu}>
                    <button type="button" className="workspace-account-card-row-btn" aria-haspopup="menu">
                        <Palette aria-hidden />
                        <span>外观</span>
                        <span className="workspace-account-card-row-val">{currentAppearanceLabel}</span>
                        <ChevronRight className="workspace-account-card-row-arrow" aria-hidden />
                    </button>
                </Popover>

                {/* Hover Submenu Portal: 语言 */}
                <Popover placement="rightBottom" trigger={["hover", "click"]} arrow={false} mouseEnterDelay={0.05} mouseLeaveDelay={0.15} classNames={{ root: "workspace-account-submenu-popover" }} content={languageSubmenu}>
                    <button type="button" className="workspace-account-card-row-btn" aria-haspopup="menu">
                        <Globe aria-hidden />
                        <span>语言</span>
                        <span className="workspace-account-card-row-val">{currentLanguageLabel}</span>
                        <ChevronRight className="workspace-account-card-row-arrow" aria-hidden />
                    </button>
                </Popover>

                <div className="workspace-account-card-utility-row">
                    <div className="workspace-account-card-utility-item">
                        <Bell className="size-4 opacity-70" aria-hidden />
                        <span>通知公告</span>
                        <span className="ml-auto">
                            <SystemAnnouncementCenter userId={user.id} className="workspace-account-card-inline-trigger" autoOpen={false} />
                        </span>
                    </div>
                    <div className="workspace-account-card-utility-item">
                        <MessageSquarePlus className="size-4 opacity-70" aria-hidden />
                        <span>问题反馈</span>
                        <span className="ml-auto">
                            <TopbarFeedbackButton />
                        </span>
                    </div>
                </div>
                {referralAvailable ? (
                    <Link to="/referral" onClick={onNavigate}>
                        <Gift aria-hidden />
                        <span>{t("shell.account.referral")}</span>
                    </Link>
                ) : null}
                {user.role === "admin" ? (
                    <Link to="/admin" onClick={onNavigate}>
                        <ShieldCheck aria-hidden />
                        <span>{t("shell.account.adminConsole")}</span>
                    </Link>
                ) : null}
                <Button danger type="text" icon={<LogOut aria-hidden />} loading={loggingOut} onClick={() => void handleLogout()}>
                    {t("shell.account.logout")}
                </Button>
            </nav>
        </section>
    );
}
