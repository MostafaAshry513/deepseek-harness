# Agent Note：设置写入基于对账后的基线推导分节

Status: implemented

[English](2026-09-10-settings-write-derives-its-reconciled-base.md) | 中文

## Problem

文件设置写入消费了一份磁盘早已取代的文档视图。`SettingsProvider.write` 在 namespace 写队列的队首，从缓存的文档推导该 namespace 的下一个分节，再把这个分节交给 `persist`（[`packages/settings/settings/src/index.ts`](../../../../packages/settings/settings/src/index.ts)）。而 `FileSettingsProvider.persistSection` 在写锁下会先对磁盘文本做对账——把仍在 watcher 防抖窗口内的外部编辑、watcher 漏掉的一次变更，或另一个进程的写入折叠进来——随后却渲染队首那个分节（[`packages/settings/settings-file/src/index.ts`](../../../../packages/settings/settings-file/src/index.ts)）。

两个渲染器都按传入的分节写出该 namespace，而 YAML 渲染器的叶子级 diff 会把「存储文档中存在、但该分节中缺失」的键视为删除。因此，一次在**被写入的 namespace 内部**新增或修改键的外部编辑，会被这次写入删掉。写入之后的状态同样分叉：存储里是调用方推导出的分节，而 seam 刚刚发布的对账文档被它覆盖。

未被观察到的编辑如果加的是*另一个* namespace，则不受影响——diff 只触碰被写入 namespace 的路径；这也正是 `watcher.spec.ts` 已有的折叠用例能够通过的原因。

## Decision

`persist(ns, section, derive)` 在队首分节之外，还接收以 `derive(base)` 闭包表示的写入意图，并返回它实际存储的分节。`derive` 是三种模式唯一的推导点：`merge` 把 patch 折叠到 `base` 上，`replace` 丢弃 `base`，`mutate` 把有序的路径操作施加到 `base` 上。

文件提供方不再下传它收到的分节，而是下传 `derive`，并以它在写锁下对账所得文档中该 namespace 的分节调用它，于是写入把自身意图重新施加到最新基线上。服务以返回的分节作为内存文档、revision 递增与提交的依据，并重新经 schema 解析；对账后的分节无法满足其 namespace 的 schema 时，保留该 namespace 的最后可用值并告警——这与 `publish` 对非法存量分节既有的策略一致，因为此时字节已经落盘。

这不是逐值三方合并。外部编辑中未被触碰的键之所以保留，是因为调用方的意图被施加在对账后的基线之上；两侧都改动的键仍以较晚的写入为准。`replace({})` 仍然重置该 namespace，`mutate` 的操作也施加在对账后的基线上。不存储外部状态的提供方保持原有函数体，并返回传入的分节。

## Alternatives considered

**把对账后的基线与分节一并传入。** `persist(ns, previous, section)` 等于换个名字的三方合并，并会把合并规则搬到远离它所实现模式的第二个位置。

**在渲染时把调用方分节合并到对账分节之上。** `mergeLayers(reconciled, section)` 能保留外部键，但无法表达 `replace` 的重置，也无法表达 `mutate` 的 unset 操作。

**`reconcileFromDisk` 之后重新渲染但不重新推导。** 折叠只保护 diff 不触碰的 namespace；被删掉的同 namespace 键才是缺陷所在，而按陈旧内存计算出的分节仍会被写到新鲜文本之上。

**给对账重试设上限，或在存储分节无法表示时让写入明确报错。** 此时写入已经落到存储，拒绝等于为已持久化的字节报告失败；保留最后可用值才是重载路径既有的策略。

## Consequences

在写入所触碰的 namespace 中，未被观察到的外部编辑新增或修改的键，如今在存储与 seam 中都能保留。两侧都改动的键仍以较晚的写入为准，同 namespace 的写-写竞争维持后写者胜，因此这次改动是收窄而非推翻已归档的[设置写入路径完整性说明](../../archived/architecture/2026-07-30-settings-write-path-integrity.md)。

每个 `SettingsProvider` 实现都带有扩展后的 `persist` 签名并返回其存储的分节；随包发布的文件提供方是唯一会重新推导的实现，内存提供方与测试提供方在构造上不受影响。提供方现在可以读取 [`SettingsProvider.section`](../../../../packages/settings/settings/src/index.ts)，它为此从 private 放宽为 protected。

只有当存储的分节与推导出的分节不同时，服务才会第二次解析它，因此原样存储传入分节的提供方没有额外开销。

## Testing

[`watcher.spec.ts`](../../../../packages/settings/settings-file/tests/watcher.spec.ts) 在既有的同级 namespace 折叠用例旁新增两个用例：外部编辑在被写入的 namespace 内部新增键（磁盘与解析值都保留它），以及未被观察到的编辑携带 schema 拒绝的值（写入落盘，namespace 保留最后可用值）。两者在修复前均失败、修复后通过。基类测试套件与所有消费方设置套件覆盖扩展后的签名，所选范围在两个被改动的源文件上维持每文件 100% 覆盖率门槛。
