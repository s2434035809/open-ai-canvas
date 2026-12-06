import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Button, Input, Modal } from "antd";
import { ArrowUpRight, Brain, Check, Link2, MoreHorizontal, Pencil, Plug, PlugZap, Plus, Puzzle, RefreshCw, Search, ShieldCheck, Trash2 } from "lucide-react";

import { MCPConnectionEditor } from "@/components/mcp/mcp-connection-editor";
import { deleteMCPConnection, listMCPConnections, saveMCPConnection, testMCPConnection, type MCPConnection, type MCPTransport } from "@/services/api/agent-mcp";
import "./connectors.css";

interface OfficialConnector {
    id: string;
    name: string;
    description: string;
    featuredCover?: string;
    defaultMcpUrl: string;
    defaultTransport: MCPTransport;
    authLabel: string;
    authPlaceholder: string;
    authParamKey: string;
    cases: string[];
}

function BrandLogo({ id, size = 22 }: { id: string; size?: number }): ReactNode {
    switch (id) {
        case "github":
            return (
                <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.69-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a10.98 10.98 0 0 1 5.76 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.58.23 2.75.11 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                </svg>
            );
        case "tencent-docs-personal":
            return (
                <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="#1E6FFF" />
                    <path d="M7.5 8.5H16.5M12 8.5V16.5M9.2 12.5H14.8" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
                </svg>
            );
        case "tencent-docs-enterprise":
            return (
                <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="#0F4FD8" />
                    <path d="M7.5 8.5H16.5M12 8.5V16.5" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
                    <circle cx="16.2" cy="15.8" r="2.2" fill="#38BDF8" />
                </svg>
            );
        case "notion":
            return (
                <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="4" stroke="currentColor" strokeWidth="1.9" />
                    <path d="M8.5 16.5V7.8L15.2 16.5V7.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
            );
        case "airtable":
            return (
                <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M11.3 3.4 3.5 6.8c-.4.2-.4.7 0 .9l7.8 3.4c.4.2 1 .2 1.4 0l7.8-3.4c.4-.2.4-.7 0-.9l-7.8-3.4a1.8 1.8 0 0 0-1.4 0Z" fill="#FCB400" />
                    <path d="M12.7 12.6v7.6c0 .5.5.8 1 .6l7.3-3.1c.3-.1.5-.4.5-.8v-7.5c0-.5-.5-.8-.9-.6l-7.4 3.1c-.3.1-.5.4-.5.7Z" fill="#18BFFF" />
                    <path d="M11.1 12.6 3.7 9.4c-.5-.2-1 .1-1 .6v7.5c0 .4.2.7.5.8l7.4 3.1c.4.2.9-.1.9-.6v-7.6c0-.3-.1-.5-.4-.6Z" fill="#F82B60" />
                </svg>
            );
        case "linear":
            return (
                <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="9.5" fill="#5E6AD2" />
                    <path d="M5.5 13.8 10.2 18.5M4.8 10.5 13.5 19.2M7.2 7.5 16.5 16.8" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
            );
        case "resend":
            return (
                <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="#18181B" stroke="currentColor" strokeOpacity="0.2" />
                    <path d="M8.5 16.5V7.5H13a2.6 2.6 0 0 1 0 5.2H8.5M12.5 12.7l3.2 3.8" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
            );
        case "brevo":
            return (
                <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="9.5" fill="#0B996E" />
                    <path d="M9 7.5h3.5a2.1 2.1 0 0 1 0 4.2H9v-4.2Zm0 4.2h4a2.3 2.3 0 0 1 0 4.6H9v-4.6Z" stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" />
                </svg>
            );
        case "box":
            return (
                <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <rect x="2" y="4" width="20" height="16" rx="4.5" fill="#0061D5" />
                    <text x="12" y="15.2" textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontWeight="700" fontFamily="system-ui, sans-serif">
                        box
                    </text>
                </svg>
            );
        case "lark":
            return (
                <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M4 5.5 12.5 9.5 19.5 4.5 14 14.5 4 5.5Z" fill="#00D6B9" />
                    <path d="M4 5.5 10.5 13.5 19.5 18.5 14 14.5 4 5.5Z" fill="#3370FF" />
                </svg>
            );
        case "feishu":
            return (
                <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M4.5 6 13 9.8 19.5 5 14.2 14.8 4.5 6Z" fill="#2DD4BF" />
                    <path d="M4.5 6 11 13.8 19.5 19 14.2 14.8 4.5 6Z" fill="#2563EB" />
                </svg>
            );
        default:
            return <PlugZap className="size-5" />;
    }
}

const OFFICIAL_CONNECTORS: OfficialConnector[] = [
    {
        id: "github",
        name: "GitHub",
        description: "访问和管理仓库、Issue 与拉取请求",
        featuredCover: "/connectors/cover-github.webp",
        defaultMcpUrl: "https://api.githubcopilot.com/mcp/",
        defaultTransport: "streamable_http",
        authLabel: "Personal Access Token (ghp_...)",
        authPlaceholder: "ghp_xxxxxxxxxxxxxxxxxxxx",
        authParamKey: "GITHUB_PERSONAL_ACCESS_TOKEN",
        cases: [
            "读取 GitHub 仓库的 README 与产品说明，生成宣传海报",
            "把本次生成的网页代码提交为 GitHub Pull Request",
            "汇总最近 7 天的 GitHub Issue，生成版本更新视觉图",
        ],
    },
    {
        id: "tencent-docs-personal",
        name: "腾讯文档个人版",
        description: "访问和管理在线文档、表格与文件",
        featuredCover: "/connectors/cover-tencent-docs.webp",
        defaultMcpUrl: "https://docs.qq.com/mcp/personal",
        defaultTransport: "streamable_http",
        authLabel: "Access Token / 授权凭证",
        authPlaceholder: "输入腾讯文档授权 Token",
        authParamKey: "TENCENT_DOCS_TOKEN",
        cases: [
            "根据腾讯文档里的品牌 Brief，生成一套主视觉 KV",
            "读取腾讯文档表格里的商品卖点，批量生成详情页海报",
            "把腾讯文档中的短剧大纲拆解成分镜脚本",
        ],
    },
    {
        id: "tencent-docs-enterprise",
        name: "腾讯文档企业版",
        description: "访问和管理企业腾讯文档、表格与文件",
        defaultMcpUrl: "https://docs.qq.com/mcp/enterprise",
        defaultTransport: "streamable_http",
        authLabel: "企业应用 Token (Corp Access Token)",
        authPlaceholder: "输入企业腾讯文档 API Token",
        authParamKey: "TENCENT_DOCS_CORP_TOKEN",
        cases: [
            "同步企业品牌规范文档，按规范生成新品发布图",
            "读取部门项目排期表，自动生成周报可视化卡片",
            "将团队评审纪要同步回企业腾讯文档",
        ],
    },
    {
        id: "notion",
        name: "Notion",
        description: "整合页面、数据库与团队知识库内容",
        featuredCover: "/connectors/cover-notion.webp",
        defaultMcpUrl: "https://mcp.notion.com/mcp",
        defaultTransport: "streamable_http",
        authLabel: "Notion Integration Token (ntn_...)",
        authPlaceholder: "ntn_xxxxxxxxxxxxxxxxxxxx",
        authParamKey: "NOTION_TOKEN",
        cases: [
            "按 Notion 品牌规范页面，生成一张海报",
            "把 Notion 本月选题，逐条做成封面图",
            "搜索 Notion 的设计参考，画一张同风格插画",
        ],
    },
    {
        id: "airtable",
        name: "Airtable",
        description: "管理表格、字段与记录",
        defaultMcpUrl: "https://mcp.airtable.com/sse",
        defaultTransport: "sse",
        authLabel: "Personal Access Token (pat...)",
        authPlaceholder: "patXXXXXXXXXXXXXX",
        authParamKey: "AIRTABLE_API_KEY",
        cases: [
            "读取 Airtable 商品表，批量生成社媒种草首图",
            "把生成的海报链接和提示词写回 Airtable 记录",
            "按 Airtable 排期字段筛出本周待制作素材",
        ],
    },
    {
        id: "linear",
        name: "Linear",
        description: "管理 Issue、项目与开发计划",
        defaultMcpUrl: "https://mcp.linear.app/sse",
        defaultTransport: "sse",
        authLabel: "Linear API Key (lin_api_...)",
        authPlaceholder: "lin_api_xxxxxxxxxxxxxxxx",
        authParamKey: "LINEAR_API_KEY",
        cases: [
            "把 Linear 本迭代设计需求整理成视觉任务清单",
            "读取产品功能更新 Issue，自动生成发布海报",
            "将评审后的设计稿链接回填到对应 Linear Issue",
        ],
    },
    {
        id: "resend",
        name: "Resend",
        description: "发送邮件、管理联系人与营销广播",
        defaultMcpUrl: "https://mcp.resend.com/mcp",
        defaultTransport: "streamable_http",
        authLabel: "Resend API Key (re_...)",
        authPlaceholder: "re_xxxxxxxxxxxxxxxxxxxx",
        authParamKey: "RESEND_API_KEY",
        cases: [
            "生成新品发布 EDM 头图并一键通过 Resend 预览发送",
            "按订阅用户分组生成差异化活动视觉邮件",
            "汇总本周营销邮件打开表现并生成复盘卡片",
        ],
    },
    {
        id: "brevo",
        name: "Brevo",
        description: "发送邮件和短信，管理联系人与营销活动",
        defaultMcpUrl: "https://mcp.brevo.com/mcp",
        defaultTransport: "streamable_http",
        authLabel: "Brevo API Key (xkeysib-...)",
        authPlaceholder: "xkeysib-xxxxxxxxxxxxxxxx",
        authParamKey: "BREVO_API_KEY",
        cases: [
            "为 Brevo 大促活动设计配套横幅与邮件头图",
            "读取活动受众标签，定制高转化视觉文案",
            "将最新营销视觉同步到 Brevo 活动草稿",
        ],
    },
    {
        id: "box",
        name: "Box",
        description: "访问和管理 Box 中的文件与文件夹",
        defaultMcpUrl: "https://mcp.box.com/mcp",
        defaultTransport: "streamable_http",
        authLabel: "Box Developer Token / OAuth Token",
        authPlaceholder: "输入 Box Access Token",
        authParamKey: "BOX_ACCESS_TOKEN",
        cases: [
            "从 Box 素材库拉取产品白底图，生成场景海报",
            "把本次产出的成片和分层图归档回 Box 文件夹",
            "检索 Box 中的历史品牌资产作为风格参考",
        ],
    },
    {
        id: "lark",
        name: "Lark",
        description: "管理文档、多维表格、消息与群组内容",
        defaultMcpUrl: "https://mcp.larksuite.com/mcp",
        defaultTransport: "streamable_http",
        authLabel: "Lark App Token / Bot Credential",
        authPlaceholder: "cli_xxxxxxxxxxxxxxxx",
        authParamKey: "LARK_APP_TOKEN",
        cases: [
            "读取 Lark 多维表格的海外社媒排期，批量出图",
            "将新生成的宣传海报直接推送到 Lark 设计评审群",
            "从 Lark 文档提取活动要点生成落地页主视觉",
        ],
    },
    {
        id: "feishu",
        name: "飞书",
        description: "管理文档、多维表格、消息与群组内容",
        defaultMcpUrl: "https://mcp.feishu.cn/mcp",
        defaultTransport: "streamable_http",
        authLabel: "飞书应用凭证 (App ID / Tenant Token)",
        authPlaceholder: "cli_xxxxxxxxxxxxxxxx",
        authParamKey: "FEISHU_APP_TOKEN",
        cases: [
            "读取飞书多维表格商品清单，一键批量出详情图",
            "按飞书云文档里的品牌指南生成新品发布海报",
            "将成片与封面自动推送到飞书项目群确认",
        ],
    },
];

const FEATURED_ORDER = ["notion", "tencent-docs-personal", "github"] as const;

const UPCOMING_ICONS: Array<{ id: string; label: string; src?: string }> = [
    { id: "meta", label: "Meta", src: "/connectors/upcoming-meta.png" },
    { id: "slack", label: "Slack", src: "/connectors/upcoming-slack.png" },
    { id: "pinterest", label: "Pinterest", src: "/connectors/upcoming-pinterest.png" },
    { id: "drive", label: "Google Drive", src: "/connectors/upcoming-drive.png" },
    { id: "figma", label: "Figma" },
    { id: "docs", label: "Google Docs", src: "/connectors/upcoming-docs.png" },
    { id: "gmail", label: "Gmail", src: "/connectors/upcoming-gmail.png" },
    { id: "more", label: "更多" },
];

export default function ConnectorsPage() {
    const { message, modal } = App.useApp();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const searchInputRef = useRef<HTMLInputElement>(null);

    const [activeTab, setActiveTab] = useState<"official" | "custom">("official");
    const [search, setSearch] = useState("");
    const [selectedOfficial, setSelectedOfficial] = useState<OfficialConnector | null>(null);
    const [configuringOfficial, setConfiguringOfficial] = useState(false);
    const [connectMode, setConnectMode] = useState<"mcp" | "token">("mcp");
    const [serverUrlDraft, setServerUrlDraft] = useState("");
    const [transportDraft, setTransportDraft] = useState<MCPTransport>("streamable_http");
    const [tokenDraft, setTokenDraft] = useState("");
    const [savingOfficial, setSavingOfficial] = useState(false);

    const [customEditorOpen, setCustomEditorOpen] = useState(false);
    const [editingConnection, setEditingConnection] = useState<MCPConnection | undefined>(undefined);
    const [testingId, setTestingId] = useState<string | null>(null);

    const connectionsQuery = useQuery({
        queryKey: ["agent-mcp-connections", "user"],
        queryFn: ({ signal }) => listMCPConnections("user", signal),
        retry: false,
    });

    const userConnections = connectionsQuery.data?.items ?? [];

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
                const tag = (event.target as HTMLElement | null)?.tagName;
                if (tag === "INPUT" || tag === "TEXTAREA") return;
                event.preventDefault();
                searchInputRef.current?.focus();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    const findBackendConn = (connector: OfficialConnector) => userConnections.find((conn) => conn.name.toLowerCase() === connector.name.toLowerCase());

    const filteredOfficial = useMemo(() => {
        const keyword = search.trim().toLowerCase();
        if (!keyword) return OFFICIAL_CONNECTORS;
        return OFFICIAL_CONNECTORS.filter((item) => item.name.toLowerCase().includes(keyword) || item.description.toLowerCase().includes(keyword));
    }, [search]);

    const filteredCustom = useMemo(() => {
        const keyword = search.trim().toLowerCase();
        if (!keyword) return userConnections;
        return userConnections.filter((item) => item.name.toLowerCase().includes(keyword) || item.serverUrl.toLowerCase().includes(keyword));
    }, [search, userConnections]);

    const featuredConnectors = useMemo(
        () => FEATURED_ORDER.map((id) => OFFICIAL_CONNECTORS.find((item) => item.id === id)).filter((item): item is OfficialConnector => Boolean(item)),
        [],
    );

    const openOfficialModal = (connector: OfficialConnector, startConfiguring = false) => {
        const existing = findBackendConn(connector);
        setSelectedOfficial(connector);
        setConfiguringOfficial(startConfiguring);
        setConnectMode("mcp");
        setServerUrlDraft(existing?.serverUrl || connector.defaultMcpUrl);
        setTransportDraft(existing?.transport || connector.defaultTransport);
        setTokenDraft("");
    };

    const handleConnectOfficial = async () => {
        if (!selectedOfficial) return;
        const url = serverUrlDraft.trim() || selectedOfficial.defaultMcpUrl;
        const token = tokenDraft.trim();
        if (connectMode === "token" && !token) {
            message.warning(`请先填写 ${selectedOfficial.authLabel}`);
            return;
        }
        setSavingOfficial(true);
        try {
            const existing = findBackendConn(selectedOfficial);
            // 后端规则：新建连接必须先以 enabled: false 保存，再调用 /test 探测工具后才能启用
            const savedConn = await saveMCPConnection("user", existing?.id, {
                name: selectedOfficial.name,
                transport: transportDraft,
                serverUrl: url,
                parameters: token ? { [selectedOfficial.authParamKey]: token } : existing?.parameters ?? {},
                enabled: false,
                allowedTools: existing?.allowedTools ?? [],
                allowedUserIds: existing?.allowedUserIds ?? [],
                toolPolicies: existing?.toolPolicies ?? {},
            });
            try {
                const tested = await testMCPConnection("user", savedConn.id);
                const toolNames = tested.tools.map((t) => t.name);
                if (toolNames.length > 0) {
                    await saveMCPConnection("user", tested.id, {
                        name: tested.name,
                        transport: tested.transport,
                        serverUrl: tested.serverUrl,
                        parameters: tested.parameters,
                        enabled: true,
                        allowedTools: toolNames,
                        allowedUserIds: tested.allowedUserIds ?? [],
                        toolPolicies: tested.toolPolicies ?? {},
                    });
                    message.success(`已成功连接 ${selectedOfficial.name}，并自动启用 ${toolNames.length} 个工具`);
                } else {
                    message.success(`已保存 ${selectedOfficial.name} 连接配置（未探测到工具，请在「自定义」中继续调试）`);
                }
            } catch (testErr) {
                message.info(`已保存 ${selectedOfficial.name} 配置到后端；远端探测返回：${testErr instanceof Error ? testErr.message : "连接超时或需要有效授权凭证"}`);
            }
            await queryClient.invalidateQueries({ queryKey: ["agent-mcp-connections", "user"] });
            setConfiguringOfficial(false);
        } catch (err) {
            message.error(err instanceof Error ? err.message : "保存连接器失败");
        } finally {
            setSavingOfficial(false);
        }
    };

    const handleDisconnectOfficial = async (connector: OfficialConnector) => {
        const existing = findBackendConn(connector);
        if (!existing) return;
        try {
            await deleteMCPConnection("user", existing.id);
            await queryClient.invalidateQueries({ queryKey: ["agent-mcp-connections", "user"] });
            setConfiguringOfficial(false);
            message.success(`已断开 ${connector.name}`);
        } catch (err) {
            message.error(err instanceof Error ? err.message : "断开连接失败");
        }
    };

    const handleTestCustom = async (conn: MCPConnection) => {
        setTestingId(conn.id);
        try {
            const updated = await testMCPConnection("user", conn.id);
            await queryClient.invalidateQueries({ queryKey: ["agent-mcp-connections", "user"] });
            message.success(`连接正常，已发现 ${updated.tools.length} 个可用工具`);
        } catch (error) {
            message.error(error instanceof Error ? error.message : "连接检测失败");
        } finally {
            setTestingId(null);
        }
    };

    const handleDeleteCustom = (conn: MCPConnection) => {
        modal.confirm({
            title: `移除连接器「${conn.name}」？`,
            content: "移除后 Agent 将不再调用此 MCP 端点提供的工具。",
            okText: "移除",
            okButtonProps: { danger: true },
            cancelText: "取消",
            onOk: async () => {
                await deleteMCPConnection("user", conn.id);
                await queryClient.invalidateQueries({ queryKey: ["agent-mcp-connections", "user"] });
                message.success("已移除连接器");
            },
        });
    };

    const selectedBackendConn = selectedOfficial ? findBackendConn(selectedOfficial) : undefined;

    return (
        <div className="miora-connectors-page creation-scrollbar">
            {/* Original full-scene artwork, with separate light and dark sources. */}
            <div className="miora-connectors-hero-art" aria-hidden="true">
                <img src="/studio/aklio-connectors-flow-light-2k.jpg" alt="" draggable={false} className="miora-connectors-hero-bg-img is-aklio-owl is-light" />
                <img src="/studio/aklio-connectors-flow-dark-2k.jpg" alt="" draggable={false} className="miora-connectors-hero-bg-img is-aklio-owl is-dark" />
            </div>
            <div className="miora-connectors-shell">
                {/* Top Sub-Navigation: 技能 | 连接器 | 记忆 ↗ */}
                <nav className="miora-connectors-subnav" aria-label="技能、连接器与记忆导航">
                    <Link to="/skills" className="miora-connectors-subnav-link">
                        <Puzzle className="size-4" strokeWidth={1.9} />
                        <span>技能</span>
                    </Link>
                    <Link to="/connectors" className="miora-connectors-subnav-link is-active" aria-current="page">
                        <Plug className="size-4" strokeWidth={2} />
                        <span>连接器</span>
                    </Link>
                    <Link to="/settings?section=agent-memory" className="miora-connectors-subnav-link">
                        <Brain className="size-4" strokeWidth={1.9} />
                        <span>记忆</span>
                        <ArrowUpRight className="size-3.5 opacity-60" />
                    </Link>
                </nav>

                {/* Hero */}
                <header className="miora-connectors-hero">
                    <div className="miora-connectors-hero-copy">
                        <h1>发现连接器</h1>
                        <p>一次连接，影策随取随用</p>
                        <div className="miora-connectors-hero-controls">
                            <button
                                type="button"
                                className="miora-connectors-custom-btn"
                                onClick={() => {
                                    setEditingConnection(undefined);
                                    setCustomEditorOpen(true);
                                }}
                            >
                                <Plus className="size-4" strokeWidth={2.2} />
                                <span>自定义连接器</span>
                            </button>
                            <label className="miora-connectors-search">
                                <Search className="size-4" />
                                <input
                                    ref={searchInputRef}
                                    type="search"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="搜索连接器"
                                    aria-label="搜索连接器"
                                />
                                <kbd>/</kbd>
                            </label>
                        </div>
                    </div>
                </header>

                {/* Featured Section: 影策推荐 */}
                {!search.trim() ? (
                    <section aria-label="影策推荐">
                        <h2 className="miora-connectors-section-title">影策推荐</h2>
                        <div className="miora-connectors-featured-grid">
                            {featuredConnectors.map((item) => {
                                const conn = findBackendConn(item);
                                return (
                                    <button key={item.id} type="button" className="miora-connectors-featured-card" onClick={() => openOfficialModal(item)}>
                                        <div className="miora-connectors-featured-preview">
                                            <img src={item.featuredCover} alt={item.name} loading="lazy" />
                                        </div>
                                        <div className="miora-connectors-featured-meta">
                                            <span className="miora-connector-icon" style={{ width: 34, height: 34 }}>
                                                <BrandLogo id={item.id} size={20} />
                                            </span>
                                            <div className="min-w-0 flex-1">
                                                <div className="miora-connector-title-row">
                                                    <strong>{item.name}</strong>
                                                    {conn ? <span className="miora-connector-status">{conn.enabled ? "已启用" : "已配置"}</span> : null}
                                                </div>
                                                <span>{item.description}</span>
                                            </div>
                                        </div>
                                    </button>
                                );
                            })}
                            <div className="miora-connectors-upcoming-card">
                                <div>
                                    <h3>即将上线</h3>
                                    <p>更多工具正在接入影策。</p>
                                </div>
                                <div className="miora-connectors-upcoming-icons" aria-hidden="true">
                                    {UPCOMING_ICONS.map((tool) => (
                                        <span key={tool.id} className="miora-connectors-upcoming-tile" title={tool.label}>
                                            {tool.src ? (
                                                <img src={tool.src} alt={tool.label} loading="lazy" />
                                            ) : tool.id === "figma" ? (
                                                <svg width="20" height="20" viewBox="0 0 22 22" fill="none">
                                                    <path d="M11 11a3.68 3.68 0 1 1 7.36 0 3.68 3.68 0 0 1-7.36 0Z" fill="#1ABCFE" />
                                                    <path d="M3.68 18.32a3.68 3.68 0 0 1 3.68-3.68H11v3.68A3.68 3.68 0 0 1 7.32 22a3.64 3.64 0 0 1-3.64-3.68Z" fill="#0ACF83" />
                                                    <path d="M11 0v7.32h3.68a3.66 3.66 0 1 0 0-7.32H11Z" fill="#FF7262" />
                                                    <path d="M3.68 3.68a3.68 3.68 0 0 0 3.68 3.68H11V0H7.32a3.68 3.68 0 0 0-3.64 3.68Z" fill="#F24E1E" />
                                                    <path d="M3.68 11a3.68 3.68 0 0 0 3.68 3.68H11V7.32H7.32A3.68 3.68 0 0 0 3.68 11Z" fill="#A259FF" />
                                                </svg>
                                            ) : (
                                                <MoreHorizontal className="size-4 opacity-60" />
                                            )}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </section>
                ) : null}

                {/* Catalog Filter Tabs */}
                <div className="miora-connectors-tabs" role="tablist" aria-label="连接器分类">
                    <button type="button" role="tab" aria-selected={activeTab === "official"} className={`miora-connectors-tab ${activeTab === "official" ? "is-active" : ""}`} onClick={() => setActiveTab("official")}>
                        官方
                    </button>
                    <button type="button" role="tab" aria-selected={activeTab === "custom"} className={`miora-connectors-tab ${activeTab === "custom" ? "is-active" : ""}`} onClick={() => setActiveTab("custom")}>
                        <span>自定义</span>
                        {userConnections.length ? <span>{userConnections.length}</span> : null}
                    </button>
                </div>

                {/* Official 2-Column Catalog */}
                {activeTab === "official" ? (
                    <div className="miora-connectors-grid">
                        {filteredOfficial.map((item) => {
                            const conn = findBackendConn(item);
                            return (
                                <div key={item.id} role="button" tabIndex={0} className="miora-connector-card" onClick={() => openOfficialModal(item)} onKeyDown={(e) => e.key === "Enter" && openOfficialModal(item)}>
                                    <span className="miora-connector-icon">
                                        <BrandLogo id={item.id} size={22} />
                                    </span>
                                    <div className="miora-connector-info">
                                        <div className="miora-connector-title-row">
                                            <strong>{item.name}</strong>
                                            {conn ? <span className="miora-connector-status">{conn.enabled ? `已启用 · ${conn.tools.length} 工具` : "已配置"}</span> : null}
                                        </div>
                                        <p>{item.description}</p>
                                    </div>
                                    <button
                                        type="button"
                                        className={`miora-connector-plus-btn ${conn ? "is-connected" : ""}`}
                                        aria-label={conn ? `管理 ${item.name}` : `连接 ${item.name}`}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            openOfficialModal(item, true);
                                        }}
                                    >
                                        {conn ? <Check className="size-4" strokeWidth={2.2} /> : <Plus className="size-4" strokeWidth={2.2} />}
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                ) : filteredCustom.length ? (
                    <div className="miora-connectors-grid">
                        {filteredCustom.map((conn) => (
                            <div key={conn.id} className="miora-connector-card" style={{ cursor: "default" }}>
                                <span className="miora-connector-icon" style={{ background: "rgba(250, 112, 20, 0.14)", color: "#fa7014" }}>
                                    <PlugZap className="size-5" />
                                </span>
                                <div className="miora-connector-info">
                                    <div className="miora-connector-title-row">
                                        <strong>{conn.name}</strong>
                                        <span className="miora-connector-status">
                                            <ShieldCheck className="size-3" />
                                            {conn.enabled ? `已启用 · ${conn.tools.length} 工具` : "已配置 · 待探测"}
                                        </span>
                                    </div>
                                    <p title={conn.serverUrl}>
                                        {conn.transport === "sse" ? "SSE" : "Streamable HTTP"} · {conn.serverUrl}
                                    </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                    <Button size="small" type="text" icon={<RefreshCw className="size-3.5" />} loading={testingId === conn.id} onClick={() => void handleTestCustom(conn)} aria-label="检测连接" />
                                    <Button
                                        size="small"
                                        type="text"
                                        icon={<Pencil className="size-3.5" />}
                                        onClick={() => {
                                            setEditingConnection(conn);
                                            setCustomEditorOpen(true);
                                        }}
                                        aria-label="编辑连接器"
                                    />
                                    <Button size="small" type="text" danger icon={<Trash2 className="size-3.5" />} onClick={() => handleDeleteCustom(conn)} aria-label="移除连接器" />
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="miora-connectors-empty">
                        <PlugZap className="size-7 opacity-50" />
                        <strong>暂无自定义连接器</strong>
                        <p>添加你的第一个自定义连接器（支持 MCP Streamable HTTP / SSE 协议）。</p>
                        <button
                            type="button"
                            className="miora-connectors-custom-btn"
                            onClick={() => {
                                setEditingConnection(undefined);
                                setCustomEditorOpen(true);
                            }}
                        >
                            <Plus className="size-4" />
                            <span>自定义连接器</span>
                        </button>
                    </div>
                )}
            </div>

            {/* Official Connector Detail & Connection Modal (1:1 Miora) */}
            <Modal open={Boolean(selectedOfficial)} onCancel={() => setSelectedOfficial(null)} footer={null} width={500} centered destroyOnHidden>
                {selectedOfficial ? (
                    <div>
                        <div className="miora-connector-modal-head">
                            <span className="miora-connector-icon">
                                <BrandLogo id={selectedOfficial.id} size={22} />
                            </span>
                            <div className="min-w-0 flex-1">
                                <div className="miora-connector-title-row">
                                    <h2>{selectedOfficial.name}</h2>
                                    {selectedBackendConn ? <span className="miora-connector-status">{selectedBackendConn.enabled ? "已启用" : "已配置"}</span> : null}
                                </div>
                                <p>{selectedOfficial.description}</p>
                            </div>
                        </div>

                        <div className="miora-connector-cases">
                            <div className="miora-connector-cases-label">使用案例</div>
                            {selectedOfficial.cases.map((example) => (
                                <button
                                    key={example}
                                    type="button"
                                    className="miora-connector-case-row"
                                    onClick={() => {
                                        setSelectedOfficial(null);
                                        navigate("/", { state: { creationHome: true, initialPrompt: example } });
                                    }}
                                >
                                    <span>{example}</span>
                                    <ArrowUpRight className="size-4 shrink-0 opacity-60" />
                                </button>
                            ))}
                        </div>

                        {configuringOfficial ? (
                            <div className="miora-connector-connect-box">
                                <div className="miora-connector-mode-pills">
                                    <button type="button" className={`miora-connector-mode-pill ${connectMode === "mcp" ? "is-active" : ""}`} onClick={() => setConnectMode("mcp")}>
                                        MCP 协议直连
                                    </button>
                                    <button type="button" className={`miora-connector-mode-pill ${connectMode === "token" ? "is-active" : ""}`} onClick={() => setConnectMode("token")}>
                                        API Token / 授权凭证
                                    </button>
                                </div>

                                {connectMode === "mcp" ? (
                                    <>
                                        <div className="miora-connector-field">
                                            <label>传输协议</label>
                                            <div className="miora-connector-mode-pills">
                                                <button type="button" className={`miora-connector-mode-pill ${transportDraft === "streamable_http" ? "is-active" : ""}`} onClick={() => setTransportDraft("streamable_http")}>
                                                    Streamable HTTP
                                                </button>
                                                <button type="button" className={`miora-connector-mode-pill ${transportDraft === "sse" ? "is-active" : ""}`} onClick={() => setTransportDraft("sse")}>
                                                    SSE
                                                </button>
                                            </div>
                                        </div>
                                        <div className="miora-connector-field">
                                            <label>MCP Server URL</label>
                                            <Input value={serverUrlDraft} onChange={(e) => setServerUrlDraft(e.target.value)} placeholder={selectedOfficial.defaultMcpUrl} />
                                        </div>
                                        <div className="miora-connector-field">
                                            <label>{selectedOfficial.authLabel}（可选）</label>
                                            <Input.Password value={tokenDraft} onChange={(e) => setTokenDraft(e.target.value)} placeholder={selectedOfficial.authPlaceholder} />
                                        </div>
                                    </>
                                ) : (
                                    <div className="miora-connector-field">
                                        <label>{selectedOfficial.authLabel}</label>
                                        <Input.Password value={tokenDraft} onChange={(e) => setTokenDraft(e.target.value)} placeholder={selectedOfficial.authPlaceholder} />
                                    </div>
                                )}

                                <div className="flex items-center gap-2 pt-1">
                                    <Button type="primary" block loading={savingOfficial} onClick={() => void handleConnectOfficial()}>
                                        保存并测试连接
                                    </Button>
                                    {selectedBackendConn ? (
                                        <Button danger onClick={() => void handleDisconnectOfficial(selectedOfficial)}>
                                            断开连接
                                        </Button>
                                    ) : null}
                                </div>
                            </div>
                        ) : (
                            <button type="button" className="miora-connector-primary-cta" onClick={() => setConfiguringOfficial(true)}>
                                <Link2 className="size-4" />
                                <span>{selectedBackendConn ? "管理连接配置" : "连接"}</span>
                            </button>
                        )}
                    </div>
                ) : null}
            </Modal>

            {/* Real Yingce Custom MCP Connector Editor (Streamable HTTP / SSE / Params / Tool Authorization) */}
            {customEditorOpen ? (
                <MCPConnectionEditor
                    scope="user"
                    connection={editingConnection}
                    onClose={() => {
                        setCustomEditorOpen(false);
                        setEditingConnection(undefined);
                    }}
                    onSaved={() => {
                        void queryClient.invalidateQueries({ queryKey: ["agent-mcp-connections", "user"] });
                        setCustomEditorOpen(false);
                        setEditingConnection(undefined);
                        setActiveTab("custom");
                    }}
                />
            ) : null}
        </div>
    );
}
