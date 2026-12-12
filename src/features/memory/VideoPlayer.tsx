import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { IconPause, IconPlay, IconVolume, IconVolumeMute } from "../../shared/ui/icons";

type Props = {
  src: string;
  onInteract?: (event: { stopPropagation: () => void }) => void;
};

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function VideoPlayer({ src, onInteract }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const volumeWrapRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(true);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const lastVolumeRef = useRef(1);
  const shownVolume = muted ? 0 : volume;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
  }, [volume, muted, src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    setPlaying(true);
    setCurrent(0);
    void video.play().catch(() => setPlaying(false));
  }, [src]);

  useEffect(() => {
    if (!volumeOpen) return;
    function onDown(event: MouseEvent) {
      if (volumeWrapRef.current?.contains(event.target as Node)) return;
      setVolumeOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setVolumeOpen(false);
    }
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [volumeOpen]);

  async function togglePlay(event?: ReactMouseEvent) {
    event?.preventDefault();
    event?.stopPropagation();
    onInteract?.(event ?? { stopPropagation() {} });
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      try {
        await video.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
      return;
    }
    video.pause();
    setPlaying(false);
  }

  function onSeek(event: ChangeEvent<HTMLInputElement>) {
    const video = videoRef.current;
    const next = Number(event.target.value);
    setCurrent(next);
    if (video) video.currentTime = next;
  }

  function applyVolume(next: number) {
    const clamped = Math.min(1, Math.max(0, next));
    setVolume(clamped);
    if (clamped > 0) {
      lastVolumeRef.current = clamped;
      setMuted(false);
    } else {
      setMuted(true);
    }
  }

  function volumeFromPointer(clientY: number, track: HTMLElement) {
    const rect = track.getBoundingClientRect();
    if (rect.height <= 0) return;
    applyVolume(1 - (clientY - rect.top) / rect.height);
  }

  function onVolumePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    const track = event.currentTarget;
    track.setPointerCapture(event.pointerId);
    volumeFromPointer(event.clientY, track);
  }

  function onVolumePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    volumeFromPointer(event.clientY, event.currentTarget);
  }

  function stop(event: { stopPropagation: () => void }) {
    event.stopPropagation();
    onInteract?.(event);
  }

  return (
    <div className="video-player" onClick={stop}>
      <button
        type="button"
        className="video-player-frame"
        aria-label={playing ? "Pause" : "Play"}
        onClick={() => void togglePlay()}
      >
        <video
          ref={videoRef}
          src={src}
          playsInline
          preload="auto"
          onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
          onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime || 0)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrent(0);
          }}
        />
        {!playing ? (
          <span className="video-player-center-play" aria-hidden="true">
            <IconPlay />
          </span>
        ) : null}
      </button>
      <div className="video-player-bar" onClick={stop}>
        <button
          type="button"
          className="video-player-play"
          aria-label={playing ? "Pause" : "Play"}
          onClick={(event) => void togglePlay(event)}
        >
          {playing ? <IconPause /> : <IconPlay />}
        </button>
        <input
          type="range"
          className="video-player-range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(current, duration || 0)}
          disabled={duration <= 0}
          onPointerDown={stop}
          onChange={onSeek}
        />
        <span className="video-player-time">
          {formatTime(current)} / {formatTime(duration)}
        </span>
        <div
          ref={volumeWrapRef}
          className={`video-player-volume${volumeOpen ? " is-open" : ""}`}
          onPointerDown={stop}
        >
          {volumeOpen ? (
            <div className="video-player-volume-pop">
              <div
                className="video-player-volume-track"
                role="slider"
                aria-orientation="vertical"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(shownVolume * 100)}
                tabIndex={0}
                onPointerDown={onVolumePointerDown}
                onPointerMove={onVolumePointerMove}
                onKeyDown={(event) => {
                  if (event.key === "ArrowUp") {
                    event.preventDefault();
                    applyVolume(shownVolume + 0.05);
                  }
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    applyVolume(shownVolume - 0.05);
                  }
                }}
              >
                <div
                  className="video-player-volume-fill"
                  style={{ height: `${shownVolume * 100}%` }}
                />
                <div
                  className="video-player-volume-thumb"
                  style={{ bottom: `${shownVolume * 100}%` }}
                />
              </div>
            </div>
          ) : null}
          <button
            type="button"
            className="video-player-mute"
            aria-label="Volume"
            aria-expanded={volumeOpen}
            onClick={(event) => {
              stop(event);
              setVolumeOpen((open) => !open);
            }}
          >
            {muted || volume === 0 ? <IconVolumeMute /> : <IconVolume />}
          </button>
        </div>
      </div>
    </div>
  );
}
