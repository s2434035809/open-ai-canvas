import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { apiClient } from "../src/services/api/request";
import { invalidateAddedSkillsCache, listAddedSkills } from "../src/services/api/skills";
import { useUserStore } from "../src/stores/use-user-store";

const admin = { id: "category-admin", username: "admin", displayName: "Admin", role: "admin" as const, status: "active" as const };
const envelope = (skills: unknown[]) => ({ data: { code: 0, data: { skills }, msg: "ok" }, status: 200, headers: {} });
beforeEach(() => {
    useUserStore.setState({ hydrated: true, user: admin });
    invalidateAddedSkillsCache();
});
afterEach(() => {
    useUserStore.setState({ hydrated: false, user: null });
    invalidateAddedSkillsCache();
});

test("category fallback fills missing categories while preserving current server values", async () => {
    const signals: unknown[] = [];
    const request = spyOn(apiClient, "request").mockImplementation((async (config) => {
        signals.push(config.signal);
        return config.url === "/skills/added"
            ? envelope([
                  { skillId: "missing", isAdded: true },
                  { skillId: "current", isAdded: true, libraryCategoryId: "server-category" },
              ])
            : envelope([
                  { skillId: "missing", libraryCategoryId: "recovered" },
                  { skillId: "current", libraryCategoryId: "stale-category" },
              ]);
    }) as typeof apiClient.request);
    try {
        expect((await listAddedSkills()).skills).toMatchObject([
            { skillId: "missing", libraryCategoryId: "recovered" },
            { skillId: "current", libraryCategoryId: "server-category" },
        ]);
        expect(signals).toHaveLength(2);
        expect(signals[0]).toBeInstanceOf(AbortSignal);
        expect(signals[1]).toBeInstanceOf(AbortSignal);
    } finally {
        request.mockRestore();
    }
});

test("a category fallback response is discarded after an account permission change", async () => {
    let complete!: (value: unknown) => void;
    let began!: () => void;
    const started = new Promise<void>((resolve) => {
        began = resolve;
    });
    const request = spyOn(apiClient, "request").mockImplementation((async (config) => {
        if (config.url === "/skills/added") return envelope([{ skillId: "private", isAdded: true }]);
        began();
        return new Promise((resolve) => {
            complete = resolve;
        });
    }) as typeof apiClient.request);
    try {
        const pending = listAddedSkills();
        await started;
        useUserStore.setState({ user: { ...admin, role: "user", status: "disabled" } });
        complete(envelope([{ skillId: "private", libraryCategoryId: "admin-only" }]));
        expect(await pending).toEqual({ skills: [] });
        expect(await listAddedSkills()).toEqual({ skills: [] });
    } finally {
        request.mockRestore();
    }
});

test("invalidating the added-skills cache cancels a category read and discards a late response", async () => {
    let complete!: (value: unknown) => void;
    let began!: () => void;
    let categorySignal!: AbortSignal;
    const started = new Promise<void>((resolve) => {
        began = resolve;
    });
    const request = spyOn(apiClient, "request").mockImplementation((async (config) => {
        if (config.url === "/skills/added") return envelope([{ skillId: "stale", isAdded: true }]);
        categorySignal = config.signal as AbortSignal;
        began();
        return new Promise((resolve) => {
            complete = resolve;
        });
    }) as typeof apiClient.request);
    try {
        const pending = listAddedSkills();
        await started;
        invalidateAddedSkillsCache();
        expect(categorySignal.aborted).toBe(true);
        complete(envelope([{ skillId: "stale", libraryCategoryId: "old-category" }]));
        expect(await pending).toEqual({ skills: [] });
    } finally {
        request.mockRestore();
    }
});

test("an unavailable category read preserves the original skill list", async () => {
    const original = [
        { skillId: "uncategorized", isAdded: true },
        { skillId: "current", isAdded: true, libraryCategoryId: "server-category" },
    ];
    const request = spyOn(apiClient, "request").mockImplementation((async (config) => {
        if (config.url === "/skills/added") return envelope(original);
        throw new Error("category list unavailable");
    }) as typeof apiClient.request);
    try {
        expect((await listAddedSkills()).skills).toEqual(original);
    } finally {
        request.mockRestore();
    }
});
