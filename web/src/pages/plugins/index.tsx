import { App, Button, Dropdown, Input, Modal, Typography } from "antd";
import { AudioLines, CheckCircle2, ChevronRight, CreditCard, ExternalLink, Film, FolderOpen, Image as ImageIcon, MessageSquareText, MoreHorizontal, PlugZap, RefreshCw, Settings2, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router";

import { ToolsHubTopBar } from "@/components/layout/tools-hub-top-bar";
import { ProtocolUpstreamTag } from "@/components/protocol-upstream-tag";
import { ListSearchInput } from "@/components/ui/base/list-search-input";
import { Select } from "@/components/ui/base/select";
import { Switch } from "@/components/ui/base/switch";
import { Tooltip } from "@/components/ui/base/tooltip";
import { EmptyState } from "@/components/ui/product/empty-state";
import "@/lib/plugins/builtin";
import { EAGLE_PLUGIN_ID } from "@/lib/plugins/builtin/eagle";
import { PROMPT_OPTIMIZER_PLUGIN_ID } from "@/lib/plugins/builtin/prompt-optimizer";
import { RUNNINGHUB_PLUGIN_ID } from "@/lib/plugins/builtin/workflows";
import { DESIGN_STUDIO_PLUGIN_ID } from "@/lib/plugins/design-studio-registry";
import { isOfficialApplicationPluginId } from "@/lib/plugins/official-applications";
import { listRegisteredPlugins } from "@/lib/plugins/plugin-registry";
import { pluginMatchesSearch } from "@/lib/plugins/plugin-search";
import type { PluginManifest, RegisteredPlugin } from "@/lib/plugins/plugin-types";
import { protocolUpstreamKind, protocolUpstreamLabels, type ProtocolUpstreamKind } from "@/lib/plugins/protocol-upstream";
import { cn } from "@/lib/utils";
import "@/pages/skills/skills-miora.css";
import { getEagleLibrary, type EagleFolder } from "@/services/api/eagle";
import { fetchPlugins, setUserPluginEnabled, type BackendPlugin, type PluginState } from "@/services/api/plugins";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { usePluginStore } from "@/stores/use-plugin-store";
import { useUserStore } from "@/stores/use-user-store";

import { PluginDetailsModal } from "./plugin-documentation-modals";
import "./plugins.css";

const categoryLabels: Record<string, string> = {
    provider: "模型渠道",
    "payment-provider": "支付协议",
    "canvas-node": "画布节点",
    workflow: "工作流",
    transform: "媒体转换",
    "asset-source": "素材来源",
    "ai-capability": "AI 能力",
    "usage-observer": "用量观察",
    agent: "智能体",
    "import-export": "导入导出",
};

const surfaceLabels: Record<string, string> = {
    node: "画布节点",
    fullscreen: "全屏工作台",
    hybrid: "混合接入",
    "asset-source": "素材库",
};

const permissionLabels: Record<string, string> = {
    "canvas.read": "读取画布",
    "canvas.write": "修改画布",
    "asset.read": "读取素材",
    "asset.search": "搜索素材",
    "asset.import": "导入素材",
    "asset.upload": "上传素材",
    "generation.run": "调用生成",
    "ai.text": "调用已配置的文本/视觉理解模型",
    "media.read": "读取输入媒体",
    "external.open": "打开外部详情",
};

const protocolSectionMeta = [
    { key: "text", label: "文本协议", description: "对话、推理与流式响应", icon: MessageSquareText, accent: "#3b82f6" },
    { key: "image", label: "图片协议", description: "生成、编辑与参考图", icon: ImageIcon, accent: "#f97316" },
    { key: "video", label: "视频协议", description: "视频生成与媒体处理", icon: Film, accent: "#a855f7" },
    { key: "audio", label: "音频协议", description: "语音与异步音频任务", icon: AudioLines, accent: "#10b981" },
    { key: "payment", label: "支付协议", description: "支付、查单、关单与对账", icon: CreditCard, accent: "#eab308" },
] as const;

type PluginScope = "all" | "enabled" | "disabled" | "trusted";
type EnabledShelfFilter = "all" | "other" | "protocol";

export default function PluginsPage() {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const brandName = useAppearanceStore((state) => state.appearance.brandName);
    const user = useUserStore((state) => state.user);
    const features = useUserStore((state) => state.features);
    const installations = usePluginStore((state) => state.installations);
    const ensurePlugin = usePluginStore((state) => state.ensurePlugin);
    const setEnabled = usePluginStore((state) => state.setEnabled);
    const setRuntimeStatuses = usePluginStore((state) => state.setRuntimeStatuses);
    const setPluginStates = usePluginStore((state) => state.setPluginStates);
    const pluginStates = usePluginStore((state) => state.pluginStates);
    const updateConfig = usePluginStore((state) => state.updateConfig);
    const builtinPlugins = useMemo(() => listRegisteredPlugins(), []);
    const [backendPlugins, setBackendPlugins] = useState<BackendPlugin[]>([]);
    const [backendPluginsLoading, setBackendPluginsLoading] = useState(false);
    const [settingsPluginId, setSettingsPluginId] = useState<string | null>(null);
    const [detailsPluginId, setDetailsPluginId] = useState<string | null>(null);
    const [detailsRestoreFocus, setDetailsRestoreFocus] = useState(false);
    const [search, setSearch] = useState("");
    const [scope, setScope] = useState<PluginScope>("all");
    const [enabledShelfFilter, setEnabledShelfFilter] = useState<EnabledShelfFilter>("all");
    const [categoryFilter, setCategoryFilter] = useState("all");
    const [upstreamFilter, setUpstreamFilter] = useState<"all" | ProtocolUpstreamKind>("all");
    const [eagleBaseUrl, setEagleBaseUrl] = useState("http://localhost:41595");
    const [eagleAutoUploadGenerated, setEagleAutoUploadGenerated] = useState(false);
    const [eagleGeneratedFolderId, setEagleGeneratedFolderId] = useState("");
    const [eagleFolders, setEagleFolders] = useState<EagleFolder[]>([]);
    const [eagleFoldersLoading, setEagleFoldersLoading] = useState(false);
    const [eagleFoldersError, setEagleFoldersError] = useState("");
    const [savingPluginIds, setSavingPluginIds] = useState<Set<string>>(() => new Set());
    const backendPluginRequest = useRef(0);
    const accountRequest = useRef(0);
    const pendingToggles = useRef(new Set<string>());

    useEffect(() => {
        for (const plugin of builtinPlugins) ensurePlugin(plugin.manifest);
    }, [builtinPlugins, ensurePlugin]);

    const reloadBackendPlugins = async () => {
        const request = ++backendPluginRequest.current;
        const userId = useUserStore.getState().user?.id;
        const isCurrentRequest = () => request === backendPluginRequest.current && useUserStore.getState().user?.id === userId;
        setBackendPluginsLoading(true);
        try {
            const result = await fetchPlugins();
            if (!isCurrentRequest()) return;
            const nextPlugins = Array.isArray(result.plugins) ? result.plugins : [];
            const nextStates = result.states || {};
            for (const plugin of nextPlugins) ensurePlugin(plugin.manifest);
            setBackendPlugins(nextPlugins);
            setPluginStates(nextStates);
        } catch (error) {
            if (!isCurrentRequest()) return;
            message.error(error instanceof Error ? error.message : "读取插件中心失败");
            setBackendPlugins([]);
            setPluginStates({});
        } finally {
            if (isCurrentRequest()) setBackendPluginsLoading(false);
        }
    };

    useEffect(() => {
        accountRequest.current += 1;
        pendingToggles.current.clear();
        setSavingPluginIds(new Set());
        setBackendPlugins([]);
        setPluginStates({});
        void reloadBackendPlugins();
        return () => {
            backendPluginRequest.current += 1;
            accountRequest.current += 1;
        };
    }, [user?.id]);

    const remotePlugins = useMemo(() => backendPlugins.map(toRegisteredPlugin), [backendPlugins]);
    const registeredPlugins = useMemo(() => {
        const byId = new Map(builtinPlugins.map((plugin) => [plugin.manifest.id, plugin]));
        for (const plugin of remotePlugins) byId.set(plugin.manifest.id, plugin);
        return [...byId.values()];
    }, [builtinPlugins, remotePlugins]);
    const backendPluginById = useMemo(() => new Map(backendPlugins.map((plugin) => [plugin.manifest.id, plugin])), [backendPlugins]);

    const eagle = installations.find((item) => item.manifest.id === EAGLE_PLUGIN_ID);

    useEffect(() => {
        const configured = eagle?.config.baseUrl;
        if (typeof configured === "string" && configured.trim()) setEagleBaseUrl(configured);
        const autoUpload = eagle?.config.autoUploadGenerated;
        setEagleAutoUploadGenerated(autoUpload === true || autoUpload === "true");
        const folderId = eagle?.config.generatedFolderId;
        setEagleGeneratedFolderId(typeof folderId === "string" ? folderId : "");
    }, [eagle?.config.baseUrl, eagle?.config.autoUploadGenerated, eagle?.config.generatedFolderId]);

    const visiblePlugins = useMemo(
        () =>
            registeredPlugins.filter(
                (plugin) =>
                    plugin.manifest.id !== DESIGN_STUDIO_PLUGIN_ID &&
                    (user?.role === "admin" || features.systemPluginsVisibleToUsers || backendPluginById.get(plugin.manifest.id)?.management?.kind === "application" || isOfficialApplicationPluginId(plugin.manifest.id)),
            ),
        [backendPluginById, features.systemPluginsVisibleToUsers, registeredPlugins, user?.role],
    );

    const isPluginEnabled = (plugin: RegisteredPlugin) => pluginStates[plugin.manifest.id]?.effectiveEnabled === true;

    const scopeCounts = useMemo(() => {
        let enabled = 0;
        let disabled = 0;
        let trusted = 0;
        for (const plugin of visiblePlugins) {
            if (isPluginEnabled(plugin)) enabled += 1;
            else disabled += 1;
            if (plugin.manifest.trusted) trusted += 1;
        }
        return { all: visiblePlugins.length, enabled, disabled, trusted };
    }, [pluginStates, visiblePlugins]);

    const categoryCounts = useMemo(() => {
        const counts: Record<string, number> = { all: visiblePlugins.length, text: 0, image: 0, video: 0, audio: 0, payment: 0, other: 0 };
        for (const plugin of visiblePlugins) {
            for (const section of protocolSectionMeta) {
                if (pluginMatchesCategory(plugin.manifest, section.key)) counts[section.key] += 1;
            }
            if (pluginMatchesCategory(plugin.manifest, "other")) counts.other += 1;
        }
        return counts;
    }, [visiblePlugins]);

    const hasProviderPlugins = useMemo(() => visiblePlugins.some((plugin) => Boolean(plugin.manifest.contributes?.providers?.length)), [visiblePlugins]);

    const enabledPlugins = useMemo(() => visiblePlugins.filter((plugin) => isPluginEnabled(plugin)), [pluginStates, visiblePlugins]);
    const enabledAppPlugins = useMemo(() => enabledPlugins.filter((plugin) => pluginMatchesCategory(plugin.manifest, "other")), [enabledPlugins]);
    const enabledProtocolPlugins = useMemo(() => enabledPlugins.filter((plugin) => !pluginMatchesCategory(plugin.manifest, "other")), [enabledPlugins]);
    const shelfPlugins = useMemo(() => {
        const list = enabledShelfFilter === "other" ? enabledAppPlugins : enabledShelfFilter === "protocol" ? enabledProtocolPlugins : enabledPlugins;
        return list.slice(0, 3);
    }, [enabledAppPlugins, enabledPlugins, enabledProtocolPlugins, enabledShelfFilter]);

    const filteredPlugins = useMemo(() => {
        return visiblePlugins.filter((plugin) => {
            const enabled = isPluginEnabled(plugin);
            const manifest = plugin.manifest;
            if (!pluginMatchesSearch(manifest, search)) return false;
            if (scope === "enabled" && !enabled) return false;
            if (scope === "disabled" && enabled) return false;
            if (scope === "trusted" && !manifest.trusted) return false;
            if (upstreamFilter !== "all" && (!manifest.contributes?.providers?.length || protocolUpstreamKind(manifest.upstreamKind) !== upstreamFilter)) return false;
            if (categoryFilter !== "all" && !pluginMatchesCategory(manifest, categoryFilter)) return false;
            return true;
        });
    }, [categoryFilter, pluginStates, scope, search, upstreamFilter, visiblePlugins]);

    const activeCategoryPills = useMemo(() => {
        const pills: Array<{ key: string; label: string; count: number; accent: string }> = [];
        if (categoryCounts.other > 0) {
            pills.push({ key: "other", label: "应用插件", count: categoryCounts.other, accent: "#fa7014" });
        }
        for (const section of protocolSectionMeta) {
            if (categoryCounts[section.key] > 0) {
                pills.push({ key: section.key, label: section.label, count: categoryCounts[section.key], accent: section.accent });
            }
        }
        return pills;
    }, [categoryCounts]);

    const settingsPlugin = settingsPluginId ? registeredPlugins.find((plugin) => plugin.manifest.id === settingsPluginId) : undefined;
    const settingsEnabled = settingsPlugin ? pluginStates[settingsPlugin.manifest.id]?.effectiveEnabled === true : false;
    const detailsPlugin = detailsPluginId ? registeredPlugins.find((plugin) => plugin.manifest.id === detailsPluginId) : undefined;

    const hasPluginConfiguration = (plugin: RegisteredPlugin) => Boolean(plugin.manifest.configuration?.fields?.length);
    const canConfigurePlugin = (plugin: RegisteredPlugin) => Boolean(pluginStates[plugin.manifest.id]?.canConfigure) && (hasPluginConfiguration(plugin) || plugin.manifest.id === RUNNINGHUB_PLUGIN_ID);

    const togglePlugin = async (plugin: RegisteredPlugin, enabled: boolean) => {
        const pluginId = plugin.manifest.id;
        if (pendingToggles.current.has(pluginId)) return;
        const userId = useUserStore.getState().user?.id;
        const account = accountRequest.current;
        const isCurrentAccount = () => account === accountRequest.current && useUserStore.getState().user?.id === userId;
        pendingToggles.current.add(pluginId);
        setSavingPluginIds(new Set(pendingToggles.current));
        try {
            const next = await setUserPluginEnabled(pluginId, enabled);
            if (!isCurrentAccount()) return;
            backendPluginRequest.current += 1;
            setBackendPluginsLoading(false);
            ensurePlugin(plugin.manifest);
            setEnabled(pluginId, next.userEnabled);
            setPluginStates({ ...usePluginStore.getState().pluginStates, [next.pluginId]: next });
            if (next.pluginId === RUNNINGHUB_PLUGIN_ID) {
                setRuntimeStatuses({ ...usePluginStore.getState().runtimeStatuses, [next.pluginId]: next.effectiveEnabled ? "enabled" : "disabled" });
            }
            message.success(`${plugin.manifest.name}${enabled ? "已启用" : "已停用"}`);
        } catch (error) {
            if (!isCurrentAccount()) return;
            message.error(error instanceof Error ? error.message : "更新插件状态失败");
        } finally {
            if (isCurrentAccount()) {
                pendingToggles.current.delete(pluginId);
                setSavingPluginIds(new Set(pendingToggles.current));
            }
        }
    };

    const loadEagleFolders = async (url = eagleBaseUrl) => {
        setEagleFoldersLoading(true);
        setEagleFoldersError("");
        try {
            const result = await getEagleLibrary(url.trim().replace(/\/$/, ""));
            setEagleFolders(result.library.folders || []);
        } catch (reason) {
            setEagleFoldersError(reason instanceof Error ? reason.message : "读取 Eagle 文件夹失败");
            setEagleFolders([]);
        } finally {
            setEagleFoldersLoading(false);
        }
    };

    const saveEagleConfig = () => {
        const baseUrl = eagleBaseUrl.trim().replace(/\/$/, "");
        if (!/^https?:\/\//i.test(baseUrl)) {
            message.error("Eagle 地址必须以 http:// 或 https:// 开头");
            return;
        }
        updateConfig(EAGLE_PLUGIN_ID, { baseUrl, autoUploadGenerated: eagleAutoUploadGenerated, generatedFolderId: eagleGeneratedFolderId });
        message.success("Eagle 插件配置已保存");
    };

    const openPluginDetails = (pluginId: string, openedByKeyboard = false) => {
        setDetailsRestoreFocus(openedByKeyboard);
        setDetailsPluginId(pluginId);
    };

    const scopeTabs: Array<{ value: PluginScope; label: string; count: number }> = [
        { value: "all", label: "探索插件", count: scopeCounts.all },
        { value: "enabled", label: "已启用", count: scopeCounts.enabled },
        { value: "disabled", label: "已停用", count: scopeCounts.disabled },
        { value: "trusted", label: "可信插件", count: scopeCounts.trusted },
    ];

    const renderPluginCard = (plugin: RegisteredPlugin, keyPrefix = "") => {
        const installation = installations.find((item) => item.manifest.id === plugin.manifest.id);
        const remote = backendPluginById.get(plugin.manifest.id);
        const enabled = isPluginEnabled(plugin);
        const trusted = Boolean(plugin.manifest.trusted);
        const state = pluginStates[plugin.manifest.id];
        const sourceLabel = pluginSourceLabel(plugin, state);
        const canConfigure = canConfigurePlugin(plugin);
        const meta = pluginVisualMeta(plugin.manifest);
        const SectionIcon = meta.icon;
        const primaryKind = contributionKindsFor(plugin.manifest)[0];
        const kindTag = primaryKind ? (categoryLabels[primaryKind] ?? primaryKind) : meta.label;
        const statusText = !state?.platformAvailable && state?.blockedReason ? state.blockedReason : enabled ? "已启用" : "已停用";
        const menuItems = [
            { key: "detail", label: "查看插件文档" },
            ...(canConfigure ? [{ key: "settings", label: "插件设置" }] : []),
            ...(state?.canToggle ? [{ type: "divider" as const }, { key: "toggle", label: enabled ? "停用插件" : "启用插件", disabled: savingPluginIds.has(plugin.manifest.id) }] : []),
        ];

        return (
            <article key={`${keyPrefix}${plugin.manifest.id}`} className={cn("miora-skill-card miora-plugin-card", enabled && "is-added", trusted && "is-trusted")}>
                <div className="miora-skill-card-top">
                    <button
                        type="button"
                        className="miora-skill-card-title-btn"
                        aria-label={`查看${plugin.manifest.name}文档`}
                        title={plugin.manifest.name}
                        onClick={(event) => {
                            const openedByKeyboard = event.detail === 0;
                            openPluginDetails(plugin.manifest.id, openedByKeyboard);
                            if (!openedByKeyboard) event.currentTarget.blur();
                        }}
                    >
                        <span className="miora-skill-card-title">{plugin.manifest.name}</span>
                        <span className="miora-plugin-version">v{plugin.manifest.version}</span>
                    </button>

                    <div className="miora-skill-card-top-actions">
                        {canConfigure ? (
                            <Tooltip title="插件设置">
                                <button
                                    type="button"
                                    className="miora-skill-icon-btn"
                                    aria-label={`${plugin.manifest.name} 设置`}
                                    aria-expanded={settingsPluginId === plugin.manifest.id}
                                    aria-haspopup="dialog"
                                    onClick={() => setSettingsPluginId(plugin.manifest.id)}
                                >
                                    <Settings2 className="size-3.5" aria-hidden="true" />
                                </button>
                            </Tooltip>
                        ) : null}

                        <Dropdown
                            trigger={["click"]}
                            placement="bottomRight"
                            menu={{
                                items: menuItems,
                                onClick: ({ key }) => {
                                    if (key === "detail") openPluginDetails(plugin.manifest.id);
                                    else if (key === "settings") setSettingsPluginId(plugin.manifest.id);
                                    else if (key === "toggle") void togglePlugin(plugin, !enabled);
                                },
                            }}
                        >
                            <button type="button" className="miora-skill-icon-btn" aria-label={`${plugin.manifest.name} 更多操作`} title="更多操作">
                                <MoreHorizontal className="size-4" aria-hidden="true" />
                            </button>
                        </Dropdown>

                        <Switch
                            className="plugin-state-switch"
                            disabled={!state?.canToggle}
                            loading={savingPluginIds.has(plugin.manifest.id)}
                            checked={enabled}
                            aria-label={`${plugin.manifest.name}，当前${enabled ? "已启用，点击停用" : "已停用，点击启用"}`}
                            title={state?.blockedReason || statusText}
                            onChange={(checked) => void togglePlugin(plugin, checked)}
                        />
                    </div>
                </div>

                <div className="miora-skill-card-body">
                    <div className="miora-skill-card-content">
                        <p className="miora-skill-card-desc" onClick={() => openPluginDetails(plugin.manifest.id)}>
                            {plugin.manifest.description}
                        </p>

                        <div className="miora-skill-card-footer">
                            <div className="miora-skill-card-author">
                                <span role="status" className={cn("miora-plugin-status-pill", enabled && "is-on")}>
                                    <i aria-hidden="true" />
                                    {statusText}
                                </span>
                                <span className="truncate">{sourceLabel}</span>
                                {trusted ? (
                                    <span className="miora-plugin-trusted-chip" title="可信插件">
                                        <ShieldCheck className="size-3" aria-hidden="true" />
                                        可信
                                    </span>
                                ) : null}
                            </div>

                            <div className="miora-skill-card-metrics">
                                {Boolean(plugin.manifest.contributes?.providers?.length) ? <ProtocolUpstreamTag kind={plugin.manifest.upstreamKind} /> : null}
                                <span className="miora-skill-metric-btn">{(plugin.manifest.permissions || []).length} 项能力</span>
                            </div>
                        </div>
                    </div>

                    <div
                        className="miora-skill-cover-wrap miora-plugin-cover"
                        style={{ "--plugin-accent": meta.accent } as CSSProperties}
                        role="button"
                        tabIndex={0}
                        aria-label={`查看 ${plugin.manifest.name} 详情`}
                        onClick={() => openPluginDetails(plugin.manifest.id)}
                        onKeyDown={(event) => {
                            if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                                event.preventDefault();
                                openPluginDetails(plugin.manifest.id, true);
                            }
                        }}
                    >
                        <div className="miora-plugin-cover-stage" aria-hidden="true">
                            <span className="miora-plugin-cover-icon">
                                <SectionIcon className="size-6" strokeWidth={1.7} />
                            </span>
                            <span className="miora-plugin-cover-badge">{kindTag}</span>
                        </div>
                        <div className="miora-skill-cover-overlay">
                            <button
                                type="button"
                                className="miora-skill-cover-cta"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    if (canConfigure) {
                                        setSettingsPluginId(plugin.manifest.id);
                                    } else {
                                        openPluginDetails(plugin.manifest.id);
                                    }
                                }}
                            >
                                {canConfigure ? "插件设置" : "查看详情"}
                            </button>
                        </div>
                    </div>
                </div>

                {installation?.lastError || remote?.error ? (
                    <Typography.Text type="danger" className="plugin-error" role="alert">
                        {installation?.lastError || remote?.error}
                    </Typography.Text>
                ) : null}
            </article>
        );
    };

    return (
        <main className="miora-skills-page plugins-page creation-scrollbar">
            {/* Atmospheric dual-theme Aklio Owl hero artwork */}
            <div className="miora-skills-hero-art" aria-hidden="true">
                <img src="/studio/aklio-hero-connectors-scene-light.jpg" alt="" draggable={false} className="miora-skills-hero-img is-aklio-owl is-light" />
                <img src="/studio/aklio-hero-connectors-scene-dark.jpg" alt="" draggable={false} className="miora-skills-hero-img is-aklio-owl is-dark" />
            </div>

            <div className="miora-skills-shell miora-plugins-shell">
                {/* 统一能力中心子导航：工具 | 技能 | 插件 | 连接器 | 记忆 ↗ */}
                <ToolsHubTopBar active="plugins" embedded />

                {/* Hero Section */}
                <header className="miora-skills-hero">
                    <div className="miora-skills-hero-copy">
                        <h1>探索和管理插件</h1>
                        <p>连接模型协议、本地素材库与扩展工作流，按需开启或配置即可生效。</p>
                        <div className="miora-skills-hero-actions">
                            <button type="button" className="miora-skills-action-btn" disabled={backendPluginsLoading} onClick={() => void reloadBackendPlugins()}>
                                <RefreshCw className={cn("size-3.5", backendPluginsLoading && "animate-spin")} aria-hidden="true" />
                                <span>刷新插件</span>
                            </button>
                            <button
                                type="button"
                                className="miora-skills-action-btn"
                                onClick={() => {
                                    setScope("enabled");
                                    setCategoryFilter("all");
                                }}
                            >
                                <PlugZap className="size-3.5" aria-hidden="true" />
                                <span>已启用 ({scopeCounts.enabled})</span>
                            </button>
                            {user?.role === "admin" ? (
                                <button type="button" className="miora-skills-action-btn is-primary" onClick={() => navigate("/admin/plugins")}>
                                    <Settings2 className="size-3.5" aria-hidden="true" />
                                    <span>管理员插件管理</span>
                                </button>
                            ) : null}
                        </div>
                    </div>
                </header>

                {/* Dedicated "已启用插件 (N)" Shelf Section (1:1 parity with 我的技能 shelf) */}
                {scope === "all" && !search.trim() && enabledPlugins.length > 0 ? (
                    <section className="miora-my-skills-section" aria-label="已启用插件">
                        <div className="miora-my-skills-head">
                            <div className="miora-my-skills-head-left">
                                <h2 className="miora-skills-block-title">
                                    <span>已启用插件</span>
                                    <span className="miora-skills-block-count">({enabledPlugins.length})</span>
                                </h2>
                                <div className="miora-my-skills-subtabs" role="tablist" aria-label="已启用插件分类筛选">
                                    <button type="button" role="tab" aria-selected={enabledShelfFilter === "all"} className={cn("miora-my-skills-subtab", enabledShelfFilter === "all" && "is-active")} onClick={() => setEnabledShelfFilter("all")}>
                                        <span>全部</span>
                                        <span>{enabledPlugins.length}</span>
                                    </button>
                                    <button type="button" role="tab" aria-selected={enabledShelfFilter === "other"} className={cn("miora-my-skills-subtab", enabledShelfFilter === "other" && "is-active")} onClick={() => setEnabledShelfFilter("other")}>
                                        <span>应用插件</span>
                                        <span>{enabledAppPlugins.length}</span>
                                    </button>
                                    {enabledProtocolPlugins.length > 0 ? (
                                        <button
                                            type="button"
                                            role="tab"
                                            aria-selected={enabledShelfFilter === "protocol"}
                                            className={cn("miora-my-skills-subtab", enabledShelfFilter === "protocol" && "is-active")}
                                            onClick={() => setEnabledShelfFilter("protocol")}
                                        >
                                            <span>模型协议</span>
                                            <span>{enabledProtocolPlugins.length}</span>
                                        </button>
                                    ) : null}
                                </div>
                            </div>
                            <button
                                type="button"
                                className="miora-my-skills-more"
                                onClick={() => {
                                    setScope("enabled");
                                    setCategoryFilter("all");
                                }}
                            >
                                <span>查看全部</span>
                                <ChevronRight className="size-3.5" aria-hidden="true" />
                            </button>
                        </div>

                        <div className="miora-my-skills-content">
                            {shelfPlugins.length > 0 ? (
                                <div className="miora-skills-grid is-my-skills">{shelfPlugins.map((plugin) => renderPluginCard(plugin, "shelf-"))}</div>
                            ) : (
                                <div className="miora-my-skills-empty">该分类下暂无已启用的插件，点击下方插件卡片右上角开关即可启用。</div>
                            )}
                        </div>
                    </section>
                ) : null}

                {/* Scope Tabs (探索插件 | 已启用 | 已停用 | 可信插件) */}
                <div className="miora-skills-section-head">
                    <div className="miora-skills-scope-tabs" role="tablist" aria-label="插件范围">
                        {scopeTabs.map((tab) => (
                            <button key={tab.value} type="button" role="tab" aria-selected={scope === tab.value} className={cn("miora-skills-scope-tab", scope === tab.value && "is-active")} onClick={() => setScope(tab.value)}>
                                <span>{tab.label}</span>
                                <span className="miora-skills-scope-count">({tab.count})</span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Controls Bar: Non-empty Category Filter Pills (Left) + Upstream & Search (Right) */}
                <div className="miora-skills-controls">
                    <div className="miora-skills-cat-pills" role="tablist" aria-label="插件分类">
                        <button type="button" role="tab" aria-selected={categoryFilter === "all"} className={cn("miora-skills-cat-pill", categoryFilter === "all" && "is-active")} onClick={() => setCategoryFilter("all")}>
                            <span>全部</span>
                        </button>
                        {activeCategoryPills.map((pill) => (
                            <button key={pill.key} type="button" role="tab" aria-selected={categoryFilter === pill.key} className={cn("miora-skills-cat-pill", categoryFilter === pill.key && "is-active")} onClick={() => setCategoryFilter(pill.key)}>
                                <span className="miora-plugin-pill-dot" style={{ background: pill.accent }} aria-hidden="true" />
                                <span>{pill.label}</span>
                            </button>
                        ))}
                    </div>

                    <div className="miora-skills-right-tools">
                        {hasProviderPlugins ? (
                            <Select
                                className="w-32"
                                value={upstreamFilter}
                                options={[
                                    { value: "all", label: "全部协议上游" },
                                    { value: "official", label: protocolUpstreamLabels.official },
                                    { value: "relay", label: protocolUpstreamLabels.relay },
                                ]}
                                onChange={setUpstreamFilter}
                                ariaLabel="按协议上游筛选"
                            />
                        ) : null}
                        <ListSearchInput className="min-w-0 sm:!w-64" value={search} placeholder="搜索插件名称、Provider ID 或协议" aria-label="搜索插件" onValueChange={(value) => setSearch(value)} />
                    </div>
                </div>

                {/* 3-Column Miora Plugin Cards Grid */}
                {filteredPlugins.length > 0 ? (
                    <div className="miora-skills-grid">{filteredPlugins.map((plugin) => renderPluginCard(plugin))}</div>
                ) : (
                    <EmptyState
                        className="min-h-[260px] rounded-[var(--plugins-card-radius)] bg-foreground/[0.03]"
                        icon={SlidersHorizontal}
                        title="没有匹配的插件"
                        description="试试清空搜索词，或放宽筛选条件。"
                        action={
                            <Button
                                onClick={() => {
                                    setSearch("");
                                    setCategoryFilter("all");
                                    setScope("all");
                                    setUpstreamFilter("all");
                                }}
                            >
                                清除筛选
                            </Button>
                        }
                    />
                )}

                <Modal
                    className="workspace-modal workspace-modal-wide plugin-settings-modal"
                    title={settingsPlugin ? `${settingsPlugin.manifest.name} 设置` : null}
                    open={Boolean(settingsPlugin)}
                    centered
                    footer={null}
                    destroyOnHidden
                    onCancel={() => setSettingsPluginId(null)}
                    styles={{ body: { maxHeight: "min(72vh, 760px)", overflowY: "auto", overscrollBehavior: "contain" } }}
                >
                    {settingsPlugin ? (
                        <div className="plugin-settings-panel plugin-settings-modal-panel">
                            <div className="plugin-settings-heading">
                                <div>
                                    <p>只展示这个插件实际支持的配置项。</p>
                                </div>
                                {settingsPlugin.manifest.trusted ? (
                                    <span className="plugin-trust-label">
                                        <ShieldCheck className="size-3.5" />
                                        可信插件
                                    </span>
                                ) : (
                                    <span className="plugin-category-label">第三方插件</span>
                                )}
                            </div>

                            {settingsPlugin.manifest.id === EAGLE_PLUGIN_ID ? (
                                <>
                                    <div className="plugin-settings-fields">
                                        <div className="min-w-0">
                                            <label htmlFor="eagle-base-url">Eagle 本地 API 地址</label>
                                            <Input id="eagle-base-url" aria-label="Eagle 本地 API 地址" value={eagleBaseUrl} onChange={(event) => setEagleBaseUrl(event.target.value)} placeholder="http://localhost:41595" />
                                            <p>Eagle 必须在本机运行；{brandName}通过插件直接读取和写入 Eagle 原始文件。</p>
                                        </div>
                                        <div className="min-w-0">
                                            <div className="plugin-setting-label-row">
                                                <label htmlFor="eagle-auto-upload-generated">自动归档生成结果</label>
                                                <Switch id="eagle-auto-upload-generated" checked={eagleAutoUploadGenerated} onChange={setEagleAutoUploadGenerated} aria-label="自动归档生成结果到 Eagle" />
                                            </div>
                                            <p>图片、视频和音频生成成功后，自动写入 Eagle；{brandName}本地素材仍会保留。</p>
                                        </div>
                                        <div className="min-w-0">
                                            <div className="plugin-setting-label-row">
                                                <label htmlFor="eagle-generated-folder">生成结果写入文件夹</label>
                                                <Button type="link" size="small" loading={eagleFoldersLoading} onClick={() => void loadEagleFolders()}>
                                                    读取文件夹
                                                </Button>
                                            </div>
                                            <Select
                                                id="eagle-generated-folder"
                                                aria-label="生成结果写入文件夹"
                                                showSearch
                                                allowClear
                                                value={eagleGeneratedFolderId || undefined}
                                                placeholder="Eagle 根目录"
                                                optionFilterProp="label"
                                                options={[{ value: "__root__", label: "Eagle 根目录" }, ...eagleFolderOptions(eagleFolders)]}
                                                onChange={(value) => setEagleGeneratedFolderId(value === "__root__" || !value ? "" : value)}
                                            />
                                            <p>{eagleFoldersError || "默认写入 Eagle 根目录；选择文件夹后按 Eagle 原始目录归档。"}</p>
                                        </div>
                                    </div>
                                    <div className="plugin-settings-actions">
                                        <Button type="primary" icon={<CheckCircle2 className="size-4" />} onClick={saveEagleConfig}>
                                            保存配置
                                        </Button>
                                        <Button icon={<FolderOpen className="size-4" />} disabled={!settingsEnabled} onClick={() => navigate("/plugins/eagle")}>
                                            打开 Eagle 素材库
                                        </Button>
                                        <Button icon={<ExternalLink className="size-4" />} href="https://api.eagle.cool/" target="_blank">
                                            查看 API
                                        </Button>
                                    </div>
                                </>
                            ) : settingsPlugin.manifest.id === PROMPT_OPTIMIZER_PLUGIN_ID ? (
                                <div className="rounded-[var(--r-md)] border border-border/60 bg-muted/25 px-3 py-3 text-[var(--fs-body)] leading-6 text-foreground/70">
                                    <p>在创作页或图片、视频节点的提示词编辑器中使用“优化”按钮，即可让当前文本模型整理提示词。</p>
                                    <p className="mt-2 text-[var(--fs-micro)] text-foreground/50">插件不会自动覆盖原提示词，只有点击“采用”后才会回填到当前输入框。</p>
                                </div>
                            ) : settingsPlugin.manifest.id === RUNNINGHUB_PLUGIN_ID ? (
                                <div className="plugin-settings-empty">
                                    <p>RunningHub 的 API Key、Workflow / App 和字段映射在宿主设置页维护。</p>
                                    <Button
                                        type="primary"
                                        icon={<ExternalLink className="size-4" />}
                                        onClick={() => {
                                            setSettingsPluginId(null);
                                            navigate("/settings?section=runninghub");
                                        }}
                                    >
                                        打开工作流设置
                                    </Button>
                                </div>
                            ) : (
                                <div className="plugin-settings-empty">
                                    {`贡献能力：${
                                        contributionKindsFor(settingsPlugin.manifest)
                                            .map((kind) => categoryLabels[kind] || kind)
                                            .join("、") || "未声明"
                                    }。当前接入位置和权限会根据插件清单自动生效。`}
                                </div>
                            )}

                            <div className="plugin-permissions">
                                <div>
                                    <span>接入位置</span>
                                    {(settingsPlugin.manifest.surfaces || []).map((surface) => surfaceLabels[surface] ?? surface).join("、") || "由贡献点决定"}
                                </div>
                                <div>
                                    <span>插件能力</span>
                                    {(settingsPlugin.manifest.permissions || []).map((permission) => permissionLabels[permission] ?? permission).join("、") || "未声明"}
                                </div>
                            </div>
                        </div>
                    ) : null}
                </Modal>
                <PluginDetailsModal plugin={detailsPlugin} restoreFocus={detailsRestoreFocus} onClose={() => setDetailsPluginId(null)} />
            </div>
        </main>
    );
}

function pluginVisualMeta(manifest: PluginManifest) {
    for (const section of protocolSectionMeta) {
        if (pluginMatchesCategory(manifest, section.key)) return section;
    }
    return { key: "other", label: "应用插件", description: "画布、素材与工作流扩展", icon: PlugZap, accent: "#fa7014" };
}

function toRegisteredPlugin(plugin: BackendPlugin): RegisteredPlugin {
    return {
        manifest: {
            ...plugin.manifest,
            permissions: Array.isArray(plugin.manifest?.permissions) ? plugin.manifest.permissions : [],
            contributes: plugin.manifest?.contributes || {},
        },
        source: plugin.source,
    };
}

function pluginSourceLabel(plugin: RegisteredPlugin, state?: PluginState) {
    if (plugin.source === "uploaded") return "自定义插件";
    if (plugin.source === "system") return "系统插件";
    if (state?.canToggle || isOfficialApplicationPluginId(plugin.manifest.id)) return "官方插件";
    return "系统插件";
}

function contributionKindsFor(manifest: PluginManifest): string[] {
    const contributions = manifest.contributes || {};
    const kinds: string[] = [];
    if (contributions.providers?.length) kinds.push("provider");
    if (contributions.paymentProviders?.length) kinds.push("payment-provider");
    if (contributions.workflows?.length) kinds.push("workflow");
    if (contributions.canvasNodes?.length) kinds.push("canvas-node");
    if (contributions.transforms?.length) kinds.push("transform");
    if (contributions.assetSources?.length) kinds.push("asset-source");
    if (contributions.aiCapabilities?.length) kinds.push("ai-capability");
    if (contributions.usageObservers?.length) kinds.push("usage-observer");
    if (contributions.agents?.length) kinds.push("agent");
    if (contributions.importExport?.length) kinds.push("import-export");
    return kinds;
}

function providerCapabilitiesFor(manifest: PluginManifest) {
    return [...new Set((manifest.contributes?.providers || []).flatMap((provider) => provider.capabilities || []))];
}

function pluginMatchesCategory(manifest: PluginManifest, category: string) {
    const providerCapabilities = providerCapabilitiesFor(manifest);
    const isPaymentProtocol = Boolean(manifest.contributes?.paymentProviders?.length);
    if (category === "payment") return isPaymentProtocol;
    if (category === "other") return !isPaymentProtocol && providerCapabilities.length === 0;
    return providerCapabilities.includes(category as "text" | "image" | "video" | "audio");
}

function eagleFolderOptions(folders: EagleFolder[]) {
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const pathFor = (folder: EagleFolder) => {
        const path: string[] = [];
        const seen = new Set<string>();
        let current: EagleFolder | undefined = folder;
        while (current && !seen.has(current.id)) {
            seen.add(current.id);
            path.unshift(current.name);
            current = current.parentId ? byId.get(current.parentId) : undefined;
        }
        return path.join(" / ");
    };
    return folders.map((folder) => ({ value: folder.id, label: pathFor(folder) })).sort((left, right) => left.label.localeCompare(right.label, "zh-CN"));
}
