"use client";
// Live countdowns to real on-chain deadlines. Both start from the server's clock so the first paint matches,
// then tick in the browser.
import { useEffect, useState } from "react";

function useNow(serverNow: number, everyMs: number) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

function split(left: number) {
  const s = Math.max(0, left);
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

function Ring({ value, of, unit }: { value: number; of: number; unit: string }) {
  const r = 17;
  const c = 2 * Math.PI * r;
  return (
    <span className="ring">
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r={r} className="ring-track" />
        <circle cx="20" cy="20" r={r} className="ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, value / of))} />
      </svg>
      <b className="num">{String(value).padStart(2, "0")}</b>
      <small>{unit}</small>
    </span>
  );
}

/** Day / hour / minute dials counting down to `to` (unix seconds). */
export function Rings({ to, now: serverNow, label }: { to: number; now: number; label: string }) {
  const now = useNow(serverNow, 15_000);
  const t = split(to - now);
  return (
    <div className="rings" role="timer" aria-label={`${label} ${t.d} days ${t.h} hours ${t.m} minutes`}>
      <span className="rings-label">{label}</span>
      <Ring value={t.d} of={30} unit="days" />
      <Ring value={t.h} of={24} unit="hours" />
      <Ring value={t.m} of={60} unit="min" />
    </div>
  );
}

/** "1d 15h 27m 38s", ticking every second. */
export function Clock({ to, now: serverNow }: { to: number; now: number }) {
  const now = useNow(serverNow, 1000);
  const t = split(to - now);
  return (
    <span className="clock num" role="timer">
      {t.d > 0 && (
        <>
          {t.d}
          <small>d</small>{" "}
        </>
      )}
      {t.h}
      <small>h</small> {t.m}
      <small>m</small> {t.s}
      <small>s</small>
    </span>
  );
}
