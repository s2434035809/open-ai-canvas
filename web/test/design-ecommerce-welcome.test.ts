import { expect, test } from "bun:test";
import { shouldShowEcommerceWelcome } from "../src/pages/design/modules/ecommerce/ecommerce-welcome";

const root = "/plugins/design/ecommerce";

test("只在 Studio 电商板块的无参数根入口显示欢迎对话框", () => {
    expect(shouldShowEcommerceWelcome({ pathname: root, search: "", hash: "" })).toBe(true);
    expect(shouldShowEcommerceWelcome({ pathname: `${root}/product/product-set`, categorySlug: "product", toolSlug: "product-set", search: "", hash: "" })).toBe(false);
    expect(shouldShowEcommerceWelcome({ pathname: root, search: "?project=project-a", hash: "" })).toBe(false);
    expect(shouldShowEcommerceWelcome({ pathname: root, search: "", hash: "#results" })).toBe(false);
    expect(shouldShowEcommerceWelcome({ pathname: "/ecommerce/workbench", search: "", hash: "" })).toBe(false);
});
