// Liquid Glass Toast Notifications (TypeScript)

export type ToastType = 'info' | 'success' | 'error';

const toastLayer = (): HTMLElement | null => document.getElementById('toast-layer');

export function showToast(
  message: string,
  { type = 'info', duration = 3200 }: { type?: ToastType; duration?: number } = {}
): void {
  const layer = toastLayer();
  if (!layer) return;

  const item = document.createElement('div');
  item.className = `toast-item glass-surface-strong ${type}`;
  item.textContent = message;

  layer.appendChild(item);

  setTimeout(() => {
    item.style.opacity = '0';
    item.style.transform = 'translateY(6px)';
    item.style.transition = 'opacity 180ms ease, transform 180ms ease';
    setTimeout(() => item.remove(), 200);
  }, duration);
}
