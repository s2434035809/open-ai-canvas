import { describe, expect, test } from "bun:test";

import type { AgentRun } from "@/services/api/agent";
import { chatBranchContextForSession, clearChatBranchContextFromState, parseChatLocalState } from "@/pages/design/modules/chat/chat-local-state";
import {
    chatBranchContext,
    chatFailedMedia,
    chatGenerationMetadata,
    chatMediaFromResult,
    chatPendingMedia,
    chatReferenceInputs,
    chatVideoReferenceRolesFor,
    groupChatSessions,
    latestActiveChatAgentRun,
    mergeChatMessages,
    projectRunMessages,
} from "@/pages/design/modules/chat/chat-model";

function run(overrides: Partial<AgentRun> = {}): AgentRun {
    return {
        id: "run-1",
        canvasId: "",
        userPrompt: "设计一张海报",
        status: "completed",
        permissionMode: "auto",
        createdAt: "2026-11-20T01:00:00.000Z",
        updatedAt: "2026-11-20T01:00:05.000Z",
        events: [],
        ...overrides,
    };
}

describe("design chat data adapters", () => {
    test("loads local chat metadata, per-session skills, and pinned sessions", () => {
        const parsed = parseChatLocalState(JSON.stringify({ version: 1, groups: [], titles: {}, skills: { first: ["skill-a"], second: ["skill-b"] }, pinnedSessions: ["first", "second", "first", 3] }));
        expect(parsed.skills).toEqual({ first: ["skill-a"], second: ["skill-b"] });
        expect(parsed.pinnedSessions).toEqual(["first", "second"]);
        const oldState = parseChatLocalState(JSON.stringify({ version: 1, groups: [], titles: {} }));
        expect(oldState.skills).toEqual({});
        expect(oldState.pinnedSessions).toEqual([]);
    });

    test("keeps branch context available until a run has been accepted", () => {
        const context = [{ messageId: "message-1", role: "user" as const, mode: "text" as const, content: "继续这个方向" }];
        const state = parseChatLocalState(JSON.stringify({ version: 1, groups: [], titles: {}, branches: { branch: context } }));

        expect(chatBranchContextForSession(state, "branch")).toEqual(context);
        expect(state.branches.branch).toEqual(context);

        const cleared = clearChatBranchContextFromState(state, "branch");
        expect(cleared.branches).toEqual({});
        expect(state.branches.branch).toEqual(context);
        expect(clearChatBranchContextFromState(state, "missing")).toBe(state);
    });

    test("all chat generation modes carry the design-studio metadata", () => {
        expect(chatGenerationMetadata("image")).toEqual({ pluginId: "design-studio", subModule: "chat", toolId: "chat-image" });
        expect(chatGenerationMetadata("video")).toEqual({ pluginId: "design-studio", subModule: "chat", toolId: "chat-video" });
        expect(chatGenerationMetadata("text")).toEqual({ pluginId: "design-studio", subModule: "chat", toolId: "chat-text" });
        expect(chatGenerationMetadata("agent")).toEqual({ pluginId: "design-studio", subModule: "chat", toolId: "xiaoying-agent" });
    });

    test("projects user prompt, attachments, ordered assistant deltas and trace events", () => {
        const projected = projectRunMessages(
            run({
                attachments: [{ resourceId: "resource-1", storageKey: "resource:resource-1", kind: "image", role: "reference", name: "ref.png" }],
                events: [
                    { eventId: "e3", runId: "run-1", seq: 3, type: "assistant_delta", payload: { text: "世界" }, createdAt: "2026-11-20T01:00:03Z" },
                    { eventId: "e1", runId: "run-1", seq: 1, type: "reasoning_message", payload: { text: "先确认主视觉" }, createdAt: "2026-11-20T01:00:01Z" },
                    { eventId: "e2", runId: "run-1", seq: 2, type: "tool_started", payload: { toolName: "查找参考" }, createdAt: "2026-11-20T01:00:02Z" },
                    { eventId: "e4", runId: "run-1", seq: 4, type: "tool_completed", payload: { toolName: "查找参考" }, createdAt: "2026-11-20T01:00:04Z" },
                    { eventId: "snapshot", runId: "run-1", seq: 0, type: "assistant_message", payload: { text: "不应覆盖事件" }, createdAt: "2026-11-20T01:00:04Z" },
                ],
            }),
        );

        expect(projected).toHaveLength(2);
        expect(projected[0]).toMatchObject({ role: "user", content: "设计一张海报", attachments: [{ name: "ref.png" }] });
        expect(projected[1]).toMatchObject({ role: "assistant", content: "世界", trace: ["先确认主视觉", "开始：查找参考", "已完成：查找参考"] });
    });

    test("restores the newest active chat run and maps its persisted trace", () => {
        const older = run({ id: "older", status: "running", updatedAt: "2026-11-20T01:00:02.000Z" });
        const newer = run({ id: "newer", status: "queued", updatedAt: "2026-11-20T01:00:03.000Z", events: [{ eventId: "e1", runId: "newer", seq: 1, type: "reasoning_delta", payload: { text: "构思版式" }, createdAt: "2026-11-20T01:00:03.000Z" }] });
        const terminal = run({ id: "done", status: "completed", updatedAt: "2026-11-20T01:00:04.000Z" });

        expect(latestActiveChatAgentRun([older, terminal, newer])?.id).toBe("newer");
        expect(latestActiveChatAgentRun([terminal])).toBeUndefined();
        expect(projectRunMessages(newer)).toEqual([expect.objectContaining({ role: "user", runId: "newer" }), expect.objectContaining({ role: "assistant", content: "本轮没有返回文字结果。", trace: ["构思版式"] })]);
    });

    test("keeps video first and last frame roles unique and sends them to generation", () => {
        const attachments = [
            { resourceId: "one", storageKey: "resource:one" as const, kind: "image" as const, role: "reference" as const, name: "one.png" },
            { resourceId: "two", storageKey: "resource:two" as const, kind: "image" as const, role: "reference" as const, name: "two.png" },
            { resourceId: "three", storageKey: "resource:three" as const, kind: "image" as const, role: "reference" as const, name: "three.png" },
        ];
        expect(chatVideoReferenceRolesFor(attachments)).toEqual({ one: "first_frame", two: "last_frame", three: "reference" });
        expect(chatVideoReferenceRolesFor(attachments, { one: "first_frame", two: "first_frame" })).toEqual({ one: "first_frame", two: "last_frame", three: "reference" });
        expect(chatReferenceInputs(attachments, "video", { one: "first_frame", two: "last_frame" }).referenceImages.map((image) => image.role)).toEqual(["first_frame", "last_frame", "reference"]);
    });

    test("uses the active message snapshot when it contains a longer partial response", () => {
        const projected = projectRunMessages(
            run({
                events: [{ eventId: "e1", runId: "run-1", seq: 1, type: "assistant_delta", payload: { text: "正在" }, createdAt: "2026-11-20T01:00:01Z" }],
                activeMessage: { messageId: "message-1", text: "正在为你整理完整方案" },
            }),
        );
        expect(projected[1]?.content).toBe("正在为你整理完整方案");
    });

    test("keeps media result data and selected parameters for the inline card", () => {
        const media = chatMediaFromResult(
            "image",
            "蓝色海报",
            "system-image-v1",
            {
                mode: "image",
                images: [{ dataUrl: "data:image/png;base64,abc", storageKey: "image-1", width: 1024, height: 1024 }],
            },
            { aspectRatio: "1:1", resolution: "2K" },
        );

        expect(media).toMatchObject({ mode: "image", prompt: "蓝色海报", model: "system-image-v1", status: "completed", aspectRatio: "1:1", resolution: "2K" });
        expect(media.images).toEqual([{ dataUrl: "data:image/png;base64,abc", storageKey: "image-1", width: 1024, height: 1024 }]);
    });

    test("represents active and failed image/video generation cards without inventing results", () => {
        const pending = chatPendingMedia("video", "海边黄昏", "system-video-v1", { aspectRatio: "16:9", durationSeconds: 5 });
        expect(pending).toMatchObject({ mode: "video", status: "running", prompt: "海边黄昏", model: "system-video-v1" });
        expect("video" in pending).toBe(false);
        const failed = chatFailedMedia(pending, "上游任务失败");
        expect(failed).toMatchObject({ status: "failed", failureMessage: "上游任务失败" });
        expect("video" in failed).toBe(false);
    });

    test("projects a failure even when the backend did not emit a final assistant answer", () => {
        const projected = projectRunMessages(run({ status: "failed", failureMessage: "任务额度不足" }));
        expect(projected[1]).toMatchObject({ role: "assistant", content: "任务额度不足", trace: [] });
    });

    test("merges persisted server runs with local media cards without duplicating messages", () => {
        const server = projectRunMessages(run());
        const local = [
            { ...server[0]!, id: "duplicate" },
            {
                id: "media-1",
                role: "assistant" as const,
                mode: "image" as const,
                content: "完成",
                createdAt: "2026-11-20T01:00:06.000Z",
                media: { mode: "image" as const, prompt: "海报", images: [{ dataUrl: "data:image/png;base64,x", storageKey: "resource:asset-1" }] },
            },
        ];
        expect(mergeChatMessages([...server, { ...server[0]!, id: "duplicate" }], local)).toHaveLength(3);
        expect(chatBranchContext(local)).toEqual([
            { messageId: "duplicate", role: "user", mode: "text", content: "设计一张海报" },
            { messageId: "media-1", role: "assistant", mode: "image", content: "海报", resourceIds: ["asset-1"] },
        ]);
    });

    test("groups sessions and leaves removed group sessions in ungrouped list", () => {
        const sessions = [
            { id: "one", title: "一号方案", updatedAt: "2" },
            { id: "two", title: "二号方案", updatedAt: "1" },
        ];
        expect(groupChatSessions(sessions, [{ id: "g1", name: "项目组", sessionIds: ["one", "stale"] }], "方案")).toEqual({
            pinned: [],
            groups: [{ id: "g1", name: "项目组", sessionIds: ["one", "stale"], sessions: [sessions[0]] }],
            ungrouped: [sessions[1]],
        });
    });

    test("puts pinned sessions first while retaining group assignment and search", () => {
        const sessions = [
            { id: "one", title: "一号方案", updatedAt: "2" },
            { id: "two", title: "二号方案", updatedAt: "1" },
            { id: "three", title: "另一主题", updatedAt: "3" },
        ];
        expect(groupChatSessions(sessions, [{ id: "g1", name: "项目组", sessionIds: ["one", "two"] }], "方案", ["two", "one", "stale"])).toEqual({
            pinned: [sessions[0], sessions[1]],
            groups: [{ id: "g1", name: "项目组", sessionIds: ["one", "two"], sessions: [] }],
            ungrouped: [],
        });
        expect(groupChatSessions(sessions, [], "二号", ["one", "two"]).pinned).toEqual([sessions[1]]);
    });
});
