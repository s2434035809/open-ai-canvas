import { afterAll, expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { EcommerceWorkspaceCheckpoint as PreviousCheckpoint } from "../../src/services/ecommerce-session";
import type { EcommerceProject } from "../../src/services/api/meiye-ecommerce";

const dom = new Window({ url: "http://localhost:13000/studio/commerce/agent" });
const globals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage })) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const localforage = (await import("localforage")).default;
const previous = await import("../../src/services/ecommerce-session");
const current = await import("../../src/services/meiye-ecommerce-session");
const { emptyEcommerceDraft: previousDraft } = await import("../../src/services/api/ecommerce");
const { emptyEcommerceDraft } = await import("../../src/services/api/meiye-ecommerce");
const { setActiveUserScope, scopedStorageKey } = await import("../../src/lib/user-scope");
const { canRestoreEcommerceCheckpoint, readEcommerceRecoveryReceipts, readEcommerceWorkspaceForEntry } = await import("../../src/services/meiye-ecommerce-recovery");

// Exercise the real cache modules and scoped keys with localforage's browser
// storage driver; no API, session, or recovery implementation is replaced.
await localforage.setDriver(localforage.LOCALSTORAGE);

afterAll(async () => {
    await localforage.clear();
    for (const [key, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
    await dom.happyDOM.close();
});

function scope() {
    const value = crypto.randomUUID();
    setActiveUserScope(value);
    return value;
}

function project(id = crypto.randomUUID(), revision = 4): EcommerceProject {
    return { id, revision, name: "已保存商品", status: "draft", draftJson: JSON.stringify(emptyEcommerceDraft()), planJson: "{}", createdAt: "", updatedAt: "" };
}

function checkpoint(saved: EcommerceProject | null = null): PreviousCheckpoint {
    const draft = {
        ...previousDraft(),
        productName: "未保存咖啡商品",
        instruction: "保留当前编辑",
        references: [{ resourceId: "original-product", role: "primary" as const }],
        skus: [{ id: "sku-1", name: "深烘焙", color: "", spec: "250g", packaging: "袋装", claims: "", price: "", count: 1, resourceId: "sku-photo" }],
    };
    return {
        sessionId: crypto.randomUUID(),
        draft,
        plan: { productSummary: "尚未保存的计划", confirmedFacts: [], uncertainFacts: [], visualStrategy: "保留原风格", qualityChecks: [], images: [], inputSignature: "original-plan-signature" },
        project: saved,
        creationMode: "direct",
        autoGenerate: true,
        submittedDraft: { ...draft, instruction: "之前已发送的需求" },
    };
}

test("未保存旧草稿只有替换入口显式承接，并仅向新 key 保存", async () => {
    const owner = scope();
    const saved = checkpoint();
    const oldKey = scopedStorageKey("ecommerce-workspace", owner);
    const oldValue = JSON.stringify(saved, null, 2);
    await localforage.setItem(oldKey, oldValue);
    expect(await current.readEcommerceWorkspace(owner)).toBeNull();
    expect(await readEcommerceWorkspaceForEntry(owner)).toEqual({ checkpoint: null, previousWorkspace: false });

    const recovery = await readEcommerceWorkspaceForEntry(owner, { allowPreviousWorkspace: true });
    expect(recovery).toEqual({ checkpoint: saved, previousWorkspace: true });
    const adopted = recovery.checkpoint!;
    expect(current.createEcommerceSession(owner, adopted.project, adopted.sessionId).id).toBe(saved.sessionId);
    expect(canRestoreEcommerceCheckpoint(adopted, null)).toBe(true);
    await current.writeEcommerceWorkspace(owner, adopted);

    expect(await localforage.getItem(oldKey)).toBe(oldValue);
    expect(await previous.readEcommerceWorkspace(owner)).toEqual(saved);
    expect(await current.readEcommerceWorkspace(owner)).toEqual(saved);
    expect(JSON.parse((await localforage.getItem<string>(scopedStorageKey("meiye-ecommerce-workspace", owner)))!)).toEqual(saved);
    expect(adopted.plan?.inputSignature).toBe("original-plan-signature");
    expect(adopted.submittedDraft?.instruction).toBe("之前已发送的需求");
});

test("已有新检查点优先，不读取旧任务回执", async () => {
    const owner = scope();
    const savedProject = project();
    const old = checkpoint(savedProject);
    const next = { ...checkpoint(savedProject), draft: { ...emptyEcommerceDraft(), instruction: "新工作台编辑" } };
    await previous.writeEcommerceWorkspace(owner, old);
    previous.setEcommercePlanningReceipt(owner, savedProject.id, "old-planning");
    previous.setEcommerceDirectionsReceipt(owner, savedProject.id, "old-directions");
    await current.writeEcommerceWorkspace(owner, next);
    const recovery = await readEcommerceWorkspaceForEntry(owner, { allowPreviousWorkspace: true });
    expect(recovery).toEqual({ checkpoint: next, previousWorkspace: false });
    expect(readEcommerceRecoveryReceipts(owner, savedProject.id)).toEqual({ planningTaskId: null, directionsTaskId: null });
    expect(await previous.readEcommerceWorkspace(owner)).toEqual(old);
});

test("显式项目、新工作区及外部交接不承接旧草稿", async () => {
    const owner = scope();
    await previous.writeEcommerceWorkspace(owner, checkpoint(project()));
    for (const options of [{ requestedProjectId: "requested-project" }, { newWorkspaceId: "fresh-session" }, { incoming: true }]) {
        expect(await readEcommerceWorkspaceForEntry(owner, { allowPreviousWorkspace: true, ...options })).toEqual({ checkpoint: null, previousWorkspace: false });
    }
});

test("承接只读取完全相同的用户和团队 scope", async () => {
    const owner = scope();
    const saved = checkpoint();
    await previous.writeEcommerceWorkspace(owner, saved);
    for (const isolated of [crypto.randomUUID(), `${owner}:team:another-team`]) {
        expect(await readEcommerceWorkspaceForEntry(isolated, { allowPreviousWorkspace: true })).toEqual({ checkpoint: null, previousWorkspace: false });
    }
    expect((await readEcommerceWorkspaceForEntry(owner, { allowPreviousWorkspace: true })).checkpoint).toEqual(saved);
});

test("旧回执仅补给实际采用的同项目旧检查点，新回执优先且旧 key 不变", async () => {
    const owner = scope();
    const savedProject = project();
    await previous.writeEcommerceWorkspace(owner, checkpoint(savedProject));
    previous.setEcommerceActiveProject(owner, savedProject.id);
    previous.setEcommercePlanningReceipt(owner, savedProject.id, "old-planning");
    previous.setEcommerceDirectionsReceipt(owner, savedProject.id, "old-directions");
    const oldKeys = ["ecommerce-active-project", `ecommerce-planning-task:${savedProject.id}`, `ecommerce-directions-task:${savedProject.id}`].map((key) => scopedStorageKey(key, owner));
    const before = oldKeys.map((key) => dom.localStorage.getItem(key));
    const recovery = await readEcommerceWorkspaceForEntry(owner, { allowPreviousWorkspace: true });
    const accepted = canRestoreEcommerceCheckpoint(recovery.checkpoint, savedProject);

    expect(accepted).toBe(true);
    expect(readEcommerceRecoveryReceipts(owner, savedProject.id, accepted && recovery.previousWorkspace ? recovery.checkpoint : null)).toEqual({ planningTaskId: "old-planning", directionsTaskId: "old-directions" });
    expect(readEcommerceRecoveryReceipts(owner, "another-project", recovery.checkpoint)).toEqual({ planningTaskId: null, directionsTaskId: null });
    expect(readEcommerceRecoveryReceipts(`${owner}:team:another-team`, savedProject.id, recovery.checkpoint)).toEqual({ planningTaskId: null, directionsTaskId: null });
    const updated = { ...savedProject, revision: savedProject.revision + 1 };
    const staleAccepted = canRestoreEcommerceCheckpoint(recovery.checkpoint, updated);
    expect(staleAccepted).toBe(false);
    expect(readEcommerceRecoveryReceipts(owner, savedProject.id, staleAccepted && recovery.previousWorkspace ? recovery.checkpoint : null)).toEqual({ planningTaskId: null, directionsTaskId: null });

    current.setEcommercePlanningReceipt(owner, savedProject.id, "new-planning");
    current.setEcommerceDirectionsReceipt(owner, savedProject.id, "new-directions");
    expect(readEcommerceRecoveryReceipts(owner, savedProject.id, recovery.checkpoint)).toEqual({ planningTaskId: "new-planning", directionsTaskId: "new-directions" });
    expect(oldKeys.map((key) => dom.localStorage.getItem(key))).toEqual(before);
});

test("单次 rounds 转换保留转换前有效编辑，不提高缓存 revision 或重写计划签名", () => {
    const saved = project();
    const cached = checkpoint(saved);
    const original = structuredClone(cached);
    expect(canRestoreEcommerceCheckpoint(cached, saved)).toBe(true);
    const converted = { ...saved, activeRoundId: "active-round", revision: saved.revision + 1 };
    expect(canRestoreEcommerceCheckpoint(cached, converted)).toBe(false);
    expect(canRestoreEcommerceCheckpoint(cached, converted, { convertedFrom: saved })).toBe(true);
    expect(cached).toEqual(original);
});

test("转换后并发写入、409重取及原本落后的缓存始终采用真实服务端版本", () => {
    const saved = project();
    const cached = checkpoint(saved);
    const converted = { ...saved, activeRoundId: "active-round", revision: saved.revision + 1 };
    const concurrent = { ...converted, revision: converted.revision + 1 };
    expect(canRestoreEcommerceCheckpoint(cached, concurrent, { convertedFrom: saved })).toBe(false);
    expect(canRestoreEcommerceCheckpoint(cached, converted, { convertedFrom: null })).toBe(false);
    expect(canRestoreEcommerceCheckpoint(checkpoint({ ...saved, revision: saved.revision - 1 }), converted, { convertedFrom: saved })).toBe(false);
    expect(canRestoreEcommerceCheckpoint(cached, { ...converted, id: "another-project" }, { convertedFrom: saved })).toBe(false);
});

test("服务端 queued 或 running 执行优先于所有本地编辑及转换豁免", () => {
    const saved = project();
    const cached = checkpoint({ ...saved, revision: saved.revision + 10 });
    for (const status of ["queued", "running"] as const) {
        const running = { ...saved, revision: saved.revision + 1, draftJson: JSON.stringify({ ...emptyEcommerceDraft(), execution: { id: "server-execution", status } }) };
        expect(canRestoreEcommerceCheckpoint(cached, running, { convertedFrom: saved })).toBe(false);
    }
});
