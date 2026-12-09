---
name: "Deriv Companion — Obsidian Desk"
description: "High-precision dark-first trading and digit-analysis design system combining Deriv's institutional clarity with DollarPrinter-style quantitative telemetry."
---

## Overview

Deriv Companion is a disciplined third-party analysis and one-tick contract execution desk for Deriv synthetic indices. The interface feels like a focused quantitative terminal: calm, high-contrast, and free of decorative noise. Every surface prioritizes legibility of live tick prices, 0–9 last-digit distributions, statistical confidence metrics, and one-click order execution.

- **Brand personality:** Precise, transparent, and disciplined.
- **Target audience:** Synthetic-index options traders and automated bot operators who monitor live ticks, evaluate statistical deviations, and execute capped 1-tick contracts.
- **Design style:** **Sharp Desk** — flat tonal layering on deep obsidian surfaces, crisp `1px` hairline borders, `4px` structural corners, and tabular monospaced figures.

## Colors

The palette is built around an obsidian neutral canvas (`#0D0E12` / `#121317`) paired with Deriv-inspired **Crimson** (`#E11D48`) for primary actions and real-account indicators, **Amber** (`#F59E0B`) for caution and barrier highlights, and **Emerald Teal** (`#00836C` / `#74D8BD`) for live feed status and positive expected value (EV).

- **Dark-first polarity:** Screens default to dark mode (`class="dark"` on `<html>`) to reduce eye strain during continuous tick monitoring, while retaining full light-mode token parity.
- **Semantic discipline:** Never use `tertiary` (positive EV / win) or `error` (negative EV / loss) decoratively; they strictly communicate statistical edge, feed state, or trade outcome.

```yaml
colors:
  accent-crimson: "#E11D48"
  accent-amber: "#F59E0B"
  accent-emerald: "#25B488"
  even-digit: "#5AA7E0"
  odd-digit: "#C48AE0"
  light:
    primary: "#B80035"
    on-primary: "#FFFFFF"
    primary-container: "#E11D48"
    on-primary-container: "#FFFAF9"
    secondary: "#855300"
    on-secondary: "#FFFFFF"
    secondary-container: "#FEA619"
    on-secondary-container: "#684000"
    tertiary: "#006855"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#00836C"
    on-tertiary-container: "#EEFFF7"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#FAF8FE"
    on-background: "#1A1B20"
    surface: "#FAF8FE"
    surface-dim: "#DBD9DF"
    surface-bright: "#FAF8FE"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F4F3F9"
    surface-container: "#EFEDF3"
    surface-container-high: "#E9E7ED"
    surface-container-highest: "#E3E2E7"
    on-surface: "#1A1B20"
    surface-variant: "#FFDADA"
    on-surface-variant: "#5C3F40"
    outline: "#906F70"
    outline-variant: "#E5BDBE"
    inverse-surface: "#2F3035"
    inverse-on-surface: "#F2F0F6"
    inverse-primary: "#FFB3B6"
  dark:
    primary: "#FFB3B6"
    on-primary: "#68001A"
    primary-container: "#E11D48"
    on-primary-container: "#FFFAF9"
    secondary: "#FFB95F"
    on-secondary: "#472A00"
    secondary-container: "#EE9800"
    on-secondary-container: "#5B3800"
    tertiary: "#74D8BD"
    on-tertiary: "#00382D"
    tertiary-container: "#00836C"
    on-tertiary-container: "#EEFFF7"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#0D0E12"
    on-background: "#E3E2E7"
    surface: "#121317"
    surface-dim: "#0D0E12"
    surface-bright: "#38393D"
    surface-container-lowest: "#0D0E12"
    surface-container-low: "#161820"
    surface-container: "#1F1F24"
    surface-container-high: "#292A2E"
    surface-container-highest: "#343439"
    on-surface: "#E3E2E7"
    surface-variant: "#292A2E"
    on-surface-variant: "#ABAAB0"
    outline: "#77767C"
    outline-variant: "#2F3035"
    inverse-surface: "#E3E2E7"
    inverse-on-surface: "#2F3035"
    inverse-primary: "#BE0037"
```

## Typography

**Editorial Quant** pairs **Outfit** for crisp geometric headlines and live price readouts, **DM Sans** for clean interface copy and form labels, and **Fira Code** for tabular numeric telemetry, digit tapes, z-scores, and balances. Every numeric readout uses `tabular-nums` so live tick updates never cause horizontal layout jitter.

```yaml
typography:
  display-lg:
    fontFamily: "Outfit"
    fontSize: 40px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Outfit"
    fontSize: 30px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Outfit"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Outfit"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-sm:
    fontFamily: "DM Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-md:
    fontFamily: "DM Sans"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "DM Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.25px
  label-sm:
    fontFamily: "DM Sans"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.5px
  mono-lg:
    fontFamily: "Fira Code"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Fira Code"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop screens use a **12-column fluid workspace grid** (`max-w-[1360px]`) with `16px` gutters and `20px` outer page padding. Mobile screens collapse to a single-column stack with `12px` gutters and `16px` outer padding. Internal card padding (`16px`) stays distinct from section-to-section spacing (`16px`–`24px`) so dense telemetry remains scannable.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 20px
```

## Elevation & Depth

Hierarchy relies on **tonal surface stepping** (`surface-container-lowest` `#0D0E12` -> `surface-container-low` `#161820` -> `surface-container` `#1F1F24`) paired with crisp `1px` `outline-variant` borders. Avoid drop shadows, glassmorphism, or backdrop blur so live numbers remain razor-sharp.

## Shapes

**Sharp Desk** geometry uses tight `4px` corners on panels, inputs, and buttons (`DEFAULT: 4px`), `2px` on digit tape chips (`xs: 2px`), and `9999px` only on circular 0–9 digit frequency rings and status pills.

```yaml
rounded:
  xs: 2px
  sm: 4px
  DEFAULT: 4px
  md: 6px
  lg: 8px
  full: 9999px
```

## Motion & Micro-interaction

Motion is mechanical and immediate. Button presses, tab switches, and tick highlights settle within `100ms` (`ease-out`), while drawers or modals enter in `200ms`. Nothing loops decoratively, and `prefers-reduced-motion` is respected.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Plain-spoken, honest, and disciplined. State probabilities and expected value clearly without hype or prediction claims (e.g., `"Past ticks only — not a forecast"`).
- **Capitalisation:** Sentence case for headings, buttons, and table headers; uppercase only for compact `11px` telemetry labels (`DEMO BALANCE`, `SMALL EDGE`, `NO TRADE`).
- **Action labels:** Verb + object (`Buy contract`, `Scan all markets`, `Run bot`, `Save strategy`).
- **Numbers:** Fixed decimal precision matching market pip size (`1024.53`), `tabular-nums`, explicit `+`/`-` signs on edge and EV deltas.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`

## Do's and Don'ts

- **Do:** Pair every color indicator (positive EV, negative EV, hot/cold digit) with a text label or icon.
- **Do:** Keep Demo vs Real mode unmistakably distinct in the header and order confirmation.
- **Don't:** Use pure `#000000` backgrounds, neon glow blobs, or `backdrop-blur` on panels.
- **Don't:** Truncate or clip numeric readouts or market names.
