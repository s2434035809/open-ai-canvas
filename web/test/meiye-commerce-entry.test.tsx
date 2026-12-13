import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

test("电商主入口和工作台根路径保留项目、素材及导航参数", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/meiye-commerce-entry.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 60_000 });
    expect(result.exitCode, new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr)).toBe(0);
}, 65_000);

test("Studio 电商主入口与导航预取使用替换后的工作台", () => {
    const router = readFileSync(new URL("../src/router.tsx", import.meta.url), "utf8");
    const modules = readFileSync(new URL("../src/lib/workspace-route-modules.ts", import.meta.url), "utf8");
    expect(router).toContain('path: "/ecommerce", element: <RequireAuth><MeiyeCommerceEntry /></RequireAuth>');
    expect(router).toContain("const MeiyeCommerceStudio = workspaceRoutePages.ecommerce;");
    expect(router).not.toContain("<EcommercePage />");
    expect(modules).toContain('ecommerce: preloadableLazy(() => import("@/pages/meiye-commerce/studio"))');
});
