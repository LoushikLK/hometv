// HomeTV Centralized Remote & Keyboard Navigation Manager (TypeScript)

export type NavAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'select'
  | 'back'
  | 'home'
  | 'contextMenu'
  | 'selectToggle'
  | 'playPause'
  | 'nextTrack'
  | 'prevTrack'
  | 'rewind'
  | 'fastForward'
  | 'volumeUp'
  | 'volumeDown'
  | 'volumeMute';

export const DEFAULT_KEYMAP: Record<NavAction, string[]> = {
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  select: ['Enter', 'NumpadEnter', 'Select'],
  back: ['Escape', 'Backspace', 'BrowserBack', 'GoBack'],
  home: ['Home', 'BrowserHome'],
  contextMenu: ['ContextMenu', 'm', 'M', 'F2', 'Info'],
  selectToggle: [' '],
  playPause: ['MediaPlayPause', 'MediaPlay', 'MediaPause'],
  nextTrack: ['MediaNextTrack'],
  prevTrack: ['MediaPreviousTrack'],
  rewind: ['MediaRewind'],
  fastForward: ['MediaFastForward'],
  volumeUp: ['AudioVolumeUp', 'VolumeUp'],
  volumeDown: ['AudioVolumeDown', 'VolumeDown'],
  volumeMute: ['AudioVolumeMute', 'VolumeMute'],
};

export interface RawKeyInfo {
  key: string;
  code: string;
  keyCode: number;
}

export interface NavigationHandlers {
  onBack?: (() => void) | null;
  onHome?: (() => void) | null;
  onContextMenu?: (() => void) | null;
  onSelectToggle?: (() => void) | null;
  onMediaKey?: ((action: NavAction) => void) | null;
  onVolumeKey?: ((action: NavAction) => void) | null;
  onRawKey?: ((info: RawKeyInfo) => void) | null;
}

interface FocusGroup {
  id: string;
  axis: string;
  el: Element | null;
  items: HTMLElement[];
}

interface FocusScope {
  container: HTMLElement;
  previousElement: HTMLElement | null;
}

class NavigationManager {
  private keymap: Record<NavAction, string[]> = { ...DEFAULT_KEYMAP };
  private currentElement: HTMLElement | null = null;
  private groupMemory = new Map<string, HTMLElement>();
  private scopeStack: FocusScope[] = [];
  private handlers: NavigationHandlers = {};
  private actionInterceptor: ((action: NavAction) => boolean | void) | null = null;
  private _boundKeyDown = this._handleKeyDown.bind(this);
  private _boundWindowFocus = this._handleWindowFocus.bind(this);
  private _initialized = false;

  init(handlers: NavigationHandlers = {}): void {
    this.handlers = { ...this.handlers, ...handlers };
    if (!this._initialized) {
      window.addEventListener('keydown', this._boundKeyDown, { capture: true });
      window.addEventListener('focus', this._boundWindowFocus);
      this._initialized = true;
    }
  }

  destroy(): void {
    window.removeEventListener('keydown', this._boundKeyDown, { capture: true });
    window.removeEventListener('focus', this._boundWindowFocus);
    this._initialized = false;
  }

  setKeymap(customMap?: Record<string, string[]>): void {
    if (!customMap || typeof customMap !== 'object') return;
    this.keymap = { ...DEFAULT_KEYMAP };
    for (const [action, keys] of Object.entries(customMap)) {
      if (action in this.keymap && Array.isArray(keys) && keys.length > 0) {
        this.keymap[action as NavAction] = keys;
      }
    }
  }

  setRawKeyListener(fn: ((info: RawKeyInfo) => void) | null): void {
    this.handlers.onRawKey = fn;
  }

  setActionInterceptor(fn: ((action: NavAction) => boolean | void) | null): void {
    this.actionInterceptor = fn;
  }

  setContextHandlers(fns: {
    onContextMenu?: (() => void) | null;
    onSelectToggle?: (() => void) | null;
  }): void {
    if ('onContextMenu' in fns) this.handlers.onContextMenu = fns.onContextMenu;
    if ('onSelectToggle' in fns) this.handlers.onSelectToggle = fns.onSelectToggle;
  }

  getCurrentElement(): HTMLElement | null {
    return this.currentElement;
  }

  private _activeRoot(): ParentNode {
    if (this.scopeStack.length > 0) {
      return this.scopeStack[this.scopeStack.length - 1].container;
    }
    return document;
  }

  private _getFocusableElements(root: ParentNode = this._activeRoot()): HTMLElement[] {
    const nodes = Array.from(root.querySelectorAll<HTMLElement>('[data-focusable="true"]'));
    return nodes.filter((el) => {
      if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-hidden') === 'true') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  }

  private _getGroups(root: ParentNode = this._activeRoot()): FocusGroup[] {
    const elements = this._getFocusableElements(root);
    const groups: FocusGroup[] = [];
    const byId = new Map<string, FocusGroup>();

    for (const el of elements) {
      const groupEl = el.closest('[data-focus-group]');
      const groupId = groupEl ? (groupEl.getAttribute('data-focus-group') ?? '__default') : '__default';
      const axis = groupEl ? (groupEl.getAttribute('data-focus-axis') || 'horizontal') : 'horizontal';
      let g = byId.get(groupId);
      if (!g) {
        g = { id: groupId, axis, el: groupEl, items: [] };
        byId.set(groupId, g);
        groups.push(g);
      }
      g.items.push(el);
    }
    return groups;
  }

  focusElement(el: HTMLElement | null, { scroll = true }: { scroll?: boolean } = {}): boolean {
    if (!el || !document.contains(el)) return false;

    if (this.currentElement && this.currentElement !== el) {
      this.currentElement.classList.remove('focused', 'focused-subtle', 'pressed');
    }

    this.currentElement = el;
    const subtle = el.hasAttribute('data-focus-subtle');
    el.classList.add(subtle ? 'focused-subtle' : 'focused');
    el.focus({ preventScroll: true });

    const groupEl = el.closest('[data-focus-group]');
    if (groupEl) {
      const gid = groupEl.getAttribute('data-focus-group');
      if (gid) this.groupMemory.set(gid, el);
    }

    if (scroll) {
      const behavior: ScrollBehavior = document.body.classList.contains('low-effects') ? 'auto' : 'smooth';
      const gid = groupEl ? groupEl.getAttribute('data-focus-group') : null;
      const vp = document.getElementById('main-viewport');

      // When moving back up to the hero banner, gently restore the top frame
      if (gid === 'hero-actions' && vp && this.scopeStack.length === 0) {
        vp.scrollTo({ top: 0, behavior });
      } else {
        el.scrollIntoView({
          behavior,
          block: 'nearest',
          inline: groupEl && groupEl.getAttribute('data-focus-axis') === 'horizontal' ? 'center' : 'nearest',
        });
      }
    }
    return true;
  }

  focusFirst(root: ParentNode = this._activeRoot()): boolean {
    const items = this._getFocusableElements(root);
    if (items.length > 0) {
      return this.focusElement(items[0], { scroll: false });
    }
    return false;
  }

  focusSelector(selector: string, root: ParentNode = this._activeRoot()): boolean {
    const el = root.querySelector<HTMLElement>(selector);
    if (el) return this.focusElement(el);
    return this.focusFirst(root);
  }

  restoreFocus(): boolean {
    if (this.currentElement && document.contains(this.currentElement)) {
      return this.focusElement(this.currentElement, { scroll: false });
    }
    return this.focusFirst();
  }

  pushScope(containerEl: HTMLElement, initialSelector: string | null = null): void {
    this.scopeStack.push({
      container: containerEl,
      previousElement: this.currentElement,
    });
    if (initialSelector) {
      this.focusSelector(initialSelector, containerEl);
    } else {
      this.focusFirst(containerEl);
    }
  }

  popScope(): void {
    const popped = this.scopeStack.pop();
    if (popped && popped.previousElement && document.contains(popped.previousElement)) {
      this.focusElement(popped.previousElement, { scroll: false });
    } else {
      this.focusFirst();
    }
  }

  private _matchAction(key: string, code: string): NavAction | null {
    for (const [action, keys] of Object.entries(this.keymap)) {
      if (keys.includes(key) || keys.includes(code)) {
        return action as NavAction;
      }
    }
    return null;
  }

  private _handleWindowFocus(): void {
    setTimeout(() => {
      if (!this.currentElement || !document.contains(this.currentElement)) {
        this.focusFirst();
      } else {
        this.focusElement(this.currentElement, { scroll: false });
      }
    }, 60);
  }

  private _handleKeyDown(e: KeyboardEvent): void {
    if (this.handlers.onRawKey) {
      this.handlers.onRawKey({ key: e.key, code: e.code, keyCode: e.keyCode });
    }

    const action = this._matchAction(e.key, e.code);
    if (!action) return;

    // Never hijack typing keys inside text inputs/textareas
    const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
    const isTypingTarget = tag === 'input' || tag === 'textarea';
    if (isTypingTarget && (action === 'selectToggle' || action === 'contextMenu' || (action === 'back' && e.key === 'Backspace'))) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    if (this.actionInterceptor && this.actionInterceptor(action)) {
      return;
    }

    switch (action) {
      case 'up':
        this._moveVertical(-1);
        break;
      case 'down':
        this._moveVertical(1);
        break;
      case 'left':
        this._moveHorizontal(-1);
        break;
      case 'right':
        this._moveHorizontal(1);
        break;
      case 'select':
        this._activateCurrent();
        break;
      case 'back':
        this.handlers.onBack?.();
        break;
      case 'home':
        this.handlers.onHome?.();
        break;
      case 'contextMenu':
        this.handlers.onContextMenu?.();
        break;
      case 'selectToggle':
        this.handlers.onSelectToggle?.();
        break;
      case 'playPause':
      case 'nextTrack':
      case 'prevTrack':
      case 'rewind':
      case 'fastForward':
        this.handlers.onMediaKey?.(action);
        break;
      case 'volumeUp':
      case 'volumeDown':
      case 'volumeMute':
        this.handlers.onVolumeKey?.(action);
        break;
    }
  }

  private _activateCurrent(): void {
    if (!this.currentElement || !document.contains(this.currentElement)) {
      this.focusFirst();
      return;
    }
    const el = this.currentElement;
    el.classList.add('pressed');
    setTimeout(() => el.classList.remove('pressed'), 140);
    el.click();
  }

  private _findCurrentGroup(groups: FocusGroup[]): { groupIndex: number; itemIndex: number } {
    if (!this.currentElement || !document.contains(this.currentElement)) {
      return { groupIndex: 0, itemIndex: 0 };
    }
    for (let gi = 0; gi < groups.length; gi++) {
      const idx = groups[gi].items.indexOf(this.currentElement);
      if (idx !== -1) {
        return { groupIndex: gi, itemIndex: idx };
      }
    }
    return { groupIndex: 0, itemIndex: 0 };
  }

  private _moveHorizontal(delta: number): void {
    const groups = this._getGroups();
    if (groups.length === 0) return;

    const { groupIndex, itemIndex } = this._findCurrentGroup(groups);
    const group = groups[groupIndex];

    if (group.axis === 'vertical') {
      const targetGroupIndex = groupIndex + delta;
      if (targetGroupIndex >= 0 && targetGroupIndex < groups.length) {
        const targetGroup = groups[targetGroupIndex];
        const remembered = this.groupMemory.get(targetGroup.id);
        const target = remembered && targetGroup.items.includes(remembered)
          ? remembered
          : targetGroup.items[0];
        this.focusElement(target);
      }
      return;
    }

    const nextIdx = itemIndex + delta;
    if (nextIdx >= 0 && nextIdx < group.items.length) {
      this.focusElement(group.items[nextIdx]);
      return;
    }

    // D-pad Left from the first item of a content row focuses the vertical sidebar
    if (delta === -1 && this.scopeStack.length === 0 && group.id !== 'sidebar' && group.id !== 'top-bar') {
      const sidebarGroup = groups.find((g) => g.id === 'sidebar');
      if (sidebarGroup && sidebarGroup.items.length > 0) {
        const activeBtn = sidebarGroup.items.find((el) => el.classList.contains('active'));
        const remembered = this.groupMemory.get('sidebar');
        const target = (activeBtn) || (remembered && sidebarGroup.items.includes(remembered) ? remembered : sidebarGroup.items[0]);
        this.focusElement(target, { scroll: false });
      }
    }
  }

  private _moveVertical(delta: number): void {
    const groups = this._getGroups();
    if (groups.length === 0) return;

    const { groupIndex, itemIndex } = this._findCurrentGroup(groups);
    const currentGroup = groups[groupIndex];

    if (currentGroup.axis === 'vertical') {
      const nextIdx = itemIndex + delta;
      if (nextIdx >= 0 && nextIdx < currentGroup.items.length) {
        this.focusElement(currentGroup.items[nextIdx]);
        return;
      }
    }

    const nextGroupIdx = groupIndex + delta;
    if (nextGroupIdx < 0 || nextGroupIdx >= groups.length) return;

    const nextGroup = groups[nextGroupIdx];
    const remembered = this.groupMemory.get(nextGroup.id);
    if (remembered && nextGroup.items.includes(remembered) && nextGroup.axis !== 'vertical') {
      this.focusElement(remembered);
      return;
    }

    if (this.currentElement) {
      const curRect = this.currentElement.getBoundingClientRect();
      const curCenterX = curRect.left + curRect.width / 2;
      let best = nextGroup.items[0];
      let bestDist = Infinity;
      for (const candidate of nextGroup.items) {
        const r = candidate.getBoundingClientRect();
        const dist = Math.abs((r.left + r.width / 2) - curCenterX);
        if (dist < bestDist) {
          bestDist = dist;
          best = candidate;
        }
      }
      this.focusElement(best);
      return;
    }

    this.focusElement(nextGroup.items[0]);
  }
}

export const nav = new NavigationManager();
