# QQ-Theme for Orca

[简体中文](README.md) · [Install and restore](docs/INSTALL.md#english) · [Build from source](docs/BUILD.md#english) · [Compatibility](docs/COMPATIBILITY.md#english)

A conversation-first Windows layout for Orca. The sidebar brings together the conversations available in your window. The two-level header keeps Orca's chat, terminal and split-pane actions within reach. The desktop Beta and the original Orca share a profile and are intended to run one at a time.

![The Windows desktop Beta showing the conversation sidebar, two-level header and native chat](images/desktop-dark.png)

The screenshots show a running Windows preview with sample conversations and messages. See the [Chinese README](README.md) for light mode, narrow layouts, detached chats and split panes.

| Edition | Features | Installation |
| --- | --- | --- |
| Desktop Beta 1.0.0-beta.8 | Optional workspace links, managed [friends and sharing](social/README.md), workspace announcements and members, quoted replies, pinned comparisons, split panes and detached chats | Extract the Windows x64 ZIP and run `Orca QQ.exe`. The matching installation of Orca 1.4.326 is required. |
| Marketplace theme 1.0.3 | QQ Dark and QQ Light in the standard Orca layout | Install QQ-Theme from Orca's plugin marketplace and select a theme under Settings → Appearance. |

Beta 8 supports automatic and manual installation selection. It is an unpublished local build. Use [Beta 3 and its checksum](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3) with Orca 1.4.323. Prepare a matching ZIP, quit completely and back up the profile before updating Orca through the official channel.

Build the [desktop ZIP](docs/BUILD.md#english) locally or get it from a Windows Beta workflow run where the workflow has been enabled. This project does not automatically publish Releases.

Check for updates in Settings → General, the application menu or the tray. Orca and desktop ZIP checks run independently. Retry failed checks and review the release notes if compatibility is unknown.

Filter by unread, pending or starred conversations. The default contact icon and name follow the agent picked in an empty chat and the active agent during a conversation. Custom avatars and names take precedence.

Use `Ctrl+K` to find chats, workspaces, prompts and actions. Hold `Alt` and hover another conversation to preview it. Drag a chat to an edge to split the view or outside the window to detach it. Pin replies to compare two snapshots, then copy or remove either column.

Right-click a conversation for native actions. Use the sidebar project button and the title-bar tabs toggle to return to Orca's project view and tabs. Open your profile and appearance settings from the title bar. Wide windows show announcements above a searchable member list. If the original app has updated, quit the Beta and open Orca from the Start menu until a matching Beta is available.

[Roadmap (Chinese)](docs/UPDATE-TODO.md) · [Architecture and experimental results](docs/ARCHITECTURE.md) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)
