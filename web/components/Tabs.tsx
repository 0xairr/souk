"use client";
// Tabs over panels the server already rendered; switching costs no request.
import { useState } from "react";

export function Tabs({ tabs, label }: { tabs: { id: string; label: string; body: React.ReactNode }[]; label: string }) {
  const [cur, setCur] = useState(tabs[0]?.id);
  return (
    <>
      <div className="tabs" role="tablist" aria-label={label}>
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-controls={`pane-${t.id}`} aria-selected={cur === t.id} onClick={() => setCur(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" id={`pane-${t.id}`} aria-labelledby={`tab-${t.id}`} hidden={cur !== t.id}>
          {t.body}
        </div>
      ))}
    </>
  );
}
