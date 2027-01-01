# QQ 桌面设计系统 · Beta 9

[界面入口](../README.md) · [架构与归属](ARCHITECTURE.md) · [审计与验证边界](EVOLUTION-DESIGN.md)

Beauty is Productivity。以人为中心，以 Session 组织，由 Agent 执行。QQ 主界面持续承担会话、阅读、输入和协作导航。原生 Runtime、Store、Session 与队列继续承担执行及持久化。桌面目标固定为 Orca 1.4.326 与 Electron 45.8.2。

## 信息层级

- 双层顶栏保留窗口、账号和原生会话操作。左栏展示当前窗口拥有的会话，保留搜索、新建、未读、待处理与收藏。
- 原生会话、真人好友和智能体联系人分开呈现。社交聊天、群组、空间、能力目录与委托通过独立面板进入，不加入 Bots + Projects 导航。
- 正文优先展示消息和结果。执行状态使用行内标签，失败、中断和未知状态保留可检查信息。共享前逐条预览，委托接受、运行、回传、审核与应用分别确认。
- 会话来源、当前关联、文件原件、独立执行副本和模型费用归属需要可辨认的标签与说明。来源回跳和摘要回填保留人工核对，回填只追加草稿，发送仍由用户决定。

## 样式来源

[layout.css](../desktop/src/qq/layout.css) 汇总 QQ 样式。[theme-palette.css](../desktop/src/qq/theme-palette.css) 由市场主题生成基础颜色，[tokens.css](../desktop/src/qq/tokens.css) 定义桌面表面、状态、尺寸与动效。新面板复用这些变量，保持深浅色、窄窗和浮层一致。

| 用途 | 当前变量或数值 |
| --- | --- |
| 浅色表面 | frame `#eef3f9`、transcript `#f3f6fa`、list `#fbfcfe`、card/input `#fff` |
| 深色表面 | frame `#161e2b`、transcript `#101823`、list `#192332`、input `#1c2838`、card `#202d3d` |
| 文字 | 浅色 text `#1e2229`、muted `#515f72`，深色 text `#e8edf5`、muted `#b2c1d7` |
| 强调与状态 | `--qq-blue`、`--qq-focus`、`--qq-success`、`--qq-warning`、`--qq-error`、`--qq-unread` |
| 字号 | caption 11 px、label 12 px、body 13 px、title 16 px |
| 间距与命中 | gap 4 px、inset 8 px、inset-lg 16 px、hit 32 px |
| 圆角 | small 6 px、标准 9 px、large 12 px、panel 16 px |
| 时间 | press 70 ms、fast 120 ms、normal 160 ms、panel 210 ms、settle 330 ms |

## 交互与动效

焦点环跟随键盘操作。点击、悬停、禁用、加载、失败与成功状态在同一控件附近呈现。图标可随按压缩放，命中区域、编辑器、焦点和消息滚动位置保持稳定。虚拟列表复用消息行时避免重放入场效果。阅读较早消息时保留锚点，授权代次或账号改变时清除上一阅读视图。

系统 `prefers-reduced-motion` 与应用 `data-qq-motion='off'` 均参与减少动效。动效用于说明状态和层级，不能阻挡阅读、输入、取消与错误处理。新社交面板复用状态色、圆角、焦点和动效变量。

## 验证范围

本页从当前 CSS 与组件实现提取规则。已有浏览器夹具覆盖部分深浅色、窄窗、列表、回执、委托和密钥库路径。最终同尺寸前后对照、真实 Electron 动效录屏、实际系统输入法、实体触控板与读屏尚需当前版本复验。样式存在和夹具通过都不能替代真实双账号、公网、跨物理设备或模型计费证据。
