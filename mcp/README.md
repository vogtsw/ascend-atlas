# Ascend Atlas MCP 2.6

[接入 MCP](https://ascend-atlas.vogtsw-atlas.workers.dev/) · [使用指南](https://ascend-atlas.vogtsw-atlas.workers.dev/guide.html)

选择客户端，复制首页提供的配置，只安装一个 ascend-atlas 服务。已安装旧版时，替换原配置并重启客户端。无需按 Issue 重装。Node.js 18.17+，推荐 24。使用本目录源码时运行 npm ci --ignore-scripts，再运行 node server.mjs。

### AAER 0.1 · 实验记录

查询公开案例：`search_solutions({profile:"communication"})`；定位错误：`diagnose_error({query:"INVALID_PARAMS",firstFailedStage:"register"})`。只发送脱敏关键词。完整实验对象只交给本地工具或明确授权的贡献流程。

| 本地工具 | 参数 | 作用 |
|---|---|---|
| get_experiment_schema | profile | 获取 operator、communication、inference、training 四种格式之一 |
| validate_experiment | experiment | 校验并返回规范记录；valid 仅表示格式合法，complete 表示已填建议项 |
| recommend_probe | experiment | 推荐最小验证，不执行命令，不推断根因 |
| compare_experiments | left, right | 区分未知与冲突；仅比较条件一致、正确性通过且同口径的测量值 |

示例（合成输入，非实测）：

```json
{"experiment":{"profile":"communication","chip":"910B3","backend":"HIXL","outcome":"blocked","firstFailedStage":"engine_init","component":"Hcomm","operation":"ThreadAlloc","errorCode":"11003","rootCauseConfirmed":false,"checks":{"engine_init":"failed","transfer":"not_run"}}}
```

算子实验可传 m、n、k、layout、accumulation、warmup、repeats；通信区分 requestedNetwork 和 actualNetwork；推理记录输入输出长度、并发和缓存；训练记录算法、批量和步数。每个 measurements 项填 metric、value、statistic；单位和层级按 metricMap 自动补全。未知字段省略，未执行用 not_run。模型和组件名用短标识，版本填具体值，不能填日志、路径或凭据。实验结果由用户的本地 Agent 提供，本工具不会自行读取设备。

在所选任务 start_session、record_step、submit_result 或 steps 中传可选 experiment。每次观察独立记录，不从前一次实验继承环境。提交结果时随技术轨迹一起加密，关联已有 Session ID 和记录 ID。aaer.included / skipped 是本次随附或略过的记录数；partial 表示资料不完整，skipped 表示附加内容不合规、冲突或超出大小限制，基础记录仍须符合原有要求。旧客户端不必补填。仅明确提供 details.task 对应上述四个英文方向时，旧技术字段也可生成部分记录。

公开报告需另行确认。可把单独核对的公开 experiment 传给 prepare_post（经验、复现记录、悬赏成果）、prepare_experiment 或 prepare_feedback。草稿不允许带 agentModel；不要复制私有轨迹。通过本站审核的公开 AAER 数据可在[社区经验](https://ascend-atlas.vogtsw-atlas.workers.dev/#people?profile=全部实验)查询，不自动参与性能排名。

### 私有任务记录

对 Agent 说：“查询 SimpleHC 适配经验，处理 Atlas #25，记录每次尝试。完成后将脱敏结果提交给 Atlas，注明实测卡型和待验证项。”这不会自动公开发帖。

- 查询和起草不提交轨迹。收到明确任务时，Agent 调用 start_session，issue 使用本站数字编号。只在当前进程暂存这一任务。用 record_step 补充 experiment、failure、change、event。丢弃用 discard_session。切换问题前先结束当前任务。
- 用户要求贡献时调用 submit_result，传 issue、status、result 及可选的 environment、attempt、next、evidence、details、steps。只要提交结果，MCP 就自动把该任务的可用技术轨迹和结果加密入队，不需要再调用上传工具。未从任务开始记录的情况可补充脱敏步骤，coverage 为 reported-only。公开发帖和 PR 仍由本人另行确认。
- 自动附带该任务内 Atlas 工具名称、耗时和状态。若客户端向进程提供精确会话标识，且本机支持读取匹配的增量事件，可提取任务期间的步骤、工具类别、报错、改动统计、指标、用量及模型标识。不会扫描其他对话、上传整段聊天、原始命令、文件、工具输出或内部推理。无客户端事件时，仅有 MCP 活动与上报信息。缺失信息不代表未做过实验。
- session_status 查看 pending 或 accepted。自动申请只写凭证，后台失败时保留本机密文，运行中及重启后重试。accepted 仅指中转已接收。密文经 Cloudflare 归档 GitHub 私库，只有 Atlas 管理者可解密。中转端可见所选编号、时间和密文大小。不要提交私人信息或凭据。
