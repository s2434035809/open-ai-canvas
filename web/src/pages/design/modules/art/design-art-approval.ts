import type { AgentApproval, AgentRun } from "@/services/api/agent";

export type PendingArtApproval = { runId: string; value: AgentApproval };

/** Keep approval events tied to the completed run result, which owns the run id. */
export function resolvePendingArtApproval(
    result: { runId?: string; status: AgentRun["status"]; approval?: AgentApproval },
    eventApproval?: AgentApproval,
): PendingArtApproval | null {
    if (result.status !== "waiting_approval" || !result.runId) return null;
    const value = result.approval || eventApproval;
    return value ? { runId: result.runId, value } : null;
}
