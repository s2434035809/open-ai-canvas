import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("电商真实作品页传图后进入生图页，满额或重复素材不跳转、不误报成功", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/meiye-shop-image-handoff.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 60_000 });
    expect(result.exitCode, new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr)).toBe(0);
}, 65_000);
