import { afterAll, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CreationHistorySync } from "../src/services/creation-history-sync";
import { historyMessagePayload } from "../src/services/creation-history-payload";
import type { CreationConversation } from "../src/pages/create/creation-types";

const dir = mkdtempSync(join(fileURLToPath(new URL(".", import.meta.url)), ".creation-dual-"));
const storagePath = join(dir, "storage.ts");
writeFileSync(
    storagePath,
    `
export const data = new Map();
export const getActiveUserScope = () => "owner";
export const localForageStorageForScope = (scope) => ({
 getItem: async (key) => data.get(scope + ":" + key) ?? null,
 setItem: async (key, value) => { data.set(scope + ":" + key, value); },
 removeItem: async (key) => { data.delete(scope + ":" + key); },
});`,
);
writeFileSync(
    join(dir, "conversations.ts"),
    readFileSync(new URL("../src/services/creation-conversation-store.ts", import.meta.url), "utf8")
        .replace('"@/lib/localforage-storage"', JSON.stringify(storagePath))
        .replace('"@/lib/user-scope"', JSON.stringify(storagePath)),
);
const store: typeof import("../src/services/creation-conversation-store") = await import(join(dir, "conversations.ts"));
const { data } = await import(storagePath);
const at = "2026-11-17T00:00:00Z";
const ordinary = (id: string): CreationConversation => ({ id, title: id, updatedAt: at, messages: [{ id: `${id}-m`, role: "user", mode: "image", content: "画图", createdAt: at }] });
const agent = (id: string): CreationConversation => ({ ...ordinary(id), agentSessionId: `session-${id}`, agentRunId: `run-${id}` });
const envelope = (conversations: CreationConversation[], extra: Record<string, unknown> = {}) => JSON.stringify({ version: 1, conversations, bases: {}, deleted: [], removedMessages: {}, conflicts: [], ...extra });
beforeEach(() => data.clear());
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("同步缓存存在时仍加载二开 Agent 会话，普通会话采用版本缓存", async () => {
    await store.saveCreationConversations([agent("agent"), ordinary("image"), ordinary("unsaved")]);
    data.set("owner:creation-history-sync-v1", envelope([{ ...ordinary("image"), title: "新标题" }]));
    const loaded = await store.loadCreationConversations<CreationConversation>();
    expect(loaded?.map((item) => item.id).sort()).toEqual(["agent", "image", "unsaved"]);
    expect(loaded?.find((item) => item.id === "agent")?.agentRunId).toBe("run-agent");
    expect(loaded?.find((item) => item.id === "image")?.title).toBe("新标题");
});

test("离线和已确认的删除均不被旧缓存复活，Agent 提升仍保留完整会话", async () => {
    await store.saveCreationConversations([ordinary("pending"), ordinary("confirmed"), agent("promoted")]);
    data.set("owner:creation-history-sync-v1", envelope([], { deleted: ["pending", "promoted"], bases: { confirmed: { deleted: true } } }));
    const loaded = await store.loadCreationConversations<CreationConversation>();
    expect(loaded?.map((item) => item.id)).toEqual(["promoted"]);
    expect(loaded?.[0].agentRunId).toBe("run-promoted");
});

test("会话归属只依据持久 Agent 身份，不因选中 Agent 输入模式误迁移普通消息", () => {
    expect(store.usesCreationAgentHistory({ ...ordinary("image"), composerMode: "agent" } as CreationConversation)).toBe(false);
    expect(store.usesCreationAgentHistory(agent("existing"))).toBe(true);
    expect(store.usesCreationAgentHistory({ ...ordinary("pending"), messages: [{ ...ordinary("pending").messages[0], mode: "agent" }] })).toBe(true);
    expect(store.usesCreationAgentHistory({ ...ordinary("smart"), messages: [{ ...ordinary("smart").messages[0], batchId: "smart-plan" }] })).toBe(true);
});

test("按账号读取两个缓存，原账号删除不覆盖另一个账号历史", async () => {
    await store.saveCreationConversations([agent("shared")], "owner");
    await store.saveCreationConversations([agent("shared")], "other");
    data.set("other:creation-history-sync-v1", envelope([ordinary("other-image")]));
    await store.removeStoredCreationConversation("shared", "owner");
    expect(await store.loadCreationConversations("owner")).toEqual([]);
    expect((await store.loadCreationConversations("other"))?.map((item) => item.id).sort()).toEqual(["other-image", "shared"]);
});

test("普通历史同步保留批次恢复身份和图片参数，仍剔除 Agent 与临时 URL", async () => {
    const current = ordinary("image");
    current.messages = [
        {
            id: "result",
            role: "assistant",
            mode: "image",
            content: "生成中",
            createdAt: at,
            status: "pending",
            submissionPending: true,
            clientOperationId: "stable-operation",
            taskIds: ["first"],
            batchTotal: 3,
            batchCompletedCount: 1,
            batchFailedCount: 1,
            resultStorageKeys: ["resource:first"],
            resultDownloadNames: ["第1张"],
            resultUrls: ["blob:temporary"],
            settings: { ratio: "1:1", seconds: "5", quality: "high", videoQuality: "1080", count: "3", imageResolution: "2k", imageParameters: '{"seed":7}', transparentBackground: "false" },
            agentRunId: "must-not-leak",
        },
    ];
    const payload = historyMessagePayload(current.messages[0]);
    expect(payload).toMatchObject({ submissionPending: true, batchTotal: 3, batchCompletedCount: 1, batchFailedCount: 1, resultDownloadNames: ["第1张"], clientOperationId: "stable-operation" });
    expect(payload.settings).toEqual(current.messages[0].settings);
    expect(payload).not.toHaveProperty("agentRunId");
    expect(payload).not.toHaveProperty("resultUrls");
    let disk = "";
    const synced: unknown[] = [];
    const session = new CreationHistorySync({
        read: async () => null,
        readLegacy: async () => [current],
        write: async (value) => {
            disk = value;
        },
        cloud: true,
        active: () => true,
        prepare: async (message) => historyMessagePayload(message),
        onChange: () => {},
        onStatus: () => {},
        api: {
            list: async () => ({ items: [], next: "" }),
            get: async () => {
                throw new Error("unexpected");
            },
            sync: async (id, request) => {
                synced.push(request);
                return { id, title: "image", revision: 1, metadataRevision: 1, updatedAt: at, deleted: false, conflicts: [], messages: (request.messages || []).map((message) => ({ ...message, revision: 1 })) };
            },
        },
    });
    await session.load();
    await session.sync();
    expect(synced).toHaveLength(1);
    expect(JSON.parse(disk).conversations[0].messages[0]).toMatchObject({ submissionPending: true, batchTotal: 3, settings: current.messages[0].settings });
});
