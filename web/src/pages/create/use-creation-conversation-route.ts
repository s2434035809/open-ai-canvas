import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";

export function useCreationConversationRoute(ready: boolean, userId: string | undefined, open: (id: string, signal: AbortSignal) => Promise<void>, deletedIds?: ReadonlySet<string>) {
    const { conversationId } = useParams<{ conversationId: string }>();
    const location = useLocation();
    const navigate = useNavigate();
    const openRef = useRef(open);
    openRef.current = open;
    const localNavigation = useRef<string | undefined>(undefined);
    const [resolution, setResolution] = useState({ key: "", error: "" });
    const key = `${userId || ""}:${location.key}`;
    const unavailable = Boolean(conversationId && deletedIds?.has(conversationId));

    useEffect(() => {
        if (!ready || !conversationId || unavailable) return;
        if (localNavigation.current === conversationId) {
            localNavigation.current = undefined;
            setResolution({ key, error: "" });
            return;
        }
        const controller = new AbortController();
        void openRef
            .current(conversationId, controller.signal)
            .then(() => {
                if (!controller.signal.aborted) setResolution({ key, error: "" });
            })
            .catch((error) => {
                if (!controller.signal.aborted) setResolution({ key, error: error instanceof Error ? error.message : "会话无法打开" });
            });
        return () => controller.abort();
    }, [ready, conversationId, key, unavailable]);

    const show = useCallback(
        (id: string, replace = false) => {
            const path = `/c/${encodeURIComponent(id)}`;
            if (location.pathname === path) return;
            localNavigation.current = id;
            void navigate(path, { replace });
        },
        [location.pathname, navigate],
    );

    return {
        conversationId,
        loading: Boolean(conversationId && !unavailable && (!ready || resolution.key !== key)),
        error: unavailable ? "会话已删除或已超过保留期限" : conversationId && resolution.key === key ? resolution.error : "",
        show,
    };
}

import { clearCreationConversationNavigation, publishCreationConversationNavigation } from "@/services/creation-conversation-snapshot";

/** 侧栏和历史抽屉共用首页状态；URL 只携带对话身份，不携带消息。 */
export function useCreationSidebarRoute({ scope, ready, activeId, canSelect, ids, onSelect, onNew }: { scope: string; ready: boolean; activeId: string; canSelect: boolean; ids: readonly string[]; onSelect: (id: string) => void; onNew: () => string }) {
    const [params, setParams] = useSearchParams();
    const { key } = useLocation();
    const requested = params.get("conversation");
    const handled = useRef("");
    const latest = useRef({ ids, onSelect, onNew });
    latest.current = { ids, onSelect, onNew };
    const selectRoute = (id: string) => {
        setParams(
            (current) => {
                const next = new URLSearchParams(current);
                if (id) next.set("conversation", id);
                else next.delete("conversation");
                return next;
            },
            { replace: true },
        );
    };

    useEffect(() => {
        publishCreationConversationNavigation(scope, ready ? activeId : "", ready && canSelect);
    }, [scope, ready, activeId, canSelect]);
    useEffect(() => () => clearCreationConversationNavigation(scope), [scope]);

    useEffect(() => {
        if (!ready || !requested) return;
        const identity = `${scope}:${key}:${requested}`;
        if (handled.current === identity) return;
        handled.current = identity;
        if (requested === activeId) return;
        // 忙碌时拒绝本次切换，不把它排队到生成结束后偷偷执行。
        if (!canSelect || (requested !== "new" && !latest.current.ids.includes(requested))) {
            selectRoute(activeId);
            return;
        }
        if (requested === "new") {
            selectRoute(latest.current.onNew());
        } else {
            latest.current.onSelect(requested);
        }
    }, [scope, key, requested, ready, activeId, canSelect]);

    return selectRoute;
}
