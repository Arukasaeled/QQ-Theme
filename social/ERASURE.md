# Account erasure

`POST /v1/erase` is available to an authenticated managed service session. The request body must contain exactly `{ "confirm": "<18-hex service id>" }`. Paired device sessions are rejected with `managed_only`.

The service refuses erasure while a pending delegated write has an active lease. A successful transaction removes the identity, devices, friendships, blocks, requests, owned rooms and chats, authored social data, and delegation records. Third-party data remains where its owner still has a valid grant. Replies to erased messages lose only the quotation pointer. Replay proofs are retained so an old proof cannot be reused.

After commit, the transport deletes every bearer session for the identity and closes its live sockets with code 1008. A repeated manual sign-in for the same external subject creates a new service identity with no friends or paired devices. Old bearer tokens and old paired-device proofs remain invalid.

The desktop resume path may include an optional signed `resume` claim containing the expected previous 18-hex service id. A mismatch after erasure must fail closed with `identity_changed`. Manual sign-in remains the recovery path and is allowed to create the new identity.

## Evidence

- `social/tests/erasure.test.mjs` covers four transactional cases plus local HTTPS/WSS multi-session erasure.
- `social/cloud/protocol.test.mjs` covers the Durable Object path, hibernated WebSockets, third-party preservation, identity recreation, and final member-generation/roster validation.
- `Local/QA/QQ-Beta9/checks/erasure-integration.log` records the combined local result. The current run is 8/8 passing.

These tests use disposable local databases and generated test keys. They do not verify public deployment, external identity providers, Cloudflare quotas, or cross-physical-device delivery.
