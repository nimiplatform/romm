# RomM — Self-Hosted Retro Game Library Companion

RomM is a native desktop companion for your own self-hosted [RomM](https://romm.app) retro game library server. Connect directly to your local, LAN (`http://`), or remote (`https://`) RomM server over the official RomM REST API to browse your real retro platforms, inspect game metadata and proxied cover artwork, explore your collections, consult an on-demand **Retro Guide Copilot** (`Alt+R`), and share read-only library metadata with approved Nimi apps.

This app is a **real RomM companion client** — it does not bundle FastAPI, MariaDB, Valkey/Redis, or any copyrighted ROM files, and it includes zero fake demo games.

## First Steps

1. **Have your self-hosted RomM server ready** — Ensure your RomM server is reachable over your local network (`http://192.168.x.x:8080`, `http://127.0.0.1:8080`) or HTTPS (`https://romm.example.com`).
2. **Connect your server** — Launch RomM in Nimi, enter your server URL, and authenticate using either:
   - **Username & Password** (exchanges credentials for an OAuth2 Bearer token via `POST /api/token`, or optional HTTP Basic Auth), or
   - **API / Client Token** (attaches a user-supplied Bearer token).
   Click **Test Connection** to verify `GET /api/heartbeat` and `GET /api/users/me`, then click **Connect**.
3. **Browse platforms, collections, and game details** — Navigate platforms with real ROM counts in the sidebar, switch to **Collections** (`GET /api/collections`), search across titles (`GET /api/roms`), toggle between Grid and List layouts, and click any title to inspect full metadata (`GET /api/roms/{id}`), including genres, regions, release year, file size, summary, and proxied cover art.
4. **Switch or disconnect anytime** — Use **Switch Server** or **Disconnect** in the sidebar to clear your saved server credentials and proxy allowlist on this PC.

## On-Demand Retro Guide Copilot (Nimi Runtime)

Press **`Alt+R`** or click **Retro Guide** in the toolbar whenever you want on-demand retro gaming assistance grounded strictly in your live connected RomM library (`guide` text generation slot):

- **What to Play Next** — Recommends backlog picks directly from the real platforms and games currently loaded from your RomM server.
- **Spoiler-Free Tips & Controls** — Provides spoiler-free progression tips and manual-style control reminders grounded in the selected game's real platform, genres, regions, and metadata.
- **Collection Curation** — Suggests themed collections and library organization ideas built strictly from your live RomM catalog and existing collections.

Connecting to your RomM server and browsing your entire library work directly without Nimi sign-in. Connecting Nimi Runtime is requested only on demand when you invoke the Retro Guide Copilot or register cross-app integrations.

## Cross-App Library Integration

When connected to Nimi Runtime, RomM registers the read-only integration `io.github.nimiplatform.romm.library.v1` backed live by your connected RomM server:

- `library.list_platforms`: lists real retro platforms and ROM counts from `GET /api/platforms`.
- `library.list_roms`: queries `GET /api/roms` filtered by `platform_id`, `collection_id`, `search_term`, `limit`, and `offset` and returns sanitized game metadata.
- `library.get_stats`: reads live server totals from `GET /api/stats` and per-platform breakdowns from `GET /api/platforms`.

All operations fail closed when no RomM server is connected or when invalid arguments are supplied, and they never expose your RomM tokens or passwords.

## Data Handling & Security

- **Scoped Main-Process Proxy** — All RomM API requests and cover artwork requests flow through an Electron main-process proxy bound strictly to your selected RomM server origin, configured base path, and active session `connectionId` (`403` for any unconfigured host, cloud metadata address, link-local SSRF target, path traversal, or stale session). Auth headers are injected exclusively inside the main process (never forwarded from or exposed back to the renderer), credential headers (`Authorization`, `Cookie`, `x-api-key`, and token headers) plus credential query parameters are stripped on bodyless cross-origin redirects, and all cross-origin `307`/`308` redirects fail closed (`403`, zero bytes forwarded).
- **Encrypted Credential Storage & Session-Only Fail-Closed Mode** — Your RomM server URL, verified user summary, allowlist, and credentials are saved with serialized atomic owner-only (`0600`) writes inside the Nimi Host profile under `userData/romm-companion/` (`connection.json` and `proxy-allowlist.json`), with auth credentials encrypted via Electron `safeStorage`. Credentials are never written in plaintext or to `localStorage`: if OS encryption is unavailable, credentials remain strictly in session-only process memory and the disk allowlist is cleared; any legacy plaintext secrets are automatically purged on load, save, or disconnect.
- **Zero Publisher Telemetry** — This companion talks solely to the self-hosted RomM server you configure and collects no analytics, ads, or crash telemetry.

## Limitations

- Requires an existing self-hosted RomM server reachable from this PC.
- Provides honest read-only library metadata, cover art lookup, and favorites/collections readback only — ROM downloads, ROM execution, emulator launching, ROM uploads, metadata rescans, and server administration remain in your RomM web interface or dedicated desktop emulators.
- **Retro Guide Copilot** requires a text-generation model configured in Nimi Runtime.

## Help & Upstream Project

- RomM Nimi companion issues & support: https://github.com/nimiplatform/romm/issues
- Upstream RomM project (AGPL-3.0): https://github.com/rommapp/romm
- RomM official documentation: https://docs.romm.app
