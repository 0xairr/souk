"use client";
// The home hero sits in a frame with a notch cut into its top edge; the notch holds a Collector / Creator switch.
// Both views are rendered on the server and passed in, so switching costs no request.
import { useState } from "react";

export function HeroModes({ collector, creator }: { collector: React.ReactNode; creator: React.ReactNode }) {
  const [mode, setMode] = useState<"collector" | "creator">("collector");
  return (
    <section className="hero hero--notched" aria-label="Souk">
      <div className="notch" role="group" aria-label="Show Souk for">
        <button type="button" aria-pressed={mode === "collector"} onClick={() => setMode("collector")}>
          Collector
        </button>
        <button type="button" aria-pressed={mode === "creator"} onClick={() => setMode("creator")}>
          Creator
        </button>
      </div>
      <div className="hero-mode" key={mode}>
        {mode === "collector" ? collector : creator}
      </div>
    </section>
  );
}
