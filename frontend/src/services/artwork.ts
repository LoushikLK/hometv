// Local SVG Placeholder Artwork & App Icons (Zero external network requests)

export function createPlaceholderBackdrop(
  title: string,
  accentHex = '#78AFFF',
  secondaryHex = '#1A243B'
): string {
  const safeTitle = String(title || 'HomeTV').replace(/[<>&"']/g, '');
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0A0E18"/>
      <stop offset="55%" stop-color="${secondaryHex}"/>
      <stop offset="100%" stop-color="#07090E"/>
    </linearGradient>
    <radialGradient id="glow1" cx="72%" cy="32%" r="48%">
      <stop offset="0%" stop-color="${accentHex}" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="${accentHex}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow2" cx="24%" cy="78%" r="42%">
      <stop offset="0%" stop-color="#5CE0A0" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#5CE0A0" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#bg)"/>
  <rect width="1280" height="720" fill="url(#glow1)"/>
  <rect width="1280" height="720" fill="url(#glow2)"/>
  <g opacity="0.14" stroke="#FFFFFF" stroke-width="1" fill="none">
    <circle cx="930" cy="240" r="180"/>
    <circle cx="930" cy="240" r="280"/>
    <circle cx="930" cy="240" r="390"/>
  </g>
  <text x="960" y="640" font-family="sans-serif" font-size="18" fill="rgba(255,255,255,0.22)" text-anchor="end">Placeholder Artwork • ${safeTitle}</text>
</svg>`.trim();
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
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
      return `<svg viewBox="0 0 28 28" width="26" height="26" fill="none" aria-hidden="true"><rect x="2" y="5" width="24" height="18" rx="5" fill="#FF2B2B" fill-opacity="0.88"/><polygon points="12,10 19,14 12,18" fill="#FFFFFF"/></svg>`;
    case 'netflix':
      return `<svg viewBox="0 0 28 28" width="26" height="26" fill="none" aria-hidden="true"><path d="M7 23V5h3.8l6.4 11.4V5H21v18h-3.7L10.8 11.4V23H7z" fill="#E50914"/></svg>`;
    case 'primevideo':
      return `<svg viewBox="0 0 28 28" width="26" height="26" fill="none" aria-hidden="true"><circle cx="14" cy="12" r="8" stroke="#00A8E1" stroke-width="2.2"/><polygon points="12,9 18,12 12,15" fill="#00A8E1"/><path d="M7 22c4.5 2.5 9.5 2.5 14 0" stroke="#00A8E1" stroke-width="2" stroke-linecap="round"/></svg>`;
    case 'kodi':
      return `<svg viewBox="0 0 28 28" width="26" height="26" fill="none" aria-hidden="true"><rect x="4" y="4" width="20" height="20" rx="5" transform="rotate(45 14 14)" fill="#17B2E7" fill-opacity="0.22" stroke="#17B2E7" stroke-width="2"/><polygon points="12,10 18,14 12,18" fill="#17B2E7"/></svg>`;
    case 'browser':
      return `<svg viewBox="0 0 28 28" width="26" height="26" fill="none" stroke="#78AFFF" stroke-width="2" aria-hidden="true"><circle cx="14" cy="14" r="9.5"/><ellipse cx="14" cy="14" rx="4.5" ry="9.5"/><path d="M4.8 14h18.4"/></svg>`;
    case 'settings':
      return `<svg viewBox="0 0 28 28" width="26" height="26" fill="none" stroke="rgba(255,255,255,0.88)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="14" cy="14" r="3.5"/><path d="M14 4.5v2.2M14 21.3v2.2M4.5 14h2.2M21.3 14h2.2M7.3 7.3l1.6 1.6M19.1 19.1l1.6 1.6M20.7 7.3l-1.6 1.6M8.9 19.1l-1.6 1.6"/></svg>`;
    default:
      return `<svg viewBox="0 0 28 28" width="26" height="26" fill="none" stroke="#78AFFF" stroke-width="2" aria-hidden="true"><rect x="5" y="5" width="18" height="18" rx="4"/></svg>`;
  }
}
