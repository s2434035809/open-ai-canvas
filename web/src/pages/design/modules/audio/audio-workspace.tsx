import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "antd";
import type { AiConfig } from "@/stores/use-config-store";
import { cancelAgentRun, getAgentRun } from "@/services/api/agent";
import { useDesignXiaoying, type DesignXiaoyingInput, type DesignXiaoyingResult } from "../../shared/use-design-xiaoying";
import { audioError } from "./audio-media";
import { audioModels, settingsForAudioModel, type AudioSettings, type AudioVoice } from "./audio-model";
import type { useAudioLibrary } from "./use-audio-library";

export type AudioWorkspace = ReturnType<typeof useAudioLibrary> & {
    config: AiConfig;
    voices: AudioVoice[];
    favorite: (id: string) => void;
};

export function useAudioSelection(config: AiConfig, operation: "tts" | "sts" = "tts") {
    const models = useMemo(() => audioModels(config, operation), [config, operation]);
    const [model, setModel] = useState(() => (models.includes(config.audioModel) ? config.audioModel : models[0] || ""));
    const [settings, setSettings] = useState<AudioSettings>(() => settingsForAudioModel(config, model));
    useEffect(() => {
        if (!models.includes(model)) {
            const next = models[0] || "";
            setModel(next);
            setSettings(settingsForAudioModel(config, next));
        }
    }, [models, model, config]);
    const selectModel = (value: string) => {
        setModel(value);
        setSettings((current) => settingsForAudioModel(config, value, current));
    };
    const selectVoice = (voice: AudioVoice) => {
        setModel(voice.model);
        setSettings(voice.settings ? { ...voice.settings, voice: voice.value } : { ...settingsForAudioModel(config, voice.model), voice: voice.value });
    };
    return { models, model, settings, setSettings, selectModel, selectVoice };
}

/** One local operation owns decoding/uploading as well as the host task wait. */
export function useAudioOperation(cancelHost?: () => void) {
    const current = useRef<AbortController | null>(null);
    const cancelRef = useRef(cancelHost);
    cancelRef.current = cancelHost;
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    useEffect(
        () => () => {
            current.current?.abort();
            cancelRef.current?.();
        },
        [],
    );
    const cancel = useCallback(() => {
        current.current?.abort();
        cancelRef.current?.();
    }, []);
    const perform = async <T,>(action: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> => {
        if (current.current) return;
        const controller = new AbortController();
        current.current = controller;
        setBusy(true);
        setError("");
        try {
            return await action(controller.signal);
        } catch (cause) {
            if (!controller.signal.aborted) setError(audioError(cause));
            return undefined;
        } finally {
            if (current.current === controller) {
                current.current = null;
                setBusy(false);
            }
        }
    };
    return { busy, error, setError, perform, cancel };
}

/** Keep the original caller suspended while the existing Cloud Agent approval flow is resolved. */
export function useAudioAssistant() {
    const agent = useDesignXiaoying();
    const [approval, setApproval] = useState<DesignXiaoyingResult | null>(null);
    const [error, setError] = useState("");
    const [deciding, setDeciding] = useState(false);
    const mounted = useRef(true);
    type Caller = { resolve: (text: string) => void; reject: (cause: unknown) => void; signal?: AbortSignal; abort: () => void; runId?: string; deciding: boolean; cancelled: boolean };
    const pending = useRef<Caller | null>(null);
    const cancelRemote = (caller: Caller) => {
        if (!caller.runId) return;
        void cancelAgentRun(caller.runId).catch((cause) => {
            if (mounted.current) setError(`小影任务取消未成功：${audioError(cause)}。请到小影任务中确认状态。`);
        });
    };
    const finish = (result: DesignXiaoyingResult, expected = pending.current) => {
        if (!expected || expected !== pending.current) return;
        expected.runId = result.runId || expected.runId;
        if (result.status === "waiting_approval" && result.approval && result.runId) {
            setApproval(result);
            return;
        }
        const caller = pending.current;
        if (!caller) return;
        pending.current = null;
        caller.signal?.removeEventListener("abort", caller.abort);
        setApproval(null);
        setDeciding(false);
        if (result.status !== "completed") caller.reject(new Error(result.failureMessage || `小影任务${result.status === "cancelled" ? "已取消" : "未完成"}，请重试。`));
        else if (!(result.assistantText || result.summary).trim()) caller.reject(new Error("小影没有返回文字，请重试。"));
        else caller.resolve((result.assistantText || result.summary).trim());
    };
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            const caller = pending.current;
            pending.current = null;
            if (caller) {
                caller.cancelled = true;
                caller.signal?.removeEventListener("abort", caller.abort);
                cancelRemote(caller);
                caller.reject(new DOMException("页面已离开", "AbortError"));
            }
        };
    }, []);
    const ask = (input: DesignXiaoyingInput): Promise<string> => {
        if (pending.current) return Promise.reject(new Error("小影正在处理上一轮请求。"));
        setError("");
        return new Promise<string>((resolve, reject) => {
            const abort = () => {
                if (pending.current !== caller) return;
                caller.cancelled = true;
                agent.stop();
                cancelRemote(caller);
                pending.current = null;
                caller.signal?.removeEventListener("abort", caller.abort);
                setApproval(null);
                setDeciding(false);
                caller.reject(new DOMException("已取消", "AbortError"));
            };
            const caller: Caller = { resolve, reject, signal: input.signal, abort, deciding: false, cancelled: false };
            pending.current = caller;
            input.signal?.addEventListener("abort", abort, { once: true });
            if (input.signal?.aborted) {
                abort();
                return;
            }
            void agent
                .run({
                    ...input,
                    onRunCreated: (run) => {
                        caller.runId = run.id;
                        input.onRunCreated?.(run);
                        if (caller.cancelled) cancelRemote(caller);
                    },
                })
                .then((result) => finish(result, caller))
                .catch((cause) => {
                    if (pending.current !== caller) return;
                    pending.current = null;
                    caller.signal?.removeEventListener("abort", caller.abort);
                    setApproval(null);
                    caller.reject(cause);
                });
        });
    };
    const decide = async (decision: "approve" | "reject") => {
        if (!approval?.approval || !approval.runId) return;
        const caller = pending.current;
        if (!caller || caller.deciding || caller.cancelled) return;
        caller.deciding = true;
        setDeciding(true);
        setError("");
        try {
            const response = await agent.decideApproval(approval.runId, approval.approval.approvalId, decision);
            if (caller.cancelled || pending.current !== caller) {
                cancelRemote(caller);
                return;
            }
            if (!response.accepted) throw new Error("小影未接受本次审批，请刷新任务状态后重试。");
            if (decision === "reject") {
                finish({ ...approval, status: "rejected" }, caller);
                return;
            }
            const { run } = await getAgentRun(approval.runId, caller.signal);
            if (pending.current !== caller || caller.cancelled) {
                cancelRemote(caller);
                return;
            }
            const result = await agent.resume(run, { signal: caller.signal });
            finish(result, caller);
        } catch (cause) {
            if (pending.current === caller && !caller.cancelled) setError(audioError(cause));
        } finally {
            caller.deciding = false;
            if (pending.current === caller) setDeciding(false);
        }
    };
    return {
        ask,
        busy: agent.busy || Boolean(approval),
        available: agent.models.length > 0,
        panel: approval ? (
            <section className="audio-assistant-approval" role="status">
                <strong>小影请求你的确认</strong>
                <p>{approval.approval?.reason || approval.approval?.call.function.name}</p>
                <div className="audio-row">
                    <Button disabled={agent.busy || deciding} onClick={() => void decide("reject")}>
                        拒绝
                    </Button>
                    <Button type="primary" loading={agent.busy || deciding} onClick={() => void decide("approve")}>
                        确认并继续
                    </Button>
                </div>
                {error ? (
                    <p role="alert" className="audio-error">
                        {error}
                    </p>
                ) : null}
            </section>
        ) : error ? (
            <p role="alert" className="audio-error">
                {error}
            </p>
        ) : null,
    };
}
