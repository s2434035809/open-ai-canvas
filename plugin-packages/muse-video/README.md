# Muse Video

Muse Video 文生视频与图生视频协议插件，上游模型 ID 为 `muse-video`。

| 操作 | 请求 |
| --- | --- |
| 创建 | `POST /v1/videos` |
| 查询 | `GET /v1/videos/{id}` |

默认 Base URL 为 `https://api.meta.ai`，使用 Bearer API Key 鉴权。创建返回任务 ID 后由宿主轮询查询接口，结果 URL 标记为临时媒体并立即持久化。

完整字段映射、轮询与响应映射见 [docs/interface.md](docs/interface.md)。
