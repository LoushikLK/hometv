// HomeTV OS Applications Center — Predefined & Custom Chromium Web Apps
import { getAppIconSVG, getAppVisualMeta } from '../services/artwork';
import { closeDialog, openDialog } from '../components/dialog';
import { showToast } from '../components/toast';
import type { AppEntry, RouteId } from '../types';

const CUSTOM_APPS_KEY = 'hometv_custom_web_apps';

export interface CustomWebApp extends AppEntry {
  logoUrl?: string;
  isCustom: true;
}

export function loadCustomApps(): CustomWebApp[] {
  try {
    const raw = localStorage.getItem(CUSTOM_APPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCustomApps(list: CustomWebApp[]): void {
  try {
    localStorage.setItem(CUSTOM_APPS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function renderCategoryView(
  container: HTMLElement,
  {
    apps,
    onLaunchApp,
  }: {
    route: RouteId;
    apps: AppEntry[];
    onLaunchApp: (app: AppEntry) => void;
  }
): void {
  const customApps = loadCustomApps();
  const hasChromium = apps.some((a) => a.kind === 'chromium' && a.installed);

  const webApps = apps.filter((a) => a.kind === 'chromium');
  const otherApps = apps.filter((a) => a.kind !== 'chromium');

  const wrap = document.createElement('div');
  wrap.className = 'home-stack view-transition-enter';

  // Toolbar with Add Web App button
  const toolbar = document.createElement('div');
  toolbar.className = 'library-toolbar';
  toolbar.innerHTML = `
    <div>
      <h2 class="row-title">Applications</h2>
      <span class="row-subtitle">Predefined &amp; custom Chromium web apps launch full-screen in kiosk mode</span>
    </div>
    <div data-focus-group="apps-toolbar-actions" data-focus-axis="horizontal">
      <button type="button" class="btn-primary" data-add-webapp="1" data-focusable="true">+ Add Web App</button>
    </div>
  `;
  wrap.appendChild(toolbar);

  // Predefined Apps
  const webHeader = document.createElement('div');
  webHeader.className = 'row-header';
  webHeader.innerHTML = `<h3 class="row-title" style="font-size:var(--fs-title)">Apps</h3>`;
  wrap.appendChild(webHeader);

  const webGrid = document.createElement('div');
  webGrid.className = 'category-grid';
  webGrid.setAttribute('data-focus-group', 'apps-predefined-grid');
  webGrid.setAttribute('data-focus-axis', 'horizontal');

  for (const app of webApps) {
    webGrid.appendChild(buildAppCard(app, () => onLaunchApp(app)));
  }
  wrap.appendChild(webGrid);

  // Custom Web Apps (when added)
  if (customApps.length > 0) {
    const customHeader = document.createElement('div');
    customHeader.className = 'row-header';
    customHeader.innerHTML = `<h3 class="row-title" style="font-size:var(--fs-title)">My Custom Web Apps</h3><span class="row-subtitle">${customApps.length} saved • Select to launch</span>`;
    wrap.appendChild(customHeader);

    const customGrid = document.createElement('div');
    customGrid.className = 'category-grid';
    customGrid.setAttribute('data-focus-group', 'apps-custom-grid');
    customGrid.setAttribute('data-focus-axis', 'horizontal');

    for (const cApp of customApps) {
      const merged: AppEntry = { ...cApp, installed: hasChromium || cApp.installed };
      const card = buildAppCard(merged, () => onLaunchApp(merged), cApp.logoUrl);
      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        openCustomAppOptions(cApp, () => renderCategoryView(container, { route: 'apps', apps, onLaunchApp }));
      });
      customGrid.appendChild(card);
    }
    wrap.appendChild(customGrid);
  }

  // System & Local Media Apps
  if (otherApps.length > 0) {
    const sysHeader = document.createElement('div');
    sysHeader.className = 'row-header';
    sysHeader.innerHTML = `<h3 class="row-title" style="font-size:var(--fs-title)">System &amp; Local Media</h3><span class="row-subtitle">${otherApps.length} installed entries</span>`;
    wrap.appendChild(sysHeader);

    const sysGrid = document.createElement('div');
    sysGrid.className = 'category-grid';
    sysGrid.setAttribute('data-focus-group', 'apps-system-grid');
    sysGrid.setAttribute('data-focus-axis', 'horizontal');

    for (const app of otherApps) {
      sysGrid.appendChild(buildAppCard(app, () => onLaunchApp(app)));
    }
    wrap.appendChild(sysGrid);
  }

  container.innerHTML = '';
  container.appendChild(wrap);

  wrap.querySelector<HTMLButtonElement>('[data-add-webapp]')?.addEventListener('click', () => {
    openAddWebAppDialog(hasChromium, () => {
      renderCategoryView(container, { route: 'apps', apps, onLaunchApp });
    });
  });
}

function buildAppCard(app: AppEntry, onClick: () => void, logoUrl?: string): HTMLElement {
  const visual = getAppVisualMeta(app.id);
  const tile = document.createElement('div');
  tile.className = 'app-tile app-tile-grid';

  const card = document.createElement('button');
  card.type = 'button';
  card.className = `app-card ${app.installed ? '' : 'is-missing'}`;
  card.style.setProperty('--tile-accent', visual.accent);
  card.style.setProperty('--focus-glow', visual.glow);
  card.style.setProperty('--focus-ring', visual.ring);
  card.style.setProperty('--tile-bg', visual.tileBg);
  card.setAttribute('data-focusable', 'true');
  card.setAttribute('aria-label', app.name);

  const safeInitials = app.name.trim().slice(0, 2).toUpperCase() || 'AP';
  const iconHtml = logoUrl && isValidHttpUrl(logoUrl)
    ? `<img class="app-custom-logo" src="${escapeHtml(logoUrl)}" alt="" loading="lazy" />`
    : (['youtube', 'netflix', 'primevideo', 'kodi', 'browser', 'settings'].includes(app.id)
      ? getAppIconSVG(app.id)
      : `<span class="app-custom-initials">${escapeHtml(safeInitials)}</span>`);

  const pill = !app.installed
    ? '<span class="app-status-pill missing">Missing</span>'
    : '';

  card.innerHTML = `
    <div class="app-card-sheen" aria-hidden="true"></div>
    ${pill}
    <div class="app-logo">${iconHtml}</div>
  `;

  const label = document.createElement('div');
  label.className = 'app-tile-label';
  label.textContent = app.name;

  card.addEventListener('click', onClick);
  card.addEventListener('focus', () => tile.classList.add('is-focused'));
  card.addEventListener('blur', () => tile.classList.remove('is-focused'));

  tile.appendChild(card);
  tile.appendChild(label);
  return tile;
}

function openAddWebAppDialog(hasChromium: boolean, onSaved: () => void): void {
  const form = document.createElement('div');
  form.className = 'app-form';
  form.innerHTML = `
    <label class="app-form-field">
      <span class="app-form-label">App Name</span>
      <input id="new-app-name" class="app-form-input" type="text" placeholder="e.g. Spotify, Twitch, Disney+" maxlength="32" data-focusable="true" data-focus-subtle="true" />
    </label>
    <label class="app-form-field">
      <span class="app-form-label">Web URL (https://)</span>
      <input id="new-app-url" class="app-form-input" type="url" placeholder="https://open.spotify.com" data-focusable="true" data-focus-subtle="true" />
    </label>
    <label class="app-form-field">
      <span class="app-form-label">Logo URL (optional)</span>
      <input id="new-app-logo" class="app-form-input" type="url" placeholder="https://example.com/logo.png" data-focusable="true" data-focus-subtle="true" />
    </label>
  `;

  openDialog({
    title: 'Add Chromium Web App',
    subtitle: 'Opens in isolated full-screen Chromium kiosk mode',
    bodyEl: form,
    actions: [
      { label: 'Cancel', primary: false },
      {
        label: 'Save App',
        primary: true,
        closeOnClick: false,
        onClick: () => {
          const nameInput = form.querySelector<HTMLInputElement>('#new-app-name');
          const urlInput = form.querySelector<HTMLInputElement>('#new-app-url');
          const logoInput = form.querySelector<HTMLInputElement>('#new-app-logo');
          const name = (nameInput?.value || '').trim();
          const url = (urlInput?.value || '').trim();
          const logoUrl = (logoInput?.value || '').trim();

          if (!name) {
            showToast('Please enter an app name', { type: 'error' });
            return;
          }
          if (!isValidHttpUrl(url)) {
            showToast('Please enter a valid http:// or https:// URL', { type: 'error' });
            return;
          }

          const list = loadCustomApps();
          const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20) || 'app';
          list.push({
            id: `custom-${slug}-${Date.now()}`,
            name,
            category: 'streaming',
            kind: 'chromium',
            url,
            profileName: slug,
            description: url.replace(/^https?:\/\//, ''),
            installed: hasChromium,
            logoUrl: logoUrl && isValidHttpUrl(logoUrl) ? logoUrl : undefined,
            isCustom: true,
          });
          saveCustomApps(list);
          showToast(`${name} added to Applications`, { type: 'success' });
          closeDialog();
          onSaved();
        },
      },
    ],
  });
}

function openCustomAppOptions(app: CustomWebApp, onChanged: () => void): void {
  openDialog({
    title: app.name,
    subtitle: app.url || 'Custom Chromium Web App',
    bodyEl: 'Remove this custom web app shortcut from Applications?',
    actions: [
      { label: 'Cancel', primary: false },
      {
        label: 'Remove',
        primary: true,
        onClick: () => {
          const next = loadCustomApps().filter((a) => a.id !== app.id);
          saveCustomApps(next);
          showToast(`Removed ${app.name}`);
          onChanged();
        },
      },
    ],
  });
}

function escapeHtml(str: string): string {
  return String(str || '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m] ?? m));
}
