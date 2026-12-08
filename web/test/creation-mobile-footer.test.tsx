import { afterAll, expect, spyOn, test } from "bun:test";
import { Window } from "happy-dom";
import type { ComponentProps } from "react";

const dom = new Window({ url: "https://canvas.example/" });
const observers: ControlledIntersectionObserver[] = [];
const resizeObservers: ControlledResizeObserver[] = [];
type FooterGeometry = { slotTop: number; pillHeight: number | null; floatingBottom: number };
type ControlledAnimation = { cancelled: boolean; cancel: () => void };
const geometryByRoot = new WeakMap<Element, FooterGeometry>();
const DOM_TEST_LOCK = Symbol.for("open-ai-canvas.dom-test-lock");

async function acquireDomTestLock() {
    type LockState = typeof globalThis & { [DOM_TEST_LOCK]?: Promise<void> };
    const state = globalThis as LockState;
    const previous = state[DOM_TEST_LOCK] ?? Promise.resolve();
    let release!: () => void;
    state[DOM_TEST_LOCK] = new Promise<void>((resolve) => {
        release = resolve;
    });
    await previous;
    return release;
}

class ControlledIntersectionObserver {
    observed: Element | null = null;
    disconnected = false;
    readonly root: Element | Document | null;
    readonly rootMargin: string;
    readonly thresholds: number[];

    constructor(
        private callback: IntersectionObserverCallback,
        options: IntersectionObserverInit = {},
    ) {
        this.root = options.root ?? null;
        this.rootMargin = options.rootMargin ?? "0px";
        this.thresholds = Array.isArray(options.threshold) ? options.threshold : [options.threshold ?? 0];
        observers.push(this);
    }

    observe(target: Element) {
        this.observed = target;
    }

    disconnect() {
        this.disconnected = true;
    }

    emit(slotTop: number, isIntersecting: boolean) {
        if (this.disconnected) throw new Error("Cannot notify a disconnected footer observer");
        if (!this.observed) throw new Error("The footer sentinel has not been observed");
        const root = this.root as Element;
        const geometry = geometryByRoot.get(root)!;
        geometry.slotTop = slotTop;
        const rootRect = root.getBoundingClientRect();
        const bottomMargin = Number.parseFloat(this.rootMargin.split(" ")[2]!);
        this.callback(
            [
                {
                    target: this.observed,
                    time: 0,
                    isIntersecting,
                    intersectionRatio: isIntersecting ? 1 : 0,
                    boundingClientRect: this.observed.getBoundingClientRect(),
                    rootBounds: new dom.DOMRect(rootRect.x, rootRect.y, rootRect.width, rootRect.height + bottomMargin),
                    intersectionRect: new dom.DOMRect(),
                } as unknown as IntersectionObserverEntry,
            ],
            this as unknown as IntersectionObserver,
        );
    }
}

class ControlledResizeObserver {
    readonly observed = new Set<Element>();
    disconnected = false;

    constructor(private callback: ResizeObserverCallback) {
        resizeObservers.push(this);
    }

    observe(target: Element) {
        this.observed.add(target);
    }

    disconnect() {
        this.disconnected = true;
        this.observed.clear();
    }

    emit() {
        if (this.disconnected) throw new Error("Cannot notify a disconnected footer resize observer");
        this.callback([], this as unknown as ResizeObserver);
    }
}

const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
    PointerEvent: dom.PointerEvent,
    KeyboardEvent: dom.KeyboardEvent,
    IntersectionObserver: ControlledIntersectionObserver,
    ResizeObserver: ControlledResizeObserver,
    localStorage: dom.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const { act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { MemoryRouter } = await import("react-router");
const { I18nextProvider } = await import("react-i18next");
const { i18n } = await import("../src/i18n");
const { useUserStore, defaultFeatureAvailability } = await import("../src/stores/use-user-store");
const { useAppearanceStore } = await import("../src/stores/use-appearance-store");
const { useAppearancePreferencesStore } = await import("../src/stores/use-appearance-preferences-store");
const { CreationMobileClosingFooter } = await import("../src/pages/create/creation-mobile-closing-footer");

afterAll(async () => {
    try {
        await dom.happyDOM.abort();
    } finally {
        for (const [key, descriptor] of originals) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else Reflect.deleteProperty(globalThis, key);
        }
    }
});

type FooterProps = ComponentProps<typeof CreationMobileClosingFooter>;
type DisplayProps = Pick<FooterProps, "condensed" | "inputDisabled" | "submitDisabled" | "showSources" | "reducedMotion">;

async function withFooter(
    initial: Partial<DisplayProps> & { prompt?: string; width?: number; slotTop?: number; floatingBottom?: number; skinId?: string },
    run: (fixture: {
        host: HTMLDivElement;
        scroll: HTMLDivElement;
        scrollTo: ReturnType<typeof spyOn<HTMLDivElement, "scrollTo">>;
        observer: () => ControlledIntersectionObserver;
        resizeObserver: () => ControlledResizeObserver;
        animate: ReturnType<typeof spyOn<typeof dom.Element.prototype, "animate">>;
        animations: ControlledAnimation[];
        geometry: FooterGeometry;
        resize: (width: number) => Promise<void>;
        setSkin: (skinId: string) => Promise<void>;
        submitted: string[];
        changed: string[];
        actions: string[];
        get: <T extends Element>(selector: string) => T;
        render: (props: Partial<DisplayProps>) => Promise<void>;
    }) => Promise<void>,
) {
    const releaseDomTestLock = await acquireDomTestLock();
    const previousUser = useUserStore.getState();
    const previousAppearance = useAppearanceStore.getState();
    const previousPreferences = useAppearancePreferencesStore.getState();
    const { width = 390, slotTop = 1000, floatingBottom = 20, skinId = "classic", prompt: initialPrompt = "", ...initialDisplay } = initial;
    dom.happyDOM.setViewport({ width, height: 844 });
    useAppearancePreferencesStore.setState({ byUser: {} });
    const applySkin = (id: string) => useAppearanceStore.setState({ appearance: { ...previousAppearance.appearance, activeSkin: { ...previousAppearance.appearance.activeSkin, id } } });
    applySkin(skinId);
    useUserStore.setState({
        hydrated: true,
        user: { id: "mobile-creator", username: "creator", displayName: "Creator", role: "user", status: "active" },
        features: { ...defaultFeatureAvailability, shortDramaEnabled: true, ecommerceEnabled: true },
    });
    const scroll = document.createElement("div");
    scroll.className = "footer-scroll-fixture";
    const host = document.createElement("div");
    scroll.append(host);
    document.body.append(scroll);
    const scrollRef = { current: scroll };
    const scrollTo = spyOn(scroll, "scrollTo");
    const animations: ControlledAnimation[] = [];
    // happy-dom rejects Animation.finished on cancel; this fixture needs only the cancellation handle.
    const animate = spyOn(dom.Element.prototype, "animate").mockImplementation(() => {
        const animation: ControlledAnimation = {
            cancelled: false,
            cancel() {
                animation.cancelled = true;
            },
        };
        animations.push(animation);
        return animation as unknown as Animation;
    });
    const geometry: FooterGeometry = { slotTop, floatingBottom, pillHeight: null };
    geometryByRoot.set(scroll, geometry);
    const fixtureStyle = document.createElement("style");
    fixtureStyle.textContent = `.creation-mobile-input-pill.is-floating { bottom: ${floatingBottom}px; }`;
    document.head.append(fixtureStyle);
    const originalRect = dom.HTMLElement.prototype.getBoundingClientRect;
    const originalHeight = Object.getOwnPropertyDescriptor(dom.HTMLElement.prototype, "offsetHeight")!;
    const pillHeight = (element: Element) => geometry.pillHeight ?? (element.classList.contains("is-expanded") ? 164 : 56);
    // happy-dom has no layout engine; supply browser geometry for the real form and its slot.
    const measure = spyOn(dom.HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        if (this === scroll) return new dom.DOMRect(0, 0, dom.innerWidth, dom.innerHeight);
        const activeSkinId = useAppearanceStore.getState().appearance.activeSkin.id;
        const eligible = dom.innerWidth <= 767 && activeSkinId !== "longying-ink" && activeSkinId !== "yunhe-xianguan";
        if (this.classList.contains("creation-mobile-dock-sentinel")) return new dom.DOMRect(0, eligible ? geometry.slotTop - 1 : 0, eligible ? dom.innerWidth : 0, eligible ? 1 : 0);
        if (this.classList.contains("creation-mobile-dock-slot")) return new dom.DOMRect(0, eligible ? geometry.slotTop : 0, eligible ? dom.innerWidth : 0, eligible ? pillHeight(this) : 0);
        if (this.classList.contains("creation-mobile-input-pill")) {
            const height = pillHeight(this);
            return eligible ? new dom.DOMRect((dom.innerWidth - 310) / 2, this.classList.contains("is-docked") ? geometry.slotTop : dom.innerHeight - geometry.floatingBottom - height, 310, height) : new dom.DOMRect();
        }
        return originalRect.call(this);
    });
    Object.defineProperty(dom.HTMLElement.prototype, "offsetHeight", {
        configurable: true,
        get(this: HTMLElement) {
            return this.classList.contains("creation-mobile-input-pill") ? pillHeight(this) : originalHeight.get!.call(this);
        },
    });
    const root = createRoot(host);
    const submitted: string[] = [];
    const changed: string[] = [];
    const actions: string[] = [];
    const observerIndex = observers.length;
    let display: DisplayProps = { condensed: true, inputDisabled: false, submitDisabled: false, showSources: true, reducedMotion: false, ...initialDisplay };

    function Fixture() {
        const [prompt, setPrompt] = useState(initialPrompt);
        return (
            <I18nextProvider i18n={i18n}>
                <MemoryRouter>
                    <textarea aria-label="首页主创作想法" value={prompt} onInput={(event) => setPrompt(event.currentTarget.value)} />
                    <button type="button" className="outside-pill">
                        其他内容
                    </button>
                    <CreationMobileClosingFooter
                        {...display}
                        scrollRef={scrollRef}
                        prompt={prompt}
                        onPromptChange={(value) => {
                            changed.push(value);
                            setPrompt(value);
                        }}
                        onSubmit={() => submitted.push(prompt)}
                        onStart={() => actions.push("start")}
                        onOpenHistory={() => actions.push("history")}
                    />
                </MemoryRouter>
            </I18nextProvider>
        );
    }

    const render = async (props: Partial<DisplayProps> = {}) => {
        display = { ...display, ...props };
        await act(async () => root.render(<Fixture />));
    };
    function get<T extends Element>(selector: string): T {
        const element = host.querySelector<T>(selector);
        if (!element) throw new Error(`Missing footer element: ${selector}`);
        return element;
    }
    try {
        await render();
        const observer = () => {
            const active = observers.slice(observerIndex).findLast((entry) => !entry.disconnected && entry.root === scroll && entry.observed?.isConnected);
            if (!active) throw new Error("No mobile footer observer is active");
            return active;
        };
        const resizeObserver = () => {
            const active = resizeObservers.findLast((entry) => !entry.disconnected && entry.observed.has(scroll));
            if (!active) throw new Error("No mobile footer resize observer is active");
            return active;
        };
        await run({
            host,
            scroll,
            scrollTo,
            observer,
            resizeObserver,
            animate,
            animations,
            geometry,
            resize: async (nextWidth) => {
                await act(async () => dom.happyDOM.setViewport({ width: nextWidth }));
            },
            setSkin: async (nextSkin) => {
                await act(async () => applySkin(nextSkin));
            },
            submitted,
            changed,
            actions,
            get,
            render,
        });
    } finally {
        try {
            await act(async () => root.unmount());
        } finally {
            scrollTo.mockRestore();
            animate.mockRestore();
            measure.mockRestore();
            Object.defineProperty(dom.HTMLElement.prototype, "offsetHeight", originalHeight);
            fixtureStyle.remove();
            scroll.remove();
            useUserStore.setState(previousUser, true);
            useAppearanceStore.setState(previousAppearance, true);
            useAppearancePreferencesStore.setState(previousPreferences, true);
            releaseDomTestLock();
        }
    }
}

async function click(element: HTMLElement) {
    await act(async () => element.click());
}

async function typeInto(element: HTMLTextAreaElement, value: string) {
    await act(async () => {
        // Each fixture owns a separate happy-dom Window. Other test files in
        // the same Bun invocation temporarily replace global Window/Event;
        // use the textarea's own realm so React receives a native event and
        // controlled value update from the correct prototype.
        const ownerWindow = element.ownerDocument.defaultView as unknown as {
            HTMLTextAreaElement: typeof dom.HTMLTextAreaElement;
            Event: typeof dom.Event;
        };
        const setter = Object.getOwnPropertyDescriptor(ownerWindow.HTMLTextAreaElement.prototype, "value")!.set!;
        setter.call(element, value);
        element.dispatchEvent(new ownerWindow.Event("input", { bubbles: true }));
    });
}

test("the pill docks only when its slot reaches the floating pill and stays docked above the viewport", async () => {
    let observed: ControlledIntersectionObserver | undefined;
    await withFooter({ condensed: false }, async ({ scroll, observer, get, render }) => {
        observed = observer();
        const pill = get<HTMLFormElement>('form[aria-label="快捷创作"]');
        expect(observed.root).toBe(scroll);
        expect(observed.rootMargin).toBe("0px 0px -76px 0px");
        expect(observed.thresholds).toEqual([0, 1]);
        expect(observed.observed).toBe(get(".creation-mobile-dock-sentinel"));
        expect(pill.classList.contains("is-hidden")).toBe(true);
        await act(async () => observer().emit(1000, false));
        await render({ condensed: true });
        expect(pill.classList.contains("is-floating")).toBe(true);
        expect(pill.classList.contains("is-hidden")).toBe(false);

        await act(async () => observer().emit(820, true));
        expect(pill.classList.contains("is-floating")).toBe(true);
        await act(async () => observer().emit(769, false));
        expect(pill.classList.contains("is-floating")).toBe(true);
        await act(async () => observer().emit(768, true));
        expect(pill.classList.contains("is-docked")).toBe(true);
        expect(pill.classList.contains("is-floating")).toBe(false);
        await act(async () => observer().emit(-120, false));
        expect(pill.classList.contains("is-docked")).toBe(true);
        await render({ condensed: false });
        expect(pill.classList.contains("is-hidden")).toBe(false);

        await act(async () => observer().emit(1000, false));
        expect(pill.classList.contains("is-docked")).toBe(false);
        expect(pill.classList.contains("is-floating")).toBe(true);
        expect(pill.classList.contains("is-hidden")).toBe(true);
    });
    expect(observed?.disconnected).toBe(true);
});

test("desktop never observes hidden geometry and breakpoint changes cleanly restart mobile docking", async () => {
    await withFooter({ width: 1024 }, async ({ observer, resizeObserver, resize, geometry, get }) => {
        expect(() => observer()).toThrow("No mobile footer observer is active");
        expect(() => resizeObserver()).toThrow("No mobile footer resize observer is active");
        expect(get("form").classList.contains("is-docked")).toBe(false);

        await resize(390);
        expect(get("form").classList.contains("is-floating")).toBe(true);
        await click(get<HTMLButtonElement>('[aria-label="展开快捷创作输入框"]'));
        const active = observer();
        const activeResize = resizeObserver();
        expect(active.disconnected).toBe(false);
        expect(activeResize.disconnected).toBe(false);
        await resize(1024);
        expect(active.disconnected).toBe(true);
        expect(activeResize.disconnected).toBe(true);
        expect(() => observer()).toThrow("No mobile footer observer is active");
        expect(get("form").classList.contains("is-docked")).toBe(false);
        expect(get("form").classList.contains("is-expanded")).toBe(false);

        geometry.slotTop = 700;
        await resize(390);
        expect(observer().rootMargin).toBe("0px 0px -76px 0px");
        expect(get("form").classList.contains("is-docked")).toBe(true);
    });
});

for (const skinId of ["longying-ink", "yunhe-xianguan"]) {
    test(`${skinId} leaves footer observers inactive when entering and leaving the protected skin`, async () => {
        await withFooter({ skinId }, async ({ observer, resizeObserver, setSkin, get }) => {
            expect(() => observer()).toThrow("No mobile footer observer is active");
            expect(() => resizeObserver()).toThrow("No mobile footer resize observer is active");
            await setSkin("classic");
            await click(get<HTMLButtonElement>('[aria-label="展开快捷创作输入框"]'));
            const active = observer();
            const activeResize = resizeObserver();
            await setSkin(skinId);
            expect(active.disconnected).toBe(true);
            expect(activeResize.disconnected).toBe(true);
            expect(() => observer()).toThrow("No mobile footer observer is active");
            expect(get("form").classList.contains("is-docked")).toBe(false);
            expect(get("form").classList.contains("is-expanded")).toBe(false);
        });
    });
}

test("docking uses the resolved floating bottom inset including the safe area", async () => {
    await withFooter({ floatingBottom: 54 }, async ({ observer, get }) => {
        expect(observer().rootMargin).toBe("0px 0px -110px 0px");
        await act(async () => observer().emit(735, false));
        expect(get("form").classList.contains("is-floating")).toBe(true);
        await act(async () => observer().emit(734, true));
        expect(get("form").classList.contains("is-docked")).toBe(true);
    });
});

test("height changes update the docking edge while the same expanded form preserves draft and focus", async () => {
    await withFooter({ prompt: "保留这份分镜", slotTop: 700 }, async ({ observer, resizeObserver, animate, geometry, get }) => {
        const pill = get<HTMLFormElement>("form");
        // Start above the collapsed docking edge, then model the actual animated height.
        await act(async () => observer().emit(900, false));
        geometry.pillHeight = 56;
        await click(get<HTMLButtonElement>('[aria-label="展开快捷创作输入框"]'));
        const input = get<HTMLTextAreaElement>('[aria-label="快捷创作想法"]');
        const previousObserver = observer();
        expect(get(".creation-mobile-dock-slot").classList.contains("is-expanded")).toBe(true);
        geometry.pillHeight = 164;
        await act(async () => resizeObserver().emit());
        expect(previousObserver.disconnected).toBe(true);
        expect(observer().rootMargin).toBe("0px 0px -184px 0px");
        await act(async () => observer().emit(700, true));
        expect(pill.classList.contains("is-floating")).toBe(true);
        await act(async () => observer().emit(650, true));
        expect(pill.classList.contains("is-docked")).toBe(true);
        expect(get("form")).toBe(pill);
        expect(get('[aria-label="快捷创作想法"]')).toBe(input);
        expect(input.value).toBe("保留这份分镜");
        expect(document.activeElement).toBe(input);
        expect(animate.mock.calls.at(-1)?.[0]).toEqual([{ translate: "0px 10px" }, { translate: "0px 0px" }]);

        await act(async () => resizeObserver().emit());
        expect(observer().rootMargin).toBe("0px 0px -184px 0px");
        await act(async () => observer().emit(680, false));
        expect(pill.classList.contains("is-floating")).toBe(true);
        expect(get('[aria-label="快捷创作想法"]')).toBe(input);
        expect(document.activeElement).toBe(input);
        expect(animate.mock.calls.at(-1)?.[0]).toEqual([{ translate: "0px 20px" }, { translate: "0px 0px" }]);
    });
});

test("reduced motion changes docking position without starting a positional animation", async () => {
    await withFooter({ reducedMotion: true }, async ({ observer, animate, get }) => {
        await act(async () => observer().emit(760, true));
        expect(get("form").classList.contains("is-docked")).toBe(true);
        expect(animate.mock.calls).toEqual([]);
        await act(async () => observer().emit(800, false));
        expect(get("form").classList.contains("is-floating")).toBe(true);
        expect(animate.mock.calls).toEqual([]);
    });
});

test("unmount cancels the current animation and disconnects the live footer observers", async () => {
    let animations: ControlledAnimation[] = [];
    let activeObserver: ControlledIntersectionObserver | undefined;
    let activeResizeObserver: ControlledResizeObserver | undefined;
    await withFooter({}, async (fixture) => {
        animations = fixture.animations;
        activeObserver = fixture.observer();
        activeResizeObserver = fixture.resizeObserver();
        await act(async () => activeObserver!.emit(760, true));
        expect(animations.length).toBe(1);
        expect(animations[0]!.cancelled).toBe(false);
        expect(activeObserver.disconnected).toBe(false);
        expect(activeResizeObserver.disconnected).toBe(false);
    });
    expect(animations[0]!.cancelled).toBe(true);
    expect(activeObserver?.disconnected).toBe(true);
    expect(activeResizeObserver?.disconnected).toBe(true);
});

test("expanding focuses the real textarea and keeps its prompt shared with the homepage composer", async () => {
    await withFooter({ prompt: "一艘月光下的小船" }, async ({ get, changed }) => {
        const open = get<HTMLButtonElement>('[aria-label="展开快捷创作输入框"]');
        expect(open.textContent).toContain("一艘月光下的小船");
        await click(open);
        const quickInput = get<HTMLTextAreaElement>('[aria-label="快捷创作想法"]');
        const mainInput = get<HTMLTextAreaElement>('[aria-label="首页主创作想法"]');
        expect(open.getAttribute("aria-expanded")).toBe("true");
        expect(document.activeElement).toBe(quickInput);
        expect(quickInput.value).toBe(mainInput.value);

        await typeInto(mainInput, "主输入框补充了雨夜");
        expect(quickInput.value).toBe("主输入框补充了雨夜");
        await typeInto(quickInput, "保留雨夜，再加上猫头鹰");
        expect(mainInput.value).toBe("保留雨夜，再加上猫头鹰");
        expect(changed).toEqual(["保留雨夜，再加上猫头鹰"]);
        await act(async () => quickInput.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
        expect(open.getAttribute("aria-expanded")).toBe("true");
    });
});

test("Escape restores trigger focus and clicking outside collapses without losing the shared draft", async () => {
    await withFooter({}, async ({ host, get }) => {
        await click(get<HTMLButtonElement>('[aria-label="展开创作输入"]'));
        await typeInto(get<HTMLTextAreaElement>('[aria-label="快捷创作想法"]'), "未提交的分镜草稿");
        const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
        await act(async () => document.dispatchEvent(escape));
        await act(async () => {
            await new Promise<void>((resolve) => dom.requestAnimationFrame(() => resolve()));
        });
        const open = get<HTMLButtonElement>('[aria-label="展开快捷创作输入框"]');
        expect(escape.defaultPrevented).toBe(true);
        expect(open.getAttribute("aria-expanded")).toBe("false");
        expect(host.querySelector('[aria-label="快捷创作想法"]')).toBeNull();
        expect(document.activeElement).toBe(open);

        await click(open);
        expect(get<HTMLTextAreaElement>('[aria-label="快捷创作想法"]').value).toBe("未提交的分镜草稿");
        await act(async () => get(".outside-pill").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
        expect(open.getAttribute("aria-expanded")).toBe("false");
        expect(host.querySelector('[aria-label="快捷创作想法"]')).toBeNull();
        expect(open.textContent).toContain("未提交的分镜草稿");
    });
});

test("disabled input cannot expand and a disabled submission stays open until the shared submit action is available", async () => {
    await withFooter({ prompt: "电影感开场", inputDisabled: true, submitDisabled: true }, async ({ host, submitted, get, render }) => {
        const open = get<HTMLButtonElement>('[aria-label="展开快捷创作输入框"]');
        expect(open.disabled).toBe(true);
        expect(get<HTMLButtonElement>('[aria-label="展开创作输入"]').disabled).toBe(true);
        await click(open);
        expect(host.querySelector('[aria-label="快捷创作想法"]')).toBeNull();

        await render({ inputDisabled: false });
        await click(open);
        expect(get<HTMLButtonElement>('[aria-label="提交创作"]').disabled).toBe(true);
        await act(async () => get("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
        expect(submitted).toEqual([]);
        expect(open.getAttribute("aria-expanded")).toBe("true");
        await render({ inputDisabled: true, submitDisabled: false });
        expect(get<HTMLTextAreaElement>('[aria-label="快捷创作想法"]').disabled).toBe(true);
        await act(async () => get("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
        expect(submitted).toEqual([]);
        expect(open.getAttribute("aria-expanded")).toBe("true");
        await render({ inputDisabled: false });
        await click(get<HTMLButtonElement>('[aria-label="提交创作"]'));
        expect(submitted).toEqual(["电影感开场"]);
        expect(open.getAttribute("aria-expanded")).toBe("false");
        expect(host.querySelector('[aria-label="快捷创作想法"]')).toBeNull();
    });
});

test("returning to the hero closes the floating editor and preserves its prompt for the next expansion", async () => {
    await withFooter({}, async ({ host, get, render }) => {
        const open = get<HTMLButtonElement>('[aria-label="展开快捷创作输入框"]');
        await click(open);
        await typeInto(get<HTMLTextAreaElement>('[aria-label="快捷创作想法"]'), "回到顶部继续创作");
        await render({ condensed: false });
        expect(get("form").classList.contains("is-hidden")).toBe(true);
        expect(open.getAttribute("aria-expanded")).toBe("false");
        expect(host.querySelector('[aria-label="快捷创作想法"]')).toBeNull();
        await render({ condensed: true });
        await click(open);
        expect(get<HTMLTextAreaElement>('[aria-label="快捷创作想法"]').value).toBe("回到顶部继续创作");
    });
});

test("the closing CTA and history call their homepage actions while feature permissions keep footer navigation accurate", async () => {
    await withFooter({}, async ({ host, get, actions, render }) => {
        const links = [...host.querySelectorAll<HTMLAnchorElement>('.creation-mobile-footer-links a[href^="/"]')].map((link) => [link.textContent, link.getAttribute("href")]);
        expect(links).toEqual([
            ["自由画布", "/canvas"],
            ["短剧制作", "/projects"],
            ["创意画板", "/art"],
            ["电商 Agent", "/ecommerce"],
            ["技能市场", "/skills"],
            ["资产库", "/assets"],
            ["账户设置", "/settings"],
        ]);
        await click(get<HTMLButtonElement>(".creation-mobile-start"));
        const history = [...host.querySelectorAll<HTMLButtonElement>(".creation-mobile-footer-links button")].find((button) => button.textContent === "创作历史")!;
        await click(history);
        expect(actions).toEqual(["start", "history"]);
        expect(get<HTMLDetailsElement>(".creation-mobile-attribution").open).toBe(false);
        await click(get<HTMLElement>(".creation-mobile-attribution summary"));
        expect(get<HTMLDetailsElement>(".creation-mobile-attribution").open).toBe(true);
        expect(host.querySelectorAll(".creation-mobile-attribution a").length).toBeGreaterThan(0);

        await render({ showSources: false });
        expect(host.querySelector(".creation-mobile-attribution")).toBeNull();
        await act(async () => useUserStore.setState({ user: null, features: { ...defaultFeatureAvailability, shortDramaEnabled: false, ecommerceEnabled: false } }));
        expect(host.querySelector('a[href="/projects"]')).toBeNull();
        expect(host.querySelector('a[href="/ecommerce"]')).toBeNull();
        expect(host.querySelector('a[href="/skills"]')).toBeNull();
        expect(host.querySelector('a[href="/assets"]')).not.toBeNull();
    });
});

for (const reducedMotion of [false, true]) {
    test(`back to top scrolls the homepage container with ${reducedMotion ? "reduced" : "smooth"} motion`, async () => {
        await withFooter({ reducedMotion }, async ({ scroll, scrollTo, get }) => {
            scroll.scrollTop = 720;
            await click(get<HTMLButtonElement>('[aria-label="回到顶部"]'));
            expect(scrollTo.mock.calls).toEqual([[{ top: 0, behavior: reducedMotion ? "auto" : "smooth" }]]);
        });
    });
}
