# ElevenLabs Speech to Speech 接口字段

## 协议身份

- 插件 ID：`elevenlabs-sts`。
- Provider ID：`elevenlabs-sts`。
- 能力：`audio`。
- 默认 Base URL：`https://api.elevenlabs.io`。
- 鉴权驱动：`header`。
- 创建：`POST /v1/speech-to-speech/{{request.extra.audioVoice}}`。
- 生命周期：同步响应。

## 配置字段

| 字段 | 类型 | 必填 | 含义 |
| --- | --- | --- | --- |
| `apiKey` | secret | 是 | API Key |

## 统一字段映射

| 统一字段 | 类型 | 必填 | 上游映射 | 说明 |
| --- | --- | --- | --- | --- |
| `model` | string | 是 | `model_id` | Speech to Speech 模型 ID。 |
| `prompt` | string | 否 | `unused` | 可选文本提示；ElevenLabs STS 主要使用参考音频与声音设置。 |
| `audios` | media[] | 是 | `multipart audio` | 用于转换音色的参考音频；首个按顺序连接的文件作为音频输入。 |
| `providerOptions` | object | 否 | `provider-specific fields` | 插件命名空间内的厂商扩展字段。 |

## 上游请求模板逐字段清单

下表由插件请求模板生成，覆盖 body、query、headers 和 multipart 文件声明中的每个字段。

| 上游位置 | 值或转换表达式 |
| --- | --- |
| `create.method` | `"POST"` |
| `create.path` | `"/v1/speech-to-speech/{{request.extra.audioVoice}}"` |
| `create.contentType` | `"multipart/form-data"` |
| `create.body.model_id` | `{"$ref":"request.model"}` |
| `create.body.voice_settings` | `{"$omitEmpty":{"$ref":"request.providerOptions.elevenlabs-sts.voice_settings"}}` |
| `create.body.remove_background_noise` | `{"$omitEmpty":{"$ref":"request.providerOptions.elevenlabs-sts.remove_background_noise"}}` |
| `create.query.output_format` | `{"$coalesce":[{"$ref":"request.providerOptions.elevenlabs-sts.output_format"},"mp3_44100_128"]}` |
| `create.files[0].name` | `"audio"` |
| `create.files[0].source` | `{"$first":{"$sortByOrder":{"$ref":"request.audios"}}}` |
| `create.files[0].filename` | `"source-audio"` |

## Provider 扩展键

- `providerOptions.elevenlabs-sts.output_format`
- `providerOptions.elevenlabs-sts.remove_background_noise`
- `providerOptions.elevenlabs-sts.voice_settings`

动态模型或工作流允许使用文档声明的完整 `parameters/input/extra_body` 对象；该对象是协议本身的开放 schema，不会被宿主裁剪。

## 响应映射逐字段清单

| 映射位置 | 上游路径或转换表达式 |
| --- | --- |
| `response.binaryPayload` | `true` |
| `response.resultKind` | `"audio"` |
| `response.status` | `"succeeded"` |

## 响应与错误

插件把上游 task/status/text/media/usage 映射为统一结果。临时媒体 URL 标记为 ephemeral，由宿主立即下载持久化。HTTP 错误、业务 code 和 error object 保持失败语义，不包装成成功。

## 兼容边界

同步 /v1/speech-to-speech/{voice_id} 接收一段参考音频并返回转换音色后的原始音频流。voice_id 使用影策音色字段；API Key 通过 xi-api-key 请求头发送。

<!-- YINGCE_MANIFEST_CONTRACT_START -->
## Manifest 完整接口定义

以下 JSON 与插件包内实际 `manifest.json` 逐字段一致，覆盖插件身份、权限、配置、鉴权、参数、校验、创建、Agent、查询、取消、结果下载、响应和 Agent 响应映射。`documentation` 字段的值就是当前完整文档；为避免文档在自身内部无限递归，JSON 中仅用等义占位文本表示正文。

```json
{
  "apiVersion": "yingce.plugin/v2",
  "id": "elevenlabs-sts",
  "name": "ElevenLabs Speech to Speech",
  "version": "1.0.0",
  "author": "ElevenLabs / 影策",
  "description": "ElevenLabs Speech to Speech 独立请求协议插件。",
  "documentation": "<当前插件的完整 documentation，由 README.md 与 docs/interface.md 拼接而成；为避免 JSON 递归，此处不重复展开正文。>",
  "permissions": [
    "generation.run",
    "media.read"
  ],
  "configuration": {
    "fields": [
      {
        "name": "apiKey",
        "type": "secret",
        "label": "API Key",
        "required": true
      }
    ]
  },
  "contributes": {
    "providers": [
      {
        "id": "elevenlabs-sts",
        "label": "ElevenLabs Speech to Speech",
        "capabilities": [
          "audio"
        ],
        "scopes": [
          "admin.system-channel",
          "user.custom-channel",
          "canvas",
          "creation",
          "agent"
        ],
        "baseUrl": "https://api.elevenlabs.io",
        "requiresPublicMediaUrls": false,
        "auth": {
          "type": "header",
          "field": "apiKey",
          "header": "xi-api-key"
        },
        "parameters": [
          {
            "name": "model",
            "type": "string",
            "required": true,
            "mapping": "model_id",
            "description": "Speech to Speech 模型 ID。"
          },
          {
            "name": "prompt",
            "type": "string",
            "required": false,
            "mapping": "unused",
            "description": "可选文本提示；ElevenLabs STS 主要使用参考音频与声音设置。"
          },
          {
            "name": "audios",
            "type": "media[]",
            "required": true,
            "mapping": "multipart audio",
            "description": "用于转换音色的参考音频；首个按顺序连接的文件作为音频输入。"
          },
          {
            "name": "providerOptions",
            "type": "object",
            "required": false,
            "mapping": "provider-specific fields",
            "description": "插件命名空间内的厂商扩展字段。"
          }
        ],
        "validations": [
          {
            "assert": {
              "$gte": [
                {
                  "$len": {
                    "$ref": "request.audios"
                  }
                },
                1
              ]
            },
            "message": "ElevenLabs Speech to Speech 需要连接 1 段参考音频"
          }
        ],
        "create": {
          "method": "POST",
          "path": "/v1/speech-to-speech/{{request.extra.audioVoice}}",
          "contentType": "multipart/form-data",
          "query": {
            "output_format": {
              "$coalesce": [
                {
                  "$ref": "request.providerOptions.elevenlabs-sts.output_format"
                },
                "mp3_44100_128"
              ]
            }
          },
          "body": {
            "model_id": {
              "$ref": "request.model"
            },
            "voice_settings": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.elevenlabs-sts.voice_settings"
              }
            },
            "remove_background_noise": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.elevenlabs-sts.remove_background_noise"
              }
            }
          },
          "files": [
            {
              "name": "audio",
              "source": {
                "$first": {
                  "$sortByOrder": {
                    "$ref": "request.audios"
                  }
                }
              },
              "filename": "source-audio"
            }
          ]
        },
        "response": {
          "binaryPayload": true,
          "resultKind": "audio",
          "status": "succeeded"
        }
      }
    ]
  }
}
```
<!-- YINGCE_MANIFEST_CONTRACT_END -->
