# SideQuest LAN Chat
<!-- impeccable:product-schema 1 -->

## Platform
web

## Stack
Node.js HTTP server and plain HTML/CSS/JavaScript. Implementation choice: no installation or external service required.

## Users
People connected to the same Wi-Fi or LAN who want to chat together.

## Product Purpose
Open the host computer's LAN address in a browser, choose a nickname, and chat in one shared room.

## Capabilities and Constraints
Nickname-only entry. Shared messages and online presence. Local network only; no hosting publication. The host must remain running. Messages are temporary and reset on server restart. This is a terminal-styled chat interface, not shell access.

Local GIF reaction picker: target 100 unique meme/people/animal animations, chosen by the user over animated emoji. One-time host-side download, actual files stored under .data/gifs, restart persistence, Indonesian/English tag search, click-to-send, no user uploads. Only installed catalog entries are shown. Once the pack is complete, startup and all player media/search requests work over LAN without internet or GIF service API calls. Text drafts stay intact. Asset installation is currently unverified because this execution environment blocks network downloads; startup prepares missing assets on the user host.

Mini Undercover in the same room: 4–12 players, one Undercover, one Mr. White, remaining Villagers. Opt-in lobby, host starts/resets, private words, turn-based clues, persistent in-game chat without switching tabs, simultaneous secret votes, elimination, one last guess for eliminated Mr. White, final per-player role/word reveal and a public Mr. White elimination label, and replay. Rules are a documented simplified variant. Game state also resets on server restart. Reconnecting preserves seats during the session's 45-second grace period; leaving or expiry forfeits the seat.

## Brand Commitments
User requested a simple browser terminal. Indonesian interface. SideQuest is a working name inferred from the workspace.
