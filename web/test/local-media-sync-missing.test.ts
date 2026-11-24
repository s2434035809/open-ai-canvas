import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("本机媒体不可用时的同步行为", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/local-media-sync-missing.harness.ts"], {
        cwd: resolve(import.meta.dir, ".."),
        timeout: 30000,
    });
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    expect(result.exitCode, output).toBe(0);
    expect(output).toContain("3 pass");
    expect(output).toContain("0 fail");
}, 35000);
