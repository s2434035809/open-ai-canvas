import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("长音频工作台真实组件保留草稿、首次保存与未保存拦截", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/design-audio-studio.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 30000 });
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    expect(result.exitCode, output).toBe(0);
    expect(output).toContain("5 pass");
    expect(output).toContain("0 fail");
}, 35000);
