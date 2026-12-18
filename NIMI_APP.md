# RomM — Retro Game Museum & ROM Vault

RomM is a local-first retro game catalog, ROM metadata inspector, save-state log, and cheat vault covering **SNES**, **Game Boy Advance**, **PlayStation**, **Nintendo 64**, **Sega Saturn**, **Dreamcast**, and **Arcade**. Browse glossy platform box-art shelves, verify real `.rom` and `.sav` file checksums in your browser via Web Crypto SHA-256 and CRC32, curate retro playlists, track completion analytics, export or import LaunchBox XML / JSON / CSV archives, and consult an optional **AI Retro Game Historian** on demand.

## First Steps

1. **Explore the retro museum immediately** — RomM opens with 16 classic titles across 7 iconic platforms complete with custom platform box-art sleeves, region and revision badges, CRC32/SHA-1 hashes, save-state logs, and cheat notes. No account, server, or sign-in is required.
2. **Filter by platform shelf, play status, or search** — Narrow your vault across **SNES**, **GBA**, **PlayStation**, **N64**, **Sega Saturn**, **Dreamcast**, and **Arcade**, filter by **Backlog**, **Playing**, **Beaten**, or **100% Completed**, toggle favorites, or search by title, developer, genre, filename, or checksum.
3. **Inspect ROM metadata, save-states, cheats, and live file hashes** — Open any game card to update play status, star rating, playtime, and personal notes, log timestamped save-state milestones, store GameShark / Action Replay / Game Genie codes, or drop a local `.rom` or `.sav` file to compute real browser-side **SHA-256** and **CRC32** hashes and verify integrity.
4. **Curate playlists & analyze completion progress** — Switch to **Collections** to manage themed playlists such as *16-Bit JRPG Classics* and *Weekend Co-Op & Arcade Action*, or open **Analytics** to inspect your platform breakdown chart, completion status ring, and full **JSON**, **CSV**, and **LaunchBox XML** export and import tools.

## Optional AI Retro Game Historian (Nimi Runtime)

Click **AI Historian** in the top bar whenever you want on-demand retro curation powered by your connected Nimi PC (`retro_historian` text generation slot):

- **Curate Classic Hidden Gems & Backlog Picks** — Analyzes your favorite platforms, top-rated classics, and beaten games to recommend 3 tailored retro titles with platform, year, developer, genres, and historical pitch, plus a **1-click Add Pick to Library** button.
- **Spoiler-Free Strategy & Boss Hints** — Generates structured, spoiler-conscious progression nudges, loadout tips, and missable warnings for any game in your vault, with one-click saving to your playthrough notes.

If Nimi is disconnected or `retro_historian` is not configured yet, invoking an AI action opens Nimi Center to guide setup while preserving your entire local library, save-states, cheats, and collections untouched.

## Cross-App Library Integration

When connected to Nimi Runtime, RomM passively registers a read-only local integration (`io.github.nimiplatform.romm.library.v1`) exposing `library.list_games` and `library.get_stats` so approved Nimi Apps can read your filtered retro catalog or completion statistics.

## Data & Privacy

- All game metadata, ratings, playtime logs, save-state slot notes, cheat entries, and curated collections are stored locally in your browser's `localStorage` on this device.
- Local `.rom` and `.sav` files dropped into the checksum analyzer are hashed entirely in memory inside your browser using the Web Crypto API and are never uploaded or transmitted anywhere.
- Only the catalog summary or the specific game and question you submit inside **AI Retro Historian** are sent to your configured Nimi Runtime model.

## Limitations

- This standalone local-first edition runs completely in the browser without requiring Python, FastAPI, MariaDB, Redis, Docker, or a remote ROM host server; it catalogs metadata, checksums, save-state notes, and cheats rather than hosting copyrighted ROM binaries or running embedded emulator cores.
- Box-art sleeves are rendered locally as custom platform-specific SVG artwork with zero external image hotlinks.

## Help & Upstream Project

- RomM Nimi adaptation & issue tracker: https://github.com/nimiplatform/romm/issues
- Upstream RomM project (AGPL-3.0): https://github.com/rommapp/romm
- RomM official documentation & community: https://romm.app
