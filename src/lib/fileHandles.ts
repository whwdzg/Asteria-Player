/**
 * File System Access handles are stable references to files on disk. Keeping
 * them instead of media blobs lets an installed PWA reopen the user's real
 * files without copying them into IndexedDB.
 */
export interface LocalFileHandle {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  queryPermission?: (descriptor?: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

const handlesByTrack = new Map<string, LocalFileHandle>();
const handlesByFile = new WeakMap<File, LocalFileHandle>();

export function attachFileHandle(file: File, handle: LocalFileHandle): void {
  handlesByFile.set(file, handle);
}

export function fileHandleForFile(file: File): LocalFileHandle | undefined {
  return handlesByFile.get(file);
}

export function rememberTrackFileHandle(trackId: string, handle: LocalFileHandle): void {
  handlesByTrack.set(trackId, handle);
}

export function trackFileHandle(trackId: string): LocalFileHandle | undefined {
  return handlesByTrack.get(trackId);
}

export function forgetTrackFileHandle(trackId: string): void {
  handlesByTrack.delete(trackId);
}

export function clearTrackFileHandles(): void {
  handlesByTrack.clear();
}
