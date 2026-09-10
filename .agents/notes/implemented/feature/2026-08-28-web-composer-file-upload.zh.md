# Agent Note: Web 输入栏新增文件上传动作

Status: implemented

[English](2026-08-28-web-composer-file-upload.md) | 中文

## Problem

Web GUI 可以把图片交给模型（草稿图片管线），但没有办法给智能体一个非图片文件：远程/无桌面部署的用户只能手动粘贴内容或另寻传输途径。输入栏没有文件上传，API 面向浏览器的写入也只有带命名空间的设置。

## Decision

新增一个 composer 动作 `conversation.input.upload`（单席位、`session-maybe` 作用域，位于 `conversation.composer.bar` 中图片席位旁）。点击后在浏览器里选择一个文件；文件在客户端 base64 编码后交给新网关 RPC `host.uploadFile({ name, data })`。宿主把解码字节写入自己的工作目录——与它持久化会话、运行工具相同的根目录——经 zod refine 只接受单个非空路径段后以 `defaults.cwd` 解析名称（无分隔符、无 `.`/`..`），因此任何浏览器载荷都无法选择任意文件系统目标。解码负载以 32 MiB 为界，客户端镜像该限制以尽早友好报错。成功后客户端排队一条指明写入绝对路径的用户消息，智能体无需手动粘贴即可看到文件；写入或提示失败都通过动作的错误状态呈现，而不是裸露的宿主错误。

注入的 opener/能力立场不变：`host.uploadFile` 是与所有 `/api` 方法同受前缀级回环信任围栏约束的普通写入 RPC，写入被限制在宿主 cwd 内。

## Alternatives considered

- **专门的 HTTP `/api/upload` 流式路由**——暂否决：现有 fetch 载体已经提供资源限制与前缀级信任围栏；第二条读体路径会重复超时/中止处理。
- **用消息附件传输任意文件**——否决：图片管线是对模型可见的图片内容；非图片字节需要新内容类型和模型支持，而此处的文件用途是落到智能体自身工具可读写的宿主文件系统上。
- **允许浏览器提供目标路径**——否决：这是 openDocument 规则的写侧镜像；宿主拥有目录，仅名称的载荷无法指向目录之外。

## Consequences

- 输入栏新增一个可见的上传动作；一个上传文件落到宿主工作目录，并有一条排队用户消息指明它。
- `RpcMethodMap`、宿主 schema refine、fetch 载体路由、fixture API 与运行时 `workspaces.uploadFile` 都承载新方法；现有表面不变（声明为空的席位渲染为空）。
- 上传有界（解码 32 MiB）且名称安全（单段）；重名时覆盖（确定性重传）。

## Testing

`api-proxy-workspace.spec.ts` 覆盖宿主写入（解码字节落盘）、空负载拒绝与中止不写入；`fetch-carrier.spec.ts` 往返线格式并断言路径式名称在 handler 运行前以 `bad-request` 拒绝；`workspaces-service.client.spec.ts` 覆盖运行时动词（成功与宿主拒绝）；`upload-button.client.spec.tsx` 驱动组件（渲染、base64 交接、失败文案）。apiproxy、runtime 与 ui-conversation 全套件保持绿色，`src/api-proxy.ts` 维持每文件 100% 覆盖门槛。
