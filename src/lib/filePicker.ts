import { attachFileHandle, type LocalFileHandle } from './fileHandles';

interface LocalDirectoryHandle {
  kind: 'directory';
  name: string;
  values: () => AsyncIterableIterator<LocalFileHandle | LocalDirectoryHandle>;
}

interface PickerWindow extends Window {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<LocalFileHandle[]>;
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<LocalDirectoryHandle>;
}

const MEDIA_PICKER_TYPES = [
  {
    description: 'Audio, video and Asteria packs',
    accept: {
      'audio/mpeg': ['.mp3'],
      'audio/flac': ['.flac'],
      'audio/wav': ['.wav'],
      'audio/mp4': ['.m4a'],
      'audio/aac': ['.aac'],
      'audio/ogg': ['.ogg', '.oga', '.opus'],
      'audio/webm': ['.weba'],
      'video/mp4': ['.mp4', '.m4v'],
      'video/webm': ['.webm'],
      'video/x-matroska': ['.mkv'],
      'video/quicktime': ['.mov'],
      'video/x-msvideo': ['.avi'],
      'application/x-asteria-player-pack': ['.astpp'],
      'text/plain': ['.lrc', '.spl', '.txt'],
      'application/x-subrip': ['.srt'],
      'text/vtt': ['.vtt'],
      'text/x-ssa': ['.ass', '.ssa'],
      'application/xml': ['.xml'],
      'application/json': ['.json'],
      'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'],
    },
  },
];

function pickerWindow(): PickerWindow {
  return window as PickerWindow;
}

export function canPickLocalFiles(): boolean {
  return typeof window !== 'undefined' && typeof pickerWindow().showOpenFilePicker === 'function';
}

export function canPickLocalFolder(): boolean {
  return typeof window !== 'undefined' && typeof pickerWindow().showDirectoryPicker === 'function';
}

function withPath(file: File, path: string): File {
  if (!path || path === file.name) return file;
  try {
    Object.defineProperty(file, 'webkitRelativePath', { value: path, configurable: true });
  } catch {
    // The importer still works with the file name if this legacy hint is read-only.
  }
  return file;
}

async function filesFromHandles(handles: LocalFileHandle[], prefix = ''): Promise<File[]> {
  const files: File[] = [];
  for (const handle of handles) {
    try {
      const file = withPath(await handle.getFile(), `${prefix}${handle.name}`);
      attachFileHandle(file, handle);
      files.push(file);
    } catch {
      // A cancelled/moved file should not block the rest of the selection.
    }
  }
  return files;
}

async function filesFromDirectory(handle: LocalDirectoryHandle, prefix = ''): Promise<File[]> {
  const files: File[] = [];
  for await (const entry of handle.values()) {
    if (entry.kind === 'file') {
      try {
        const file = withPath(await entry.getFile(), `${prefix}${entry.name}`);
        attachFileHandle(file, entry);
        files.push(file);
      } catch {
        // Skip a file that disappeared while the folder was being scanned.
      }
    } else {
      files.push(...await filesFromDirectory(entry, `${prefix}${entry.name}/`));
    }
  }
  return files;
}

/** Opens Chromium's file picker and keeps a handle for each selected file. */
export async function pickLocalFiles(): Promise<File[]> {
  const picker = pickerWindow().showOpenFilePicker;
  if (!picker) return [];
  const handles = await picker.call(window, {
    multiple: true,
    excludeAcceptAllOption: false,
    types: MEDIA_PICKER_TYPES,
  });
  return filesFromHandles(handles);
}

/** Opens Chromium's directory picker and keeps handles for every child file. */
export async function pickLocalFolder(): Promise<File[]> {
  const picker = pickerWindow().showDirectoryPicker;
  if (!picker) return [];
  const handle = await picker.call(window, { mode: 'read' });
  return filesFromDirectory(handle);
}

interface DropHandleFile {
  file: File;
  handle: LocalFileHandle;
}

function dropFileSignature(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

async function handlesFromDirectory(
  handle: LocalDirectoryHandle,
  prefix = '',
): Promise<DropHandleFile[]> {
  const result: DropHandleFile[] = [];
  for await (const entry of handle.values()) {
    if (entry.kind === 'file') {
      try {
        result.push({ file: await entry.getFile(), handle: entry });
      } catch {
        // Ignore inaccessible dropped children.
      }
    } else {
      result.push(...await handlesFromDirectory(entry, `${prefix}${entry.name}/`));
    }
  }
  return result;
}

/**
 * Captures getAsFileSystemHandle() synchronously before the DataTransfer is
 * cleared, then resolves file handles for the files collected by the drop
 * handler. Only matching files get handles; directory traversal and sidecar
 * processing stay with the existing importer.
 */
export async function collectDroppedFileHandles(dataTransfer: DataTransfer): Promise<DropHandleFile[]> {
  const pending: Array<Promise<DropHandleFile[]>> = [];
  for (const item of Array.from(dataTransfer.items)) {
    const getHandle = (item as DataTransferItem & {
      getAsFileSystemHandle?: () => Promise<LocalFileHandle | LocalDirectoryHandle>;
    }).getAsFileSystemHandle;
    if (!getHandle) continue;
    pending.push((async () => {
      try {
        const handle = await getHandle.call(item);
        if (!handle) return [];
        if (handle.kind === 'file') return [{ file: await handle.getFile(), handle }];
        return await handlesFromDirectory(handle);
      } catch {
        return [];
      }
    })());
  }
  const groups = await Promise.all(pending);
  return groups.flat();
}

export function attachDroppedFileHandles(files: File[], dropped: DropHandleFile[]): void {
  const bySignature = new Map<string, LocalFileHandle>();
  for (const item of dropped) bySignature.set(dropFileSignature(item.file), item.handle);
  for (const file of files) {
    const handle = bySignature.get(dropFileSignature(file));
    if (handle) attachFileHandle(file, handle);
  }
}
