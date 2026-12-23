// HomeTV OS Read-Only Text / NFO / SRT / JSON Quick Viewer
import { Backend } from '../services/backend';
import { openDialog, showErrorDialog } from './dialog';
import { formatFileSize } from './file_actions';
import type { FileEntry } from '../types';

export async function openTextViewer(entry: FileEntry): Promise<void> {
  try {
    const content = await Backend.readTextPreview(entry.path, 256 * 1024);
    const pre = document.createElement('pre');
    pre.className = 'text-viewer-pre';
    pre.tabIndex = 0;
    pre.setAttribute('data-focusable', 'true');
    pre.textContent = content || '(Empty file)';

    openDialog({
      title: entry.name,
      subtitle: `${entry.ext.toUpperCase() || 'TEXT'} • ${formatFileSize(entry.size)} • Read-only preview`,
      bodyEl: pre,
      actions: [{ label: 'Close', primary: true }],
    });
  } catch (err) {
    showErrorDialog('Could Not Open File', err instanceof Error ? err.message : String(err));
  }
}
