import { ShopCanvasGlyph } from "./shop-canvas-glyph";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Tooltip } from "antd";

import { localForageStorageForScope } from "@/lib/localforage-storage";
import { getActiveUserScope } from "@/lib/user-scope";
import { createClientUUID } from "@/lib/client-id";
import { upsertTextMessage } from "@/lib/canvas/cloud-agent-events";
import type { CloudAgentChatMessage } from "@/components/canvas/canvas-cloud-agent-chat-ui";
import { buildCreationAgentRunInput, creationAgentImageInputError, creationManagedModelSelection } from "@/pages/create/creation-agent-request";
import { useCommerceAdminModels } from "@/pages/meiye-commerce/admin-models";
import { platforms } from "@/pages/meiye-commerce/catalog";
import { cancelAgentRun, createAgentRun, isAgentAdmissionRejection, sendAgentMessage, subscribeAgentEvents, type AgentRun, type CreateAgentRunInput } from "@/services/api/agent";
import type { EcommerceReference } from "@/services/api/meiye-ecommerce";
import { ApiError } from "@/services/api/request";
import { modelDisplayName, selectableModelsByCapability, type AiConfig } from "@/stores/use-config-store";
import { useShopAgentStore } from "./shop-agent-store";

export type ShopBrief = { scene?: string; platform?: string; imageModel?: string; ratio?: string; references: EcommerceReference[] };
type Pending = { input: CreateAgentRunInput; parentId?: string };
type Session = { messages: (CloudAgentChatMessage & { brief?: ShopBrief })[]; run: AgentRun | null; cursor: number; pending: Pending | null };
const EMPTY: Session = { messages: [], run: null, cursor: 0, pending: null };
const KEY = "shop-canvas-assistant-v1";
const terminal = (run: AgentRun | null) => !run || (!run.cleanupPending && ["completed", "failed", "cancelled", "rejected"].includes(run.status));

function commercePrompt(text: string, brief: ShopBrief, config: AiConfig) {
    const platform = platforms.find(([value]) => value === brief.platform)?.[1];
    return [
        "你是电商 Agent，专注商品主图、详情页、模特换装、批量换装、图像精修、商品视频和电商画布。保持商品外观、材质、图案和规格事实一致。先给出可执行的方案和合适的电商工具，只追问关键的缺失信息。不能宣称已经生成、扣费或修改画布，用户在工具中确认后才提交。",
        brief.scene && `创作场景：${brief.scene}`,
        platform && `投放平台：${platform}`,
        brief.imageModel && `生图模型：${modelDisplayName(config, brief.imageModel)}`,
        brief.ratio && `画面比例：${brief.ratio}`,
        `用户需求：${text}`,
    ]
        .filter(Boolean)
        .join("\n");
}

/** 首页与工作台抽屉使用同一份电商会话，附件只引用当前账号的云端资源。 */
export function useShopCanvasAssistant(scope: string, config: AiConfig) {
    const admin = useCommerceAdminModels(config);
    const models = selectableModelsByCapability(config, "text");
    const [selectedModel, setSelectedModel] = useState("");
    const preparedPrompt = useShopAgentStore((s) => s.prompt);
    const [session, setSession] = useState<Session>(EMPTY);
    const lastUser = session.messages.findLast((message) => message.role === "user");
    const [editedBrief, setBrief] = useState<ShopBrief>();
    const brief = editedBrief ?? lastUser?.brief ?? { references: [] };
    const preferred = brief.references.length ? admin.visionModel : admin.planningModel;
    const model = models.includes(selectedModel) ? selectedModel : models.includes(preferred) ? preferred : models[0] || "";
    const current = useRef<Session>(EMPTY);
    const [loaded, setLoaded] = useState(false);
    const [draft, setDraft] = useState(() => useShopAgentStore.getState().drafts[scope] || "");
    useEffect(() => {
        useShopAgentStore.getState().setDraft(scope, draft);
    }, [scope, draft]);
    useEffect(() => {
        if (preparedPrompt) {
            setDraft(preparedPrompt);
            useShopAgentStore.setState({ prompt: "" });
        }
    }, [preparedPrompt]);
    const [busy, setBusy] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    const [error, setError] = useState("");
    const writes = useRef<Promise<unknown>>(Promise.resolve());
    const sending = useRef(false);
    const preparing = useRef(false);
    const alive = useRef(false);
    const storage = localForageStorageForScope(scope);
    const update = (next: Session) => {
        current.current = next;
        setSession(next);
        const data = JSON.stringify(next);
        writes.current = writes.current.catch(() => undefined).then(() => storage.setItem(KEY, data));
        return writes.current;
    };
    useEffect(() => {
        alive.current = true;
        setLoaded(false);
        void Promise.resolve(storage.getItem(KEY))
            .then((raw) => {
                if (!alive.current) return;
                let value = EMPTY;
                try {
                    const parsed = raw ? (JSON.parse(String(raw)) as Session) : null;
                    if (parsed && Array.isArray(parsed.messages)) value = { messages: parsed.messages, run: parsed.run || null, cursor: Number(parsed.cursor) || 0, pending: parsed.pending || null };
                } catch {
                    /* Ignore invalid local cache. */
                }
                current.current = value;
                setSession(value);
                setLoaded(true);
            })
            .catch(() => {
                if (alive.current) setError("无法读取电商助手对话，请刷新重试");
            });
        return () => {
            alive.current = false;
        };
    }, [scope]);

    const runId = session.run?.id;
    useEffect(() => {
        if (!loaded || !runId) return;
        return subscribeAgentEvents(
            runId,
            (event) => {
                if (!alive.current || current.current.run?.id !== runId) return;
                const old = current.current;
                const payload = event.payload || {};
                let messages = old.messages;
                let run = old.run;
                if (["assistant_delta", "assistant_message", "assistant_snapshot"].includes(event.type)) {
                    const text = String(payload.text || payload.summary || payload.message || "");
                    messages = upsertTextMessage(messages, String(payload.messageId || event.eventId), text, event.type === "assistant_delta");
                }
                if (event.type === "user_question" && payload.question) {
                    const options = Array.isArray(payload.options) ? payload.options.map((option) => option.label).filter(Boolean) : [];
                    const fields = Array.isArray(payload.fields) ? payload.fields.map((field) => field.title || field.label).filter(Boolean) : [];
                    messages = upsertTextMessage(messages, event.eventId, [payload.question, options.join(" / "), fields.join("、")].filter(Boolean).join("\n"), false);
                }
                if (event.type === "run_status" && run) {
                    run = { ...run, status: (payload.status || run.status) as AgentRun["status"], cleanupPending: Boolean(payload.cleanupPending), failureMessage: String(payload.failureMessage || "") };
                }
                if ((event.type === "run_failed" || event.type === "error") && run) {
                    run = { ...run, status: "failed", failureMessage: String(payload.message || payload.text || "本轮对话失败") };
                }
                void update({ ...old, messages, run, cursor: Math.max(old.cursor, event.seq || 0) }).catch(() => {
                    if (alive.current) setError("对话状态未能保存到本机，请检查浏览器存储空间。");
                });
            },
            {
                after: current.current.cursor,
                onError: () => {
                    if (alive.current) setError("连接中断，刷新页面可继续查看本轮状态。");
                },
            },
        );
    }, [loaded, runId]);

    const dispatch = async (pending: Pending, retry = false) => {
        if (sending.current) return;
        sending.current = true;
        setBusy(true);
        setError("");
        try {
            if (retry) await update(current.current);
            if (getActiveUserScope() !== scope) return;
            const result = pending.parentId ? await sendAgentMessage(pending.parentId, pending.input) : await createAgentRun(pending.input);
            if (!alive.current || getActiveUserScope() !== scope) return;
            await update({ ...current.current, run: result.run, cursor: 0, pending: null }).catch(() => {
                if (alive.current) setError("请求已提交，但对话状态未能保存到本机，请检查浏览器存储空间。");
            });
        } catch (cause) {
            if (!alive.current) return;
            // 重试时被拒不能排除首次请求已被接受，继续沿用同一幂等键。
            if (!retry && cause instanceof ApiError && isAgentAdmissionRejection(cause)) {
                const prior = current.current;
                const message = prior.messages.find((item) => item.id === pending.input.idempotencyKey);
                const status = cause.status === 200 ? cause.code : cause.status;
                const expired = pending.parentId && (status === 404 || cause.reason === "agent_session_stale_parent" || cause.reason === "agent_conversation_stale_parent");
                setDraft((value) => value || message?.text || "");
                setBrief(message?.brief);
                setError(expired ? `${cause.message}。重新发送将开启新会话。` : cause.message);
                try {
                    await update({ ...prior, ...(expired ? { run: null, cursor: 0 } : {}), pending: null, messages: prior.messages.filter((item) => item.id !== pending.input.idempotencyKey) });
                } catch {
                    setError("无法更新请求记录，请检查浏览器存储空间。");
                }
            } else setError(cause instanceof Error ? `${cause.message}。可重试同一请求，不会新建另一条请求。` : "提交状态未确认，请重试同一请求。");
        } finally {
            sending.current = false;
            if (alive.current) setBusy(false);
        }
    };
    const running = !terminal(session.run);
    const locked = !loaded || busy || Boolean(session.pending);
    const newImage = brief.references.some((ref) => !lastUser?.brief?.references.some((old) => old.resourceId === ref.resourceId));
    const canSend = !locked && !running && Boolean(draft.trim() || newImage);
    const submit = async () => {
        if (!canSend || preparing.current) return;
        const text = draft.trim() || "请分析商品图，给出电商创作建议。";
        if (!model) {
            setError(admin.problem || "电商助手模型正在加载或尚未配置");
            return;
        }
        const imageError = creationAgentImageInputError(config, model, brief.references.length);
        if (imageError) {
            setError(imageError);
            return;
        }
        preparing.current = true;
        setCancelling(false);
        setBusy(true);
        try {
            if (!alive.current || getActiveUserScope() !== scope) return;
            const input = buildCreationAgentRunInput({
                prompt: commercePrompt(text, brief, config),
                permissionMode: "read_only",
                textSelection: creationManagedModelSelection(config, model),
                attachments: brief.references.map((ref) => ({
                    name: Array.from(ref.name?.trim() || "商品图")
                        .slice(0, 120)
                        .join(""),
                    storageKey: `resource:${ref.resourceId}`,
                    type: "image/*",
                    role: "product",
                })),
                attachmentMode: "replace",
                idempotencyKey: createClientUUID(),
            });
            // 旧的 canvas 场景只能展示历史，服务端禁止跨场景追加消息。
            const parent = current.current.run;
            const pending = { input, parentId: parent?.surface === "creation" ? parent.id : undefined };
            await update({ ...current.current, messages: [...current.current.messages, { id: input.idempotencyKey, role: "user", text, brief }], pending });
            setDraft("");
            await dispatch(pending);
        } catch (cause) {
            if (alive.current) setError(cause instanceof Error ? cause.message : "无法准备对话，请重试");
        } finally {
            preparing.current = false;
            if (alive.current) setBusy(false);
        }
    };
    const cancel = async () => {
        if (!session.run || cancelling) return;
        setCancelling(true);
        try {
            await cancelAgentRun(session.run.id);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "停止失败，请重试");
            setCancelling(false);
        }
    };
    const pending = session.pending;
    const retry = pending ? () => dispatch(pending, true) : undefined;
    const failure = session.run?.status === "failed" ? session.run.failureMessage || "对话失败，请重新描述需求。" : "";
    return { config, model, models, setSelectedModel, brief, setBrief, draft, setDraft, lastUser, messages: session.messages, running, locked, canSend, cancelling, error: error || failure, submit, cancel, retry, busy };
}

export type ShopAssistant = ReturnType<typeof useShopCanvasAssistant>;

export function ShopAgentModel({ assistant }: { assistant: ShopAssistant }) {
    const { config, model, models, setSelectedModel, running, locked } = assistant;
    return (
        <label className="shop-agent-model">
            <span>策划模型</span>
            <select aria-label="电商 Agent 模型" value={model} onChange={(event) => setSelectedModel(event.target.value)} disabled={locked || running}>
                {models.length ? (
                    models.map((value) => (
                        <option key={value} value={value}>
                            {modelDisplayName(config, value)}
                        </option>
                    ))
                ) : (
                    <option value="">暂无可用文本模型</option>
                )}
            </select>
        </label>
    );
}

export function ShopConversation({ assistant, studio, children }: { assistant: ShopAssistant; studio?: boolean; children?: ReactNode }) {
    const { messages, running, cancelling, error, retry, busy } = assistant;
    const thread = useRef<HTMLDivElement>(null);
    const prefix = studio ? "commerce-studio" : "sp-canvas-chat";
    useEffect(() => {
        if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
    }, [messages, running]);
    return (
        <>
            {messages.length || !studio ? (
                <div className={`${prefix}-messages`} ref={thread} data-canvas-wheel-scroll aria-live="polite">
                    {!messages.length ? <p>告诉我商品、目标平台和视觉需求，我可以帮你整理卖点与创作思路。</p> : null}
                    {messages.slice(-60).map((item) => (
                        <div key={item.id} className={`${prefix}-message`} data-role={item.role}>
                            {item.text}
                        </div>
                    ))}
                    {running ? <p role="status">{cancelling ? "正在停止本轮对话…" : "电商助手正在思考…"}</p> : null}
                    {!running && !error && messages.at(-1)?.role === "assistant" ? children : null}
                </div>
            ) : null}
            {error ? (
                <p className={`${prefix}-error`} role="alert">
                    {error}
                </p>
            ) : null}
            {retry && !busy ? (
                <button type="button" className={studio ? "miora-studio-pill-btn" : undefined} onClick={() => void retry()}>
                    重试未确认的请求
                </button>
            ) : null}
        </>
    );
}

export function ShopCanvasAssistant({ scope, config }: { scope: string; config: AiConfig }) {
    const assistant = useShopCanvasAssistant(scope, config);
    const { draft, setDraft, brief, setBrief, submit, cancel, running, locked, canSend, cancelling, busy } = assistant;
    return (
        <section className="sp-canvas-chat" aria-label="电商助手对话">
            <ShopAgentModel assistant={assistant} />
            <ShopConversation assistant={assistant} />
            {brief.references.length ? (
                <button type="button" disabled={locked || running} onClick={() => setBrief({ ...brief, references: [] })}>
                    移除本轮的 {brief.references.length} 张商品图
                </button>
            ) : null}
            <div className="sp-canvas-chat-input">
                <textarea
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder="描述商品或视觉需求"
                    aria-label="电商助手输入"
                    rows={2}
                    disabled={locked}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                            event.preventDefault();
                            void submit();
                        }
                    }}
                />
                {running ? (
                    <Tooltip title="停止当前回复">
                        <button type="button" aria-label="停止电商助手" disabled={cancelling} onClick={() => void cancel()}>
                            <ShopCanvasGlyph name="stop" size={14} />
                        </button>
                    </Tooltip>
                ) : (
                    <Tooltip title="发送 · Enter；换行 · Shift Enter">
                        <button type="button" aria-label="发送给电商助手" disabled={!canSend} onClick={() => void submit()}>
                            {busy ? <ShopCanvasGlyph name="spinner" size={16} /> : <ShopCanvasGlyph name="send" size={16} />}
                        </button>
                    </Tooltip>
                )}
            </div>
        </section>
    );
}
