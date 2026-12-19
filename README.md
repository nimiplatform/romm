# RomM Companion (Nimi Desktop)

_Real RomM Retro Game Library Companion connecting directly to your self-hosted RomM server via the official RomM REST API._

This repository adapts [RomM](https://github.com/rommapp/romm) as a native Nimi Desktop (`native` Electron) companion client built with TypeScript, React, Vite, and Tailwind CSS, preserving RomM's official isotipo artwork and AGPL-3.0 license.

## Upstream Attribution & License

- **Upstream repository**: https://github.com/rommapp/romm
- **License**: [AGPL-3.0](LICENSE)
- **Official brand artwork**: Preserves upstream RomM isotipo mark (`assets/icon.png`, `public/icon.svg`)

## Architecture

- **Real RomM Server Connection (Zero Fake Data)**: Connects directly to your own local/LAN (`http://`) or remote (`https://`) self-hosted RomM server via `GET /api/heartbeat`, `POST /api/token` (OAuth2 password grant) or Bearer/Basic auth, `GET /api/users/me`, `GET /api/platforms`, `GET /api/roms`, `GET /api/roms/{id}`, `GET /api/collections`, `GET /api/stats`, and same-origin `/assets/romm/resources/...` cover art.
- **Scoped Main-Process Proxy (`src-electron/romm-proxy.ts`)**: Persists server origin and credentials (encrypted with OS `safeStorage` when available) under `userData/romm-companion/`, restricts outbound requests strictly to your configured origin (`403` on unconfigured hosts, cloud metadata, and link-local addresses), strips auth headers on bodyless cross-origin redirects, and fails closed (`403`, 0 bytes forwarded) on cross-origin redirects carrying a request body.
- **On-Demand Retro Guide Copilot (`guide` slot, `Alt+R`)**: Grounded "What to Play Next" backlog picks, spoiler-free retro gameplay tips & control reminders, and collection curation advice strictly from live connected RomM metadata.
- **Cross-App Library Integration (`integration.provide`)**: Registers `io.github.nimiplatform.romm.library.v1` exposing live server-backed `library.list_platforms`, `library.list_roms`, and `library.get_stats` (fail-closed when disconnected, never exposing raw credentials).

## Development

```bash
pnpm install
pnpm run typecheck
pnpm run test:app
pnpm run build
pnpm run build:electron
pnpm exec nimi-app check
```
