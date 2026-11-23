import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { DesignDocumentView, SaveDesignDocumentInput } from "../../src/services/api/design";
import { createDesignProjectInput } from "../../src/pages/design/shared/design-project";

const dom = new Window({ url: "http://localhost/plugins/design/suite/color" });
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { createMemoryRouter, RouterProvider, useParams, useSearchParams } = await import("react-router");
type State = { value: string; keys: string[] };
type PendingWrite = { id: string; input: SaveDesignDocumentInput; complete: () => void; fail: (message: string) => void };
const documents = new Map<string, DesignDocumentView>();
const calls: { method: string; id?: string; input?: SaveDesignDocumentInput; signal?: AbortSignal }[] = [];
const writes: PendingWrite[] = [];
const reads: { id: string; complete: () => void }[] = [];
let holdWrites = false;
let holdReads = false;
let sequence = 0;
let confirms: string[] = [];
let confirmResult = true;
function view(id: string, input: SaveDesignDocumentInput): DesignDocumentView {
    return { ...input, id, subModule: String(input.doc.metadata?.subModule), revision: (documents.get(id)?.revision || 0) + 1, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };
}
function seed(id: string, value: string, subModule: "suite-color" | "suite-workflow" = "suite-color") {
    const document = view(id, createDesignProjectInput(subModule, `工程 ${id}`, { value, keys: ["resource:original"] }, ["resource:original"]));
    documents.set(id, document);
    return document;
}
function write(id: string, input: SaveDesignDocumentInput) {
    return new Promise<DesignDocumentView>((resolve, reject) => {
        const complete = () => {
            const document = view(id, input);
            documents.set(id, document);
            resolve(document);
        };
        if (holdWrites) writes.push({ id, input, complete, fail: (message) => reject(new Error(message)) });
        else complete();
    });
}
mock.module("../../src/services/api/design", () => ({
    listDesignDocuments: async () => ({ items: [...documents.values()].map(({ doc: _doc, ...summary }) => summary) }),
    getDesignDocument: (id: string, signal?: AbortSignal) => {
        calls.push({ method: "get", id, signal });
        return new Promise<DesignDocumentView>((resolve, reject) => {
            const complete = () => {
                const document = documents.get(id);
                if (document) resolve(document);
                else reject(new Error("工程不存在"));
            };
            if (holdReads) reads.push({ id, complete });
            else complete();
        });
    },
    createDesignDocument: (input: SaveDesignDocumentInput) => {
        calls.push({ method: "create", input });
        return write(`new-${++sequence}`, input);
    },
    saveDesignDocument: (id: string, input: SaveDesignDocumentInput) => {
        calls.push({ method: "save", id, input });
        return write(id, input);
    },
    deleteDesignDocument: async (id: string) => {
        calls.push({ method: "delete", id });
        documents.delete(id);
        return { id };
    },
}));
const { useDesignProject } = await import("../../src/pages/design/shared/use-design-project");
let project: ReturnType<typeof useDesignProject<State>>;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | undefined;
let router: ReturnType<typeof createMemoryRouter> | undefined;
function Harness() {
    const { tool, itemId } = useParams();
    const [search] = useSearchParams();
    const workflow = tool === "workflow";
    project = useDesignProject<State>({
        subModule: workflow ? "suite-workflow" : "suite-color",
        projectId: workflow ? search.get("project") || undefined : itemId,
        title: "未命名工程",
        createState: () => ({ value: "", keys: [] }),
        parseState: (value) => {
            if (!value || typeof value !== "object" || !("value" in value) || typeof value.value !== "string" || !("keys" in value) || !Array.isArray(value.keys)) throw new Error("工程字段无效");
            return value as State;
        },
        storageKeys: (state) => state.keys,
        projectHref: (id) => (workflow ? `/plugins/design/suite/workflow/${itemId}${id ? `?project=${encodeURIComponent(id)}` : ""}` : `/plugins/design/suite/color${id ? `/${encodeURIComponent(id)}` : ""}`),
    });
    return (
        <output>
            {project.state.value} · {project.status}
        </output>
    );
}
async function start(path = "/plugins/design/suite/color") {
    router = createMemoryRouter([{ path: "/plugins/design/suite/:tool/:itemId?", element: <Harness /> }], { initialEntries: [path] });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<RouterProvider router={router!} />));
}
const location = () => `${router!.state.location.pathname}${router!.state.location.search}`;
async function flush() {
    await act(async () => {
        await Promise.resolve();
    });
}
async function edit(value: string) {
    await act(async () => project.setState((state) => ({ ...state, value })));
}
beforeEach(() => {
    documents.clear();
    calls.length = 0;
    writes.length = 0;
    reads.length = 0;
    holdWrites = false;
    holdReads = false;
    sequence = 0;
    confirms = [];
    confirmResult = true;
    dom.confirm = (message?: string) => {
        confirms.push(message || "");
        return confirmResult;
    };
});
afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    router?.dispose();
    host?.remove();
    root = undefined;
    router = undefined;
});

test("新建工程保存后提升 URL，不重新读取或丢失当前草稿", async () => {
    await start();
    await edit("当前已编辑画面");
    await act(async () => {
        await project.save();
    });
    expect(location()).toBe("/plugins/design/suite/color/new-1");
    expect(project.state.value).toBe("当前已编辑画面");
    expect(project.id).toBe("new-1");
    expect(project.dirty).toBe(false);
    expect(calls.map((call) => call.method)).toEqual(["create"]);
    expect(calls[0].input?.doc.metadata).toMatchObject({ subModule: "suite-color", projectVersion: 1, project: { value: "当前已编辑画面" } });
    expect(confirms).toEqual([]);
});

test("连续编辑和重复保存串行复用一个工程 ID，最后一次草稿持久化后才提升 URL", async () => {
    holdWrites = true;
    await start();
    await edit("第一版");
    let first!: Promise<string>, second!: Promise<string>;
    await act(async () => {
        first = project.save();
    });
    await edit("第二版");
    await act(async () => {
        second = project.save();
    });
    expect(writes).toHaveLength(1);
    expect(location()).toBe("/plugins/design/suite/color");
    await act(async () => writes[0].complete());
    expect(writes).toHaveLength(2);
    expect(calls.map((call) => call.method)).toEqual(["create", "save"]);
    expect(writes[1].id).toBe("new-1");
    expect(writes[1].input.doc.metadata?.project).toEqual({ value: "第二版", keys: [] });
    expect(project.state.value).toBe("第二版");
    expect(location()).toBe("/plugins/design/suite/color");
    await act(async () => {
        writes[1].complete();
        await Promise.all([first, second]);
    });
    expect(project.state.value).toBe("第二版");
    expect(project.dirty).toBe(false);
    expect(location()).toBe("/plugins/design/suite/color/new-1");
});

test("保存期间的新编辑会继续自动保存，不会被首次响应清空", async () => {
    holdWrites = true;
    await start();
    await edit("旧快照");
    let first!: Promise<string>;
    await act(async () => {
        first = project.save();
        expect(project.reset()).toBe(false);
    });
    expect(confirms).toEqual([]);
    await edit("保存中继续编辑");
    await act(async () => {
        writes[0].complete();
        await first;
    });
    expect(project.dirty).toBe(true);
    expect(project.state.value).toBe("保存中继续编辑");
    await act(async () => {
        await Bun.sleep(1600);
    });
    expect(writes).toHaveLength(2);
    await act(async () => writes[1].complete());
    expect(project.dirty).toBe(false);
    expect(location()).toBe("/plugins/design/suite/color/new-1");
    expect(documents.get("new-1")?.doc.metadata?.project).toEqual({ value: "保存中继续编辑", keys: [] });
});

test("已存工程新建返回空工程 URL，不再次加载刚离开的工程", async () => {
    seed("existing", "已保存内容");
    await start("/plugins/design/suite/color/existing");
    expect(project.state.value).toBe("已保存内容");
    await act(async () => {
        expect(project.reset()).toBe(true);
    });
    expect(location()).toBe("/plugins/design/suite/color");
    expect(project.id).toBeUndefined();
    expect(project.state).toEqual({ value: "", keys: [] });
    expect(calls.filter((call) => call.method === "get")).toHaveLength(1);
    expect(confirms).toEqual([]);
});

test("放弃脏草稿的确认被拒绝时保留状态，批准后清空 URL", async () => {
    seed("existing", "已保存内容");
    await start("/plugins/design/suite/color/existing");
    await edit("未保存内容");
    confirmResult = false;
    await act(async () => {
        expect(project.reset()).toBe(false);
    });
    expect(location()).toEndWith("/existing");
    expect(project.state.value).toBe("未保存内容");
    confirmResult = true;
    await act(async () => {
        expect(project.reset()).toBe(true);
    });
    expect(location()).toBe("/plugins/design/suite/color");
    expect(project.state.value).toBe("");
    expect(confirms).toHaveLength(2);
});

test("删除当前已存工程后返回空 URL 并同步最近工程列表", async () => {
    seed("existing", "待删除内容");
    await start("/plugins/design/suite/color/existing");
    await act(async () => {
        await project.remove();
    });
    expect(location()).toBe("/plugins/design/suite/color");
    expect(project.id).toBeUndefined();
    expect(project.projects).toEqual([]);
    expect(project.state.value).toBe("");
    expect(documents.has("existing")).toBe(false);
    expect(calls.filter((call) => call.method === "delete")).toEqual([{ method: "delete", id: "existing" }]);
});

test("保存失败保留草稿与错误，显式重试成功后才更新路由", async () => {
    holdWrites = true;
    await start();
    await edit("不可丢失的草稿");
    let failed!: Promise<unknown>;
    await act(async () => {
        failed = project.save().catch((error: unknown) => error);
    });
    await act(async () => {
        writes[0].fail("服务器写入失败");
        await failed;
    });
    expect(project.error).toBe("服务器写入失败");
    expect(project.dirty).toBe(true);
    expect(project.state.value).toBe("不可丢失的草稿");
    expect(location()).toBe("/plugins/design/suite/color");
    holdWrites = false;
    await act(async () => {
        await project.save();
    });
    expect(project.error).toBe("");
    expect(project.dirty).toBe(false);
    expect(location()).toBe("/plugins/design/suite/color/new-2");
});

test("工作流使用 search 工程 ID，保存提升和 reset 不覆盖模板 itemId", async () => {
    seed("workflow id", "工作流参数", "suite-workflow");
    await start("/plugins/design/suite/workflow/portrait?project=workflow%20id");
    expect(project.id).toBe("workflow id");
    expect(project.state.value).toBe("工作流参数");
    await edit("新的模板参数");
    await act(async () => {
        await project.save();
    });
    expect(location()).toBe("/plugins/design/suite/workflow/portrait?project=workflow%20id");
    await act(async () => project.reset());
    expect(location()).toBe("/plugins/design/suite/workflow/portrait");
    await edit("新工作流");
    await act(async () => {
        await project.save();
    });
    expect(location()).toBe("/plugins/design/suite/workflow/portrait?project=new-1");
    expect(project.state.value).toBe("新工作流");
});

test("快速切换工程忽略旧读取的迟到响应", async () => {
    seed("first", "旧工程");
    seed("second", "新工程");
    holdReads = true;
    await start("/plugins/design/suite/color/first");
    await act(async () => {
        await router!.navigate("/plugins/design/suite/color/second");
    });
    expect(calls.find((call) => call.id === "first")?.signal?.aborted).toBe(true);
    await act(async () => reads[1].complete());
    expect(project.state.value).toBe("新工程");
    await act(async () => reads[0].complete());
    expect(project.state.value).toBe("新工程");
    expect(project.id).toBe("second");
});

test("打开失败的工程仍可新建并返回空 URL", async () => {
    await start("/plugins/design/suite/color/missing");
    expect(project.error).toBe("工程不存在");
    await act(async () => project.reset());
    await flush();
    expect(location()).toBe("/plugins/design/suite/color");
    expect(project.error).toBe("");
    expect(project.loading).toBe(false);
    await edit("从错误中恢复的草稿");
    await act(async () => {
        await project.save();
    });
    expect(project.state.value).toBe("从错误中恢复的草稿");
    expect(project.dirty).toBe(false);
});

test("打开工程期间新建会忽略旧读取的迟到响应", async () => {
    seed("existing", "不应重新出现的内容");
    holdReads = true;
    await start("/plugins/design/suite/color/existing");
    expect(project.loading).toBe(true);
    await act(async () => project.reset());
    expect(location()).toBe("/plugins/design/suite/color");
    expect(project.loading).toBe(false);
    expect(project.id).toBeUndefined();
    await edit("新工程草稿");
    await act(async () => reads[0].complete());
    expect(project.state.value).toBe("新工程草稿");
    expect(project.id).toBeUndefined();
    expect(project.dirty).toBe(true);
});
