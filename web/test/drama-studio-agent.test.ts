import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("短剧首页发送到项目 Agent，并保留人工创建入口", () => {
    const run = Bun.spawnSync([process.execPath, "test", "./test/fixtures/drama-studio-agent.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 45_000 });
    const output = new TextDecoder().decode(run.stdout) + new TextDecoder().decode(run.stderr);
    expect(run.exitCode, output).toBe(0);
    expect(output).toContain("0 fail");
}, 50_000);
