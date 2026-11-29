import { useEffect, useState, type CSSProperties } from 'react';
import { MusicNote224Regular, Video24Regular } from '@fluentui/react-icons';
import type { Track } from '../../lib/types';
import { coverFallback } from '../../lib/cover';

interface CoverArtProps {
  track: Pick<Track, 'id' | 'title' | 'accent' | 'cover' | 'kind'>;
  className?: string;
  alt?: string;
  eager?: boolean;
  showKind?: boolean;
  /** Lightbox mode: natural aspect ratio instead of the square UI crop. */
  preserveAspect?: boolean;
}

export function CoverArt({
  track,
  className = '',
  alt = '',
  eager = false,
  showKind = false,
  preserveAspect = false,
}: CoverArtProps): React.ReactElement {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [track.cover]);
  const fallback = coverFallback(track);
  const showImage = track.cover && !failed;
  const initial = Array.from(track.title.trim())[0] ?? 'A';
  const style = {
    '--cover-accent': fallback.accent,
    ...(preserveAspect ? {} : { background: fallback.background }),
  } as CSSProperties;

  return (
    <div className={`cover-art ${preserveAspect ? 'is-original' : ''} ${className}`.trim()} style={style}>
      {showImage ? (
        <>
          {!preserveAspect ? (
            <img
              className="cover-art-blur"
              src={track.cover}
              alt=""
              aria-hidden="true"
              loading={eager ? 'eager' : 'lazy'}
              decoding="async"
              draggable={false}
            />
          ) : null}
          <img
            className="cover-art-image"
            src={track.cover}
            alt={alt}
            loading={eager ? 'eager' : 'lazy'}
            fetchPriority={eager ? 'high' : 'low'}
            width={preserveAspect ? undefined : 640}
            height={preserveAspect ? undefined : 640}
            decoding="async"
            draggable={false}
            onError={() => setFailed(true)}
          />
        </>
      ) : (
        <div className="cover-fallback" aria-hidden="true">
          <span className="cover-initial">{initial}</span>
          {track.kind === 'video' ? <Video24Regular /> : <MusicNote224Regular />}
        </div>
      )}
      {showKind && track.kind === 'video' ? (
        <span className="cover-kind" aria-hidden="true"><Video24Regular /></span>
      ) : null}
    </div>
  );
}
