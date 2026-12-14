import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("电商 Studio 内容库支持项目续编、作品预览、灵感回填与键盘导航", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/meiye-commerce-studio-library.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 60_000 });
    expect(result.exitCode, new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr)).toBe(0);
}, 65_000);
