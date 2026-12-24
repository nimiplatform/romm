> **Independent Nimi adaptation** of [rommapp/romm](https://github.com/rommapp/romm)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/romm/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# RomM Companion (Nimi Desktop)

_Real RomM Retro Game Library Companion connecting directly to your self-hosted RomM server via the official RomM REST API._

This repository adapts [RomM](https://github.com/rommapp/romm) as a native Nimi Desktop (`native` Electron) companion client built with TypeScript, React, Vite, and Tailwind CSS, preserving RomM's official isotipo artwork and AGPL-3.0 license.

## Upstream Attribution & License

- **Upstream repository**: https://github.com/rommapp/romm
- **License**: [AGPL-3.0](LICENSE)
- **Official brand artwork**: Preserves upstream RomM isotipo mark (`assets/icon.png`, `public/icon.svg`)

## Architecture

- **Real RomM Server Connection (Zero Fake Data)**: Connects directly to your own local/LAN (`http://`) or remote (`https://`) self-hosted RomM server via `GET /api/heartbeat`, `POST /api/token` (OAuth2 password grant) or Bearer/Basic auth, `GET /api/users/me`, `GET /api/platforms`, `GET /api/roms`, `GET /api/roms/{id}`, `GET /api/collections`, `GET /api/stats`, and same-origin `/assets/romm/resources/...` cover art.
- **Scoped Main-Process Proxy (`src-electron/romm-proxy.ts`)**: Persists server metadata and `safeStorage`-encrypted credentials via serialized atomic `0600` writes under `userData/romm-companion/` (failing closed to session-only memory when OS encryption is unavailable and purging any legacy plaintext secrets), binds main-process auth injection strictly to the selected server origin and active session `connectionId`, rejects unconfigured/SSRF/traversal targets (`403`), strips credential headers and query parameters on bodyless cross-origin redirects, and fails closed (`403`, 0 bytes forwarded) on cross-origin `307`/`308` redirects.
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
