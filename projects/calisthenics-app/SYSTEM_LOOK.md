# THE SYSTEM — the look from the reels and carousels (2026-11-27)

Gal: "we kind of got better with the style of the System, it's better than my app looking."
This file is what the Instagram reels and carousels taught us about the look, written for the app.
Use it as **inspiration for app screens**. BRAND.md stays the source of truth for the tokens the
app already uses; this file adds the newer, approved ways of using them. Where they conflict on
*look* (not on code structure), ask Gal before changing shipped screens.

## Where to look (open these, they are the real thing)

| What | Path |
|---|---|
| Carousel, newest approved version (all CSS at the top) | `C:\Users\Admin\VideoStudio\projects\If you want HSPU start with this\carousel\carousel.html` |
| Carousel slides (visual reference) | `...\carousel\out\hspu_carousel_1.png` … `_6.png` |
| Older carousel (more components: requirement cards, step chain) | `C:\Users\Admin\claud_learning\projects\the-system-pdf\pike-press\carousel.html` + `out\c45\*.png` |
| Reel recipe (motion: frame, XP bar, captions, unlock window) | `C:\Users\Admin\.claude\skills\my-editing-style\SYSTEM_STYLE.md` |
| Reel additions (node bar, morphing caption box) | `C:\Users\Admin\.claude\skills\my-editing-style\templates\system_style\HSPU_ADDITIONS.md` |
| Reel reference frames | `C:\Users\Admin\.claude\skills\my-editing-style\templates\system_style\ref_*.jpg` |
| Finished reel | `C:\Users\Admin\VideoStudio\projects\If you want HSPU start with this\renders\hspu_trial_system_FINAL_4k.mp4` |

Read the HTML/MD files; don't copy file paths or scripts into the app.

## Tokens used

| Token | Value | Use |
|---|---|---|
| bg | `#050912` | page / screen background |
| panel | `#070D1A` | glass panels |
| border | `#1A3A5C` | quiet borders |
| lock | `#1A3050` | locked / not-yet nodes and connectors |
| accent | `#4A9EBF` | secondary cyan, done states, brackets around secondary text |
| ice | `#9EE7FF` (reels used `#5FD8F5`) | the bright highlight: borders, key words, current state |
| text | `#E8F4FF` | icy white text |
| muted | `#4A6A8A` | labels |
| gold | `#FFD700` | ONLY for the win (skill unlocked) |
| cream | `#FFF4D6` | text inside gold boxes |
| shimmer | `linear-gradient(160deg,#4A9EBF,#5AC8FA 20%,#0A84FF 40%,#00C7BE 60%,#64D2FF 80%,#7AA7FF)` | outer screen frame |

Font: **Exo 2** only — Bold 700 for titles/labels (UPPERCASE, letter-spaced 4–8 px), SemiBold 600
for sentences (sentence case). Glow = coloured shadow with zero offset, never a dark drop shadow
(except a dark shadow *behind* text that sits on a photo).

## The components Gal approved

1. **Shimmer screen frame** — rounded rect (radius 44), 7 px border in the shimmer gradient, soft
   cyan glow `0 0 36px rgba(74,158,191,0.35)`, dark bg inside. Faint scanlines are fine
   (`repeating-linear-gradient(0deg, rgba(158,231,255,0.03) 0 2px, transparent 2px 8px)`) plus a
   soft cyan radial glow at the top.
2. **Photo / video card** — thick ice border **7 px**, radius 26, double glow
   `0 0 28px rgba(158,231,255,0.55), 0 0 60px rgba(74,158,191,0.35)`. Gal: the thin 3 px border was
   "very thin". **No camera-target corner brackets inside photos** (removed: "getting more information
   to the page").
3. **Node step bar** (quest progress) — dark glass pill, ice border + glow. Left: `STEP 2 OF 4`
   (Exo 2 Bold, letter-spaced 6). Right: one node per step on a line:
   done = filled cyan + dark ✓, current = ice ring + bright ice core + glow,
   upcoming = dim ring `#1A3050`; connector cyan behind done steps, lock colour ahead.
   Replaced a small hex badge ("too small", "mixing with the background", hexagon disliked).
4. **Quest title panel** — glass panel (radial cyan glow at the top), 3 px ice border + glow,
   **two corner brackets** (top-left + bottom-right, 46 px, 7 px, ice, glowing) sitting just outside
   the corners. Inside: the number big in ice (`15`) next to the name in caps (`PUSH-UPS`), e.g.
   "15 PUSH-UPS", "3 WALL HANDSTAND PUSH-UPS". Gal: "more inviting, like the System".
5. **Caption / info box** (reels + carousel) — dark glass panel `rgba(7,13,26,0.92)`, thin ice
   border, bracket corners, Exo 2 SemiBold sentence case, **key words in Bold ice**. Width fits the
   text. In motion it *morphs* (width tweens, text cross-fades) instead of closing and reopening.
6. **Label pill on a photo** — dark pill, 3 px ice border + glow, `1 LOCK YOUR ELBOWS`
   (number in ice, caps, Exo 2 Bold). Sits on the TOP edge of the photo so it never hides hands/feet.
7. **Skill unlocked (the win)** — the same caption box, but gold: gold border + gold brackets + gold
   glow, text "You have unlocked a new skill:" in cream SemiBold and the skill name in Gold Bold
   ("Handstand push-up"). In video it opens from a gold line, flickers, floats up, with a
   notification ping. Gold is used nowhere else.
8. **XP bar** (reels) — thin bar under the top edge, SKILL NAME in caps + %, fills toward 100% at
   the unlock. Stays blue.

## Rules Gal gave (keep them)

- Clean beats busy. Every time something extra was added (status chips, "QUEST 2/4", hex badges,
  padlocks/particles, target corners, "Next:" lines, "By Coach…" line, logo on the cover) it was removed.
- **No square brackets around numbers** in layouts (`15`, not `[15]`). Brackets only frame boxes,
  and the skill name in the reel unlock window.
- **No "good reps" / big-number-plus-label blocks** — say it in one line: "10 PIKE PUSH-UPS".
- Numbers + names in caps; explanations in sentence case.
- Photos show the body centred and close; crop away background (windows, floor).
- The photo must show exactly the cue it labels (e.g. "lean forward" in a push-up = elbows bent with
  the whole body moving forward, not straight arms).
- Blue everywhere; gold only for the unlock.
- Glitch effects only as transitions between different clips, never over a movement being taught.

## Turning it into React Native

- Glow: `shadowColor` + `shadowOpacity` + `shadowRadius` with `shadowOffset {0,0}` works on iOS;
  Android needs `elevation` (no colour) — use a blurred/translucent underlay View or an image
  glow asset for the coloured halo.
- Shimmer frame: `expo-linear-gradient` as the outer View with padding 7 and the dark View inside.
- Corner brackets: small absolutely-positioned Views with only two borders set
  (`borderTopWidth`+`borderLeftWidth`).
- Scanlines: a tiled semi-transparent PNG overlay, `pointerEvents="none"`.
- Exo 2 is already loaded (`constants/fonts.js`, see BRAND.md §3).
