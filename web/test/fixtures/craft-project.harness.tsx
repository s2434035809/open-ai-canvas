import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { CraftDirectory, CraftProject } from "../../src/pages/design/modules/suite/craft/craft-storage";

const dom = new Window({ url: "http://localhost/craft/craft-word" });
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { createMemoryRouter, RouterProvider } = await import("react-router");
const storage = await import("../../src/pages/design/modules/suite/craft/craft-storage");
type PendingWrite = { project: CraftProject; complete: () => void; fail: (message: string) => void };
const projects = new Map<string, CraftProject>();
const writes: PendingWrite[] = [];
const errors: string[] = [];
let holdWrites = false;
let folderError = "";
let folderWrites = 0;
mock.module("../../src/pages/design/modules/suite/craft/craft-storage", () => ({
    ...storage,
    saveCraftProject: (project: CraftProject) =>
        new Promise<void>((resolve, reject) => {
            const pending = {
                project,
                complete: () => {
                    projects.set(project.id, project);
                    resolve();
                },
                fail: (message: string) => reject(new Error(message)),
            };
            writes.push(pending);
            if (!holdWrites) pending.complete();
        }),
    listCraftProjects: async () => [...projects.values()],
    writeCraftFile: async () => {
        folderWrites++;
        if (folderError) throw new Error(folderError);
    },
}));
const { useCraftProject } = await import("../../src/pages/design/modules/suite/craft/use-craft-project");
let project: ReturnType<typeof useCraftProject>;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | undefined;
let router: ReturnType<typeof createMemoryRouter> | undefined;
const onError = (message: string) => errors.push(message);
function Harness() {
    project = useCraftProject("craft-word", onError);
    return (
        <output>
            {project.project.title} · {project.saveStatus}
        </output>
    );
}
async function start() {
    router = createMemoryRouter(
        [
            { path: "/craft/craft-word", element: <Harness /> },
            { path: "/away", element: <output>已离开工作台</output> },
        ],
        { initialEntries: ["/craft/craft-word"] },
    );
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<RouterProvider router={router!} />));
}
const location = () => router!.state.location.pathname;
async function edit(value: string) {
    await act(async () => project.setProject((current) => ({ ...current, data: { html: value }, updatedAt: new Date().toISOString() })));
}
beforeEach(() => {
    projects.clear();
    writes.length = 0;
    errors.length = 0;
    holdWrites = false;
    folderError = "";
    folderWrites = 0;
});
afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    router?.dispose();
    host?.remove();
    root = undefined;
    router = undefined;
});

test("抬笔后900ms内离开SPA，先写入最后输入再继续导航", async () => {
    holdWrites = true;
    await start();
    await edit("尚未等到自动保存的最后一行");
    const id = project.project.id;
    await act(async () => {
        void router!.navigate("/away");
    });
    expect(location()).toBe("/craft/craft-word");
    expect(writes).toHaveLength(1);
    expect(writes[0].project.data).toEqual({ html: "尚未等到自动保存的最后一行" });
    await act(async () => writes[0].complete());
    expect(location()).toBe("/away");
    expect(projects.get(id)?.data).toEqual({ html: "尚未等到自动保存的最后一行" });
    expect(errors).toEqual([]);
});

test("导航等待期间仍可编辑，第二个快照保存完成后才离开", async () => {
    holdWrites = true;
    await start();
    await edit("第一个快照");
    await act(async () => {
        void router!.navigate("/away");
    });
    await edit("保存期间继续输入");
    await act(async () => writes[0].complete());
    expect(writes).toHaveLength(2);
    expect(writes[1].project.data).toEqual({ html: "保存期间继续输入" });
    expect(location()).toBe("/craft/craft-word");
    await act(async () => writes[1].complete());
    expect(location()).toBe("/away");
    expect(projects.get(writes[0].project.id)?.data).toEqual({ html: "保存期间继续输入" });
});

test("导航保存失败保留工程，显式重试后可正常离开", async () => {
    holdWrites = true;
    await start();
    await edit("磁盘写失败时必须保留");
    await act(async () => {
        void router!.navigate("/away");
    });
    await act(async () => writes[0].fail("IndexedDB 写入失败"));
    expect(location()).toBe("/craft/craft-word");
    expect(project.dirty).toBe(true);
    expect(project.project.data).toEqual({ html: "磁盘写失败时必须保留" });
    expect(project.saveError).toBe("IndexedDB 写入失败");
    expect(errors).toEqual(["IndexedDB 写入失败"]);
    holdWrites = false;
    await act(async () => {
        await project.save();
    });
    expect(project.dirty).toBe(false);
    await act(async () => {
        await router!.navigate("/away");
    });
    expect(location()).toBe("/away");
    expect(writes).toHaveLength(2);
});

test("切换工程会排空进行中的保存，保留切换前继续编辑的数据", async () => {
    holdWrites = true;
    await start();
    await edit("旧工程版本一");
    const previous = project.project.id;
    const next = storage.newCraftProject("craft-word");
    let switching!: Promise<void>;
    await act(async () => {
        switching = project.replaceProject(next);
    });
    await edit("旧工程版本二");
    await act(async () => writes[0].complete());
    expect(project.project.id).toBe(previous);
    expect(writes).toHaveLength(2);
    await act(async () => {
        writes[1].complete();
        await switching;
    });
    expect(project.project.id).toBe(next.id);
    expect(projects.get(previous)?.data).toEqual({ html: "旧工程版本二" });
});

test("新建或导入工程前保存失败，不覆盖当前内容", async () => {
    holdWrites = true;
    await start();
    await edit("唯一未保存的正文");
    const previous = project.project.id;
    let result!: Promise<unknown>;
    await act(async () => {
        result = project.replaceProject(storage.newCraftProject("craft-word")).catch((cause: unknown) => cause);
    });
    await act(async () => {
        writes[0].fail("存储空间不足");
        await result;
    });
    expect(project.project.id).toBe(previous);
    expect(project.project.data).toEqual({ html: "唯一未保存的正文" });
    expect(project.saveError).toBe("存储空间不足");
});

test("900ms自动保存合并输入，重复保存复用同一写入", async () => {
    holdWrites = true;
    await start();
    await edit("第一笔");
    await edit("最终一笔");
    await act(async () => {
        await Bun.sleep(950);
    });
    expect(writes).toHaveLength(1);
    expect(writes[0].project.data).toEqual({ html: "最终一笔" });
    let explicit!: Promise<void>;
    await act(async () => {
        explicit = project.save();
    });
    expect(writes).toHaveLength(1);
    await act(async () => {
        writes[0].complete();
        await explicit;
    });
    expect(project.dirty).toBe(false);
    expect(project.projects.map((value) => value.id)).toEqual([project.project.id]);
});

test("文件夹写失败保持未保存状态，不无限重试，并允许手动重试", async () => {
    await start();
    const folder = { name: "作品目录" } as CraftDirectory;
    folderError = "文件夹权限失效";
    await act(async () => project.setDirectory(folder));
    await act(async () => {
        await project.save().catch(() => undefined);
    });
    expect(project.dirty).toBe(true);
    expect(project.saveError).toBe("文件夹权限失效");
    expect(folderWrites).toBe(1);
    await act(async () => {
        await Bun.sleep(950);
    });
    expect(folderWrites).toBe(1);
    folderError = "";
    await act(async () => {
        await project.save();
    });
    expect(folderWrites).toBe(2);
    expect(project.dirty).toBe(false);
    expect(project.saveStatus).toBe("已保存到 作品目录 和本机数据库");
});

test("关闭浏览器仅在尚未持久化时触发原生离开警告", async () => {
    await start();
    await edit("尚未写入");
    const pending = new dom.Event("beforeunload", { cancelable: true });
    dom.dispatchEvent(pending);
    expect(pending.defaultPrevented).toBe(true);
    await act(async () => {
        await project.save();
    });
    const saved = new dom.Event("beforeunload", { cancelable: true });
    dom.dispatchEvent(saved);
    expect(saved.defaultPrevented).toBe(false);
});
