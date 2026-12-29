# Changelog

## Desktop 1.0.0-beta.4 (unreleased)

- Requires the official Windows x64 build of Orca 1.4.326 at `27524a42ce82a97ec55cf1ea27f0c7c4179a1dd2` with Electron 45.8.2. Keep Beta 3 for 1.4.323.
- Settings, the app menu and the tray share read-only checks for stable Orca and QQ desktop ZIP releases. Each feed has its own result and retry. The external `qq-desktop.json` names the required build, architecture, ZIP and SHA-256. A missing or invalid manifest leaves compatibility unconfirmed.
- The main title bar holds the avatar, nickname and optional signature. Wide workspace panels show announcements and searchable members together.
- Prepare a matching ZIP, quit completely, back up the profile, update through Orca and extract QQ to a fresh folder. On mismatch the launcher offers release information, diagnostics and a return to Orca.
- Local validation used isolated sample data. Live models, remote sessions, personal profiles, cross-machine deployment and hosted CI remain unverified. See [compatibility](docs/COMPATIBILITY.md).

## Desktop 1.0.0-beta.3

- The QQ layout uses edge-aligned bubbles, a top composer toolbar, a slim navigation rail and a compact usage indicator. Detached chats share the same layout.
- Search commands with Ctrl+K, preview another chat with Alt, drag to split or detach, and open the right sidebar for project notes and workspace members.
- Quote replies and code or pin snapshots from different chats. Pick a snapshot from the tray, compare two columns, and copy or remove each independently.
- Counters roll by digit. Theme changes reveal from the click position. Both respect reduced motion.
- The native launcher distinguishes an older QQ instance from the original Orca and shows build revisions in diagnostics. ZIP builds include a separate SHA-256 checksum.

## Desktop 1.0.0-beta.2

- The Windows launcher reuses the matching Orca installation and can wait for the original app to exit. Launch failures include a log and redacted diagnostics.
- Chat avatars follow the selected agent before the first message and live agent changes afterwards. Custom avatars appear in the sidebar, heading, assistant messages and detached windows.
- The sidebar shows pending work, drafts, previews and activity. Chats gain a compact resizable composer, clearer message boundaries and reduced-motion-aware transitions.

## Desktop 1.0.0-beta.1

- Orca 1.4.323 support on Windows x64 through a portable ZIP, with installed-build checks and an original-app shortcut.
- Conversation-first navigation across workspaces within the current Orca window. Pin, rename, open and close through native Orca actions.
- Two-level header, switching between conversation and native views, custom profile and conversation display, appearance settings, and an adjustable composer.
- Virtual scrolling in the conversation sidebar. The chat uses Orca's native pagination and message virtualization.

## Marketplace 1.0.3

- QQ Dark and QQ Light palettes updated for Orca's contrast checks. The standard Orca layout is retained.
