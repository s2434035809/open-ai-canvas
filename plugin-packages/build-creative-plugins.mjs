import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = dirname(packageRoot);
const version = "0.2.0";

export const creativeApplications = Object.freeze([
  {
    id: "design-studio",
    name: "设计工作台",
    description: "一站式 AI 创作工作台，集成创意画板、AI 对话、音频工坊、电商视觉、高清增强、短剧影视、创意套件与图片分层。",
  },
]);

const retiredPackageFiles = [
  "creative-art.yingce-plugin",
  "creative-chat.yingce-plugin",
  "creative-audio.yingce-plugin",
  "creative-commerce.yingce-plugin",
  "creative-upscale.yingce-plugin",
  "creative-tv.yingce-plugin",
  "creative-layers.yingce-plugin",
];

export function applicationManifest(application) {
  return {
    apiVersion: "yingce.plugin/v1",
    id: application.id,
    name: application.name,
    version,
    author: "影策团队",
    description: application.description,
    enabled: true,
    installable: true,
    application: { entry: application.id },
    surfaces: ["fullscreen"],
    runtime: { web: "declarative" },
    configuration: {},
    contributes: {},
  };
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// A fixed-date, stored ZIP keeps these manifest-only packages reproducible
// without a platform-specific archiver or executable payload.
function manifestArchive(manifest) {
  const name = Buffer.from("manifest.json");
  const data = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  const checksum = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(0x0021, 12);
  local.writeUInt32LE(checksum, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(0x0021, 14);
  central.writeUInt32LE(checksum, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}

function isWithin(path, parent) {
  const suffix = relative(parent, path);
  return suffix === "" || (!isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`));
}

async function writeIfChanged(path, value) {
  const next = Buffer.isBuffer(value) ? value : Buffer.from(value);
  try {
    if ((await readFile(path)).equals(next)) return;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const temporaryPath = `${path}.${process.pid}.tmp`;
  await writeFile(temporaryPath, next);
  await rename(temporaryPath, path);
}

function packageReadme(packages) {
  return [
    "# 设计工作台安装包",
    "",
    "`design-studio.yingce-plugin` 是仅含 `manifest.json` 的 ZIP，由 `node plugin-packages/build-creative-plugins.mjs` 生成。安装需要支持 `design-studio` 应用入口的影策版本。",
    "",
    "## 安装与启停",
    "",
    "1. 管理员在 `/admin/plugins` 通过「上传安装包」安装 `design-studio.yingce-plugin`。",
    "2. 初次安装后平台默认开放，用户在 `/plugins` 手动启用「设计工作台」，然后从 `/plugins/design` 打开。八个子模块共享设计工作台的启停状态。",
    "3. 重复安装或升级时沿用已有开关。管理员卸载会移除上传包并清理设计工作台的启停记录。重新安装后用户须再次手动开启。",
    "",
    "## 文件",
    "",
    "| 应用 | 安装包 | 版本 |",
    "| --- | --- | --- |",
    ...packages.map((item) => `| ${item.name} | ${item.file} | ${item.version} |`),
    "",
    "`catalog.json` 记录应用入口、字节数和 SHA256。在本目录运行 `shasum -a 256 -c SHA256SUMS` 核对安装包的完整性。",
    "",
    "## 重建与测试",
    "",
    "在仓库根目录执行以下命令。",
    "",
    "```sh",
    "node plugin-packages/build-creative-plugins.mjs",
    "node --test plugin-packages/build-creative-plugins.test.mjs",
    "```",
    "",
    "输出默认位于 `dist/creative-plugins`。可用 `--output <目录>` 指定其他目录。`plugin-packages` 及其子目录由宿主自动扫描，打包脚本拒绝将安装包输出到这些位置。重建会清除输出目录里已退役的七个独立创作应用包。",
    "",
    "子模块路由和功能边界见仓库文档 `docs/content/docs/plugins/creative-applications.mdx`。",
    "",
  ].join("\n");
}

export async function buildCreativePluginPackages(output = join(repositoryRoot, "dist", "creative-plugins")) {
  const outputDirectory = resolve(output);
  if (isWithin(outputDirectory, packageRoot)) {
    throw new Error("创作应用包不能输出到 plugin-packages 自动注册目录内，请使用 dist/creative-plugins。");
  }
  await mkdir(outputDirectory, { recursive: true });
  const packages = [];
  for (const application of creativeApplications) {
    const archive = manifestArchive(applicationManifest(application));
    const file = `${application.id}.yingce-plugin`;
    await writeIfChanged(join(outputDirectory, file), archive);
    packages.push({
      id: application.id,
      name: application.name,
      version,
      applicationEntry: application.id,
      file,
      bytes: archive.length,
      sha256: createHash("sha256").update(archive).digest("hex"),
    });
  }
  await writeIfChanged(join(outputDirectory, "catalog.json"), `${JSON.stringify({ format: "yingce.creative-applications/packages-v1", packages }, null, 2)}\n`);
  await writeIfChanged(join(outputDirectory, "SHA256SUMS"), `${packages.map((item) => `${item.sha256}  ${item.file}`).join("\n")}\n`);
  await writeIfChanged(join(outputDirectory, "README.md"), packageReadme(packages));
  await Promise.all(retiredPackageFiles.map((file) => rm(join(outputDirectory, file), { force: true })));
  return { outputDirectory, packages };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log("Usage: node plugin-packages/build-creative-plugins.mjs [--output <directory>]");
    return;
  }
  if (args.length !== 0 && !(args.length === 2 && args[0] === "--output" && args[1] && !args[1].startsWith("--"))) {
    throw new Error("Usage: node plugin-packages/build-creative-plugins.mjs [--output <directory>]");
  }
  const result = await buildCreativePluginPackages(args[1]);
  console.log(`generated design-studio package in ${result.outputDirectory}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
