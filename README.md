# QQ-Theme

让 Orca 拥有更熟悉的 QQ 式聊天布局。主题采用紧凑会话列表、明确的消息层级和蓝色强调色，并提供深色与浅色两种外观。

## 最新界面

下面两张图由当前原型重新生成。画面中的联系人、项目和消息是为展示布局编写的虚构内容，三栏都保留了完整信息，没有用大面积遮挡处理。

### 深色主题

![QQ-Theme 深色主题最新版截图](images/qq-theme-dark-latest.png)

### 浅色主题

![QQ-Theme 浅色主题最新版截图](images/qq-theme-light-latest.png)

## 账户资料

配套 Orca 主窗口扩展会在顶栏 Orca 标识旁显示账户头像、昵称和个人 motto，并提供更换头像与编辑 motto 的入口。README 中的头像是用户提供图片的圆形裁切版本。

![QQ-Theme 自定义账户头像示例](images/profile-avatar.png)

## 功能

- QQ Dark 深色主题与 QQ Light 浅色主题
- 顶栏账户入口，展示头像、昵称和 motto
- 自定义头像并按 Orca Profile 保存
- 编辑个人 motto 并按 Orca Profile 保存
- 恢复默认头像
- 紧凑会话列表、蓝色消息强调色、未读提示和任务状态
- 聊天输入区提供附件、提及、代码引用、模型选择和发送操作

## 使用

1. 在 Orca 插件目录安装 QQ-Theme。
2. 打开设置中的外观页面。
3. 选择 QQ Dark 或 QQ Light。
4. 使用顶栏账户入口更换头像或编辑 motto。

选择头像后，扩展会将图片居中裁成正方形，再缩放为 256 × 256 PNG 并保存在当前 Orca Profile 的本地存储中。支持 PNG、JPEG、WebP、GIF 和 BMP，文件上限为 10 MB，单边尺寸上限为 8192 像素。恢复默认头像会清除保存的头像数据。图片不会上传到云账户。

## 组成与兼容范围

公共插件通过 Orca 支持的主题 API 提供两套主题文件：

- themes/qq-dark.json
- themes/qq-light.json

顶栏账户、头像上传和 motto 编辑由配套的 Orca 主窗口扩展实现。它们不属于公开主题 API，也不会随本市场主题包自动安装。需要使用已集成该扩展的 Orca 构建版本。头像和 motto 按 Orca Profile 保存，同一 Profile 切换云登录身份不会创建另一份资料。

## 本地校验

orca plugin validate <plugin-directory> --json
orca plugin check <plugin-directory> --json

截图中的命令和对话仅用于视觉展示，不会执行。

## License

MIT
