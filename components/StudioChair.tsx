import React from 'react';
import { ChairStyle } from '../types';

interface StudioChairProps {
  uid: string;
  chairStyle: ChairStyle;
  layer: 'back' | 'front';
  torsoYaw: number; // -28..+28 deg
  isMale: boolean;
  isNewsDeskAccent?: 'news' | 'sports' | 'talkshow';
  stationLabel?: string;
}

/**
 * Sculpted 2.5D studio chair & broadcast desk rendered in two depth passes:
 * - layer="back": backrest, headrest, seat cushion, hydraulic pedestal / wooden legs (behind torso & legs)
 * - layer="front": foreground armrests or TV newsroom/sports desk (in front of hips/legs, behind raised gesturing hands)
 */
const StudioChair: React.FC<StudioChairProps> = ({
  uid,
  chairStyle,
  layer,
  torsoYaw,
  isMale,
  isNewsDeskAccent = 'news',
  stationLabel = 'AO VIVO',
}) => {
  // Rich 2.5D swivel perspective matching torsoYaw: floor base stays planted while backrest, seat & armrests rotate
  const yawFrac = Math.max(-1, Math.min(1, torsoYaw / 26));
  const yawAbs = Math.abs(yawFrac);
  const backShiftX = -yawFrac * 24;
  const seatShiftX = -yawFrac * 10;
  const seatScaleX = 1 - yawAbs * 0.055;
  const backScaleX = (isMale ? 1.05 : 0.98) * (1 - yawAbs * 0.065);
  // Asymmetric depth parallax on foreground armrests: near arm swings forward/wider, far arm tucks slightly inward
  const leftArmShiftX = yawFrac * 11 - yawAbs * 3.5;
  const rightArmShiftX = yawFrac * 11 + yawAbs * 3.5;
  const leftArmScaleX = 1 - yawFrac * 0.14;
  const rightArmScaleX = 1 + yawFrac * 0.14;

  const accentColor =
    isNewsDeskAccent === 'sports'
      ? '#10B981'
      : isNewsDeskAccent === 'talkshow'
        ? '#F59E0B'
        : '#38BDF8';

  if (layer === 'back') {
    return (
      <g className="studio-chair-back" pointerEvents="none">
        <defs>
          <linearGradient id={`${uid}-chairUpholstery`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={chairStyle === 'studio' ? '#3B4252' : '#2A3140'} />
            <stop offset="52%" stopColor={chairStyle === 'studio' ? '#242936' : '#181D27'} />
            <stop offset="100%" stopColor="#10141C" />
          </linearGradient>
          <linearGradient id={`${uid}-chairRim`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#64748B" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#1E293B" stopOpacity="0.85" />
          </linearGradient>
          <linearGradient id={`${uid}-chairMetal`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="40%" stopColor="#94A3B8" />
            <stop offset="72%" stopColor="#475569" />
            <stop offset="100%" stopColor="#1E293B" />
          </linearGradient>
          <linearGradient id={`${uid}-chairSeatTop`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2F3747" />
            <stop offset="100%" stopColor="#141923" />
          </linearGradient>
          <radialGradient id={`${uid}-chairFloorAO`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#000000" stopOpacity="0.62" />
            <stop offset="70%" stopColor="#020617" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Grounded contact shadow firmly planted on the studio floor (seated floor Y = 894) */}
        <ellipse
          cx="150"
          cy="898"
          rx="116"
          ry="16"
          fill={`url(#${uid}-chairFloorAO)`}
        />

        {/* Planted Floor Base & Central Hydraulic Swivel Column (stays anchored while upper chair swivels!) */}
        <g>
          {chairStyle === 'studio' ? (
            <>
              {/* Modern TV talk-show brushed-metal hydraulic swivel shaft + 4-star planted studio base */}
              <rect
                x="140"
                y="624"
                width="20"
                height="212"
                rx="6"
                fill={`url(#${uid}-chairMetal)`}
                stroke="#1E293B"
                strokeWidth="1.2"
              />
              {/* Swivel pivot ring collar right beneath seat */}
              <ellipse cx="150" cy="642" rx="22" ry="6.5" fill="#1E293B" stroke="#64748B" strokeWidth="1.2" />
              {/* Subtle specular highlight that glides slightly on the chrome column as chair rotates */}
              <rect
                x={(146 + yawFrac * 3.5).toFixed(1)}
                y="646"
                width="4"
                height="182"
                rx="2"
                fill="rgba(226, 232, 240, 0.32)"
              />
              {/* Planted 4-blade architectural studio swivel base */}
              <path
                d="M 150,832 L 62,884 M 150,832 L 238,884 M 150,834 L 106,890 M 150,834 L 194,890"
                stroke={`url(#${uid}-chairMetal)`}
                strokeWidth="10.5"
                strokeLinecap="round"
              />
              <ellipse cx="150" cy="834" rx="18" ry="6" fill="#334155" stroke="#94A3B8" strokeWidth="1" />
              {/* Floor glide pads firmly anchored on studio floor */}
              <ellipse cx="62" cy="888" rx="8.5" ry="3.4" fill="#0F172A" stroke="#475569" strokeWidth="0.9" />
              <ellipse cx="238" cy="888" rx="8.5" ry="3.4" fill="#0F172A" stroke="#475569" strokeWidth="0.9" />
              <ellipse cx="106" cy="893" rx="7.5" ry="3" fill="#0F172A" stroke="#475569" strokeWidth="0.9" />
              <ellipse cx="194" cy="893" rx="7.5" ry="3" fill="#0F172A" stroke="#475569" strokeWidth="0.9" />
            </>
          ) : (
            <>
              {/* Executive / Broadcast hydraulic swivel column + 5-star caster base */}
              <rect
                x="138"
                y="628"
                width="24"
                height="202"
                rx="6"
                fill={`url(#${uid}-chairMetal)`}
                stroke="#1E293B"
                strokeWidth="1.2"
              />
              {/* Piston collar */}
              <rect x="131" y="630" width="38" height="22" rx="6" fill="#1E293B" />
              {/* 5-star legs */}
              <path
                d="M 150,826 L 54,876 M 150,826 L 246,876 M 150,828 L 106,886 M 150,828 L 194,886 M 150,830 L 150,888"
                stroke={`url(#${uid}-chairMetal)`}
                strokeWidth="12"
                strokeLinecap="round"
              />
              {/* Caster wheels */}
              {[
                { cx: 52, cy: 886 },
                { cx: 106, cy: 891 },
                { cx: 150, cy: 892 },
                { cx: 194, cy: 891 },
                { cx: 248, cy: 886 },
              ].map((w, idx) => (
                <g key={idx}>
                  <circle cx={w.cx} cy={w.cy} r="8.5" fill="#0F172A" stroke="#475569" strokeWidth="1.4" />
                  <circle cx={w.cx} cy={w.cy} r="3.2" fill="#64748B" />
                </g>
              ))}
            </>
          )}
        </g>

        {/* Sculpted Backrest rotating smoothly with 2.5D foreshortening behind torso/shoulders */}
        <g transform={`translate(${(150 + backShiftX).toFixed(1)} 0) scale(${backScaleX.toFixed(3)} 1) translate(-150 0)`}>
          {chairStyle === 'studio' && (
            <>
              {/* Curved studio lounge / talk-show armchair shell */}
              <path
                d="M 38,592 C 28,488 34,362 58,302 C 78,270 222,270 242,302 C 266,362 272,488 262,592 Z"
                fill={`url(#${uid}-chairUpholstery)`}
                stroke={`url(#${uid}-chairRim)`}
                strokeWidth="3.2"
              />
              {/* Inner curved cushion channel stitching */}
              <path
                d="M 62,576 C 56,480 60,378 78,322 C 95,296 205,296 222,322 C 240,378 244,480 238,576"
                fill="none"
                stroke="rgba(148, 163, 184, 0.22)"
                strokeWidth="2.2"
              />
              <path
                d="M 108,308 L 104,570 M 150,302 L 150,574 M 192,308 L 196,570"
                stroke="rgba(15, 23, 42, 0.42)"
                strokeWidth="2"
                strokeLinecap="round"
              />
              {/* Subtle warm studio rim light along top curve */}
              <path
                d="M 66,296 C 95,274 205,274 234,296"
                fill="none"
                stroke={accentColor}
                strokeWidth="2.4"
                strokeOpacity="0.45"
                strokeLinecap="round"
              />
            </>
          )}

          {chairStyle === 'executive' && (
            <>
              {/* High-back leather executive chair with contoured headrest & side bolsters */}
              <rect
                x="104"
                y="156"
                width="92"
                height="62"
                rx="22"
                fill={`url(#${uid}-chairUpholstery)`}
                stroke={`url(#${uid}-chairRim)`}
                strokeWidth="2.6"
              />
              <rect x="136" y="216" width="28" height="22" rx="4" fill="#334155" />
              <path
                d="M 52,592 C 40,498 42,355 62,256 C 72,226 228,226 238,256 C 258,355 260,498 248,592 Z"
                fill={`url(#${uid}-chairUpholstery)`}
                stroke={`url(#${uid}-chairRim)`}
                strokeWidth="3"
              />
              {/* Lateral ergonomic bolsters */}
              <path
                d="M 68,266 C 58,372 58,486 68,576 M 232,266 C 242,372 242,486 232,576"
                fill="none"
                stroke="rgba(148, 163, 184, 0.25)"
                strokeWidth="2.4"
              />
              {/* Horizontal executive rib panels */}
              <path
                d="M 74,334 L 226,334 M 72,404 L 228,404 M 72,474 L 228,474 M 74,540 L 226,540"
                stroke="rgba(15, 23, 42, 0.45)"
                strokeWidth="2.2"
              />
            </>
          )}

          {chairStyle === 'news-desk' && (
            <>
              {/* Sleek modern TV studio anchor chair behind shoulders */}
              <path
                d="M 60,588 C 50,486 56,362 74,296 C 88,264 212,264 226,296 C 244,362 250,486 240,588 Z"
                fill={`url(#${uid}-chairUpholstery)`}
                stroke={`url(#${uid}-chairRim)`}
                strokeWidth="2.6"
              />
              <path
                d="M 80,290 C 110,270 190,270 220,290"
                fill="none"
                stroke={accentColor}
                strokeWidth="2.2"
                strokeOpacity="0.48"
                strokeLinecap="round"
              />
            </>
          )}
        </g>

        {/* Thick Upholstered Seat Cushion swiveling smoothly above the central hydraulic pivot */}
        <g transform={`translate(${(150 + seatShiftX).toFixed(1)} 0) scale(${seatScaleX.toFixed(3)} 1) translate(-150 0)`}>
          <path
            d="M 36,574 Q 150,562 264,574 L 274,620 Q 150,636 26,620 Z"
            fill={`url(#${uid}-chairSeatTop)`}
            stroke="#475569"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Front seat cushion lip bevel */}
          <path
            d="M 28,618 Q 150,634 272,618 L 266,638 Q 150,652 34,638 Z"
            fill="#0F172A"
            stroke="#334155"
            strokeWidth="1.6"
          />
          {/* Rear armrest upright posts connecting seat to front armrests */}
          {chairStyle !== 'news-desk' && (
            <>
              <rect x="34" y="494" width="18" height="104" rx="8" fill="#1E293B" stroke="#475569" strokeWidth="1.4" />
              <rect x="248" y="494" width="18" height="104" rx="8" fill="#1E293B" stroke="#475569" strokeWidth="1.4" />
            </>
          )}
        </g>
      </g>
    );
  }

  // --- LAYER: FRONT (foreground armrests or broadcast TV desk in front of pelvis/thighs, behind gesturing hands) ---
  if (chairStyle === 'news-desk') {
    return (
      <g className="studio-news-desk-front" pointerEvents="none">
        <defs>
          <linearGradient id={`${uid}-deskTop`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="45%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>
          <linearGradient id={`${uid}-deskFront`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="50%" stopColor="#0F172A" />
            <stop offset="100%" stopColor="#020617" />
          </linearGradient>
          <linearGradient id={`${uid}-deskGlow`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.15" />
            <stop offset="50%" stopColor={accentColor} stopOpacity="0.95" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0.15" />
          </linearGradient>
        </defs>

        {/* Broadcast desk tabletop spanning cleanly at waist/lap height */}
        <path
          d="M -32,548 L 332,548 L 348,578 L -48,578 Z"
          fill={`url(#${uid}-deskTop)`}
          stroke="#475569"
          strokeWidth="1.8"
        />
        {/* Glassy reflection streak on desk surface */}
        <path
          d="M -12,557 L 312,557"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        {/* Illuminated studio broadcast edge strip */}
        <rect x="-46" y="576" width="392" height="4.5" fill={`url(#${uid}-deskGlow)`} />

        {/* Front broadcast desk panel */}
        <path
          d="M -46,580 L 346,580 L 338,730 L -38,730 Z"
          fill={`url(#${uid}-deskFront)`}
          stroke="#1E293B"
          strokeWidth="1.6"
        />
        {/* Desk glass inlay + subtle station nameplate */}
        <rect
          x="52"
          y="612"
          width="196"
          height="54"
          rx="8"
          fill="rgba(15, 23, 42, 0.85)"
          stroke={accentColor}
          strokeOpacity="0.45"
          strokeWidth="1.4"
        />
        <text
          x="150"
          y="645"
          textAnchor="middle"
          fill="#F8FAFC"
          fontSize="16"
          fontWeight="800"
          letterSpacing="2.4"
          style={{ fontFamily: 'Orbitron, system-ui, sans-serif' }}
        >
          {stationLabel.slice(0, 14).toUpperCase()}
        </text>

        {/* Compact studio gooseneck desk microphone on left side */}
        <g transform="translate(56 560)">
          <ellipse cx="0" cy="4" rx="14" ry="5" fill="#0F172A" stroke="#475569" strokeWidth="1.2" />
          <path d="M 0,2 C 2,-26 16,-44 30,-52" fill="none" stroke="#94A3B8" strokeWidth="3.2" strokeLinecap="round" />
          <ellipse cx="33" cy="-54" rx="8.5" ry="5.5" transform="rotate(-24 33 -54)" fill="#1E293B" stroke="#CBD5E1" strokeWidth="1.2" />
        </g>

        {/* Printed news script / tactical notes resting flat on tabletop */}
        <path
          d="M 192,552 L 254,552 L 264,570 L 198,570 Z"
          fill="#E2E8F0"
          opacity="0.9"
          stroke="#94A3B8"
          strokeWidth="0.9"
        />
        <path d="M 204,558 L 246,558 M 206,563 L 240,563" stroke="#64748B" strokeWidth="1.3" />
      </g>
    );
  }

  // Sculpted side armrest caps for 'studio' and 'executive' chairs with asymmetric 2.5D swivel parallax
  return (
    <g className="studio-chair-armrests-front" pointerEvents="none">
      {/* Left armrest pad */}
      <g transform={`translate(${(41 + seatShiftX + leftArmShiftX).toFixed(1)} 0) scale(${leftArmScaleX.toFixed(3)} 1) translate(-41 0)`}>
        <rect
          x="22"
          y="486"
          width="38"
          height="20"
          rx="9"
          fill="#242B38"
          stroke="#64748B"
          strokeWidth="1.6"
        />
        <path d="M 29,492 L 53,492" stroke="rgba(255,255,255,0.22)" strokeWidth="1.6" strokeLinecap="round" />
      </g>
      {/* Right armrest pad */}
      <g transform={`translate(${(259 + seatShiftX + rightArmShiftX).toFixed(1)} 0) scale(${rightArmScaleX.toFixed(3)} 1) translate(-259 0)`}>
        <rect
          x="240"
          y="486"
          width="38"
          height="20"
          rx="9"
          fill="#242B38"
          stroke="#64748B"
          strokeWidth="1.6"
        />
        <path d="M 247,492 L 271,492" stroke="rgba(255,255,255,0.22)" strokeWidth="1.6" strokeLinecap="round" />
      </g>
    </g>
  );
};

export default React.memo(StudioChair);
