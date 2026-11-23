import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("应用插件守卫隔离账号、拒绝失效状态并在提交前复查", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/application-plugin-guard.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 30000 });
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    expect(result.exitCode, output).toBe(0);
    expect(output).toContain("4 pass");
    expect(output).toContain("0 fail");
}, 35000);
