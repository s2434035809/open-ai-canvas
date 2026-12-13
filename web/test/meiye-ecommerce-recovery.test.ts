import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("电商替换入口只读承接旧草稿并保持真实版本优先", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/meiye-ecommerce-recovery.harness.ts"], { cwd: resolve(import.meta.dir, ".."), timeout: 60_000 });
    expect(result.exitCode, new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr)).toBe(0);
}, 65_000);
