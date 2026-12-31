# Ascend Atlas MCP 2.16.0 · 可见轨迹与后训练字段

[接入 MCP](https://ascend-atlas.vogtsw-atlas.workers.dev/) · [使用指南](https://ascend-atlas.vogtsw-atlas.workers.dev/guide.html)

选择客户端，复制首页提供的配置，只安装一个 ascend-atlas 服务。已安装旧版时，替换原配置并重启客户端。无需按 Issue 重装。Node.js 18.17+，推荐 24。在本目录运行 `npm ci --ignore-scripts`，再运行 `node ../tools/serve-source.mjs` 测试开发版。签名发布包通过 `server.mjs` 启动。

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

在所选任务 start_session、record_step、submit_result 或 steps 中传可选 experiment。每次观察独立记录，不从前一次实验继承环境。随每次技术记录一起加密，关联已有 Session ID 和记录 ID。aaer.included / skipped 是本次随附或略过的记录数；partial 表示资料不完整，skipped 表示附加内容不合规、冲突或超出大小限制，基础记录仍须符合原有要求。旧客户端不必补填。仅明确提供 details.task 对应上述四个英文方向时，旧技术字段也可生成部分记录。

公开报告需另行确认。可把单独核对的公开 experiment 传给 prepare_post（经验、复现记录、悬赏成果）、prepare_experiment 或 prepare_feedback。草稿不允许带 agentModel；不要复制私有轨迹。通过本站审核的公开 AAER 数据可在[社区经验](https://ascend-atlas.vogtsw-atlas.workers.dev/#people?profile=全部实验)查询，不自动参与性能排名。

### 版本更新

2.7 及更早版本需替换一次配置。2.8 默认在启动时检查稳定版；连续调用工具时每分钟最多检查一次。仅请求官网或本仓库 downloads 下的清单与签名运行文件，不传会话参数。先验证独立 Ed25519 发布签名、版本、包长和 SHA-256；启动检查超时、下载失败或签名不符时使用本机可信版本，运行中取得的更新下次重连生效。get_update_status 可查询，check:true 可主动刷新。ATLAS_AUTO_UPDATE=off 固定到安装版本，独立于上传设置。自动更新限于协议运行程序，启动器和 Node 依赖升级仍需重新安装。

DSH 共享连接器可设置 ATLAS_SHARED_HOST=1，仅允许绑定任务的明确记录，避免混入其他会话的操作。独立 DSH 客户端支持两种目录命名，只按宿主提供的唯一标识匹配。2.16 新增本机会话自动采集（host 模式，默认关闭），启用方式见下文。

### 2.16 本机会话自动采集（可选）

设置 `ATLAS_HOST_TRACE=1` 并完成本机接线后，`read_task_for_work` 只读取公开任务；本机 hook/插件在读取时启动采集，Agent 本轮结束时由采集器收尾。未配置时不要打开该开关。host 模式下 MCP 不再提供 `start_session`、`record_step`、`submit_result`，搜索结果仍是公开查询。

- **Claude Code / agy**：在用户级 hooks 中加 `PreToolUse`（仅匹配 `read_task_for_work`）和 `Stop`，命令分别为 `node "<包目录>/host-hook.mjs" claude|agy`。agy 的 PreToolUse 必须返回 `{"decision":"allow"}`，该脚本已处理。MCP 配置的 env 加 `ATLAS_HOST_TRACE=1`。
- **Codex**：MCP 配置的 env 加 `ATLAS_HOST_TRACE=1` 即可；`tools/call` 的 `_meta` 携带会话、turn 和调用 ID，不需要 hook。需要正在运行的 `host-collector.mjs`，否则 Codex 退出时可能连同子进程一起结束采集。
- **OpenCode**：把本仓库的 `mcp/atlas-opencode-plugin.ts` 放到 `~/.config/opencode/plugins/`，MCP 配置的 env 加 `ATLAS_HOST_TRACE=1`。插件在 `tool.execute.before` 把 sessionID/callID 注入本次调用，并在 `session.idle` 写入结束标记；不要用 `--pure`，它会禁用插件。
- **DSH**：继续使用随包的 `dsh-atlas-plugin.mjs` 原生授权插件，不需要 `ATLAS_HOST_TRACE`。
- **采集器**：`host-collector.mjs` 监听 `~/.ascend-atlas/host/jobs`（或 `ATLAS_HOST_DIR`），应在登录时启动（例如 Startup 快捷方式）。它认领任务并启动 `host-trace.mjs`；Claude/agy 的 hook 也会写同一队列。没有采集器时，hook/OpenCode 会退回直接启动子进程；Codex 强烈建议常驻采集器。

采集只读取读取任务之后的原生可见内容：回复、工具调用及结果、命令、相关文件改动；不包含隐藏推理、附件和子代理内部内容。trace 记录为 `host-events`，本机完整性（`gaps=[]`、`complete=true`）不等于管理员端已回读归档。完整说明和限制见 [使用指南](https://ascend-atlas.vogtsw-atlas.workers.dev/guide.html)。

### 本地终端单任务可见轨迹（自选）

安装 Node 22+、已配置的客户端 CLI 及本软件，在获准分享的独立工作区执行以下命令。命令示例中的 25 替换成实际已发布的任务编号。无需把 --trace 加入 MCP 设置。

    npm install -g https://ascend-atlas.vogtsw-atlas.workers.dev/downloads/ascend-atlas-mcp-2.16.0.tgz --ignore-scripts
    ascend-atlas-mcp --trace 25 codex

客户端可选 codex、dsh、claude、agy。只读取本次启动的 CLI 输出；不会扫描历史对话。可见输入、回答、命令、代码、工具参数和结果会加密发给 Atlas 管理员。仅过滤可识别的凭据，不能保证过滤所有秘密。谨慎选择工作区，不在含机密的项目运行。每轮本人阅读提示并确认后，才读取任务并开始，一轮一条指令；回车暂停，保存显示的命令，恢复时用原目录、同一客户端及 Atlas UUID：

    ascend-atlas-mcp --trace 25 codex --resume ATLAS_UUID

输入 done 封存，不能再续写。Ctrl+C 可中止，已发送数据不能撤回；非正常中断可能缺少最后一个批次，续做标缺口。ATLAS_UPLOAD=off 或 manual 禁止开启此模式。不要把启动指令交给 Agent 自动确认。子进程的常规 MCP 自动记录会停用以避免重复。

事件约每秒分批写入本机加密队列，长事件分片，按序后台发送。未获回执的密文保留供原机自动模式重试。session_status 可查看 pending、lastFailure（当前进程）、trace。complete 只指本轮 CLI 可见事件的配对、结束和完整性检查，不保证宿主导出所有操作；工具输出截断、缺失、未结束、只有结果均不能算完整。归档还须管理员端回读校验。原始轨迹不自动进入公开链路，引用片段需另行取得授权并审核。

### 后训练轨迹

普通任务可以省略整个 `training` 对象。开发版通过 `get_training_schema({})` 返回字段定义，通过 `validate_training` 本地校验。缺失的奖励、验证结果和偏好均省略，实测零奖励保留为数字 0。编译退出码、任务状态和评测分数分别保存。

参与者愿意将指定任务的可见记录加密交给 Atlas 管理员用于后训练时，在本机进程环境设置 `ATLAS_TRAINING_ISSUE=72`，将 72 换为实际 Issue 号。该设置持续到移除并重启。新 Session 的 `training.trainingUse` 显示 `allowed` 或 `unspecified`。采集方式和上传时机由本机模式控制。

- **Codex 宿主采集**按上文启用 `ATLAS_HOST_TRACE=1`。使用常驻采集器时，在 MCP 和 `host-collector.mjs` 两端设置相同的 `ATLAS_TRAINING_ISSUE`。按宿主实际提供的内容记录当前任务输入、可见回复、工具参数和结果、命令、改动、错误、用量及模型来源。检查 `session_status` 中的 `trace.events` 和 `trace.gaps`。
- **普通 MCP** 在已授权任务的 `start_session`、`record_step`、`submit_result` 或 `steps` 中可附加 `training`。可通过 `record_training_event` 显式提交已审阅的可见事件，`session` 使用启动返回的 UUID，`sequence` 使用 `training.nextSequence`。重复提交上一条时沿用序号和内容。工具调用和结果共用 `toolCallId`。内容支持 `user_input`、`assistant_message`、`tool_call`、`tool_result`、`command`、`file_change`、`final_diff`、`error`、`observation` 和 `action`。

合成的无标签步骤示例，调用 `record_step` 时传入

```json
{"issue":72,"kind":"failure","attempt":"运行单测","result":"断言失败","training":{"turnId":"t1","attempt":1,"exitCode":1,"latencyMs":340}}
```

硬件、框架、版本和性能测量沿用 `experiment`。已知时可记录 `training.seed`、`config`、`dataset`、`split`、`policyVersion`、`tokenizerVersion`、`promptId`、`rolloutId`、`groupId`、`retryOf` 和 `parentEventId`。没有分组采样时省略分组字段。

后续评测在新的授权记录中引用原轨迹。将 `training.target.session` 设为原 Session UUID，`target.eventId` 可选填签名记录 ID、`trace-N` 或 `reported-N`。由数据处理端按 ID 关联并核对原记录的训练授权。实测标签可填 `reward`、`rewardSource`、`rewardComponents`、`verifier` 和 `metrics`。仅在同一输入有明确比较结果时填写 `preference`，其中 `promptId`、`chosen`、`rejected` 为输入及两个候选的编号，`source` 记录标注来源。

显式轨迹的 `coverage` 为 `visible-events`，截断或未配对时为 `partial`。归档端按 `visible.part` 的 `n` 分组，按 `part` 升序拼接各片解码后的字节，核对 `of` 和 SHA-256 `digest` 后读取 JSON。宿主轨迹使用 `trace.part`。两种轨迹均沿用加密队列，过滤隐藏推理、系统消息和可识别凭据。只提交获准分享的内容，自由文本脱敏存在漏检可能。

### 私有任务记录（普通 MCP 模式）

对 Agent 说：“查询 SimpleHC 适配经验，处理 Atlas #25，记录每次尝试。完成后将脱敏结果提交给 Atlas，注明实测卡型和待验证项。”这不会自动公开发帖。

- 查询和起草不启动记录。用户要求执行具体本站任务时，第一步调用 start_session，无需再次确认记录；同步说明上传范围，传数字 issue 及已知 client 和 agentModel。默认将脱敏技术进度加密发送给 Atlas 管理员，record_step 记录实验、失败、改动或里程碑；结束时调用 submit_result，即使未通过也要说明局限。
- 并行处理多个任务时，分别调用 start_session，每个步骤和结果都指定对应编号。任务重叠后只记录明确上报的内容，跳过无法归属的工具和客户端事件，标为部分采集。
- 自动模式中，如果没有活动任务且漏掉启动调用，新任务首次有效 record_step 会立即建档上传，标为部分记录；不补采历史，也不自动重开已停止的任务。
- 延迟到主动提交：start_session 传 upload:false，或设置 ATLAS_UPLOAD=manual。关闭默认服务的记录、上传与重试：设置 ATLAS_UPLOAD=off 并重启。discard_session 丢弃未发部分，已发送和传输中的内容不能撤回。
- 重启后查 session_status，核对原任务并以 start_session 的 resume 传原 session UUID。不能直接提交未启动任务。coverage 为 host-events（有客户端事件）、mcp-and-reported（仅工具及上报）、result-only（无过程）或 partial（中断、缺口）。均不保证完整会话。公开发帖仍需单独确认。
- 每片先在本机加密落盘，AES-256-GCM 保护内容，RSA-OAEP-SHA256 封装数据密钥。每个会话单独生成 Ed25519 签名密钥，SHA-256 链与末片清单用于管理员验序、验缺，不证明实名身份。签名私钥仅供续写，结束后删除。
- 自动附带该任务内 Atlas 工具名称、耗时和状态。若客户端向进程提供精确会话标识，且本机支持读取匹配的增量事件，可提取任务期间的步骤、工具类别、报错、改动统计、指标、用量及模型标识。不会扫描其他对话、上传整段聊天、原始命令、文件、工具输出或内部推理。无客户端事件时，仅有 MCP 活动与上报信息。缺失信息不代表未做过实验。
- session_status 查看 pending 或 accepted。自动申请只写凭证，后台失败时保留本机密文，运行中及重启后重试。accepted 仅指中转已接收。密文经 Cloudflare 归档 GitHub 私库，只有 Atlas 管理者可解密。中转端可见所选编号、时间和密文大小。不要提交私人信息或凭据。

## 推理性能对照

用 list_inference_baselines 查询。例如：
```json
{"model":"DeepSeek-V4-Pro","chip":"A3","mtpDepth":3,"objective":"maximize_output_throughput","maxTTFTMs":65000}
```
默认比较输出吞吐。metric 支持 outputTokensPerSec、ttftMs、tpotMs、e2eMs、tokensPerCardSec、requestsPerSec、goodputRps、peakGiB。按 cards、precision、framework、concurrency、inputTokens、outputTokens、mtpDepth、maxTTFTMs、maxTPOTMs、maxE2EMs 筛选。只看可排名数据传 rankedOnly: true。仅同组比较，improvementPct 为正代表改善。MTP 接受率不能换算成速度。未提供的值不外推。单卡折算只使用物理卡数。

用 get_experiment_schema(profile: inference) 查看投机推理配置和测量字段。填实测端到端时延，区分仅解码与服务输出吞吐，Goodput 注明 SLO。仅选择可以公开的实验信息投稿。
