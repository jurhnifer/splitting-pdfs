/* global PDFLib, JSZip, saveAs */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const state = {
  file: null,
  bytes: null,
  pageCount: 0,
};

function setStatus(text, kind = "default") {
  const el = $("#statusLine");
  el.textContent = text;
  el.classList.remove("error", "ok");
  if (kind === "error") el.classList.add("error");
  if (kind === "ok") el.classList.add("ok");
}

function setProgress(pct, visible) {
  const wrap = $("#progressWrap");
  const bar = $("#progressBar");
  if (visible) {
    wrap.hidden = false;
    bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  } else {
    wrap.hidden = true;
    bar.style.width = "0%";
  }
}

function mode() {
  return $$('input[name="mode"]').find((r) => r.checked)?.value ?? "extract";
}

function sanitizeFilename(name) {
  const base = (name || "document.pdf").replace(/\.[^/.]+$/, "");
  return base.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").slice(0, 120);
}

function parseRanges(rangeText, pageCount) {
  const text = (rangeText ?? "").trim();
  if (!text) return [];

  const parts = text.split(",").map((p) => p.trim()).filter(Boolean);
  const pages = [];

  for (const part of parts) {
    const m = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) throw new Error(`Invalid token: "${part}" (use like 1, 2-4, 8)`);
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : start;

    if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error(`Invalid number in "${part}"`);
    if (start < 1 || end < 1) throw new Error(`Pages start at 1 ("${part}")`);
    if (start > pageCount || end > pageCount)
      throw new Error(`"${part}" exceeds page count (${pageCount})`);

    const lo = Math.min(start, end);
    const hi = Math.max(start, end);
    for (let p = lo; p <= hi; p++) pages.push(p);
  }

  // remove duplicates, keep order
  const seen = new Set();
  return pages.filter((p) => (seen.has(p) ? false : (seen.add(p), true)));
}

async function readFileBytes(file) {
  return new Uint8Array(await file.arrayBuffer());
}

async function loadPdf(bytes) {
  if (!window.PDFLib?.PDFDocument) {
    throw new Error("PDF library not loaded. Check your internet connection (CDN).");
  }
  const pdfDoc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  return pdfDoc;
}

function updateUiEnabled() {
  const hasFile = Boolean(state.file && state.bytes);
  $("#runBtn").disabled = !hasFile;
  $("#resetBtn").disabled = !hasFile;

  const isExtract = mode() === "extract";
  $("#rangeRow").style.display = isExtract ? "block" : "none";
  $("#runBtn").textContent = isExtract ? "Extract pages" : "Split to ZIP";
}

function resetAll() {
  state.file = null;
  state.bytes = null;
  state.pageCount = 0;

  $("#fileInput").value = "";
  $("#fileMeta").hidden = true;
  $("#fileName").textContent = "—";
  $("#pageCount").textContent = "—";
  $("#rangeInput").value = "";

  setProgress(0, false);
  setStatus("Choose a PDF to begin.");
  updateUiEnabled();
}

async function onFilePicked(file) {
  if (!file) return;
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    setStatus("That doesn't look like a PDF. Please choose a .pdf file.", "error");
    return;
  }

  setProgress(10, true);
  setStatus("Reading file…");

  state.file = file;
  state.bytes = await readFileBytes(file);

  setProgress(40, true);
  setStatus("Loading PDF…");

  const pdfDoc = await loadPdf(state.bytes);
  state.pageCount = pdfDoc.getPageCount();

  $("#fileMeta").hidden = false;
  $("#fileName").textContent = file.name;
  $("#pageCount").textContent = String(state.pageCount);

  setProgress(0, false);
  setStatus("Ready.", "ok");
  updateUiEnabled();
}

async function extractSelectedPages() {
  const isExtract = mode() === "extract";
  if (!isExtract) return;

  const rangeText = $("#rangeInput").value;
  const pages1Based = parseRanges(rangeText, state.pageCount);
  if (pages1Based.length === 0) throw new Error("Enter pages to extract (e.g. 1-3,5).");

  setProgress(10, true);
  setStatus(`Extracting ${pages1Based.length} page(s)…`);

  const src = await loadPdf(state.bytes);
  const out = await PDFLib.PDFDocument.create();

  const indices0 = pages1Based.map((p) => p - 1);
  const copied = await out.copyPages(src, indices0);
  copied.forEach((p) => out.addPage(p));

  setProgress(75, true);
  setStatus("Saving new PDF…");

  const outBytes = await out.save();
  const base = sanitizeFilename(state.file?.name);
  const name = `${base}-extract-${pages1Based.join("_")}.pdf`.slice(0, 180);
  saveAs(new Blob([outBytes], { type: "application/pdf" }), name);

  setProgress(0, false);
  setStatus("Download ready.", "ok");
}

async function splitToZip() {
  const isSplit = mode() === "split";
  if (!isSplit) return;

  if (!window.JSZip) throw new Error("ZIP library not loaded. Check your internet connection (CDN).");
  if (!window.saveAs) throw new Error("Download helper not loaded. Check your internet connection (CDN).");

  const base = sanitizeFilename(state.file?.name);
  const zip = new JSZip();

  setProgress(5, true);
  setStatus(`Splitting ${state.pageCount} page(s)…`);

  const src = await loadPdf(state.bytes);

  for (let i = 0; i < state.pageCount; i++) {
    const pageNum = i + 1;
    const one = await PDFLib.PDFDocument.create();
    const [p] = await one.copyPages(src, [i]);
    one.addPage(p);
    const bytes = await one.save();
    zip.file(`${base}-page-${String(pageNum).padStart(3, "0")}.pdf`, bytes);

    const pct = 5 + Math.round(((i + 1) / state.pageCount) * 80);
    setProgress(pct, true);
    if ((i + 1) % 5 === 0 || i === state.pageCount - 1) {
      setStatus(`Split ${i + 1}/${state.pageCount}…`);
      // yield to UI
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  setProgress(90, true);
  setStatus("Creating ZIP…");

  const zipBlob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
  setProgress(100, true);
  setStatus("Downloading ZIP…");

  saveAs(zipBlob, `${base}-split.zip`);
  setProgress(0, false);
  setStatus("Download ready.", "ok");
}

async function onRun() {
  if (!state.file || !state.bytes) return;
  setStatus("Working…");

  try {
    if (mode() === "extract") await extractSelectedPages();
    else await splitToZip();
  } catch (err) {
    setProgress(0, false);
    setStatus(err?.message ? String(err.message) : "Something went wrong.", "error");
  }
}

function wireDragDrop() {
  const dz = $("#dropZone");

  const setDrag = (on) => dz.classList.toggle("dragover", on);

  dz.addEventListener("dragover", (e) => {
    e.preventDefault();
    setDrag(true);
  });
  dz.addEventListener("dragleave", () => setDrag(false));
  dz.addEventListener("drop", async (e) => {
    e.preventDefault();
    setDrag(false);
    const file = e.dataTransfer?.files?.[0];
    try {
      await onFilePicked(file);
    } catch (err) {
      setProgress(0, false);
      setStatus(err?.message ? String(err.message) : "Failed to load PDF.", "error");
    }
  });

  dz.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      $("#fileInput").click();
    }
  });
}

function wireEvents() {
  $("#fileInput").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    try {
      await onFilePicked(file);
    } catch (err) {
      setProgress(0, false);
      setStatus(err?.message ? String(err.message) : "Failed to load PDF.", "error");
    }
  });

  $$('input[name="mode"]').forEach((r) =>
    r.addEventListener("change", () => {
      updateUiEnabled();
      setStatus("Ready.", "ok");
    }),
  );

  $("#rangeInput").addEventListener("input", () => {
    if (!state.pageCount) return;
    try {
      const pages = parseRanges($("#rangeInput").value, state.pageCount);
      if (pages.length) setStatus(`Will extract ${pages.length} page(s).`, "ok");
      else setStatus("Enter pages to extract (e.g. 1-3,5).");
    } catch (err) {
      setStatus(err?.message ? String(err.message) : "Invalid selection.", "error");
    }
  });

  $("#runBtn").addEventListener("click", onRun);
  $("#resetBtn").addEventListener("click", resetAll);

  wireDragDrop();
}

window.addEventListener("DOMContentLoaded", () => {
  wireEvents();
  resetAll();
});

