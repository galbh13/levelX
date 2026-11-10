# THE SYSTEM — Brand & Design System

Pulled from the code of `projects/calisthenics-app` (read only; no app code was changed).
Every value is quoted from the file named next to it. "Not defined" means the code has no such value.

---

## 1. App basics

| | Value | Source |
|---|---|---|
| App name (shown to users) | **The System** | `app.json` → `expo.name`; `public/manifest.json` → `name` |
| Internal slug | `levelx` | `app.json` → `expo.slug`, `package.json` → `name` |
| Store listing name | `levelx` | `STORE_LISTING.md` |
| Tagline | No in-app tagline. Web manifest description: *"Level up your calisthenics — quests, workouts, and your handstand journey."* Store short description: *"Your calisthenics training, leveled up — quests, workouts and real progress."* | `public/manifest.json`, `STORE_LISTING.md` |
| Bundle id (iOS) | `com.galbenhamo.thesystem` | `app.json` → `ios.bundleIdentifier` |
| Package (Android) | `com.galbenhamo.thesystem` | `app.json` → `android.package` |
| Languages | English only. All UI strings are hard-coded English; there is no i18n library or locale file. | whole codebase |
| RTL / Hebrew | **Not supported / not defined.** No `I18nManager`, `allowRTL`, `forceRTL` or `writingDirection`. (Note: `direction = 'rtl'` in `components/Shimmer.js` is the direction of a color-sweep animation, not text direction.) | — |
| Framework | React Native 0.81.5 + Expo SDK ~54 (`expo` ~54.0.37), React 19.1. Also ships to web through `react-native-web`. | `package.json` |
| Orientation | portrait | `app.json` |

---

## 2. Colors

### 2.1 Mode
- **Dark only.** `app.json` → `"userInterfaceStyle": "dark"`. No light theme exists anywhere in the code.
- Light mode values: **not defined**.

### 2.2 Core tokens — `constants/colors.js` (export `C`)

| Variable | Value | Role |
|---|---|---|
| `C.bg` | `#050912` | **Background** (screen + card fill). Also splash bg, adaptive-icon bg, web `theme_color` |
| `C.surface` | `#07111F` | Surface |
| `C.deepBlue` | `#4A9EBF` | **Primary accent** ("neon cyan") |
| `C.iceGlow` | `#4A9EBF` | Same accent, used for glows/shadows/borders |
| `C.lockedBg` | `#0a1a2e` | Raised card / section card fill; video background |
| `C.lockedBorder` | `#1a3050` | Border of raised section cards |
| `C.text` | `#E8F4FF` | **Text primary** |
| `C.textMuted` | `#2a4a6a` | Text muted (inactive tab labels, "no video" text) |
| `C.cardBorder` | `#0a2040` | Divider / top-bar bottom line / nav-bar top line |
| `C.navBg` | `#040810` | Bottom tab bar background |
| `C.introBg` | `#050911` | Intro video letterbox |
| `C.lvlBadgeBg` | `#0a2a4a` | Level badge background |
| `C.nodeLine` | `#4A9EBF` | Quest-tree connector line |
| `C.nodeLineLock` | `#1a3050` | Locked quest-tree connector |
| `C.mistake` | `#FF8A9B` | "Common mistake" callout (soft warning) |
| `C.alarmRed` | `#FF2A3C` | Error / system-failure alert |
| `C.bordeaux` | `#8B1538` | Deep wine "dread" wash (error effect) |
| `C.glitchCyan` | `#5AC8FA` | Glitch effect streak |
| `C.glitchMagenta` | `#FF2BD6` | Glitch effect RGB split |
| `C.glitchGreen` | `#2BFF88` | Glitch effect channel |

### 2.3 Workout-screen palette — `screens/WorkoutModeScreen.js` (const `SL`; same object in `screens/HomeScreen.js`)

| Variable | Value | Role |
|---|---|---|
| `SL.bg` | `#050912` | Background |
| `SL.panel` | `#070d1a` | **Card / panel fill** |
| `SL.border` | `#1a3a5c` | **Card border** (most common border color) |
| `SL.accent` | `#4A9EBF` | Accent |
| `SL.text` | `#E8F4FF` | Text primary |
| `SL.muted` | `#4a6a8a` | **Text secondary / muted** (subtitles, "3 SETS · 8 REPS" lines) |
| `SL.green` | `#4CAF50` | **Success** (set done, check marks, live dot) |
| `SL.gold` | `#FFD700` | **Achievement / complete** (100% progress, cleared, prestige) |

### 2.4 Button tones — `components/PillButton.js`

| Tone | Color (`TONE`) | Tint bg (`TINT`) | Role |
|---|---|---|---|
| `accent` | `#4A9EBF` | `rgba(74,158,191,0.10)` | Primary / default |
| `ice` | `#CDF3FF` | `rgba(205,243,255,0.10)` | Player Card buttons |
| `gold` | `#FFD700` | `rgba(255,215,0,0.10)` | Reward / prestige |
| `green` | `#4CAF50` | `rgba(76,175,80,0.12)` | Success / confirm |
| `danger` | `#FF4444` | `rgba(255,68,68,0.10)` | **Error / destructive** |
| `jade` | `#1FD79A` | `rgba(31,215,154,0.12)` | Alt success |
| `muted` | `#4a6a8a` | `rgba(74,106,138,0.10)` | Secondary / low emphasis |
| `ember` | `#FF8A3D` | `rgba(255,138,61,0.12)` | **Warning / warm accent** (4-week plan) |

Disabled: `opacity: 0.4` (PillButton `styles.disabled`). No separate disabled color is defined.
Text on a solid button: `#050912`.

### 2.5 Workout type colors — `lib/workouts.js` (`WORKOUT_CATEGORIES`)

| Key | Label | Color |
|---|---|---|
| `main` | STATIC | `#4A9EBF` |
| `side` | SIDE QUEST | `#4A9EBF` |
| `handstand` | HANDSTAND | `#4A9EBF` |
| `accessory` | ACCESSORIES | `#D9B65A` (gold) |
| `legs` | LEGS | `#4A9EBF` |
| `imaginary` | IMAGINARY | `#A970FF` (purple) |
| `dynamic` | DYNAMIC | `#FF4D4D` (red) |
| `__none` | UNTYPED | `#5a7794` |

A live workout session takes on its type's color for accent, title and progress.

### 2.6 Coaching cue tints — `constants/colors.js` (`CUE_TINTS`)

| # | chip | bg | text |
|---|---|---|---|
| 1 cyan ice | `#5FD8F5` | `rgba(95,216,245,0.18)` | `#E6FAFF` |
| 2 periwinkle | `#AEB4FF` | `rgba(174,180,255,0.18)` | `#EFF0FF` |
| 3 pale aqua | `#CFF6FF` | `rgba(207,246,255,0.16)` | `#F6FDFF` |

### 2.7 Other colors that appear often (hard-coded in screens)

| Value | Use |
|---|---|
| `#070D1A` (25 uses) | panel fill (= `SL.panel`) |
| `#FFFFFF` (24) | white text/highlights |
| `#FF6B6B` (15) | error text |
| `#E11D48` (10) | "late" notification dot |
| `#E8B23A` | "new feedback" notification dot (gold) |
| `#1FD79A` (10) | jade success |

### 2.8 Gradients

The app has **no CSS-style linear gradient backgrounds** (no `expo-linear-gradient` dependency). Gradients that exist:

1. **Animated shimmer frame** — `components/Shimmer.js`. A border that slowly sweeps through a palette (used on every screen's card border, `ScreenFrame`, `radius 18`, `thickness 4`, `duration 4200` ms):
   - `BLUE` (default for screen frames): `#4A9EBF → #5AC8FA → #0A84FF → #00C7BE → #64D2FF → #7AA7FF` (loops)
   - `GOLD` (achievements/prestige): `#F9A825 → #FFB300 → #FFD700 → #FFEB3B → #FFF176 → #FFC107`
   - `JADE`: `#12A877 → #1FD79A → #3BE8B0 → #00C7A0 → #7CF5CB → #19B98A`
   - Stops: evenly spaced, no angle (it sweeps along the border path).
2. **SVG gradients** — `screens/SkillsScreen.js` (Skills tab, lock/chain art and tiles):
   - `chainMetal` x1 0 y1 0 → x2 0.3 y2 1: `#f1f7fd` 0 · `#9fb4c7` 0.45 · `#5d748b` 0.7 · `#26384a` 1
   - `lockBody` x1 0.1 y1 0 → x2 0.5 y2 1: `#b9ccdd` 0 · `#8097ad` 0.32 · `#566f86` 0.55 · `#1e2c3a` 1
   - shade: `#000000` @0 opacity 0 → `#020509` @1 opacity 0.4
   - tile fill (x2 0.15 y2 1): tile color @ 0.11 (0.14 if gold) → @0.42 0.035 → `#000000` @1 0.30

### 2.9 Opacity / overlay values used often

| Value | Count | Use |
|---|---|---|
| `rgba(74,158,191,0.10)` | 22 | accent tint fill (pills, chips) |
| `rgba(74,158,191,0.08)` | 18 | accent tint fill (timer pill, banners) |
| `rgba(74,158,191,0.12)` | 15 | active badge fill |
| `rgba(74,158,191,0.16)` / `0.14` | 13 / 5 | chip fill |
| `rgba(74,158,191,0.5)` | 12 | **text glow** (textShadowColor) |
| `rgba(74,158,191,0.06)` | 9 | idle badge fill |
| `rgba(255,215,0,0.55)` | 8 | gold glow / gold border |
| `rgba(2,5,12,0.88)` | 6 | modal backdrop |
| `rgba(2,5,10,0.9)` | — | confirm-dialog backdrop (`WorkoutModeScreen`) |
| `rgba(0,0,0,0.85)` | 4 | dark overlay |
| Divider opacity | 0.3 | `ScreenHeader` divider (`#4A9EBF` at opacity 0.3) |

### 2.10 The colors that define the look (most → least on screen)

1. `#050912` — near-black navy background (every screen)
2. `#4A9EBF` — ice/neon cyan accent: titles, borders, glows, buttons
3. `#E8F4FF` — icy white text
4. `#070D1A` / `#1A3A5C` — panel fill and its border
5. `#FFD700` — gold for completion / prestige (sparingly)

---

## 3. Typography

### 3.1 Families — `constants/fonts.js` (export `F`), loaded in `App.js` via `useFonts`

| Token | Font name | Weight | Use |
|---|---|---|---|
| `F.heading` | `Exo2_700Bold` | 700 | Titles, buttons, numbers, labels |
| `F.body` | `Exo2_600SemiBold` | 600 | Body text, cues |
| `F.bodyMed` | `Exo2_400Regular` | 400 | Secondary text, subtitles, notes |
| `F.display` | `Cinzel_700Bold` | 700 | Prestige / rank crest (roman numerals) |
| `F.displayHeavy` | `Cinzel_900Black` | 900 | Heavy display accents |

### 3.2 Source and license
- Both are **Google Fonts**, installed as npm packages `@expo-google-fonts/exo-2` ^0.4.2 and `@expo-google-fonts/cinzel` ^0.4.2.
- Both are under the **SIL Open Font License 1.1** (free to use in a PDF, including commercially).
  - `node_modules/@expo-google-fonts/exo-2/LICENSE_FONT` — "Copyright 2013 The Exo 2 Project Authors"
  - `node_modules/@expo-google-fonts/cinzel/LICENSE_FONT` — "Copyright 2020 The Cinzel Project Authors"
- Font files (in the project):
  - `node_modules/@expo-google-fonts/exo-2/400Regular/Exo2_400Regular.ttf`
  - `node_modules/@expo-google-fonts/exo-2/600SemiBold/Exo2_600SemiBold.ttf`
  - `node_modules/@expo-google-fonts/exo-2/700Bold/Exo2_700Bold.ttf`
  - `node_modules/@expo-google-fonts/cinzel/700Bold/Cinzel_700Bold.ttf`
  - `node_modules/@expo-google-fonts/cinzel/900Black/Cinzel_900Black.ttf`
- There is no `.ttf`/`.otf` file outside `node_modules`.
- The "THE SYSTEM" logo lettering is an image, not one of these fonts.

### 3.3 Hebrew font
**Not defined.** Exo 2 and Cinzel have no Hebrew glyphs, and the app defines no Hebrew fallback font.

### 3.4 Text scale (exact styles from the code)

There is no central type scale; each style is set in its component. These are the real ones. "UPPER" = `textTransform: 'uppercase'` (or the string is written in capitals). Line height is "—" where the code sets none (the platform default applies).

| Style | Font | Size | Line height | Letter spacing | Case | Color | Source |
|---|---|---|---|---|---|---|---|
| Workout title (h1) | Exo2 700 | 34 | — | 3 | UPPER | accent | `WorkoutModeScreen` `title` |
| Exercise title (h1) | Exo2 700 | 34 | 42 | 2.5 | UPPER | `#E8F4FF` + glow | `ExerciseDetailScreen` `title` |
| Rest-day banner | Exo2 700 | 36 | — | 6 | UPPER | muted | `HomeScreen` `restDayText` |
| Panel header (h2) | Exo2 700 | 32 | — | 1 | UPPER | accent | `HomeScreen` `panelHeaderText` |
| Screen header title | Exo2 700 | 28 | — | 5 | UPPER | `#4A9EBF` + glow | `ScreenHeader` `title` |
| Live exercise name | Exo2 700 | 28 | — | 2 | UPPER | accent | `WorkoutModeScreen` `exNameHot` |
| Dialog title | Exo2 700 | 26 | — | 2 | UPPER | accent | `WorkoutModeScreen` `confirmTitle` |
| Exercise name (h3) | Exo2 700 | 23 | — | 1.5 | UPPER | `#E8F4FF` | `WorkoutModeScreen` `exName` |
| Level kicker | Exo2 700 | 22 | — | 4 | UPPER | `#E8F4FF` + glow | `HomeScreen` `levelKicker` |
| Stat / percentage | Exo2 700 | 22 | — | 1 | — | accent (gold at 100%) | `WorkoutModeScreen` `gaugePct` |
| Timer | Exo2 700 | 20 | — | 1 | — | accent | `WorkoutModeScreen` `timerText` |
| Rep input number | Exo2 700 | 20 | — | — | — | `#E8F4FF` | `WorkoutModeScreen` `repsInput` |
| Mission card title | Exo2 700 | 20 | — | 0.2 | — | `#E8F4FF` | `HomeScreen` `missionTitle` |
| Body / cue | Exo2 600 | 18 | 28 | 0.4 | — | `#E8F4FF` | `ExerciseDetailScreen` `cueText` |
| Body (description) | Exo2 600 | 17 | 26 | 0.4 | — | `#E8F4FF` | `ExerciseDetailScreen` `descLine` |
| Coach note | Exo2 400 italic | 18 | 25 | 0.5 | — | `#E8F4FF` at 0.75 | `WorkoutModeScreen` `exNotes` |
| Button lg / md / sm | Exo2 700 | 20 / 17 / 15 | — | 2 | UPPER | tone | `PillButton` |
| Subtitle | Exo2 400 | 16 | — | 3 | UPPER | `#4a6a8a` | `ScreenHeader` `subtitle` |
| Sets/reps/rest line | Exo2 400 | 16 | — | 1 | UPPER | `#4a6a8a` | `WorkoutModeScreen` `exTarget` |
| Section title (label) | Exo2 700 | 15 | — | 3 | UPPER | accent | `ExerciseDetailScreen` `sectionTitle` |
| Tab label | Exo2 700 | 13 | — | 1 | UPPER | accent active / `#2a4a6a` idle | `App.js` `tabStyles.label` |
| Badge / eyebrow | Exo2 700 | 13 | — | 3 | UPPER | accent | `ExerciseDetailScreen` `typeText` |
| Caption tag | Exo2 700 | 11 | — | 2.4 | UPPER | accent | `ExerciseDetailScreen` `noteTag` |
| Caption small | Exo2 400 | 11–12 | — | 2 | UPPER | `#2a4a6a` | `ExerciseDetailScreen` `addedBy`, `noVideoText` |

**Text glow** (used on titles): `textShadowColor: 'rgba(74,158,191,0.5)'`, offset `0,0`, radius `12`–`20`.

---

## 4. Shapes and spacing

### 4.1 Border radius (exact, with where used)

| Value | Where |
|---|---|
| `999` | All pill buttons, type badge, round chips (`PillButton`, `typeBadge`, `cueIndex`) |
| `18` | **Screen card** (`ScreenFrame`), section cards, exercise video (`VIDEO_RADIUS = 18`) |
| `16` | Confirm dialog / modal card |
| `20` / `22` | Timer pill (20), top-bar pill (22) |
| `12` | Stat cards, superset group, fork card, note box (most-used value: 80 uses) |
| `10` | Exercise card in workout, path banner, letter badge |
| `8` | Mission card (Home), rep input, section icon box |
| `9` | Set checkbox |
| `6` | Progress bar |
| `5` | "NOW" tag |
| `4` | "SKIPPED" tag |
| `2`–`3` | Accent rails / bars, set pips |

### 4.2 Spacing
No spacing scale token exists — values are written inline. The real recurring steps (counts across screens/components):

`2 · 4 · 6 · 8 · 10 · 12 · 14 · 16 · 18 · 20 · 22 · 24 · 28`
Most used: **12** (142), **16** (134), **14** (121), **10** (94), **8** (81), **18** (79), **20** (72), **22** (64).

Fixed layout values:
- Screen outer margin: `FRAME_PAD = 12` horizontal, `FRAME_PAD_V = 12` vertical (`ScreenFrame`)
- Card max width: `CARD_W = 1200` (`constants/layout.js`)
- Header padding: `22` sides / `22` top / `16` bottom (`ScreenHeader`)
- Exercise info page padding: `24` sides, `36` top, `48` bottom, `24` gap
- Section card padding: `22`, inner gap `18`
- Workout list: padding `16`, gap between cards `12`

### 4.3 Shadows (all are glows: offset `0,0`, colored)

| Element | Color | Opacity | Radius | Source |
|---|---|---|---|---|
| Screen card | `#4A9EBF` | 0.3 | 18 | `ScreenFrame.frameBox` |
| Screen card border | `#4A9EBF` | 0.6 | 12 | `ScreenFrame.border` |
| Pill button | button color | 0.4 | 10 | `PillButton` |
| Current exercise card | accent | 0.35 | 14 | `exCardCurrent` |
| Stat card | accent | 0.22 | 18 | `HomeScreen.statCard` |
| Section card | `#4A9EBF` | 0.14 | 16 | `ExerciseDetailScreen.sectionCard` |
| Dialog | accent | 0.35 | 22 | `confirmCard` |
| Active tab indicator | `#4A9EBF` | 0.9 | 8 | `App.js` |
| Gold "cleared" panel | `#FFD700` | 0.45 | 14 (elevation 6) | `accumBarCleared` |

### 4.4 Borders

| Width | Count | Use |
|---|---|---|
| `1.5` | 201 | **Default** — cards, pills, inputs, badges |
| `1` | 85 | Dividers, chips, section cards |
| `2` | 22 | Checkbox |
| `4` | — | Left accent rail on cards (`borderLeftWidth: 4`) |
| Dashed | — | Superset group, fork card, optional sets (`borderStyle: 'dashed'`) |

---

## 5. Component look

### 5.1 Buttons — `components/PillButton.js`
One button shape for everything: a **glowing pill**.

| Property | Value |
|---|---|
| Radius | `999` |
| Border | `1.5` in the tone color |
| Outline variant (default, "secondary") | bg = tint (e.g. `rgba(74,158,191,0.10)`), text = tone color |
| Solid variant ("primary") | bg = tone color, text = `#050912` |
| Ghost | Not defined as a variant (the `outline` variant is the light option) |
| Glow | shadow tone color, opacity 0.4, radius 10 |
| Font | Exo2 700, letterSpacing 2, UPPERCASE, centered |
| sm | padding 8 × 16, font 15 |
| md | padding 12 × 22, font 17 |
| lg | padding 16 × 26, font 20 |
| Height | Not fixed — padding + text (Home help pill: `height: 44`) |
| Press | `activeOpacity: 0.85`; disabled `opacity: 0.4` |

### 5.2 Screen card / frame — `components/ScreenFrame.js`
Each screen is one big card: bg `#050912`, radius `18`, an **animated shimmering 4px border** in the BLUE palette, cyan glow (0.3 / 18). Content scrolls inside it.

### 5.3 Screen header — `components/ScreenHeader.js`
`← BACK` pill (sm) on the left · centered title Exo2 700 28, `#4A9EBF`, letterSpacing 5, uppercase, cyan glow (radius 20) · optional subtitle Exo2 400 16 `#4a6a8a`, letterSpacing 3 · divider 1px `#4A9EBF` @ opacity 0.3, marginTop 16.

### 5.4 Workout card (Home "mission card") — `HomeScreen.missionCard`
Row: bg `#050912`, border `1.5` `#1a3a5c`, radius `8`, left accent strip `3` wide in the accent/type color, body padding `14 × 10`, title Exo2 700 20 `#E8F4FF`.

### 5.5 Exercise card (live workout) — `WorkoutModeScreen.exCard`
- bg `#070d1a`, border `1.5` `#1a3a5c`, **left border 4**, radius `10`, padding `16`, gap `10`
- Current exercise: border + left border turn accent, glow 0.35/14, plus a "NOW" tag (Exo2 700 16, `#050912` on accent, radius 5)
- Done: left border `#4CAF50`, opacity 0.85, "✓" Exo2 700 24 green
- Skipped: left border muted, opacity 0.6, "SKIPPED" outlined tag
- Letter badge (A, B, C…): 44×44, radius 10, border 1.5, Exo2 700 22 accent

### 5.6 Exercise detail section card — `ExerciseDetailScreen.sectionCard`
bg `#0a1a2e`, border `1` `#1a3050`, radius `18`, **left rail 4px `#4A9EBF`**, padding 22, glow 0.14/16. Header: 30×30 icon square (radius 8, accent border, glyph `≡` or `✓`) + title Exo2 700 15 accent, letterSpacing 3, uppercase. Numbered cues use 26×26 round chips (accent border 1.5, fill `rgba(74,158,191,0.14)`).

### 5.7 Stat card — `HomeScreen.statCard`
bg `#070d1a`, border 1.5 `#1a3a5c`, radius 12, padding 18 × 22, centered, glow 0.22/18.

### 5.8 Chips, tags, badges
- **Type badge / eyebrow**: radius 999, border 1.5 `#4A9EBF`, fill `rgba(74,158,191,0.14)`, padding 7 × 18, Exo2 700 13, letterSpacing 3, uppercase
- **Count chip**: radius 12, border 1 `#1a3a5c`, fill `rgba(74,158,191,0.08)`, Exo2 700 15 accent (done: border accent, fill `0.18`)
- **Prestige pill**: radius 14, border 1, padding 4 × 12
- **Notification dot**: 7×7, `#4A9EBF` (owed), `#E11D48` (late), `#E8B23A` (new feedback)

### 5.9 Progress bars
- **Workout progress** (`progressTrack`): height 12, radius 6, track `#070d1a` with 1px `#1a3a5c` border, fill accent; at 100% the border turns `rgba(255,215,0,0.55)` and the % number turns gold with a gold glow
- **Set pips** (one per set): 22 × 7, radius 3, border 1 `#1a3a5c`, empty fill `rgba(74,158,191,0.06)`; filled = accent with glow 0.6/6
- **Rings**: `ShimmerRing` in `components/Shimmer.js` (size by prop, thickness 5, BLUE palette)

### 5.10 Nav bar — `App.js` `tabStyles`
Bottom bar, bg `#040810`, height 88, top border 1 `#0a2040`. Labels Exo2 700 13, uppercase, letterSpacing 1: active `#4A9EBF` with glow, idle `#2a4a6a`. Active marker: a 3px glowing cyan line on the bar's top edge. Tabs: SKILLS · WORKOUTS · HOME · PROFILE · CHECKUP.

### 5.11 How sets, reps, rest and timers are shown — `WorkoutModeScreen.js`
- **Target line** under the exercise name: `3 SETS · 8 REPS` (or `2–3 SETS`), Exo2 400 16, `#4a6a8a`, letterSpacing 1
- **Rest line**: `⏱ 60-90 SEC REST BETWEEN SETS` — same style. Default rest is `60-90` seconds (`30` for accessories), from `lib/workouts.js` `defaultRest`
- **Set row**: top border 1 `rgba(26,58,92,0.5)` · 40×40 checkbox (border 2 muted, radius 9; done = green border + `rgba(76,175,80,0.15)` fill + green ✓) · label "SET 1" Exo2 600 17, letterSpacing 1.5 · rep input on the right, 120×42, radius 8, border 1.5, Exo2 700 20 centered · unit Exo2 400 14 muted. A checked set flashes `rgba(76,175,80,0.16)`
- **Session timer**: pill at top right — border 1.5 accent, radius 20, fill `rgba(74,158,191,0.08)`, padding 6 × 14, a 9px green live dot, time in Exo2 700 20 accent
- **Accumulate sets** (total reps over any number of sets): tally bar, radius 8, border `rgba(74,158,191,0.45)`, count Exo2 700 22 accent; when cleared it turns gold (`rgba(255,215,0,0.10)` fill, gold glow)

---

## 6. Icons, logo and images

### 6.1 Icons
- **No icon library** (no `@expo/vector-icons`, Ionicons or lucide in `package.json`).
- Icons are **Unicode glyphs in text**, set in Exo2 700 and colored like text: `▶ ⏱ ✓ ✕ ✎ ↺ ⏭ ＋ ← → ≡ ★ ✦`.
- Custom art (locks, chains, medallions, corner brackets) is drawn with `react-native-svg` (`Path`, `Rect`, `Circle`) in `screens/SkillsScreen.js`, `components/GuidedTour.js` and others.
- Stroke width: not defined as a token.

### 6.2 Logo and image files (all raster — **no SVG logo exists in the project**)

| File | Size | What it is |
|---|---|---|
| `assets/official_icon.png` | 1254×1254 | **Largest logo** — "THE SYSTEM" icy metal lettering with blue glow on dark navy |
| `assets/icon.png` | 1024×1024 | App icon (`app.json` → `icon`) |
| `assets/adaptive-icon.png` | 1024×1024 | Android adaptive icon foreground (bg `#050912`) |
| `assets/splash-icon.png` | 1024×1024 | Splash image (`resizeMode: contain`, bg `#050912`) |
| `assets/intro-poster.jpg` | 1280×720 | Wide 16:9 logo frame (poster of the intro video) |
| `assets/intro.mp4` | — | Animated logo intro video (not copied) |
| `public/logo512.png`, `public/logo192.png`, `public/logo-maskable-512.png` | 512 / 192 / 512 | Web app icons |
| `assets/favicon.png` | 256×256 | Web favicon |

Illustrations / background images: **not defined** (none in the project; backgrounds are flat `#050912`).

### 6.3 Exercise photos and videos — `screens/ExerciseDetailScreen.js`, `components/VideoPlayer.js`
- Corner radius `18` (`VIDEO_RADIUS`), `overflow: hidden`, border 1 `#0a2040`
- Background behind the video `#0a1a2e`
- Aspect ratio: defaults to **9:16** (vertical) and adapts to the clip's real ratio once it loads
- No gradient or text overlay on the video. Empty state: a `▶` glyph (size 30, `#2a4a6a`) + uppercase caption

---

## 7. Voice — real text from the app

The app speaks as **"the System"**: a cold, game-like overseer that talks to you as a *player*. Short, direct, mostly ALL-CAPS labels; the longer lines are blunt and motivating.

1. *"Welcome to the System"* — onboarding title (`GuidedTour.js`)
2. *"Congratulations you took responsibility for yourself and entered the System. Not an easy decision. Good."* — onboarding (`GuidedTour.js`)
3. *"All your workouts for today are here, waiting just for you. No reason to skip — everything is accessible."* — tour (`GuidedTour.js`)
4. *"Tap a mission and a red gate opens. Step through it to start. Never been easier."* — tour (`GuidedTour.js`)
5. *"Your guide for the week. Get your mind organized on what you need to do, and modify your life accordingly."* — tour (`GuidedTour.js`)
6. Buttons: **ENTER THE SYSTEM · START TRAINING · KEEP TRAINING · RETURN TO NORMAL · ▶ WATCH VIDEO**
7. Workout status: **AWAITING FIRST SET → MOMENTUM BUILDING → FINAL STRETCH → TARGET REACHED** and **MISSION LIVE**
8. Rewards: **★ PRESTIGE READY · ✦ ASCENDED ✦ · ✦ MASTERED ✦**
9. Empty states: **REST DAY · NO CLASS ASSIGNED YET**
10. *"Your coach sets your milestones for the week when they reply to your check-up. They show up right here — tick them off as you reach them."* (`CheckupScreen.js`)

Vocabulary to reuse: player, the System, mission, quest, side quest, class, level, LVL, prestige, gate, check-up, milestones.

---

## 8. Asset copy — `brand-export/`

```
brand-export/
├── fonts/
│   ├── Exo2_400Regular.ttf
│   ├── Exo2_600SemiBold.ttf
│   ├── Exo2_700Bold.ttf
│   ├── Cinzel_700Bold.ttf
│   ├── Cinzel_900Black.ttf
│   ├── Exo2-OFL.txt          (license)
│   └── Cinzel-OFL.txt        (license)
├── logo/
│   ├── official_icon.png     (1254×1254 — best logo to use)
│   ├── intro-poster.jpg      (1280×720 wide logo)
│   ├── logo512.png
│   ├── logo192.png
│   ├── logo-maskable-512.png
│   └── favicon.png
├── app-icon/
│   ├── icon.png              (1024×1024)
│   └── adaptive-icon.png     (1024×1024)
└── splash/
    └── splash-icon.png       (1024×1024, show on #050912)
```

Only the 5 font weights the app actually loads were copied (Exo 2 and Cinzel have more weights in `node_modules` if needed).

---

## Design summary

- **Dark only, and very dark:** a near-black navy (`#050912`) everywhere; there is no light mode.
- **One cold accent:** ice/neon cyan `#4A9EBF` does almost all the work: titles, borders, buttons, progress. Gold `#FFD700` appears only for wins (100%, cleared, prestige).
- **It glows:** borders, titles and active elements carry a soft cyan outer glow, and every screen card has an animated shimmering border. It looks like a game HUD or an RPG "status window".
- **Bold, wide and ALL-CAPS:** Exo 2 Bold with generous letter spacing (2–6) for every heading and button. Cinzel roman capitals appear only for rank and prestige.
- **Rounded but sharp:** pill buttons (radius 999), 18px cards, 8–12px inner panels, with thin 1.5px borders and 4px accent rails on the left edge of cards.
- **Gamified voice:** the user is a "player", workouts are "missions" and "quests", progress is "levels" and "prestige", all coming from "the System".
- **Sporty but disciplined:** clean lists, clear set/rep/rest lines, and no photos or illustrations in the chrome. The focus is on the training data and the exercise videos.
