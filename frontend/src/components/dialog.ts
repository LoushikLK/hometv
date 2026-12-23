// HomeTV Liquid Glass Dialog & Overlay Manager (TypeScript)
import { nav } from '../services/navigation';

export interface DialogAction {
  label: string;
  primary?: boolean;
  closeOnClick?: boolean;
  onClick?: () => void;
}

export interface DialogOptions {
  title: string;
  subtitle?: string;
  bodyEl?: string | HTMLElement | null;
  actions?: DialogAction[];
  wide?: boolean;
  initialFocusSelector?: string | null;
  onClose?: (() => void) | null;
}

const layer = (): HTMLElement | null => document.getElementById('dialog-layer');
let activeCloseHandler: (() => void) | null = null;

export function isDialogOpen(): boolean {
  const el = layer();
  return Boolean(el && el.classList.contains('open'));
}

export function closeDialog(): void {
  const el = layer();
  if (!el || !el.classList.contains('open')) return;
  el.classList.remove('open');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '';
  nav.popScope();
  if (typeof activeCloseHandler === 'function') {
    const fn = activeCloseHandler;
    activeCloseHandler = null;
    fn();
  }
}

export function openDialog({
  title,
  subtitle = '',
  bodyEl = null,
  actions = [],
  wide = false,
  initialFocusSelector = null,
  onClose = null,
}: DialogOptions): void {
  const el = layer();
  if (!el) return;

  if (el.classList.contains('open')) {
    el.innerHTML = '';
    nav.popScope();
  }

  activeCloseHandler = onClose;

  const panel = document.createElement('div');
  panel.className = `dialog-panel glass-surface-strong ${wide ? 'wide' : ''}`;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');

  const header = document.createElement('div');
  header.className = 'dialog-header';
  const titleWrap = document.createElement('div');
  const h2 = document.createElement('h2');
  h2.className = 'dialog-title';
  h2.textContent = title;
  titleWrap.appendChild(h2);
  if (subtitle) {
    const sub = document.createElement('p');
    sub.className = 'dialog-subtitle';
    sub.textContent = subtitle;
    titleWrap.appendChild(sub);
  }
  header.appendChild(titleWrap);
  panel.appendChild(header);

  if (bodyEl) {
    const body = document.createElement('div');
    body.className = 'dialog-body';
    if (typeof bodyEl === 'string') {
      body.textContent = bodyEl;
    } else {
      body.appendChild(bodyEl);
    }
    panel.appendChild(body);
  }

  if (actions.length > 0) {
    const actionBar = document.createElement('div');
    actionBar.className = 'dialog-actions';
    actionBar.setAttribute('data-focus-group', 'dialog-actions');
    actionBar.setAttribute('data-focus-axis', 'horizontal');

    for (const act of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = act.primary ? 'btn-primary' : 'btn-secondary glass-pill';
      btn.setAttribute('data-focusable', 'true');
      btn.textContent = act.label;
      btn.addEventListener('click', () => {
        act.onClick?.();
        if (act.closeOnClick !== false) closeDialog();
      });
      actionBar.appendChild(btn);
    }
    panel.appendChild(actionBar);
  }

  el.innerHTML = '';
  el.appendChild(panel);
  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');

  el.onclick = (e: MouseEvent) => {
    if (e.target === el) closeDialog();
  };

  nav.pushScope(panel, initialFocusSelector);
}

export function showLaunchingDialog(appName: string, detail = 'Preparing full-screen experience...'): void {
  const wrap = document.createElement('div');
  wrap.style.display = 'flex';
  wrap.style.alignItems = 'center';
  wrap.style.gap = '18px';
  wrap.innerHTML = `<div class="launch-spinner" aria-hidden="true"></div><div><p style="color:var(--text-primary);font-weight:600;">Launching ${escapeHtml(appName)}</p><p style="color:var(--text-secondary);font-size:var(--fs-label);margin-top:4px;">${escapeHtml(detail)}</p></div>`;

  openDialog({
    title: 'Starting Application',
    bodyEl: wrap,
    actions: [{ label: 'Hide Overlay', primary: false }],
  });
}

export function showErrorDialog(title: string, message: string, hint = ''): void {
  const wrap = document.createElement('div');
  const p = document.createElement('p');
  p.textContent = message;
  wrap.appendChild(p);
  if (hint) {
    const h = document.createElement('p');
    h.style.fontSize = 'var(--fs-label)';
    h.style.color = 'var(--text-muted)';
    h.textContent = hint;
    wrap.appendChild(h);
  }
  openDialog({
    title,
    bodyEl: wrap,
    actions: [{ label: 'OK', primary: true }],
  });
}

export function showConfirmDialog({
  title,
  subtitle = '',
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
}: {
  title: string;
  subtitle?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
}): void {
  openDialog({
    title,
    subtitle,
    bodyEl: message,
    actions: [
      { label: cancelLabel, primary: false },
      { label: confirmLabel, primary: true, onClick: onConfirm },
    ],
  });
}

export interface MediaDetailOptions {
  title: string;
  category?: string;
  year?: string;
  duration?: string;
  quality?: string;
  rating?: string;
  genres?: string[];
  description: string;
  backdropSrc: string;
  note?: string;
  primaryLabel?: string;
  onPrimary?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

export function openMediaDetailDialog(opts: MediaDetailOptions): void {
  const el = layer();
  if (!el) return;

  if (el.classList.contains('open')) {
    el.innerHTML = '';
    nav.popScope();
  }

  activeCloseHandler = null;

  const panel = document.createElement('div');
  panel.className = 'dialog-panel dialog-detail glass-surface-strong wide';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');

  const metaPills: string[] = [];
  if (opts.category) metaPills.push(`<span class="hero-category">${escapeHtml(opts.category)}</span>`);
  if (opts.quality) metaPills.push(`<span class="hero-pill-meta">${escapeHtml(opts.quality)}</span>`);
  if (opts.rating) metaPills.push(`<span class="hero-pill-meta hero-pill-rating">★ ${escapeHtml(opts.rating)}</span>`);
  const trail: string[] = [];
  if (opts.year) trail.push(opts.year);
  if (opts.duration) trail.push(opts.duration);
  if (trail.length > 0) metaPills.push(`<span class="hero-meta">${escapeHtml(trail.join(' • '))}</span>`);

  const genresHtml = (opts.genres && opts.genres.length > 0)
    ? `<div class="hero-genre-row">${opts.genres.map((g) => `<span class="hero-genre-chip">${escapeHtml(g)}</span>`).join('')}</div>`
    : '';

  panel.innerHTML = `
    <div class="detail-banner">
      <img class="detail-banner-img" src="${opts.backdropSrc}" alt="" decoding="async" />
      <div class="detail-banner-scrim" aria-hidden="true"></div>
      <div class="detail-banner-content">
        <div class="hero-badge-row">${metaPills.join('')}</div>
        <h2 class="detail-title">${escapeHtml(opts.title)}</h2>
      </div>
    </div>
    <div class="detail-body">
      <p class="detail-description">${escapeHtml(opts.description)}</p>
      ${genresHtml}
      ${opts.note ? `<p class="detail-note">${escapeHtml(opts.note)}</p>` : ''}
      <div class="dialog-actions" data-focus-group="dialog-actions" data-focus-axis="horizontal">
        ${opts.onPrimary ? `
          <button type="button" class="btn-primary" data-detail-action="primary" data-focusable="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg>
            <span>${escapeHtml(opts.primaryLabel || 'Watch Now')}</span>
          </button>
        ` : ''}
        ${opts.onSecondary ? `
          <button type="button" class="btn-secondary glass-pill" data-detail-action="secondary" data-focusable="true">
            <span>${escapeHtml(opts.secondaryLabel || 'Open App')}</span>
          </button>
        ` : ''}
        <button type="button" class="btn-secondary glass-pill" data-detail-action="close" data-focusable="true">
          <span>Close</span>
        </button>
      </div>
    </div>
  `;

  panel.querySelector('[data-detail-action="primary"]')?.addEventListener('click', () => {
    const fn = opts.onPrimary;
    closeDialog();
    fn?.();
  });
  panel.querySelector('[data-detail-action="secondary"]')?.addEventListener('click', () => {
    const fn = opts.onSecondary;
    closeDialog();
    fn?.();
  });
  panel.querySelector('[data-detail-action="close"]')?.addEventListener('click', () => closeDialog());

  el.innerHTML = '';
  el.appendChild(panel);
  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');
  el.onclick = (e: MouseEvent) => {
    if (e.target === el) closeDialog();
  };

  nav.pushScope(panel, opts.onPrimary ? '[data-detail-action="primary"]' : '[data-detail-action="close"]');
}

function escapeHtml(str: string): string {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m] ?? m));
}
