---
version: alpha
name: Folio
description: Calm, text-first notebook app for handwriting, shapes and grid paper. Built on a Notion-style neutral system with one accent. Used on iPad (Apple Pencil), Mac and phone.
source: Starting point adapted from the Notion entry in VoltAgent/awesome-design-md (MIT). Brand illustrations, gradients and marketing layouts removed.
---

## Principles

- The page is the product. Chrome stays quiet; drawing surfaces stay white.
- One accent (purple) for primary actions and the selected tool. Everything else is neutral.
- Text-first. Labels say what happens ("New page", "Share"), not "Submit" or "Get started".
- Hairlines, not shadows. Borders separate areas; shadows only float the tool bar.

## Colors

| Role | Token | Hex |
|---|---|---|
| Canvas (page and drawing surface) | canvas | #FFFFFF |
| Sidebar and quiet sections | surface-soft | #FAFAF9 |
| Hover and selected row | surface | #F6F5F4 |
| Hairline border | hairline | #E5E3DF |
| Grid lines (very light) | hairline-soft | #EDE9E4 |
| Primary text | ink | #1A1A1A |
| Secondary text | slate | #5D5B54 |
| Tertiary and placeholder | stone | #A4A097 |
| Accent (primary button, selected tool) | primary | #5645D4 |
| Accent pressed | primary-pressed | #4534B3 |
| Destructive text | error | #E03131 |
| Saved and success | success | #1AAE39 |

The ink colors for drawing (black, blue, red, green) stay as the user's choice. They are content, not chrome.

## Typography

System UI font (`-apple-system, system-ui`). No custom web font.

| Use | Size / weight / line |
|---|---|
| Page title on Notebooks screen | 32px / 600 / 1.2 |
| Section title | 20px / 600 / 1.3 |
| Notebook or page row name | 16px / 500 / 1.4 |
| Body | 16px / 400 / 1.55 |
| Labels, meta, toolbar | 14px / 400–500 / 1.4 |
| Section label (uppercase is not used) | 14px / 600 / slate |

## Spacing and shape

- Base unit 4px. Common steps: 8, 12, 16, 24, 32, 48.
- Radius: 6px for toolbar buttons and swatches, 8px for buttons and inputs, 12px for the floating tool bar and modals. No pill shapes except status dots.
- Touch targets at least 44px tall on phone; 32px is acceptable on Mac and iPad with a pointer.

## Components

- **Primary button**: accent background, white text, 8px radius, 36px tall. One per screen.
- **Secondary button**: canvas background, hairline border, ink text. Default for everything else.
- **Text button**: no border, slate text, ink on hover. Used for Rename, Delete, Save PNG.
- **Destructive**: text button in error color. Always asks before acting.
- **Row** (notebooks, pages, shared items): full-width, hairline bottom border, 14px vertical padding, whole row opens the item; secondary actions sit at the right.
- **Floating tool bar** (drawing): white, hairline border, 12px radius, 4px padding. Selected tool shows accent text on a soft accent tint.
- **Sidebar**: surface-soft background, hairline right border. Current page row uses surface background.
- **Inputs**: 8px radius, hairline-strong border, accent focus ring (2px, 40% accent).

## Do

- Show one clear next step on empty screens ("Create your first notebook").
- Keep the sidebar visible on wide screens; use a drawer on phones.
- Mark the selected tool with color and weight, not only a filled background.

## Don't

- No gradients, glass blur, glow, or illustrations on app screens.
- No emoji as icons. Use text labels or simple glyphs (▭ ◯ ╱ →).
- No more than one accent color on a screen.

## Responsive

- Wide (900px and up): sidebar always visible on the left; tool bar floats at top of the page.
- Narrow (under 900px): sidebar becomes a drawer opened from "Pages"; tool bar scrolls sideways.

## Accessibility

- Text contrast at least 4.5:1 (ink and slate on canvas pass; stone is for placeholders only).
- Visible focus ring on every control.
- Every icon-only button has an accessible label.
