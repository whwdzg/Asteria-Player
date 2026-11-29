import { useEffect, useRef } from 'react';
import type { LocalFileHandle } from '../lib/fileHandles';

interface LaunchFileHandle extends LocalFileHandle {}

interface LaunchParams {
  files?: LaunchFileHandle[];
}

interface LaunchQueue {
  setConsumer: (consumer: (params: LaunchParams) => void) => void;
}

type WindowWithLaunchQueue = Window & { launchQueue?: LaunchQueue };

/**
 * Receives media files opened through the installed PWA's OS file association.
 * Chromium queues the launch until setConsumer is called, so registering on
 * mount is enough even when the app is still restoring its library.
 */
export function useFileLaunch(onFiles: (files: File[], handles: LocalFileHandle[]) => void, ready = true): void {
  const callback = useRef(onFiles);
  const readyRef = useRef(ready);
  const pending = useRef<{ files: File[]; handles: LocalFileHandle[] } | null>(null);
  callback.current = onFiles;
  readyRef.current = ready;

  useEffect(() => {
    if (!ready || !pending.current) return;
    const launch = pending.current;
    pending.current = null;
    callback.current(launch.files, launch.handles);
  }, [ready]);

  useEffect(() => {
    const queue = (window as WindowWithLaunchQueue).launchQueue;
    if (!queue?.setConsumer) return;
    try {
      queue.setConsumer((params) => {
        const handles = params.files ?? [];
        if (!handles.length) return;
        void Promise.all(handles.map(async (handle) => {
          try {
            return { file: await handle.getFile(), handle };
          } catch {
            return null;
          }
        }))
          .then((results) => {
            const accepted = results.filter((result): result is { file: File; handle: LocalFileHandle } => result !== null);
            if (!accepted.length) return;
            const launch = { files: accepted.map((result) => result.file), handles: accepted.map((result) => result.handle) };
            if (readyRef.current) callback.current(launch.files, launch.handles);
            else pending.current = launch;
          })
          .catch(() => undefined);
      });
    } catch {
      // File launch is a Chromium-only progressive enhancement.
    }
  }, []);
}
