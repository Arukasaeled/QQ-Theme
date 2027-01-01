# QQ-Theme for Orca · Desktop Beta 9

[简体中文](README.md) · [Install and restore](docs/INSTALL.md#english) · [Build from source](docs/BUILD.md#english) · [Compatibility](docs/COMPATIBILITY.md#english)

A conversation-first Windows layout for Orca. The sidebar brings together the conversations available in your window. The two-level header keeps Orca's chat, terminal and split-pane actions within reach. The desktop Beta and the original Orca share a profile and are intended to run one at a time.

Beta 9 two-account acceptance uses two fresh isolated instances with separate profiles, workspaces, Agent settings and credential stores. The user signs in to a different real Orca account in each instance. Beta 8 login state and everyday personal profiles stay untouched.

![The Windows desktop Beta showing the conversation sidebar, two-level header and native chat](images/desktop-dark.png)

The screenshots show a running Windows preview with sample conversations and messages. See the [Chinese README](README.md) for light mode, narrow layouts, detached chats and split panes.

| Edition | Features | Installation |
| --- | --- | --- |
| Desktop Beta 1.0.0-beta.9 | Conversation-first QQ layout, ordinary chat, groups and spaces, optional sealed letters, capability templates, delegated file review and erasure entry points while retaining native workspaces, queues, mobile and Bot side chats | Unpublished local candidate. Requires Orca 1.4.326 and Electron 45.8.2. The working build tree is `Local/Build/orca-qq-beta9`. |
| Marketplace theme 1.0.3 | QQ Dark and QQ Light in the standard Orca layout | Install QQ-Theme from Orca's plugin marketplace and select a theme under Settings → Appearance. |

Beta 9 is an unpublished local candidate. QQ friends can exchange direct messages and selected Session text as static cards. A shared room holds a time-limited projection with its own lifecycle. In the current source, a room owner can review and quote a single comment or message into the original native draft. Orca keeps control of sending and execution. The service can read ordinary social content. Optional sealed letters encrypt body and attachments on client devices while metadata remains visible to the service. Only a managed issuer may read `issuer.key` and sign short-lived proofs. Ordinary devices use their own device key and approved public keys. The signing private key is never shipped in a client package.

| Evidence boundary | Current status |
| --- | --- |
| Implemented | Beta 9 desktop changes, social chat/groups/spaces, capability directory, delegation UI and transactional service paths, sealed letters, API and local migration entry points exist in the worktree. |
| Locally verified | The `78f0c816` candidate has service, browser, local Cloudflare, type checking and portable-package results in the [Beta 9 acceptance notes](../Local/QA/QQ-Beta9/README.md). |
| Verified with two accounts | Two isolated official Orca accounts using `78f0c816` verified card delivery and friends-only posts with fixed test text. See the [sanitized account record](../Local/QA/QQ-Beta9/accounts.md). |
| Verified across devices | No physical cross-device record exists. Two instances on one machine and WSL are separate test environments. |
| External configuration needed | Real accounts, Cloudflare public resources, certificates and a managed identity broker, plus model licensing and billing review. See [social/CLOUD.md](social/CLOUD.md). |
| Not implemented | Public-client login through a trusted identity broker, online DO bulk import/export and chunked migration for large databases. |

Extracting and selecting native Session text before real delivery, offline catch-up, restart, revocation and the B→A→B delegation loop still need real-account Electron acceptance. The share walkthrough recording remains pending.

Session ownership, file ownership, execution identity and model cost attribution remain separate. B keeps the original file and path. A executes an approved copy on A's device. B reviews the Diff before applying it. Rule tools supply no evidence of a real model call or a billable usage event. Use [Beta 3 and its checksum](https://github.com/Arukasaeled/QQ-Theme/releases/tag/desktop-v1.0.0-beta.3) with Orca 1.4.323. Prepare a matching ZIP, quit completely and back up the profile before updating Orca through the official channel.

Build the [desktop ZIP](docs/BUILD.md#english) locally or get it from a Windows Beta workflow run where the workflow has been enabled. This project does not automatically publish Releases.

Check for updates in Settings → General, the application menu or the tray. Orca and desktop ZIP checks run independently. Retry failed checks and review the release notes if compatibility is unknown.

Filter by unread, pending or starred conversations. The default contact icon and name follow the agent picked in an empty chat and the active agent during a conversation. Custom avatars and names take precedence.

Use `Ctrl+K` to find chats, workspaces, prompts and actions. Hold `Alt` and hover another conversation to preview it. Drag a chat to an edge to split the view or outside the window to detach it. Pin replies to compare two snapshots, then copy or remove either column.

Right-click a conversation for native actions. Use the sidebar project button and the title-bar tabs toggle to return to Orca's project view and tabs. Open your profile and appearance settings from the title bar. Wide windows show announcements above a searchable member list. If the original app has updated, quit the Beta and open Orca from the Start menu until a matching Beta is available.

[Roadmap (Chinese)](docs/UPDATE-TODO.md) · [Architecture and experimental results](docs/ARCHITECTURE.md) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)
