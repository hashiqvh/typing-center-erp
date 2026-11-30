import { cleanupFinance } from "../finance-cleanup";
import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { hashPassword } from "../../src/lib/crypto";
import { presets } from "../../src/lib/permissions";
test.describe.configure({ mode: "serial" });
const root = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DIRECT_DATABASE_URL }),
});
const suffix = randomUUID().slice(0, 8),
  password = `Secure-${randomUUID()}`;
let ownerPassword = password;
let tenantId = "",
  planId = "",
  ownerId = "",
  branchId = "",
  otherBranch = "",
  customerId = "",
  serviceId = "",
  invoiceId = "",
  receiptId = "",
  assetId = "";
const email = `ops-browser-${suffix}@example.test`,
  staffEmail = `ops-staff-${suffix}@example.test`;
test.beforeAll(async () => {
  const p = await root.plan.create({
    data: {
      name: `Ops Browser ${suffix}`,
      monthlyPrice: 99,
      maxBranches: 5,
      maxUsers: 10,
      storageMb: 20,
    },
  });
  planId = p.id;
  const t = await root.tenant.create({
    data: {
      name: "Al Amal Typing Center",
      arabicName: "مركز الأمل للطباعة",
      slug: `ops-browser-${suffix}`,
      planId,
      address: "Al Karama, Dubai, UAE",
      taxNumber: "100000000000003",
      vatEnabled: true,
      renewsAt: new Date(Date.now() + 86400000),
    },
  });
  tenantId = t.id;
  branchId = (
    await root.branch.create({ data: { tenantId, name: "Main", code: "MAIN" } })
  ).id;
  otherBranch = (
    await root.branch.create({
      data: { tenantId, name: "Other branch", code: "OTHER" },
    })
  ).id;
  for (const [name, permissions] of Object.entries(presets))
    await root.role.create({
      data: { tenantId, name, permissions, owner: name === "Owner" },
    });
  for (const [mail, name, roleName] of [
    [email, "Amina", "Owner"],
    [staffEmail, "Staff", "Typing staff"],
  ]) {
    const u = await root.user.create({
      data: { email: mail, name, password: hashPassword(password) },
    });
    const role = await root.role.findUniqueOrThrow({
      where: { tenantId_name: { tenantId, name: roleName } },
    });
    await root.membership.create({
      data: { tenantId, userId: u.id, roleId: role.id, branchIds: [branchId] },
    });
    if (roleName === "Owner") ownerId = u.id;
  }
});
test.afterAll(async () => {
  const assets = await root.asset.findMany({ where: { tenantId } });
  await root.$transaction(async (tx) => {
    await cleanupFinance(tx, tenantId);
    await tx.operation.deleteMany({ where: { tenantId } });
    await tx.paymentAdjustment.deleteMany({ where: { tenantId } });
    await tx.allocation.deleteMany({ where: { tenantId } });
    await tx.receipt.deleteMany({ where: { tenantId } });
    await tx.jobEvent.deleteMany({ where: { tenantId } });
    await tx.asset.deleteMany({ where: { tenantId } });
    await tx.job.deleteMany({ where: { tenantId } });
    await tx.bill.deleteMany({ where: { tenantId } });
    await tx.documentSequence.deleteMany({ where: { tenantId } });
    await tx.servicePrice.deleteMany({ where: { tenantId } });
    await tx.applicationWorkflow.deleteMany({ where: { tenantId } });
    await tx.service.deleteMany({ where: { tenantId } });
    await tx.package.deleteMany({ where: { tenantId } });
    await tx.applicant.deleteMany({ where: { tenantId } });
    await tx.customer.deleteMany({ where: { tenantId } });
    await tx.audit.deleteMany({ where: { tenantId } });
    await tx.membership.deleteMany({ where: { tenantId } });
    await tx.role.deleteMany({ where: { tenantId } });
    await tx.branch.deleteMany({ where: { tenantId } });
    await tx.tenant.delete({ where: { id: tenantId } });
    await tx.plan.delete({ where: { id: planId } });
    await tx.user.deleteMany({ where: { email: { in: [email, staffEmail] } } });
  });
  if (!process.env.S3_BUCKET)
    for (const a of assets)
      await rm(
        path.join(
          process.env.PRIVATE_STORAGE_DIR ?? ".data/uploads",
          a.storageKey,
        ),
        { force: true },
      );
  await root.$disconnect();
});
async function login(
  page: import("@playwright/test").Page,
  mail = email,
  secret = mail === email ? ownerPassword : password,
) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(mail);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(
    (url) =>
      url.pathname === "/workspaces" ||
      /\/t\/[^/]+\/overview$/.test(url.pathname),
  );
}
async function followSaved(
  page: import("@playwright/test").Page,
  section?: string,
) {
  await page.waitForURL(
    (url) =>
      !!url.searchParams.get("id") &&
      url.searchParams.get("id") !== "new" &&
      !url.searchParams.has("edit") &&
      (!section || url.pathname.endsWith(`/${section}`)),
  );
  return new URL(page.url()).searchParams.get("id")!;
}
test("customer → service → quotation → invoice → payment, private upload, jobs and PDFs", async ({
  page,
}) => {
  await login(page);
  await page.goto(`/t/${tenantId}/customers?id=new`);
  await page
    .getByLabel("Name as per passport", { exact: true })
    .fill("Sara Ahmed");
  await page.getByLabel("Arabic name", { exact: true }).fill("سارة أحمد");
  await page.getByLabel("Address", { exact: true }).fill("Deira, Dubai");
  await page.getByLabel("Phone", { exact: true }).fill("0501234567");
  await page.getByRole("button", { name: "Create customer" }).click();
  customerId = await followSaved(page);
  await page.getByLabel("Document", { exact: true }).setInputFiles({
    name: "passport-sample.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6tq8AAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await page.locator('input[name="expiresAt"]').fill("2026-12-01");
  await page.getByRole("button", { name: "Upload document" }).click();
  await expect(
    page.getByRole("link", { name: "passport-sample.png ↓" }),
  ).toBeVisible();
  assetId = (await root.asset.findFirstOrThrow({ where: { tenantId } })).id;
  expect(
    (await page.request.get(`/t/${tenantId}/files/${assetId}`)).status(),
  ).toBe(200);
  await page
    .getByRole("link", { name: "Service locations", exact: true })
    .click();
  await page.getByLabel("Location name", { exact: true }).fill("Ajman");
  await page
    .getByRole("button", { name: "Save location", exact: true })
    .click();
  await expect(page.getByLabel("Location name", { exact: true })).toHaveValue(
    "",
  );
  await expect(
    page.getByLabel("Location to edit", { exact: true }),
  ).toHaveValue("");
  await expect(
    page.getByRole("cell", { name: "Ajman", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".invite-link")).toHaveCount(0);
  // Failed saves must retain the entered name.
  await page.getByLabel("Location name", { exact: true }).fill("Ajman");
  await page
    .getByRole("button", { name: "Save location", exact: true })
    .click();
  await expect(
    page.locator("#service-locations").getByRole("alert"),
  ).toContainText("already exists");
  await expect(page.getByLabel("Location name", { exact: true })).toHaveValue(
    "Ajman",
  );
  await page.getByLabel("Location name", { exact: true }).fill("Dubai");
  await page
    .getByRole("button", { name: "Save location", exact: true })
    .click();
  await expect(page.getByLabel("Location name", { exact: true })).toHaveValue(
    "",
  );
  await expect(
    page.getByRole("cell", { name: "Dubai", exact: true }),
  ).toBeVisible();

  await page
    .getByRole("link", { name: "Service categories", exact: true })
    .click();
  await page.getByLabel("Category name", { exact: true }).fill("Visa");
  await page
    .getByRole("button", { name: "Save category", exact: true })
    .click();
  await expect(page.getByLabel("Category name", { exact: true })).toHaveValue(
    "",
  );
  await expect(
    page.getByLabel("Category to edit", { exact: true }),
  ).toHaveValue("");
  await expect(page.getByLabel("Parent category", { exact: true })).toHaveValue(
    "",
  );
  await expect(page.locator(".invite-link")).toHaveCount(0);
  await page.getByLabel("Category name", { exact: true }).fill("Employment");
  await page
    .getByLabel("Parent category", { exact: true })
    .selectOption({ label: "Visa" });
  await page
    .getByRole("button", { name: "Save category", exact: true })
    .click();
  await expect(page.getByLabel("Category name", { exact: true })).toHaveValue(
    "",
  );
  await expect(
    page.getByLabel("Category to edit", { exact: true }),
  ).toHaveValue("");
  await expect(page.getByLabel("Parent category", { exact: true })).toHaveValue(
    "",
  );
  await expect(page.locator(".invite-link")).toHaveCount(0);

  await page
    .getByLabel("Category name", { exact: true })
    .fill("Temporary category");
  await page
    .getByRole("button", { name: "Save category", exact: true })
    .click();
  const temporaryRow = page.getByRole("row").filter({
    has: page.getByRole("cell", { name: "Temporary category", exact: true }),
  });
  await expect(temporaryRow).toBeVisible();
  page.once("dialog", (dialog) => dialog.dismiss());
  await temporaryRow
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(temporaryRow).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await temporaryRow
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(temporaryRow).toHaveCount(0);
  const parentRow = page
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: "Visa", exact: true }) })
    .filter({
      has: page.getByRole("cell", { name: "Top level", exact: true }),
    });
  page.once("dialog", (dialog) => dialog.accept());
  await parentRow.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(parentRow.getByRole("alert")).toContainText("subcategories");
  await page.goto(`/t/${tenantId}/services?id=new`);
  await expect(
    page.getByRole("button", { name: "Save location", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save category", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Service name", { exact: true }).fill("Visa renewal");
  await page.getByLabel("Arabic service name").fill("تجديد التأشيرة");
  await page
    .getByLabel("Category", { exact: true })
    .selectOption({ label: "Visa / Employment" });
  await page.getByLabel("Government fee (AED)", { exact: true }).fill("200");
  await page.getByLabel("Service charge (AED)", { exact: true }).fill("100");
  await page
    .getByLabel("Document checklist (one requirement per line)")
    .fill("Passport");
  await page.getByRole("button", { name: "Create service" }).click();
  await expect(page).toHaveURL(`/t/${tenantId}/services`);
  await expect(
    page.getByRole("heading", { name: "All records", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Filter by category").selectOption({ label: "Visa" });
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("link", { name: /Visa renewal/ })).toBeVisible();
  await page.getByLabel("Search records").fill("unmatched service");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("link", { name: /Visa renewal/ })).toHaveCount(0);
  await expect(page.getByLabel("Filter by category")).toHaveValue(/.+/);
  await page.getByLabel("Search records").fill("");
  await page
    .getByLabel("Filter by category")
    .selectOption({ label: "Visa / Employment" });
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const serviceLink = page.getByRole("link", { name: /Visa renewal/ });
  await expect(serviceLink).toBeVisible();
  serviceId = new URL(
    (await serviceLink.getAttribute("href"))!,
    "http://localhost",
  ).searchParams.get("id")!;

  await page.goto(`/t/${tenantId}/services?id=new`);
  await page
    .getByLabel("Service name", { exact: true })
    .fill("Employment package");
  await page
    .getByLabel("Service location", { exact: true })
    .selectOption({ label: "Ajman" });
  await page
    .getByLabel("Category", { exact: true })
    .selectOption({ label: "Visa / Employment" });
  await page
    .getByLabel("Service type", { exact: true })
    .selectOption("package");
  await page
    .getByRole("button", { name: "Add package item", exact: true })
    .click();
  await page
    .getByLabel("Package item 1 name", { exact: true })
    .fill("Entry permit");
  await page.getByLabel("Package item 1 amount", { exact: true }).fill("400");
  await page
    .getByRole("button", { name: "Add package item", exact: true })
    .click();
  await page.getByLabel("Package item 2 name", { exact: true }).fill("Medical");
  await page.getByLabel("Package item 2 amount", { exact: true }).fill("300");
  await expect(
    page.getByText(
      "Subtotal AED 700.00 · Included VAT AED 33.34 · Total AED 700.00",
    ),
  ).toBeVisible();
  await expect(
    page.getByLabel("Estimated amount (subtotal, AED)", { exact: true }),
  ).toHaveValue("700.00");
  await expect(
    page.getByLabel("Estimated cost (AED)", { exact: true }),
  ).toBeHidden();
  await page
    .getByRole("button", { name: "Create service", exact: true })
    .click();
  await expect(page).toHaveURL(`/t/${tenantId}/services`);
  await page.getByRole("link", { name: /Employment package/ }).click();
  await page.waitForURL((url) => url.searchParams.has("id"));
  const packageId = new URL(page.url()).searchParams.get("id")!;
  await expect(
    page.getByRole("heading", { name: "Included services", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Medical", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save service", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Edit service", exact: true }).click();
  await expect(
    page.getByLabel("Package item 2 name", { exact: true }),
  ).toHaveValue("Medical");
  await page.getByRole("button", { name: "Save service", exact: true }).click();
  await expect(page).toHaveURL(`/t/${tenantId}/services`);
  await expect(
    page.getByRole("link", { name: /Employment package/ }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/quotations?id=new`);
  await selectService(page, packageId);
  await page.getByRole("button", { name: "Add service", exact: true }).click();
  await expect(page.getByLabel("Line 1 description")).toHaveValue(
    "Entry permit",
  );
  await expect(page.getByLabel("Line 2 description")).toHaveValue("Medical");
  await page.screenshot({
    path: ".data/milestone3/package-quotation.png",
    fullPage: true,
  });
  await page.goto(`/t/${tenantId}/quotations?id=new`);
  await selectCustomer(page, customerId);
  await page.getByLabel("Branch", { exact: true }).selectOption(branchId);
  await selectService(page, serviceId);
  await page.getByRole("button", { name: "Add service", exact: true }).click();
  await expect(page.getByLabel("Line 1 description")).toHaveValue(
    "Government fee",
  );
  await page.getByRole("button", { name: "Save draft" }).click();
  const quoteId = await followSaved(page);
  await page
    .getByRole("button", { name: "Issue quotation", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "MAIN-QUO-000001" }),
  ).toBeVisible();
  await page.getByLabel("Quotation status").selectOption("accepted");
  await page.getByRole("button", { name: "Update status" }).click();
  await page.getByRole("button", { name: "Convert to invoice" }).click();
  invoiceId = await followSaved(page, "invoices");
  expect(new URL(page.url()).pathname).toContain("/invoices");
  await page
    .getByLabel("Payment status", { exact: true })
    .selectOption("false");
  await page
    .getByRole("button", { name: "Issue invoice", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "MAIN-INV-000001" }),
  ).toBeVisible();
  await mkdir(".data/milestone2", { recursive: true });
  const invoicePdf = await page.request.get(
    `/t/${tenantId}/print/bill/${invoiceId}`,
  );
  expect(invoicePdf.status()).toBe(200);
  expect(invoicePdf.headers()["content-type"]).toContain("application/pdf");
  await writeFile(".data/milestone2/invoice.pdf", await invoicePdf.body());
  const quotePdf = await page.request.get(
    `/t/${tenantId}/print/bill/${quoteId}`,
  );
  expect(quotePdf.status()).toBe(200);
  await writeFile(".data/milestone2/quotation.pdf", await quotePdf.body());
  await page.screenshot({
    path: ".data/milestone2/invoice-screen.png",
    fullPage: true,
  });
  await page.goto(`/t/${tenantId}/payments?id=new`);
  await selectCustomer(page, customerId);
  await page.getByLabel("Branch", { exact: true }).selectOption(branchId);
  await page.getByLabel("Amount received (AED)").fill("350");
  await page.getByLabel("Payment reference").fill(`bank-${suffix}`);
  await page.getByLabel("Allocate to MAIN-INV-000001").fill("300");
  await page.getByRole("button", { name: "Record receipt" }).click();
  receiptId = await followSaved(page);
  await expect(page.getByText("AED 50.00", { exact: true })).toBeVisible();
  const receiptPdf = await page.request.get(
    `/t/${tenantId}/print/receipt/${receiptId}`,
  );
  expect(receiptPdf.status()).toBe(200);
  await writeFile(".data/milestone2/receipt.pdf", await receiptPdf.body());
  await page.goto(`/t/${tenantId}/invoices?id=${invoiceId}`);
  await page.getByRole("button", { name: "Create Job", exact: true }).click();
  const createdJobId = await followSaved(page, "jobs");
  const job = await root.job.findUniqueOrThrow({ where: { id: createdJobId } });
  expect((job.items as unknown[]).length).toBeGreaterThan(0);
  await page.goto(`/t/${tenantId}/invoices?id=${invoiceId}`);
  await expect(
    page.getByRole("link", { name: "View Job", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create Job", exact: true }),
  ).toHaveCount(0);
  await page.goto(`/t/${tenantId}/jobs?id=${job.id}`);
  await page.getByLabel("Job status").selectOption("Documents Received");
  for (const checkbox of await page.locator('input[name="checklist"]').all())
    await checkbox.check();
  await page.getByLabel("Update reason / note").fill("Passport verified");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByText("Passport verified", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Job status").selectOption("Application Submitted");
  await page.getByLabel("Application reference").fill("GOV-123");
  await page.getByLabel("Update reason / note").fill("Submitted to authority");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByText("Submitted to authority", { exact: true }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/customers?id=${customerId}`);
  await expect(
    page.getByRole("heading", { name: "Customer statement" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: ".data/milestone2/customer-mobile.png",
    fullPage: true,
  });
});
test("bank details, service quotation discounts and personal profile", async ({
  page,
  browser,
}) => {
  await login(page);
  await expect(page).toHaveURL(`/t/${tenantId}/overview`);
  await expect(page.getByText("Switch workspace", { exact: true })).toHaveCount(
    0,
  );
  await page
    .getByLabel("Switch branch", { exact: true })
    .selectOption(otherBranch);
  await expect(page.getByLabel("Switch branch", { exact: true })).toHaveValue(
    otherBranch,
  );
  await page.goto(`/t/${tenantId}/quotations?id=new`);
  await expect(page.getByLabel("Branch", { exact: true })).toHaveValue(
    otherBranch,
  );
  await page.getByLabel("Switch branch", { exact: true }).selectOption("");
  await expect(page.getByLabel("Switch branch", { exact: true })).toHaveValue(
    "",
  );
  await page.goto(`/t/${tenantId}/employees`);
  await expect(
    page.getByRole("button", { name: "Save employee", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Add employee", exact: true }).click();
  await expect(page.getByLabel("Document type", { exact: true })).toHaveCount(
    0,
  );
  await page.getByLabel("Employee name", { exact: true }).fill("New Employee");
  await page.getByLabel("Staff number", { exact: true }).fill("EMP-NEW");
  await page.getByLabel("Job title", { exact: true }).fill("Typist");
  await page.getByLabel("Joining date", { exact: true }).fill("2026-11-27");
  await page
    .getByRole("button", { name: "Save employee", exact: true })
    .click();
  const employeeId = await followSaved(page, "employees");
  await expect(
    page.getByRole("heading", { name: "New Employee", exact: true }),
  ).toBeVisible();
  await page.getByText("Add document details", { exact: true }).click();
  await page.getByLabel("Document type", { exact: true }).selectOption("visa");
  await page
    .getByLabel("Document / policy number", { exact: true })
    .fill("EMP-VISA-123");
  await page.getByLabel("Visa type", { exact: true }).selectOption("visit");
  await page.getByLabel("Expiry date", { exact: true }).fill("2027-01-31");
  await page
    .getByRole("button", { name: "Save document", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "EMP-VISA-123", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Document / policy number", { exact: true }),
  ).toHaveValue("");
  await page
    .getByRole("link", { name: "Edit basic details", exact: true })
    .click();
  await page
    .getByLabel("Employment status", { exact: true })
    .selectOption("probation");
  await page
    .getByLabel("Probation end date", { exact: true })
    .fill("2027-05-27");
  await page
    .getByRole("button", { name: "Save employee", exact: true })
    .click();
  await followSaved(page, "employees");
  expect(
    (await root.employee.findUniqueOrThrow({ where: { id: employeeId } }))
      .employmentStatus,
  ).toBe("probation");
  await page.goto(`/t/${tenantId}/bank-details`);
  await page.getByLabel("Bank name", { exact: true }).fill("Demo Bank");
  await page.getByLabel("Account holder name").fill("Al Amal Typing Center");
  await page.getByLabel("Account number", { exact: true }).fill("0123456789");
  await page
    .getByLabel("IBAN", { exact: true })
    .fill("AE070331234567890123456");
  await page.getByLabel("Default for new documents").selectOption("true");
  await page.getByRole("button", { name: "Save bank account" }).click();
  await expect(page.getByLabel("Bank name", { exact: true })).toHaveValue("");
  await expect(
    page.getByRole("cell", { name: "Default", exact: true }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/services?id=${serviceId}`);
  await page
    .getByRole("link", { name: "Create quotation", exact: true })
    .click();
  await expect(page.getByLabel("Line 1 description")).toHaveValue(
    "Government fee",
  );
  await selectCustomer(page, customerId);
  await page.getByLabel("Branch", { exact: true }).selectOption(branchId);
  await page.getByLabel("Overall discount (AED)", { exact: true }).fill("15");
  await expect(
    page
      .locator(".invoice-editor-table tbody tr")
      .filter({ has: page.getByLabel("Line 1 description") }),
  ).toContainText("200.00");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  const id = await followSaved(page);
  await expect(
    page.locator('iframe[title="Quotation PDF preview"]'),
  ).toBeVisible();
  const draftPdf = await page.request.get(
    `/t/${tenantId}/print/bill/${id}?preview=1`,
  );
  expect(draftPdf.status()).toBe(200);
  expect(draftPdf.headers()["content-disposition"]).toContain("inline");
  await writeFile(
    ".data/milestone2/draft-quotation.pdf",
    await draftPdf.body(),
  );
  // The saved applicant must remain submitted even before its lookup resolves.
  await page.route("**/lookups?type=applicants*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.getByRole("link", { name: "Edit draft", exact: true }).click();
  await expect(page.getByLabel("Applicant", { exact: true })).not.toHaveValue(
    "new",
  );
  await expect(
    page.getByLabel("Overall discount (AED)", { exact: true }),
  ).toHaveValue("15.00");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await followSaved(page);
  await expect(
    page.locator('iframe[title="Quotation PDF preview"]'),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Issue quotation", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: /MAIN-QUO-/ })).toBeVisible();
  const bill = await root.bill.findUniqueOrThrow({ where: { id } });
  expect(bill.total.toFixed(2)).toBe("285.00");
  expect((bill.snapshot as any).bank).toBeUndefined();
  const pdf = await page.request.get(`/t/${tenantId}/print/bill/${id}`);
  expect(pdf.status()).toBe(200);
  await writeFile(
    ".data/milestone2/discount-bank-quotation.pdf",
    await pdf.body(),
  );
  await page.goto(`/t/${tenantId}/invoices?id=new`);
  await selectCustomer(page, customerId);
  await page.getByLabel("Branch", { exact: true }).selectOption(branchId);
  await selectService(page, serviceId);
  await page.getByRole("button", { name: "Add service", exact: true }).click();
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  const paidId = await followSaved(page, "invoices");
  await expect(page.getByLabel("Payment status", { exact: true })).toHaveValue(
    "false",
  );
  await page.getByLabel("Payment status", { exact: true }).selectOption("true");
  await page
    .getByRole("button", { name: "Issue invoice", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "MAIN-INV-000002", exact: true }),
  ).toBeVisible();
  const allocation = await root.allocation.findFirstOrThrow({
    where: { invoiceId: paidId },
  });
  expect(allocation.amount.toFixed(2)).toBe("300.00");
  expect(
    await root.moneyEntry.count({
      where: {
        tenantId,
        sourceId: allocation.receiptId,
        sourceType: "receipt",
      },
    }),
  ).toBe(1);
  await expect(
    page.locator('iframe[title="Invoice PDF preview"]'),
  ).toBeVisible();
  await page.screenshot({
    path: ".data/milestone2/paid-invoice-preview.png",
    fullPage: true,
  });
  await page.getByRole("link", { name: "My profile", exact: true }).click();
  await page.getByLabel("Full name").fill("Updated Owner");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(
    page.getByText("Profile updated.", { exact: true }),
  ).toBeVisible();
  const other = await browser.newPage();
  await login(other);
  await page.getByLabel("Current password", { exact: true }).fill(password);
  const changed = `New-${password}`;
  await page.getByLabel("New password", { exact: true }).fill(changed);
  await page.getByLabel("Confirm new password", { exact: true }).fill(changed);
  await page
    .getByRole("button", { name: "Change password", exact: true })
    .click();
  await expect(
    page.getByText("Password changed. Other sessions have been signed out.", {
      exact: true,
    }),
  ).toBeVisible();
  ownerPassword = changed;
  await other.goto("/profile");
  await expect(other).toHaveURL(/\/login/);
  await other.close();
  await page.reload();
  await expect(page.getByLabel("Full name")).toHaveValue("Updated Owner");
  await page.screenshot({
    path: ".data/milestone2/profile.png",
    fullPage: true,
  });
});
test("blueprint screens, partial package selection, working date and queued email", async ({
  page,
}) => {
  await login(page, email, `New-${password}`);
  await root.customer.update({
    where: { id: customerId },
    data: { email: "sara@example.test" },
  });
  const service = await root.service.create({
    data: {
      tenantId,
      name: "Selectable package",
      kind: "package",
      category: "Visa",
      governmentFee: "0",
      serviceFee: "30",
      otherFee: "0",
      estimatedCost: "30",
      checklist: [],
      packageItems: [
        {
          name: "Medical appointment",
          amount: "10",
          category: "service",
          taxTreatment: "zero",
        },
        {
          name: "ID application",
          amount: "20",
          category: "service",
          taxTreatment: "zero",
        },
      ],
    },
  });
  await page.goto(`/t/${tenantId}/quotations?id=new`);
  await selectCustomer(page, customerId);
  await selectService(page, service.id);
  await page.getByLabel("ID application · AED 20").uncheck();
  await page.getByRole("button", { name: "Add service", exact: true }).click();
  await expect(page.getByLabel("Line 1 description")).toHaveValue(
    "Medical appointment",
  );
  await expect(page.getByLabel("Line 2 description")).toHaveCount(0);
  // Enable bulk entry mode from the overview page before saving the draft
  await page.goto(`/t/${tenantId}/overview`);
  await page.getByRole("button", { name: "Bulk Entry Mode", exact: true }).click();
  await page.getByLabel("Working date", { exact: true }).fill("2026-11-27");
  await page.getByRole("button", { name: "Enable Bulk Entry", exact: true }).click();
  await expect(page.getByRole("button", { name: /Bulk Entry: 2026-11-27/ })).toBeVisible();
  await page.goto(`/t/${tenantId}/quotations?id=new`);
  await selectCustomer(page, customerId);
  await selectService(page, service.id);
  await page.getByRole("button", { name: "Add service", exact: true }).click();
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await followSaved(page);
  // The new invoice form should pre-fill the supply date from bulk entry sessionStorage
  await page.goto(`/t/${tenantId}/invoices?id=new`);
  await expect(page.getByLabel("Supply date", { exact: true })).toHaveValue(
    "2026-11-27",
  );
  await page.goto(`/t/${tenantId}/service-pricing`);
  await expect(
    page.getByRole("heading", { name: "Branch pricing", exact: true }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/application-workflows`);
  await expect(
    page.getByRole("heading", { name: "Application workflows", exact: true }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/notifications`);
  await selectCustomer(page, customerId);
  await page
    .getByLabel("Subject", { exact: true })
    .fill("Your application update");
  await page
    .getByLabel("Message", { exact: true })
    .fill("Your documents are ready for review.");
  await page.getByRole("button", { name: "Queue email", exact: true }).click();
  await expect(
    page.getByText("Email queued. Delivery status appears in Notifications.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await root.notification.count({
      where: { tenantId, subject: "Your application update", status: "queued" },
    }),
  ).toBe(1);
  await page.goto(`/t/${tenantId}/reports`);
  await expect(
    page.getByRole("heading", { name: "Reports", exact: true }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/petty-cash`);
  await expect(
    page.getByRole("heading", { name: "Central account setup", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: ".data/milestone3/blueprint-petty-cash.png",
    fullPage: true,
  });
});
test("staff cannot see issued invoices through filters, other assigned jobs, receipts or PDF URLs", async ({
  page,
}) => {
  await login(page, staffEmail);
  await expect(page.getByLabel("Switch branch", { exact: true })).toHaveCount(
    0,
  );
  await page.goto(`/t/${tenantId}/services?id=${serviceId}`);
  await expect(
    page.getByRole("heading", { name: "Service details", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Edit service", exact: true }),
  ).toHaveCount(0);
  await page.goto(`/t/${tenantId}/services?id=${serviceId}&edit=1`);
  await expect(
    page.getByRole("heading", { name: "This workspace could not be opened." }),
  ).toBeVisible();

  await page.goto(`/t/${tenantId}/overview`);
  await expect(
    page.getByRole("link", { name: "Service categories", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Service locations", exact: true }),
  ).toHaveCount(0);
  for (const section of [
    "service-categories",
    "service-locations",
    "bank-details",
    "employees",
  ]) {
    await page.goto(`/t/${tenantId}/${section}`);
    await expect(
      page.getByRole("heading", {
        name: "This workspace could not be opened.",
      }),
    ).toBeVisible();
  }
  await page.goto(`/t/${tenantId}/invoices?status=issued`);
  await expect(page.getByRole("link", { name: "MAIN-INV-000001" })).toHaveCount(
    0,
  );
  expect(
    (await page.request.get(`/t/${tenantId}/print/bill/${invoiceId}`)).status(),
  ).toBe(404);
  expect(
    (
      await page.request.get(`/t/${tenantId}/print/receipt/${receiptId}`)
    ).status(),
  ).toBe(404);
  const job = await root.job.findFirstOrThrow({ where: { tenantId } });
  await page.goto(`/t/${tenantId}/jobs?id=${job.id}`);
  await expect(
    page.getByRole("heading", { name: "This workspace could not be opened." }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/jobs?branch=${otherBranch}`);
  await expect(
    page.getByRole("heading", { name: "This workspace could not be opened." }),
  ).toBeVisible();
});

async function selectCustomer(
  page: import("@playwright/test").Page,
  id: string,
) {
  if (await page.locator('select[name="customerId"]').count()) {
    await page.locator('select[name="customerId"]').selectOption(id);
    return;
  }
  const customer = await root.customer.findUniqueOrThrow({ where: { id } });
  await page.getByRole("button", { name: /^Customer / }).click();
  await page
    .getByRole("combobox", { name: "Search customer", exact: true })
    .fill(customer.name);
  await page.getByRole("option", { name: customer.name, exact: true }).click();
  const applicant = page.getByLabel("Applicant", { exact: true });
  if (await applicant.count()) {
    await expect(applicant).toBeEnabled();
    await applicant.selectOption("self");
  }
}
async function selectService(
  page: import("@playwright/test").Page,
  id: string,
) {
  const service = await root.service.findUniqueOrThrow({ where: { id } });
  await page.getByRole("button", { name: /^Service or package / }).click();
  await page
    .getByRole("combobox", { name: "Search service or package", exact: true })
    .fill(service.name);
  await page
    .getByRole("option", {
      name: service.location
        ? `${service.name} (${service.location})`
        : service.name,
      exact: true,
    })
    .click();
}

test("shared selectors, linked applicants, bulk dates and company VAT", async ({
  page,
}) => {
  test.setTimeout(120000);
  await root.customer.createMany({
    data: Array.from({ length: 55 }, (_, i) => ({
      tenantId,
      name: `Lookup Contact ${String(i).padStart(2, "0")}`,
      kind: "individual",
      phone: `050555${String(i).padStart(4, "0")}`,
      address: "Dubai",
    })),
  });
  const customer = await root.customer.findFirstOrThrow({
    where: { tenantId, name: "Lookup Contact 54" },
  });
  await root.customerDocument.createMany({
    data: [
      {
        tenantId,
        customerId: customer.id,
        kind: "passport",
        number: "PX-908070",
      },
      {
        tenantId,
        customerId: customer.id,
        kind: "emirates_id",
        number: "784-2020-1234567-1",
      },
    ],
  });
  const service = await root.service.create({
    data: {
      tenantId,
      name: "Lookup typing",
      estimatedCost: 0,
      category: "Typing",
      serviceFee: 105,
      governmentFee: 0,
      otherFee: 0,
      serviceTax: "standard",
    },
  });
  await login(page);
  await page.goto(`/t/${tenantId}/branding`);
  await page.getByLabel("VAT registered", { exact: true }).uncheck();
  await expect(
    page.getByLabel("Tax registration number", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
  await page.goto(`/t/${tenantId}/quotations?id=new`);
  const first = await (
    await page.request.get(
      `/t/${tenantId}/lookups?type=customers&paginated=1&q=Lookup%20Contact`,
    )
  ).json();
  expect(first.items).toHaveLength(50);
  expect(first.hasMore).toBe(true);
  const second = await (
    await page.request.get(
      `/t/${tenantId}/lookups?type=customers&paginated=1&q=Lookup%20Contact&page=1`,
    )
  ).json();
  expect(second.items).toHaveLength(5);
  for (const term of [
    "Lookup Contact 54",
    "0505550054",
    "PX908070",
    "784202012345671",
  ]) {
    await page.getByRole("button", { name: /^Customer / }).click();
    await page
      .getByRole("combobox", { name: "Search customer", exact: true })
      .fill(term);
    await page
      .getByRole("option", { name: customer.name, exact: true })
      .click();
  }
  await page.getByLabel("Applicant", { exact: true }).selectOption("add");
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Full name", { exact: true })
    .fill("Dependent Person");
  await dialog.getByLabel("Phone number", { exact: true }).fill("0509998888");
  await dialog
    .getByLabel("Relationship", { exact: true })
    .selectOption("other");
  await dialog
    .getByLabel("Specify relationship", { exact: true })
    .fill("Guardian");
  await dialog.getByLabel("Passport number", { exact: true }).fill("P-555");
  await dialog.getByLabel("Emirates ID", { exact: true }).fill("784-999");
  await dialog
    .getByLabel("Additional details", { exact: true })
    .fill("Call primary customer");
  await dialog
    .getByRole("button", { name: "Save applicant", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const applicant = await root.applicant.findFirstOrThrow({
    where: { tenantId, customerId: customer.id, name: "Dependent Person" },
  });
  await expect(page.getByLabel("Applicant", { exact: true })).toHaveValue(
    applicant.id,
  );
  expect(applicant.relationship).toBe("Guardian");
  expect(applicant.phone).toBe("0509998888");
  expect(
    await root.bill.count({ where: { tenantId, customerId: customer.id } }),
  ).toBe(0);
  await selectService(page, service.id);
  await page.getByRole("button", { name: "Add service", exact: true }).click();
  await expect(
    page.getByRole("columnheader", { name: "VAT", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Prices include VAT.", { exact: false }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Bank details on PDF", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Service location filter")).toHaveCount(0);
  // Enable bulk entry mode from the overview page
  await page.goto(`/t/${tenantId}/overview`);
  await page.getByRole("button", { name: "Bulk Entry Mode", exact: true }).click();
  await page.getByLabel("Working date", { exact: true }).fill("2026-11-27");
  await page.getByRole("button", { name: "Enable Bulk Entry", exact: true }).click();
  await expect(page.getByRole("button", { name: /Bulk Entry: 2026-11-27/ })).toBeVisible();
  await page.goto(`/t/${tenantId}/quotations?id=new`);
  await selectCustomer(page, customer.id);
  await selectService(page, service.id);
  await page.getByRole("button", { name: "Add service", exact: true }).click();
  await mkdir(".data/document-workflow", { recursive: true });
  await page.screenshot({
    path: ".data/document-workflow/quotation-no-vat.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  const id = await followSaved(page);
  const bill = await root.bill.findUniqueOrThrow({ where: { id } });
  expect(bill.tax.toFixed(2)).toBe("0.00");
  expect(bill.total.toFixed(2)).toBe("105.00");
  expect(bill.bankId).toBeNull();
  const pdf = await page.request.get(
    `/t/${tenantId}/print/bill/${id}?preview=1`,
  );
  expect(pdf.status()).toBe(200);
  await writeFile(".data/document-workflow/no-vat.pdf", await pdf.body());
  await page.clock.install({ time: new Date("2026-11-28T19:55:00Z") });
  await page.clock.setSystemTime(new Date("2026-11-28T20:05:00Z"));
  // Bulk date survives past midnight – supply date should still be 2026-11-27
  await page.goto(`/t/${tenantId}/invoices?id=new`);
  await expect(page.getByLabel("Supply date", { exact: true })).toHaveValue(
    "2026-11-27",
  );
  // Disable bulk entry mode from the overview page then verify date resets
  await page.goto(`/t/${tenantId}/overview`);
  await page.getByRole("button", { name: /Bulk Entry: 2026-11-27/ }).click();
  await page.goto(`/t/${tenantId}/invoices?id=new`);
  await expect(page.getByLabel("Supply date", { exact: true })).toHaveValue(
    "2026-11-29",
  );
  await selectCustomer(page, customer.id);
  await expect(
    page
      .getByLabel("Applicant", { exact: true })
      .locator(`option[value="${applicant.id}"]`),
  ).toHaveCount(1);
  await page.goto(`/t/${tenantId}/branding`);
  await page.getByLabel("VAT registered", { exact: true }).check();
  await page
    .getByLabel("Tax registration number", { exact: true })
    .fill("100000000000003");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
  await page.goto(`/t/${tenantId}/invoices?id=new`);
  await selectCustomer(page, customer.id);
  await selectService(page, service.id);
  await page.getByRole("button", { name: "Add service", exact: true }).click();
  await expect(
    page.getByRole("columnheader", { name: "VAT", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Line 1 tax", { exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  const taxable = await followSaved(page, "invoices");
  const taxablePdf = await page.request.get(
    `/t/${tenantId}/print/bill/${taxable}?preview=1`,
  );
  await writeFile(".data/document-workflow/vat.pdf", await taxablePdf.body());
  await login(page, staffEmail);
  await page.goto(`/t/${tenantId}/quotations?id=new`);
  await expect(page.getByLabel("Branch", { exact: true })).toHaveCount(0);
  await expect(page.locator('input[name="branchId"]')).toHaveValue(branchId);
  const staff = await root.membership.findFirstOrThrow({
    where: { tenantId, user: { email: staffEmail } },
  });
  await root.membership.update({
    where: { id: staff.id },
    data: { branchIds: [branchId, otherBranch] },
  });
  await page.reload();
  await expect(
    page.getByText(
      "Select a specific branch in the header to create this document.",
      { exact: true },
    ),
  ).toBeVisible();
  await page
    .getByLabel("Switch branch", { exact: true })
    .selectOption(otherBranch);
  await expect(page).toHaveURL(`/t/${tenantId}/quotations`);
  await expect(page.getByLabel("Switch branch", { exact: true })).toHaveValue(
    otherBranch,
  );
  // The header returns to the list; create the next document in that branch.
  await page.goto(`/t/${tenantId}/quotations?id=new`);
  await expect(page.locator('input[name="branchId"]')).toHaveValue(otherBranch);
});

test("job workload, per-service documents and mandatory completion notifications", async ({
  page,
}) => {
  const customer = await root.customer.create({
    data: { tenantId, name: "Job workflow customer", phone: "0501122334" },
  });
  const staff = await root.user.findUniqueOrThrow({
    where: { email: staffEmail },
  });
  const job = await root.job.create({
    data: {
      tenantId,
      branchId,
      customerId: customer.id,
      assigneeId: staff.id,
      title: "Family visa processing",
      status: "New Job",
      items: [
        { key: "1", name: "Entry permit", documents: ["Passport"] },
        { key: "2", name: "Medical", documents: ["Photo"] },
      ],
      checklist: [
        { name: "1: Passport", done: false },
        { name: "2: Photo", done: false },
      ],
      dueAt: new Date("2026-01-01"),
    },
  });
  await login(page);
  await page.goto(`/t/${tenantId}/overview`);
  await expect(
    page.getByRole("heading", { name: "Job monitoring", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("columnheader", { name: "Overdue", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: ".data/job-dashboard.png", fullPage: true });
  await page.goto(`/t/${tenantId}/jobs?id=${job.id}`);
  await page
    .getByLabel("Job status", { exact: true })
    .selectOption("Documents Pending");
  await page
    .getByLabel("Update reason / note", { exact: true })
    .fill("Please provide passport and photo");
  await expect(
    page.getByText(/Your job Family visa processing is now Documents Pending/),
  ).toBeVisible();
  await page
    .getByLabel("Send this notification (recommended)", { exact: true })
    .check();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByText("Please provide passport and photo", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Customer notifications", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Assigned to", { exact: true }).selectOption(ownerId);
  await page
    .getByLabel("Update reason / note", { exact: true })
    .fill("Manager review");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText(/Reassigned from Staff/)).toBeVisible();
  await page.getByLabel("Assigned to", { exact: true }).selectOption(staff.id);
  await page
    .getByLabel("Update reason / note", { exact: true })
    .fill("Return to assigned employee");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText(/Return to assigned employee/)).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: ".data/job-manager.png", fullPage: true });
  await login(page, staffEmail);
  await page.goto(`/t/${tenantId}/overview`);
  await expect(
    page.getByRole("heading", { name: "My Jobs", exact: true }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/jobs?id=${job.id}`);
  await page.getByLabel("Service item", { exact: true }).selectOption("1");
  await page
    .getByLabel("Document requirement", { exact: true })
    .selectOption("Passport");
  await page.locator('input[type="file"]').setInputFiles({
    name: "passport.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS1cAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await page
    .getByRole("button", { name: "Upload document", exact: true })
    .click();
  await expect(
    page.locator(".job-service").filter({
      has: page.getByRole("heading", { name: "Entry permit", exact: true }),
    }),
  ).toContainText("Received");
  await expect(
    page.locator(".job-service").filter({
      has: page.getByRole("heading", { name: "Medical", exact: true }),
    }),
  ).toContainText("Pending");
  await page
    .getByLabel("Job status", { exact: true })
    .selectOption("Application Completed");
  await expect(page.getByText(/Completion automatically queues/)).toBeVisible();
  await page
    .getByLabel("Update reason / note", { exact: true })
    .fill("Finished both services");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByText("Finished both services", { exact: true }),
  ).toBeVisible();
  const notices = await root.notification.findMany({
    where: { tenantId, entityId: job.id, automatic: true },
  });
  expect(notices).toHaveLength(1);
  expect(notices[0].status).toBe("failed");
  expect(notices[0].actorId).toBe(staff.id);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: ".data/job-staff-mobile.png", fullPage: true });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
