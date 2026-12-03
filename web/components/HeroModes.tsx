"use client";
// Collector / Creator switch above the home hero. Both views are rendered on the server and passed in, so
// switching costs no request.
import { useState } from "react";

export function HeroModes({ collector, creator }: { collector: React.ReactNode; creator: React.ReactNode }) {
  const [mode, setMode] = useState<"collector" | "creator">("collector");
  return (
    <section className="hero" aria-label="Souk">
      <div className="wrap">
        <div className="role" role="group" aria-label="Show Souk for">
          <button type="button" aria-pressed={mode === "collector"} onClick={() => setMode("collector")}>
            Collector
          </button>
          <button type="button" aria-pressed={mode === "creator"} onClick={() => setMode("creator")}>
            Creator
          </button>
        </div>
        <div className="mode hero-g" key={mode}>
          {mode === "collector" ? collector : creator}
        </div>
      </div>
    </section>
  );
}
