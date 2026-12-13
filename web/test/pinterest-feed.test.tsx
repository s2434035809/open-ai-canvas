import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("Pinterest 查询、源刷新和真实 Drawer 重挂载通过回归，空连接不误报成功，图片工具栏可预览", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/pinterest-feed.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 60_000 });
    expect(result.exitCode, new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr)).toBe(0);
}, 65_000);
