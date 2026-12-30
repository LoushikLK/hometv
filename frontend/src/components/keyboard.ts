// HomeTV OS Remote-First On-Screen TV Keyboard Component

const ALPHA_NUM_KEYS: string[] = [
  'A', 'B', 'C', 'D', 'E', 'F',
  'G', 'H', 'I', 'J', 'K', 'L',
  'M', 'N', 'O', 'P', 'Q', 'R',
  'S', 'T', 'U', 'V', 'W', 'X',
  'Y', 'Z', '0', '1', '2', '3',
  '4', '5', '6', '7', '8', '9',
];

export interface OnScreenKeyboardOptions {
  groupId?: string;
  input: HTMLInputElement;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  submitLabel?: string;
}

export function createOnScreenKeyboard({
  groupId = 'tv-keyboard',
  input,
  onChange,
  onSubmit,
  submitLabel = 'Search',
}: OnScreenKeyboardOptions): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'tv-kbd glass-card';
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', 'On-screen keyboard');

  const emitChange = (nextVal: string) => {
    input.value = nextVal;
    onChange(nextVal);
  };

  // Primary 6x6 character grid (A-Z, 0-9)
  const grid = document.createElement('div');
  grid.className = 'tv-kbd-grid';
  grid.setAttribute('data-focus-group', groupId);
  grid.setAttribute('data-focus-axis', 'horizontal');

  for (const ch of ALPHA_NUM_KEYS) {
    const key = document.createElement('button');
    key.type = 'button';
    key.className = 'tv-kbd-key';
    key.setAttribute('data-focusable', 'true');
    key.setAttribute('data-focus-subtle', 'true');
    key.setAttribute('data-key', ch);
    key.textContent = ch;
    key.addEventListener('click', () => {
      emitChange(input.value + ch.toLowerCase());
    });
    grid.appendChild(key);
  }
  wrap.appendChild(grid);

  // Action row (Space, Backspace, Clear, Submit)
  const actions = document.createElement('div');
  actions.className = 'tv-kbd-actions';
  actions.setAttribute('data-focus-group', `${groupId}-actions`);
  actions.setAttribute('data-focus-axis', 'horizontal');

  const spaceBtn = document.createElement('button');
  spaceBtn.type = 'button';
  spaceBtn.className = 'tv-kbd-key tv-kbd-action tv-kbd-space';
  spaceBtn.setAttribute('data-focusable', 'true');
  spaceBtn.setAttribute('data-focus-subtle', 'true');
  spaceBtn.textContent = 'Space';
  spaceBtn.addEventListener('click', () => {
    if (input.value.length > 0 && !input.value.endsWith(' ')) {
      emitChange(`${input.value} `);
    }
  });

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'tv-kbd-key tv-kbd-action';
  backBtn.setAttribute('data-focusable', 'true');
  backBtn.setAttribute('data-focus-subtle', 'true');
  backBtn.setAttribute('aria-label', 'Backspace');
  backBtn.textContent = '⌫';
  backBtn.addEventListener('click', () => {
    if (input.value.length > 0) {
      emitChange(input.value.slice(0, -1));
    }
  });

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'tv-kbd-key tv-kbd-action';
  clearBtn.setAttribute('data-focusable', 'true');
  clearBtn.setAttribute('data-focus-subtle', 'true');
  clearBtn.textContent = 'Clear';
  clearBtn.addEventListener('click', () => {
    emitChange('');
  });

  actions.appendChild(spaceBtn);
  actions.appendChild(backBtn);
  actions.appendChild(clearBtn);

  if (onSubmit) {
    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = 'tv-kbd-key tv-kbd-action tv-kbd-submit';
    submitBtn.setAttribute('data-focusable', 'true');
    submitBtn.setAttribute('data-focus-subtle', 'true');
    submitBtn.textContent = submitLabel;
    submitBtn.addEventListener('click', () => onSubmit(input.value.trim()));
    actions.appendChild(submitBtn);
  }

  wrap.appendChild(actions);
  return wrap;
}
