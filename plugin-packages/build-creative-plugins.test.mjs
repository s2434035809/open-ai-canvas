import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildCreativePluginPackages } from "./build-creative-plugins.mjs";

const packageRoot = dirname(fileURLToPath(import.meta.url));
const retiredIDs = ["creative-art", "creative-chat", "creative-audio", "creative-commerce", "creative-upscale", "creative-tv", "creative-layers"];

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "yingce-creative-plugins-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test("builds only the design-studio manifest ZIP with a matching catalog and checksum", async (t) => {
  const directory = await fixture(t);
  const result = await buildCreativePluginPackages(directory);
  assert.deepEqual((await readdir(directory)).sort(), ["README.md", "SHA256SUMS", "catalog.json", "design-studio.yingce-plugin"]);

  const file = "design-studio.yingce-plugin";
  const path = join(directory, file);
  const archive = await readFile(path);
  const sha256 = createHash("sha256").update(archive).digest("hex");
  assert.deepEqual(result.packages, [{
    id: "design-studio",
    name: "设计工作台",
    version: "0.2.0",
    applicationEntry: "design-studio",
    file,
    bytes: archive.length,
    sha256,
  }]);
  const catalog = JSON.parse(await readFile(join(directory, "catalog.json"), "utf8"));
  assert.deepEqual(catalog, { format: "yingce.creative-applications/packages-v1", packages: result.packages });
  assert.equal(await readFile(join(directory, "SHA256SUMS"), "utf8"), `${sha256}  ${file}\n`);

  assert.equal(execFileSync("unzip", ["-Z1", path], { encoding: "utf8" }).trim(), "manifest.json");
  execFileSync("unzip", ["-t", path], { stdio: "pipe" });
  const { description, ...manifestContract } = JSON.parse(execFileSync("unzip", ["-p", path, "manifest.json"], { encoding: "utf8" }));
  assert.match(description, /创意画板.+图片分层/);
  assert.deepEqual(manifestContract, {
    apiVersion: "yingce.plugin/v1",
    id: "design-studio",
    name: "设计工作台",
    version: "0.2.0",
    author: "影策团队",
    enabled: true,
    installable: true,
    application: { entry: "design-studio" },
    surfaces: ["fullscreen"],
    runtime: { web: "declarative" },
    configuration: {},
    contributes: {},
  });
});

test("rebuilding removes the seven retired archives and keeps unrelated files", async (t) => {
  const directory = await fixture(t);
  const legacyFiles = retiredIDs.map((id) => `${id}.yingce-plugin`);
  await Promise.all(legacyFiles.map((file) => writeFile(join(directory, file), file)));
  const unrelatedFile = "creative-experimental.yingce-plugin";
  await writeFile(join(directory, unrelatedFile), "other package\n");

  await buildCreativePluginPackages(directory);

  assert.deepEqual((await readdir(directory)).filter((file) => file.endsWith(".yingce-plugin")).sort(), [unrelatedFile, "design-studio.yingce-plugin"]);
  assert.equal(await readFile(join(directory, unrelatedFile), "utf8"), "other package\n");
});

test("generation is byte-reproducible and does not rewrite unchanged or unrelated files", async (t) => {
  const first = await fixture(t);
  const second = await fixture(t);
  await buildCreativePluginPackages(first);
  await writeFile(join(first, "keep.txt"), "unrelated\n");
  const paths = (await readdir(first)).filter((name) => name !== "keep.txt");
  const before = new Map(await Promise.all(paths.map(async (name) => [name, (await stat(join(first, name))).mtimeMs])));
  await buildCreativePluginPackages(first);
  await buildCreativePluginPackages(second);
  assert.equal(await readFile(join(first, "keep.txt"), "utf8"), "unrelated\n");
  for (const name of paths) {
    assert.deepEqual(await readFile(join(first, name)), await readFile(join(second, name)), name);
    assert.equal((await stat(join(first, name))).mtimeMs, before.get(name), `unchanged ${name}`);
  }
});

test("rejects output into the host automatic package registration tree", async () => {
  await assert.rejects(buildCreativePluginPackages(packageRoot), /不能输出到 plugin-packages/);
  await assert.rejects(buildCreativePluginPackages(join(packageRoot, "creative-packages")), /不能输出到 plugin-packages/);
});

test("CLI uses the dedicated output directory and rejects unsupported arguments", async (t) => {
  const directory = await fixture(t);
  const script = join(packageRoot, "build-creative-plugins.mjs");
  assert.match(execFileSync(process.execPath, [script, "--output", directory], { encoding: "utf8" }), /generated design-studio package/);
  for (const args of [["--all"], ["--output"], ["--output", directory, "extra"]]) {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Usage:/);
  }
});
