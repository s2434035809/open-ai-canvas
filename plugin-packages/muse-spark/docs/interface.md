# Muse Spark 接口字段

## 协议身份

- 插件 ID：`muse-spark`。
- Provider ID：`muse-spark-chat`、`muse-spark-responses`。
- 能力：`text`。
- 默认 Base URL：`https://api.meta.ai`。
- 鉴权驱动：`bearer`。
- Chat 创建与 Agent：`POST /v1/chat/completions`。
- Responses 创建与 Agent：`POST /v1/responses`。
- 生命周期：同步响应。

模型 ID `muse-spark`、两条上游路径以及“文本 / 代码对话（支持流式）”的用途来自交接截图；Base URL 与 Bearer 鉴权来自交接记录，未在截图中出现。

## 配置字段

| 字段 | 类型 | 必填 | 含义 |
| --- | --- | --- | --- |
| `apiKey` | secret | 是 | API Key，按 `Authorization: Bearer <apiKey>` 发送。 |

## 统一字段映射

### `muse-spark-chat`

| 统一字段 | 类型 | 必填 | 上游映射 | 说明 |
| --- | --- | --- | --- | --- |
| `model` | string | 是 | `model` | 上游模型 ID。 |
| `messages` | message[] | 是 | `messages` | 对话历史与当前输入。 |
| `instructions` | string | 否 | `system/messages` | 系统指令，由宿主合入 system 消息。 |
| `temperature` | number | 否 | `temperature` | 采样温度。 |
| `top_p` | number | 否 | `top_p` | 核采样参数。 |
| `max_tokens` | integer | 否 | `max_tokens` | 最大输出 token。 |
| `tools` | array | 否 | `tools` | 工具定义。 |
| `tool_choice` | object\|string | 否 | `tool_choice` | 工具选择策略。 |
| `response_format` | object | 否 | `response_format` | 结构化输出配置。 |
| `stream` | boolean | 否 | `stream` | 流式开关，不设置时上游保持非流式。 |

### `muse-spark-responses`

| 统一字段 | 类型 | 必填 | 上游映射 | 说明 |
| --- | --- | --- | --- | --- |
| `model` | string | 是 | `model` | 上游模型 ID。 |
| `messages` | message[] | 是 | `input` | 过滤 system 消息，并把内容块转换为 `input_text` / `input_image`。 |
| `instructions` | string | 否 | `instructions` | 系统指令，写入顶层字段。 |
| `temperature` | number | 否 | `temperature` | 采样温度。 |
| `top_p` | number | 否 | `top_p` | 核采样参数。 |
| `max_tokens` | integer | 否 | `max_output_tokens` | 最大输出 token，上游字段名不同。 |
| `tools` | array | 否 | `tools` | 工具定义。 |
| `tool_choice` | object\|string | 否 | `tool_choice` | 工具选择策略。 |
| `response_format` | object | 否 | `text` | 映射为 `text.format`。 |
| `stream` | boolean | 否 | `stream` | 流式开关，不设置时上游保持非流式。 |

## 上游请求模板逐字段清单

下表由插件请求模板生成，覆盖 body、query、headers 和 multipart 文件声明中的每个字段。

| 上游位置 | 值或转换表达式 |
| --- | --- |
| `create.method` | `"POST"` |
| `create.path` | `"/v1/chat/completions"` / `"/v1/responses"` |
| `create.contentType` | `"application/json"` |
| `create.body.model` | `{"$ref":"request.model"}` |
| `create.body.messages` | `{"$ref":"request.messages"}`（Chat） |
| `create.body.input` | `{"$map":{"from":{"$filter":{"from":{"$ref":"request.messages"},"as":"message","where":{"$ne":[{"$ref":"message.role"},"system"]}}},"as":"message","in":{"$merge":[{"$ref":"message"},{"content":...}]}}}`（Responses，内容块转换与 OpenAI Responses 模板一致） |
| `create.body.instructions` | `{"$omitEmpty":{"$ref":"request.instructions"}}`（Responses） |
| `create.body.temperature` | `{"$omitEmpty":{"$ref":"request.providerOptions.muse-spark-chat.temperature"}}` / `...muse-spark-responses.temperature` |
| `create.body.top_p` | 对应 Provider 命名空间的 `top_p`。 |
| `create.body.max_tokens` | `{"$omitEmpty":{"$coalesce":[{"$ref":"request.extra.max_tokens"},{"$ref":"request.providerOptions.muse-spark-chat.max_tokens"}]}}` |
| `create.body.max_output_tokens` | `{"$omitEmpty":{"$coalesce":[{"$ref":"request.extra.max_output_tokens"},{"$ref":"request.providerOptions.muse-spark-responses.max_output_tokens"}]}}` |
| `create.body.tools` | 对应 Provider 命名空间的 `tools`。 |
| `create.body.tool_choice` | 对应 Provider 命名空间的 `tool_choice`。 |
| `create.body.response_format` | Chat 原样提交。 |
| `create.body.text` | Responses 提交 `text`；未提供时由 `response_format` 包装为 `text.format`。 |
| `create.body.stream` | 对应 Provider 命名空间的 `stream`。 |
| `agent.method` | `"POST"` |
| `agent.path` | `"/v1/chat/completions"` / `"/v1/responses"` |
| `agent.body` | `{"$merge":[{"$ref":"request.extra.agent.chatCompletion"},{"model":{"$ref":"request.model"}}]}`（Responses 使用 `request.extra.agent.responses`） |

## Provider 扩展键

- `providerOptions.muse-spark-chat.temperature`
- `providerOptions.muse-spark-chat.top_p`
- `providerOptions.muse-spark-chat.max_tokens`
- `providerOptions.muse-spark-chat.tools`
- `providerOptions.muse-spark-chat.tool_choice`
- `providerOptions.muse-spark-chat.response_format`
- `providerOptions.muse-spark-chat.stream`
- `providerOptions.muse-spark-responses.temperature`
- `providerOptions.muse-spark-responses.top_p`
- `providerOptions.muse-spark-responses.max_output_tokens`
- `providerOptions.muse-spark-responses.tools`
- `providerOptions.muse-spark-responses.tool_choice`
- `providerOptions.muse-spark-responses.text`
- `providerOptions.muse-spark-responses.response_format`
- `providerOptions.muse-spark-responses.stream`

动态模型或工作流允许使用文档声明的完整 `parameters/input/extra_body` 对象；该对象是协议本身的开放 schema，不会被宿主裁剪。

## 响应映射逐字段清单

### `muse-spark-chat`

| 映射位置 | 上游路径或转换表达式 |
| --- | --- |
| `response.status` | `"succeeded"` |
| `response.textPaths[0]` | `"choices.0.message.content"` |
| `response.textPaths[1]` | `"choices.0.text"` |
| `response.reasoningPaths[0]` | `"choices.0.message.reasoning_content"` |
| `response.usage` | `{"$ref":"response.usage"}` |
| `response.errorPaths[0]` | `"error.code"` |
| `response.messagePaths[0]` | `"error.message"` |
| `agentResponse.toolCallsPath` | `"choices.0.message.tool_calls"` |
| `agentResponse.toolCallIdPaths[0]` | `"id"` |
| `agentResponse.toolCallNamePaths[0]` | `"function.name"` |
| `agentResponse.toolCallArgumentsPaths[0]` | `"function.arguments"` |

### `muse-spark-responses`

| 映射位置 | 上游路径或转换表达式 |
| --- | --- |
| `response.status` | `"succeeded"` |
| `response.textPaths[0]` | `"output_text"` |
| `response.reasoningPaths[0]` | `"reasoning.summary.0.text"` |
| `response.usage` | `{"$ref":"response.usage"}` |
| `response.errorPaths[0]` | `"error.code"` |
| `response.messagePaths[0]` | `"error.message"` |
| `agentResponse.toolCallsPath` | `"output"` |
| `agentResponse.toolCallIdPaths[0]` | `"call_id"` |
| `agentResponse.toolCallIdPaths[1]` | `"id"` |
| `agentResponse.toolCallNamePaths[0]` | `"name"` |
| `agentResponse.toolCallArgumentsPaths[0]` | `"arguments"` |

## 响应与错误

插件把上游 text、reasoning、usage 与 tool call 映射为统一结果。Chat 与 Responses 的正文分别从 `choices[0].message.content` 和 `output_text` 提取；HTTP 错误与 `error.code`、`error.message` 保持失败语义，不包装成成功。`stream` 只是可选透传字段，后台任务统一以最终响应归一。

## 兼容边界

- 截图只确认 `muse-spark` 模型、`/v1/chat/completions` 与 `/v1/responses` 两条路径，以及“文本 / 代码对话（支持流式）”的用途。
- 请求字段形状按 OpenAI 兼容线协议实现；`instructions` 在 Chat 路径由宿主合入 messages，`response_format` 在 Responses 路径映射为 `text.format`，这两处是适配推断，并非截图确认。
- 同一品牌的其他 endpoint、云区域或网关包装必须使用独立插件，不能根据模型名猜测。

<!-- YINGCE_MANIFEST_CONTRACT_START -->
## Manifest 完整接口定义

以下 JSON 与插件包内实际 `manifest.json` 逐字段一致，覆盖插件身份、权限、配置、鉴权、参数、校验、创建、Agent、查询、取消、结果下载、响应和 Agent 响应映射。`documentation` 字段的值就是当前完整文档；为避免文档在自身内部无限递归，JSON 中仅用等义占位文本表示正文。

```json
{
  "apiVersion": "yingce.plugin/v2",
  "id": "muse-spark",
  "name": "Muse Spark",
  "version": "1.0.0",
  "author": "Muse / 影策",
  "description": "Muse Spark 文本与代码对话协议插件，同时提供 Chat Completions 与 Responses 两种上游接口。",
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
        "id": "muse-spark-chat",
        "label": "Muse Spark（Chat Completions）",
        "capabilities": [
          "text"
        ],
        "scopes": [
          "admin.system-channel",
          "user.custom-channel",
          "canvas",
          "creation",
          "agent"
        ],
        "baseUrl": "https://api.meta.ai",
        "requiresPublicMediaUrls": false,
        "auth": {
          "type": "bearer",
          "field": "apiKey"
        },
        "parameters": [
          {
            "name": "model",
            "type": "string",
            "required": true,
            "mapping": "model",
            "description": "上游模型 ID，例如 muse-spark。"
          },
          {
            "name": "messages",
            "type": "message[]",
            "required": true,
            "mapping": "messages",
            "description": "对话历史与当前输入，按上游 Chat Completions 结构提交。"
          },
          {
            "name": "instructions",
            "type": "string",
            "required": false,
            "mapping": "system/messages",
            "description": "系统指令；宿主会合入 messages 中的 system 消息。"
          },
          {
            "name": "temperature",
            "type": "number",
            "required": false,
            "mapping": "temperature",
            "description": "采样温度。"
          },
          {
            "name": "top_p",
            "type": "number",
            "required": false,
            "mapping": "top_p",
            "description": "核采样参数。"
          },
          {
            "name": "max_tokens",
            "type": "integer",
            "required": false,
            "mapping": "max_tokens",
            "description": "最大输出 token 数。"
          },
          {
            "name": "tools",
            "type": "array",
            "required": false,
            "mapping": "tools",
            "description": "工具定义，供 Agent 调用。"
          },
          {
            "name": "tool_choice",
            "type": "object|string",
            "required": false,
            "mapping": "tool_choice",
            "description": "工具选择策略。"
          },
          {
            "name": "response_format",
            "type": "object",
            "required": false,
            "mapping": "response_format",
            "description": "结构化输出配置，按上游原样提交。"
          },
          {
            "name": "stream",
            "type": "boolean",
            "required": false,
            "mapping": "stream",
            "description": "流式开关；后台任务以最终响应归一。"
          }
        ],
        "create": {
          "method": "POST",
          "path": "/v1/chat/completions",
          "contentType": "application/json",
          "body": {
            "model": {
              "$ref": "request.model"
            },
            "messages": {
              "$ref": "request.messages"
            },
            "temperature": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.muse-spark-chat.temperature"
              }
            },
            "top_p": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.muse-spark-chat.top_p"
              }
            },
            "max_tokens": {
              "$omitEmpty": {
                "$coalesce": [
                  {
                    "$ref": "request.extra.max_tokens"
                  },
                  {
                    "$ref": "request.providerOptions.muse-spark-chat.max_tokens"
                  }
                ]
              }
            },
            "tools": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.muse-spark-chat.tools"
              }
            },
            "tool_choice": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.muse-spark-chat.tool_choice"
              }
            },
            "response_format": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.muse-spark-chat.response_format"
              }
            },
            "stream": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.muse-spark-chat.stream"
              }
            }
          }
        },
        "agent": {
          "method": "POST",
          "path": "/v1/chat/completions",
          "contentType": "application/json",
          "body": {
            "$merge": [
              {
                "$ref": "request.extra.agent.chatCompletion"
              },
              {
                "model": {
                  "$ref": "request.model"
                }
              }
            ]
          }
        },
        "response": {
          "status": "succeeded",
          "textPaths": [
            "choices.0.message.content",
            "choices.0.text"
          ],
          "reasoningPaths": [
            "choices.0.message.reasoning_content"
          ],
          "usage": {
            "$ref": "response.usage"
          },
          "errorPaths": [
            "error.code"
          ],
          "messagePaths": [
            "error.message"
          ]
        },
        "agentResponse": {
          "textPaths": [
            "choices.0.message.content",
            "choices.0.text"
          ],
          "reasoningPaths": [
            "choices.0.message.reasoning_content"
          ],
          "toolCallsPath": "choices.0.message.tool_calls",
          "toolCallIdPaths": [
            "id"
          ],
          "toolCallNamePaths": [
            "function.name"
          ],
          "toolCallArgumentsPaths": [
            "function.arguments"
          ]
        }
      },
      {
        "id": "muse-spark-responses",
        "label": "Muse Spark（Responses）",
        "capabilities": [
          "text"
        ],
        "scopes": [
          "admin.system-channel",
          "user.custom-channel",
          "canvas",
          "creation",
          "agent"
        ],
        "baseUrl": "https://api.meta.ai",
        "requiresPublicMediaUrls": false,
        "auth": {
          "type": "bearer",
          "field": "apiKey"
        },
        "parameters": [
          {
            "name": "model",
            "type": "string",
            "required": true,
            "mapping": "model",
            "description": "上游模型 ID，例如 muse-spark。"
          },
          {
            "name": "messages",
            "type": "message[]",
            "required": true,
            "mapping": "input",
            "description": "对话历史与当前输入；system 消息由 instructions 承载，其余转换为 Responses input。"
          },
          {
            "name": "instructions",
            "type": "string",
            "required": false,
            "mapping": "instructions",
            "description": "系统指令，写入顶层 instructions。"
          },
          {
            "name": "temperature",
            "type": "number",
            "required": false,
            "mapping": "temperature",
            "description": "采样温度。"
          },
          {
            "name": "top_p",
            "type": "number",
            "required": false,
            "mapping": "top_p",
            "description": "核采样参数。"
          },
          {
            "name": "max_tokens",
            "type": "integer",
            "required": false,
            "mapping": "max_output_tokens",
            "description": "最大输出 token 数，上游字段为 max_output_tokens。"
          },
          {
            "name": "tools",
            "type": "array",
            "required": false,
            "mapping": "tools",
            "description": "工具定义，供 Agent 调用。"
          },
          {
            "name": "tool_choice",
            "type": "object|string",
            "required": false,
            "mapping": "tool_choice",
            "description": "工具选择策略。"
          },
          {
            "name": "response_format",
            "type": "object",
            "required": false,
            "mapping": "text",
            "description": "结构化输出配置，映射为上游 text.format。"
          },
          {
            "name": "stream",
            "type": "boolean",
            "required": false,
            "mapping": "stream",
            "description": "流式开关；后台任务以最终响应归一。"
          }
        ],
        "create": {
          "method": "POST",
          "path": "/v1/responses",
          "contentType": "application/json",
          "body": {
            "model": {
              "$ref": "request.model"
            },
            "input": {
              "$map": {
                "from": {
                  "$filter": {
                    "from": {
                      "$ref": "request.messages"
                    },
                    "as": "message",
                    "where": {
                      "$ne": [
                        {
                          "$ref": "message.role"
                        },
                        "system"
                      ]
                    }
                  }
                },
                "as": "message",
                "in": {
                  "$merge": [
                    {
                      "$ref": "message"
                    },
                    {
                      "content": {
                        "$if": {
                          "condition": {
                            "$ref": "message.content.0.type"
                          },
                          "then": {
                            "$map": {
                              "from": {
                                "$ref": "message.content"
                              },
                              "as": "part",
                              "in": {
                                "$switch": {
                                  "cases": [
                                    {
                                      "when": {
                                        "$eq": [
                                          {
                                            "$ref": "part.type"
                                          },
                                          "text"
                                        ]
                                      },
                                      "then": {
                                        "type": "input_text",
                                        "text": {
                                          "$ref": "part.text"
                                        }
                                      }
                                    },
                                    {
                                      "when": {
                                        "$eq": [
                                          {
                                            "$ref": "part.type"
                                          },
                                          "image_url"
                                        ]
                                      },
                                      "then": {
                                        "type": "input_image",
                                        "image_url": {
                                          "$ref": "part.image_url.url"
                                        }
                                      }
                                    }
                                  ],
                                  "default": {
                                    "$ref": "part"
                                  }
                                }
                              }
                            }
                          },
                          "else": {
                            "$ref": "message.content"
                          }
                        }
                      }
                    }
                  ]
                }
              }
            },
            "instructions": {
              "$omitEmpty": {
                "$ref": "request.instructions"
              }
            },
            "temperature": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.muse-spark-responses.temperature"
              }
            },
            "top_p": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.muse-spark-responses.top_p"
              }
            },
            "max_output_tokens": {
              "$omitEmpty": {
                "$coalesce": [
                  {
                    "$ref": "request.extra.max_output_tokens"
                  },
                  {
                    "$ref": "request.providerOptions.muse-spark-responses.max_output_tokens"
                  }
                ]
              }
            },
            "tools": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.muse-spark-responses.tools"
              }
            },
            "tool_choice": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.muse-spark-responses.tool_choice"
              }
            },
            "text": {
              "$omitEmpty": {
                "$coalesce": [
                  {
                    "$ref": "request.providerOptions.muse-spark-responses.text"
                  },
                  {
                    "$if": {
                      "condition": {
                        "$ref": "request.providerOptions.muse-spark-responses.response_format"
                      },
                      "then": {
                        "format": {
                          "$ref": "request.providerOptions.muse-spark-responses.response_format"
                        }
                      },
                      "else": null
                    }
                  }
                ]
              }
            },
            "stream": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.muse-spark-responses.stream"
              }
            }
          }
        },
        "agent": {
          "method": "POST",
          "path": "/v1/responses",
          "contentType": "application/json",
          "body": {
            "$merge": [
              {
                "$ref": "request.extra.agent.responses"
              },
              {
                "model": {
                  "$ref": "request.model"
                }
              }
            ]
          }
        },
        "response": {
          "status": "succeeded",
          "textPaths": [
            "output_text"
          ],
          "reasoningPaths": [
            "reasoning.summary.0.text"
          ],
          "usage": {
            "$ref": "response.usage"
          },
          "errorPaths": [
            "error.code"
          ],
          "messagePaths": [
            "error.message"
          ]
        },
        "agentResponse": {
          "textPaths": [
            "output_text"
          ],
          "reasoningPaths": [
            "reasoning.summary.0.text"
          ],
          "toolCallsPath": "output",
          "toolCallIdPaths": [
            "call_id",
            "id"
          ],
          "toolCallNamePaths": [
            "name"
          ],
          "toolCallArgumentsPaths": [
            "arguments"
          ]
        }
      }
    ]
  }
}
```
<!-- YINGCE_MANIFEST_CONTRACT_END -->
