# RomM (Nimi Local-First Edition)

_A sleek retro game museum, ROM metadata vault, save-state log, and cheat archive._

This repository adapts [RomM](https://github.com/rommapp/romm) into a fast, standalone, local-first Nimi App (`managed-web` + `web`) built with TypeScript, Vite, React, and Tailwind CSS, preserving RomM's midnight-violet/obsidian retro museum aesthetic, adaptive dark/light themes (`surface_tone: auto`), and AGPL-3.0 license.

## Upstream Attribution & License

- **Upstream repository**: https://github.com/rommapp/romm
- **Upstream baseline commit**: `215356b` (*chore(claude): add an opt-in Bash sandbox config (#6018)*)
- **License**: [AGPL-3.0](LICENSE) (preserved verbatim from upstream)
- **Official brand artwork**: Preserves upstream RomM isotipo mark (`assets/icon.png`, `public/icon.png`, `public/icon.svg`) and RomM v2 color tokens

## Key Capabilities

- **Multi-Platform Retro Game Library**: 16 iconic classics across SNES, GBA, PlayStation, N64, Sega Saturn, Dreamcast, and Arcade with bespoke platform-framed SVG box-art sleeves, region/revision tags, CRC32/SHA-1 verification badges, play status (`Backlog | Playing | Beaten | 100% Completed`), personal star ratings, playtime tracking, and favorites.
- **Game Detail, Save-State Vault, Cheat Vault & Web Crypto Analyzer**: Inspect metadata, log timestamped save-state milestones, store GameShark / Action Replay / Game Genie cheat notes, and drop local `.rom` / `.sav` files for live in-browser SHA-256 (Web Crypto) & CRC32 hashing.
- **Curated Collections & Completion Analytics**: Pre-seeded playlists (*16-Bit JRPG Classics*, *Weekend Co-Op & Arcade Action*, *Golden Age Metroidvanias & Deep Cuts*), interactive SVG platform breakdown & completion charts, and full **JSON / CSV / LaunchBox XML** export & import backed by `localStorage`.
- **On-Demand AI Retro Game Historian (`retro_historian` slot)**: Curates 3 structured retro hidden gems grounded in your favorite platforms and completed titles with 1-click **Add Pick to Library**, plus **Spoiler-Free Strategy & Boss Hints** for any selected game.
- **Cross-App Library Integration (`integration.provide`)**: Read-only `io.github.nimiplatform.romm.library.v1` provider exposing `library.list_games` and `library.get_stats`.

## Development

```bash
pnpm install
pnpm exec nimi-app sync
pnpm run dev:web        # http://127.0.0.1:4490
pnpm exec tsc --noEmit
pnpm test
pnpm run build
pnpm run build:web
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```
