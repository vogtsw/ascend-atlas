# 共建指南

没有卡也能参与。整理已有适配、确认一条脚本链接、报告环境差异、把失败缩小为最小复现，都有价值。

## 学术进展

在[学术进展](https://vogtsw.github.io/ascend-atlas/#papers)点“补充论文”，填写论文原题、首次公开日期、原文链接及一个或多个方向。论文应明确使用或研究昇腾硬件。arXiv 以 v1 日期为准，不用最后修订日期。收录预印本不代表会议录用。

保留生成的标题前缀和字段。公开投稿在最近 100 条开放记录内可见，标记为“待核对”。修改未审核的投稿请编辑原 Issue。更正正式记录时，点“更正已有论文”选择原记录，修改后提交，由维护者核实。

维护者核对原文后更新 `data/atlas.json` 的 `papers`（title、date、url、tags），方向取自 `paperTags`。按原文链接去重，重新生成离线数据并合入，再关闭 Issue。

## 社区提问与任务

在[问题与任务](https://vogtsw.github.io/ascend-atlas/#tasks)点击“提问”说明环境、现象和已尝试的方法，或点“发布任务”写清目标和验收标准。选择框架或填“其他框架”。可附 GitHub / GitCode 的仓库、Issue 或 PR 链接，或 Hugging Face 模型讨论链接（`https://huggingface.co/组织/模型/discussions/编号`）。整理外部求助时注明出处和核对日期，先按链接排重。保留标题前缀和正文字段，发布到 GitHub 后刷新网页，在“社区提问”或“社区任务”查看。点「原帖」查看上游来源，点「参与讨论」在 Atlas 回复。关闭帖子后可从“全部社区讨论”查看。跟踪其他开源仓库的问题请到 [Issue 追踪](https://vogtsw.github.io/ascend-atlas/#people)。

Agent 可按 [README](README.md#agent-投稿) 生成相同的任务或实测投稿。

## 认领与协作

1. 在[问题与任务](https://vogtsw.github.io/ascend-atlas/#tasks)找到项目。先读上游 PR、当前分支与已有 Issue；已有认领请加入讨论，避免重复实现。
2. 点击“认领任务”，保留标题前缀 `[Atlas-项目id] 认领`，填写计划、环境和预期时间。网站在首次进入模型、任务或学术页和点击刷新时读取公开 Issue。发起认领不等于已完成。
3. 更新进度时给出可公开的最小复现、基线、结果和限制。硬件不可用或工作暂停也请在原 Issue 说明，其他人可以接力。
4. 功能补丁优先提交上游。本站提交证据和索引，不复制整份下游分支。验收后把 PR 或记录链接回填 Issue，再关闭。

## 补充优化经验

在[模型适配](https://vogtsw.github.io/ascend-atlas/#models?tab=优化经验)里点“分享实测”提交自己的结果。只想推荐他人的帖子或代码，可用“提交适配 → 适配线索”，注明模型、框架、卡型、优化点和原文链接。

直接提数据 PR 时，在 `data/atlas.json` 的 `models` 中保留稳定编号，填写以下字段。可参考 `ruifenggong/qwen4-ascend-decode` 这条经验。

- `project`、`name`、`chips`：对应框架编号、准确的模型版本和原文确认的卡型。未注明卡型时用空数组。跨场景框架可用 `scene` 指定“推理”或“训练”。
- `topic`：算子优化、训练优化或推理优化；`status`：社区实践。仅提供未验收脚本时，用普通配置和“待验证”状态，不填 `topic`。
- `route` 是短标题，`url` 直达原帖或固定版本的代码，`guide` 可附配套脚本或测试数据。用 `note` 简述改动、环境和结论，注明性能数字的测量范围及代价。区分单算子与端到端、单请求与聚合吞吐、裁剪与完整模型。

## 分享模型实测

1. 在[模型适配](https://vogtsw.github.io/ascend-atlas/#models)展开模型，按场景、卡型和框架找到对应的脚本或文档，点“＋ 分享实测”。同名配置可能对应不同输入长度，先核对依据。没有匹配配置时，点“补充其他方案”或“补充模型”，填写框架、模型、场景与实际用卡。新配置经独立复核后，先在 models 分配稳定编号，再关联 receipts。
2. 填写自己的公开仓库或固定到 commit 的脚本、卡型和数量、环境、复现条件与结果。建议附基线、优化方向及已脱敏的报告链接。失败也欢迎投稿。
3. 生成预览并到 GitHub 确认发布。每条 Issue 对应一种配置和卡型。保留生成的标题前缀（如 `[模型实测:vllm-074]`）及字段名。后续在原帖更新结果，在评论区讨论优化。
4. 回到网页点“刷新进展”。最近更新的 100 条开放 Issue / PR 中格式匹配的自报会出现在对应配置下。按作者、仓库、卡型或“有社区实测”筛选。所有历史投稿可在 [GitHub](https://github.com/vogtsw/ascend-atlas/issues?q=is%3Aissue+%22模型实测%22+in%3Atitle) 查阅。
5. 维护者独立复核后通过数据 PR 收录，再关闭原 Issue。复核表示记录可核查，不表示性能达标。问题或建议请发邮件至 [947254956@qq.com](mailto:947254956@qq.com)。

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
| models | id, project, name, route, status, chips, url | id 是稳定的配置编号，新增时使用未占用的小写字母、数字与连字符组合，不随排序或版本重编。project 为项目 id；同一模型沿用已有名称，每条配置独立编号，网页按名称合并展示。可选 guide（HTTPS 教程链接）、note（来源中的用卡、限制或实测说明）。上游只验证功能时标为“仅功能支持”。 |
| pulls | project, by, title, stage, date, url | by 为公开 GitHub 用户名，stage 为 merged/open/draft/closed；date 为上游更新时间。 |
| receipts | project, by, hardware, version, command, result, url | url 为独立复核报告，按 URL 去重。模型实测另填 config（对应 models.id）、chip（实际卡型，可与上游标注不同）、repository（公开仓库 HTTPS 地址）；来自投稿时填 issue（本站 Issue 编号，整数）避免重复展示。 |

执行 `python tools/atlas.py build` 和 `python tools/atlas.py check`，一并提交 JSON 与 `assets/catalog.js`。打开网站确认可检索、可查看项目和证据。CI 验证结构、引用和离线包一致性，不代表链接始终有效或已完成真机复验。
