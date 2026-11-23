import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("真实 TV 容器在首次保存和工程切换时正确管理编辑器生命周期", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/design-tv-lifecycle.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 30000 });
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    expect(result.exitCode, output).toBe(0);
    expect(output).toContain("10 pass");
    expect(output).toContain("0 fail");
}, 35000);
