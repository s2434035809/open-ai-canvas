import { describe, expect, test } from "bun:test";

import type { AgentApproval } from "../src/services/api/agent";
import { resolvePendingArtApproval } from "../src/pages/design/modules/art/design-art-approval";

const approval: AgentApproval = {
    approvalId: "approval-1",
    call: { id: "call-1", function: { name: "design_add_element", arguments: "{}" } },
    reason: "确认添加标题",
};

describe("创意画板 Agent 审批", () => {
    test("将 approval_required 收到的审批绑定到最终 waiting run 的真实 runId", () => {
        expect(resolvePendingArtApproval({ runId: "run-42", status: "waiting_approval" }, approval)).toEqual({ runId: "run-42", value: approval });
    });

    test("优先采用 run result 中的审批信息", () => {
        const finalApproval = { ...approval, reason: "最终审批信息" };
        expect(resolvePendingArtApproval({ runId: "run-43", status: "waiting_approval", approval: finalApproval }, approval)).toEqual({ runId: "run-43", value: finalApproval });
    });

    test("不保留已完成/拒绝状态的审批，或缺少真实 runId 的审批", () => {
        expect(resolvePendingArtApproval({ runId: "run-44", status: "completed", approval }, approval)).toBeNull();
        expect(resolvePendingArtApproval({ status: "waiting_approval", approval }, approval)).toBeNull();
    });
});
