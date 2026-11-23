import { readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";

// The reviewed scene matrix is the source of truth. Preserve repeated names:
// each occurrence represents a distinct entry in its category.
const source = new URL("../../../../../../docs/design-studio-mona-spec/data/ecommerce-20-categories-catalog.json", import.meta.url);
const destination = new URL("./catalog.generated.json", import.meta.url);
const catalog = JSON.parse(await readFile(source, "utf8"));
if (Object.keys(catalog).length !== 20 || Object.values(catalog).reduce((sum, tools) => sum + tools.length, 0) !== 211) throw new Error("电商源目录必须完整保留 20 类、211 项（206 场景及 5 个学习入口）");
const temporary = new URL("./catalog.generated.json.tmp", import.meta.url);
const filepath = fileURLToPath(destination);
const formatted = await format(JSON.stringify(catalog), { ...(await resolveConfig(filepath)), filepath });
await writeFile(temporary, formatted);
await rename(temporary, destination);
