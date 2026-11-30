import { newSkillsLive } from '../lib/skillSystem';

// THE GAME LOOK (Gal, 2026-11-30): with the new system live, EVERY screen speaks
// Rubik — round, clean letters + digits — instead of the sharp Exo 2 / Cinzel.
// Follows lib/skillSystem.js, so the web keeps the old fonts until the switch.
const R = newSkillsLive;

export const F = {
  heading: R ? 'Rubik_700Bold' : 'Exo2_700Bold',
  body:    R ? 'Rubik_500Medium' : 'Exo2_600SemiBold',
  bodyMed: R ? 'Rubik_400Regular' : 'Exo2_400Regular',
  // Cinzel — engraved roman capitals for epic/prestige accents (rank crest, etc).
  display:     R ? 'Rubik_800ExtraBold' : 'Cinzel_700Bold',
  displayHeavy:R ? 'Rubik_800ExtraBold' : 'Cinzel_900Black',
  // Rubik — softly rounded, clean letters + digits; skill RANKS and scores
  // (Gal, 2026-11-29: Cinzel too sharp, Fredoka's letters/numbers disliked).
  round:      'Rubik_700Bold',
  roundSemi:  'Rubik_500Medium',
  roundHeavy: 'Rubik_800ExtraBold',
};

// Corner rounding for the game look: mid-size corners (cards, panels, rows)
// become soft (22); tiny ones (bars, dots) and pills stay as they are.
export const rr = (n) => (R && n >= 10 && n < 22 ? 22 : n);
