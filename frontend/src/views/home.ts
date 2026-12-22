// HomeTV Main Home Screen View (TypeScript)
import { createHeroSection, type FeaturedItem } from '../components/hero';
import { createAppLauncherRow, createContinueWatchingRow, createMediaRow, type MediaItem } from '../components/rows';
import { openDialog } from '../components/dialog';
import type { AppEntry, HomeTVSettings } from '../types';

const PLACEHOLDER_FEATURED: FeaturedItem = {
  id: 'featured-kodi',
  title: 'Your Entertainment, Unified',
  category: 'HomeTV • Local & Streaming',
  meta: 'Placeholder Showcase • 1080p Ready',
  description: 'Launch Kodi for your local movie and TV library, or open YouTube, Netflix, and Prime Video in full-screen Chromium using only your remote.',
  primaryLabel: 'Open Kodi',
  accent: '#78AFFF',
  secondary: '#17233D',
  targetAppId: 'kodi',
};

const PLACEHOLDER_MOVIES: MediaItem[] = [
  { id: 'mov-1', title: 'Local Cinema Collection', meta: 'Placeholder • Open in Kodi', accent: '#78AFFF', secondary: '#1B2540', targetAppId: 'kodi' },
  { id: 'mov-2', title: 'Sci-Fi & Space Shorts', meta: 'Placeholder • Open in Kodi', accent: '#5CE0A0', secondary: '#14292B', targetAppId: 'kodi' },
  { id: 'mov-3', title: 'Documentary Archive', meta: 'Placeholder • Open in Kodi', accent: '#F7C96E', secondary: '#2B2318', targetAppId: 'kodi' },
  { id: 'mov-4', title: 'Classic Film Library', meta: 'Placeholder • Open in Kodi', accent: '#9B8CFF', secondary: '#201B38', targetAppId: 'kodi' },
];

const PLACEHOLDER_RECENT: MediaItem[] = [
  { id: 'rec-1', title: 'Kodi Media Library', meta: 'Local Storage • Ready', accent: '#17B2E7', secondary: '#112636', targetAppId: 'kodi' },
  { id: 'rec-2', title: 'YouTube TV', meta: 'Streaming • Chromium', accent: '#FF6B6B', secondary: '#2E1418', targetAppId: 'youtube' },
  { id: 'rec-3', title: 'Netflix', meta: 'Streaming • Chromium', accent: '#E50914', secondary: '#281014', targetAppId: 'netflix' },
  { id: 'rec-4', title: 'Prime Video', meta: 'Streaming • Chromium', accent: '#00A8E1', secondary: '#0F2233', targetAppId: 'primevideo' },
];

export function renderHomeView(
  container: HTMLElement,
  {
    apps,
    settings,
    onLaunchApp,
  }: {
    apps: AppEntry[];
    settings: HomeTVSettings;
    onLaunchApp: (app: AppEntry) => void;
  }
): void {
  const stack = document.createElement('div');
  stack.className = 'home-stack view-transition-enter';

  stack.appendChild(createHeroSection({
    featured: PLACEHOLDER_FEATURED,
    onWatchNow: (item) => {
      const target = apps.find((a) => a.id === item.targetAppId) || apps[0];
      if (target) onLaunchApp(target);
    },
    onMoreInfo: (item) => {
      openDialog({
        title: item.title,
        subtitle: item.category,
        bodyEl: `${item.description}\n\nNote: HomeTV uses placeholder artwork here and does not scrape external streaming catalogs.`,
        actions: [
          {
            label: 'Launch Kodi',
            primary: true,
            onClick: () => {
              const kodi = apps.find((a) => a.id === 'kodi');
              if (kodi) onLaunchApp(kodi);
            },
          },
          { label: 'Close', primary: false },
        ],
      });
    },
  }));

  stack.appendChild(createAppLauncherRow({
    groupId: 'home-apps',
    title: 'Apps',
    subtitle: 'Press OK to launch full-screen',
    apps,
    onLaunchApp,
  }));

  stack.appendChild(createContinueWatchingRow({
    items: [],
    onResume: (item) => {
      const target = apps.find((a) => a.id === (item.targetAppId || 'kodi'));
      if (target) onLaunchApp(target);
    },
    onOpenKodi: () => {
      const kodi = apps.find((a) => a.id === 'kodi');
      if (kodi) onLaunchApp(kodi);
    },
  }));

  if (settings?.personalization?.showPlaceholderRows !== false) {
    stack.appendChild(createMediaRow({
      groupId: 'home-recommended',
      title: 'Recommended Movies',
      subtitle: 'Placeholder slots • Local media opens in Kodi',
      items: PLACEHOLDER_MOVIES,
      onSelectItem: (item) => handlePlaceholderSelect(item, apps, onLaunchApp),
    }));

    stack.appendChild(createMediaRow({
      groupId: 'home-recent',
      title: 'Recently Added & Quick Access',
      subtitle: 'Placeholder & configured services',
      items: PLACEHOLDER_RECENT,
      onSelectItem: (item) => handlePlaceholderSelect(item, apps, onLaunchApp),
    }));
  }

  container.innerHTML = '';
  container.appendChild(stack);
}

function handlePlaceholderSelect(
  item: MediaItem,
  apps: AppEntry[],
  onLaunchApp: (app: AppEntry) => void
): void {
  const target = apps.find((a) => a.id === item.targetAppId);
  openDialog({
    title: item.title,
    subtitle: item.meta || '',
    bodyEl: 'This is a placeholder library slot. HomeTV delegates local media playback to Kodi and OTT streaming to Chromium.',
    actions: [
      ...(target ? [{
        label: `Open ${target.name}`,
        primary: true,
        onClick: () => onLaunchApp(target),
      }] : []),
      { label: 'Close', primary: false },
    ],
  });
}
