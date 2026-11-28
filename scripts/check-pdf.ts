import { mkdir, writeFile } from "node:fs/promises";
import { calculateLines } from "../src/lib/billing";
import { renderPdf, type PrintDocument } from "../src/lib/pdf";
async function main() {
  const totals = calculateLines(
    Array.from({ length: 65 }, (_, i) => ({
      id: String(i),
      description: `Application service ${i + 1} - document preparation and submission`,
      arabicDescription: `خدمة طلب رقم ${i + 1} - إعداد المستندات وتقديم الطلب`,
      category: "service",
      quantity: "1",
      unitPrice: "100",
      discount: "0",
      taxTreatment: "standard",
    })),
  );
  const doc: PrintDocument = {
    kind: "invoice",
    number: "QA-MULTIPAGE-000001",
    date: new Date(),
    supplyAt: new Date(),
    dueAt: new Date(Date.now() + 30 * 86400000),
    lines: totals.lines,
    subtotal: totals.subtotal.toFixed(2),
    discount: totals.discount.toFixed(2),
    tax: totals.tax.toFixed(2),
    total: totals.total.toFixed(2),
    terms: "Payment is due within 30 days. يرجى السداد خلال ثلاثين يوماً.",
    snapshot: {
      seller: {
        name: "Al Amal Typing Center",
        arabicName: "مركز الأمل للطباعة",
        address: "Al Karama, Dubai, United Arab Emirates",
        email: "office@example.test",
        phone: "0500000000",
        taxNumber: "100000000000003",
        footer: "Thank you for your business. شكراً لتعاملكم معنا.",
      },
      branch: { name: "Main branch", address: "Dubai", phone: "", footer: "" },
      customer: {
        name: "Example Trading Company with a Longer Business Name",
        arabicName: "شركة المثال للتجارة والخدمات العامة",
        address: "Abu Dhabi, United Arab Emirates",
        email: "accounts@example.test",
        phone: "",
        taxNumber: "100000000000004",
      },
    },
  };
  await mkdir(".data/milestone2", { recursive: true });
  await writeFile(".data/milestone2/multipage.pdf", await renderPdf(doc));
  console.log("Multi-page bilingual PDF generated for visual verification.");
}
main();
