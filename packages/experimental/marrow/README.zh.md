---
description: "将 DSH 会话投影到本地 Marrow 目录，并提供 Marrow 搜索技能。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-marrow

[English](README.md) | 中文

## 概述

这个实验性连接器让 DSH 会话可以通过未修改的 [Marrow](https://github.com/austeane/blood-marrow) CLI 搜索。它把逻辑 Session 事件转换为 Claude Code 兼容的 JSONL 转录文件，并注册 `marrow` 技能指导智能体搜索。Marrow 需要单独安装。

## 目录

- [使用](#use-this-package)
- [实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用

在 profile 中启用 `@deepseek-ai/dsh-marrow`。连接器创建 `$DSH_HOME/marrow/roots`，并将转录文件写入 `$DSH_HOME/marrow/projects`，不会读取或覆盖独立的 `~/.marrow` 配置。

按照 [Marrow 安装说明](https://github.com/austeane/blood-marrow#install) 安装后，通过 shell 搜索：

```bash
export MARROW_HOME="${DSH_HOME:-$HOME/.dsh}/marrow"
marrow webhook retry policy payment failed backoff
marrow show SESSION_ID LINE
```

### 配置

| 字段 | 默认值 | 含义 |
|---|---|---|
| `home` | `$DSH_HOME/marrow` | 接收 `roots` 和 `projects` 转录目录的位置 |

生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-marrow)列出全部支持的字段。

<a id="understand-the-implementation"></a>
## 实现

连接器通过 `ctx.sessionPersistence` 打开已存储会话，并从每个句柄的 `inheritedEventCount` 开始读取，避免重复投影继承的父会话历史。它将标题、用户和委派提示、可见助手回复、工具调用和结果转换为 Marrow 现有的 Claude Code JSONL 格式，并去掉 DSH 会话和子会话 ID 的可选 `session-` 前缀，使原版 Marrow 可以正确寻址。运行时上下文、推理、请求头和其他内部事件会被忽略。初始投影后，实时 `session/event` 按顺序追加，每个会话独立排队并检查序号以避免重复。启动回填会替换已有文件，后续事件则追加。卸载时等待排队写入完成。

`roots` 文件使用账户名 `dsh` 指向投影目录。在支持权限设置的平台上，文件仅所有者可读写。连接器不调用或安装 Marrow，不修改其索引，也不改变 DSH 的 session-query 提供方。

<a id="model-experience"></a>
## 模型体验

### 技能目录条目

#### 模型看到的内容

技能目录包含 `marrow`，说明如何设置 `MARROW_HOME`、按关键词搜索、按角色/项目/日期过滤以及打开结果。模型按需加载该技能，并通过现有 shell 工具运行 Marrow，遵循当前沙箱和审批策略。连接器不增加工具 schema 或系统提示文本。

##### 目录说明

```markdown
Search earlier DSH sessions with the local Marrow CLI. Use for prior decisions, commands, files, errors, and work that may already be complete.
```

#### Token 影响

在模型加载技能之前不会增加请求 token；搜索结果会消耗 Marrow 输出的 token。

#### KV Cache 影响

连接器本身不会改变请求前缀。加载技能时会按普通技能消息流程追加内容。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制

- Marrow 是外部 CLI 依赖，不随连接器打包。
- 连接器当前使用 Marrow 的 Claude Code 转录读取器，不直接读取 DSH 的 JSONL 或 zstd 物理格式。
- 投影转录包含敏感的本地历史。Marrow 建索引时会遮盖可能的凭据，但投影文件本身不会脱敏。
- 禁用连接器会停止后续投影，但不会删除 Marrow 目录或已有投影。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
