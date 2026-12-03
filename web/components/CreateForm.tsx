"use client";
import { useMemo, useState } from "react";
import { checkDropConfig, encodeConfig, type DropForm, type FieldError, ON_CHAIN_SVG_CAP } from "@/lib/dropConfig";
import { agentPrompt } from "@/lib/prompts";
import { AgentPrompt } from "./AgentPrompt";
import { Piece } from "./Piece";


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
    reserve: "0",
    revealable: false,
    end: "",
    allowlist: "",
    listOnly: false,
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
      ...(Number(f.reserve) > 0 ? { reserve: Number(f.reserve) } : {}),
      ...(f.revealable ? { revealable: true } : {}),
      allowlist: (f.listOnly ? f.allowlist : "")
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
        <Piece
          src={preview}
          alt={config.name || "Your drop"}
          title={config.name || "Your drop"}
          status="Draft"
          meta={`${priceText(config.price)} · ${config.maxSupply || 0} max · ${config.perPerson || 0} per person`}
        />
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
            <Field id="reserve" error={errorFor("reserve")} label="Team reserve" hint="Tokens only you can mint, free, any time. Shown publicly. 0 for none.">
              <input id="reserve" type="number" min={0} max={100000} value={f.reserve} onChange={set("reserve")} />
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
              <input type="radio" name="kind" value="collection" disabled aria-disabled="true" /> A different image per token <span className="tag" style={{ marginLeft: "auto" }}>Coming soon</span>
            </label>
          </fieldset>
          <label className="choice">
            <input type="checkbox" checked={f.revealable} onChange={(e) => setF((x) => ({ ...x, revealable: e.target.checked }))} /> Allow one reveal later (you can swap the art once, then it&apos;s locked)
          </label>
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
          <p className="micro" style={{ marginBottom: 10 }}>Public mint</p>
          <div className="seg" role="radiogroup" aria-label="Who can mint in the public mint">
            <label className="choice">
              <input type="radio" name="who" checked={!f.listOnly} onChange={() => setF((x) => ({ ...x, listOnly: false }))} /> Every Agent ID
            </label>
            <label className="choice">
              <input type="radio" name="who" checked={f.listOnly} onChange={() => setF((x) => ({ ...x, listOnly: true }))} /> Only my list
            </label>
          </div>
          {f.listOnly && (
            <Field id="allowlist" error={shown("allowlist")} label="Names or wallets" hint="Separate with commas. Everyone still needs an Agent ID.">
              <textarea id="allowlist" value={f.allowlist} onChange={set("allowlist")} rows={2} placeholder="alice.ai, bob.ai, 0x…" />
            </Field>
          )}

          <p className="micro" style={{ margin: "26px 0 10px" }}>Early access (optional)</p>
          <div className="row">
            <button type="button" className={`btn sm ${f.gtd ? "btn-a" : "btn-o"}`} aria-pressed={f.gtd} onClick={() => setF((x) => ({ ...x, gtd: !x.gtd }))}>
              {f.gtd ? "GTD added" : "+ GTD"}
            </button>
            <button type="button" className={`btn sm ${f.fcfs ? "btn-a" : "btn-o"}`} aria-pressed={f.fcfs} onClick={() => setF((x) => ({ ...x, fcfs: !x.fcfs }))}>
              {f.fcfs ? "FCFS added" : "+ FCFS"}
            </button>
          </div>
          <p className="note" style={{ marginTop: 8 }}>GTD guarantees a spot to everyone on its list. FCFS lets its list mint first, while supply lasts.</p>

          {(["gtd", "fcfs"] as const)
            .filter((k) => f[k])
            .map((k) => (
              <div className="phase-card" key={k}>
                <div className="phase-top">
                  <b>{k === "gtd" ? "GTD" : "FCFS"}</b>
                  <button type="button" className="pill" onClick={() => setF((x) => ({ ...x, [k]: false }))}>
                    Remove
                  </button>
                </div>
                <div className="phase-row">
                  <label className="fld">
                    <span>Starts</span>
                    <input type="datetime-local" value={f[`${k}Start`]} onChange={set(`${k}Start`)} />
                  </label>
                  <label className="fld">
                    <span>Price, BNB</span>
                    <input value={f[`${k}Price`]} onChange={set(`${k}Price`)} inputMode="decimal" />
                  </label>
                  <label className="fld">
                    <span>Per person</span>
                    <input type="number" min={1} max={100} value={f[`${k}Per`]} onChange={set(`${k}Per`)} />
                  </label>
                </div>
                <label className="fld">
                  <span>List</span>
                  <textarea rows={2} value={f[`${k}Names`]} onChange={set(`${k}Names`)} placeholder="alice.ai, bob.ai, 0x…" />
                </label>
              </div>
            ))}
          {(f.gtd || f.fcfs) && (
            <label className="fld" style={{ marginTop: 14, maxWidth: 300 }}>
              <span>Public mint starts</span>
              <input type="datetime-local" value={f.start} onChange={set("start")} />
            </label>
          )}
          {errors
            .filter((e) => e.field === "phases" || (e.field === "start" && (f.gtd || f.fcfs)))
            .slice(0, 2)
            .map((e, i) => (
              <p key={i} className="field-error" style={{ marginTop: 8 }}>
                {e.message}
              </p>
            ))}

          <details style={{ marginTop: 22 }}>
            <summary>End time (optional)</summary>
            <div style={{ marginTop: 10, maxWidth: 300 }}>
              <Field id="end" error={shown("end")} label="Mint ends">
                <input id="end" type="datetime-local" value={f.end} onChange={set("end")} />
              </Field>
            </div>
          </details>
        </div>

        <div className="pane" hidden={step !== 3}>
          <h2>Review</h2>
          <div className="rev-head">
            <b>{config.name || "Untitled"}</b>
            <span className="micro">{config.symbol || "NO SYMBOL"}</span>
          </div>
          <div className="facts" style={{ marginTop: 14 }}>
            <div>
              <span className="micro">Supply</span>
              <div className="v">{config.maxSupply || 0}</div>
            </div>
            <div>
              <span className="micro">Price</span>
              <div className="v">{priceText(config.price)}</div>
            </div>
            <div>
              <span className="micro">Team reserve</span>
              <div className="v">{config.reserve ?? 0}</div>
            </div>
          </div>
          <ol className="phases" style={{ marginTop: 0 }}>
            {(config.phases ?? []).map((ph) => (
              <li key={ph.kind}>
                <b>{ph.kind === "gtd" ? "GTD" : "FCFS"}</b>
                <span>
                  {ph.names.length} on the list · {priceText(ph.price)} · {ph.perPerson} each
                </span>
                <span className="note">{Number.isFinite(ph.start) ? new Date(ph.start * 1000).toLocaleString() : "No start"}</span>
              </li>
            ))}
            <li>
              <b>Public</b>
              <span>
                {config.allowlist.length ? `${config.allowlist.length} on your list` : "Every Agent ID"} · {priceText(config.price)} · {config.perPerson || 0} each
              </span>
              <span className="note">{config.start ? new Date(config.start * 1000).toLocaleString() : "Right away"}</span>
            </li>
          </ol>
          <div style={{ marginTop: 22 }}>
            {ready ? (
              <AgentPrompt title={<>Launch it</>} prompt={agentPrompt(`Create my Souk drop named ${config.name}`, "create-drop", { config: encodeConfig(config) }, origin)} />
            ) : (
              <div className="ask">
                <h3 className="ask-t">Fix first</h3>
                <ul className="plain">
                  {errors.slice(0, 6).map((e, i) => (
                    <li key={i}>
                      {e.message}{" "}
                      <button type="button" className="pill" onClick={() => setStep(stepOf(e.field))}>
                        {STEPS[stepOf(e.field)]}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <p className="note" style={{ marginTop: 14 }}>
            Price, supply, limits and phases can never change. You can still edit the list, end the mint early and collect the proceeds.
          </p>
        </div>

        <div className="wnav">
          <button type="button" className="btn btn-o" disabled={step === 0} onClick={() => setStep((x) => x - 1)}>
            Back
          </button>
          {step < 3 && (
            <button type="button" className="btn btn-a" onClick={() => setStep((x) => x + 1)}>
              Next: {STEPS[step + 1]}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
