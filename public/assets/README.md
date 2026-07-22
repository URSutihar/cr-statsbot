# Assets

These SVGs are **original, Clash-*flavored* placeholder art** — authored for this
project, not Supercell's copyrighted assets. They give the app a themed look out
of the box and are safe to ship in an open-source repo.

| File | Used for |
|------|----------|
| `mascot.svg` | Sage mascot — header, empty-state, bot message avatar |
| `avatar.svg` | Your profile badge (sidebar footer) |
| `crown.svg` | Brand / accents |
| `elixir.svg` | Elixir-cost accents |
| `card-rare.svg`, `card-epic.svg`, `card-legendary.svg` | Decorative card tiles |

## Swapping in real Supercell fankit art

Under the [Supercell Fan Content Policy](https://supercell.com/en/fan-content-policy/)
you (the fan) may use official assets in non-commercial fan content **with the
required disclaimer** (already in the footer) and **without implying endorsement
or modifying logos**.

1. Download exports from https://fankit.supercell.com (needs your Supercell login).
2. Drop them here, keeping the **same file names** (e.g. replace `mascot.svg`
   with `mascot.png` and update the extension in `app/page.tsx`'s `ASSET` map).
3. For real card icons, add `public/assets/cards/<CardName>.png` and reference by
   name — the chat's future rich-card chips will pick them up.

Nothing else needs to change; every image is referenced through the `ASSET`
map at the top of `app/page.tsx`.
