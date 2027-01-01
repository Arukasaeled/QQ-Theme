# 好友委托与文件审核

Beta 9 的委托以一份明确的文本授权为单位。B 保留原生会话和原件，A 主动选用自己机器上的规则工具或已配置的本机模型。双方须处于有效好友关系。授权独立于共享会话，角色、工作区关联或群成员身份均不能替代授权。

| 入口 | 作用 |
| --- | --- |
| [Delegation.tsx](../desktop/src/qq/Delegation.tsx)、[发起表单](../desktop/src/qq/DelegationForm.tsx)、[审核](../desktop/src/qq/DelegationReview.tsx) | 桌面交互、基准与 Diff |
| [主进程](../desktop/main/qq-delegation.ts)、[副本执行器](../desktop/main/qq-delegation-engine.ts) | 系统选文件、授权重查、独立执行、冲突与写回 |
| [003.sql](003.sql)、[tasks.mjs](tasks.mjs) | 存储、状态转换、限权、检查和审计 |
| [服务测试](tests/tasks.test.mjs)、[文件测试](../desktop/tests/qq-delegation.test.mjs)、[浏览器夹具](../desktop/tests/qq-delegation-browser.mjs) | 分别检验协议、实际磁盘变化及界面路径 |

## 使用

1. **B 发起。** 打开本机普通结构化会话，点标题栏「共享」后进入「委托 → 发起委托」。选好友、任务说明、验收条件和有效期。默认不带历史。可勾选当前已加载并通过原有筛选的最多 8 条正文。用系统对话框选择 1–8 个普通 UTF-8 文本文件，合计不超过 64 KiB。展开逐个核对内容及 SHA-256。确认收件人和隐私后发送。
2. **A 决定。** 在「好友 → 委托」查看任务、文件名、工具和期限。可以拒绝，或选择获准的本地工具、单次时限和适用的模型输出上限。接受后才能下载文件正文与所选会话文本。打开授权范围核对内容，再主动点「运行独立副本」。
3. **A 回传。** 查看本机候选、检查结果和 Diff，修改成果摘要后确认回传。未提交候选只在当前窗口内存中，离开页面后可能需要「重置执行」并手动重跑。被取消、撤销、过期或被新轮次替代的执行不能上传。
4. **B 审核。** 对每个变更选择「选择原件并应用」或「拒绝此文件」。系统要求重新选择同名、同基准文件，随后再次显示绝对路径与摘要。先保存编辑器内的更改并确认是预期的原件。应用前服务和 B 的本机均重算文本检查。冲突保留现有文件，在审计中记录。写入结果未知时等待 15 秒再只读核对，禁止盲目重发。
5. **继续协作。** 尚未逐项决定时可拒绝全部或「继续委托」。续轮使用同一授权、截止时间和基准，清除上一轮结果并要求 A 重新接受。已应用部分文件或原件有漂移时，用新文件重新发起。B 可撤销后续访问，A 可在回传前取消。撤销不会回滚已应用的改动。

同一批最多可派给 8 位好友。每位独立选择 Agent 和执行条件，分别回传，B 按批查看待审与已应用数。针对同一份原件的第二个结果会重新比对基准。没有自动合并、自动执行项目脚本或远程终端。可以给同一好友另发独立委托，让其选择其他工具。任务只回到 QQ 委托面板，原生对话历史不自动追加。原窗口尚能定位本地 Session 时可从任务返回来源。

## 执行边界

- 内置 `trim` 去除行尾空格和制表符，`json` 格式化合法 JSON 并保留数字字面量、转义、重复键及顺序，`replace` 由 A 填写全体文件中恰好出现一次的普通字符串和替换文字。它们实际处理磁盘副本，不调用模型，不产生模型用量。`trim` 可能改变 Markdown 的硬换行语义，应检查差异。
- 可选 `llama` 仅走 A 主机的 `http://127.0.0.1:<port>/completion`。A 在自己的隔离进程环境中设置 `QQ_TASK_LLAMA_PORT` 为 1024–65535 整数，`QQ_TASK_LLAMA_MODEL` 为本地别名，限制 1–48 个英数字、点、下划线或短横线。未配置时无法选择。必须自行确认该端口由受信的离线 llama.cpp 进程独占。不要连接收费网关、转发器或使用个人凭据。名称来自本地设置，不能认证模型。桌面不启动模型、不下载权重、不读取个人令牌。使用前应核对模型许可与数据处理约定。
- B 须先允许本机模型，A 再选择模型执行并通过系统确认。发送任务说明、验收要求、核准的上下文和文件文字。请求固定 `stream=false`、`cache_prompt=false`、`temperature=0`，`n_predict` 为 A 设定的 32–8192。设定的 5–300 秒时限和输出限制按每次主动运行计，重跑需要重新确认。仅解析 `content` 中的 `{"changes":[{"name":"原文件名","text":"修改后全文"}]}`。拒绝陌生文件、超限和缺失的用量回报。输出 Token 以服务报告的 `tokens_predicted` 为准，另采集 `tokens_evaluated`。只展示执行方报告，未验证模型账号、实际计费、合同、输入额度或是否命中缓存。中断请求不能保证外部模型进程已停止计算。
- 副本由独立临时目录中的编号文件组成，远程文件名不参与本机路径拼接。结束时清理运行副本。崩溃、系统缓存、日志、截屏、备份或 A 已下载的副本无法远程收回。同一系统用户和管理员仍能访问本机数据。未提供对不可信桌面的进程沙箱，也不能证明 A 在自己设备上只使用了所声明的工具。执行结果和用量由 A 提交。B 仍需人工核对差异、验收条件和潜在的可执行内容。
- 只允许 `txt md json csv ts js tsx jsx py css html yaml yml sql rs java go toml xml vue` 等列入代码白名单的普通文件。拒绝 UNC、符号链接、硬链接、同批重复文件名、受限路径、部分凭据特征和隐藏控制字符。自动检查不能识别所有秘密。服务端能读授权内容，传输通过独立社交服务的 HTTPS。请勿提交密钥、配置、个人信息或其他人的未授权数据。
- B 的本地文件选择以系统对话框为准。服务不持有路径，也不能判断两个同名同内容文件是否来自同一路径。应用用同目录独占临时文件、刷新、重新检查原件、替换和读回。仅支持有权限替换的普通文本。替换可能改变文件元数据、ACL 或附加流。外部程序在最后一次核对与替换之间同时改写仍有竞态，请避免并发编辑。没有跨多文件事务。时间戳依据服务端毫秒时间，应用还检查本机时钟。
- 宿主仅向受信窗口开放受限操作。断开账号时中止活跃工作。运行中约每两秒重查授权，网络失效时停止等待，提交和应用均需重新鉴权。服务端限制并发执行槽，长运行遇到身份轮换或断网可能需要 A 手动重置。确认中的单文件写入会暂时阻止同一任务主动撤销，最长 15 秒。拉黑和删好友直接终止委托。撤销能阻止新的授权请求，不能撤回已获准并正在提交的本机操作。

## 在 WSL 中执行规则工具

A 可以在自己的 Windows 测试进程环境里显式设置 `QQ_TASK_WSL`。值为本机已安装且受信的 WSL 发行版名称，例如 `Ubuntu-24.04`。请在启动隔离桌面进程前设置。接受委托后，在「本次执行环境」选择该发行版，再点「运行独立副本」。默认仍用 Windows。未配置、不可用、结果不一致或超时均不自动改用另一环境。桌面不会枚举、安装或更新发行版。

[固定处理器](../desktop/main/qq-delegation-wsl.ts)仅支持 `trim`、`json` 和 `replace`。桌面通过系统目录中的 `wsl.exe` 以 `--cd /tmp --distribution <已配置名称> --exec /usr/bin/python3 -I -S -B` 运行内置代码，无交互式 Shell。标准输入只传核准的文件文本、工具类型和适用的精确替换内容。不会传路径、文件名、会话正文、任务指令、模型参数、个人凭据或其他宿主环境变量。副本在 Linux 的 `/tmp` 创建为匿名临时文件。宿主逐字节核对返回内容，再执行通用验收检查。该路径不执行委托中的代码或命令，不访问 WSL 项目目录，不自动打开网络连接。

WSL 与 Windows 共用一台物理机。WSL 发行版本身应由 A 管理，系统启动行为与发行版设置由本机控制。此功能不会把工作区关联变成目录授权，不提供任意原生 Agent 的 WSL 启动、远程主机执行或项目环境迁移。发行版名称只在本机显示。默认摘要标明 WSL，A 可编辑，不能作为第三方执行证明。

## 状态与表

~~~mermaid
flowchart LR
  B["B 的 Session 与原件"] -->|选择并预览| O["offered"]
  O -->|A 选 Agent| A["accepted"]
  A -->|主动运行| R["running"]
  R -->|本机检查| P["ready"]
  P -->|A 审核并回传| S["submitted"]
  R -->|重置| A
  P -->|丢弃| A
  S -->|新要求，旧候选失效| O
  S -->|B 逐文件审核| D["done"]
  D -->|撤销或到期| X["清理内容，保留审计"]
  O -->|拒绝| X
  S -->|拒绝或撤销| X
  A -->|取消| X
~~~

`delegations` 每份任务含批次、委托人、执行人、时间、状态、轮次、授权快照、执行计划、执行代次和候选。`task_decisions` 按轮次和候选文件下标记录写入决定，待核对和终态均有唯一约束。`task_audit` 保存递增序号、任务、轮次、操作者、操作、文件下标与时间，不记录文件内容、凭据或本地路径。到期、拒绝、取消及撤销清除在线库中的标题、文件、计划和结果。已完成任务在到期或撤销前双方仍可查看。状态列表优先列出进行中的任务，最多 150 条。单个任务展示最近 100 条操作。批次请求和审核请求请使用新 UUID。

## API v1

全部沿用[服务登录、HTTPS 与 WSS 失效通知](README.md)。`state` 返回 `tasks` 摘要，`taskget` 获取授权详情。除创建和读取外均需任务 `id` 与当前 `revision`。实际消息字段见[桌面类型](../desktop/src/qq/delegation-types.ts)。所有角色由会话确定。

| POST 操作 | 输入及权限 | 返回或行为 |
| --- | --- | --- |
| `taskoffer` | B 传 `request,peers,title,instruction,criteria,seconds,tools,checks,expected,context,files`。期限 30 秒至 7 天。每个文件含 `name,text,base`，base 为原始 UTF-8 文本的 SHA-256 小写十六进制。 | `ids,batch`。整批事务提交，相同请求与内容可复查，冲突拒绝。 |
| `taskget` | B 或 A 传 `id`。 | 元数据、授权快照、执行计划、执行代次、结果、决定及审计。A 接受前隐藏文件和正文。 |
| `taskact` | A 用 `op=accept` 和 `plan={agent,model,tokens,seconds}`，或 `decline,cancel,start,reset,ready`。 | `start` 返回 `execution,runUntil`。`reset,ready` 须带当次 execution。 |
| `taskact` | B 用 `revoke,reject,revise,rejectfile,conflict`。 | 续轮另传 `feedback`，最多 20 轮。逐文件决定需 `item,request`。 |
| `taskresult` | A 从 ready 提交 `execution,result`，含修改后文件、所有原件的逐项检查、摘要与实际可用用量。 | 服务重算非空、JSON 语法、行尾空白及精确包含检查。允许回传失败信息，失败禁止应用。相同结果重试不生成重复记录。 |
| `taskapply` | B 传 `item,request,base`。 | 审核决定落库并返回一次有效的 `deadline`。重复请求拒绝。 |
| `taskfinish` | B 传 `item,request,outcome`。 | 记录 `applied,observed,conflict,error`。`observed` 表示事后核对一致，不证明原写入者。 |
| 桌面 `tasklocal` | 仅本机受信 IPC 的 `pick,config,run,interrupt,apply,reconcile`。 | 不提供同名网络执行接口。拒绝任意路径、命令、网络地址和工具参数。 |

`checks` 至少包含 `nonempty`。`contains` 对每个文件检查同一段 `expected`。服务端和 B 的本机分别验证结果文本，格式和检查通过仍不代表业务正确。多个设备共享同一任务和审核状态；未提交候选、原件路径和 Session 来源映射不跨设备同步。

## 复测

从源码仓库根目录执行。需要 Node 24。浏览器验证另需已打补丁的 1.4.326 独立构建树、其依赖和本机 Chrome。

~~~powershell
node --test social/tests/tasks.test.mjs desktop/tests/qq-delegation.test.mjs
$env:ORCA_CHECKOUT = (Resolve-Path ../Local/Build/orca-qq-beta9).Path
node desktop/tests/qq-delegation-browser.mjs
~~~

已在单机 Ubuntu-24.04 WSL2、Python 3.12 上运行[规则工具专项](../desktop/tests/qq-delegation-wsl.mjs)，三种转换结果均与 Windows 一致，原件未改，错误 JSON 和预取消未生成候选。在具备同等条件的独立 PowerShell 中可手工复测。最后两行使浏览器用例主动选择配置的 WSL。

~~~powershell
$env:QQ_TASK_WSL = 'Ubuntu-24.04'
node desktop/tests/qq-delegation-wsl.mjs
$env:ORCA_CHECKOUT = (Resolve-Path ../Local/Build/orca-qq-beta9).Path
$env:QQ_QA_TASK_WSL = '1'
node desktop/tests/qq-delegation-browser.mjs
~~~

浏览器夹具使用临时 SQLite、隔离测试主体、预选的测试文本和真实文件处理器。此项不验证官方账号、真实 Electron IPC、系统文件选择框、跨物理设备或模型计费。真实联验需两位账号持有人在隔离客户端通过官方登录，不得把协议主体、规则任务或模型别名当作身份及账单证据。
