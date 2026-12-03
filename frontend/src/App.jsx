import { useState } from "react";

export default function App() {
  const [items, setItems] = useState([]); // { id, file, pages, mode, spec }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function addFiles(fileList) {
    setError("");
    for (const file of fileList) {
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/info", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        setItems((prev) => [
          ...prev,
          { id: crypto.randomUUID(), file, pages: data.pages, mode: "keep", spec: "" },
        ]);
      } catch (e) {
        setError(e.message);
      }
    }
  }

  const update = (id, patch) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const remove = (id) => setItems((prev) => prev.filter((it) => it.id !== id));
  const move = (i, dir) =>
    setItems((prev) => {
      const j = i + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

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

  return (
    <main style={{ maxWidth: 720, margin: "2rem auto", padding: "0 1rem", fontFamily: "system-ui" }}>
      <h1>PDF page tool</h1>
      <p>Merge PDFs, keep only chosen pages, or delete pages. Files are processed in memory and never stored.</p>

      <input type="file" accept="application/pdf" multiple onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />

      {items.map((it, i) => (
        <section key={it.id} style={{ border: "1px solid #ccc", borderRadius: 8, padding: 12, marginTop: 12 }}>
          <strong>{it.file.name}</strong> ({it.pages} pages)
          <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <select value={it.mode} onChange={(e) => update(it.id, { mode: e.target.value })}>
              <option value="keep">Keep only pages</option>
              <option value="delete">Delete pages</option>
            </select>
            <input
              value={it.spec}
              onChange={(e) => update(it.id, { spec: e.target.value })}
              placeholder="e.g. 1-3,5,8-  (empty = all pages)"
              style={{ flex: 1, minWidth: 200 }}
            />
            <button onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
            <button onClick={() => move(i, 1)} disabled={i === items.length - 1}>↓</button>
            <button onClick={() => remove(it.id)}>Remove</button>
          </div>
        </section>
      ))}

      {error && <p role="alert" style={{ color: "crimson" }}>{error}</p>}

      <button onClick={run} disabled={!items.length || busy} style={{ marginTop: 16 }}>
        {busy ? "Working…" : "Create PDF"}
      </button>
    </main>
  );
}