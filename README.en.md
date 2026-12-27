# QQ-Theme for Orca

[简体中文](README.md) · [Install and restore](docs/INSTALL.md#english) · [Build from source](docs/BUILD.md#english) · [Compatibility](docs/COMPATIBILITY.md#english)

A conversation-first Windows layout for Orca. The sidebar brings together the conversations available in your window. The two-level header keeps Orca's chat, terminal and split-pane actions within reach. The desktop Beta and the original Orca share a profile and are intended to run one at a time.

![The Windows desktop Beta showing the conversation sidebar, two-level header and native chat](images/desktop-dark.png)

The screenshots show a running Windows preview with sample conversations and messages. See the [Chinese README](README.md) for light mode, the detached window and avatar changes.

| Edition | Features | Installation |
| --- | --- | --- |
| Desktop Beta 1.0.0-beta.2 | Cross-workspace conversations, pinning, native renaming, display aliases, avatars, a resizable composer and appearance settings | Extract the Windows x64 ZIP and run `Orca QQ.exe`. The matching installation of Orca 1.4.323 is required. |
| Marketplace theme 1.0.3 | QQ Dark and QQ Light in the standard Orca layout | Install QQ-Theme from Orca's plugin marketplace and select a theme under Settings → Appearance. |

The Windows x64 ZIP reuses the local Orca runtime. The measured download size fell from 357.82 MiB to 68.52 MiB.

Build the [desktop ZIP](docs/BUILD.md#english) locally or get it from a Windows Beta workflow run where the workflow has been enabled. This project does not automatically publish Releases.

Filter by unread, pending or starred conversations. The default contact icon and name follow the agent picked in an empty chat and the active agent during a conversation. Custom avatars and names take precedence.

Right-click a conversation for native actions. Use the sidebar project button and the title-bar tabs toggle to return to Orca's project view and tabs. The profile and appearance controls are in the top bar. If the original app has updated, quit the Beta and open Orca from the Start menu until a matching Beta is available.

[Architecture and experimental results](docs/ARCHITECTURE.md) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)
