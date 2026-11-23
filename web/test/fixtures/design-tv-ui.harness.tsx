import { afterEach, expect, test } from "bun:test";
import { Window } from "happy-dom";

const dom = new Window({ url: "http://localhost:13000/plugins/design/tv/drama" });
for (const key of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "localStorage", "sessionStorage", "getComputedStyle"] as const) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === "window" ? dom : dom[key] });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, writable: true, value: true });
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { TvSteps } = await import("../../src/pages/design/modules/tv/tv-ui");
const { DRAMA_STEPS, REMIX_STEPS } = await import("../../src/pages/design/modules/tv/tv-model");
let root: ReturnType<typeof createRoot> | undefined;

afterEach(async () => {
    if (root) await act(async () => root?.unmount());
    root = undefined;
    dom.document.body.innerHTML = "";
});

test("短剧只渲染五张带图标的步骤卡，完成状态在卡片内且可切换", async () => {
    const host = dom.document.createElement("div");
    dom.document.body.append(host);
    root = createRoot(host as unknown as HTMLElement);
    let selected = -1;
    await act(async () => root?.render(<TvSteps steps={DRAMA_STEPS} current={1} completed={[true, false, true, false, false]} onChange={(step) => (selected = step)} />));
    const buttons = host.querySelectorAll("button");
    expect(buttons).toHaveLength(5);
    expect(host.querySelectorAll("nav")).toHaveLength(1);
    expect(host.querySelectorAll(".tv-step-check")).toHaveLength(2);
    expect(host.querySelectorAll(".tv-step-completion")).toHaveLength(0);
    expect(buttons[0].getAttribute("aria-label")).toBe("剧本，已完成");
    expect(buttons[1].getAttribute("aria-current")).toBe("step");
    expect([...buttons].every((button) => button.querySelector(".tv-step-icon > svg"))).toBe(true);
    await act(async () => buttons[3].click());
    expect(selected).toBe(3);
});

test("视频复刻继续支持不传完成状态的四步数字导航", async () => {
    const host = dom.document.createElement("div");
    dom.document.body.append(host);
    root = createRoot(host as unknown as HTMLElement);
    await act(async () => root?.render(<TvSteps steps={REMIX_STEPS} current={0} onChange={() => undefined} />));
    expect(host.querySelectorAll("button")).toHaveLength(4);
    expect(host.querySelector(".tv-step-icon")?.textContent).toBe("1");
    expect(host.querySelectorAll(".tv-step-check")).toHaveLength(0);
});
