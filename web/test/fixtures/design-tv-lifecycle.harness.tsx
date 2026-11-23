import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { DesignDocumentView, SaveDesignDocumentInput } from "../../src/services/api/design";
import { createDesignProjectInput } from "../../src/pages/design/shared/design-project";

const dom = new Window({ url: "http://localhost/plugins/design/tv/video-remix" });
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const React = await import("react");
const { act, useEffect, useRef, useState } = React;
const { createRoot } = await import("react-dom/client");
const { createMemoryRouter, RouterProvider } = await import("react-router");
const apps = ["video-remix", "clip", "filmstage"] as const;
type App = (typeof apps)[number];
type State = { value: string; keys: string[] };
type PendingWrite = { id: string; input: SaveDesignDocumentInput; complete: () => void };
const subModules = { "video-remix": "tv-remix", clip: "tv-clip", filmstage: "tv-filmstage" } as const;
const documents = new Map<string, DesignDocumentView>();
const calls: { method: "get" | "create" | "save"; id: string; input?: SaveDesignDocumentInput }[] = [];
const writes: PendingWrite[] = [];
const mounted = { "video-remix": 0, clip: 0, filmstage: 0, drama: 0 };
const unmounted = { "video-remix": 0, clip: 0, filmstage: 0, drama: 0 };
let holdWrites = false;
let sequence = 0;
let instanceSequence = 0;
let confirms: string[] = [];

function view(id: string, input: SaveDesignDocumentInput): DesignDocumentView {
    return { ...input, id, subModule: String(input.doc.metadata?.subModule), revision: (documents.get(id)?.revision || 0) + 1, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };
}

function seed(app: App, id: string, value: string) {
    documents.set(id, view(id, createDesignProjectInput(subModules[app], `工程 ${id}`, { value, keys: ["resource:source"] }, ["resource:source"])));
}

function write(id: string, input: SaveDesignDocumentInput) {
    return new Promise<DesignDocumentView>((resolve) => {
        const pending = {
            id,
            input,
            complete: () => {
                const document = view(id, input);
                documents.set(id, document);
                resolve(document);
            },
        };
        writes.push(pending);
        if (!holdWrites) pending.complete();
    });
}

mock.module("../../src/services/api/design", () => ({
    listDesignDocuments: async () => ({ items: [...documents.values()].map(({ doc: _doc, ...summary }) => summary) }),
    getDesignDocument: async (id: string) => {
        calls.push({ method: "get", id });
        const document = documents.get(id);
        if (!document) throw new Error("工程不存在");
        return document;
    },
    createDesignDocument: (input: SaveDesignDocumentInput) => {
        const id = `new-${++sequence}`;
        calls.push({ method: "create", id, input });
        return write(id, input);
    },
    saveDesignDocument: (id: string, input: SaveDesignDocumentInput) => {
        calls.push({ method: "save", id, input });
        return write(id, input);
    },
    deleteDesignDocument: async (id: string) => {
        documents.delete(id);
        return { id };
    },
}));
mock.module("../../src/lib/user-scope", () => ({ getActiveUserScope: () => "tv-lifecycle-user" }));
mock.module("../../src/pages/design/shell/studio-side-rail", () => ({ StudioSideRail: ({ children }: { children: ReactNode }) => <aside>{children}</aside> }));
mock.module("../../src/pages/design/shared/capability-banner", () => ({ CapabilityBanner: () => <span>系统文本通道</span> }));
mock.module("../../src/pages/design/shared/use-design-handoff-store", () => ({ useDesignHandoffStore: { getState: () => ({ consume: () => [], send: () => undefined }), subscribe: () => () => undefined } }));

const { useDesignProject } = await import("../../src/pages/design/shared/use-design-project");
type Project = ReturnType<typeof useDesignProject<State>>;
type Probe = { instance: number; project: Project; step: number; begin: () => AbortController; setStep: Dispatch<SetStateAction<number>> };
type DramaProbeState = { instance: number; projectId?: string; step: number; begin: () => AbortController };
let probe: Probe;
let drama: DramaProbeState;

function EditorProbe({ app, projectId }: { app: App; projectId?: string }) {
    const project = useDesignProject<State>({
        subModule: subModules[app],
        projectId,
        title: "未命名影视工程",
        createState: () => ({ value: "", keys: [] }),
        parseState: (value) => {
            if (!value || typeof value !== "object" || !("value" in value) || typeof value.value !== "string" || !("keys" in value) || !Array.isArray(value.keys)) throw new Error("工程字段无效");
            return value as State;
        },
        storageKeys: (state) => state.keys,
        projectHref: (id) => `/plugins/design/tv/${app}${id ? `/${encodeURIComponent(id)}` : ""}`,
    });
    const [instance] = useState(() => ++instanceSequence);
    const [step, setStep] = useState(0);
    const operation = useRef<AbortController | undefined>(undefined);
    useEffect(() => {
        mounted[app]++;
        return () => {
            unmounted[app]++;
        };
    }, [app]);
    // Heavy editors cancel analysis/recording and reset local UI on a real project session change.
    useEffect(() => {
        setStep(0);
        return () => {
            operation.current?.abort();
            operation.current = undefined;
        };
    }, [project.sessionKey]);
    probe = {
        instance,
        project,
        step,
        setStep,
        begin: () => {
            const controller = new AbortController();
            operation.current = controller;
            setStep(2);
            return controller;
        },
    };
    return (
        <output data-editor={app} data-instance={instance} data-step={step}>
            {project.state.value}
        </output>
    );
}

function DramaProbe({ projectId }: { projectId?: string }) {
    const [instance] = useState(() => ++instanceSequence);
    const [step, setStep] = useState(0);
    const operation = useRef<AbortController | undefined>(undefined);
    useEffect(() => {
        mounted.drama++;
        return () => {
            unmounted.drama++;
            operation.current?.abort();
        };
    }, []);
    drama = {
        instance,
        projectId,
        step,
        begin: () => {
            const controller = new AbortController();
            operation.current = controller;
            setStep(2);
            return controller;
        },
    };
    return (
        <output data-editor="drama" data-instance={instance} data-step={step}>
            {projectId || "新建短剧"}
        </output>
    );
}

mock.module("../../src/pages/design/modules/tv/video-remix-studio", () => ({ VideoRemixStudio: ({ projectId }: { projectId?: string }) => <EditorProbe app="video-remix" projectId={projectId} /> }));
mock.module("../../src/pages/design/modules/tv/clip-studio", () => ({ ClipStudio: ({ projectId }: { projectId?: string }) => <EditorProbe app="clip" projectId={projectId} /> }));
mock.module("../../src/pages/design/modules/tv/filmstage/filmstage-studio", () => ({ FilmStageStudio: ({ projectId }: { projectId?: string }) => <EditorProbe app="filmstage" projectId={projectId} /> }));
mock.module("../../src/pages/design/modules/tv/drama-studio", () => ({ DramaStudio: DramaProbe }));

const { DesignTvModule } = await import("../../src/pages/design/modules/tv");
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | undefined;
let router: ReturnType<typeof createMemoryRouter> | undefined;

async function start(path: string) {
    router = createMemoryRouter([{ path: "/plugins/design/tv/:subApp/:projectId?", element: <DesignTvModule /> }], { initialEntries: [path] });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<RouterProvider router={router!} />));
}

const location = () => router!.state.location.pathname;
async function edit(value: string) {
    await act(async () => probe.project.setState((state) => ({ ...state, value })));
}
async function begin() {
    let controller!: AbortController;
    await act(async () => {
        controller = probe.begin();
    });
    return controller;
}

beforeEach(() => {
    documents.clear();
    calls.length = 0;
    writes.length = 0;
    holdWrites = false;
    sequence = 0;
    instanceSequence = 0;
    confirms = [];
    for (const app of [...apps, "drama"] as const) {
        mounted[app] = 0;
        unmounted[app] = 0;
    }
    dom.confirm = (message?: string) => {
        confirms.push(message || "");
        return true;
    };
});
afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    router?.dispose();
    host?.remove();
    root = undefined;
    router = undefined;
});

for (const app of apps) {
    test(`${app} 首次自动保存提升 URL，保留编辑器、活动任务与当前步骤`, async () => {
        holdWrites = true;
        await start(`/plugins/design/tv/${app}`);
        const controller = await begin();
        const instance = probe.instance;
        const sessionKey = probe.project.sessionKey;
        const finishAnalysis = probe.project.setState;
        await edit("抽帧与分析进行中的草稿");
        await act(async () => {
            await Bun.sleep(1600);
        });
        expect(writes).toHaveLength(1);
        expect(probe.project.saving).toBe(true);
        expect(controller.signal.aborted).toBe(false);
        expect(location()).toBe(`/plugins/design/tv/${app}`);
        await act(async () => writes[0].complete());
        expect(location()).toBe(`/plugins/design/tv/${app}/new-1`);
        expect(probe.instance).toBe(instance);
        expect(probe.project.sessionKey).toBe(sessionKey);
        expect(probe.project.state.value).toBe("抽帧与分析进行中的草稿");
        expect(probe.step).toBe(2);
        expect(controller.signal.aborted).toBe(false);
        expect(mounted[app]).toBe(1);
        expect(unmounted[app]).toBe(0);
        expect(calls.map((call) => call.method)).toEqual(["create"]);
        expect(writes[0].input.doc.metadata).toMatchObject({ subModule: subModules[app], project: { value: "抽帧与分析进行中的草稿" } });
        await act(async () => finishAnalysis((state) => ({ ...state, value: "保存前启动的分析已完成" })));
        expect(probe.project.state.value).toBe("保存前启动的分析已完成");
        expect(probe.project.dirty).toBe(true);
        expect(confirms).toEqual([]);
    });

    test(`${app} 真实切换工程取消旧任务，迟到结果不能写入新工程`, async () => {
        seed(app, "first", "旧工程内容");
        seed(app, "second", "目标工程内容");
        await start(`/plugins/design/tv/${app}/first`);
        expect(probe.project.state.value).toBe("旧工程内容");
        const controller = await begin();
        const instance = probe.instance;
        const sessionKey = probe.project.sessionKey;
        const staleSetState = probe.project.setState;
        await act(async () => {
            await router!.navigate(`/plugins/design/tv/${app}/second`);
        });
        expect(location()).toBe(`/plugins/design/tv/${app}/second`);
        expect(probe.instance).toBe(instance);
        expect(probe.project.sessionKey).toBeGreaterThan(sessionKey);
        expect(controller.signal.aborted).toBe(true);
        expect(probe.step).toBe(0);
        expect(probe.project.id).toBe("second");
        expect(probe.project.state.value).toBe("目标工程内容");
        await act(async () => staleSetState((state) => ({ ...state, value: "旧分析不应污染新工程" })));
        expect(probe.project.state.value).toBe("目标工程内容");
        expect(probe.project.dirty).toBe(false);
        await edit("新工程仍可编辑");
        expect(probe.project.state.value).toBe("新工程仍可编辑");
        expect(mounted[app]).toBe(1);
        expect(unmounted[app]).toBe(0);
        expect(calls.filter((call) => call.method === "get").map((call) => call.id)).toEqual(["first", "second"]);
    });

    test(`${app} 已存与未存工程重置均取消任务并隔离旧 setState`, async () => {
        seed(app, "saved", "已保存工程内容");
        await start(`/plugins/design/tv/${app}/saved`);
        const first = await begin();
        const instance = probe.instance;
        const firstSession = probe.project.sessionKey;
        const staleSavedSetState = probe.project.setState;
        await act(async () => {
            expect(probe.project.reset()).toBe(true);
        });
        expect(location()).toBe(`/plugins/design/tv/${app}`);
        expect(first.signal.aborted).toBe(true);
        expect(probe.instance).toBe(instance);
        expect(probe.project.sessionKey).toBeGreaterThan(firstSession);
        expect(probe.project.id).toBeUndefined();
        expect(probe.project.state).toEqual({ value: "", keys: [] });
        expect(probe.step).toBe(0);
        await act(async () => staleSavedSetState((state) => ({ ...state, value: "已关闭工程的迟到分析" })));
        expect(probe.project.state.value).toBe("");

        const second = await begin();
        const secondSession = probe.project.sessionKey;
        const staleNewSetState = probe.project.setState;
        await edit("放弃这个新工程");
        await act(async () => {
            expect(probe.project.reset()).toBe(true);
        });
        expect(second.signal.aborted).toBe(true);
        expect(probe.project.sessionKey).toBeGreaterThan(secondSession);
        expect(probe.project.state).toEqual({ value: "", keys: [] });
        expect(probe.project.dirty).toBe(false);
        expect(probe.step).toBe(0);
        await act(async () => staleNewSetState((state) => ({ ...state, value: "已放弃草稿的迟到录制结果" })));
        expect(probe.project.state.value).toBe("");
        expect(probe.project.dirty).toBe(false);
        expect(mounted[app]).toBe(1);
        expect(unmounted[app]).toBe(0);
        expect(confirms).toEqual(["放弃当前未保存的改动？"]);
        expect(calls.filter((call) => call.method === "get").map((call) => call.id)).toEqual(["saved"]);
        expect(documents.get("saved")?.doc.metadata?.project).toEqual({ value: "已保存工程内容", keys: ["resource:source"] });
    });
}

test("短剧继续按真实项目 ID 卸载旧编辑器，切换到其他项目与新建均清理任务", async () => {
    await start("/plugins/design/tv/drama/first");
    const firstInstance = drama.instance;
    let first!: AbortController;
    await act(async () => {
        first = drama.begin();
    });
    expect(drama.step).toBe(2);
    await act(async () => {
        await router!.navigate("/plugins/design/tv/drama/second");
    });
    expect(drama.projectId).toBe("second");
    expect(drama.instance).not.toBe(firstInstance);
    expect(drama.step).toBe(0);
    expect(first.signal.aborted).toBe(true);
    expect(mounted.drama).toBe(2);
    expect(unmounted.drama).toBe(1);
    const secondInstance = drama.instance;
    let second!: AbortController;
    await act(async () => {
        second = drama.begin();
    });
    await act(async () => {
        await router!.navigate("/plugins/design/tv/drama");
    });
    expect(drama.projectId).toBeUndefined();
    expect(drama.instance).not.toBe(secondInstance);
    expect(drama.step).toBe(0);
    expect(second.signal.aborted).toBe(true);
    expect(mounted.drama).toBe(3);
    expect(unmounted.drama).toBe(2);
    expect(calls).toEqual([]);
    expect(host.querySelector('[data-editor="drama"]')?.textContent).toBe("新建短剧");
});
