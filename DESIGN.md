# DESIGN.md — Time2Read

Use this guide when changing the Time2Read web app, public pages, or guides. The brand direction comes from `~/Brains/time-2-read.md` (Voice). The styles below come from the code and were checked against the [main site](https://time-2-read.com/) and [guides site](https://guides.time-2-read.com/).

## 1. Tokens

### Colour

Use the semantic Tailwind classes backed by the app’s HSL variables. Pair fills with their matching foreground tokens.

| Token | HSL channels | Use | Source |
| --- | --- | --- | --- |
| `background` / `foreground` | `190 100% 97%` / `220 25% 15%` | Pale aqua page and dark text | [index.css](src/index.css#L45-L48) |
| `card`, `popover` / matching foreground | `0 0% 100%` / `220 25% 15%` | White cards and menus | [index.css](src/index.css#L50-L54) |
| `primary` / `primary-foreground` | `200 90% 35%` / `0 0% 100%` | Blue actions and links, white text on solid primary | [index.css](src/index.css#L56-L59) |
| `secondary` / `secondary-foreground` | `160 75% 85%` / `160 60% 25%` | Mint secondary actions | [index.css](src/index.css#L61-L63) |
| `muted` / `muted-foreground` | `240 40% 95%` / `220 25% 40%` | Lavender surfaces and supporting text | [index.css](src/index.css#L65-L67) |
| `accent` / `accent-foreground` | `50 100% 70%` / `50 80% 20%` | Sunny yellow hover and accent states | [index.css](src/index.css#L69-L71) |
| `fun` | `271 80% 57%` | Purple for playful UI | [index.css](src/index.css#L80-L81) |
| `destructive` / `destructive-foreground` | `15 85% 42%` / `0 0% 100%` | Coral destructive actions | [index.css](src/index.css#L83-L85) |
| `border`, `input`, `ring` | `220 30% 85%`, `220 30% 92%`, `200 90% 55%` | Edges, fields, and keyboard focus | [index.css](src/index.css#L87-L90) |

`success`, `info`, and `warning` have their own foreground pairs. Reuse the existing `bg-gradient-*` and shadow utilities on feature surfaces and the `author-*` palette for story voices. [Status and author colours](src/index.css#L73-L124) · [Tailwind mappings](tailwind.config.ts#L64-L153)

### Type

| Role | Family | Source |
| --- | --- | --- |
| UI headings and titles | Fredoka (`font-fun`) | [tailwind.config.ts](tailwind.config.ts#L49-L55) · [index.css](src/index.css#L248-L266) |
| Body copy and UI text | Inter (`font-body`) | [tailwind.config.ts](tailwind.config.ts#L49-L55) · [index.css](src/index.css#L248-L256) |
| Child-facing accents | Comic Neue (`font-accent`) | [tailwind.config.ts](tailwind.config.ts#L49-L55) |
| Story text | Fredoka (`.story-content`), with size and line height set by reading difficulty and screen width | [storyDisplay.css](src/styles/storyDisplay.css#L4-L20) · [Difficulty and mobile styles](src/styles/storyDisplay.css#L62-L131) |

Font imports live in [src/fonts.ts](src/fonts.ts). Use the existing locale-specific UI font utilities where applicable. [Tailwind locale families](tailwind.config.ts#L56-L62)

### Spacing and radius

- **Spacing** follows a 4px grid. `--space-xs` through `--space-3xl` are 4, 8, 16, 24, 32, 48, and 64px. The presets are 16px component gaps, 32px section gaps, and 24px page padding. [index.css](src/index.css#L135-L147)
- **Radius** starts at `--radius: 1rem`. Tailwind uses 16px for `rounded-lg`, 14px for `rounded-md`, 12px for `rounded-sm`, and 24px for `rounded-3xl`, at a 16px root. [index.css](src/index.css#L126) · [tailwind.config.ts](tailwind.config.ts#L137-L142)
- **Touch targets** use the 44px minimum and 48px comfortable size. Use the shared mobile button sizes for touch actions. [index.css](src/index.css#L128-L147) · [button.tsx](src/components/ui/button.tsx#L32-L39)
- **Guides subdomain** uses its deployed long-form styles. The palette is `--ink: #1f2937`, `--muted: #5b6474`, `--brand: #3b5bdb`, `--bg: #fffdf8`, and `--line: #e8e3d6`. Body copy uses the `system-ui` stack at 18px with 1.65 line height, with a 760px article width, 20px side padding, and 10px CTA radius. [guides.css](guides-site/static/guides.css#L1-L15)

## 2. Components in use

- **Buttons** use the shared `Button`. Start with solid primary for the main action, outline or secondary for supporting actions, and link for inline navigation. The `fun`, `playful`, and `hero` variants use the shared gradients. [button.tsx](src/components/ui/button.tsx#L7-L45)
- **Cards and fields** use `Card` for bordered surfaces with a light shadow and `Input` for full-width fields with muted placeholder text and a focus ring. [card.tsx](src/components/ui/card.tsx#L5-L28) · [input.tsx](src/components/ui/input.tsx#L5-L15)
- **Public pages** use `HomeIntro` for the heading and readable copy and `SiteFooterNav` for shared links and the brand icon. Use themed `prose` for long-form pages. [HomeIntro.tsx](src/components/HomeIntro.tsx#L12-L35) · [SiteFooterNav.tsx](src/components/SiteFooterNav.tsx#L25-L36) · [Prose tokens](tailwind.config.ts#L27-L46)
- **App header** uses `PremiumHeader` for the menu, home link, and reader picker. At narrow widths the icon carries the home link with an accessible name. [PremiumHeader.tsx](src/components/PremiumHeader.tsx#L104-L163)
- **Story reader** uses `CleanStoryDisplay` for the illustrated page, interactive words, and the timer in the page flow. [CleanStoryDisplay.tsx](src/components/CleanStoryDisplay.tsx#L4281-L4287) · [Story text layout](src/components/CleanStoryDisplay.tsx#L4423-L4440)

## 3. Voice

Encouraging and plain, parent-to-parent and teacher-to-teacher, celebrating kids reading with stories at their own level. Source is `~/Brains/time-2-read.md` (Voice).

## 4. Do / don’t

**Do**

- Reuse semantic colours and the shared primitives when extending an existing screen.
- Keep keyboard focus visible, make controls comfortable to tap, and respect reduced motion. [Focus and touch](src/index.css#L740-L758) · [Reduced motion](src/index.css#L993-L1002)
- Give the story room to breathe and keep interactive words whole as lines wrap. [storyDisplay.css](src/styles/storyDisplay.css#L4-L20)

**Don’t**

- Add page-specific palettes or font families when an existing token serves the same role.
- Use Comic Neue for paragraphs or controls used throughout the app.
- Talk about reading as a screen-free activity or promise guaranteed reading gains, grade jumps, or treatment outcomes. [Brand voice source in CLAUDE.md](CLAUDE.md#company-brain)

## 5. Where to look

- [App tokens and base styles](src/index.css) and [Tailwind utilities](tailwind.config.ts)
- [Shared UI primitives](src/components/ui) and [story reader styles](src/styles/storyDisplay.css)
- [Guides stylesheet](guides-site/static/guides.css) and [site identity](REPO_IDENTITY.md)
- [Company brain reference](CLAUDE.md#company-brain) for positioning, voice, and settled decisions
