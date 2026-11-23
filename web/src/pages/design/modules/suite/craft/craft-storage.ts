import { openDB, type DBSchema } from "idb";
import { assertCurrentUserSession, captureUserSession } from "@/lib/user-scope";
import type { CraftExternalTool, CraftTool } from "./craft-host-registry";

export type CraftInlineWorkbenchTool = "craft-photoshop" | "craft-figma" | "craft-illustrator" | "craft-premiere" | "craft-audition";
export type CraftWorkbenchTool = CraftTool | CraftExternalTool | CraftInlineWorkbenchTool;
export type CraftProject = { version: 1; id: string; tool: CraftWorkbenchTool; title: string; updatedAt: string; data: unknown };
interface CraftDatabase extends DBSchema {
    projects: { key: string; value: CraftProject };
}
export type CraftDirectory = {
    name: string;
    getFileHandle: (name: string, options: { create: boolean }) => Promise<{ createWritable: () => Promise<{ write: (value: Blob | string) => Promise<void>; close: () => Promise<void>; abort: () => Promise<void> }> }>;
};
const tools: CraftWorkbenchTool[] = [
    "craft-ppt",
    "craft-word",
    "craft-excel",
    "craft-pdf",
    "craft-cad",
    "craft-indesign",
    "craft-after-effects",
    "craft-photoshop",
    "craft-figma",
    "craft-illustrator",
    "craft-premiere",
    "craft-audition",
];

export function newCraftProject(tool: CraftWorkbenchTool): CraftProject {
    return { version: 1, id: crypto.randomUUID(), tool, title: "未命名工程", updatedAt: new Date().toISOString(), data: null };
}

export function parseCraftProject(input: unknown): CraftProject {
    if (!input || typeof input !== "object") throw new Error("工程文件必须是对象。");
    const value = input as Record<string, unknown>;
    if (
        value.version !== 1 ||
        typeof value.id !== "string" ||
        !value.id ||
        typeof value.title !== "string" ||
        !value.title.trim() ||
        !tools.includes(value.tool as CraftWorkbenchTool) ||
        typeof value.updatedAt !== "string" ||
        !Number.isFinite(Date.parse(value.updatedAt)) ||
        !("data" in value)
    )
        throw new Error("工程版本、工具类型或内容无效。");
    return value as CraftProject;
}

async function database(scope: string) {
    return openDB<CraftDatabase>(`yingce:craft:${scope}`, 1, {
        upgrade(db) {
            db.createObjectStore("projects", { keyPath: "id" });
        },
    });
}

export async function saveCraftProject(project: CraftProject) {
    parseCraftProject(project);
    const session = captureUserSession();
    const db = await database(session.scope);
    try {
        assertCurrentUserSession(session);
        await db.put("projects", project);
        assertCurrentUserSession(session);
    } finally {
        db.close();
    }
}

export async function deleteCraftProject(id: string) {
    const session = captureUserSession();
    const db = await database(session.scope);
    try {
        assertCurrentUserSession(session);
        await db.delete("projects", id);
        assertCurrentUserSession(session);
    } finally {
        db.close();
    }
}

export async function listCraftProjects(tool: CraftWorkbenchTool) {
    const session = captureUserSession();
    const db = await database(session.scope);
    try {
        const all = await db.getAll("projects");
        assertCurrentUserSession(session);
        return all.filter((item) => item.tool === tool).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } finally {
        db.close();
    }
}

/** Blob stays binary in IndexedDB; a portable project explicitly includes its local attachments. */
export async function portableCraftJSON(project: CraftProject) {
    async function encode(value: unknown): Promise<unknown> {
        if (value instanceof Blob) return { __craftBlob: true, mime: value.type, bytes: Array.from(new Uint8Array(await value.arrayBuffer())) };
        if (Array.isArray(value)) return Promise.all(value.map(encode));
        if (value && typeof value === "object") return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await encode(item)])));
        return value;
    }
    return JSON.stringify(await encode(project));
}

export function decodeCraftJSON(text: string) {
    return parseCraftProject(
        JSON.parse(text, (_key, value: unknown) => {
            if (value && typeof value === "object" && "__craftBlob" in value && value.__craftBlob === true) {
                const blob = value as Record<string, unknown>;
                if (typeof blob.mime !== "string" || !Array.isArray(blob.bytes) || !blob.bytes.every((item: unknown) => Number.isInteger(item) && Number(item) >= 0 && Number(item) <= 255)) throw new Error("工程附件损坏。");
                return new Blob([new Uint8Array(blob.bytes as number[])], { type: blob.mime });
            }
            return value;
        }),
    );
}

export async function writeCraftFile(directory: CraftDirectory, name: string, value: Blob | string) {
    const handle = await directory.getFileHandle(name.replace(/[\\/:*?"<>|]/g, "-"), { create: true });
    const stream = await handle.createWritable();
    try {
        await stream.write(value);
        await stream.close();
    } catch (error) {
        await stream.abort();
        throw error;
    }
}

export function craftError(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}
export function parseCraftAgentJSON(text: string): unknown {
    const clean = text
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
    return JSON.parse(clean);
}
export function escapeCraftHTML(text: string) {
    return text.replace(/[&<>"']/g, (value) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[value]!);
}
