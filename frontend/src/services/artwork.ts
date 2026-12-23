// Local Cinematic SVG Artwork, Brand Accents & App Icons (Zero external network requests)

export type ArtworkScene = 'cosmos' | 'horizon' | 'cinema' | 'aurora' | 'noir';

export interface AppVisualMeta {
  accent: string;
  glow: string;
  ring: string;
  secondary: string;
  tileBg: string;
  label: string;
}

const APP_VISUALS: Record<string, AppVisualMeta> = {
  youtube: {
    accent: '#FF2B2B',
    glow: 'rgba(255, 43, 43, 0.34)',
    ring: 'rgba(255, 255, 255, 0.72)',
    secondary: '#2A1014',
    tileBg: 'linear-gradient(155deg, #FFFFFF 0%, #ECEEF2 100%)',
    label: 'YouTube',
  },
  netflix: {
    accent: '#E50914',
    glow: 'rgba(229, 9, 20, 0.38)',
    ring: 'rgba(255, 92, 98, 0.72)',
    secondary: '#260C10',
    tileBg: 'linear-gradient(160deg, #16161A 0%, #060608 100%)',
    label: 'Netflix',
  },
  primevideo: {
    accent: '#00A8E1',
    glow: 'rgba(0, 168, 225, 0.40)',
    ring: 'rgba(110, 218, 255, 0.78)',
    secondary: '#0D2234',
    tileBg: 'linear-gradient(145deg, #13B5EA 0%, #0073AD 55%, #004E7C 100%)',
    label: 'Prime Video',
  },
  kodi: {
    accent: '#17B2E7',
    glow: 'rgba(23, 178, 231, 0.38)',
    ring: 'rgba(112, 220, 255, 0.76)',
    secondary: '#0F2433',
    tileBg: 'linear-gradient(145deg, #1B7DA8 0%, #0E4566 58%, #09263A 100%)',
    label: 'Kodi',
  },
  browser: {
    accent: '#5B9BFF',
    glow: 'rgba(91, 155, 255, 0.38)',
    ring: 'rgba(165, 202, 255, 0.78)',
    secondary: '#142038',
    tileBg: 'linear-gradient(145deg, #4B8BFF 0%, #2D5FD1 55%, #1D3B8C 100%)',
    label: 'Browser',
  },
  settings: {
    accent: '#AEB9CC',
    glow: 'rgba(196, 212, 238, 0.28)',
    ring: 'rgba(230, 238, 255, 0.68)',
    secondary: '#1A2030',
    tileBg: 'linear-gradient(145deg, #4A5260 0%, #2E3440 58%, #1C2029 100%)',
    label: 'Settings',
  },
};

const DEFAULT_VISUAL: AppVisualMeta = {
  accent: '#78AFFF',
  glow: 'rgba(120, 175, 255, 0.32)',
  ring: 'rgba(168, 205, 255, 0.72)',
  secondary: '#162036',
  tileBg: 'linear-gradient(145deg, #2C3650 0%, #161C2C 100%)',
  label: 'App',
};

export function getAppVisualMeta(appId: string): AppVisualMeta {
  return APP_VISUALS[appId] || DEFAULT_VISUAL;
}

export function setAmbientMood(accentHex: string, secondaryHex = '#151C2E'): void {
  const root = document.documentElement;
  root.style.setProperty('--ambient-accent', hexToRgba(accentHex, 0.16));
  root.style.setProperty('--ambient-accent-soft', hexToRgba(accentHex, 0.09));
  root.style.setProperty('--ambient-secondary', hexToRgba(secondaryHex, 0.55));
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return `rgba(120, 175, 255, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return `rgba(120, 175, 255, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function createCinematicBackdrop(
  title: string,
  accentHex = '#78AFFF',
  secondaryHex = '#162138',
  scene: ArtworkScene = 'cosmos'
): string {
  const idBase = hashString(`${title}-${scene}-${accentHex}`).toString(36);
  let sceneMarkup = '';

  switch (scene) {
    case 'horizon':
      sceneMarkup = `
        <ellipse cx="940" cy="490" rx="520" ry="180" fill="${accentHex}" fill-opacity="0.24"/>
        <path d="M0 540 Q320 430 620 495 T1280 450 L1280 720 L0 720 Z" fill="#0A0E17" fill-opacity="0.62"/>
        <path d="M0 595 Q420 500 780 565 T1280 520 L1280 720 L0 720 Z" fill="#06080E" fill-opacity="0.88"/>
        <circle cx="940" cy="390" r="110" fill="url(#orb-${idBase})"/>
      `;
      break;
    case 'cinema':
      sceneMarkup = `
        <polygon points="1080,0 1280,0 820,720 480,720" fill="${accentHex}" fill-opacity="0.11"/>
        <polygon points="880,0 1020,0 560,720 340,720" fill="#FFFFFF" fill-opacity="0.045"/>
        <g opacity="0.20" stroke="${accentHex}" stroke-width="1.5" fill="none">
          <rect x="760" y="130" width="420" height="236" rx="18"/>
          <rect x="790" y="160" width="360" height="176" rx="12" stroke="#FFFFFF" stroke-opacity="0.35"/>
        </g>
        <circle cx="970" cy="248" r="170" fill="url(#orb-${idBase})"/>
      `;
      break;
    case 'aurora':
      sceneMarkup = `
        <path d="M220 260 C460 110, 740 390, 1080 180 C1180 120, 1240 160, 1280 130 L1280 420 C980 500, 720 250, 420 390 C280 455, 120 360, 0 380 L0 260 Z" fill="${accentHex}" fill-opacity="0.20"/>
        <path d="M320 340 C580 190, 820 440, 1280 240 L1280 500 C940 540, 680 340, 320 460 Z" fill="#FFFFFF" fill-opacity="0.05"/>
        <circle cx="880" cy="240" r="220" fill="url(#orb-${idBase})"/>
      `;
      break;
    case 'noir':
      sceneMarkup = `
        <polygon points="740,0 1280,0 1280,720 960,720" fill="${secondaryHex}" fill-opacity="0.52"/>
        <line x1="680" y1="0" x2="1120" y2="720" stroke="${accentHex}" stroke-opacity="0.28" stroke-width="2"/>
        <line x1="840" y1="0" x2="1280" y2="720" stroke="#FFFFFF" stroke-opacity="0.09" stroke-width="1"/>
        <circle cx="980" cy="250" r="210" fill="url(#orb-${idBase})"/>
        <g opacity="0.24" fill="#FFFFFF">
          <circle cx="1010" cy="180" r="2.2"/>
          <circle cx="1120" cy="290" r="1.6"/>
          <circle cx="890" cy="340" r="1.8"/>
          <circle cx="1060" cy="420" r="2.4"/>
        </g>
      `;
      break;
    case 'cosmos':
    default:
      sceneMarkup = `
        <circle cx="940" cy="250" r="220" fill="url(#orb-${idBase})"/>
        <g opacity="0.16" stroke="#FFFFFF" stroke-width="1" fill="none">
          <ellipse cx="940" cy="270" rx="340" ry="110" transform="rotate(-14 940 270)"/>
          <ellipse cx="940" cy="270" rx="230" ry="74" transform="rotate(-14 940 270)" stroke="${accentHex}"/>
          <circle cx="940" cy="250" r="150"/>
        </g>
        <g fill="#FFFFFF" opacity="0.45">
          <circle cx="760" cy="120" r="1.5"/>
          <circle cx="835" cy="360" r="1.2"/>
          <circle cx="1040" cy="110" r="2"/>
          <circle cx="1150" cy="220" r="1.4"/>
          <circle cx="1195" cy="390" r="1.8"/>
          <circle cx="670" cy="240" r="1.3"/>
          <circle cx="920" cy="95" r="1.1"/>
        </g>
      `;
      break;
  }

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg-${idBase}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#090C14"/>
      <stop offset="52%" stop-color="${secondaryHex}"/>
      <stop offset="100%" stop-color="#06080D"/>
    </linearGradient>
    <radialGradient id="glow1-${idBase}" cx="74%" cy="32%" r="54%">
      <stop offset="0%" stop-color="${accentHex}" stop-opacity="0.34"/>
      <stop offset="60%" stop-color="${accentHex}" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="${accentHex}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow2-${idBase}" cx="18%" cy="84%" r="44%">
      <stop offset="0%" stop-color="${accentHex}" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="orb-${idBase}" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.22"/>
      <stop offset="40%" stop-color="${accentHex}" stop-opacity="0.30"/>
      <stop offset="100%" stop-color="${accentHex}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="vignette-${idBase}" cx="55%" cy="45%" r="70%">
      <stop offset="55%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="100%" stop-color="#05060A" stop-opacity="0.58"/>
    </radialGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#bg-${idBase})"/>
  <rect width="1280" height="720" fill="url(#glow1-${idBase})"/>
  <rect width="1280" height="720" fill="url(#glow2-${idBase})"/>
  ${sceneMarkup}
  <rect width="1280" height="720" fill="url(#vignette-${idBase})"/>
</svg>`.trim();

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Backward-compatible alias
export function createPlaceholderBackdrop(
  title: string,
  accentHex = '#78AFFF',
  secondaryHex = '#1A243B'
): string {
  return createCinematicBackdrop(title, accentHex, secondaryHex, 'cosmos');
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function getHomeTVLogoSVG(): string {
  return `
<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <rect x="2.5" y="4.5" width="19" height="13" rx="3.5" />
  <path d="M8 20.5h8" />
  <polygon points="10,8.5 15.5,11 10,13.5" fill="currentColor" stroke="none" />
</svg>`.trim();
}

export function getAppIconSVG(appId: string): string {
  switch (appId) {
    case 'youtube':
      return `<svg viewBox="0 0 64 46" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="60" height="42" rx="12" fill="#FF0000"/>
        <polygon points="26,14 43,23 26,32" fill="#FFFFFF"/>
      </svg>`;
    case 'netflix':
      return `<svg viewBox="0 0 48 60" fill="none" aria-hidden="true">
        <path d="M9 56V4h9.5l11 31.5V4H39v52h-9.2L18.5 24V56H9z" fill="#B20710"/>
        <path d="M9 4h9.5L39 56h-9.2L9 4z" fill="#E50914"/>
      </svg>`;
    case 'primevideo':
      return `<svg viewBox="0 0 120 56" fill="none" aria-hidden="true">
        <text x="60" y="29" text-anchor="middle" fill="#FFFFFF" font-family="system-ui, -apple-system, sans-serif" font-size="28" font-weight="700" letter-spacing="-0.8">prime</text>
        <path d="M22 39c22 14 54 14 76 0" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/>
        <path d="M90 36l9 3-4 9" stroke="#FFFFFF" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
    case 'kodi':
      return `<svg viewBox="0 0 56 56" fill="none" aria-hidden="true">
        <rect x="11" y="11" width="34" height="34" rx="8" transform="rotate(45 28 28)" fill="rgba(255,255,255,0.16)" stroke="#FFFFFF" stroke-width="3.6"/>
        <polygon points="24,19 37,28 24,37" fill="#FFFFFF"/>
      </svg>`;
    case 'browser':
      return `<svg viewBox="0 0 56 56" fill="none" stroke="#FFFFFF" stroke-width="3.2" aria-hidden="true">
        <circle cx="28" cy="28" r="19"/>
        <ellipse cx="28" cy="28" rx="8.8" ry="19"/>
        <path d="M9.5 28h37"/>
        <path d="M13 18h30M13 38h30" stroke-opacity="0.7" stroke-width="2.4"/>
      </svg>`;
    case 'settings':
      return `<svg viewBox="0 0 56 56" fill="none" stroke="#FFFFFF" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="28" cy="28" r="7.8"/>
        <path d="M28 8v5.5M28 42.5V48M8 28h5.5M42.5 28H48M13.9 13.9l3.9 3.9M38.2 38.2l3.9 3.9M42.1 13.9l-3.9 3.9M17.8 38.2l-3.9 3.9"/>
      </svg>`;
    default:
      return `<svg viewBox="0 0 56 56" fill="none" stroke="#FFFFFF" stroke-width="3.2" aria-hidden="true">
        <rect x="10" y="10" width="36" height="36" rx="10"/>
      </svg>`;
  }
}
