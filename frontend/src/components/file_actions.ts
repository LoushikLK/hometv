// HomeTV OS Remote-First File Actions Sheet, Dialogs & Helpers
import { Backend } from '../services/backend';
import { closeDialog, openDialog, showConfirmDialog, showErrorDialog } from './dialog';
import { showToast } from './toast';
import type { FileEntry, MediaSource } from '../types';

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatShortDate(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '—';
  }
}

export interface FileActionCallbacks {
  onOpen: (entry: FileEntry) => void;
  onSlideshow?: (entry: FileEntry) => void;
  onCopy: (items: FileEntry[]) => void;
  onMove: (items: FileEntry[]) => void;
  onChanged: () => void;
  onOpenInKodi?: () => void;
}

export function openFileActionsSheet(
  entry: FileEntry,
  selectedItems: FileEntry[],
  cb: FileActionCallbacks
): void {
  const targets = selectedItems.length > 0 && selectedItems.some((i) => i.path === entry.path)
    ? selectedItems
    : [entry];
  const multi = targets.length > 1;

  const list = document.createElement('div');
  list.className = 'dialog-list';
  list.setAttribute('data-focus-group', 'file-action-list');
  list.setAttribute('data-focus-axis', 'vertical');

  const addAction = (title: string, sub: string, onClick: () => void) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dialog-list-item glass-card';
    btn.setAttribute('data-focusable', 'true');
    btn.innerHTML = `<div><div class="dialog-list-item-title">${escapeHtml(title)}</div><div class="dialog-list-item-sub">${escapeHtml(sub)}</div></div>`;
    btn.addEventListener('click', onClick);
    list.appendChild(btn);
  };

  if (!multi) {
    const label = entry.isDir ? 'Open Folder' : entry.category === 'video' || entry.category === 'audio' ? 'Play Now' : entry.category === 'image' ? 'View Fullscreen' : 'Open Preview';
    addAction(label, entry.path, () => {
      closeDialog();
      cb.onOpen(entry);
    });
  }

  if (!multi && entry.category === 'image' && cb.onSlideshow) {
    addAction('Start Slideshow', 'Play all images in this folder', () => {
      closeDialog();
      cb.onSlideshow?.(entry);
    });
  }

  if (!multi && entry.category === 'video' && cb.onOpenInKodi) {
    addAction('Open in Kodi', 'External player fallback for MKV/HEVC/DTS', () => {
      closeDialog();
      cb.onOpenInKodi?.();
    });
  }

  addAction(multi ? `Copy ${targets.length} items` : 'Copy', 'Add to clipboard and paste in another folder', () => {
    cb.onCopy(targets);
    closeDialog();
    showToast(`${targets.length} item(s) copied to clipboard`);
  });

  if (!targets.some((t) => t.readOnly)) {
    addAction(multi ? `Cut / Move ${targets.length} items` : 'Cut / Move', 'Move to another folder or drive', () => {
      cb.onMove(targets);
      closeDialog();
      showToast(`${targets.length} item(s) ready to move`);
    });
  }

  if (!multi && !entry.readOnly) {
    addAction('Rename', 'Change file or folder name', () => {
      openRenameDialog(entry, cb.onChanged);
    });
  }

  if (!multi) {
    addAction('Properties', 'Inspect size, permissions, and subtitles', () => {
      void openPropertiesDialog(entry);
    });
  }

  if (!targets.some((t) => t.readOnly)) {
    addAction(multi ? `Move ${targets.length} items to Trash` : 'Move to Trash', 'Safe delete (confirmation required)', () => {
      confirmDelete(targets, false, cb.onChanged);
    });
    addAction(multi ? `Delete ${targets.length} items permanently` : 'Delete Permanently', 'Cannot be undone', () => {
      confirmDelete(targets, true, cb.onChanged);
    });
  }

  openDialog({
    title: multi ? `${targets.length} Selected Items` : entry.name,
    subtitle: multi ? 'Batch file manager actions' : `${entry.category.toUpperCase()} • ${entry.isDir ? 'Folder' : formatFileSize(entry.size)}`,
    bodyEl: list,
    actions: [{ label: 'Close', primary: false }],
  });
}

function confirmDelete(targets: FileEntry[], permanent: boolean, onChanged: () => void): void {
  const label = targets.length === 1 ? `"${targets[0].name}"` : `${targets.length} items`;
  showConfirmDialog({
    title: permanent ? 'Delete Permanently?' : 'Move to Trash?',
    message: permanent
      ? `Permanently delete ${label}? This action cannot be undone.`
      : `Move ${label} to the OS Trash?`,
    confirmLabel: permanent ? 'Delete Forever' : 'Move to Trash',
    onConfirm: async () => {
      const res = await Backend.deleteEntries(targets.map((t) => t.path), permanent, true);
      if (res.errors?.length) {
        showErrorDialog('Delete Completed with Errors', res.errors.join('\n'));
      } else {
        showToast(permanent ? `Deleted ${res.affected} item(s)` : `Moved ${res.affected} item(s) to Trash`, { type: 'success' });
      }
      onChanged();
    },
  });
}

export function openNewFolderDialog(parentPath: string, onChanged: () => void): void {
  const wrap = document.createElement('div');
  wrap.className = 'fm-dialog-field';
  wrap.innerHTML = `
    <label for="fm-mkdir-input">Folder Name</label>
    <input id="fm-mkdir-input" class="fm-dialog-input" type="text" placeholder="New Folder" data-focusable="true" />
  `;
  const input = wrap.querySelector<HTMLInputElement>('#fm-mkdir-input')!;

  openDialog({
    title: 'New Folder',
    subtitle: parentPath,
    bodyEl: wrap,
    actions: [
      { label: 'Cancel', primary: false },
      {
        label: 'Create',
        primary: true,
        closeOnClick: false,
        onClick: async () => {
          const name = input.value.trim();
          if (!name) {
            showToast('Enter a folder name', { type: 'error' });
            return;
          }
          try {
            await Backend.createFolder(parentPath, name);
            closeDialog();
            showToast(`Created "${name}"`, { type: 'success' });
            onChanged();
          } catch (err) {
            showErrorDialog('Could Not Create Folder', err instanceof Error ? err.message : String(err));
          }
        },
      },
    ],
  });
  setTimeout(() => input.focus(), 50);
}

export function openRenameDialog(entry: FileEntry, onChanged: () => void): void {
  const wrap = document.createElement('div');
  wrap.className = 'fm-dialog-field';
  wrap.innerHTML = `
    <label for="fm-rename-input">New Name</label>
    <input id="fm-rename-input" class="fm-dialog-input" type="text" data-focusable="true" />
  `;
  const input = wrap.querySelector<HTMLInputElement>('#fm-rename-input')!;
  input.value = entry.name;

  openDialog({
    title: 'Rename Item',
    subtitle: entry.name,
    bodyEl: wrap,
    actions: [
      { label: 'Cancel', primary: false },
      {
        label: 'Rename',
        primary: true,
        closeOnClick: false,
        onClick: async () => {
          const name = input.value.trim();
          if (!name || name === entry.name) {
            closeDialog();
            return;
          }
          try {
            await Backend.renameEntry(entry.path, name);
            closeDialog();
            showToast(`Renamed to "${name}"`, { type: 'success' });
            onChanged();
          } catch (err) {
            showErrorDialog('Rename Failed', err instanceof Error ? err.message : String(err));
          }
        },
      },
    ],
  });
  setTimeout(() => {
    input.focus();
    const dot = entry.isDir ? -1 : entry.name.lastIndexOf('.');
    input.setSelectionRange(0, dot > 0 ? dot : entry.name.length);
  }, 50);
}

export async function openPropertiesDialog(entry: FileEntry): Promise<void> {
  try {
    const details = await Backend.getEntryDetails(entry.path);
    const lines = [
      `Name: ${details.entry.name}`,
      `Path: ${details.entry.path}`,
      `Type: ${details.entry.category.toUpperCase()} (${details.entry.mimeType})`,
      details.entry.isDir ? `Items: ${details.itemCount ?? 0}` : `Size: ${formatFileSize(details.entry.size)}`,
      `Modified: ${formatShortDate(details.entry.modTime)}`,
      `Permissions: ${details.perm}${details.entry.readOnly ? ' (read-only)' : ''}`,
    ];
    if (details.subtitles && details.subtitles.length > 0) {
      lines.push(`Subtitles: ${details.subtitles.map((s) => s.label).join(', ')}`);
    }
    openDialog({
      title: 'Properties',
      subtitle: details.entry.name,
      bodyEl: lines.join('\n'),
      actions: [{ label: 'Close', primary: true }],
    });
  } catch (err) {
    showErrorDialog('Properties Unavailable', err instanceof Error ? err.message : String(err));
  }
}

export function openAddSourceDialog(onAdded: (src: MediaSource) => void): void {
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="fm-dialog-field">
      <label for="src-name-in">Display Name</label>
      <input id="src-name-in" class="fm-dialog-input" type="text" placeholder="e.g. Bedroom NAS or Media Folder" data-focusable="true" />
    </div>
    <div class="fm-dialog-field">
      <label for="src-kind-in">Source Type</label>
      <select id="src-kind-in" class="fm-dialog-select" data-focusable="true">
        <option value="custom">Local / Mounted Folder</option>
        <option value="smb">SMB / CIFS Share</option>
        <option value="nfs">NFS Export</option>
        <option value="nas">NAS Share</option>
        <option value="jellyfin">Jellyfin Server</option>
        <option value="plex">Plex Media Server</option>
      </select>
    </div>
    <div class="fm-dialog-field">
      <label for="src-path-in">Folder Path or Server URL</label>
      <input id="src-path-in" class="fm-dialog-input" type="text" placeholder="/mnt/nas/media or http://192.168.1.40:8096" data-focusable="true" />
    </div>
  `;

  const nameIn = wrap.querySelector<HTMLInputElement>('#src-name-in')!;
  const kindIn = wrap.querySelector<HTMLSelectElement>('#src-kind-in')!;
  const pathIn = wrap.querySelector<HTMLInputElement>('#src-path-in')!;

  openDialog({
    title: 'Add Media Source',
    subtitle: 'Pin a local folder, mounted share, or server profile',
    bodyEl: wrap,
    actions: [
      { label: 'Cancel', primary: false },
      {
        label: 'Save Source',
        primary: true,
        closeOnClick: false,
        onClick: async () => {
          try {
            const added = await Backend.addCustomSource(nameIn.value.trim(), kindIn.value, pathIn.value.trim(), false);
            closeDialog();
            showToast(`Added "${added.name}"`, { type: 'success' });
            onAdded(added);
          } catch (err) {
            showErrorDialog('Could Not Add Source', err instanceof Error ? err.message : String(err));
          }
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
