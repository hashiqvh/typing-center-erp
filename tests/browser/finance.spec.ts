import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { hashPassword } from "../../src/lib/crypto";
import { presets } from "../../src/lib/permissions";
import { cleanupFinance } from "../finance-cleanup";
import { today } from "../../src/lib/finance-ledger";
const root = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DIRECT_DATABASE_URL }),
});
const suffix = randomUUID(),
  email = `finance-browser-${suffix}@example.test`,
  password = randomUUID();
let tenantId = "",
  branchId = "",
  bankId = "",
  expenseId = "";
test.beforeAll(async () => {
  const tenant = await root.tenant.create({
    data: {
      name: "Finance Browser",
      slug: `finance-browser-${suffix}`,
      renewsAt: new Date(Date.now() + 86400000),
      plan: {
        create: {
          name: `Finance Browser ${suffix}`,
          monthlyPrice: 99,
          maxBranches: 3,
          maxUsers: 5,
          storageMb: 2,
        },
      },
    },
  });
  tenantId = tenant.id;
  const b = await root.branch.create({
    data: { tenantId, name: "Main", code: "MAIN" },
  });
  branchId = b.id;
  const u = await root.user.create({
    data: {
      email,
      name: "Finance owner",
      password: hashPassword(password),
      appearance: "light",
    },
  });
  const r = await root.role.create({
    data: { tenantId, name: "Owner", owner: true, permissions: presets.Owner },
  });
  await root.membership.create({
    data: { tenantId, userId: u.id, roleId: r.id, branchIds: [branchId] },
  });
  bankId = (
    await root.moneyAccount.create({
      data: { tenantId, branchId, name: "Operating bank", kind: "bank" },
    })
  ).id;
  await root.supplier.create({ data: { tenantId, name: "Office supplier" } });
  await root.expenseCategory.create({
    data: { tenantId, name: "Office supplies" },
  });
});
test.afterAll(async () => {
  const files = await root.expenseFile.findMany({ where: { tenantId } });
  const tenant = await root.tenant.findUniqueOrThrow({
    where: { id: tenantId },
  });
  await root.$transaction(async (tx) => {
    await cleanupFinance(tx, tenantId);
    await tx.operation.deleteMany({ where: { tenantId } });
    await tx.customer.deleteMany({ where: { tenantId } });
    await tx.documentSequence.deleteMany({ where: { tenantId } });
    await tx.audit.deleteMany({ where: { tenantId } });
    await tx.membership.deleteMany({ where: { tenantId } });
    await tx.role.deleteMany({ where: { tenantId } });
    await tx.branch.deleteMany({ where: { tenantId } });
    await tx.tenant.delete({ where: { id: tenantId } });
    await tx.plan.delete({ where: { id: tenant.planId } });
    await tx.user.deleteMany({ where: { email } });
  });
  for (const file of files)
    await rm(
      path.join(
        process.env.PRIVATE_STORAGE_DIR ?? ".data/uploads",
        file.storageKey,
      ),
      { force: true },
    );
  await root.$disconnect();
});
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(
    (url) =>
      url.pathname === "/workspaces" ||
      /\/t\/[^/]+\/overview$/.test(url.pathname),
  );
}
const panel = (page: Page, title: string) =>
  page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
test("expense draft → private attachment → approval → partial payment → closing; responsive finance UI", async ({
  page,
}) => {
  await login(page);
  await page.goto(`/t/${tenantId}/expenses?id=new`);
  const draft = panel(page, "New expense");
  await draft
    .getByLabel("Supplier", { exact: true })
    .selectOption({ label: "Office supplier" });
  await draft
    .getByLabel("Category", { exact: true })
    .selectOption({ label: "Office supplies" });
  await draft.getByLabel("Supplier bill reference").fill("SUP-100");
  await draft.getByLabel("Description", { exact: true }).fill("Printer paper");
  await draft.getByLabel("Net amount (AED)").fill("100");
  await draft.getByLabel("VAT amount on supplier bill (AED)").fill("5");
  await draft.getByRole("button", { name: "Save expense draft" }).click();
  await page.waitForURL(
    (url) =>
      url.searchParams.get("id") !== "new" && !!url.searchParams.get("id"),
  );
  expenseId = (await root.expense.findFirstOrThrow({ where: { tenantId } })).id;
  await page.goto(`/t/${tenantId}/expenses?id=${expenseId}`);
  await page.getByLabel("Receipt / supplier bill").setInputFiles({
    name: "supplier-bill.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF"),
  });
  await page.getByRole("button", { name: "Attach document" }).click();
  await expect(
    page.getByRole("link", { name: "supplier-bill.pdf" }),
  ).toBeVisible();
  const file = await root.expenseFile.findFirstOrThrow({ where: { tenantId } });
  expect(
    (
      await page.request.get(`/t/${tenantId}/expense-files/${file.id}`)
    ).status(),
  ).toBe(200);
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await expect(
    page.getByRole("heading", {
      name: "MAIN-EXP-000001 · submitted",
      exact: true,
    }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/approvals`);
  await page
    .getByLabel("Reason / description")
    .fill("Owner reviewed supplier bill");
  await page.getByRole("button", { name: "Save decision" }).click();
  await expect(page.locator(".notice.error")).toContainText("Self-approval");
  await page.getByLabel("Owner override", { exact: false }).check();
  await page.getByRole("button", { name: "Save decision" }).click();
  await expect(
    page.locator("article .badge").filter({ hasText: "approved" }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/expenses?id=${expenseId}`);
  const pay = page.locator("form").filter({
    has: page.getByRole("button", { name: "Record supplier payment" }),
  });
  await pay.getByLabel("Account", { exact: true }).selectOption(bankId);
  await pay.getByLabel("Amount (AED)", { exact: true }).fill("40");
  await pay.getByLabel("Payment reference").fill("BANK-PAY-1");
  await pay.getByRole("button", { name: "Record supplier payment" }).click();
  await expect(page.getByText("BANK-PAY-1", { exact: false })).toBeVisible();
  await page.goto(`/t/${tenantId}/accounts`);
  const income = panel(page, "Record direct income");
  await income.getByLabel("Account", { exact: true }).selectOption(bankId);
  await income.getByLabel("Amount (AED)", { exact: true }).fill("150");
  await income
    .getByLabel("Reason / description")
    .fill("Other operational income");
  await income.getByRole("button", { name: "Record income" }).click();
  await expect(
    page.getByRole("cell", { name: "Other operational income", exact: true }),
  ).toBeVisible();
  await mkdir(".data/milestone3", { recursive: true });
  await page.screenshot({
    path: ".data/milestone3/accounts-desktop.png",
    fullPage: true,
  });
  await page.goto(`/t/${tenantId}/overview`);
  await page.screenshot({
    path: ".data/milestone3/overview-desktop.png",
    fullPage: true,
  });
  await page.goto(`/t/${tenantId}/closing`);
  await page.getByRole("button", { name: "Submit daily closing" }).click();
  await expect(
    page.getByText("Submitted for approval.", { exact: false }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/approvals`);
  const pending = page
    .locator("article")
    .filter({ has: page.getByRole("button", { name: "Save decision" }) });
  await pending.getByLabel("Reason / description").fill("Reviewed day totals");
  await pending.getByLabel("Owner override", { exact: false }).check();
  await pending.getByRole("button", { name: "Save decision" }).click();
  await expect(pending).toHaveCount(0);
  await page.goto(`/t/${tenantId}/accounts`);
  const locked = panel(page, "Record direct income");
  await locked.getByLabel("Account", { exact: true }).selectOption(bankId);
  await locked.getByLabel("Amount (AED)", { exact: true }).fill("10");
  await locked.getByLabel("Reason / description").fill("Must be blocked");
  await locked.getByRole("button", { name: "Record income" }).click();
  await expect(locked.getByRole("alert")).toContainText("locked");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: ".data/milestone3/accounts-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
