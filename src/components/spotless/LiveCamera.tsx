import { useEffect, useRef, useState } from "react";

export type Shot = { photo: string; capturedAt: number };
export type Fix = { lat: number; lng: number; accuracy: number };

export function getFix(): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Location is not supported on this device."));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
      () => reject(new Error("Location permission is needed.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

// Live camera only: no gallery or file picker.
export function LiveCamera({ onShot }: { onShot: (s: Shot | null) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [msg, setMsg] = useState("No photo captured");
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);
  async function open() {
    if (!navigator.mediaDevices?.getUserMedia) return setMsg("Camera unavailable on this browser.");
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      setStream(st); setPreview(null); onShot(null);
      if (video.current) video.current.srcObject = st;
      setMsg("Camera ready — capture when set.");
    } catch { setMsg("Camera permission denied or unavailable."); }
  }
  function capture() {
    const v = video.current;
    if (!v || !stream || !v.videoWidth) return setMsg("Open the camera first.");
    const scale = Math.min(1, 1280 / v.videoWidth);
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    const photo = c.toDataURL("image/jpeg", 0.8);
    stream.getTracks().forEach((t) => t.stop()); setStream(null);
    setPreview(photo); onShot({ photo, capturedAt: Date.now() }); setMsg("Photo captured.");
  }
  return (
    <div>
      <div className="camera-box">
        <video ref={video} autoPlay playsInline muted hidden={!stream} />
        {preview ? <img src={preview} alt="Captured photo" /> : !stream && <div><span>📷</span><strong>Take a fresh photo</strong><small>Camera permission required</small></div>}
      </div>
      <div className="camera-actions">
        <button type="button" className="btn btn-outline btn-small" onClick={open}>{preview ? "Retake" : "Open camera"}</button>
        <button type="button" className="btn btn-outline btn-small" onClick={capture} disabled={!stream}>Capture photo</button>
        <span className="inline-status">{msg}</span>
      </div>
    </div>
  );
}
