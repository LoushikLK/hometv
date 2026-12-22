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

function escapeHtml(str: string): string {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m] ?? m));
}
