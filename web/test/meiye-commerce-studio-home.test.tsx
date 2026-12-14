import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("电商 Studio 首页分支、商品图、流式会话与策划交接", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/meiye-commerce-studio-home.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 60_000 });
    expect(result.exitCode, new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr)).toBe(0);
}, 65_000);
