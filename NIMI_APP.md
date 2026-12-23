# RomM — Self-Hosted Retro Game Library Companion

RomM is a native desktop companion for your own self-hosted [RomM](https://romm.app) retro game library server. Connect directly to your local, LAN (`http://`), or remote (`https://`) RomM server over the official RomM REST API to browse your real retro platforms, inspect game metadata and proxied cover artwork, explore your collections, consult an on-demand **Retro Guide Copilot** (`Alt+R`), and share read-only library metadata with approved Nimi apps.

This app is a **real RomM companion client** — it does not bundle FastAPI, MariaDB, Valkey/Redis, or any copyrighted ROM files, and it includes zero fake demo games.

## First Steps

1. **Have your self-hosted RomM server ready** — Ensure your RomM server is reachable over your local network (`http://192.168.x.x:8080`, `http://127.0.0.1:8080`) or HTTPS (`https://romm.example.com`).
2. **Connect your server** — Launch RomM in Nimi and enter your server URL. Choose **Username & Password** or **API / Client Token**. Check the address before you continue. Both **Test Connection** and **Connect** send your sign-in details to the server you enter. Testing is optional. Choose **Connect** to open your library.
3. **Browse platforms, collections, and game details** — Navigate platforms with real ROM counts in the sidebar, switch to **Collections** (`GET /api/collections`), search across titles (`GET /api/roms`), toggle between Grid and List layouts, and click any title to inspect full metadata (`GET /api/roms/{id}`), including genres, regions, release year, file size, summary, and proxied cover art.

## Switch servers or disconnect

Choose **Switch Server** in the sidebar to enter a different server or account. Your current connection stays active while the form is open, including during **Test Connection**. Choose **Cancel** to return to the same library. Choose **Connect** to verify the new details and replace the current connection. If verification fails, your existing connection stays in place.

**Sharing this computer?** Signing out of Nimi or switching Nimi accounts leaves your RomM connection in place. Choose **Disconnect** in the RomM sidebar to end the connection and clear the saved server and user details, credentials and proxy allowlist from this local profile. **Wait for the sign-in form to reappear before handing over the computer.** Your account and library remain on the server.

## On-Demand Retro Guide Copilot (Nimi Runtime)

Press **`Alt+R`** or click **Retro Guide** in the toolbar. Choose a topic and optionally enter a question.

- **What to Play** — Ask for picks from the games you have loaded.
- **Tips & Controls** — Ask for spoiler-free hints or control reminders for the selected game.
- **Collections** — Get ideas for grouping games into themed collections.

You can browse without signing in to Nimi. **Ask Retro Guide** sends your question, current filter, selected game details and a sample of loaded platforms, games and collections to the model configured in Nimi Runtime. This can include ratings, play status and collection descriptions.

The guide labels its responses as AI-generated. Check the suggestions before sharing them. **Copy** puts only the response text on your clipboard, without the AI label.

## Cross-App Library Integration

When connected to Nimi Runtime, RomM offers three read-only operations. Each requires approval in Home. Approved apps receive your current RomM server address with the results.

- `library.list_platforms` lists platforms and ROM counts.
- `library.list_roms` searches games and returns metadata such as titles, file names, sizes, genres and cover paths.
- `library.get_stats` returns the server version, platform and game counts, storage totals and counts of saves, states and screenshots.

These operations require an active RomM connection. They cannot change your library or retrieve your ROM files, passwords or tokens.

## Data Handling & Security

- **Library access** — RomM routes library and cover requests through a local proxy that allows only the active server and session.
- **Saved connections** — RomM stores your server address, server version, user details and proxy allowlist in the app's local profile. User details can include your username, email and role. RomM uses your operating system's encryption to save credentials for the next launch.
- **Session-only connections** — If encryption is unavailable, credentials stay in memory and the saved proxy allowlist is cleared. The server and user details remain on disk. You'll need to sign in to RomM again after quitting the app.
- **Telemetry** — The companion collects no publisher analytics or crash telemetry.

## Limitations

- Requires an existing self-hosted RomM server reachable from this PC.
- Provides honest read-only library metadata, cover art lookup, and favorites/collections readback only — ROM downloads, ROM execution, emulator launching, ROM uploads, metadata rescans, and server administration remain in your RomM web interface or dedicated desktop emulators.
- **Retro Guide Copilot** requires a text-generation model configured in Nimi Runtime.

## Help & Upstream Project

- RomM Nimi companion issues & support: https://github.com/nimiplatform/romm/issues
- Upstream RomM project (AGPL-3.0): https://github.com/rommapp/romm
- RomM official documentation: https://docs.romm.app
