import { PLATFORM_META } from '../romm/config';
import type { CoverMotif, PlatformId, RomGame } from '../romm/types';

export interface BoxArtSleeveProps {
  readonly game: Pick<
    RomGame,
    | 'id'
    | 'title'
    | 'platform'
    | 'releaseYear'
    | 'developer'
    | 'region'
    | 'revision'
    | 'coverPalette'
    | 'coverMotif'
  >;
  readonly className?: string;
}

function renderMotif(motif: CoverMotif, accent: string, secondary: string) {
  switch (motif) {
    case 'starfield':
      return (
        <g opacity="0.65">
          <circle cx="48" cy="76" r="1.8" fill="#ffffff" />
          <circle cx="152" cy="64" r="2.2" fill={accent} />
          <circle cx="172" cy="118" r="1.5" fill="#ffffff" />
          <circle cx="38" cy="148" r="2" fill={accent} />
          <circle cx="110" cy="118" r="46" fill="none" stroke={accent} strokeOpacity="0.35" strokeWidth="1.5" />
          <circle cx="110" cy="118" r="28" fill={secondary} fillOpacity="0.45" />
          <ellipse cx="110" cy="118" rx="68" ry="18" transform="rotate(-18 110 118)" fill="none" stroke={accent} strokeWidth="2" strokeOpacity="0.7" />
        </g>
      );
    case 'orbit':
      return (
        <g opacity="0.75">
          <circle cx="112" cy="116" r="54" fill="none" stroke={accent} strokeOpacity="0.28" strokeWidth="1.5" strokeDasharray="4 4" />
          <circle cx="112" cy="116" r="34" fill="none" stroke="#ffffff" strokeOpacity="0.25" strokeWidth="1.5" />
          <polygon points="112,72 138,116 112,160 86,116" fill={secondary} fillOpacity="0.55" stroke={accent} strokeWidth="1.6" />
          <circle cx="155" cy="84" r="7" fill={accent} />
          <circle cx="72" cy="144" r="4.5" fill="#ffffff" fillOpacity="0.85" />
        </g>
      );
    case 'grid':
      return (
        <g opacity="0.5">
          <path d="M24 146 L196 146 M24 162 L196 162 M24 180 L196 180" stroke={accent} strokeWidth="1.2" />
          <path d="M52 132 L24 196 M84 132 L72 196 M112 132 L112 196 M140 132 L152 196 M172 132 L196 196" stroke={accent} strokeWidth="1.2" />
          <circle cx="112" cy="108" r="36" fill={accent} fillOpacity="0.24" />
          <path d="M76 108 H148" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="2" />
        </g>
      );
    case 'circuit':
      return (
        <g opacity="0.6" stroke={accent} strokeWidth="1.6" fill="none">
          <path d="M36 86 H76 L92 102 H144 L160 86 H184" />
          <path d="M36 142 H66 L82 126 H138 L156 142 H184" strokeOpacity="0.55" />
          <rect x="86" y="92" width="48" height="48" rx="8" fill={secondary} fillOpacity="0.55" />
          <circle cx="76" cy="86" r="3" fill={accent} />
          <circle cx="160" cy="86" r="3" fill={accent} />
          <circle cx="110" cy="116" r="10" fill={accent} fillOpacity="0.7" />
        </g>
      );
    case 'crystal':
      return (
        <g opacity="0.72">
          <polygon points="110,62 152,106 110,168 68,106" fill={secondary} fillOpacity="0.6" stroke={accent} strokeWidth="1.8" />
          <polygon points="110,62 130,106 110,168 90,106" fill={accent} fillOpacity="0.3" />
          <line x1="68" y1="106" x2="152" y2="106" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="1.2" />
        </g>
      );
    case 'arcade':
      return (
        <g opacity="0.7">
          <rect x="44" y="74" width="132" height="84" rx="12" fill={secondary} fillOpacity="0.45" stroke={accent} strokeWidth="2" />
          <path d="M52 94 H168 M52 108 H168 M52 122 H168 M52 136 H168" stroke="#ffffff" strokeOpacity="0.14" strokeWidth="1.5" />
          <polygon points="94,96 134,116 94,136" fill={accent} fillOpacity="0.88" />
        </g>
      );
    case 'crest':
    default:
      return (
        <g opacity="0.7">
          <path d="M110 64 L154 84 V120 C154 148 134 166 110 176 C86 166 66 148 66 120 V84 Z" fill={secondary} fillOpacity="0.55" stroke={accent} strokeWidth="2" />
          <circle cx="110" cy="114" r="18" fill={accent} fillOpacity="0.42" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.5" />
        </g>
      );
  }
}

function renderPlatformChrome(platform: PlatformId, accent: string, shortLabel: string) {
  const shellStyle = PLATFORM_META[platform].shellStyle;
  if (shellStyle === 'jewel') {
    return (
      <g>
        <rect x="0" y="0" width="26" height="300" fill="rgba(7, 7, 15, 0.86)" />
        <rect x="25" y="0" width="1.5" height="300" fill={accent} fillOpacity="0.65" />
        <text
          x="16"
          y="150"
          fill="#ffffff"
          fontSize="10"
          fontWeight="800"
          letterSpacing="3"
          textAnchor="middle"
          transform="rotate(-90 16 150)"
        >
          {shortLabel.toUpperCase()}
        </text>
      </g>
    );
  }
  if (shellStyle === 'arcade') {
    return (
      <g>
        <rect x="0" y="0" width="200" height="32" fill="rgba(7, 7, 15, 0.9)" />
        <rect x="0" y="30" width="200" height="2.5" fill={accent} />
        <circle cx="18" cy="16" r="4" fill={accent} />
        <circle cx="182" cy="16" r="4" fill={accent} />
        <text x="100" y="20" fill="#ffffff" fontSize="10.5" fontWeight="800" letterSpacing="2.8" textAnchor="middle">
          ARCADE · MVS
        </text>
      </g>
    );
  }
  if (shellStyle === 'longbox') {
    return (
      <g>
        <rect x="0" y="0" width="200" height="26" fill="rgba(7, 7, 15, 0.88)" />
        <rect x="10" y="25" width="180" height="2" fill={accent} />
        <text x="14" y="17" fill={accent} fontSize="10" fontWeight="800" letterSpacing="2.4">
          SEGA SATURN
        </text>
      </g>
    );
  }
  // Cartridge / Handheld header grip
  return (
    <g>
      <rect x="0" y="0" width="200" height="28" fill="rgba(7, 7, 15, 0.84)" />
      <rect x="14" y="8" width="26" height="3" rx="1.5" fill="rgba(255,255,255,0.22)" />
      <rect x="14" y="14" width="18" height="3" rx="1.5" fill="rgba(255,255,255,0.16)" />
      <rect x="128" y="6" width="58" height="16" rx="8" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1" />
      <text x="157" y="17.5" fill="#ffffff" fontSize="9.5" fontWeight="800" letterSpacing="1.2" textAnchor="middle">
        {shortLabel.toUpperCase()}
      </text>
    </g>
  );
}

function splitTitleLines(title: string): string[] {
  const words = title.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= 16 || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length >= 2) break;
    }
  }
  if (current && lines.length < 3) {
    lines.push(current);
  }
  return lines.slice(0, 3);
}

export function BoxArtSleeve({ game, className = '' }: BoxArtSleeveProps) {
  const meta = PLATFORM_META[game.platform];
  const [c1, c2, c3] = game.coverPalette;
  const gradId = `romm-grad-${game.id.replace(/[^a-z0-9]/gi, '')}`;
  const glossId = `romm-gloss-${game.id.replace(/[^a-z0-9]/gi, '')}`;
  const lines = splitTitleLines(game.title);
  const textX = meta.shellStyle === 'jewel' ? 38 : 16;

  return (
    <svg
      viewBox="0 0 200 300"
      className={`block h-full w-full select-none ${className}`}
      role="img"
      aria-label={`${game.title} (${meta.shortLabel}) box art`}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={c1} />
          <stop offset="56%" stopColor={c2} />
          <stop offset="100%" stopColor="#090814" />
        </linearGradient>
        <linearGradient id={glossId} x1="0%" y1="0%" x2="80%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
          <stop offset="38%" stopColor="#ffffff" stopOpacity="0.04" />
          <stop offset="40%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.55" />
        </linearGradient>
      </defs>

      <rect width="200" height="300" fill={`url(#${gradId})`} />
      {renderMotif(game.coverMotif, c3, c2)}
      <rect width="200" height="300" fill={`url(#${glossId})`} />
      {renderPlatformChrome(game.platform, meta.accent, meta.shortLabel)}

      {/* Bottom dark glass title plate */}
      <rect
        x={meta.shellStyle === 'jewel' ? 26 : 0}
        y="196"
        width={meta.shellStyle === 'jewel' ? 174 : 200}
        height="104"
        fill="rgba(7, 7, 15, 0.78)"
      />
      <rect
        x={meta.shellStyle === 'jewel' ? 26 : 0}
        y="196"
        width={meta.shellStyle === 'jewel' ? 174 : 200}
        height="1.5"
        fill={c3}
        fillOpacity="0.65"
      />

      {lines.map((line, index) => (
        <text
          key={`${line}-${index}`}
          x={textX}
          y={220 + index * 18}
          fill="#ffffff"
          fontSize={lines.length >= 3 ? '13.5' : '15'}
          fontWeight="800"
          letterSpacing="-0.2"
        >
          {line.length > 20 ? `${line.slice(0, 19)}…` : line}
        </text>
      ))}

      <text
        x={textX}
        y="276"
        fill="rgba(255,255,255,0.68)"
        fontSize="9.5"
        fontWeight="600"
      >
        {game.developer.slice(0, 20)} · {game.releaseYear}
      </text>

      <rect
        x="148"
        y="265"
        width="38"
        height="16"
        rx="4"
        fill="rgba(255,255,255,0.12)"
      />
      <text
        x="167"
        y="276"
        fill="#ffffff"
        fontSize="8.5"
        fontWeight="700"
        textAnchor="middle"
      >
        {game.region}
      </text>
    </svg>
  );
}
