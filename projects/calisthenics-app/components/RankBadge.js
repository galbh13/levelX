import { useId } from 'react';
import { View, Text } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { F } from '../constants/fonts';

// ─── RANK BADGE — the skill rank as a round game orb ─────────────────────────
// A glowing orb (tier colour) with the letter in rounded Fredoka, wrapped in a
// ring that fills toward the next rank. Each rank has its own colour so a
// ranking reads at a glance.
// (Gal, 2026-11-29: the Cinzel letter in a square tile was too sharp.)

// A climb up the spectrum (Gal, 2026-11-30): E red → D amber → C mint →
// B azure, then the three Gal signed off on — A violet, S magenta, SS ice.
export const RANK_COLORS = {
  E:  '#FF5C5C',   // ember red
  D:  '#FFB23E',   // amber
  C:  '#3FE0A5',   // mint
  B:  '#36B3FF',   // azure
  A:  '#9C7BFF',   // violet
  S:  '#FF5FA8',   // magenta
  SS: '#CFF4FF',   // white ice — the top
};
export const rankColor = (key) => RANK_COLORS[key] ?? '#9EE7FF';

// The glow is drawn IN the SVG (a soft radial halo past the ring) — no CSS
// box-shadow on the orb and no text-shadow on the letter: on web those painted
// a see-through rectangle behind the letter (Gal, 2026-11-29). Gradient ids are
// per instance (useId) so badges never borrow each other's fill.
export default function RankBadge({ rank, pct = 0, size = 48, dim = false }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const c = dim ? '#4A6A8A' : rankColor(rank);
  const stroke = Math.max(3, size * 0.075);
  const r = size / 2 - stroke / 2;
  const circ = 2 * Math.PI * r;
  const pad = dim ? 0 : Math.round(size * 0.3);
  const S = size + pad * 2;
  const m = S / 2;
  const letter = rank.length > 1 ? size * 0.36 : size * 0.46;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={S} height={S} style={{ position: 'absolute', left: -pad, top: -pad }} pointerEvents="none">
        <Defs>
          <RadialGradient id={'h' + uid} cx="50%" cy="50%" r="50%">
            <Stop offset={String(size / 2 / m * 0.8)} stopColor={c} stopOpacity={0.5} />
            <Stop offset="1" stopColor={c} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={'f' + uid} cx="50%" cy="38%" r="62%">
            <Stop offset="0" stopColor={c} stopOpacity={dim ? 0.12 : 0.42} />
            <Stop offset="1" stopColor="#050912" stopOpacity={1} />
          </RadialGradient>
        </Defs>
        {!dim && <Circle cx={m} cy={m} r={m} fill={`url(#h${uid})`} />}
        <Circle cx={m} cy={m} r={r - stroke * 0.9} fill={`url(#f${uid})`} />
        <Circle cx={m} cy={m} r={r} stroke="#1A3050" strokeWidth={stroke} fill="none" />
        {pct > 0 && (
          <Circle cx={m} cy={m} r={r} stroke={c} strokeWidth={stroke} fill="none"
            strokeLinecap="round" strokeDasharray={`${circ * Math.min(pct, 1)} ${circ}`}
            transform={`rotate(-90 ${m} ${m})`} />
        )}
      </Svg>
      <Text style={{
        fontFamily: F.roundHeavy, fontSize: letter, lineHeight: letter * 1.15,
        color: dim ? '#4A6A8A' : '#FFFFFF', includeFontPadding: false, backgroundColor: 'transparent',
      }}>{rank}</Text>
    </View>
  );
}

// A small progress ring with anything in its middle (quest rows: "3/6").
export function ProgressRing({ size = 40, pct = 0, color = '#9EE7FF', track = '#1A3050', width = 3.5, children }) {
  const r = size / 2 - width / 2;
  const circ = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={width} fill="none" />
        {pct > 0 && (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={width} fill="none"
            strokeLinecap="round" strokeDasharray={`${circ * Math.min(pct, 1)} ${circ}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        )}
      </Svg>
      {children}
    </View>
  );
}
