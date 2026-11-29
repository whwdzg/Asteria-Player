import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { UrlKind } from '../lib/urlImport';
import type { Track } from '../lib/types';
import { markAppUsed, setDemoPreference } from '../lib/demoPreference';
import { useLibraryStore } from '../state/library';
import { useUiStore } from '../state/ui';
import { player } from '../player/engine';
import { useI18n } from '../i18n/I18nProvider';
import { useSettingsStore } from '../state/settings';
import { fileHandleForFile, forgetTrackFileHandle, rememberTrackFileHandle } from '../lib/fileHandles';
import { canPickLocalFiles, canPickLocalFolder, pickLocalFiles, pickLocalFolder } from '../lib/filePicker';
const UrlImportDialog = lazy(() => import('../components/overlays/UrlImportDialog').then((module) => ({ default: module.UrlImportDialog })));

interface ImportContextValue {
  openFiles: () => void;
  openFolder: () => void;
  openUrl: () => void;
  importFiles: (files: File[], autoplay?: boolean) => Promise<void>;
  importUrls: (urls: string[], kind: UrlKind, autoplay?: boolean) => Promise<boolean>;
  busy: boolean;
}

const ImportContext = createContext<ImportContextValue | null>(null);
const ACCEPT = [
  'audio/*',
  'video/*',
  '.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.webm', '.astpp',
  '.mp4', '.m4v', '.mkv', '.mov',
  '.lrc', '.spl', '.srt', '.vtt', '.ass', '.ssa', '.xml', '.json',
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif',
].join(',');

export function ImportProvider({ children }: { children: ReactNode }): ReactNode {
  const { t } = useI18n();
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);

  const addImportedTrack = useCallback((track: Track, sourceFile?: File): Track | null => {
    const fileHandle = sourceFile ? fileHandleForFile(sourceFile) : undefined;
    if (fileHandle) rememberTrackFileHandle(track.id, fileHandle);
    const accepted = useLibraryStore.getState().addTracks([track]);
    if (!accepted.length) {
      if (fileHandle) forgetTrackFileHandle(track.id);
      return null;
    }
    markAppUsed();
    setDemoPreference('import');

    // Real content replaces the sample library. This runs on the first accepted
    // import, even if the user had previously chosen to load the demo.
    const state = useLibraryStore.getState();
    const demoIds = state.tracks.filter((item) => item.source === 'demo').map((item) => item.id);
    if (demoIds.length) state.removeTracks(demoIds);

    player.ensureCurrent();
    if (!useLibraryStore.getState().currentId) {
      const first = accepted[0];
      if (first) player.load(first, { autoplay: false });
    }
    return accepted[0] ?? null;
  }, []);

  const importFiles = useCallback(async (files: File[], autoplay = false) => {
    if (!files.length || busy) return;
    setBusy(true);
    useUiStore.getState().setImporting({ done: 0, total: files.length });
    try {
      let imported = 0;
      let firstImported: Track | null = null;
      const warnings: string[] = [];
      const packFiles = files.filter((file) => /\.astpp$/i.test(file.name));
      const mediaFiles = files.filter((file) => !/\.astpp$/i.test(file.name));
      for (const packFile of packFiles) {
        try {
          const { readAsteriaPack } = await import('../lib/asteriaPack');
          const pack = await readAsteriaPack(packFile);
          const ids: string[] = [];
          for (const track of pack.tracks) {
            const added = addImportedTrack(track);
            if (added) {
              ids.push(added.id);
              imported += 1;
              firstImported ??= added;
            }
          }
          if (ids.length) {
            const playlist = useLibraryStore.getState().addPlaylist(pack.name, ids);
            useLibraryStore.getState().setSequence(playlist.id);
          }
        } catch (error) {
          warnings.push(`${packFile.name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const { importFiles: readFiles } = await import('../lib/importer');
      const result = mediaFiles.length ? await readFiles(mediaFiles, (done, total) => {
        useUiStore.getState().setImporting({ done, total });
      }, (track, file) => {
        const added = addImportedTrack(track, file);
        if (added) {
          imported += 1;
          firstImported ??= added;
        }
      }) : { warnings: [] as string[] };
      warnings.push(...result.warnings);
      if (!imported) {
        useUiStore.getState().pushToast(warnings[0] ?? t('toast.importEmpty'), 'error');
      } else {
        if (autoplay && firstImported) player.playTrack(firstImported.id);
        useUiStore.getState().pushToast(t('toast.imported', { count: imported }));
        if (warnings.length) {
          useUiStore.getState().pushToast(t('toast.importSkipped', { count: warnings.length }));
        }
      }
    } catch (error) {
      console.error(error);
      useUiStore.getState().pushToast(t('toast.error'), 'error');
    } finally {
      setBusy(false);
      useUiStore.getState().setImporting(null);
    }
  }, [addImportedTrack, busy, t]);

  const importUrls = useCallback(async (urls: string[], kind: UrlKind, autoplay = false): Promise<boolean> => {
    if (!urls.length || busy) return false;
    setBusy(true);
    useUiStore.getState().setImporting({ done: 0, total: urls.length });
    try {
      const { importRemoteUrls } = await import('../lib/urlImport');
      let imported = 0;
      const firstImported: { track: Track | null } = { track: null };
      const result = await importRemoteUrls(urls, {
        kind,
        proxy: useSettingsStore.getState().bilibiliProxy,
        onProgress: (done, total) => {
          useUiStore.getState().setImporting({ done, total });
        },
        onTrack: (track) => {
          const added = addImportedTrack(track);
          if (added) {
            imported += 1;
            firstImported.track ??= added;
          }
        },
      });
      if (!imported) {
        useUiStore.getState().pushToast(result.warnings[0] ?? t('toast.importEmpty'), 'error');
        return false;
      }
      useUiStore.getState().pushToast(t('toast.imported', { count: imported }));
      if (autoplay && firstImported.track) player.playTrack(firstImported.track.id);
      if (result.tracks.some((track) => track.source === 'bilibili')) {
        const settings = useSettingsStore.getState();
        const patch: Partial<typeof settings> = {};
        if (result.tracks.some((track) => track.danmakuText) && !settings.danmakuEnabled) patch.danmakuEnabled = true;
        if (result.tracks.some((track) => track.subtitles?.length) && settings.subtitleLang === 'off') patch.subtitleLang = 'auto';
        if (Object.keys(patch).length) useSettingsStore.getState().patch(patch);
      }
      return true;
    } catch (error) {
      console.error(error);
      useUiStore.getState().pushToast(error instanceof Error ? error.message : t('toast.error'), 'error');
      return false;
    } finally {
      setBusy(false);
      useUiStore.getState().setImporting(null);
    }
  }, [addImportedTrack, busy, t]);

  const openFiles = useCallback((): void => {
    if (!canPickLocalFiles()) {
      fileInput.current?.click();
      return;
    }
    void (async () => {
      try {
        const files = await pickLocalFiles();
        if (files.length) await importFiles(files);
      } catch (error) {
        if ((error as DOMException | undefined)?.name !== 'AbortError') fileInput.current?.click();
      }
    })();
  }, [importFiles]);

  const openFolder = useCallback((): void => {
    if (!canPickLocalFolder()) {
      folderInput.current?.click();
      return;
    }
    void (async () => {
      try {
        const files = await pickLocalFolder();
        if (files.length) await importFiles(files);
      } catch (error) {
        if ((error as DOMException | undefined)?.name !== 'AbortError') folderInput.current?.click();
      }
    })();
  }, [importFiles]);

  const handleInput = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    void importFiles(files);
  };

  return (
    <ImportContext.Provider
      value={{
        openFiles,
        openFolder,
        openUrl: () => setUrlOpen(true),
        importFiles,
        importUrls,
        busy,
      }}
    >
      {children}
      <input
        ref={fileInput}
        type="file"
        className="visually-hidden"
        tabIndex={-1}
        multiple
        accept={ACCEPT}
        onChange={handleInput}
        aria-hidden="true"
      />
      {urlOpen ? (
        <Suspense fallback={null}>
          <UrlImportDialog
            open
            busy={busy}
            onClose={() => setUrlOpen(false)}
            onImport={importUrls}
          />
        </Suspense>
      ) : null}
      <input
        ref={folderInput}
        type="file"
        className="visually-hidden"
        tabIndex={-1}
        multiple
        accept={ACCEPT}
        onChange={handleInput}
        aria-hidden="true"
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
      />
    </ImportContext.Provider>
  );
}

export function useImporter(): ImportContextValue {
  const value = useContext(ImportContext);
  if (!value) throw new Error('useImporter must be used inside ImportProvider');
  return value;
}
