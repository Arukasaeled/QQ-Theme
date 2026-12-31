# 1.4.328 直接导入逐项复核

[预移植说明](README.md) · [机器可读清单](imports.json) · [QQ 侧改动](328-overlay.patch)

按预检的导入语句计数。416 项中目标路径缺失 0 项，120 项指向变更过的 64 个上游文件，涉及 QQ 的 43 个文件。下表逐项回溯这 120 个引用点。上游路径已在 JSON 中给出。

一条语句可涉及多个符号。共 183 次符号引用，其中 140 次声明文本一致、25 次声明变化、15 次函数体变化、3 次需追踪二次导出或 QQ 新增别名。下列 32 个不同符号单列影响。文本相同只能证明当前定义未直接变动，传递依赖和运行结果仍需目标宿主验证。

| 符号 | 源码结论与复测重点 |
|---|---|
| `AgentIcon` | 可接受 string 类型的 agent 和可选 label、icon。原有调用仍提供已知 Agent。 |
| `DialogDescription` | 新增可选尺寸。调用保留默认值，需对照宿主弹窗排版。 |
| `DialogTitle` | 新增可选尺寸。调用保留默认值，需对照宿主标题层级。 |
| `Input` | 输入控件增加路径相关样式，标准输入参数保留。复测长文本和焦点。 |
| `openWorktreePath` | 新增可选 isDirectory，继续交给宿主打开。复测目录和文件分流。 |
| `ContextMenuItem` | 新增可选 blockedReason。未提供时保留既有菜单动作，需复核禁用态。 |
| `subscribeToNativeChatComposerDraft` | 实现拆到独立文件并重导出。订阅参数仍可用，回归切换和取消订阅。 |
| `callStructuredAgentSession` | 新增按方法推断结果的重载。独立覆盖补丁让 agentSession.history 推断 AgentSessionHistoryResult，检查取消与分页。 |
| `AgentSessionStatusSummary` | 状态摘要增加可选字段，核对 attentionTurnAt、提示及中断对相对未读时间的影响。 |
| `AgentTypeIcon` | 增加自定义智能体图标解析。既有内置类型路径保留，需验证未知 Agent。 |
| `startThread` | 无项目时主机选择逻辑变化。QQ 显式传工作区，复核同名跨主机。 |
| `ShortcutKeyCombo` | 快捷键标签的呈现变化。调用参数未变，复核长组合键在窄窗的截断。 |
| `NativeChatStructuredComposerTransport` | 新增可选 skillHostId 和 skillRepoId，继续沿用宿主传输对象，复核技能选择。 |
| `useStatusBarController` | 过滤停用项。QQ 沿用宿主控制器，复核停用服务与任务计数。 |
| `useMcpServers` | 增加发现阶段的错误信息，现有列表和错误路径仍可用，复核空列表与错误区分。 |
| `botErrorMessage` | 提示文本变化。继续由宿主格式化，复核失败提示展示。 |
| `botGroupRenameErrorMessage` | 更名失败提示调整。保留宿主错误映射与失败后的可编辑状态。 |
| `dispatchWorkspaceTabCommand` | 关闭前增加检查和固定项确认。继续走宿主命令，复核取消关闭。 |
| `refreshBotOwnChats` | 04-bot-subscriptions 提供 ownWork.read 别名。追到 bot-host-per-bot-read.ts，按 ExecutionHostId 刷新，返回 Promise<void>。 |
| `useBotOwnChatsSnapshot` | 04-bot-subscriptions 提供 ownWork.useAll 别名。保留 enabled 与 select，返回选择结果，需重测主机隔离。 |
| `isBotGroupMemberSession` | 拆到单独模块并重导出。原判定入口保留，复核群成员分流。 |
| `getAgentLabel` | 允许自定义智能体标识。内置参数仍可用，检查自定义名称回退。 |
| `formatAgentTypeLabel` | 增加自定义智能体显示逻辑，继续使用宿主标签格式化。 |
| `AgentStatusEntry` | 增加可选提示与中断信息。保留宿主状态，复核未读和等待标记。 |
| `isProgramStatusRow` | 扩大自定义 Agent 的程序状态识别范围，需核对状态行过滤。 |
| `currentWindowKey` | 经 window-ownership-client.ts 的 export * 追到 window-ownership-identity，currentWindowKey() 返回 string。需跨窗回归。 |
| `moveTabToNewWindow` | 返回类型推断调整，原调用形式保留。需核对取消、移动结果与窗口归属。 |
| `openBotChatTab` | 接收 BotChat 字符串或会话对象。独立覆盖补丁传完整对象，保留 tabGroupId。 |
| `startWorkspaceAgentSession` | 返回从 ID 变为含 sessionId 和可选 tabGroupId 的对象。独立覆盖补丁仅用 sessionId 标记话题，打开时传完整对象。 |
| `createThreadOwnerChangeCheck` | 增加 WSL Relay 绑定检查，沿用宿主所有者判断，回归切换主机时的过期操作。 |
| `isBotAgent` | 自定义智能体判定范围扩展。仍交给宿主判断，复核 Bot 和普通联系人分组。 |
| `SessionOptionDescriptor` | 增加 controlsModelId、offeredChoices、answeringModelLabel。新话题仍只继承已确认项，需检查动态选项。 |

## 调用点

| 序号 | QQ 源文件 | 导入路径 | 符号与比对结果 |
|---:|---|---|---|
| 1 | [ConversationEditor.tsx](../../desktop/src/qq/ConversationEditor.tsx) | `@/components/agent/icons/AgentIcon` | `AgentIcon` 声明变化 |
| 2 | [ConversationEditor.tsx](../../desktop/src/qq/ConversationEditor.tsx) | `@/components/ui/button` | `Button` 一致 |
| 3 | [ConversationEditor.tsx](../../desktop/src/qq/ConversationEditor.tsx) | `@/components/ui/dialog` | `Dialog` 一致、`DialogClose` 一致、`DialogContent` 一致、`DialogDescription` 声明变化、`DialogFooter` 一致、`DialogHeader` 一致、`DialogTitle` 声明变化 |
| 4 | [ConversationEditor.tsx](../../desktop/src/qq/ConversationEditor.tsx) | `@/components/ui/input` | `Input` 声明变化 |
| 5 | [ConversationNativeMenu.tsx](../../desktop/src/qq/ConversationNativeMenu.tsx) | `@/components/sidebar/workspace-actions/open/WorktreeOpenInMenu` | `openWorktreePath` 声明变化 |
| 6 | [ConversationNativeMenu.tsx](../../desktop/src/qq/ConversationNativeMenu.tsx) | `@/components/ui/context-menu` | `ContextMenuItem` 声明变化、`ContextMenuSeparator` 一致 |
| 7 | [ConversationNativeMenu.tsx](../../desktop/src/qq/ConversationNativeMenu.tsx) | `@/lib/bot-catalog-snapshot` | `readHostBots` 一致 |
| 8 | [ConversationNativeMenu.tsx](../../desktop/src/qq/ConversationNativeMenu.tsx) | `@/store` | `useAppStore` 一致 |
| 9 | [ConversationNativeMenu.tsx](../../desktop/src/qq/ConversationNativeMenu.tsx) | `../../../shared/file-access/cross-platform-path` | `isRuntimePathAbsolute` 一致 |
| 10 | [ConversationRow.tsx](../../desktop/src/qq/ConversationRow.tsx) | `@/store/native-chat/drafts/native-chat-draft-scope` | `structuredAgentSessionDraftScopeKey` 一致 |
| 11 | [ConversationRow.tsx](../../desktop/src/qq/ConversationRow.tsx) | `@/store/native-chat/drafts/native-chat-composer-draft-store` | `readNativeChatComposerDraft` 一致、`subscribeToNativeChatComposerDraft` 声明变化 |
| 12 | [ConversationRow.tsx](../../desktop/src/qq/ConversationRow.tsx) | `@/components/right-sidebar/activity-bar/activity-bar-buttons` | `openKeyboardContextMenu` 一致 |
| 13 | [ConversationRow.tsx](../../desktop/src/qq/ConversationRow.tsx) | `@/components/ui/context-menu` | `ContextMenu` 一致、`ContextMenuContent` 一致、`ContextMenuItem` 声明变化、`ContextMenuSeparator` 一致、`ContextMenuTrigger` 一致 |
| 14 | [QQAppearanceTransfer.tsx](../../desktop/src/qq/QQAppearanceTransfer.tsx) | `@/components/ui/button` | `Button` 一致 |
| 15 | [QQConversationDrag.tsx](../../desktop/src/qq/QQConversationDrag.tsx) | `@/store` | `useAppStore` 一致 |
| 16 | [QQConversationPeek.tsx](../../desktop/src/qq/QQConversationPeek.tsx) | `@/runtime/native-chat/requests/structured-agent-session-call` | `callStructuredAgentSession` 声明变化 |
| 17 | [QQConversationPeek.tsx](../../desktop/src/qq/QQConversationPeek.tsx) | `@/store` | `useAppStore` 一致 |
| 18 | [QQConversationPeek.tsx](../../desktop/src/qq/QQConversationPeek.tsx) | `../../../shared/agent-session/agent-session-wire` | `AgentSessionHistoryPage` 一致、`AgentSessionHistoryResult` 一致、`AgentSessionStatusSummary` 声明变化 |
| 19 | [QQConversationSidebar.tsx](../../desktop/src/qq/QQConversationSidebar.tsx) | `@/components/ui/button` | `Button` 一致 |
| 20 | [QQConversationSidebar.tsx](../../desktop/src/qq/QQConversationSidebar.tsx) | `@/components/ui/input` | `Input` 声明变化 |
| 21 | [QQMessageIdentity.tsx](../../desktop/src/qq/QQMessageIdentity.tsx) | `@/components/agent/icons/agent-type-icon` | `AgentTypeIcon` 实现变化 |
| 22 | [QQMessageIdentity.tsx](../../desktop/src/qq/QQMessageIdentity.tsx) | `../../../shared/agent-status/contracts/agent-status-types` | `AgentType` 一致 |
| 23 | [QQNavigation.tsx](../../desktop/src/qq/QQNavigation.tsx) | `@/app-shell/app-commands/workspace-shortcut-ipc-bridge` | `toggleAgentDashboardFromWindowShortcut` 一致 |
| 24 | [QQNavigation.tsx](../../desktop/src/qq/QQNavigation.tsx) | `@/components/ui/button` | `Button` 一致 |
| 25 | [QQNavigation.tsx](../../desktop/src/qq/QQNavigation.tsx) | `@/store` | `useAppStore` 一致 |
| 26 | [QQNewConversation.tsx](../../desktop/src/qq/QQNewConversation.tsx) | `@/components/sidebar/threads/start-thread` | `startThread` 实现变化、`ThreadDestination` 一致 |
| 27 | [QQNewConversation.tsx](../../desktop/src/qq/QQNewConversation.tsx) | `@/lib/bot-catalog` | `useBots` 一致 |
| 28 | [QQPeople.tsx](../../desktop/src/qq/QQPeople.tsx) | `@/components/bots/sidebar/rows/BotRow` | `openBotFromSidebar` 一致 |
| 29 | [QQPeople.tsx](../../desktop/src/qq/QQPeople.tsx) | `@/components/ui/button` | `Button` 一致 |
| 30 | [QQPeople.tsx](../../desktop/src/qq/QQPeople.tsx) | `@/lib/bot-catalog` | `readBots` 一致、`useBots` 一致、`useBotsEnabled` 一致 |
| 31 | [QQPeople.tsx](../../desktop/src/qq/QQPeople.tsx) | `@/lib/bot-hosts` | `botRefKey` 一致、`isSameBot` 一致 |
| 32 | [QQPeople.tsx](../../desktop/src/qq/QQPeople.tsx) | `../../../shared/bot-types` | `Bot` 一致 |
| 33 | [QQProfileMenu.tsx](../../desktop/src/qq/QQProfileMenu.tsx) | `@/components/ui/button` | `Button` 一致 |
| 34 | [QQProfileMenu.tsx](../../desktop/src/qq/QQProfileMenu.tsx) | `@/components/ui/input` | `Input` 声明变化 |
| 35 | [QQProfileMenu.tsx](../../desktop/src/qq/QQProfileMenu.tsx) | `@/components/ui/popover` | `Popover` 一致、`PopoverContent` 一致、`PopoverTrigger` 一致 |
| 36 | [QQPromptTools.tsx](../../desktop/src/qq/QQPromptTools.tsx) | `@/components/ui/button` | `Button` 一致 |
| 37 | [QQPromptTools.tsx](../../desktop/src/qq/QQPromptTools.tsx) | `@/components/ui/ShortcutKeyCombo` | `ShortcutKeyCombo` 实现变化 |
| 38 | [QQPromptTools.tsx](../../desktop/src/qq/QQPromptTools.tsx) | `@/lib/overlay-interaction/focus-keeping-press` | `keepFocusPressProps` 一致 |
| 39 | [QQPromptTools.tsx](../../desktop/src/qq/QQPromptTools.tsx) | `../../../shared/keybindings/formatting` | `formatKeybinding` 一致 |
| 40 | [QQPromptTools.tsx](../../desktop/src/qq/QQPromptTools.tsx) | `../../../shared/terminal/quick-commands/terminal-quick-commands` | `isTerminalAgentQuickCommand` 一致 |
| 41 | [QQReplyTray.tsx](../../desktop/src/qq/QQReplyTray.tsx) | `@/components/ui/dialog` | `Dialog` 一致、`DialogContent` 一致、`DialogDescription` 声明变化、`DialogHeader` 一致、`DialogTitle` 声明变化、`DialogTrigger` 一致 |
| 42 | [QQSendOptions.tsx](../../desktop/src/qq/QQSendOptions.tsx) | `@/components/ui/button` | `Button` 一致 |
| 43 | [QQSendOptions.tsx](../../desktop/src/qq/QQSendOptions.tsx) | `@/components/ui/ShortcutKeyCombo` | `ShortcutKeyCombo` 实现变化 |
| 44 | [QQSessionHeading.tsx](../../desktop/src/qq/QQSessionHeading.tsx) | `@/components/agent/icons/AgentIcon` | `AgentIcon` 声明变化 |
| 45 | [QQSessionHeading.tsx](../../desktop/src/qq/QQSessionHeading.tsx) | `@/runtime/native-chat/naming/structured-conversation-name` | `useStructuredChatTabPresentation` 一致 |
| 46 | [QQSessionHeading.tsx](../../desktop/src/qq/QQSessionHeading.tsx) | `../../../shared/bot-types` | `Bot` 一致 |
| 47 | [QQSessionTools.tsx](../../desktop/src/qq/QQSessionTools.tsx) | `@/components/native-chat/composer/submit/native-chat-structured-composer-transport` | `NativeChatStructuredComposerTransport` 声明变化 |
| 48 | [QQSessionTools.tsx](../../desktop/src/qq/QQSessionTools.tsx) | `@/components/native-chat/queue/use-structured-agent-session-queued-messages` | `StructuredAgentSessionQueuedMessagesController` 一致 |
| 49 | [QQSessionTools.tsx](../../desktop/src/qq/QQSessionTools.tsx) | `@/components/native-chat/messages/notices/native-chat-orca-stop-context` | `useNativeChatOrcaStopView` 一致 |
| 50 | [QQStatusWidget.tsx](../../desktop/src/qq/QQStatusWidget.tsx) | `@/app-shell/startup/lazy-with-retry` | `lazyWithPreload` 一致 |
| 51 | [QQStatusWidget.tsx](../../desktop/src/qq/QQStatusWidget.tsx) | `@/components/status-bar/composition/use-status-bar-controller` | `useStatusBarController` 实现变化 |
| 52 | [QQStatusWidget.tsx](../../desktop/src/qq/QQStatusWidget.tsx) | `@/components/ui/button` | `Button` 一致 |
| 53 | [QQTitlebarActions.tsx](../../desktop/src/qq/QQTitlebarActions.tsx) | `@/components/ui/button` | `Button` 一致 |
| 54 | [QQTitlebarActions.tsx](../../desktop/src/qq/QQTitlebarActions.tsx) | `@/components/ui/dialog` | `Dialog` 一致、`DialogContent` 一致、`DialogHeader` 一致、`DialogTitle` 声明变化、`DialogDescription` 声明变化、`DialogFooter` 一致 |
| 55 | [QQUpdates.tsx](../../desktop/src/qq/QQUpdates.tsx) | `@/components/ui/button` | `Button` 一致 |
| 56 | [QQWorkspaceDrawer.tsx](../../desktop/src/qq/QQWorkspaceDrawer.tsx) | `@/components/ui/context-menu` | `ContextMenu` 一致、`ContextMenuContent` 一致、`ContextMenuItem` 声明变化、`ContextMenuTrigger` 一致 |
| 57 | [QQWorkspaceDrawer.tsx](../../desktop/src/qq/QQWorkspaceDrawer.tsx) | `@/components/settings/mcp-servers/use-mcp-servers` | `useMcpServers` 实现变化 |
| 58 | [QQWorkspaceDrawer.tsx](../../desktop/src/qq/QQWorkspaceDrawer.tsx) | `@/store` | `useAppStore` 一致 |
| 59 | [QQWorkspaceDrawer.tsx](../../desktop/src/qq/QQWorkspaceDrawer.tsx) | `../../../shared/mcp-servers/mcp-servers` | `isMcpServerOnInWorkspace` 一致、`mcpServerWorkspaceKeyOf` 一致 |
| 60 | [conversation-actions.ts](../../desktop/src/qq/conversation-actions.ts) | `@/components/bots/sidebar/ordering/bot-pins` | `readBotPins` 一致、`toggleBotPin` 一致 |
| 61 | [conversation-actions.ts](../../desktop/src/qq/conversation-actions.ts) | `@/components/bots/core/bot-presentation` | `botErrorMessage` 实现变化、`botGroupRenameErrorMessage` 实现变化 |
| 62 | [conversation-actions.ts](../../desktop/src/qq/conversation-actions.ts) | `@/lib/bot-catalog` | `openBotHomeTabById` 一致、`readHostBots` 一致 |
| 63 | [conversation-actions.ts](../../desktop/src/qq/conversation-actions.ts) | `../../../shared/bot-types` | `BOT_NAME_MAX_LENGTH` 一致 |
| 64 | [conversation-actions.ts](../../desktop/src/qq/conversation-actions.ts) | `../../../shared/bots/groups/bot-group-schema` | `cutBotGroupThreadTitle` 一致 |
| 65 | [conversation-actions.ts](../../desktop/src/qq/conversation-actions.ts) | `@/lib/workspace/tabs/workspace-tab-commands` | `dispatchWorkspaceTabCommand` 实现变化 |
| 66 | [conversation-actions.ts](../../desktop/src/qq/conversation-actions.ts) | `@/store` | `useAppStore` 一致 |
| 67 | [conversation-bot-chats.ts](../../desktop/src/qq/conversation-bot-chats.ts) | `@/components/bots/chats/bot-session-open` | `openBotSession` 一致 |
| 68 | [conversation-bot-chats.ts](../../desktop/src/qq/conversation-bot-chats.ts) | `@/lib/bot-catalog-snapshot` | `readHostBots` 一致 |
| 69 | [conversation-bot-chats.ts](../../desktop/src/qq/conversation-bot-chats.ts) | `@/lib/bot-hosts` | `ownBotHost` 一致 |
| 70 | [conversation-bot-chats.ts](../../desktop/src/qq/conversation-bot-chats.ts) | `@/lib/bot-own-work` | `readBotOwnChats` 一致、`refreshBotOwnChats` 已追溯、`useBotOwnChatsSnapshot` 已追溯 |
| 71 | [conversation-bot-chats.ts](../../desktop/src/qq/conversation-bot-chats.ts) | `../../../shared/bot-types` | `Bot` 一致 |
| 72 | [conversation-bot-chats.ts](../../desktop/src/qq/conversation-bot-chats.ts) | `../../../shared/bots/groups/bot-group` | `isBotGroupMemberSession` 声明变化 |
| 73 | [conversation-bot-chats.ts](../../desktop/src/qq/conversation-bot-chats.ts) | `../../../shared/bots/sidebar/bot-row-line` | `BotRowLineChat` 一致 |
| 74 | [conversation-layout-actions.ts](../../desktop/src/qq/conversation-layout-actions.ts) | `@/components/tab-bar/pane-actions/tab-window-menu-model` | `findMovableTabOrGroup` 一致 |
| 75 | [conversation-layout-actions.ts](../../desktop/src/qq/conversation-layout-actions.ts) | `@/store` | `useAppStore` 一致 |
| 76 | [conversation-model.ts](../../desktop/src/qq/conversation-model.ts) | `@/lib/agent-catalog/agent-catalog` | `getAgentLabel` 声明变化 |
| 77 | [conversation-model.ts](../../desktop/src/qq/conversation-model.ts) | `../../../shared/agent-status/presentation/agent-type-label` | `formatAgentTypeLabel` 实现变化 |
| 78 | [conversation-model.ts](../../desktop/src/qq/conversation-model.ts) | `../../../shared/agent-status/contracts/agent-status-types` | `AgentStatusEntry` 声明变化 |
| 79 | [conversation-model.ts](../../desktop/src/qq/conversation-model.ts) | `../../../shared/bot-types` | `Bot` 一致 |
| 80 | [conversation-model.ts](../../desktop/src/qq/conversation-model.ts) | `../../../shared/bots/groups/bot-group` | `findBotGroupRoom` 一致、`BotGroup` 一致 |
| 81 | [conversation-presentation.ts](../../desktop/src/qq/conversation-presentation.ts) | `@/runtime/native-chat/naming/structured-conversation-name` | `useStructuredChatTabPresentation` 一致 |
| 82 | [conversation-projection.ts](../../desktop/src/qq/conversation-projection.ts) | `../../../shared/bot-types` | `Bot` 一致 |
| 83 | [conversation-rows.ts](../../desktop/src/qq/conversation-rows.ts) | `@/lib/workspace/activity/activity-thread-display` | `getActivityThreadTaskTitle` 一致 |
| 84 | [conversation-terminals.ts](../../desktop/src/qq/conversation-terminals.ts) | `@/lib/agent-session/identity/pane-tab-conversation-resolution` | `findLastTabWithId` 一致 |
| 85 | [conversation-terminals.ts](../../desktop/src/qq/conversation-terminals.ts) | `@/lib/workspace/activity/activity-thread-display` | `getActivityThreadTaskTitle` 一致 |
| 86 | [conversation-terminals.ts](../../desktop/src/qq/conversation-terminals.ts) | `../../../shared/program-status/program-status-row` | `isProgramStatusRow` 实现变化 |
| 87 | [conversation-terminals.ts](../../desktop/src/qq/conversation-terminals.ts) | `../../../shared/workspace-layout/terminal-topology/terminal-pane-tree` | `collectTerminalLayoutPaneLeafIds` 一致、`resolveRootlessTerminalLayoutLeafId` 一致 |
| 88 | [conversations.ts](../../desktop/src/qq/conversations.ts) | `@/components/bots/sidebar/ordering/bot-pins` | `useBotPins` 一致 |
| 89 | [conversations.ts](../../desktop/src/qq/conversations.ts) | `@/lib/bot-catalog` | `useBotHomeWorkspaces` 一致、`useBots` 一致、`useBotsEnabled` 一致、`useHasBot` 一致 |
| 90 | [composer.tsx](../../desktop/src/qq/host/composer.tsx) | `@/components/native-chat/composer/controls/NativeChatComposerToolbar` | `NativeChatComposerControl` 一致 |
| 91 | [composer.tsx](../../desktop/src/qq/host/composer.tsx) | `@/components/ui/button` | `Button` 一致 |
| 92 | [composer.tsx](../../desktop/src/qq/host/composer.tsx) | `@/components/ui/popover` | `Popover` 一致、`PopoverContent` 一致、`PopoverTrigger` 一致 |
| 93 | [composer.tsx](../../desktop/src/qq/host/composer.tsx) | `@/store` | `useAppStore` 一致 |
| 94 | [ownership.ts](../../desktop/src/qq/host/ownership.ts) | `@/lib/workspace/ownership/window-drop` | `classifyWindowDropRelease` 一致 |
| 95 | [ownership.ts](../../desktop/src/qq/host/ownership.ts) | `@/lib/workspace/ownership/window-ownership-client` | `currentWindowKey` 已追溯、`getWindowOwnershipSnapshot` 一致、`hasWindowOwnershipSnapshotHydrated` 一致、`isTabOwnedByThisWindow` 一致、`isWorkspaceOwnedByThisWindow` 一致、`ownerWindowKeyOfAgentSession` 一致、`subscribeWindowOwnershipSnapshot` 一致、`useWindowOwnershipSnapshot` 一致 |
| 96 | [ownership.ts](../../desktop/src/qq/host/ownership.ts) | `@/runtime/native-chat/session-ownership/structured-agent-session-owner` | `structuredAgentSessionOwnerForTab` 一致、`structuredAgentSessionTargetForHost` 一致、`structuredAgentSessionTargetForTab` 一致 |
| 97 | [ownership.ts](../../desktop/src/qq/host/ownership.ts) | `@/runtime/workspace-layout/intents/layout-owner-pending-tabs` | `isPendingTab` 一致、`isTabClosePending` 一致 |
| 98 | [split.tsx](../../desktop/src/qq/host/split.tsx) | `@/components/ui/button` | `Button` 一致 |
| 99 | [window-transfer.ts](../../desktop/src/qq/host/window-transfer.ts) | `@/lib/workspace/ownership/tab-window-moves` | `moveTabToNewWindow` 实现变化 |
| 100 | [window-transfer.ts](../../desktop/src/qq/host/window-transfer.ts) | `../../../../shared/window-ownership/window-ownership-contracts` | `ClaimResult` 一致、`WindowDropPoint` 一致 |
| 101 | [qq-composer-target.ts](../../desktop/src/qq/qq-composer-target.ts) | `@/store` | `useAppStore` 一致 |
| 102 | [qq-conversation-unread.ts](../../desktop/src/qq/qq-conversation-unread.ts) | `@/store` | `useAppStore` 一致 |
| 103 | [qq-conversation-unread.ts](../../desktop/src/qq/qq-conversation-unread.ts) | `../../../shared/agent-session/view/structured-agent-session-projection` | `structuredAgentSessionTabId` 一致 |
| 104 | [qq-conversation-unread.ts](../../desktop/src/qq/qq-conversation-unread.ts) | `../../../shared/bots/groups/bot-group` | `botGroupRoom` 一致、`findBotGroupRoom` 一致、`BotGroup` 一致 |
| 105 | [qq-new-topic.ts](../../desktop/src/qq/qq-new-topic.ts) | `@/components/bots/chats/bot-session-open` | `openBotChatTab` 声明变化 |
| 106 | [qq-new-topic.ts](../../desktop/src/qq/qq-new-topic.ts) | `@/components/bots/work/workspace-agent-target` | `resolveWorkspaceAction` 一致、`startWorkspaceAgentSession` 声明变化 |
| 107 | [qq-new-topic.ts](../../desktop/src/qq/qq-new-topic.ts) | `@/components/sidebar/threads/start-thread` | `createThreadOwnerChangeCheck` 实现变化、`startThread` 实现变化 |
| 108 | [qq-new-topic.ts](../../desktop/src/qq/qq-new-topic.ts) | `@/lib/bot-catalog` | `readBots` 一致 |
| 109 | [qq-new-topic.ts](../../desktop/src/qq/qq-new-topic.ts) | `@/store` | `useAppStore` 一致 |
| 110 | [qq-new-topic.ts](../../desktop/src/qq/qq-new-topic.ts) | `../../../shared/bot-types` | `isBotAgent` 实现变化 |
| 111 | [qq-prompt-native-find.ts](../../desktop/src/qq/qq-prompt-native-find.ts) | `../../../shared/keybindings/matching-key` | `platformModifiers` 一致 |
| 112 | [qq-prompt-native-find.ts](../../desktop/src/qq/qq-prompt-native-find.ts) | `../../../shared/keybindings/types` | `KeybindingOverrides` 一致 |
| 113 | [qq-reply-pins.ts](../../desktop/src/qq/qq-reply-pins.ts) | `@/store/native-chat/replies/native-chat-reply-target` | `NativeChatReplySource` 一致 |
| 114 | [qq-reply-pins.ts](../../desktop/src/qq/qq-reply-pins.ts) | `@/store` | `useAppStore` 一致 |
| 115 | [qq-reply-source.ts](../../desktop/src/qq/qq-reply-source.ts) | `@/store` | `useAppStore` 一致 |
| 116 | [qq-topic-options.ts](../../desktop/src/qq/qq-topic-options.ts) | `../../../shared/native-chat/input/native-chat-session-options` | `SessionOptionDescriptor` 声明变化 |
| 117 | [qq-workspace-drawer-data.ts](../../desktop/src/qq/qq-workspace-drawer-data.ts) | `@/runtime/files/reads/runtime-file-range-client` | `rangeReadTarget` 一致、`readRuntimeFileChunk` 一致、`statRuntimeReadTarget` 一致 |
| 118 | [qq-workspace-drawer-data.ts](../../desktop/src/qq/qq-workspace-drawer-data.ts) | `../../../shared/file-access/cross-platform-path` | `isRuntimePathAbsolute` 一致 |
| 119 | [use-conversation-view.tsx](../../desktop/src/qq/use-conversation-view.tsx) | `@/app-shell/startup/lazy-with-retry` | `lazyWithPreload` 一致 |
| 120 | [use-conversation-view.tsx](../../desktop/src/qq/use-conversation-view.tsx) | `@/components/ui/button` | `Button` 一致 |
