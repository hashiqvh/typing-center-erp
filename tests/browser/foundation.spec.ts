import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { randomUUID } from "node:crypto";
import * as OTPAuth from "otpauth";
import { hashPassword } from "../../src/lib/crypto";
import { presets } from "../../src/lib/permissions";
const admin = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DIRECT_DATABASE_URL }),
});
const suffix = randomUUID().slice(0, 8),
  password = `Test-${randomUUID()}`;
let tenantId = "",
  otherId = "",
  ownerEmail = "",
  cashierEmail = "",
  adminEmail = "",
  planId = "";
test.beforeAll(async () => {
  const p = await admin.plan.create({
    data: {
      name: `Browser plan ${suffix}`,
      monthlyPrice: 99,
      maxBranches: 5,
      maxUsers: 10,
      storageMb: 50,
    },
  });
  planId = p.id;
  const t = await admin.tenant.create({
    data: {
      name: `Browser Center ${suffix}`,
      slug: `browser-${suffix}`,
      planId,
      renewsAt: new Date(Date.now() + 86400000),
    },
  });
  tenantId = t.id;
  otherId = (
    await admin.tenant.create({
      data: {
        name: `Other ${suffix}`,
        slug: `other-${suffix}`,
        planId,
        renewsAt: new Date(Date.now() + 86400000),
      },
    })
  ).id;
  const branch = await admin.branch.create({
    data: { tenantId, name: "Main branch", code: "MAIN" },
  });
  for (const [name, permissions] of Object.entries(presets))
    await admin.role.create({
      data: { tenantId, name, permissions, owner: name === "Owner" },
    });
  for (const roleName of ["Owner", "Cashier"]) {
    const email = `${roleName.toLowerCase()}-${suffix}@example.test`;
    const u = await admin.user.create({
      data: { name: roleName, email, password: hashPassword(password) },
    });
    const role = await admin.role.findUniqueOrThrow({
      where: { tenantId_name: { tenantId, name: roleName } },
    });
    await admin.membership.create({
      data: { tenantId, userId: u.id, roleId: role.id, branchIds: [branch.id] },
    });
    if (roleName === "Owner") ownerEmail = email;
    else cashierEmail = email;
  }
  adminEmail = `platform-${suffix}@example.test`;
  await admin.user.create({
    data: {
      name: "Test platform owner",
      email: adminEmail,
      password: hashPassword(password),
      platform: true,
    },
  });
});
test.afterAll(async () => {
  const tenants = await admin.tenant.findMany({ where: { planId } });
  const ids = tenants.map((t) => t.id);
  await admin.audit.deleteMany({
    where: {
      OR: [
        { tenantId: { in: ids } },
        {
          actorId: {
            in: (
              await admin.user.findMany({
                where: { email: { contains: suffix } },
              })
            ).map((u) => u.id),
          },
        },
      ],
    },
  });
  await admin.invitation.deleteMany({ where: { tenantId: { in: ids } } });
  await admin.membership.deleteMany({ where: { tenantId: { in: ids } } });
  await admin.role.deleteMany({ where: { tenantId: { in: ids } } });
  await admin.branch.deleteMany({ where: { tenantId: { in: ids } } });
  await admin.subscriptionPayment.deleteMany({
    where: { tenantId: { in: ids } },
  });
  await admin.tenant.deleteMany({ where: { id: { in: ids } } });
  await admin.plan.delete({ where: { id: planId } });
  await admin.user.deleteMany({ where: { email: { contains: suffix } } });
  await admin.$disconnect();
});
async function login(
  page: import("@playwright/test").Page,
  email: string,
  platform = false,
) {
  await page.goto(platform ? "/platform/login" : "/login");
  await page
    .getByLabel(platform ? "Administrator email" : "Email address")
    .fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page
    .getByRole("button", {
      name: platform ? "Continue securely" : "Sign in",
    })
    .click();
  await page.waitForURL((url) =>
    platform
      ? url.pathname === "/mfa"
      : url.pathname === "/workspaces" ||
        /\/t\/[^/]+\/overview$/.test(url.pathname),
  );
}
test("owner manages branches, branding and custom roles; responsive screens render", async ({
  page,
}) => {
  await login(page, ownerEmail);
  await page.goto(`/t/${tenantId}/overview`);
  await expect(
    page.getByRole("heading", { name: "Welcome back, Owner." }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Branches", exact: true }).click();
  const add = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Add a branch" }) });
  await add.getByLabel("Branch name").fill("Jumeirah");
  await add.getByLabel("Branch code").fill("JUM");
  await add.getByRole("button", { name: "Create branch" }).click();
  await expect(
    page.getByRole("heading", { name: "Jumeirah", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Roles & permissions" }).click();
  const role = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Create a custom role" }),
  });
  await role.getByLabel("Role name").fill("Supervisor");
  await role.getByLabel("View workspace overview").check();
  await role.getByRole("button", { name: "Create role" }).click();
  await expect(
    page.locator("summary").filter({ hasText: "Supervisor" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Brand & settings" }).click();
  await page.getByLabel("Business name (Arabic)").fill("مركز اختبار");
  await page.getByLabel("Brand color").fill("#1d4ed8");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByText("Changes saved.", { exact: true }).first(),
  ).toBeVisible();
  await page.getByLabel("Theme", { exact: true }).selectOption("dark");
  await page.getByRole("button", { name: "Update appearance" }).click();
  await expect(page.locator(".shell")).toHaveAttribute("data-theme", "dark");
  await page.goto(`/t/${tenantId}/overview`);
  await page.screenshot({
    path: ".data/workspace-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: ".data/workspace-mobile.png", fullPage: true });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("cashier cannot access roles, exports, other tenants or platform", async ({
  page,
}) => {
  await login(page, cashierEmail);
  await page.goto(`/t/${tenantId}/overview`);
  await expect(
    page.getByRole("link", { name: "Roles & permissions" }),
  ).toHaveCount(0);
  await page.goto(`/t/${tenantId}/roles`);
  await expect(
    page.getByRole("heading", { name: "This workspace could not be opened." }),
  ).toBeVisible();
  expect((await page.request.get(`/t/${tenantId}/export`)).status()).toBe(403);
  expect((await page.request.get(`/t/${otherId}/logo`)).status()).toBe(404);
  await page.goto(`/t/${otherId}/overview`);
  await expect(
    page.getByRole("heading", { name: "This workspace could not be opened." }),
  ).toBeVisible();
  await page.goto("/platform");
  await expect(
    page.getByRole("heading", { name: "This workspace could not be opened." }),
  ).toBeVisible();
});
test("expired tenant is read-only; owner can export; suspended tenant is blocked", async ({
  page,
}) => {
  await login(page, ownerEmail);
  await admin.tenant.update({
    where: { id: tenantId },
    data: { renewsAt: new Date(0) },
  });
  await page.goto(`/t/${tenantId}/branches`);
  await expect(
    page.getByText("Your subscription has expired.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create branch" }),
  ).toBeDisabled();
  const form = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Create branch" }) });
  await form
    .locator("fieldset")
    .evaluate((el) => ((el as HTMLFieldSetElement).disabled = false));
  await form.getByLabel("Branch name").fill("Forbidden");
  await form.getByLabel("Branch code").fill("NO");
  await form.getByRole("button", { name: "Create branch" }).click();
  await expect(form.locator("p[role=alert]")).toContainText("read-only");
  expect((await page.request.get(`/t/${tenantId}/export`)).status()).toBe(200);
  await admin.tenant.update({
    where: { id: tenantId },
    data: { status: "suspended" },
  });
  await page.goto(`/t/${tenantId}/overview`);
  await expect(
    page.getByRole("heading", { name: "This workspace could not be opened." }),
  ).toBeVisible();
  await admin.tenant.update({
    where: { id: tenantId },
    data: { status: "active", renewsAt: new Date(Date.now() + 86400000) },
  });
});
test("platform MFA enrollment, tenant onboarding and single-use owner invitation", async ({
  page,
  browser,
}) => {
  await login(page, adminEmail, true);
  await page.getByRole("button", { name: "Set up authenticator" }).click();
  await page.getByText("Enter a setup key instead").click();
  const secret = await page.locator("code.secret").innerText();
  await page.getByLabel("Authenticator code").fill(
    new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(secret),
    }).generate(),
  );
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await page.waitForURL("**/platform");
  await expect(page.locator(".workspace-card")).toHaveCount(0);
  await page.emulateMedia({ colorScheme: "light" });
  await page
    .getByRole("button", { name: "Toggle light and dark mode" })
    .click();
  await expect(page.locator(".shell")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("link", { name: "Plans", exact: true }).click();
  await expect(page.locator(".shell")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator(".shell")).toHaveAttribute("data-theme", "dark");
  await page
    .getByRole("button", { name: "Toggle light and dark mode" })
    .click();
  await page.reload();
  await expect(page.locator(".shell")).toHaveAttribute("data-theme", "light");
  await page.getByRole("link", { name: "Tenants", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Create a tenant", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Create tenant", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Back to tenants" }),
  ).toBeVisible();
  const form = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Create a tenant" }) });
  await form
    .getByLabel("Business name", { exact: true })
    .fill(`Onboard ${suffix}`);
  await expect(form.getByLabel("Workspace slug")).toHaveValue(
    `onboard-${suffix}`,
  );
  await form.getByLabel("Workspace slug").fill(`custom-${suffix}`);
  await form
    .getByLabel("Business name", { exact: true })
    .fill(`Onboard updated ${suffix}`);
  await expect(form.getByLabel("Workspace slug")).toHaveValue(
    `custom-${suffix}`,
  );
  await form.getByLabel("Workspace slug").fill(`onboard-${suffix}`);
  await form.getByLabel("Owner email").fill(`invite-${suffix}@example.test`);
  await form.getByLabel("Plan", { exact: true }).selectOption(planId);
  await form
    .getByRole("button", { name: "Create tenant & invite owner" })
    .click();
  const invite = form.locator(".invite-link a");
  await expect(invite).toBeVisible();
  const url = await invite.getAttribute("href");
  const context = await browser.newContext();
  const invitePage = await context.newPage();
  await invitePage.goto(url!.replace("localhost", "127.0.0.1"));
  await invitePage.getByLabel("Your name").fill("Invited Owner");
  await invitePage.getByLabel("Password (new accounts only)").fill(password);
  await invitePage.getByRole("button", { name: "Accept invitation" }).click();
  await expect(
    invitePage.getByText("Invitation accepted.", { exact: false }),
  ).toBeVisible();
  await invitePage.getByLabel("Your name").fill("Invited Owner");
  await invitePage.getByLabel("Password (new accounts only)").fill(password);
  await invitePage.getByRole("button", { name: "Accept invitation" }).click();
  await expect(invitePage.locator("p[role=alert]")).toContainText(
    "expired or already accepted",
  );
  await context.close();
  await page.screenshot({ path: ".data/platform-desktop.png", fullPage: true });
});

test("tenant tampering, quota enforcement, team access and last-owner protection", async ({
  page,
}) => {
  await login(page, ownerEmail);
  await page.goto(`/t/${tenantId}/branches`);
  const form = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Create branch" }) });
  await form.getByLabel("Branch name").fill("Tampered");
  await form.getByLabel("Branch code").fill("TAMPER");
  await form
    .locator("input[name=tenantId]")
    .evaluate((el, id) => ((el as HTMLInputElement).value = id), otherId);
  await form.getByRole("button", { name: "Create branch" }).click();
  await expect(form.locator("p[role=alert]")).toContainText("access denied");
  await admin.plan.update({ where: { id: planId }, data: { maxBranches: 1 } });
  await page.reload();
  await form.getByLabel("Branch name").fill("Over limit");
  await form.getByLabel("Branch code").fill("LIMIT");
  await form.getByRole("button", { name: "Create branch" }).click();
  await expect(form.locator("p[role=alert]")).toContainText(
    "Branch limit reached",
  );
  await admin.plan.update({ where: { id: planId }, data: { maxBranches: 5 } });
  await page.goto(`/t/${tenantId}/team`);
  const cashier = page
    .locator("details.panel")
    .filter({ has: page.locator("summary").filter({ hasText: "Cashier" }) })
    .first();
  await cashier.locator("summary").first().click();
  await cashier.getByLabel("Active membership").uncheck();
  await cashier
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(
    cashier.getByText("Changes saved.", { exact: true }),
  ).toBeVisible();
  const user = await admin.user.findUniqueOrThrow({
    where: { email: cashierEmail },
  });
  expect(await admin.session.count({ where: { userId: user.id } })).toBe(0);
  const owner = await admin.membership.findFirstOrThrow({
    where: { tenantId, user: { email: ownerEmail } },
  });
  const invite = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Send invitation" }) });
  await invite
    .getByLabel("Email address")
    .fill(`blocked-${suffix}@example.test`);
  await invite.getByLabel("Main branch", { exact: true }).check();
  await invite.evaluate((el, id) => {
    (el.querySelector("input[name=op]") as HTMLInputElement).value =
      "member.save";
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = "id";
    input.value = id;
    el.append(input);
    // Submit the tampered payload atomically before a pending React refresh
    // can restore the hidden operation field to the normal invite action.
    (el as HTMLFormElement).requestSubmit();
  }, owner.id);
  await expect(invite.locator("p[role=alert]")).toContainText(
    "Use ownership transfer",
  );
});

test("platform may defer initial MFA setup, enable it later, and cannot skip an enabled challenge", async ({
  page,
  browser,
}) => {
  const skipEmail = `skip-${suffix}@example.test`;
  await admin.user.create({
    data: {
      name: "Optional MFA admin",
      email: skipEmail,
      password: hashPassword(password),
      platform: true,
    },
  });
  await login(page, skipEmail, true);
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.waitForURL("**/platform");
  await expect(
    page.getByRole("link", { name: "Set up authenticator →" }),
  ).toBeVisible();
  const user = await admin.user.findUniqueOrThrow({
    where: { email: skipEmail },
  });
  const sessions = await admin.session.findMany({ where: { userId: user.id } });
  expect(sessions).toHaveLength(1);
  expect(sessions[0].mfa).toBe(false);
  expect(sessions[0].mfaSkipped).toBe(true);
  // Keep another deferred session open to verify enabling MFA revokes its bypass.
  const context = await browser.newContext();
  const other = await context.newPage();
  await login(other, skipEmail, true);
  await other.getByRole("button", { name: "Skip for now" }).click();
  await other.waitForURL("**/platform");
  await page.getByRole("link", { name: "Set up authenticator →" }).click();
  await page
    .getByRole("button", { name: "Set up authenticator", exact: true })
    .click();
  await page.getByText("Enter a setup key instead").click();
  const secret = await page.locator("code.secret").innerText();
  await page.getByLabel("Authenticator code").fill(
    new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(secret),
    }).generate(),
  );
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await page.waitForURL("**/platform");
  await other.goto("/platform");
  await other.waitForURL("**/mfa");
  await expect(other.getByRole("button", { name: "Skip for now" })).toHaveCount(
    0,
  );
  await context.close();
});
