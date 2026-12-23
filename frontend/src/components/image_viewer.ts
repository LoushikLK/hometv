// HomeTV OS Fullscreen Image Viewer & Slideshow (Remote-First)
import { Backend } from '../services/backend';
import { nav } from '../services/navigation';
import { formatFileSize } from './file_actions';
import { showToast } from './toast';
import type { FileEntry } from '../types';

let viewerActive = false;
let slideTimer: number | null = null;
let hudTimer: number | null = null;

const layer = (): HTMLElement | null => document.getElementById('player-layer');

export function isImageViewerOpen(): boolean {
  return viewerActive;
}

export function closeImageViewer(): void {
  const el = layer();
  if (!el || !viewerActive) return;
  viewerActive = false;
  if (slideTimer !== null) {
    window.clearInterval(slideTimer);
    slideTimer = null;
  }
  if (hudTimer !== null) {
    window.clearTimeout(hudTimer);
    hudTimer = null;
  }
  el.classList.remove('open');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '';
  nav.popScope();
}

export function openImageViewer(items: FileEntry[], startIndex = 0, slideshowSeconds = 6, startSlideshow = false): void {
  const el = layer();
  if (!el || items.length === 0) return;
  if (viewerActive) closeImageViewer();

  viewerActive = true;
  let index = Math.max(0, Math.min(items.length - 1, startIndex));
  let zoomed = false;
  let rotation = 0;
  let playing = startSlideshow;

  el.innerHTML = `
    <div class="image-viewer-stage" tabindex="-1">
      <img class="image-viewer-img" id="iv-img" alt="" />
      <div class="image-viewer-hud" id="iv-hud">
        <div class="image-viewer-top">
          <div>
            <h2 class="player-title" id="iv-title"></h2>
            <p class="player-subtitle" id="iv-meta"></p>
          </div>
          <button type="button" class="btn-secondary glass-pill" id="iv-close" data-focusable="true">Back</button>
        </div>
        <div class="image-viewer-bottom">
          <div class="image-viewer-controls" data-focus-group="iv-controls" data-focus-axis="horizontal">
            <button type="button" class="player-ctrl-pill" id="iv-prev" data-focusable="true">← Prev</button>
            <button type="button" class="player-ctrl-pill" id="iv-slide" data-focusable="true">${playing ? 'Pause Slideshow' : 'Slideshow'}</button>
            <button type="button" class="player-ctrl-pill" id="iv-next" data-focusable="true">Next →</button>
            <button type="button" class="player-ctrl-pill" id="iv-zoom" data-focusable="true">Zoom</button>
            <button type="button" class="player-ctrl-pill" id="iv-rotate" data-focusable="true">Rotate</button>
          </div>
          <span class="player-time" id="iv-counter"></span>
        </div>
      </div>
    </div>
  `;

  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');

  const imgEl = el.querySelector<HTMLImageElement>('#iv-img')!;
  const titleEl = el.querySelector<HTMLElement>('#iv-title')!;
  const metaEl = el.querySelector<HTMLElement>('#iv-meta')!;
  const counterEl = el.querySelector<HTMLElement>('#iv-counter')!;
  const hudEl = el.querySelector<HTMLElement>('#iv-hud')!;
  const slideBtn = el.querySelector<HTMLButtonElement>('#iv-slide')!;

  const applyTransform = () => {
    imgEl.style.transform = `scale(${zoomed ? 1.65 : 1}) rotate(${rotation}deg)`;
  };

  const showHud = () => {
    hudEl.classList.remove('is-hidden');
    if (hudTimer !== null) window.clearTimeout(hudTimer);
    if (playing) {
      hudTimer = window.setTimeout(() => hudEl.classList.add('is-hidden'), 3500);
    }
  };

  const renderCurrent = async () => {
    const item = items[index];
    titleEl.textContent = item.name;
    metaEl.textContent = `${formatFileSize(item.size)} • ${item.ext.toUpperCase().replace('.', '') || 'IMAGE'}`;
    counterEl.textContent = `${index + 1} / ${items.length}`;
    rotation = 0;
    zoomed = false;
    applyTransform();
    const url = (await Backend.getImageViewURL(item.path)) || (await Backend.getMediaURL(item.path));
    if (!viewerActive) return;
    imgEl.src = url;
    showHud();
  };

  const step = (delta: number) => {
    index = (index + delta + items.length) % items.length;
    void renderCurrent();
  };

  const syncSlideshow = () => {
    if (slideTimer !== null) {
      window.clearInterval(slideTimer);
      slideTimer = null;
    }
    slideBtn.textContent = playing ? 'Pause Slideshow' : 'Slideshow';
    if (playing && items.length > 1) {
      slideTimer = window.setInterval(() => step(1), Math.max(2, slideshowSeconds) * 1000);
    }
    showHud();
  };

  el.querySelector('#iv-close')?.addEventListener('click', closeImageViewer);
  el.querySelector('#iv-prev')?.addEventListener('click', () => step(-1));
  el.querySelector('#iv-next')?.addEventListener('click', () => step(1));
  el.querySelector('#iv-slide')?.addEventListener('click', () => {
    playing = !playing;
    syncSlideshow();
    showToast(playing ? `Slideshow started (${slideshowSeconds}s)` : 'Slideshow paused');
  });
  el.querySelector('#iv-zoom')?.addEventListener('click', () => {
    zoomed = !zoomed;
    applyTransform();
    showHud();
  });
  el.querySelector('#iv-rotate')?.addEventListener('click', () => {
    rotation = (rotation + 90) % 360;
    applyTransform();
    showHud();
  });

  el.addEventListener('pointermove', showHud);
  el.addEventListener('keydown', showHud);

  void renderCurrent();
  if (playing) syncSlideshow();
  nav.pushScope(el, '#iv-next');
}
