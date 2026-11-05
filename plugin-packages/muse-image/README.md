# Muse Image

Muse Image 文生图与图像编辑协议插件，上游模型 ID 为 `muse-image`，创建请求固定走 `POST /v1/images/generations`。

默认 Base URL 为 `https://api.meta.ai`，使用 Bearer API Key 鉴权。参考图按数组顺序映射为 `images[].image_url`，支持在同一个端点内完成图像编辑；请求体字段形状与响应结构属于按 OpenAI 兼容线协议推断的部分。

完整字段映射、图片参数与响应映射见 [docs/interface.md](docs/interface.md)。
