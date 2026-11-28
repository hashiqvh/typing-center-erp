import { createHash } from "node:crypto";
import { itemDescription } from "./catalog-lines";
import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { decimal, displayBillLines } from "./billing";
import type { BankSnapshot } from "./bank-details";
import type { BillLine } from "./billing";
export type DocumentSnapshot = {
  vatEnabled?: boolean;
  applicant?: { name: string; relationship: string };
  bank?: BankSnapshot;
  seller: {
    name: string;
    arabicName: string;
    address: string;
    email: string;
    phone: string;
    taxNumber: string;
    footer: string;
    logo?: string | null;
  };
  branch: { name: string; address: string; phone: string; footer: string };
  customer: {
    name: string;
    arabicName: string;
    address: string;
    email: string;
    phone: string;
    taxNumber: string;
  };
  allocations?: { invoiceId: string; number?: string; amount: string }[];
  originalReceipt?: string;
  method?: string;
  reference?: string;
  amount?: string;
  reason?: string;
};
export type PrintDocument = {
  paymentSummary?: { paid: string; outstanding: string };
  draft?: boolean;
  kind: string;
  number: string;
  date: Date;
  supplyAt?: Date;
  dueAt?: Date | null;
  lines?: BillLine[];
  subtotal?: string;
  discount?: string;
  overallDiscount?: string;
  tax?: string;
  total: string;
  terms?: string;
  reason?: string;
  original?: string;
  snapshot: DocumentSnapshot;
};
const escape = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const date = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "short",
    day: "2-digit",
  }).format(d);
let fonts: Promise<string> | undefined;
async function fontCss() {
  return (fonts ??= (async () => {
    const arabic = await readFile(
      path.join(process.cwd(), "assets/fonts/arabic.woff2"),
    );
    const latin = await readFile(
      path.join(process.cwd(), "assets/fonts/latin.woff2"),
    );
    return `@font-face{font-family:Noto;src:url(data:font/woff2;base64,${arabic.toString("base64")}) format('woff2');unicode-range:U+0600-06FF,U+0750-077F,U+08A0-08FF,U+FB50-FDFF,U+FE70-FEFF;}@font-face{font-family:Noto;src:url(data:font/woff2;base64,${latin.toString("base64")}) format('woff2');unicode-range:U+0000-00FF;}`;
  })());
}
export async function documentHtml(doc: PrintDocument) {
  const s = doc.snapshot;
  const displayLines = doc.lines
    ? displayBillLines(doc.lines, doc.kind)
    : undefined;
  const titles: Record<string, [string, string]> = {
    quote: ["Quotation", "عرض سعر"],
    invoice: [
      s.vatEnabled !== false && s.seller.taxNumber ? "Tax Invoice" : "Invoice",
      s.vatEnabled !== false && s.seller.taxNumber ? "فاتورة ضريبية" : "فاتورة",
    ],
    credit: [
      s.vatEnabled !== false && s.seller.taxNumber
        ? "Tax Credit Note"
        : "Credit Note",
      "إشعار دائن",
    ],
    receipt: ["Payment Receipt", "إيصال دفع"],
    refund: ["Refund Receipt", "إيصال استرداد"],
    reversal: ["Payment Reversal", "عكس الدفعة"],
  };
  const title = titles[doc.kind] ?? ["Document", "مستند"];
  const bilingual = (en: string, ar: string) =>
    `${escape(en)}<br/><span lang="ar" dir="rtl">${escape(ar)}</span>`;
  const text = (x: unknown) => escape(x).replace(/\n/g, "<br/>");
  const showLineDiscount = !!displayLines?.some((l) =>
    decimal(l.discount).gt(0),
  );
  const vatEnabled = s.vatEnabled !== false;
  const showTax = vatEnabled && (s.vatEnabled === true || doc.kind !== "quote");
  const columnCount = 4 + Number(showLineDiscount) + Number(showTax);
  const linesHtml = displayLines
    ? `<table><thead><tr><th class="description">${bilingual("Description", "الوصف")}</th><th class="num">${bilingual("Qty", "الكمية")}</th><th class="num">${bilingual("Price", "السعر")}</th>${showLineDiscount ? `<th class="num">${bilingual("Discount", "الخصم")}</th>` : ""}${showTax ? `<th class="num">${bilingual("VAT", "الضريبة")}</th>` : ""}<th class="num">${bilingual("Amount AED", "المبلغ")}</th></tr></thead><tbody>${displayLines.map((l, i) => `${l.group && (i === 0 || displayLines[i - 1].group !== l.group) ? `<tr><th colspan="${columnCount}" class="package-heading">${escape(l.group)}</th></tr>` : ""}<tr><td>${escape(itemDescription(l))}${l.arabicDescription ? `<br/><span lang="ar" dir="rtl">${escape(l.arabicDescription)}</span>` : ""}</td><td class="num">${escape(l.quantity)}</td><td class="num">${escape(l.unitPrice)}</td>${showLineDiscount ? `<td class="num">${escape(l.discount)}</td>` : ""}${showTax ? `<td class="num">${escape(l.tax)}</td>` : ""}<td class="num">${escape(l.total)}</td></tr>`).join("")}</tbody></table>`
    : "";
  return `<!doctype html><html lang="en"><head><title>${escape(doc.number)}</title><meta charset="utf-8"><style>${await fontCss()}*{box-sizing:border-box}body{font-family:Noto,Arial,sans-serif;font-size:11px;color:#25262a;line-height:1.45;margin:0}header{display:flex;justify-content:space-between;gap:20px;border-bottom:3px solid #34363a;padding-bottom:12px;margin-bottom:12px}.logo{max-height:58px;max-width:120px;object-fit:contain}h1{font-size:23px;margin:0}h2{font-size:16px;margin:4px 0}p{margin:4px 0}small{color:#646770;font-size:9px}.arabic{direction:rtl;text-align:right}header>div:last-child{text-align:right}.parties{display:flex;gap:30px;margin-bottom:12px}.parties>div{width:50%}.meta{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;background:#f5f5f6;padding:10px;margin-bottom:14px}.meta strong{display:block}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:11px}thead{display:table-header-group}tr{break-inside:avoid}th{background:#f3f4f6;text-align:left;padding:8px 5px;border-bottom:1px solid #d4d4d8}td{vertical-align:top;border-bottom:1px solid #e5e7eb;padding:8px 6px;overflow-wrap:anywhere}.num{text-align:right;font-variant-numeric:tabular-nums}.description{width:48%}.package-heading{font-size:11px;padding:9px 6px}.totals{width:300px;margin:14px 0 14px auto;break-inside:avoid}.totals>div{display:flex;justify-content:space-between;border-bottom:1px solid #e5e7eb;padding:7px 0}.total{font-size:14px;font-weight:bold;color:#34363a}.notes{white-space:normal;overflow-wrap:anywhere;break-inside:auto;margin-top:20px}footer{border-top:1px solid #e5e7eb;margin-top:16px;padding-top:8px;font-size:9px;color:#646770}.original{padding:10px;background:#f5f5f6}a{color:inherit}</style></head><body><header><div>${s.seller.logo && /^data:image\/(png|jpeg);base64,/.test(s.seller.logo) ? `<img class="logo" src="${escape(s.seller.logo)}" alt="Company logo">` : ""}<h2>${escape(s.seller.name)}</h2><p lang="ar" dir="rtl">${escape(s.seller.arabicName)}</p></div><div><h1>${doc.draft ? "Draft " : ""}${title[0]}</h1><h2 lang="ar" dir="rtl">${title[1]}</h2><strong>${escape(doc.number)}</strong></div></header><div class="parties"><div><small>${bilingual("From", "من")}</small><p>${text(s.seller.address)}</p><p>${escape(s.branch.name)}${s.branch.address ? ` · ${escape(s.branch.address)}` : ""}</p><p>${escape(s.seller.phone)} ${escape(s.seller.email)}</p>${s.vatEnabled !== false && s.seller.taxNumber ? `<p>TRN / الرقم الضريبي: ${escape(s.seller.taxNumber)}</p>` : ""}</div><div><small>${bilingual("Bill to", "إلى")}</small><h2>${escape(s.customer.name)}</h2><p lang="ar" dir="rtl">${escape(s.customer.arabicName)}</p><p>${text(s.customer.address)}</p><p>${escape(s.customer.phone)} ${escape(s.customer.email)}</p>${s.applicant ? `<p><strong>Applicant:</strong> ${escape(s.applicant.name)}</p>` : ""}${s.vatEnabled !== false && s.customer.taxNumber ? `<p>TRN / الرقم الضريبي: ${escape(s.customer.taxNumber)}</p>` : ""}</div></div><div class="meta"><div>${bilingual(doc.draft ? "Draft date" : "Issue date", "التاريخ")}<strong>${date(doc.date)}</strong></div><div>${bilingual(doc.kind === "quote" ? "Valid until" : "Due date", doc.kind === "quote" ? "صالح حتى" : "تاريخ الاستحقاق")}<strong>${doc.dueAt ? date(doc.dueAt) : "—"}</strong></div><div>${bilingual("Currency", "العملة")}<strong>AED / درهم إماراتي</strong></div>${doc.supplyAt ? `<div>${bilingual("Supply date", "تاريخ التوريد")}<strong>${date(doc.supplyAt)}</strong></div>` : ""}</div>${doc.original ? `<p class="original">Original document / المستند الأصلي: ${escape(doc.original)}</p>` : ""}
 ${doc.lines ? linesHtml : `<p><strong>Payment method / طريقة الدفع:</strong> ${escape(s.method)}</p><p><strong>Reference / المرجع:</strong> ${escape(s.reference ?? s.originalReceipt)}</p>${s.allocations?.length ? `<table><thead><tr><th>Initial allocation / التخصيص الأولي</th><th class="num">Amount AED / المبلغ</th></tr></thead><tbody>${s.allocations.map((a) => `<tr><td>${escape(a.number ?? a.invoiceId)}</td><td class="num">${escape(a.amount)}</td></tr>`).join("")}</tbody></table>` : "<p>Recorded as an unallocated payment / دفعة غير مخصصة</p>"}`}
 ${doc.paymentSummary ? `<div class="meta"><div>Payments allocated<strong>AED ${escape(doc.paymentSummary.paid)}</strong></div><div>Outstanding balance<strong>AED ${escape(doc.paymentSummary.outstanding)}</strong></div></div>` : ""}
 <div class="totals">${
   displayLines
     ? (["government", "service", "other"] as const)
         .map((kind) => {
           const amount = displayLines
             .filter((l) => l.category === kind)
             .reduce((n, l) => n.plus(l.net), decimal(0));
           return amount.gt(0)
             ? `<div><span>${kind === "government" ? "Government fees" : kind === "service" ? "Service charges" : "Other charges"}${vatEnabled ? " (excl. VAT)" : ""}</span><strong>${amount.toFixed(2)}</strong></div>`
             : "";
         })
         .join("")
     : ""
 }${
   doc.lines
     ? `<div><span>Subtotal / المجموع الفرعي</span><strong>${escape(displayLines!.reduce((sum, l) => sum.plus(l.total), decimal(0)).toFixed(2))}</strong></div><div><span>Overall discount / الخصم</span><strong>${escape(doc.overallDiscount ?? "0.00")}</strong></div>${
         vatEnabled
           ? `<div><span>Net excluding VAT</span><strong>${decimal(doc.total)
               .minus(doc.tax ?? 0)
               .toFixed(
                 2,
               )}</strong></div><div><span>VAT after discount / الضريبة</span><strong>${escape(doc.tax)}</strong></div>`
           : ""
       }`
     : ""
 }<div class="total"><span>Total / الإجمالي</span><strong>AED ${escape(doc.total)}</strong></div></div>${s.bank ? `<div class="notes" style="break-inside:avoid"><strong>Bank details / تفاصيل البنك</strong><p>${escape(s.bank.bankName)} · ${escape(s.bank.accountHolder)}</p>${s.bank.accountNumber ? `<p>Account number: ${escape(s.bank.accountNumber)}</p>` : ""}${s.bank.iban ? `<p>IBAN: ${escape(s.bank.iban)}</p>` : ""}${s.bank.swift ? `<p>SWIFT / BIC: ${escape(s.bank.swift)}</p>` : ""}</div>` : ""}${doc.reason ? `<div class="notes"><strong>Reason / السبب</strong><p>${text(doc.reason)}</p></div>` : ""}${doc.terms ? `<div class="notes"><strong>Terms / الشروط</strong><p>${text(doc.terms)}</p></div>` : ""}<footer>${text(s.branch.footer || s.seller.footer)}<p>${doc.draft ? "DRAFT — Not issued. Amounts and details may change." : "This document preserves the details recorded at issuance."} / يحتفظ هذا المستند بالتفاصيل المسجلة عند الإصدار.</p></footer></body></html>`;
}
let pdfQueue: Promise<void> = Promise.resolve();
let pdfRequests = 0;
async function generatePdf(doc: PrintDocument) {
  if (pdfRequests >= 12) throw new Error("PDF_BUSY");
  pdfRequests++;
  const previous = pdfQueue;
  let release!: () => void;
  pdfQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath:
        process.env.CHROME_PATH ??
        (process.platform === "darwin"
          ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
          : "/usr/bin/chromium"),
      headless: true,
      args: process.env.PDF_NO_SANDBOX === "true" ? ["--no-sandbox"] : [],
    });
    const page = await browser.newPage();
    await page.route("**/*", (route) => route.abort());
    await page.setContent(await documentHtml(doc), { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    return await page.pdf({
      format: "A4",
      tagged: true,
      printBackground: true,
      margin: { top: "14mm", right: "14mm", bottom: "20mm", left: "14mm" },
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate:
        '<div style="font-size:9px;text-align:center;width:100%;color:#646770"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally {
    try {
      await browser?.close();
    } finally {
      pdfRequests--;
      release();
    }
  }
}

// Reuse identical previews/downloads only after route authorization; key includes the full snapshot.
const pdfCache = new Map<
  string,
  { created: number; result: Promise<Buffer> }
>();
export async function renderPdf(doc: PrintDocument) {
  const key = createHash("sha256").update(JSON.stringify(doc)).digest("hex");
  const existing = pdfCache.get(key);
  if (existing && Date.now() - existing.created < 60000) return existing.result;
  if (existing) pdfCache.delete(key);
  if (pdfCache.size >= 12) pdfCache.delete(pdfCache.keys().next().value!);
  const result = generatePdf(doc);
  pdfCache.set(key, { created: Date.now(), result });
  try {
    return await result;
  } catch (error) {
    pdfCache.delete(key);
    throw error;
  }
}
