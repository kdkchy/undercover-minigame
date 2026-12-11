---
name: SideQuest LAN Chat
description: A shared local terminal opened with a nickname.
colors:
  bg: "#101310"
  surface: "#151915"
  rule: "#2c342b"
  text: "#e1e8da"
  muted: "#9da995"
  green: "#b5ee83"
  error: "#ffb3a2"
  sidebar: "#131713"
  button-hover: "#25311f"
  primary-ink: "#17200f"
  primary-hover: "#caf5a6"
  field-border: "#56664a"
  participant-name: "#d6c499"
typography:
  body:
    fontFamily: '"SFMono-Regular", Consolas, "Liberation Mono", monospace'
    fontSize: "13px"
  display:
    fontSize: "clamp(24px,4.1vw,57px)"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-.04em"
  headline:
    fontSize: "clamp(24px,3vw,36px)"
    fontWeight: 500
    lineHeight: 1.35
    letterSpacing: "-.04em"
  label:
    fontSize: "11px"
  message:
    fontSize: "12px"
  metadata:
    fontSize: "10px"
  compact-metadata:
    fontSize: "9px"
  mobile-input:
    fontSize: "16px"
  game-result:
    fontSize: "18px"
rounded:
  control: "4px"
spacing:
  compact: "8px"
  control-gap: "12px"
  mobile-gutter: "18px"
  tablet-gutter: "24px"
  desktop-gutter: "36px"
components:
  button:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "10px 14px"
  button-primary:
    backgroundColor: "{colors.green}"
    textColor: "{colors.primary-ink}"
    rounded: "{rounded.control}"
    padding: "10px 14px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  field:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "5px 5px 5px 16px"
---

# Design System: SideQuest LAN Chat

## Overview

A shared local terminal: charcoal surfaces, phosphor green prompts, warm pale text, monospace type, and fine dividing rules. This documents the existing HTML/CSS implementation; no rendered browser review was available.

The interface uses compact terminal conventions for nickname entry, a shared message log, and presence. Indonesian copy and the simple browser-terminal direction come from the product commitment.

## Colors

Green marks prompts, local identity, live presence, and the primary action. Warm pale text carries readable content; muted text carries metadata. Charcoal background and surface tones separate the log, composer, and presence rail. Fine rules divide regions. Error salmon identifies failures; participant names use a warm sand accent while the current user's name stays green.

## Typography

The whole interface uses the system monospace stack in the frontmatter. The large wordmark and two-line welcome heading use tight tracking. Messages use 12px text with 1.7 line height; timestamps use 10px. Labels and sidebar headings are compact, mostly 11px. At the mobile breakpoint, nickname and message inputs use 16px type; the wordmark is 35px and welcome heading 27px.

## Layout

The shell fills 100dvh, caps width at 1800px, and has a 480px minimum height. A 78px header sits above the flexible workspace. Desktop uses a flexible terminal plus a 268px presence rail. After login, the terminal shows the game and persistent chat side by side. Both scroll independently; the chat composer stays below its transcript. At widths up to 1100px, game and chat stack in two bounded rows, with at least 180px reserved for chat. There are no activity tabs. Main horizontal gutters are 36px.

At widths up to 800px, the rail narrows to 215px and gutters become 24px. At widths up to 580px, gutters become 18px, the header becomes 62px, and the rail moves below the terminal as a compact horizontal strip capped at 105px. Commands and the sidebar closing text disappear there. The shell minimum height becomes 400px. At heights of at least 850px, the welcome area gains vertical breathing room.

For stacked layouts at heights up to 600px, allow document scrolling and reserve at least 240px for the game and 260px for chat. Short screens must not squeeze either area into an unusable strip.

## Elevation & Depth

There are no shadows or gradients. Tonal surfaces and single-pixel borders establish structure. Focus uses a green 2px outline with 4px offset; the nickname field also changes its border on focus within.

## Shapes

Controls have restrained 4px corners. Region boundaries remain straight; presence indicators are circular dots. The transcript uses aligned timestamp and content columns rather than message bubbles.

## Components

- **Buttons:** transparent outlined secondary actions; solid green nickname entry; green text send action. Hover changes the background. Disabled buttons reduce opacity to .55 and use the wait cursor.
- **Nickname field:** a bordered surface containing the prompt, input, and entry button. The focus border becomes green.
- **Composer:** a surface band with identity and keyboard hint above one inline input row.
- **GIF picker:** the GIF button opens a compact popup fixed within the viewport, with a reaction search, three-column image grid, close control, and local source attribution. Click a ready-made GIF to send; Escape or Close returns focus to the trigger. Text drafts remain intact. The popup has bounded viewport width/height and an independently scrolling grid; it must escape the room's clipped scroll areas. Failed images receive text recovery feedback; sent GIFs retain a local source link. There is no upload flow. Show the installed file count honestly, and explain the empty/partial pack without broken thumbnails. The user chose real meme/people/animal GIFs rather than animated emoji.
- **Transcript:** timestamps align beside wrapping, preformatted message text. Self names are green; system messages use muted text and a green dash prefix.
- **Game event log:** server-authored game announcements share the chat timeline and timestamps. Their body uses semantic `em` with italic muted text and no player nickname prefix; ordinary player chat stays upright. Private vote targets and unrevealed words never appear in announcements.
- **Presence rail:** compact list, count, invitation action, and command reference; collapses into the bottom strip on mobile.
- **Undercover:** a scrolling game panel stays visible beside or above the chat inside the existing terminal. The panel uses the same colors, fonts, rules, and 4px controls. A bordered private-word area reveals only on request. Lobby actions, turn-based clue input, voting controls, results, and clue history remain in normal document flow. Player rows use two columns on desktop and one below 800px; on mobile the clue/guess input and action stack. Status text announces phase changes; revealed roles use text badges. A dedicated notice names eliminated Mr. White and explains the final guess. Results replace the roster with a three-column name/role/word table, plus survival labels. Chat and its draft persist through all game transitions.
- **Motion:** background transitions last .15s. The welcome cursor blinks four times at 1.2s per cycle. Reduced-motion preference removes animations and transitions.

## Do's and Don'ts

- **Do** keep GIF picker rows at 108px with 76px thumbnails and vertical scrolling. Growing the catalog must add scrollable rows, never compress previews; heading, search, and source credit remain outside the scrolling grid.
- **Don't** use accordions for game instructions. Keep rules as open text below the game controls; the user explicitly rejected accordion UI.
- **Do** preserve the monospace hierarchy, green prompt accents, fine rules, and compact metadata.
- **Do** keep message content readable with wrapping and visible keyboard focus.
- **Don't** add visual depth that contradicts the existing flat terminal surfaces.
- **Don't** replace the implemented timestamp transcript with unrelated card or bubble styling.
