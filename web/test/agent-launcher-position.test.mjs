import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { AGENT_LAUNCHER_MOBILE_HOME_POSITION_KEY, AGENT_LAUNCHER_POSITION_KEY, clampAgentLauncherPosition, moveAgentLauncher, restoreAgentLauncherPosition } from "../src/lib/canvas/agent-launcher-position";

const viewport = { width: 1280, height: 800 };
const start = { right: 20, bottom: 20 };

test("Live2D bounds use actual rectangular dimensions when restoring and dragging", () => {
    const size = { width: 180, height: 240 };
    const small = { width: 320, height: 400 };
    expect(restoreAgentLauncherPosition('{"right":999,"bottom":999}', small, size)).toEqual({ right: 120, bottom: 140 });
    expect(moveAgentLauncher({ start, x: 0, y: 0, dragged: true }, -999, -999, small, size).position).toEqual({ right: 120, bottom: 140 });
});

test("launcher restores a valid position and defaults safely for corrupt preferences", () => {
    expect(restoreAgentLauncherPosition('{"right":240,"bottom":180}', viewport)).toEqual({ right: 240, bottom: 180 });
    for (const raw of [null, "invalid", "null", "{}", '{"right":"20","bottom":20}', '{"right":1e999,"bottom":20}']) {
        expect(restoreAgentLauncherPosition(raw, viewport)).toEqual(start);
    }
});

test("launcher stays within all four edges and clamps after a viewport shrink", () => {
    expect(clampAgentLauncherPosition({ right: -500, bottom: -500 }, viewport)).toEqual(start);
    expect(clampAgentLauncherPosition({ right: 5000, bottom: 5000 }, viewport)).toEqual({ right: 1184, bottom: 704 });
    expect(clampAgentLauncherPosition({ right: 1000, bottom: 500 }, { width: 320, height: 300 })).toEqual({ right: 224, bottom: 204 });
    expect(clampAgentLauncherPosition(start, { width: 90, height: 90 })).toEqual({ right: 7, bottom: 7 });
});

test("default anchors clear workspace pagination and phone canvas tools while preserving manually positioned launchers", () => {
    const mobile = { width: 390, height: 844 };
    expect(restoreAgentLauncherPosition(null, viewport, undefined, false).bottom).toBe(120);
    expect(restoreAgentLauncherPosition(null, mobile, undefined, false).bottom).toBe(184);
    expect(restoreAgentLauncherPosition(null, mobile, undefined, true)).toEqual({ right: 20, bottom: 144 });
    expect(restoreAgentLauncherPosition(JSON.stringify(start), mobile, undefined, false)).toEqual(start);
});

test("the phone home anchor fits its top reserve and keeps compact drag bounds", () => {
    const mobile = { width: 390, height: 844 };
    const size = { width: 48, height: 48 };
    const topRight = { right: 14, bottom: 788 };
    expect(restoreAgentLauncherPosition(null, mobile, size, false, true)).toEqual(topRight);
    expect(restoreAgentLauncherPosition("invalid", mobile, size, false, true)).toEqual(topRight);
    expect(mobile.height - topRight.bottom - size.height).toBe(8);
    expect(clampAgentLauncherPosition({ right: 5000, bottom: 5000 }, mobile, size, true)).toEqual({ right: 334, bottom: 788 });
    expect(clampAgentLauncherPosition({ right: -500, bottom: -500 }, mobile, size, true)).toEqual({ right: 8, bottom: 8 });
    expect(moveAgentLauncher({ start: topRight, x: 0, y: 0, dragged: false }, -20, 60, mobile, size, true).position).toEqual({ right: 34, bottom: 728 });
});

test("small pointer jitter remains a click, but dragging back to the origin remains a drag", () => {
    const gesture = { start, x: 500, y: 500, dragged: false };
    expect(moveAgentLauncher(gesture, 502, 503, viewport)).toEqual({ dragged: false, position: start });
    expect(moveAgentLauncher(gesture, 400, 450, viewport)).toEqual({ dragged: true, position: { right: 120, bottom: 70 } });
    expect(moveAgentLauncher({ ...gesture, dragged: true }, 500, 500, viewport)).toEqual({ dragged: true, position: start });
});

// Execute the production hook with a tiny hook scheduler; only React and browser
// side effects are substituted, not the pointer/click handlers being tested.
const build = await Bun.build({
    entrypoints: [fileURLToPath(new URL("../src/components/canvas/use-agent-launcher-position.ts", import.meta.url))],
    target: "browser",
    format: "cjs",
    plugins: [
        {
            name: "hook-scheduler",
            setup(builder) {
                builder.onResolve({ filter: /^react$/ }, () => ({ path: "react", namespace: "test" }));
                builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: "export const { useState, useRef, useLayoutEffect } = globalThis.hooks;", loader: "js" }));
            },
        },
    ],
});
expect(build.success).toBe(true);
const source = await build.outputs[0].text();

function harness(minRight = 0, { mobileHome = false, inCanvasEditor = true, initialViewport = viewport, preferences = [] } = {}) {
    const cells = [];
    let cursor = 0;
    let opens = 0;
    let needsRender = false;
    let effects = [];
    const stored = new Map(preferences.map(([key, value]) => [key, JSON.stringify(value)]));
    const listeners = new Map();
    const window = { innerWidth: initialViewport.width, innerHeight: initialViewport.height, addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: (name) => listeners.delete(name) };
    const module = { exports: {} };
    const hooks = {
        useState(initial) {
            const i = cursor++;
            if (!(i in cells)) cells[i] = typeof initial === "function" ? initial() : initial;
            return [
                cells[i],
                (next) => {
                    const value = typeof next === "function" ? next(cells[i]) : next;
                    if (!Object.is(cells[i], value)) needsRender = true;
                    cells[i] = value;
                },
            ];
        },
        useRef(initial) {
            const i = cursor++;
            return (cells[i] ||= { current: initial });
        },
        useLayoutEffect(fn, deps) {
            const i = cursor++;
            const previous = cells[i];
            if (previous && deps.every((value, index) => Object.is(value, previous.deps[index]))) return;
            cells[i] = { deps };
            effects.push(() => {
                previous?.cleanup?.();
                cells[i].cleanup = fn();
            });
        },
    };
    runInNewContext(source, { module, exports: module.exports, hooks, window, localStorage: { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) }, console });
    const render = () => {
        let result;
        do {
            cursor = 0;
            needsRender = false;
            const size = mobileHome ? 48 : 76;
            result = module.exports.useAgentLauncherPosition(() => opens++, size, size, inCanvasEditor, minRight, mobileHome);
            const pending = effects;
            effects = [];
            pending.forEach((effect) => effect());
        } while (needsRender);
        return result;
    };
    let current = render();
    let captured = null;
    const target = {
        setPointerCapture: (id) => {
            captured = id;
        },
        hasPointerCapture: (id) => captured === id,
        releasePointerCapture: () => {
            captured = null;
        },
    };
    return {
        fire(name, overrides = {}) {
            const event = { currentTarget: target, pointerId: 1, isPrimary: true, button: 0, clientX: 500, clientY: 500, detail: 1, preventDefault() {}, stopPropagation() {}, ...overrides };
            current.handlers[name](event);
            current = render();
        },
        resize(width, height) {
            window.innerWidth = width;
            window.innerHeight = height;
            listeners.get("resize")();
            current = render();
        },
        setMinRight(next) {
            minRight = next;
            current = render();
        },
        setPlacement(nextMobileHome, nextInCanvasEditor) {
            mobileHome = nextMobileHome;
            inCanvasEditor = nextInCanvasEditor;
            current = render();
        },
        get state() {
            return current;
        },
        get opens() {
            return opens;
        },
        get saved() {
            return [...stored.values()].map(JSON.parse);
        },
        get savedByKey() {
            return Object.fromEntries([...stored].map(([key, value]) => [key, JSON.parse(value)]));
        },
        get captured() {
            return captured;
        },
    };
}

test("production handlers preserve click and suppress drag-release activation", () => {
    const h = harness();
    h.fire("onPointerDown");
    h.fire("onPointerMove", { clientX: 502 });
    h.fire("onPointerUp", { clientX: 502 });
    h.fire("onClick");
    expect(h.opens).toBe(1);
    h.fire("onPointerDown");
    h.fire("onPointerMove", { clientX: 400, clientY: 450 });
    expect(h.state.dragging).toBe(true);
    h.fire("onPointerUp", { clientX: 400, clientY: 450 });
    h.fire("onClick");
    expect(h.opens).toBe(1);
    expect(h.state.position).toEqual({ right: 120, bottom: 70 });
    expect(h.saved).toEqual([{ right: 120, bottom: 70 }]);
    expect(h.captured).toBe(null);
    h.fire("onClick", { detail: 0 });
    expect(h.opens).toBe(2);
    h.fire("onPointerDown");
    h.fire("onPointerUp");
    h.fire("onClick");
    expect(h.opens).toBe(3);
});

for (const ending of ["onPointerCancel", "onLostPointerCapture"]) {
    test(`production handlers stop safely on ${ending} and ignore other pointers`, () => {
        const h = harness();
        h.fire("onPointerDown", { button: 2 });
        expect(h.captured).toBe(null);
        h.fire("onPointerDown", { pointerType: "touch" });
        h.fire("onPointerMove", { pointerId: 2, clientX: 100 });
        expect(h.state.position).toEqual(start);
        h.fire("onPointerMove", { clientX: 300 });
        h.fire(ending);
        h.fire("onPointerMove", { clientX: 100 });
        h.fire("onClick");
        expect(h.state.position).toEqual({ right: 220, bottom: 20 });
        expect(h.state.dragging).toBe(false);
        expect(h.captured).toBe(null);
        expect(h.opens).toBe(0);
    });
}

test("production handlers support keyboard movement and viewport resizing", () => {
    const h = harness();
    h.fire("onKeyDown", { key: "ArrowLeft" });
    h.fire("onKeyDown", { key: "ArrowUp", shiftKey: true });
    expect(h.state.position).toEqual({ right: 30, bottom: 60 });
    h.resize(100, 100);
    expect(h.state.position).toEqual({ right: 12, bottom: 12 });
    h.fire("onClick", { detail: 0 });
    expect(h.opens).toBe(1);
});

test("the scrollbar clearance moves only the shown position until the launcher is dragged", () => {
    const h = harness(44);
    expect(h.state.position).toEqual({ right: 44, bottom: 20 });
    h.fire("onPointerDown");
    h.fire("onPointerUp");
    h.fire("onClick");
    expect(h.opens).toBe(1);
    expect(h.saved).toEqual([]);
    h.setMinRight(0);
    expect(h.state.position).toEqual(start);
    h.setMinRight(44);
    h.fire("onPointerDown");
    h.fire("onPointerMove", { clientX: 480 });
    h.fire("onPointerUp", { clientX: 480 });
    expect(h.state.position).toEqual({ right: 64, bottom: 20 });
    expect(h.saved).toEqual([{ right: 64, bottom: 20 }]);
    h.resize(110, 300);
    expect(h.state.position).toEqual({ right: 17, bottom: 20 });
});

test("the phone home default stays at the top after repeated viewport resizing without saving a preference", () => {
    const h = harness(0, { mobileHome: true, inCanvasEditor: false, initialViewport: { width: 320, height: 568 } });
    for (const [index, [width, height, bottom]] of [[320, 568, 512], [390, 844, 788], [844, 390, 334], [390, 844, 788]].entries()) {
        if (index > 0) h.resize(width, height);
        expect(h.state.position).toEqual({ right: 14, bottom });
        expect(height - h.state.position.bottom - 48).toBe(8);
        expect(h.savedByKey).toEqual({});
    }
});

test("the phone home saved position is clamped temporarily during repeated viewport resizing", () => {
    const mobilePosition = { right: 14, bottom: 512 };
    const h = harness(0, { mobileHome: true, inCanvasEditor: false, initialViewport: { width: 320, height: 568 }, preferences: [[AGENT_LAUNCHER_MOBILE_HOME_POSITION_KEY, mobilePosition]] });
    for (const [index, [width, height, bottom]] of [[320, 568, 512], [390, 844, 512], [844, 390, 334], [390, 844, 512]].entries()) {
        if (index > 0) h.resize(width, height);
        expect(h.state.position).toEqual({ right: 14, bottom });
        expect(h.savedByKey).toEqual({ [AGENT_LAUNCHER_MOBILE_HOME_POSITION_KEY]: mobilePosition });
    }
});

test("phone home movement uses its own preference and restores other route and desktop positions", () => {
    const desktopPosition = { right: 240, bottom: 180 };
    const h = harness(0, { mobileHome: true, inCanvasEditor: false, initialViewport: { width: 390, height: 844 }, preferences: [[AGENT_LAUNCHER_POSITION_KEY, desktopPosition]] });
    expect(h.state.position).toEqual({ right: 14, bottom: 788 });
    expect(h.savedByKey).toEqual({ [AGENT_LAUNCHER_POSITION_KEY]: desktopPosition });
    h.fire("onClick", { detail: 0 });
    expect(h.opens).toBe(1);
    h.fire("onPointerDown", { pointerType: "touch" });
    h.fire("onPointerMove", { clientX: 480, clientY: 560 });
    h.fire("onPointerUp", { clientX: 480, clientY: 560 });
    h.fire("onClick");
    expect(h.opens).toBe(1);
    h.fire("onKeyDown", { key: "ArrowLeft" });
    const mobilePosition = { right: 44, bottom: 728 };
    expect(h.state.position).toEqual(mobilePosition);
    expect(h.savedByKey).toEqual({ [AGENT_LAUNCHER_POSITION_KEY]: desktopPosition, [AGENT_LAUNCHER_MOBILE_HOME_POSITION_KEY]: mobilePosition });

    h.setPlacement(false, false);
    expect(h.state.position).toEqual(desktopPosition);
    h.fire("onKeyDown", { key: "ArrowUp" });
    h.setPlacement(false, true);
    h.resize(1280, 800);
    expect(h.state.position).toEqual({ right: 240, bottom: 190 });
    h.resize(390, 844);
    h.setPlacement(true, false);
    expect(h.state.position).toEqual(mobilePosition);
    expect(h.savedByKey).toEqual({ [AGENT_LAUNCHER_POSITION_KEY]: { right: 240, bottom: 190 }, [AGENT_LAUNCHER_MOBILE_HOME_POSITION_KEY]: mobilePosition });
    h.resize(100, 100);
    expect(h.state.position).toEqual({ right: 44, bottom: 44 });
    h.resize(390, 844);
    expect(h.state.position).toEqual(mobilePosition);
});
