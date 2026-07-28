/**
 * Shared chrome for /login and /register. The corner-bracket "reticle"
 * is the one deliberate visual flourish in this shell — a nod to the
 * QR scan viewfinder that's the actual mechanism this whole system is
 * built around, rather than a decorative gradient blob.
 */
export default function AuthShell({ eyebrow, title, children, footer }) {
  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="reticle" aria-hidden="true">
          <span className="corner tl" />
          <span className="corner tr" />
          <span className="corner bl" />
          <span className="corner br" />
          <span className="scan-line" />
        </div>

        <div className="eyebrow mono">{eyebrow}</div>
        <h1>{title}</h1>

        <div className="auth-body">{children}</div>

        {footer && <div className="auth-footer">{footer}</div>}
      </div>

      <style>{`
        .auth-shell {
          min-height: 100vh;
          display: flex;
          align-items: center;
          justify-content: center;
          background: var(--paper);
          padding: 24px;
        }
        .auth-card {
          width: 100%;
          max-width: 380px;
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: var(--radius-lg);
          padding: 32px 28px 28px;
          position: relative;
        }
        .reticle {
          position: relative;
          width: 48px;
          height: 48px;
          margin-bottom: 20px;
        }
        .corner {
          position: absolute;
          width: 14px;
          height: 14px;
          border: 2px solid var(--accent);
        }
        .corner.tl { top: 0; left: 0; border-right: none; border-bottom: none; }
        .corner.tr { top: 0; right: 0; border-left: none; border-bottom: none; }
        .corner.bl { bottom: 0; left: 0; border-right: none; border-top: none; }
        .corner.br { bottom: 0; right: 0; border-left: none; border-top: none; }
        .scan-line {
          position: absolute;
          left: 2px;
          right: 2px;
          height: 2px;
          background: var(--accent);
          opacity: 0.6;
          animation: scan 2.4s ease-in-out infinite;
        }
        @keyframes scan {
          0%, 100% { top: 4px; opacity: 0.15; }
          50% { top: 42px; opacity: 0.6; }
        }
        .eyebrow {
          font-size: 0.72rem;
          text-transform: uppercase;
          letter-spacing: 0.1em;
          color: var(--muted);
        }
        .auth-card h1 {
          font-size: 1.4rem;
          margin-top: 4px;
        }
        .auth-body {
          margin-top: 22px;
        }
        .auth-footer {
          margin-top: 18px;
          font-size: 0.88rem;
          color: var(--muted);
        }
      `}</style>
    </div>
  );
}
