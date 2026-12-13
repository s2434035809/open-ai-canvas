import { describe, expect, test } from "bun:test";

import { WORKSPACE_MODE_HOME, workspaceModeFromPath, workspaceModeMenuPosition } from "../src/components/mode/workspace-mode";
import { workspaceModeOptions } from "../src/components/mode/workspace-mode-switcher";

describe("工作模式路由识别", () => {
    test.each([
        ["/", "create"],
        ["/create", "create"],
        ["/toolbox/image", "create"],
        ["/ecommerce", "ecommerce"],
        ["/ecommerce/workbench/agent", "ecommerce"],
        ["/ecommerce/workbench/canvas/project-1", "ecommerce"],
        ["/projects", "drama"],
        ["/projects/project-1/episode-1", "drama"],
        ["/plugins/design", "create"],
        ["/plugins/design/tv/drama", "create"],
        ["/ecommerce-old", "create"],
    ] as const)("%s -> %s", (pathname, expected) => {
        expect(workspaceModeFromPath(pathname)).toBe(expected);
    });

    test("三个模式分别回到各自的首页路由", () => {
        expect(WORKSPACE_MODE_HOME).toEqual({
            create: "/",
            ecommerce: "/ecommerce",
            drama: "/projects",
        });
    });
});

describe("工作模式开关", () => {
    test("所有模式都保留在菜单中，只有受功能开放控制的模式会禁用", () => {
        const options = workspaceModeOptions({ ecommerceEnabled: false, shortDramaEnabled: true });

        expect(options.map(({ id }) => id)).toEqual(["create", "ecommerce", "drama"]);
        expect(options.map(({ id, disabled }) => [id, disabled])).toEqual([
            ["create", false],
            ["ecommerce", true],
            ["drama", false],
        ]);
    });

    test("开放电商并关闭短剧时，电商可用且短剧不可选", () => {
        const options = workspaceModeOptions({ ecommerceEnabled: true, shortDramaEnabled: false });

        expect(options.find(({ id }) => id === "ecommerce")?.disabled).toBe(false);
        expect(options.find(({ id }) => id === "drama")?.disabled).toBe(true);
    });
});

describe("工作模式菜单定位", () => {
    test("折叠侧栏的菜单在视口边缘内定位", () => {
        const position = workspaceModeMenuPosition({ left: 0, right: 56, top: 800, bottom: 844 }, { width: 268, height: 190 }, { width: 390, height: 844 }, true);

        expect(position).toEqual({ left: 66, top: 642 });
    });

    test("展开侧栏的菜单贴近底部时翻到触发器上方", () => {
        const position = workspaceModeMenuPosition({ left: 240, right: 280, top: 700, bottom: 744 }, { width: 268, height: 240 }, { width: 320, height: 800 }, false);

        expect(position).toEqual({ left: 40, top: 452 });
    });
});
