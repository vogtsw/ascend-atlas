# 共建指南

没有卡也能参与。整理已有适配、确认一条脚本链接、报告环境差异、把失败缩小为最小复现，都有价值。

## 认领与协作

1. 在[共建任务](https://vogtsw.github.io/ascend-atlas/#tasks)找到项目。先读上游 PR、当前分支与已有 Issue；已有认领请加入讨论，避免重复实现。
2. 点击“认领任务”，保留标题前缀 `[Atlas-项目id] 认领`，填写计划、环境和预期时间。网站只在点击同步时读取公开 Issue，不会替你发布内容。发起认领不等于已完成。
3. 更新进度时给出可公开的最小复现、基线、结果和限制。硬件不可用或工作暂停也请在原 Issue 说明，其他人可以接力。
4. 功能补丁优先提交上游。本站提交证据和索引，不复制整份下游分支。验收后把 PR 或记录链接回填 Issue，再关闭。

## 提交适配或纠错

点网站右上角“提交适配”，生成 GitHub Issue 草稿，检查后手动发送；也可以直接提数据 PR。不要包含内网地址、凭据、未授权日志或模型文件。

- 公开线索：至少一个可访问的上游仓库、文档、具体脚本或 PR。说明实际支持的部分，不以搜索无结果判定不支持。
- 真机复现：芯片/数量、主机和系统、固件/驱动、CANN、框架及 commit、输入/模型、精度、并行方式、运行命令、预期、实际值和公开证据。复现失败也欢迎记录，写清失败位置和排查范围。
- 性能优化：基线和候选同硬件、同输入、同并发、同精度、同预算。报告预热、重复次数、误差、显存与耗时；推理区分 TTFT、吞吐和单请求延迟；训练记录正确性、更新耗时和显存。仿真与实测分开。
- 审核：维护者核对来源、版本和适用范围。资料不足时补证或保留“待验证”。硬件结果须有独立复核记录方可进入 `receipts`；保留反例与失败，不以仅有 PR 或某项性能提升标为真机通过。

## 数据 PR

编辑 `data/atlas.json`，保留旧记录的稳定标识。按检查日期更新 `date`（YYYY-MM-DD），如实在 PR 描述中注明核查范围。

| 数组 | 必备字段 | 约定 |
| --- | --- | --- |
| projects | id, name, group, status, summary, detail, chips, links | id 用小写英文、数字、连字符；没有明示的芯片写空数组。可选 task 含 kind、title、accept。 |
| models | project, name, route, status, chips, url | project 为项目 id；尽量固定到具体提交；一条配置一行。 |
| pulls | project, by, title, stage, date, url | by 为公开 GitHub 用户名，stage 为 merged/open/draft/closed；date 为上游更新时间。 |
| receipts | project, by, hardware, version, command, result, url | 一份公开且可复核的真机报告一条，按报告 URL 去重。 |

执行 `python tools/atlas.py build` 和 `python tools/atlas.py check`，一并提交 JSON 与 `assets/catalog.js`。打开网站确认可检索、可查看项目和证据。CI 验证结构、引用和离线包一致性，不代表链接始终有效或已完成真机复验。
