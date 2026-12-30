# Orca 上游接入提案草案

以下三项可以分别评审。接口名称和字段仅供讨论，Orca 尚未提供这些能力。本文以 [Orca 1.4.326 的 Host API 1.10](https://github.com/stablyai/orca/blob/v1.4.326/docs/reference/plugin-host-api.md)和[插件清单](https://github.com/stablyai/orca/blob/v1.4.326/docs/reference/plugin-manifest.md)为基线。示例使用虚构数据。草案尚未提交上游。

## 一、订阅指定窗口的已打开聊天标签

**需求。** 让插件面板能显示某个已获授权的窗口内仍打开的标签。现有 `workspace.list` 给出工作区，`agents.list` 给出工作区内智能体状态，`agent.listSessions` 给出本机历史。折叠工作区、切换焦点和分屏后，这些结果无法合成窗口实际拥有的标签列表。Orca 内部已有 [结构化会话标签订阅](https://github.com/stablyai/orca/blob/v1.4.326/src/renderer/src/runtime/local-structured-session-tabs-sync/subscription.ts)和[窗口归属](https://github.com/stablyai/orca/blob/v1.4.326/src/shared/window-ownership/window-claims.ts)。建议由宿主汇总后提供只读投影。

**最小接口。** 桌面面板请求订阅当前窗口，宿主绑定面板实例。初始结果为该窗口的快照。标签增删、排序、置顶及窗口归属变更时推送替换快照，首版可用完整快照。每个标签引用携带不透明的 `hostId`、`windowId`、`workspaceId` 和 `tabId`。宿主明确它们的有效期，至少保证同一标签存续期间不会因改名或排序而更换身份。`revision` 只在当前订阅内递增，流中断或权限撤回后重新订阅并丢弃旧缓存。无法确认远程归属时将范围标记为 `partial` 或 `unknown`。

```json
{
  "windowId": "window-example",
  "revision": 7,
  "coverage": "complete",
  "tabs": [
    {
      "hostId": "host-example",
      "windowId": "window-example",
      "workspaceId": "workspace-example",
      "tabId": "tab-example",
      "kind": "chat",
      "pinned": true
    }
  ]
}
```

**权限。** 建议单独申请 `sessionTabs:read`，仅限当前桌面面板所在窗口，结果经宿主窗口归属检查。首版不给标题、消息、文件路径、草稿、任务和历史。关闭面板、禁用插件、撤销授权或切换 Profile 时解除订阅。上游未支持、未授权和部分主机断连应有不同状态提示。

**验收。** 用两个工作区、一个分屏和一个独立窗口对照原生标签的数量、顺序、置顶和归属。覆盖折叠、移动、关闭、断连重连及撤权。移动后旧窗口不再返回该标签。确认完整且为空的快照与无权读取或暂时未知可分别识别。

## 二、按标签引用执行原生操作

**需求。** 用户点击列表中的某一项后，应定位实际存在的聊天。现有 `workspace.open` 只能定位工作区，`terminal.focus` 只处理终端，`agent.resume` 可能启动新终端，`commands.run` 没有接收聊天目标的参数。Orca 的[原生标签定位](https://github.com/stablyai/orca/blob/v1.4.326/src/renderer/src/lib/workspace/tabs/activate-tab-and-focus-pane.ts)和[标签命令分派](https://github.com/stablyai/orca/blob/v1.4.326/src/renderer/src/lib/workspace/tabs/workspace-tab-commands.ts)可供宿主内部复用。

**最小接口。** 首版只提供 `sessionTabs.focus`。在独立试点中可由宿主原生选择器签发引用，无须同时实现订阅提案。宿主也可接受该面板确实有权读取的订阅引用。点击时重新检查 Profile、主机、工作区、窗口与标签归属，通过后调用原生聚焦。`stale_reference`、`target_unavailable` 和 `not_permitted` 等失败结果可由 UI 分别提示。标签已移走时重新选择目标。

```js
// 假设接口存在。在面板的点击事件内执行。
if (window.orca.host.has('sessionTabs.focus')) {
  await window.orca.host.call('sessionTabs.focus', { target: selectedTabRef })
}
```

**权限。** 建议单独申请 `sessionTabs:focus`，桌面面板需要短时用户激活。读授权不附带写权限。首版限制在来源窗口内，调用经过宿主记账。置顶、关闭及转移有各自的状态或归属变化，待聚焦通过验收后分开提案，沿用原生确认及失败回滚。

**验收。** 覆盖同名聊天、分屏里的两个目标，以及用户点击前标签已经关闭或转移的情况。拒绝伪造主机或窗口身份、跨 Profile 引用、未授权调用和无用户激活调用。核对成功时只转移焦点，原会话、草稿、窗口归属和运行任务保持原状。

## 三、标题栏和聊天区的受控插槽

**需求。** 现有 data 主题提供公开[颜色令牌](https://github.com/stablyai/orca/blob/v1.4.326/docs/reference/plugin-theme-tokens.md)。插件面板和状态项有自己的位置，`sidebarCards` 仍为保留字段。QQ-Theme 当前通过[窗口补丁](../desktop/patches/01-window.patch)和[聊天补丁](../desktop/patches/02-chat.patch)接触原生组件。建议上游先试三个由 Orca 渲染的固定位置。

| 位置 | 首版允许内容 | 宿主继续管理 |
| --- | --- | --- |
| 主窗口标题栏前部 | 一项图标和短标签，可打开已注册的插件面板 | 窗口控件、拖动、双击、分屏及窄窗溢出 |
| 用户及助手消息行的头像位置 | 按消息归属选取插件自带的静态图标 | 行内容、操作、虚拟列表和键盘导航 |
| 原生输入工具栏的尾部 | 一项图标按钮，可打开已注册的插件面板 | 编辑器、焦点、输入法、附件、发送和停止 |

```json
{
  "contributes": {
    "desktopSlots": [
      { "slot": "titlebar.leading", "kind": "panelButton", "panelId": "example", "label": "会话面板" },
      { "slot": "chat.messageAvatar", "kind": "roleIcon", "role": "user", "icon": "icons/user.png" }
    ]
  }
}
```

**权限。** 将插槽作为单独启用的声明式贡献，宿主校验注册的面板、图标和尺寸，负责渲染、排列、焦点与禁用回退。贡献本身不授予会话读取或写入权限，不传消息 ID、文本或 DOM。首版只使用插件包内静态资源和宿主允许的动作。现有配色插件仍保持 data 模式。

**验收。** 检查主窗口和分屏只有一份标题栏贡献，窄窗仍可操作原生控件，可键盘进入并回到触发按钮。用一条用户消息、一条助手消息验证图标位置。回归输入法选词回车、附件重排及跨窗草稿。关闭贡献、缺少插槽或内容校验失败时，宿主恢复对应的原生布局。

## 四、接入范围与退补丁条件

| 上游能力 | 现有接入 | 可以移除的范围 |
| --- | --- | --- |
| 标签订阅与窗口归属 | [会话投影](../desktop/src/qq/conversations.ts)、[抽屉数据](../desktop/src/qq/qq-workspace-drawer-data.ts)和[窗口归属适配](../desktop/src/qq/host/ownership.ts) | 与公开快照逐窗核对顺序、置顶、类型、主机和归属后，移除投影对私有标签和归属数据的依赖。[侧栏补丁](../desktop/patches/03-conversations.patch)中的外观与区域布局另行评估。 |
| 原生标签聚焦 | [会话操作](../desktop/src/qq/conversation-actions.ts)和[工作区抽屉](../desktop/src/qq/QQWorkspaceDrawer.tsx)调用内部 `activateTabAndFocusPane` | 验证同名目标、分屏、草稿不变及失效引用后，改用公开聚焦并移除这些调用。[小窗补丁](../desktop/patches/04-compact-chat-window.patch)还负责跨窗归属转移与尺寸提示，需要分别验证对应公开能力。 |
| 标题栏和聊天插槽 | [窗口补丁](../desktop/patches/01-window.patch)、[聊天补丁](../desktop/patches/02-chat.patch)和[输入区适配](../desktop/src/qq/host/composer.tsx) | 逐个替换宿主已接管的标题栏按钮、消息头像和输入区按钮。编辑器完整布局、分屏与窗口控件仍依赖未公开能力。 |

每次只移除已经有对应公开契约的接入点。用同一固定宿主和隔离 Profile 比对原生与 QQ，记录公开 API 版本、移除的位置、剩余私有依赖及真实窗口结果。自带 Electron 或辅助资源可改变安装依赖。云服务接入、手机协议和补丁冲突仍各自验收。
