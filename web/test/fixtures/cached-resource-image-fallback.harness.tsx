import { afterAll, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";

const dom = new Window({ url: "http://localhost/" });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const blobUrl = "blob:http://localhost/resource-image";
const revokedUrls: string[] = [];
Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => blobUrl });
Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: (url: string) => revokedUrls.push(url) });

const resourceReads: unknown[] = [];
mock.module("@/services/api/resources", () => ({
    getResourceAccess: async () => ({ url: "https://cdn.example.com/image.png" }),
    getResourceBlob: async (...args: unknown[]) => {
        resourceReads.push(args);
        return new Blob(["image"], { type: "image/png" });
    },
    resolveResourceAccessURL: (url: string) => url,
    resourceIdFromStorageKey: (storageKey?: string) => (storageKey?.startsWith("resource:") ? storageKey.slice("resource:".length) : ""),
    subscribeResourceAccessUpdates: () => () => {},
}));
const userScope = await import("@/lib/user-scope");
mock.module("@/lib/user-scope", () => ({ ...userScope, getActiveUserScope: () => "test-scope" }));
mock.module("@/services/image-storage", () => ({ resolveImageUrl: async (_key: string, src = "") => src }));
mock.module("@/services/canvas-image-loader", () => ({
    prepareCanvasImage: async (src: string) => {
        if (src.startsWith("https://")) throw new Error("cross-origin image failed");
        return {};
    },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { CachedResourceImage } = await import("../../src/components/cached-resource-image");

afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, value] of originals) {
        if (value) Object.defineProperty(globalThis, key, value);
        else Reflect.deleteProperty(globalThis, key);
    }
});

test("跨源展示失败时通过鉴权 Blob 显示，并在卸载时回收 URL", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => root.render(<CachedResourceImage storageKey="resource:r1" alt="generated image" />));
        for (let index = 0; index < 6; index += 1) await act(() => new Promise((resolve) => setTimeout(resolve, 10)));

        expect(host.querySelector("img")?.getAttribute("src")).toBe(blobUrl);
        expect(resourceReads).toHaveLength(1);
        expect(revokedUrls).toHaveLength(0);

        await act(async () => root.unmount());
        expect(revokedUrls).toEqual([blobUrl]);
    } finally {
        host.remove();
    }
});
