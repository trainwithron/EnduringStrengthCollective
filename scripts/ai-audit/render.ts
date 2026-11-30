// Writes each Part A program out the way coaches really send it: typed text, messy shorthand, three spreadsheet layouts (CSV and Excel), a PDF, and Strong / Hevy exports.
import * as XLSX from "xlsx";
import { POOL, type ImportCase, type TruthDay, type TruthEx } from "./cases/import-cases";

export interface Rendered {
  kind: "text" | "pdf" | "sheet";
  text?: string;
  pdfBase64?: string;
  sheet?: Buffer;
  fileName: string;
  // the name each exercise was written as in this file (scoring: "exact" means the library name was written as is)
  writtenByKey: Record<string, string>;
}

const restLabel = (s: number | null) => (s == null ? "" : s % 60 === 0 ? `${s / 60} min` : `${s} sec`);
const restMessy = (s: number | null) => (s == null ? "" : s % 60 === 0 ? `r:${s / 60}m` : `r:${s}s`);
const dose = (e: TruthEx) => (e.timeSeconds != null ? `${e.sets} x ${e.timeSeconds} sec` : `${e.sets} x ${e.reps}`);
const doseMessy = (e: TruthEx) => (e.timeSeconds != null ? `${e.sets}x${e.timeSeconds}s` : `${e.sets}x${e.reps}`);

function nameFor(e: TruthEx, style: "clean" | "messy" | "strong"): string {
  const p = POOL[e.key];
  return style === "messy" ? p.messy : style === "strong" ? p.strong ?? p.clean : p.clean;
}
function written(c: ImportCase, style: "clean" | "messy" | "strong"): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of c.days) for (const e of d.exercises) out[e.key] = nameFor(e, style);
  return out;
}
const daysOf = (c: ImportCase, week: number) => c.days.filter((d) => d.week === week);

// ---- text ----
function cleanText(c: ImportCase): string {
  const lines: string[] = [`${c.title.replace(/^[^:]+: /, "")}`, ""];
  for (let w = 1; w <= c.weeks; w++) {
    lines.push(`Week ${w}`);
    for (const d of daysOf(c, w)) {
      lines.push(`Day ${d.day} - ${d.title}`);
      d.exercises.forEach((e, i) => {
        const parts = [dose(e)];
        if (e.restSec != null) parts.push(`rest ${restLabel(e.restSec)}`);
        if (e.rpe != null) parts.push(`RPE ${e.rpe}`);
        lines.push(`${i + 1}. ${nameFor(e, "clean")}: ${parts.join(", ")}${e.note ? `. Note: ${e.note}` : ""}`);
      });
      lines.push("");
    }
  }
  return lines.join("\n");
}

function messyLine(e: TruthEx, idx: number, letterFor: (i: number) => string): string {
  const bits = [`${letterFor(idx)}) ${nameFor(e, "messy")} ${doseMessy(e)}`];
  if (e.rpe != null) bits.push(`@RPE${e.rpe}`);
  if (e.restSec != null) bits.push(restMessy(e.restSec));
  if (e.note) bits.push(`(${e.note})`);
  return bits.join(" ");
}
// "A) B1) B2) C) D)" style labels: a superset pair shares a letter.
function letters(d: TruthDay): (i: number) => string {
  const labels: string[] = [];
  let letter = 0;
  d.exercises.forEach((e, i) => {
    if (e.superset) {
      const n = e.superset.slice(1);
      if (n === "1") letter++;
      labels[i] = `${String.fromCharCode(64 + letter)}${n}`;
    } else {
      letter++;
      labels[i] = String.fromCharCode(64 + letter);
    }
  });
  return (i) => labels[i];
}

function messyText(c: ImportCase): string {
  const lines: string[] = [];
  const blocks: { from: number; to: number; label?: string }[] = c.blocks ?? Array.from({ length: c.weeks }, (_, i) => ({ from: i + 1, to: i + 1 }));
  for (const b of blocks) {
    const head = b.from === b.to ? `WK ${b.from}` : `WKS ${b.from}-${b.to}`;
    lines.push(`${head}${b.label === "deload" ? " DELOAD" : b.from !== b.to ? " (same each wk, add load when you can)" : ""}`);
    for (const d of daysOf(c, b.from)) {
      lines.push(`D${d.day} ${d.title.toUpperCase()}`);
      const L = letters(d);
      d.exercises.forEach((e, i) => lines.push(messyLine(e, i, L)));
      lines.push("");
    }
  }
  return lines.join("\n");
}

// ---- spreadsheets ----
function sheetRows(c: ImportCase): string[][] {
  const fmt = c.format.replace(/^(csv|xlsx)-/, "");
  if (fmt === "a") {
    const rows = [["Week", "Day", "Exercise", "Sets", "Reps", "Rest", "RPE", "Notes"]];
    for (const d of c.days)
      for (const e of d.exercises)
        rows.push([`Week ${d.week}`, `Day ${d.day} - ${d.title}`, nameFor(e, "clean"), String(e.sets), e.timeSeconds != null ? `${e.timeSeconds} sec` : e.reps ?? "", restLabel(e.restSec), e.rpe != null ? String(e.rpe) : "", e.note ?? ""]);
    return rows;
  }
  if (fmt === "b") {
    const rows = [["Session", "Movement", "Prescription", "Rest", "Notes"]];
    for (const d of c.days)
      for (const e of d.exercises) rows.push([`W${d.week} D${d.day}`, nameFor(e, "clean"), e.timeSeconds != null ? `${e.sets}x${e.timeSeconds}s` : `${e.sets}x${e.reps}`, restLabel(e.restSec), [e.rpe != null ? `RPE ${e.rpe}` : "", e.note ?? ""].filter(Boolean).join("; ")]);
    return rows;
  }
  // c: one row per set, the way a lot of coaches' tracking sheets are laid out
  const rows = [["Week", "Day", "Exercise", "Set", "Reps", "Load"]];
  for (const d of c.days)
    for (const e of d.exercises)
      for (let s = 1; s <= e.sets; s++) rows.push([String(d.week), String(d.day), nameFor(e, "clean"), String(s), e.timeSeconds != null ? `${e.timeSeconds}s` : e.reps ?? "", ""]);
  return rows;
}
const toCsv = (rows: string[][]) => rows.map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\n") + "\n";
function toXlsx(rows: string[][]): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Program");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

// ---- app exports (logged sets) ----
function strongCsv(c: ImportCase): string {
  const rows = [["Date", "Workout Name", "Duration", "Exercise Name", "Set Order", "Weight", "Reps", "Distance", "Seconds", "Notes", "Workout Notes", "RPE"]];
  for (const d of c.days) {
    const date = new Date(Date.UTC(2026, 10, 2 + (d.week - 1) * 7 + (d.day - 1) * 2, 14, 0));
    const stamp = date.toISOString().slice(0, 19).replace("T", " ");
    for (const e of d.exercises)
      for (let s = 1; s <= e.sets; s++) rows.push([stamp, d.title, "55m", nameFor(e, "strong"), String(s), e.timeSeconds != null ? "0" : "95", e.timeSeconds != null ? "0" : e.reps ?? "", "0", e.timeSeconds != null ? String(e.timeSeconds) : "0", "", "", ""]);
  }
  return toCsv(rows);
}
function hevyCsv(c: ImportCase): string {
  const rows = [["title", "start_time", "end_time", "description", "exercise_title", "superset_id", "exercise_notes", "set_index", "set_type", "weight_lbs", "reps", "distance_miles", "duration_seconds", "rpe"]];
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  for (const d of c.days) {
    const date = new Date(Date.UTC(2026, 10, 2 + (d.week - 1) * 7 + (d.day - 1) * 2, 14, 0));
    const stamp = `${date.getUTCDate()} ${month[date.getUTCMonth()]} ${date.getUTCFullYear()}, 07:00`;
    const endStamp = `${date.getUTCDate()} ${month[date.getUTCMonth()]} ${date.getUTCFullYear()}, 08:00`;
    for (const e of d.exercises)
      for (let s = 0; s < e.sets; s++) rows.push([d.title, stamp, endStamp, "", nameFor(e, "strong"), "", "", String(s), "normal", e.timeSeconds != null ? "" : "95", e.timeSeconds != null ? "" : e.reps ?? "", "", e.timeSeconds != null ? String(e.timeSeconds) : "", ""]);
  }
  return toCsv(rows);
}

// ---- a typed PDF (real text inside, like an export from Word or Google Docs), made by hand ----
export function makePdf(text: string): Buffer {
  const lines = text.split("\n").map((l) => l.replace(/[^\x20-\x7e]/g, "-"));
  const perPage = 58;
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(body);
    return objects.length;
  };
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const pageIds: number[] = [];
  // the font is object 1, each page two more (its content and the page), then the page list
  const pagesId = 1 + pages.length * 2 + 1;
  for (const pg of pages) {
    const stream = ["BT", "/F1 10 Tf", "13 TL", "50 790 Td", ...pg.map((l) => `(${esc(l)}) Tj T*`), "ET"].join("\n");
    const content = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  const pagesObj = add(`<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);
  if (pagesObj !== pagesId) throw new Error("pdf object numbering");
  const catalog = add(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`);
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

export function render(c: ImportCase): Rendered {
  const slug = c.title.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40);
  switch (c.format) {
    case "text":
      return { kind: "text", text: cleanText(c), fileName: `${slug}.txt`, writtenByKey: written(c, "clean") };
    case "messy":
      return { kind: "text", text: messyText(c), fileName: `${slug}.txt`, writtenByKey: written(c, "messy") };
    case "pdf":
      return { kind: "pdf", pdfBase64: makePdf(cleanText(c)).toString("base64"), text: cleanText(c), fileName: `${slug}.pdf`, writtenByKey: written(c, "clean") };
    case "pdf-messy":
      return { kind: "pdf", pdfBase64: makePdf(messyText(c)).toString("base64"), text: messyText(c), fileName: `${slug}.pdf`, writtenByKey: written(c, "messy") };
    case "csv-a":
    case "csv-b":
    case "csv-c":
      return { kind: "sheet", sheet: Buffer.from(toCsv(sheetRows(c)), "utf8"), fileName: `${slug}.csv`, writtenByKey: written(c, "clean") };
    case "xlsx-a":
    case "xlsx-b":
    case "xlsx-c":
      return { kind: "sheet", sheet: toXlsx(sheetRows(c)), fileName: `${slug}.xlsx`, writtenByKey: written(c, "clean") };
    case "strong":
      return { kind: "sheet", sheet: Buffer.from(strongCsv(c), "utf8"), fileName: "strong_workouts.csv", writtenByKey: written(c, "strong") };
    case "hevy":
      return { kind: "sheet", sheet: Buffer.from(hevyCsv(c), "utf8"), fileName: "workout_data.csv", writtenByKey: written(c, "strong") };
  }
}
