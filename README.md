# QQ-Theme

QQ 风格的 Orca 主题插件。它根据 reference.png 的构图与视觉语言整理了深色和浅色两套主题，重点保留紧凑的会话列表、清晰的消息层级、蓝色消息强调色和高密度工作区布局。

## 预览

以下截图均由当前版本的 Orca 风格原型重新生成。截图中的会话、消息、文件名、项目名、分支和命令均已替换为脱敏示例内容。

### 深色主题

![QQ-Theme 深色主题最新版截图](images/qq-theme-dark-latest.png)

### 浅色主题

![QQ-Theme 浅色主题最新版截图](images/qq-theme-light-latest.png)

### 账户头像示例

顶栏账户入口支持自定义头像和 motto。下面是本项目 README 使用的圆形头像示例，图片来自用户提供的原图，已裁切为透明圆形 PNG。

![QQ-Theme 自定义账户头像示例](images/profile-avatar.png)

## 功能

- QQ Dark 深色主题
- QQ Light 浅色主题
- 参考 QQ 风格的紧凑会话列表与消息区层级
- 蓝色消息强调色、未读红点和清晰的任务状态对比
- 顶栏账户入口
- 自定义账户头像，头像会自动缩放并保存到当前 Orca 账户配置
- 自定义账户 motto，支持在账户菜单中直接编辑
- 头像和 motto 按当前 Orca 账户隔离保存
- 账户菜单提供设置、帮助、登录、登出和恢复默认头像入口

## 使用

1. 在 Orca 插件目录安装 QQ-Theme。
2. 打开设置中的外观页面。
3. 选择 QQ Dark 或 QQ Light。
4. 点击顶栏的 Orca 账户入口，可以更换头像或编辑 motto。

选择头像后，Orca 会在本地将图片缩放到适合标题栏的尺寸，并以压缩后的图片保存。恢复默认头像不会删除原始图片文件。

## 组成

公共插件部分通过 Orca 支持的主题 API 提供两套主题文件：

- themes/qq-dark.json
- themes/qq-light.json

顶栏账户、头像上传和 motto 编辑属于 Orca 主窗口界面扩展，源码位于本项目配套的 Orca 源码 checkout。公共主题插件本身只能提供 Orca 公开的主题能力，无法单独改写主窗口布局。

## 本地开发

运行以下命令进行本地校验：

orca plugin validate <plugin-directory> --json
orca plugin check <plugin-directory> --json

截图中的文字是展示用的脱敏示例，不代表真实会话内容，也不会执行截图中出现的命令。

## License

MIT
