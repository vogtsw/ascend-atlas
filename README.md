# 昇图 · Ascend Atlas

[打开适配图谱](https://vogtsw.github.io/ascend-atlas/) · [模型矩阵](https://vogtsw.github.io/ascend-atlas/#models) · [共建任务](https://vogtsw.github.io/ascend-atlas/#tasks) · [上游贡献者](https://vogtsw.github.io/ascend-atlas/#people) · [提交线索](https://github.com/vogtsw/ascend-atlas/issues/new/choose)

一个面向昇腾开发者的独立开源目录。查一个项目能跑什么，沿公开证据找到维护它的人，或从一项可复现的任务开始贡献。不代表设备厂商或所列上游项目。

| 我想知道 | 从这里开始 |
| --- | --- |
| 某个框架是否已有适配？ | [项目图谱](https://vogtsw.github.io/ascend-atlas/#projects) 选择推理服务、训练微调、Agent RL、算子开发或环境与调度，点进项目看范围与来源。 |
| Qwen4 在 A3 上的推理支持到哪一步？ | [Qwen4 + A3](https://vogtsw.github.io/ascend-atlas/#models?q=Qwen4&chip=A3) 查看上游状态、教程与具体硬件。 |
| 找 A3 上的 GRPO 脚本 | [GRPO + A3](https://vogtsw.github.io/ascend-atlas/#models?q=GRPO&chip=A3) 对照模型、后端和配方。 |
| 分享我的模型跑分或失败记录 | 在[模型矩阵](https://vogtsw.github.io/ascend-atlas/#models)点对应配置的“＋ 分享实测”，填写仓库、卡型、复现命令与结果，在 GitHub 确认发布。可筛选[有社区实测的配置](https://vogtsw.github.io/ascend-atlas/#models?status=有社区实测)。 |
| 哪里还缺验证？ | [Agent RL 待验证](https://vogtsw.github.io/ascend-atlas/#projects?tab=Agent+RL&status=待验证) 先查已有实现，再从 [共建任务](https://vogtsw.github.io/ascend-atlas/#tasks) 认领。 |
| 谁在做相关优化？ | [公开 PR 作者](https://vogtsw.github.io/ascend-atlas/#people) 按项目、用户名、PR 编号检索，查看原始讨论与合入情况。 |

## 读懂记录

- 项目有适配，不保证所有模型、芯片和功能都可用。模型矩阵一行是一项来源配置，同一模型可以有多条。硬件保留原始标记，不自动推断 A2 与 910B 等名称的等价关系。
- “待验证”表示公开证据不足。“待适配 / 待优化”是本站建议的工作方向，认领前请核查上游和现有 Issue。草案、关闭与合入分开。
- “真机复现”只收录经过社区审核、带硬件版本、复现命令和可核验结果的记录。项目收录、PR 合入、仿真或配方均不自动计作实测。
- 目录是版本化快照。首次打开模型或任务页时，浏览器读取本站最近更新的 100 条开放 Issue / PR，从中识别认领与模型自报。自报未经独立复核，不计入真机复现。较早和已关闭的记录见 [Issues](https://github.com/vogtsw/ascend-atlas/issues)。
- 首次打开贡献者页时，浏览器核对快照中草案和评审中 PR 的状态，并从 vLLM-Ascend 和 verl-ascend-recipe 各取最近更新的 20 条 PR。按 PR 地址去重，排除机器人账号。这是部分上游动态，并非完整贡献名单。
- 可点击“刷新进展”重查。实时结果只在当前页面中保存，不会写回仓库。未联网或 GitHub 限流时可查看已有记录。没有后台定时抓取。

问题与建议：[947254956@qq.com](mailto:947254956@qq.com)。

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

社区模式受到 [琥珀核](https://cngpu.org/) 的启发。欢迎大家一起共建和推广国产卡的经验和方法。这里按软件、模型和场景组织，允许先收录公开线索，再分级核验。每个项目的 `links` 指向上游文档、仓库或 PR。初始模型配置来自 [vLLM-Ascend 模型支持表](https://docs.vllm.ai/projects/ascend/en/latest/user_guide/support_matrix/supported_models.html) 与 [verl 昇腾模型与算法支持表](https://verl.readthedocs.io/en/latest/ascend_tutorial/zh/model_support/model_and_algorithm_support.html)，具体链接固定到上游 Git 提交。DeepSeek-V4-Flash A3 的脚本名按 [A2/A3 说明](https://github.com/verl-project/verl-ascend-recipe/blob/609a47105d8351c1254f458be8b23abd40927729/DeepSeek-V4-Flash/A2andA3/readme.md) 校正。上游 PR 状态以原链接为准，作者不代表本站成员或背书。

本站原创代码采用 [MIT](LICENSE)。项目名称、商标、第三方资料与上游代码的权利归各自权利人。
