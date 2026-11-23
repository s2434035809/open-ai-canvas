import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("Craft真实保存hook覆盖自动保存、切工程和SPA离开", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/craft-project.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 30000 });
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    expect(result.exitCode, output).toBe(0);
    expect(output).toContain("8 pass");
    expect(output).toContain("0 fail");
}, 35000);
