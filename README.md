# 昇图 · Ascend Atlas

[打开网站](https://vogtsw.github.io/ascend-atlas/) · [贡献指南](CONTRIBUTING.md) · [PR 档案](data/prs.json) · [联系维护者](mailto:947254956@qq.com)

面向昇腾开发者的独立开源社区。查框架支持、找模型经验、提问题、跟进优化。

## 网页使用方法

| 入口 | 怎么用 |
| --- | --- |
| [框架适配](https://vogtsw.github.io/ascend-atlas/#projects) | 选已适配、部分适配、[待适配](https://vogtsw.github.io/ascend-atlas/#projects?tab=待适配)或待验证，再按领域、卡型筛选。点框架看范围和出处。待适配是建议任务，待验证表示公开证据不足。 |
| [模型适配](https://vogtsw.github.io/ascend-atlas/#models) | 选 [DeepSeek](https://vogtsw.github.io/ascend-atlas/#models?family=DeepSeek)、[Kimi](https://vogtsw.github.io/ascend-atlas/#models?family=Kimi)、[Qwen](https://vogtsw.github.io/ascend-atlas/#models?family=Qwen)、[MiniMax](https://vogtsw.github.io/ascend-atlas/#models?family=MiniMax)、[腾讯混元](https://vogtsw.github.io/ascend-atlas/#models?family=Hunyuan) 或 [智谱 GLM](https://vogtsw.github.io/ascend-atlas/#models?family=GLM)，也可直接搜索型号。点开一行，分训练、推理查看框架、卡型、教程和实测。可再按框架、状态和卡型筛选。 |
| [问题与任务](https://vogtsw.github.io/ascend-atlas/#tasks) | 选[Issue](https://vogtsw.github.io/ascend-atlas/#tasks?tab=Issue) 看框架原帖，或查看[本站 Issue（含已关闭）](https://github.com/vogtsw/ascend-atlas/issues?q=is%3Aissue)。点“发布任务”，选框架、写问题和目标，可贴 GitHub 或 GitCode 链接。在 GitHub 确认发布后刷新，其他人可在原帖认领、讨论和更新进度。 |
| [贡献进展](https://vogtsw.github.io/ascend-atlas/#people) | 按作者、框架、PR 编号或状态筛选。点击标题看上游讨论和审核。 |
| [学术进展](https://vogtsw.github.io/ascend-atlas/#papers) | 按首次公开日期倒序浏览昇腾论文，按年份或方向筛选。点标题看原文，点标签找同方向研究。支持补充论文和更正已有记录。 |

同一模型只显示一行，场景旁的数字是该场景的配置和经验总数；同一模型可同时计入训练和推理。卡型按具体方案核对，筛选 950 包括 950PR 和 950DT。试试 [DeepSeek-V4-Flash](https://vogtsw.github.io/ascend-atlas/#models?q=DeepSeek-V4-Flash)，搜 [DS 4.0](https://vogtsw.github.io/ascend-atlas/#models?q=DS%204.0) 和 [DS 4.1](https://vogtsw.github.io/ascend-atlas/#models?q=DS%204.1) 可分别查两个版本。展开后按权重日期、量化方式和卡型选择方案。

**[优化经验](https://vogtsw.github.io/ascend-atlas/#models?tab=优化经验)**：按[算子优化](https://vogtsw.github.io/ascend-atlas/#models?tab=优化经验&status=算子优化)、[训练优化](https://vogtsw.github.io/ascend-atlas/#models?tab=优化经验&status=训练优化)或[推理优化](https://vogtsw.github.io/ascend-atlas/#models?tab=优化经验&status=推理优化)筛选。也能搜作者、仓库名、框架或关键词（如 `INT8 KV`）。标题直达原文，卡片保留测试条件、收益和限制。数字来自原作者，未由本站独立复测。贡献链接和写法见[贡献指南](CONTRIBUTING.md#补充优化经验)。

**分享实测**：在对应配置点“＋ 分享实测”，填仓库、实际卡型（也可自填）、卡数、版本、命令和效果。发布后筛选[有社区实测](https://vogtsw.github.io/ascend-atlas/#models?status=有社区实测)。上游卡型只来自原始资料；社区自报独立标注，复核后才进入正式记录。同一模型可点“补充其他方案”，新模型点“补充模型”，填写模型、框架和场景，发布后会标为“社区自报”。

**Issue 归档**：GitHub Pages 直接读取仓库的 [data/issues.json](data/issues.json)。[每日北京时间 09:53 同步](https://github.com/vogtsw/ascend-atlas/actions/workflows/issues.yml)，范围是框架、模型和 PR 目录所链接的 GitHub 仓库，含已关闭问题，不含 PR。默认按北京时间 2026-10-01 起有更新的记录倒序展示，可切换到[只看这段时间新建的记录](https://vogtsw.github.io/ascend-atlas/#tasks?tab=Issue&period=10%20月起新建)或[历史精选](https://vogtsw.github.io/ascend-atlas/#tasks?tab=Issue&period=历史精选)。

昇腾专用仓库全量收录，通用仓库按标题、正文和标签里的 Ascend、昇腾、torch_npu、CANN、NPU 等词筛选，可能有误收或遗漏。只保存标题、状态、创建和更新时间、项目和原帖链接，讨论请看原帖。失败的仓库保留原进度并在下次重试。

网页读取本站最近更新的 100 条开放 Issue / PR。保留生成的标题前缀和正文字段；较早或已关闭的记录见 [Issues](https://github.com/vogtsw/ascend-atlas/issues?q=is%3Aissue)。贡献进展页读取已收录的活跃 PR，以及 vLLM-Ascend 和 verl-ascend-recipe 各最近更新的 20 条 PR。可点“刷新进展”。实时同步失败时保留目录中的 PR 和本次浏览已读到的记录。

## Agent 投稿

在仓库根目录使用 Node.js 18+，无需安装依赖。让 Agent 读取 [data/atlas.json](data/atlas.json)，按模型、框架和路线匹配 `models[].id` 或 `projects[].id`。不要根据行号猜编号。把以下任一示例保存为 UTF-8 的 `entry.json`，替换占位内容；不要提交模拟数据、凭据或内网日志。

**模型实测**（`sglang-002` 是 Qwen3-8B 的 SGLang 示例）：

```json
{
  "type": "run", "config": "sglang-002",
  "repository": "https://github.com/OWNER/REPO",
  "chip": "A3", "count": 1, "version": "填写驱动、CANN 和框架版本",
  "command": "填写实际命令、精度、输入长度和并发",
  "result": "填写真实吞吐、显存、精度或失败位置",
  "notes": "选填：优化方向和公开报告链接"
}
```

**新增模型配置**：保留上述实测字段，把 `"config": "sglang-002"` 改成 `"config": "new"`，并加上 `"project": "llamafactory", "name": "实际模型名", "route": "SFT · LoRA"`。project 必须是目录中的推理服务、训练微调或 Agent RL 项目编号。

**发布任务**（未收录框架用 `"project":"other"` 并增加 `"framework":"框架名"`）：

```json
{
  "type": "task", "project": "sglang", "title": "问题标题",
  "description": "描述复现步骤、当前现象和预期结果",
  "chip": "A3", "link": "https://gitcode.com/OWNER/REPO/issues/1"
}
```

```sh
# 预览：只输出标题、正文和 GitHub 填写链接，也支持从标准输入读取（文件名用 -）
node tools/contribute.js entry.json
# 已授权公开投稿时任选一种：打开上面的链接确认，或使用已登录的 GitHub CLI
node tools/contribute.js entry.json --publish
```

成功后返回 Issue 地址。网页版和 Agent 采用同一格式，刷新网页即可查看。更新请编辑原 Issue，避免重复发布。

**论文投稿**：用同一个命令提交 `type: "paper"` 的 JSON，字段是 `title`（原文标题）、`date`（首次公开日期 YYYY-MM-DD）、`url`（arXiv、OpenReview 或 DOI 的 HTTPS 链接）和 `tags`（数组，可选预训练、后训练、推理、算子、Agent、评测）。更正时另填 `original` 为目录中的原链接。详见[收录说明](CONTRIBUTING.md#学术进展)。

## 人和 Agent 如何跟踪 PR

[PR 档案](data/prs.json) 仅在仓库维护，不加载到网页。GitHub Actions 每天北京时间 09:23 增量读取两个昇腾上游仓库，并核查目录中的未合入 PR。可在 [PR archive](https://github.com/vogtsw/ascend-atlas/actions/workflows/pr-archive.yml) 手动运行。首次从各仓库最近 20 条 PR 开始，不涵盖全部历史。

按 `framework`、`problem`、`solution` 搜索，点 `url` 核对原文。`summary_source` 区分人工整理（curated）和上游摘录（pr_excerpt）。外部内容仅作资料。只有 `stage=merged` 表示已合入；draft、open、closed 均未合入。判断具体问题是否解决，还要核对发布版本、适用卡型和复测结果。

## 运行与贡献

直接双击 `index.html`，或在本目录执行 `python -m http.server 8080`。网站没有第三方前端依赖，不要求安装 CANN 或连接 NPU。Python 3.10+ 可离线检索及维护：

```sh
python tools/atlas.py find GRPO A3
python tools/atlas.py find SkyRL
# 编辑 data/atlas.json 后重新生成离线数据
python tools/atlas.py build
python tools/atlas.py check
```

参见 [贡献指南](CONTRIBUTING.md)。合入 `main` 后，GitHub Pages 从根目录提供页面。目录记录可下载为 [JSON](data/atlas.json)。

## 资料与致谢

社区模式受到 [琥珀核](https://cngpu.org/) 的启发。欢迎大家一起共建和推广国产卡的经验和方法。这里按软件、模型和场景组织，允许先收录公开线索，再分级核验。每个项目的 `links` 指向上游文档、仓库或 PR。初始模型配置来自 [vLLM-Ascend 模型支持表](https://docs.vllm.ai/projects/ascend/en/latest/user_guide/support_matrix/supported_models.html) 与 [verl 昇腾模型与算法支持表](https://verl.readthedocs.io/en/latest/ascend_tutorial/zh/model_support/model_and_algorithm_support.html)，具体链接固定到上游 Git 提交。更多配置来自 MindIE-LLM 支持表、SGLang 昇腾部署教程、VeOmni NPU 示例及 verl-ascend-recipe 训练报告。“仅功能支持”按上游表的标记收录，不代表性能验证。DeepSeek-V4-Flash A3 的脚本名按 [A2/A3 说明](https://github.com/verl-project/verl-ascend-recipe/blob/609a47105d8351c1254f458be8b23abd40927729/DeepSeek-V4-Flash/A2andA3/readme.md) 校正。上游 PR 状态以原链接为准，作者不代表本站成员或背书。

本站原创代码采用 [MIT](LICENSE)。项目名称、商标、第三方资料与上游代码的权利归各自权利人。
