# Agent Note: Web 文件打开手势在无桌面宿主上干净地拒绝

Status: implemented

[English](2026-08-28-web-open-path-headless-refusal.md) | 中文

## Problem

在无桌面 Linux 宿主（无显示服务器、未安装 `xdg-open`）上，点击 Web GUI 中的文件标签、工具行文件链接或产出文件标签时，报错为 `path open failed: path open failed: spawn xdg-open ENOENT`——这是被两次包装（网关 `openTarget` 一次、客户端 `workspaces.openPath` 一次）的原始 Node `execFile` spawn 错误，把进程内部信息暴露给了用户。settings 与 agent-preset 的文档流程已经在 `canOpenPaths()` 之后预检原生交接，并以无桌面环境消息拒绝；但直接的 `host.openPath` 网络方法在发起 spawn 前没有做任何检查，而当平台检测本可通过、命令却缺失时，同样会泄漏原始错误。客户端对话框本就支持干净拒绝（展示原因，重试复用同一路径），因此故障纯粹是网关缺少能力拒绝，而非对话框缺失。

## Decision

当默认原生打开器无法抵达用户可见桌面（`defaults.canOpenPath` 钉住的值，否则 `canOpenNativePath()`）时，`host.openPath` 在 spawn 之前以指明目标路径的 `internal` 错误拒绝——`Headless environment: no desktop opener is available on this server; the file remains at: <path>`；注入的 opener 按定义可用，不做门控。独立地，`openTarget` 把 `ENOENT` 码的 runner 失败（平台检测通过但命令缺失，例如有显示的宿主没有 `xdg-open`）映射为同一能力拒绝，而不是泄漏 `spawn <cmd> ENOENT`。`openTextFile` 保持不门控：其唯一调用方（`settings.openDocument`、`agentPresets.openDocument`）已经预检 `canOpenPaths()`，残余情况由 `ENOENT` 映射覆盖。

## Alternatives considered

- **在客户端按 `canOpenPath` 门控标签/工具行表面**——被否决：workspace-file-links 笔记刻意让远程客户端（即使无桌面宿主）保留标签，而命名文件的对话框拒绝是所有文件入口的设计回退。
- **在宿主上安装 `xdg-open`**——被否决：宿主没有桌面或显示会话可接收交接；该命令只会改变失败形态。
- **在原生打开器内部检查二进制存在性**——不够精确：可用性探测（PATH 查找或 `--version`）每次打开都会多一次 spawn，而且探测与 spawn 之间的竞态仍需 `ENOENT` 映射；预检加 `ENOENT` 映射无额外探测即可覆盖两种情况。

## Consequences

- 无桌面部署现在用干净、可操作的拒绝（指明宿主路径）回应点击，而不是原始 spawn 错误；`describe.canOpenPath` 仍是表面用于门控贪婪操作的能力宣告，在此宿主上本就为 `false`。
- 有显示但缺少打开器命令的宿主得到同样的干净拒绝，而不再像内部错误般的 spawn 错误。
- 网络契约、schema 与客户端流程不变；只改了宿主默认路径与失败映射。

## Testing

`packages/host/apiproxy/tests/api-proxy-workspace.spec.ts` 新增两个用例：钉住 `canOpenPath: false` 的拒绝（不发起 spawn，消息指明路径），以及注入的 opener 以 `ENOENT` 码错误拒绝并映射为干净能力消息（断言原始 `spawn xdg-open ENOENT` 不会到达界面）。apiproxy 全量套件通过，`src/api-proxy.ts` 保持在每文件 100% 覆盖门槛之上。
