"use client";
import { useMemo, useState } from "react";
import { checkDropConfig, encodeConfig, type DropForm, type FieldError, ON_CHAIN_SVG_CAP } from "@/lib/dropConfig";
import { agentPrompt } from "@/lib/prompts";
import { AgentPrompt } from "./AgentPrompt";
import { NftImage } from "./NftImage";


type Upload = { state: "idle" } | { state: "uploading" } | { state: "done"; image: string; note: string } | { state: "error"; message: string };

function gatewayPreview(image: string) {
  if (image.startsWith("data:image/")) return image;
  if (image.startsWith("ipfs://")) return `/api/img/${image.slice(7).replace(/^ipfs\//, "")}`;
  return null;
}

/** One labelled form field. Defined at module level so inputs keep focus while typing. */
function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="fld">
      <label htmlFor={id}>
        <span>{label}</span>
      </label>
      {children}
      {hint && <small>{hint}</small>}
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

/** Everything a drop needs. The page builds the agent sentence; the creator's own agent sends it after a yes. */
export function CreateForm() {
  const [f, setF] = useState({
    name: "",
    symbol: "",
    description: "",
    kind: "edition" as "edition" | "collection",
    folder: "",
    imageExt: ".png",
    maxSupply: "100",
    perPerson: "1",
    price: "0",
    end: "",
    allowlist: "",
    start: "",
    gtd: false,
    gtdStart: "",
    gtdPrice: "0",
    gtdPer: "1",
    gtdNames: "",
    fcfs: false,
    fcfsStart: "",
    fcfsPrice: "0",
    fcfsPer: "1",
    fcfsNames: "",
  });
  const toggle = (k: "gtd" | "fcfs") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const on = e.target.checked;
    setF((prev) => ({ ...prev, [k]: on }));
  };
  const [upload, setUpload] = useState<Upload>({ state: "idle" });
  const [step, setStepRaw] = useState(0);
  const [far, setFar] = useState(0); // the furthest step the creator has reached
  const setStep = (next: number | ((x: number) => number)) =>
    setStepRaw((cur) => {
      const n = typeof next === "function" ? next(cur) : next;
      setFar((f) => Math.max(f, n));
      return n;
    });
  const [onChain, setOnChain] = useState(false);
  const [svgData, setSvgData] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.value });

  async function onFile(file: File) {
    setSvgData(null);
    setOnChain(false);
    if (file.type === "image/svg+xml" && file.size <= ON_CHAIN_SVG_CAP) {
      const text = await file.text();
      setSvgData(`data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(text)))}`);
    }
    setUpload({ state: "uploading" });
    try {
      const signed = await fetch("/api/upload-url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: file.type, size: file.size, name: file.name }),
      });
      const s = await signed.json();
      if (!signed.ok) throw new Error(s.error ?? "Upload refused");
      const body = new FormData();
      body.append("file", file, file.name);
      body.append("network", "public");
      body.append("name", file.name);
      const up = await fetch(s.url, { method: "POST", body });
      const u = await up.json();
      const cid = u?.data?.cid;
      if (!up.ok || !cid) throw new Error("The upload did not finish. Try again.");
      setUpload({ state: "done", image: `ipfs://${cid}`, note: `Uploaded to IPFS as ${cid}` });
    } catch (e) {
      setUpload({ state: "error", message: e instanceof Error ? e.message : "Upload failed" });
    }
  }

  const config: DropForm = useMemo(() => {
    const image =
      f.kind === "collection"
        ? f.folder.trim()
        : onChain && svgData
          ? svgData
          : upload.state === "done"
            ? upload.image
            : "";
    const end = f.end ? Math.floor(new Date(f.end).getTime() / 1000) : undefined;
    const start = f.start ? Math.floor(new Date(f.start).getTime() / 1000) : undefined;
    const names = (t: string) =>
      t
        .split(/[\s,]+/)
        .map((h) => h.trim().toLowerCase().replace(/\.ai$/, ""))
        .filter(Boolean);
    const unix = (t: string) => (t ? Math.floor(new Date(t).getTime() / 1000) : NaN);
    const phases = [
      ...(f.gtd ? [{ kind: "gtd" as const, start: unix(f.gtdStart), price: f.gtdPrice.trim(), perPerson: Number(f.gtdPer), names: names(f.gtdNames) }] : []),
      ...(f.fcfs ? [{ kind: "fcfs" as const, start: unix(f.fcfsStart), price: f.fcfsPrice.trim(), perPerson: Number(f.fcfsPer), names: names(f.fcfsNames) }] : []),
    ];
    return {
      name: f.name.trim(),
      symbol: f.symbol.trim(),
      description: f.description.trim(),
      image,
      imageExt: f.kind === "collection" ? f.imageExt.trim() : "",
      perTokenImage: f.kind === "collection",
      maxSupply: Number(f.maxSupply),
      perPerson: Number(f.perPerson),
      price: f.price.trim(),
      ...(end ? { end } : {}),
      ...(start ? { start } : {}),
      ...(phases.length ? { phases } : {}),
      allowlist: f.allowlist
        .split(/[\s,]+/)
        .map((h) => h.trim().toLowerCase().replace(/\.ai$/, ""))
        .filter(Boolean),
    };
  }, [f, upload, onChain, svgData]);

  const errors: FieldError[] = checkDropConfig(config);
  const errorFor = (field: keyof DropForm) => errors.find((e) => e.field === field)?.message;
  const ready = errors.length === 0;
  const origin = typeof window === "undefined" ? undefined : window.location.origin;
  const preview = config.perTokenImage && config.image ? gatewayPreview(`${config.image}1${config.imageExt}`) : gatewayPreview(config.image);

  // show a field's error only once the creator has typed something there
  const shown = (id: keyof DropForm) => (config[id] !== "" ? errorFor(id) : undefined);

  const stepOf = (field: keyof DropForm) =>
    ["image", "imageExt"].includes(field) ? 1 : ["allowlist", "phases", "start", "end"].includes(field) ? 2 : 0;
  const badIn = (i: number) => errors.filter((e) => stepOf(e.field) === i && (config[e.field] !== "" || i > 0)).length;
  const STEPS = ["Basics", "Art", "Who can mint", "Review"];
  const priceText = (p: string) => (Number(p) > 0 ? `${p} BNB` : "Free");

  return (
    <div className="create">
      <div className="preview">
        <NftImage src={preview} alt={config.name || "Your drop"} size="large" />
        <div className="panel stack" style={{ padding: 18, gap: 4 }}>
          <h3>{config.name || "Your drop"}</h3>
          <p className="muted" style={{ margin: 0 }}>
            {priceText(config.price)} · {config.maxSupply || 0} max · {config.perPerson || 0} per person
          </p>
        </div>
      </div>

      <form className="wiz" onSubmit={(e) => e.preventDefault()}>
        <ol className="stepper">
          {STEPS.map((label, i) => (
            <li key={label}>
              <button type="button" aria-current={step === i ? "step" : undefined} className={i < step ? "done" : undefined} onClick={() => setStep(i)}>
                <b>{`0${i + 1}`}</b>
                {label}
                {i < 3 && i < far && badIn(i) > 0 && step !== i ? <span className="bad"> · fix {badIn(i)}</span> : null}
              </button>
            </li>
          ))}
        </ol>

        <div className="pane" hidden={step !== 0}>
          <h2>Basics</h2>
          <div className="fields">
            <Field id="name" error={shown("name")} label="Name">
              <input id="name" value={f.name} onChange={set("name")} maxLength={64} />
            </Field>
            <Field id="symbol" error={shown("symbol")} label="Symbol" hint="A short ticker, like CATS.">
              <input id="symbol" value={f.symbol} onChange={set("symbol")} maxLength={16} />
            </Field>
            <div className="fld full">
              <Field id="description" error={shown("description")} label="Description" hint="Letters, numbers and punctuation only (no accents or emoji).">
                <textarea id="description" value={f.description} onChange={set("description")} maxLength={1000} rows={3} />
              </Field>
            </div>
            <Field id="maxSupply" error={shown("maxSupply")} label="Supply">
              <input id="maxSupply" type="number" min={1} max={100000} value={f.maxSupply} onChange={set("maxSupply")} />
            </Field>
            <Field id="perPerson" error={shown("perPerson")} label="Per person" hint="Each Agent ID is one person, so this really is per person.">
              <input id="perPerson" type="number" min={1} max={100} value={f.perPerson} onChange={set("perPerson")} />
            </Field>
            <Field id="price" error={shown("price")} label="Price per token (BNB)" hint="0 for a free drop.">
              <input id="price" value={f.price} onChange={set("price")} inputMode="decimal" />
            </Field>
          </div>
        </div>

        <div className="pane" hidden={step !== 1}>
          <h2>Art</h2>
          <fieldset className="fld full" style={{ border: 0, padding: 0, margin: "0 0 12px" }}>
            <legend className="sr">Kind of art</legend>
            <label className="choice">
              <input type="radio" name="kind" value="edition" checked={f.kind === "edition"} onChange={set("kind")} /> One image for every token
            </label>
            <label className="choice">
              <input type="radio" name="kind" value="collection" checked={f.kind === "collection"} onChange={set("kind")} /> A different image per token (an IPFS folder)
            </label>
          </fieldset>
          {f.kind === "edition" ? (
            <Field id="image" error={shown("image")} label="Image" hint="PNG, JPEG, GIF, WebP or SVG, up to 5 MB. It is uploaded to IPFS.">
              <input
                id="image"
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
                onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
              />
              {upload.state === "uploading" && <p className="note">Uploading…</p>}
              {upload.state === "done" && <p className="note">{upload.note}</p>}
              {upload.state === "error" && <p className="field-error">{upload.message}</p>}
              {svgData && (
                <label className="choice">
                  <input type="checkbox" checked={onChain} onChange={(e) => setOnChain(e.target.checked)} /> Store this SVG fully on-chain instead (no IPFS)
                </label>
              )}
            </Field>
          ) : (
            <div className="fields">
              <Field id="image" error={shown("image")} label="IPFS folder" hint="Images named 1.png, 2.png, …; token N shows image N. Link like ipfs://bafy…/">
                <input id="image" value={f.folder} onChange={set("folder")} placeholder="ipfs://" />
              </Field>
              <Field id="imageExt" error={shown("imageExt")} label="File extension">
                <input id="imageExt" value={f.imageExt} onChange={set("imageExt")} maxLength={8} />
              </Field>
            </div>
          )}
        </div>

        <div className="pane" hidden={step !== 2}>
          <h2>Who can mint</h2>
          <div className="fields">
            <div className="fld full">
              <Field id="allowlist" error={shown("allowlist")} label="Allowlist for the main mint (optional)" hint=".ai names or 0x wallet addresses. Everyone still needs an Agent ID to mint. Leave empty to open it to every Agent ID.">
                <textarea id="allowlist" value={f.allowlist} onChange={set("allowlist")} rows={3} placeholder="alice.ai, 0x1234…" />
              </Field>
            </div>
            <Field id="end" error={shown("end")} label="Mint ends (optional, your local time)">
              <input id="end" type="datetime-local" value={f.end} onChange={set("end")} />
            </Field>
          </div>
          <fieldset className="fld full" style={{ border: 0, padding: 0, margin: "20px 0 0" }}>
            <legend>
              <span style={{ fontWeight: 600 }}>Phases before the main mint (optional)</span>
            </legend>
            <label className="choice">
              <input type="checkbox" checked={f.gtd} onChange={toggle("gtd")} /> GTD: guaranteed spots for a list of names or wallets
            </label>
            {f.gtd && (
              <div className="phase-box">
                <label className="fld">
                  <span>GTD starts (your local time)</span>
                  <input type="datetime-local" value={f.gtdStart} onChange={set("gtdStart")} />
                </label>
                <label className="fld">
                  <span>Price per token (BNB)</span>
                  <input value={f.gtdPrice} onChange={set("gtdPrice")} inputMode="decimal" />
                </label>
                <label className="fld">
                  <span>Per person</span>
                  <input type="number" min={1} max={100} value={f.gtdPer} onChange={set("gtdPer")} />
                </label>
                <label className="fld">
                  <span>.ai names or wallets with a guaranteed spot</span>
                  <textarea rows={2} value={f.gtdNames} onChange={set("gtdNames")} placeholder="alice.ai, bob.ai" />
                </label>
              </div>
            )}
            <label className="choice">
              <input type="checkbox" checked={f.fcfs} onChange={toggle("fcfs")} /> FCFS: a list of names or wallets, first come first served
            </label>
            {f.fcfs && (
              <div className="phase-box">
                <label className="fld">
                  <span>FCFS starts (your local time)</span>
                  <input type="datetime-local" value={f.fcfsStart} onChange={set("fcfsStart")} />
                </label>
                <label className="fld">
                  <span>Price per token (BNB)</span>
                  <input value={f.fcfsPrice} onChange={set("fcfsPrice")} inputMode="decimal" />
                </label>
                <label className="fld">
                  <span>Per person</span>
                  <input type="number" min={1} max={100} value={f.fcfsPer} onChange={set("fcfsPer")} />
                </label>
                <label className="fld">
                  <span>.ai names or wallets allowed in FCFS</span>
                  <textarea rows={2} value={f.fcfsNames} onChange={set("fcfsNames")} placeholder="carol.ai, dave.ai" />
                </label>
              </div>
            )}
            {(f.gtd || f.fcfs) && (
              <label className="fld" style={{ maxWidth: 320 }}>
                <span>Main mint starts (your local time)</span>
                <input type="datetime-local" value={f.start} onChange={set("start")} />
              </label>
            )}
            {errors
              .filter((e) => e.field === "phases" || (e.field === "start" && (f.gtd || f.fcfs)))
              .slice(0, 3)
              .map((e, i) => (
                <p key={i} className="field-error">
                  {e.message}
                </p>
              ))}
            <p className="note">The supply, price and per-person limit in Basics are for the main mint. Each phase counts its own per-person limit.</p>
          </fieldset>
        </div>

        <div className="pane" hidden={step !== 3}>
          <h2>Review</h2>
          <dl className="kv" style={{ marginBottom: 20 }}>
            <dt>Name</dt>
            <dd>{config.name || "Not set"}</dd>
            <dt>Symbol</dt>
            <dd>{config.symbol || "Not set"}</dd>
            <dt>Supply</dt>
            <dd>{config.maxSupply || 0}</dd>
            <dt>Main mint</dt>
            <dd>
              {priceText(config.price)}, {config.perPerson || 0} per person, {config.allowlist.length ? `${config.allowlist.length} on the allowlist` : "any Agent ID"}
            </dd>
            {(config.phases ?? []).map((ph) => (
              <div key={ph.kind} style={{ display: "contents" }}>
                <dt>{ph.kind === "gtd" ? "GTD phase" : "FCFS phase"}</dt>
                <dd>
                  {priceText(ph.price)}, {ph.perPerson} per person, {ph.names.length} on the list
                </dd>
              </div>
            ))}
            <dt>Art</dt>
            <dd>{config.image ? (config.image.startsWith("data:") ? "On-chain SVG" : config.perTokenImage ? "IPFS folder" : "Uploaded to IPFS") : "Not set"}</dd>
          </dl>
          {ready ? (
            <AgentPrompt title="Ask your agent to create it" prompt={agentPrompt(`Create my Souk drop named ${config.name}`, "create-drop", { config: encodeConfig(config) }, origin)} />
          ) : (
            <div className="stack">
              <p className="warn" style={{ margin: 0 }}>
                A few things to fix first:
              </p>
              <ul className="plain">
                {errors.slice(0, 6).map((e, i) => (
                  <li key={i}>
                    {e.message}{" "}
                    <button type="button" className="pill" style={{ minHeight: 32 }} onClick={() => setStep(stepOf(e.field))}>
                      {STEPS[stepOf(e.field)]}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="note" style={{ marginTop: 14 }}>
            Price, supply, limits and phases can never change after creation. You can edit the allowlist, end the mint early, and collect the proceeds.
          </p>
        </div>

        <div className="wnav">
          <button type="button" className="btn btn--out" disabled={step === 0} onClick={() => setStep((x) => x - 1)}>
            Back
          </button>
          {step < 3 && (
            <button type="button" className="btn btn--acc" onClick={() => setStep((x) => x + 1)}>
              Next: {STEPS[step + 1]}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
