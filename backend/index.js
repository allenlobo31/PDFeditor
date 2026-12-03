import express from "express";
import multer from "multer";
import { PDFDocument } from "pdf-lib";

const app = express();

// memoryStorage: uploads live in RAM only for the duration of the request.
// Nothing is written to disk and there is no database.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) =>
    file.mimetype === "application/pdf"
      ? cb(null, true)
      : cb(httpError(400, "Only PDF files are allowed")),
});

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

// "1-3,5,8-" -> zero-based indices in the order typed, no duplicates.
// Empty string -> null (meaning "no selection").
function parsePages(spec, total) {
  if (!spec || !spec.trim()) return null;
  const seen = new Set();
  for (const raw of spec.split(",")) {
    const part = raw.trim();
    if (!part) continue;
    let [a, b] = part.includes("-") ? part.split("-") : [part, part];
    a = a === "" ? 1 : Number(a);
    b = b === "" ? total : Number(b);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > total || a > b) {
      throw httpError(400, `Invalid page range "${part}" (document has ${total} pages)`);
    }
    for (let i = a; i <= b; i++) seen.add(i - 1);
  }
  return [...seen];
}

async function loadPdf(buffer, name) {
  try {
    return await PDFDocument.load(buffer); // throws on encrypted/corrupt files
  } catch {
    throw httpError(422, `Could not read "${name}". It may be encrypted or corrupted.`);
  }
}

// Returns page count of one PDF so the UI can validate ranges.
app.post("/api/info", upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) throw httpError(400, "No file received");
    const pdf = await loadPdf(req.file.buffer, req.file.originalname);
    res.json({ pages: pdf.getPageCount() });
  } catch (e) {
    next(e);
  }
});

// files[i] is described by plan[i] = { mode: "keep" | "delete", pages: "1-3,5" }.
// Files are merged in upload order. Empty pages string = use the whole file.
app.post("/api/process", upload.array("files", 20), async (req, res, next) => {
  try {
    const plan = JSON.parse(req.body.plan || "[]");
    const files = req.files || [];
    if (!files.length || plan.length !== files.length) {
      throw httpError(400, "Upload at least one PDF with a matching plan");
    }

    const out = await PDFDocument.create();
    for (let i = 0; i < files.length; i++) {
      const src = await loadPdf(files[i].buffer, files[i].originalname);
      const total = src.getPageCount();
      const all = Array.from({ length: total }, (_, k) => k);
      const picked = parsePages(plan[i].pages, total);

      let indices = all;
      if (picked) {
        indices =
          plan[i].mode === "delete" ? all.filter((k) => !picked.includes(k)) : picked;
      }
      if (!indices.length) continue; // everything deleted from this file

      const copied = await out.copyPages(src, indices);
      copied.forEach((p) => out.addPage(p));
    }

    if (out.getPageCount() === 0) throw httpError(400, "Result would have no pages");

    const bytes = await out.save();
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="edited.pdf"',
      "Cache-Control": "no-store",
    });
    res.send(Buffer.from(bytes));
  } catch (e) {
    next(e);
  }
});

app.use((err, req, res, next) => {
  const status = err.status || (err.code === "LIMIT_FILE_SIZE" ? 413 : 500);
  res.status(status).json({ error: status === 500 ? "Something went wrong" : err.message });
});

app.listen(3001, () => console.log("PDF tool API on http://localhost:3001"));