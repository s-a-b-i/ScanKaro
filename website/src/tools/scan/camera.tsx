// Live camera for the scan tools. Tracks are always stopped when the view goes away.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../lib/ui';

function cameraError(e: unknown): string {
  const name = (e as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Camera permission was denied. Allow the camera in your browser settings, or upload photos instead.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found on this device. Upload photos instead.';
  if (name === 'NotReadableError') return 'The camera is busy in another app. Close it and try again, or upload photos instead.';
  return 'The camera could not start. Upload photos instead.';
}

export function useCamera(active = true) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [canSwitch, setCanSwitch] = useState(false);

  useEffect(() => {
    if (!active) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    setReady(false);
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(window.isSecureContext ? 'This browser cannot use the camera. Upload photos instead.' : 'The camera only works on a secure (https) page. Upload photos instead.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false })
      .then(async (s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const v = videoRef.current;
        if (v) {
          v.srcObject = s;
          v.muted = true;
          v.playsInline = true;
          await v.play().catch(() => undefined);
          if (!v.videoWidth) await new Promise((r) => v.addEventListener('loadedmetadata', r, { once: true }));
        }
        if (cancelled) return;
        setReady(true);
        try {
          const devs = await navigator.mediaDevices.enumerateDevices();
          if (!cancelled) setCanSwitch(devs.filter((d) => d.kind === 'videoinput').length > 1);
        } catch {
          /* ignore */
        }
      })
      .catch((e) => {
        if (!cancelled) setError(cameraError(e));
      });
    const video = videoRef.current;
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
      if (video) video.srcObject = null;
    };
  }, [active, facing]);

  /** Current frame as a canvas at full camera resolution. */
  const grab = (): HTMLCanvasElement | null => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d', { willReadFrequently: true })!.drawImage(v, 0, 0);
    return c;
  };

  return {
    videoRef,
    error,
    ready,
    canSwitch,
    facing,
    switchCamera: () => setFacing((f) => (f === 'environment' ? 'user' : 'environment')),
    grab,
  };
}

export type CameraApi = ReturnType<typeof useCamera>;

export function CameraView({ cam, children, controls }: { cam: CameraApi; children?: ReactNode; controls?: ReactNode }) {
  return (
    <div className="sk-cam">
      <video ref={cam.videoRef} playsInline muted className={cam.facing === 'user' ? 'mirror' : ''} />
      {!cam.ready && !cam.error ? (
        <div className="sk-cam-msg">
          <span className="spinner" /> Starting the camera…
        </div>
      ) : null}
      {children}
      {cam.canSwitch ? (
        <button className="sk-cam-switch" onClick={cam.switchCamera} aria-label="Switch camera" title="Switch camera">
          <Icon name="cameraswitch" />
        </button>
      ) : null}
      {controls ? <div className="sk-cam-bar">{controls}</div> : null}
    </div>
  );
}
