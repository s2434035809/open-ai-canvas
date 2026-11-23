import { useState } from "react";
import { Alert, Button, Input, Space } from "antd";
import { useDesignXiaoying, type DesignXiaoyingResult } from "../../../shared/use-design-xiaoying";
import { getAgentRun } from "@/services/api/agent";
import { craftError } from "./craft-storage";

export function CraftAiAssistant({ title, instruction, context, onApply }: { title: string; instruction: string; context: string; onApply: (text: string) => void | Promise<void> }) {
    const agent = useDesignXiaoying();
    const [prompt, setPrompt] = useState("");
    const [error, setError] = useState("");
    const [pending, setPending] = useState<DesignXiaoyingResult | null>(null);
    const [deciding, setDeciding] = useState(false);
    const [reply, setReply] = useState("");
    async function accept(result: DesignXiaoyingResult) {
        if (result.status === "waiting_approval") {
            setPending(result);
            return;
        }
        setPending(null);
        if (result.status !== "completed") throw new Error(result.failureMessage || `小影本轮状态：${result.status}`);
        const text = result.assistantText || result.summary;
        if (!text.trim()) throw new Error("小影没有返回可应用的内容。");
        setReply(text);
        await onApply(text);
    }
    async function run() {
        setError("");
        try {
            await accept(await agent.run({ prompt: `${instruction}\n用户要求：${prompt}\n当前文档内容：\n${context}`, surface: "creation" }));
        } catch (error) {
            setError(craftError(error));
        }
    }
    async function decide(decision: "approve" | "reject") {
        if (!pending?.runId || !pending.approval || deciding) return;
        setDeciding(true);
        setError("");
        try {
            const response = await agent.decideApproval(pending.runId, pending.approval.approvalId, decision);
            if (!response.accepted) throw new Error("小影未接受本次审批，请重试。");
            if (decision === "reject") {
                setPending(null);
                return;
            }
            const { run } = await getAgentRun(pending.runId);
            await accept(await agent.resume(run));
        } catch (error) {
            setError(craftError(error));
        } finally {
            setDeciding(false);
        }
    }
    return (
        <aside className="craft-ai">
            <h3>{title}</h3>
            <p>由影策小影和系统文本模型处理。结果完成后应用到当前工程。</p>
            <Input.TextArea rows={4} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="描述内容、受众或改写方向" />
            <Space wrap>
                <Button type="primary" loading={agent.busy} disabled={!prompt.trim() || Boolean(pending) || deciding} onClick={() => void run()}>
                    小影生成
                </Button>
                {agent.busy && <Button onClick={agent.stop}>停止</Button>}
            </Space>
            {pending?.approval && (
                <Alert
                    type="warning"
                    title="小影需要批准后继续"
                    description={
                        <Space>
                            <Button loading={deciding} disabled={deciding} onClick={() => void decide("approve")}>
                                批准
                            </Button>
                            <Button disabled={deciding} onClick={() => void decide("reject")}>
                                拒绝
                            </Button>
                        </Space>
                    }
                />
            )}
            {(error || agent.error) && <Alert type="error" title={error || agent.error} />}
            {reply && (
                <details>
                    <summary>小影返回内容</summary>
                    <pre>{reply}</pre>
                </details>
            )}
        </aside>
    );
}
