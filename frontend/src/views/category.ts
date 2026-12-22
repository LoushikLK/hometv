// HomeTV Category Views (Movies, Shows, Apps, Library) — TypeScript
import { createAppLauncherRow } from '../components/rows';
import { getAppIconSVG } from '../services/artwork';
import type { AppEntry, RouteId } from '../types';

export function renderCategoryView(
  container: HTMLElement,
  {
    route,
    apps,
    onLaunchApp,
  }: {
    route: RouteId;
    apps: AppEntry[];
    onLaunchApp: (app: AppEntry) => void;
  }
): void {
  const wrap = document.createElement('div');
  wrap.className = 'home-stack view-transition-enter';

  if (route === 'apps') {
    wrap.appendChild(createAppLauncherRow({
      groupId: 'cat-apps-all',
      title: 'All Applications',
      subtitle: 'Allowlisted native and OTT web apps',
      apps,
      onLaunchApp,
    }));

    const gridHeader = document.createElement('div');
    gridHeader.className = 'row-header';
    gridHeader.innerHTML = `<h2 class="row-title">Installed &amp; Configured</h2><span class="row-subtitle">${apps.length} entries</span>`;
    wrap.appendChild(gridHeader);

    const grid = document.createElement('div');
    grid.className = 'category-grid';
    grid.setAttribute('data-focus-group', 'cat-apps-grid');
    grid.setAttribute('data-focus-axis', 'horizontal');

    for (const app of apps) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'app-card glass-card';
      card.style.width = '100%';
      card.setAttribute('data-focusable', 'true');
      card.innerHTML = `
        <div class="app-card-top">
          <div class="app-icon-wrap">${getAppIconSVG(app.id)}</div>
          <span class="app-status-pill ${app.installed ? '' : 'missing'}">${app.installed ? 'Ready' : 'Not Installed'}</span>
        </div>
        <div>
          <div class="app-card-title">${app.name}</div>
          <div class="app-card-sub">${app.description || ''}</div>
        </div>
      `;
      card.addEventListener('click', () => onLaunchApp(app));
      grid.appendChild(card);
    }
    wrap.appendChild(grid);
  } else {
    const titles: Record<string, { heading: string; body: string }> = {
      movies: { heading: 'Movies', body: 'Local movies are managed and played by Kodi. Streaming movies are available via Netflix, Prime Video, and YouTube.' },
      shows: { heading: 'TV Shows', body: 'Local series and episodes are managed by Kodi. Streaming shows are available via your configured OTT services.' },
      library: { heading: 'My Library', body: 'Your local media library is handled by Kodi so HomeTV stays fast and lightweight on 4 GB RAM.' },
    };
    const info = titles[route] || titles.library;
    const kodi = apps.find((a) => a.id === 'kodi');

    const card = document.createElement('div');
    card.className = 'empty-row-card glass-surface';
    card.setAttribute('data-focus-group', 'cat-empty-action');
    card.setAttribute('data-focus-axis', 'horizontal');
    card.innerHTML = `
      <div class="empty-row-text">
        <h3>${info.heading}</h3>
        <p>${info.body}</p>
      </div>
      <div style="display:flex;gap:12px;flex-shrink:0;">
        ${kodi ? `<button type="button" class="btn-primary" data-focusable="true" data-cat-kodi="1">Launch Kodi</button>` : ''}
      </div>
    `;
    const kodiBtn = card.querySelector<HTMLButtonElement>('[data-cat-kodi]');
    if (kodiBtn && kodi) {
      kodiBtn.addEventListener('click', () => onLaunchApp(kodi));
    }
    wrap.appendChild(card);

    const ottApps = apps.filter((a) => a.kind === 'chromium');
    if (ottApps.length > 0) {
      wrap.appendChild(createAppLauncherRow({
        groupId: 'cat-ott-row',
        title: 'Streaming Services',
        subtitle: 'Open in full-screen Chromium',
        apps: ottApps,
        onLaunchApp,
      }));
    }
  }

  container.innerHTML = '';
  container.appendChild(wrap);
}
