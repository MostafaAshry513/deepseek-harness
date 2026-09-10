# Agent Note: 设置写入在渲染前调和其 namespace 基础分节

Status: implemented

[English](2026-08-27-settings-write-reconciles-its-base.md) | 中文

## 问题

文件设置提供方的写入路径可能删除它从未观察到的用户数据。`SettingsProvider` 在写队列队首基于内存中的文档派生待存储分节；`persistSection` 随后在写锁下重读磁盘并把任何未观察到的外部编辑并入 seam——但渲染的却是那个由调用方派生的分节，针对的却是更新后的文本。YAML 叶子级 diff 会把「磁盘上存在、`section` 中缺失」的键当作删除，因此外部编辑添加到被写 namespace 的键会被这次写入删除（添加到另一个完整 namespace 的未观察编辑幸免，因为 diff 只触碰被写 namespace 的路径）。写入后的状态也会分叉：磁盘持有调用方的分节，内存持有已调和的文档，写入后的 commit 发布的分节缺少外部键。

[设置写路径完整性 note](../architecture/2026-07-30-settings-write-path-integrity.zh.md)曾把同 namespace 竞态记录为「后写胜出」，但那只对在并入之后落地的写入成立；「未观察编辑先落地、写入随后」并不是两个写入方竞速，而是一次写入消费了磁盘已经取代的视图。

## 决策

`SettingsProvider` 把调用方的写入意图本身——一个重现 merge/replace/mutate 语义的 `derive(base)` 闭包——传入抽象的 `persist(ns, section, derive)`，文件提供方在锁下执行 `reconcileFromDisk()` 之后基于已调和基础分节重新派生待存储分节。`persist` 返回实际存储的分节，基类采用该返回值更新内存文档、修订号与 commit（重新走 schema 解析；非法并入值保留最后可用值并告警，与 `publish` 的重载策略一致）。

这不是逐值三方合并：外部编辑未触碰的键之所以存活，是因为调用方意图被施加在新鲜基础分节之上；双方都改动的键仍按后写胜出，与之前完全一致。`replace({})` 仍然是有意为之的整节重置；`mutate` 的 op 针对已调和基础分节应用；`merge` 折叠。内存提供方按构造不受影响（它们的存储就是基类派生的同一份文档），在新签名下保留原 `persist(ns, section)` 函数体，返回 `section`。

## 备选方案

- **渲染时把调用方分节合并到已调和分节之上**——`mergeLayers(reconciled, section)` 能保留外部键，但表达不了 `replace` 的重置语义或 `mutate` 的 unset 操作；派生闭包保留每种模式的确切意图。
- **`reconcileFromDisk` 之后不重新派生、直接重新渲染**——折叠只保护 diff 不触碰的 namespace；被删除的同 namespace 键正是缺陷本身，把基于陈旧内存算出的 `section` 发布到新鲜文本之上仍然会写掉它。
- **把基础分节与分节一并传入**——`persist(ns, previous, section)` 让契约变成另一种名义的三方合并；闭包把派生逻辑留在基类、紧挨着合并规则。
- **仅在冲突时从 `stored` 重新解析 commit**——commit 始终重新解析以与磁盘状态保持一致；条件路径会发布与重载将派生出的值不同的值。

## 后果

写入所触碰 namespace 内被外部编辑新增或改动的键，现在会在写入后存活；双方都改动的键仍按后写胜出。每个 `SettingsProvider` 子类都携带扩展后的 `persist` 签名（Service Definition 契约更新见于 [seam note](../architecture/2026-07-28-user-settings-seam.zh.md) 的提供方小节）。同 namespace 写-写竞态保留其后写胜出结果，因此写路径完整性 note 的表述从「同 namespace 冲突保持后写胜出」收窄为「按键后写胜出，外部编辑未触碰的键并入」；跨进程锁、操作链与原子写回仍是完整性骨架。

## 测试

`packages/settings/settings-file/tests/watcher.spec.ts` 在既有的同级 namespace 折叠用例旁新增同 namespace 折叠用例（外部编辑在写入前向被写 namespace 内添加 `fontSize`；磁盘与解析值都保留它）；该用例在修复前失败、修复后通过。基类套件与文件提供方的 local/concurrency 套件覆盖新签名与返回分节的使用。
