# Muse Spark

Muse Spark 文本与代码对话协议插件，按截图确认的两个上游接口提供两个 Provider：

| Provider | 能力 | 端点 |
| --- | --- | --- |
| `muse-spark-chat` | text | `POST /v1/chat/completions` |
| `muse-spark-responses` | text | `POST /v1/responses` |

默认 Base URL 为 `https://api.meta.ai`，使用 Bearer API Key 鉴权。两个 Provider 都支持 Agent 工具调用，并声明了 `canvas`、`creation`、`agent` 等使用面。

完整字段映射、请求模板与响应映射见 [docs/interface.md](docs/interface.md)。
