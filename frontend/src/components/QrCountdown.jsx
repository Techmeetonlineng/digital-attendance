import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";

const RADIUS = 90;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * Fetches a fresh QR token for the session and re-fetches automatically
 * just before it expires — the countdown ring is a direct readout of
 * the same TTL the backend enforces server-side (qrService.TTL_SECONDS),
 * not a separate client-side timer that could drift out of sync.
 */
export default function QrCountdown({ sessionId, onSessionEnded }) {
  const [qr, setQr] = useState(null);
  const [remaining, setRemaining] = useState(0);
  const [error, setError] = useState(null);
  const timeoutRef = useRef(null);
  const tickRef = useRef(null);

  async function fetchQr() {
    try {
      const data = await apiFetch(`/sessions/${sessionId}/qr`, { method: "POST" });
      setQr(data);
      setError(null);
      const ttlMs = data.ttlSeconds * 1000;
      setRemaining(data.ttlSeconds);
      timeoutRef.current = setTimeout(fetchQr, ttlMs);
    } catch (err) {
      if (err.status === 410) {
        onSessionEnded?.();
        return;
      }
      setError("Couldn't refresh the code — retrying…");
      timeoutRef.current = setTimeout(fetchQr, 5000);
    }
  }

  useEffect(() => {
    fetchQr();
    tickRef.current = setInterval(() => {
      setRemaining((r) => Math.max(0, r - 1));
    }, 1000);
    return () => {
      clearTimeout(timeoutRef.current);
      clearInterval(tickRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const fraction = qr ? remaining / qr.ttlSeconds : 0;
  const offset = CIRCUMFERENCE * (1 - fraction);

  return (
    <div className="qr-countdown">
      <div className="qr-ring-wrap">
        <svg width="200" height="200" viewBox="0 0 200 200" className="qr-ring">
          <circle cx="100" cy="100" r={RADIUS} className="ring-track" />
          <circle
            cx="100"
            cy="100"
            r={RADIUS}
            className="ring-progress"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={offset}
          />
        </svg>
        {qr && <img src={qr.qrImageDataUrl} alt="Scan to check in" className="qr-image" />}
      </div>
      <div className="qr-meta mono">{qr ? `refreshes in ${remaining}s` : "loading…"}</div>
      {error && <div className="statusline bad" style={{ marginTop: 10 }}>{error}</div>}

      <style>{`
        .qr-countdown {
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        .qr-ring-wrap {
          position: relative;
          width: 200px;
          height: 200px;
        }
        .qr-ring {
          position: absolute;
          top: 0;
          left: 0;
          transform: rotate(-90deg);
        }
        .ring-track {
          fill: none;
          stroke: var(--line);
          stroke-width: 6;
        }
        .ring-progress {
          fill: none;
          stroke: var(--accent);
          stroke-width: 6;
          stroke-linecap: round;
          transition: stroke-dashoffset 1s linear;
        }
        .qr-image {
          position: absolute;
          top: 20px;
          left: 20px;
          width: 160px;
          height: 160px;
          border-radius: var(--radius-md);
        }
        .qr-meta {
          margin-top: 10px;
          font-size: 0.8rem;
          color: var(--muted);
        }
        @media (prefers-reduced-motion: reduce) {
          .ring-progress { transition: none; }
        }
      `}</style>
    </div>
  );
}
