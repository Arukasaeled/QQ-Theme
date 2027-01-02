# QQ-Theme for Orca · Desktop Alpha 1

[简体中文](README.md) · [Install and restore](docs/INSTALL.md#english) · [Build from source](docs/BUILD.md#english) · [Compatibility](docs/COMPATIBILITY.md#english)

A conversation-first Windows layout for Orca. The sidebar brings together the conversations available in your window. The two-level header keeps Orca's chat, terminal and split-pane actions within reach. Desktop Alpha 1 is the stable release track paired with experimental Beta 9. Alpha 1 pairs with Beta 9, and later Alpha N versions pair with Beta N+8. The desktop app and original Orca share a profile and are intended to run one at a time.

Two-account acceptance uses isolated instances with separate profiles, workspaces, Agent settings and credential stores. The user signs in to a different Orca account in each instance. Everyday personal profiles stay untouched.

![The Windows desktop Beta showing the conversation sidebar, two-level header and native chat](images/desktop-dark.png)

The screenshots show a running Windows preview with sample conversations and messages. See the [Chinese README](README.md) for light mode, narrow layouts, detached chats and split panes.

| Edition | Features | Installation |
| --- | --- | --- |
| Stable desktop Alpha 1.0.0-alpha.1 | Conversation-first QQ layout, ordinary chat, groups and spaces, optional sealed letters, capability templates, delegated file review and erasure entry points while retaining native workspaces, queues, mobile and Bot side chats | [Windows x64 release](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-alpha.1). Requires Orca 1.4.326 and Electron 45.8.2. |
| Marketplace theme 1.0.3 | QQ Dark and QQ Light in the standard Orca layout | Install QQ-Theme from Orca's plugin marketplace and select a theme under Settings → Appearance. |

Alpha 1 is the stable desktop release track, paired with experimental Beta 9. QQ friends can exchange direct messages and selected Session text as static cards. A shared room holds a time-limited projection with its own lifecycle. A room owner can review and quote a single comment or message into the original native draft. Orca keeps control of sending and execution. The service can read ordinary social content. Optional sealed letters encrypt body and attachments on client devices while metadata remains visible to the service. Only a managed issuer may read `issuer.key` and sign short-lived proofs. Ordinary devices use their own device key and approved public keys. The signing private key is never shipped in a client package.

| Evidence boundary | Current status |
| --- | --- |
| Implemented | Beta 9 desktop changes, social chat/groups/spaces, capability directory, delegation UI and transactional service paths, sealed letters, API and local migration entry points exist in the worktree. |
| Verified for this release | Focused Alpha/Beta update ordering, stable-channel filtering and update comparison tests passed 24/24. The Windows release workflow builds and verifies the ZIP, manifest and native launcher tests on a clean runner. |
| Verified with two accounts | The user sent ordinary friend message `hi` from isolated account A. Isolated account B received it within milliseconds. Historical card and post results do not verify the current native Session sharing path. |
| Verified across devices | No physical cross-device record exists. Two instances on one machine and WSL are separate test environments. |
| External configuration needed | Real accounts, Cloudflare public resources, certificates and a managed identity broker, plus model licensing and billing review. See [social/CLOUD.md](social/CLOUD.md). |
| Not implemented | Public-client login through a trusted identity broker, online DO bulk import/export and chunked migration for large databases. |

Extracting and selecting native Session text before real delivery, offline catch-up, restart, revocation and the B→A→B delegation loop still need real-account Electron acceptance. The share walkthrough recording remains pending.

Session ownership, file ownership, execution identity and model cost attribution remain separate. B keeps the original file and path. A executes an approved copy on A's device. B reviews the Diff before applying it. Rule tools supply no evidence of a real model call or a billable usage event. Use [Beta 3 and its checksum](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3) with Orca 1.4.323. Prepare a matching ZIP, quit completely and back up the profile before updating Orca through the official channel.

Get the Alpha 1 [desktop ZIP, SHA-256 and compatibility manifest](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-alpha.1). Later builds are also available as artifacts from the Windows Desktop workflow.

Check for updates in Settings → General, the application menu or the tray. Orca and desktop ZIP checks run independently. Retry failed checks and review the release notes if compatibility is unknown.

Filter by unread, pending or starred conversations. The default contact icon and name follow the agent picked in an empty chat and the active agent during a conversation. Custom avatars and names take precedence.

Use `Ctrl+K` to find chats, workspaces, prompts and actions. Hold `Alt` and hover another conversation to preview it. Drag a chat to an edge to split the view or outside the window to detach it. Pin replies to compare two snapshots, then copy or remove either column.

Right-click a conversation for native actions. Use the sidebar project button and the title-bar tabs toggle to return to Orca's project view and tabs. Open your profile and appearance settings from the title bar. Wide windows show announcements above a searchable member list. If the original app has updated, quit the Beta and open Orca from the Start menu until a matching Beta is available.

[Roadmap (Chinese)](docs/UPDATE-TODO.md) · [Architecture and experimental results](docs/ARCHITECTURE.md) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)
