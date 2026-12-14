import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

test("电商主入口和工作台根路径保留项目、素材及导航参数", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/meiye-commerce-entry.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 60_000 });
    expect(result.exitCode, new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr)).toBe(0);
}, 65_000);

test("电商首页与工作台分别按需加载，深链先交给入口判断", () => {
    const router = readFileSync(new URL("../src/router.tsx", import.meta.url), "utf8");
    const modules = readFileSync(new URL("../src/lib/workspace-route-modules.ts", import.meta.url), "utf8");
    expect(router).toMatch(/path: "\/ecommerce",\s+element: \(\s+<RequireAuth>\s+<MeiyeCommerceEntry home=\{deferred\(<MeiyeCommerceHome \/>\)\} \/>/);
    expect(router).toContain("const MeiyeCommerceHome = workspaceRoutePages.ecommerceHome;");
    expect(router).toContain("const MeiyeCommerceStudio = workspaceRoutePages.ecommerce;");
    expect(router).not.toContain("<EcommercePage />");
    expect(modules).toContain('ecommerceHome: preloadableLazy(() => import("@/pages/meiye-commerce/studio-home"))');
    expect(modules).toContain('ecommerce: preloadableLazy(() => import("@/pages/meiye-commerce/studio"))');
});
