import { projectDraft, type EcommerceProject } from "@/services/api/meiye-ecommerce";
import {
    getEcommerceDirectionsReceipt as getPreviousDirectionsReceipt,
    getEcommercePlanningReceipt as getPreviousPlanningReceipt,
    readEcommerceWorkspace as readPreviousWorkspace,
} from "@/services/ecommerce-session";
import { getEcommerceDirectionsReceipt, getEcommercePlanningReceipt, readEcommerceWorkspace, type EcommerceWorkspaceCheckpoint } from "@/services/meiye-ecommerce-session";

type WorkspaceEntryOptions = {
    allowPreviousWorkspace?: boolean;
    requestedProjectId?: string | null;
    newWorkspaceId?: string | null;
    incoming?: boolean;
};

export type EcommerceWorkspaceRecovery = {
    checkpoint: EcommerceWorkspaceCheckpoint | null;
    previousWorkspace: boolean;
};

export async function readEcommerceWorkspaceForEntry(scope: string, options: WorkspaceEntryOptions = {}): Promise<EcommerceWorkspaceRecovery> {
    if (options.incoming) return { checkpoint: null, previousWorkspace: false };
    const checkpoint = await readEcommerceWorkspace(scope);
    if (checkpoint || !options.allowPreviousWorkspace || options.requestedProjectId || options.newWorkspaceId) return { checkpoint, previousWorkspace: false };
    const previous = await readPreviousWorkspace(scope);
    return { checkpoint: previous, previousWorkspace: Boolean(previous) };
}

export function canRestoreEcommerceCheckpoint(
    checkpoint: EcommerceWorkspaceCheckpoint | null,
    saved: EcommerceProject | null,
    options: { orphaned?: boolean; convertedFrom?: Pick<EcommerceProject, "id" | "revision"> | null } = {},
): boolean {
    if (!checkpoint) return false;
    if (!saved) return true;
    const execution = projectDraft(saved).execution;
    if (execution?.status === "queued" || execution?.status === "running") return false;
    if (options.orphaned) return true;
    if (checkpoint.project?.id !== saved.id) return false;
    const converted = options.convertedFrom;
    // Conversion alone must not discard unsaved edits. A later server revision
    // still wins, including writes observed by the conversion response's GET.
    const revision = converted?.id === saved.id && saved.revision === converted.revision + 1 ? converted.revision : saved.revision;
    return (checkpoint.project?.revision || 0) >= revision;
}

export function readEcommerceRecoveryReceipts(scope: string, projectId: string, previousCheckpoint?: EcommerceWorkspaceCheckpoint | null) {
    const includePrevious = previousCheckpoint?.project?.id === projectId;
    return {
        planningTaskId: getEcommercePlanningReceipt(scope, projectId) || (includePrevious ? getPreviousPlanningReceipt(scope, projectId) : null),
        directionsTaskId: getEcommerceDirectionsReceipt(scope, projectId) || (includePrevious ? getPreviousDirectionsReceipt(scope, projectId) : null),
    };
}
