import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("跨源展示失败时通过鉴权 Blob 显示，并在卸载时回收 URL", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/cached-resource-image-fallback.harness.tsx"], {
        cwd: resolve(import.meta.dir, ".."),
        timeout: 30000,
    });
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    expect(result.exitCode, output).toBe(0);
    expect(output).toContain("1 pass");
    expect(output).toContain("0 fail");
}, 35000);
