import { useNavigate } from "react-router";
import { Button } from "antd";
import type { ReactNode } from "react";
import { MEIYE_COMMERCE_ROOT_PATH as ROOT } from "@/lib/meiye-commerce-routes";

export default function DanceEntry({ kindSwitch, hidden }: { kindSwitch?: ReactNode; hidden?: boolean }) {
    const navigate = useNavigate();
    if (hidden) return null;
    return (
        <section className="flex min-h-64 flex-col items-center justify-center gap-4 p-8">
            {kindSwitch}
            <h2 className="text-lg font-semibold">跳舞复刻</h2>
            <p className="text-sm text-muted-foreground">前往商品视频工作台，添加角色全身图与参考舞蹈视频，再选择支持这些参考素材的模型。可用参考类型以模型实际能力为准。</p>
            <Button type="primary" onClick={() => navigate(`${ROOT}/image?media=video`)}>
                打开视频工作台
            </Button>
        </section>
    );
}
