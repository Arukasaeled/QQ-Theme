# 自托管社交库维护

[服务与证书](README.md) · [私聊与群组](COMMUNITY.md) · [任务审核](TASKS.md) · [加密信件](SEALED.md) · [云端迁移](CLOUD.md)

[维护工具](maintenance.mjs)只处理自托管服务的 SQLite 文件。它在本机执行，不需要账号登录或网络。Cloudflare Durable Object 的导出、导入和配额另见云端迁移说明。

## 数据边界

**备份是未加密的 SQLite 文件。** 文件含账号主体、好友关系、设备公钥、普通消息、附件、动态、共享投影、任务材料和审计记录，可能含用户主动发出的敏感数据。备份保留快照时的设备授权。切勿把备份直接作为运行库，切勿放入源码、分发包、公共共享盘或普通同步目录。按数据所有者批准的保留期限和加密存储策略管理历史副本。在线删除、撤权或过期无法擦除旧备份。

工具不会另外收集桌面 Profile、工作区、模型凭据、签发私钥、TLS 证书与私钥或加密信件解密私钥。恢复社交库无法重建这些资源，也无法恢复服务内存中的登录会话。加密信件仍需原收件设备上的解密密钥。

## 检查与演练

使用 Node 24，在本目录运行。只打开来源可信、由本服务创建的数据库。准备三个由管理员控制的私有本地目录，在 Windows 上建议使用支持硬链接的 NTFS 和加密卷。预先核实目录继承权限和可用空间，避免其他进程在目标目录内创建文件。以下示例路径均需换成本次授权的专用目录。每条命令须成功才继续，PowerShell 可检查 `$LASTEXITCODE` 是否为 0。

~~~powershell
$live = 'D:\QQ-Service\active\social.sqlite'
$backup = 'D:\QQ-Service\vault\snapshot-01.sqlite'
$restored = 'D:\QQ-Service\drill-01\social.sqlite'
node maintenance.mjs status $live
node maintenance.mjs backup $live $backup
node maintenance.mjs status $backup
node maintenance.mjs restore $backup $restored
node maintenance.mjs status $restored
~~~

- `status SOURCE` 在只读事务中检查数据库，无需停服。在线 WAL 库需要能访问同目录的 SQLite 辅助文件。完整性扫描会消耗磁盘带宽，大库宜在低峰运行，长读事务可能使 WAL 增长。
- `backup SOURCE NEW_FILE` 用 Node 内置 SQLite 在线备份 API 固定同一个读视图，包含已提交的 WAL 内容，排除未提交和快照以后的写入。保留原数据版本与设备授权，输出独立单文件。切勿直接复制运行中的主文件。
- `restore SOURCE NEW_FILE` 仅在新副本上按顺序执行服务迁移和过期清理，撤销所有尚未撤销的设备。保留账号映射、关系及快照中仍有效的共享等数据。旧设备公钥保留撤销记录，重新配对需生成新密钥对。复核 `schema` 为当前版本、`counts.activeDevices` 为 0、账号和好友对数与备份相符。到期数据的统计可能变化。

两种写出操作都要求目标父目录已存在，目标文件及同名附属文件 `-wal`、`-shm`、`-journal` 全部不存在。工具在目标目录内建临时目录，核验副本后用硬链接排他创建目标。重名或不支持硬链接时停止，保留已有文件。恢复文件启动前的日志模式为 `delete`，服务打开后重新启用 WAL。异常断电可能留下敏感的 `.qq-transfer-*` 临时目录，先隔离、确认无在途操作，再按所有者授权处理。

## 如何读诊断结果

成功时标准输出为一行 JSON。检查包括版本、对应迁移定义、固定角色表、SQLite 完整性、外键、双向好友关系与拉黑互斥。结果不列出主体、设备标识、路径或正文。完整性检查无法证明备份来源可信或内容符合当前授权。

| 字段 | 含义 |
| --- | --- |
| schema、integrity、journal、databaseBytes | 数据版本、检查结论、日志模式、页数乘页大小。大小不含独立 WAL 和其他辅助文件。 |
| action、sourceSchema | 写出操作及源版本，仅备份和恢复时返回。 |
| counts.accounts、friendPairs、blocks、pendingRequests | 主体数、双向好友对数、单向拉黑记录数、待处理申请数。 |
| activeShares、revocations | 未关闭且未到期的共享数、撤权记录数。下列字段也位于 counts 内。 |
| direct、groups、messages、attachmentBytes、posts | v2 起统计未关闭的私聊与群组、未撤回消息、仍有内容且未到期的附件字节、未删除动态。 |
| activeTasks、pendingWrites | v3 起统计未过期的在途委托和结果仍为 pending 的写入决策。决策数不代表磁盘实际写入次数。 |
| activeDevices | v4 起统计未撤销且未到期的设备。 |

失败时进程返回非零值。遇到 `TARGET_EXISTS`、`RESERVED_TARGET` 或 `EEXIST` 时改用全新文件名。遇到 `ENOENT`、`EACCES` 或 `EPERM` 时检查来源、目录权限和硬链接支持。遇到 `UNSUPPORTED_SCHEMA`、`SCHEMA_MISMATCH` 或 `ROLE_MISMATCH` 时核对来源版本和迁移脚本。完整性、外键、关系检查或副本复核失败时隔离该副本，从已知完好的可信备份重试。不要跳过检查或手工改写版本号。

## 经授权切换

1. 先在隔离目录恢复并核对结果。正式切换前暂停新写入、停止原服务和相关任务执行，确认无人仍连旧库。计划迁移时从停止写入后的原库做最终备份，再恢复至新的专用服务目录。灾难恢复时记录最后可靠快照与丢失时段。
2. 核对系统时间。旧快照可能恢复后来已删除的内容或已撤销的好友、群组、共享及任务授权。联网前隔离复核并处理这些变化。对照委托方工作区和审计核实在途写入、文件版本及冲突，不要自动重放任务。工具不合并两个库，也不会改写工作区。
3. 独立准备匹配的 `server.pem`、`server.key` 与受信的 `issuer.pub`。服务进程只需验证公钥。严禁向普通客户端分发签发私钥。将 `QQ_SOCIAL_DIR` 指向已核对的新目录，确认其中的 `social.sqlite` 是恢复结果，核对 `QQ_SOCIAL_URL` 与监听设置。路径错误可能导致服务创建空库。
4. 在隔离环境中用 `node server.mjs` 启动单个实例，在另一个配置一致的终端运行 `node diagnose.mjs` 检查证书和 HTTPS 健康响应。确认原授权方能重新登录、旧设备不能访问、重新配对后可读写，再恢复获准的连接。健康响应不验证账号、WSS、消息或任务。

## 可重复的本机验证

运行 `node --test tests/maintenance.test.mjs`。[测试](tests/maintenance.test.mjs)在临时目录使用实际 SQLite、服务事务与 CLI，覆盖在线 WAL 备份、读回消息与附件、回执、已撤权共享拒绝访问、旧设备拒绝登录、恢复后写入、旧版本升级、并发目标碰撞和异常库拒绝。测试主体仅用于本机协议层，不构成官方双账号、公网或跨设备验收。
