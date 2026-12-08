import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { InspirationCover } from "../src/pages/inspirations/inspiration-detail-modal";

test("covers preload on approach, clear their skeleton after loading, and show a titled fallback on failure", async () => {
    const lockKey = Symbol.for("open-ai-canvas.dom-test-lock");
    type LockState = typeof globalThis & { [lockKey]?: Promise<void> };
    const state = globalThis as LockState;
    const previous = state[lockKey] ?? Promise.resolve();
    let release!: () => void;
    state[lockKey] = new Promise<void>((resolve) => {
        release = resolve;
    });
    await previous;
    const dom = new Window({ url: "https://fixture.example" });
    const cover = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E";
    const host = dom.document.createElement("div");
    dom.document.body.append(host);
    let notify: (entries: { isIntersecting: boolean }[]) => void = () => {};
    let disconnected = 0;
    let observed: Element | undefined;
    let rootMargin: string | undefined;
    class Observer {
        constructor(callback: typeof notify, options?: IntersectionObserverInit) {
            notify = callback;
            rootMargin = options?.rootMargin;
        }
        observe(element: Element) {
            observed = element;
        }
        disconnect() {
            disconnected++;
        }
    }

    const globals = { window: dom, document: dom.document, IntersectionObserver: Observer, IS_REACT_ACT_ENVIRONMENT: true };
    const originals = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, value });
    const root = createRoot(host as unknown as HTMLElement);
    try {
        await act(async () => root.render(<InspirationCover defer image={cover} />));
        const image = host.querySelector("img")!;
        expect(observed).toBe(image as unknown as Element);
        expect(rootMargin).toBe("320px 0px");
        expect(image.hasAttribute("src")).toBe(false);
        expect(host.querySelector(".inspiration-cover-skeleton")).not.toBeNull();
        await act(async () => notify([{ isIntersecting: false }]));
        expect(image.hasAttribute("src")).toBe(false);
        await act(async () => notify([{ isIntersecting: true }]));
        expect(image.getAttribute("src")).toBe(cover);
        expect(disconnected).toBeGreaterThan(0);
        expect(host.querySelector(".inspiration-cover-skeleton")).not.toBeNull();
        await act(async () => image.dispatchEvent(new dom.Event("load")));
        expect(image.classList.contains("is-loaded")).toBe(true);
        expect(host.querySelector(".inspiration-cover-skeleton")).toBeNull();

        await act(async () => root.render(<InspirationCover key="detail" image={cover + "#detail"} />));
        expect(host.querySelector("img")?.getAttribute("src")).toBe(cover + "#detail");
        Reflect.deleteProperty(globalThis, "IntersectionObserver");
        await act(async () => root.render(<InspirationCover key="fallback" defer image={cover + "#fallback"} />));
        expect(host.querySelector("img")?.getAttribute("src")).toBe(cover + "#fallback");

        const title = "雨夜里的猫头鹰小船";
        await act(async () => root.render(<InspirationCover key="failed" defer image={cover + "#failed"} title={title} />));
        const failedImage = host.querySelector("img")!;
        await act(async () => failedImage.dispatchEvent(new dom.Event("error")));
        expect(host.querySelector("img")).toBeNull();
        expect(host.querySelector(".inspiration-cover-skeleton")).toBeNull();
        const fallback = host.querySelector(".product-media-placeholder");
        expect(fallback?.getAttribute("role")).toBe("img");
        expect(fallback?.textContent).toBe(title);

        for (const missing of [null, undefined, "", "   "]) {
            await act(async () => root.render(<InspirationCover key={`missing-${String(missing)}`} image={missing} title={title} />));
            expect(host.querySelector("img")).toBeNull();
            expect(host.querySelector(".inspiration-cover-skeleton")).toBeNull();
            expect(host.querySelector(".product-media-placeholder")?.textContent).toBe(title);
        }
    } finally {
        try {
            await act(async () => root.unmount());
        } finally {
            for (const name of Object.keys(globals)) {
                const original = originals.get(name);
                if (original) Object.defineProperty(globalThis, name, original);
                else Reflect.deleteProperty(globalThis, name);
            }
            await dom.happyDOM.abort();
            release();
        }
    }
});
