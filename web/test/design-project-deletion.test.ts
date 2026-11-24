import { describe, expect, it, vi } from "vitest";
import { designProjectModuleLabel, designProjectRoute, designProjectTabForSubModule } from "../src/pages/design/shell/mona-global-views";
import { emitDesignDocumentsChanged, onDesignDocumentsChanged } from "../src/pages/design/shared/design-events";

describe("design project helpers", () => {
    it("labels modules", () => {
        expect(designProjectModuleLabel("chat")).toBe("AI 对话");
        expect(designProjectModuleLabel("tv-clip")).toBe("智能剪辑");
        expect(designProjectModuleLabel("suite-workflow")).toBe("工作流");
        expect(designProjectModuleLabel("unknown")).toBe("创意画板");
    });

    it("maps modules to tabs", () => {
        expect(designProjectTabForSubModule("tv-remix")).toBe("短剧影视");
        expect(designProjectTabForSubModule("drama")).toBe("短剧影视");
        expect(designProjectTabForSubModule("suite-color")).toBe("创意套件");
        expect(designProjectTabForSubModule("layers")).toBe("图片分层");
        expect(designProjectTabForSubModule("x")).toBe("创意画板");
    });

    it("builds routes", () => {
        expect(designProjectRoute("art", "a1")).toEqual({ pathname: "/plugins/design/art/a1" });
        expect(designProjectRoute("chat", "c1")).toEqual({ pathname: "/plugins/design/chat/c1" });
        expect(designProjectRoute("enhance", "e1")).toEqual({ pathname: "/plugins/design/enhance", state: { enhanceHistoryId: "e1" } });
        expect(designProjectRoute("audio", "a b")).toEqual({ pathname: "/plugins/design/audio/studio?project=a%20b" });
        expect(designProjectRoute("suite-workflow", "w1")).toEqual({ pathname: "/plugins/design/suite/workflow", state: { workflowProjectId: "w1" } });
        expect(designProjectRoute("other", "o1")).toEqual({ pathname: "/plugins/design/art/o1" });
    });

    it("notifies document change subscribers", () => {
        const listener = vi.fn();
        const off = onDesignDocumentsChanged(listener);
        emitDesignDocumentsChanged();
        expect(listener).toHaveBeenCalledTimes(1);
        off();
        emitDesignDocumentsChanged();
        expect(listener).toHaveBeenCalledTimes(1);
    });
});
