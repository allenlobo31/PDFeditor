import { useRef, useState } from "react";
import "./App.css";

function parseSpec(spec, total) {
  if (!spec.trim()) return { count: null, error: null };
  const seen = new Set();
  for (const raw of spec.split(",")) {
    const part = raw.trim();
    if (!part) continue;
    const bits = part.includes("-") ? part.split("-") : [part, part];
    const a = bits[0] === "" ? 1 : Number(bits[0]);
    const b = bits[1] === "" ? total : Number(bits[1]);
    if (bits.length > 2 || !Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > total || a > b) {
      return { count: null, error: `"${part}" isn't valid. Use pages between 1 and ${total}.` };
    }
    for (let i = a; i <= b; i++) seen.add(i);
  }
  return { count: seen.size, error: null };
}

function resultPages(it) {
  const { count, error } = parseSpec(it.spec, it.pages);
  if (error) return { error };
  if (count === null) return { n: it.pages };
  return { n: it.mode === "keep" ? count : it.pages - count };
}

const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");

const GUIDES = {
  merge: {
    label: "Merge PDFs",
    title: "Combine several PDFs into one",
    steps: [
      "Drop two or more PDFs into the upload box (or click it to browse).",
      "Use the ↑ and ↓ buttons to put them in the order you want. The final PDF follows the list from top to bottom.",
      "Leave the page box empty on each file to include all its pages.",
      "Click Create PDF and your merged file downloads.",
    ],
    tip: "You can mix this with the other options. For example, merge file A in full with only pages 2-4 of file B.",
  },
  keep: {
    label: "Keep only some pages",
    title: "Extract just the pages you need",
    steps: [
      "Upload your PDF.",
      "Set the mode to Keep only.",
      "Type the pages to keep, like 1-3,7. The box shows how many pages the result will have.",
      "Click Create PDF. Every other page is dropped.",
    ],
    tip: "Pages come out in the order you type them. Entering 5,1 puts page 5 before page 1.",
  },
  delete: {
    label: "Delete pages",
    title: "Remove pages you don't want",
    steps: [
      "Upload your PDF.",
      "Set the mode to Delete.",
      "Type the pages to remove, like 2,4-6.",
      "Click Create PDF. Everything else stays untouched and in the original order.",
    ],
    tip: "Your original file is never changed. You always get a new PDF to download.",
  },
};

export default function App() {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const [guide, setGuide] = useState("merge");
  const inputRef = useRef(null);

  async function addFiles(fileList) {
    setError("");
    const pdfs = [...fileList].filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (pdfs.length < fileList.length) setError("Only PDF files can be added. Other files were skipped.");
    for (const file of pdfs) {
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/info", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        setItems((prev) => [...prev, { id: crypto.randomUUID(), file, pages: data.pages, mode: "keep", spec: "" }]);
      } catch (e) {
        setError(e.message);
      }
    }
  }

  const update = (id, patch) => setItems((p) => p.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const remove = (id) => setItems((p) => p.filter((it) => it.id !== id));
  const move = (i, dir) =>
    setItems((p) => {
      const j = i + dir;
      if (j < 0 || j >= p.length) return p;
      const n = [...p];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  const results = items.map(resultPages);
  const hasError = results.some((r) => r.error);
  const totalPages = results.reduce((s, r) => s + (r.n || 0), 0);
  const canRun = items.length > 0 && !hasError && totalPages > 0 && !busy;

  async function run() {
    setBusy(true);
    setError("");
    try {
      const fd = new FormData();
      items.forEach((it) => fd.append("files", it.file));
      fd.append("plan", JSON.stringify(items.map(({ mode, spec }) => ({ mode, pages: spec }))));
      const res = await fetch("/api/process", { method: "POST", body: fd });
      if (!res.ok) throw new Error((await res.json()).error);
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement("a"), { href: url, download: "edited.pdf" });
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const g = GUIDES[guide];

  return (
    <main className="app">
      <header className="hero">
        <span className="badge">Private · nothing is stored</span>
        <h1>PDF merge &amp; page editor</h1>
        <p>Combine PDFs, keep only the pages you need, or delete the ones you don't.</p>
      </header>

      <button
        type="button"
        className={"drop" + (over ? " over" : "")}
        onClick={() => inputRef.current.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}
      >
        <strong>Drop PDFs here or click to browse</strong>
        <span>You can add multiple files. Max 50 MB each.</span>
      </button>
      <input ref={inputRef} type="file" accept="application/pdf" multiple hidden
        onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />

      <div className="list">
        {items.map((it, i) => {
          const r = results[i];
          return (
            <section key={it.id} className={"card" + (r.error ? " bad" : "")}>
              <div className="card-top">
                <div className="num">{i + 1}</div>
                <div className="name">
                  <b title={it.file.name}>{it.file.name}</b>
                  <small>{it.pages} pages · {fmtSize(it.file.size)}</small>
                </div>
                <button className="icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
                <button className="icon-btn" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Move down">↓</button>
                <button className="icon-btn del" onClick={() => remove(it.id)} aria-label="Remove file">✕</button>
              </div>

              <div className="controls">
                <div className="seg" role="group" aria-label="Mode">
                  <button className={it.mode === "keep" ? "on" : ""} onClick={() => update(it.id, { mode: "keep" })}>Keep only</button>
                  <button className={it.mode === "delete" ? "on" : ""} onClick={() => update(it.id, { mode: "delete" })}>Delete</button>
                </div>
                <input
                  className="range"
                  value={it.spec}
                  onChange={(e) => update(it.id, { spec: e.target.value })}
                  placeholder="Pages, e.g. 1-3,5,8-  (empty = all)"
                  aria-label={`Pages for ${it.file.name}`}
                />
              </div>

              {r.error ? (
                <p className="hint err">{r.error}</p>
              ) : r.n === 0 ? (
                <p className="hint err">This would remove every page of this file.</p>
              ) : (
                <p className="hint ok">
                  {it.spec.trim() ? `${r.n} of ${it.pages} pages will be included` : `All ${it.pages} pages will be included`}
                </p>
              )}
            </section>
          );
        })}
      </div>

      {error && <div className="error" role="alert">{error}</div>}

      {items.length > 0 && (
        <div className="bar">
          <div className="sum">
            <b>{items.length}</b> file{items.length > 1 ? "s" : ""} → <b>{totalPages}</b> page{totalPages !== 1 ? "s" : ""} in the result
          </div>
          <div className="actions">
            <button className="btn ghost" onClick={() => setItems([])}>Clear all</button>
            <button className="btn" onClick={run} disabled={!canRun}>
              {busy ? "Working…" : items.length > 1 ? "Merge & download" : "Create PDF"}
            </button>
          </div>
        </div>
      )}

      <section className="help">
        <h2>How to use</h2>
        <p>Pick what you want to do:</p>
        <div className="tabs" role="tablist">
          {Object.entries(GUIDES).map(([key, v]) => (
            <button key={key} role="tab" aria-selected={guide === key} className={"tab" + (guide === key ? " on" : "")} onClick={() => setGuide(key)}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="panel" role="tabpanel">
          <h3>{g.title}</h3>
          <ol>{g.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <div className="tip">💡 {g.tip}</div>
        </div>

        <table className="ranges">
          <thead><tr><th>You type</th><th>Meaning</th></tr></thead>
          <tbody>
            <tr><td><code>5</code></td><td>Page 5 only</td></tr>
            <tr><td><code>1-3</code></td><td>Pages 1, 2 and 3</td></tr>
            <tr><td><code>4-</code></td><td>Page 4 to the last page</td></tr>
            <tr><td><code>-3</code></td><td>The first 3 pages</td></tr>
            <tr><td><code>1,3,7-9</code></td><td>Pages 1, 3, 7, 8 and 9</td></tr>
            <tr><td><em>empty</em></td><td>All pages of that file</td></tr>
          </tbody>
        </table>

        <p className="privacy">
          Your files are processed in memory and sent straight back to you. They are not saved or stored, and the pages are copied as they are, nothing else in them is changed.
        </p>
      </section>
    </main>
  );
}