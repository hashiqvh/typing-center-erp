import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { randomUUID } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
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
  await admin.operation.deleteMany({ where: { tenantId: { in: ids } } });
  await admin.employee.deleteMany({ where: { tenantId: { in: ids } } });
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
test("platform MFA enrollment, direct owner login and access management", async ({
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
  await expect(form.getByLabel("Workspace slug")).toHaveCount(0);
  await form
    .getByLabel("Custom domain (optional)")
    .fill(`onboard-${suffix}.example.com`);
  await form.getByLabel("Owner name").fill("New Owner");
  await form.getByLabel("Owner email").fill(`invite-${suffix}@example.test`);
  await form.getByLabel("Owner password", { exact: true }).fill(password);
  await form
    .getByRole("button", { name: "Show owner password", exact: true })
    .click();
  await expect(
    form.getByLabel("Owner password", { exact: true }),
  ).toHaveAttribute("type", "text");
  await form
    .getByRole("button", { name: "Hide owner password", exact: true })
    .click();
  await form.getByLabel("Plan", { exact: true }).selectOption(planId);
  await form
    .getByRole("button", { name: "Create tenant", exact: true })
    .click();
  await expect(
    form.getByText("Tenant and owner login created.", { exact: false }),
  ).toBeVisible();
  await expect(form.locator(".invite-link a")).toHaveCount(0);
  const createdTenant = await admin.tenant.findFirstOrThrow({
    where: { name: `Onboard ${suffix}` },
    include: { customDomain: true },
  });
  expect(createdTenant.slug).toMatch(
    new RegExp(`^onboard-${suffix}-[a-f0-9]{12}$`),
  );
  expect(createdTenant.customDomain?.hostname).toBe(
    `onboard-${suffix}.example.com`,
  );
  await page.getByRole("link", { name: "Back to tenants" }).click();
  const tenantDetails = page.locator(`#tenant-${createdTenant.id}`);
  await tenantDetails.locator("summary").click();
  const domainSettings = tenantDetails.getByRole("region", {
    name: "Custom domain",
    exact: true,
  });
  await expect(
    domainSettings.getByText("Pending verification", { exact: true }),
  ).toBeVisible();
  await expect(
    domainSettings.getByText(`_counter-verify.onboard-${suffix}.example.com`, {
      exact: true,
    }),
  ).toBeVisible();
  await domainSettings
    .getByLabel("Domain name", { exact: true })
    .fill(`updated-${suffix}.example.com`);
  await domainSettings
    .getByRole("button", { name: "Save domain", exact: true })
    .click();
  await expect(
    domainSettings.getByText(`_counter-verify.updated-${suffix}.example.com`, {
      exact: true,
    }),
  ).toBeVisible();
  const updatedDomain = await admin.tenantDomain.findUniqueOrThrow({
    where: { tenantId: createdTenant.id },
  });
  expect(updatedDomain.verificationToken).not.toBe(
    createdTenant.customDomain?.verificationToken,
  );
  expect(updatedDomain.verifiedUntil).toBeNull();
  const context = await browser.newContext();
  const ownerPage = await context.newPage();
  await login(ownerPage, `invite-${suffix}@example.test`);
  await ownerPage.waitForURL(`**/t/${createdTenant.id}/overview`);
  const ownerSettings = tenantDetails.getByRole("region", {
    name: "Owner login",
    exact: true,
  });
  const replacement = `Updated-${password}`;
  await ownerSettings
    .getByLabel("New owner password", { exact: true })
    .fill(replacement);
  await ownerSettings
    .getByRole("button", { name: "Update owner password", exact: true })
    .click();
  await expect(
    ownerSettings.getByText("Password updated.", { exact: false }),
  ).toBeVisible();
  await ownerPage.goto(`/t/${createdTenant.id}/overview`);
  await ownerPage.waitForURL("**/login");
  await ownerPage
    .getByLabel("Email address")
    .fill(`invite-${suffix}@example.test`);
  await ownerPage.getByLabel("Password", { exact: true }).fill(password);
  await ownerPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(ownerPage.locator("p[role=alert]")).toContainText("incorrect");
  await ownerPage.getByLabel("Password", { exact: true }).fill(replacement);
  await ownerPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await ownerPage.waitForURL(`**/t/${createdTenant.id}/overview`);
  page.on("dialog", (dialog) => dialog.accept());
  await ownerSettings
    .getByRole("button", { name: "Disable owner login", exact: true })
    .click();
  await expect(
    ownerSettings.getByRole("button", {
      name: "Enable owner login",
      exact: true,
    }),
  ).toBeVisible();
  await ownerPage.goto(`/t/${createdTenant.id}/overview`);
  await ownerPage.waitForURL("**/login");
  await ownerPage
    .getByLabel("Email address")
    .fill(`invite-${suffix}@example.test`);
  await ownerPage.getByLabel("Password", { exact: true }).fill(replacement);
  await ownerPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(ownerPage.locator("p[role=alert]")).toContainText("disabled");
  await ownerSettings
    .getByRole("button", { name: "Enable owner login", exact: true })
    .click();
  await expect(
    ownerSettings.getByRole("button", {
      name: "Disable owner login",
      exact: true,
    }),
  ).toBeVisible();
  await ownerSettings
    .getByRole("button", { name: "Disable tenant", exact: true })
    .click();
  await expect(
    ownerSettings.getByRole("button", { name: "Enable tenant", exact: true }),
  ).toBeVisible();
  expect(
    (await admin.tenant.findUniqueOrThrow({ where: { id: createdTenant.id } }))
      .status,
  ).toBe("suspended");
  await ownerSettings
    .getByRole("button", { name: "Enable tenant", exact: true })
    .click();
  await expect(
    ownerSettings.getByRole("button", { name: "Disable tenant", exact: true }),
  ).toBeVisible();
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
  const user = await admin.user.findUniqueOrThrow({
    where: { email: cashierEmail },
  });
  const membership = await admin.membership.findUniqueOrThrow({
    where: { tenantId_userId: { tenantId, userId: user.id } },
  });
  const employee = await admin.employee.create({
    data: {
      tenantId,
      branchId: membership.branchIds[0],
      userId: user.id,
      name: "Cashier employee",
      staffNumber: "CASH",
      jobTitle: "Cashier",
    },
  });
  await page.goto(`/t/${tenantId}/team`);
  await expect(page).toHaveURL(`/t/${tenantId}/employees`);
  await expect(
    page.getByRole("link", { name: "Team members", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("link", { name: "Cashier employee", exact: true })
    .click();
  const access = page.locator("form").filter({
    has: page.getByRole("button", { name: "Save login access", exact: true }),
  });
  await access.getByLabel("Login status").selectOption("false");
  await access
    .getByRole("button", { name: "Save login access", exact: true })
    .click();
  await expect(
    access.getByText("Staff access saved. Previous sessions signed out.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(await admin.session.count({ where: { userId: user.id } })).toBe(0);
  const owner = await admin.membership.findFirstOrThrow({
    where: { tenantId, user: { email: ownerEmail } },
  });
  await access.evaluate((el, roleId) => {
    const select = el.querySelector(
      'select[name="roleId"]',
    ) as HTMLSelectElement;
    const option = new Option("Owner", roleId);
    select.add(option);
    select.value = roleId;
    (el as HTMLFormElement).requestSubmit();
  }, owner.roleId);
  await expect(access.locator("p[role=alert]")).toContainText(
    "Choose a staff role",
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

test("custom domains bind login, sessions, tenant paths and platform access", async ({
  browser,
  request,
}) => {
  const hostname = `portal-${suffix}.example.com`;
  await admin.tenantDomain.create({
    data: { tenantId, hostname, verificationToken: "browser-test-token" },
  });
  // This local gateway simulates Caddy preserving a custom Host and browser Origin.
  const gateway = createServer((req, res) => {
    const upstream = httpRequest(
      {
        hostname: "127.0.0.1",
        port: 3000,
        path: req.url,
        method: req.method,
        headers: {
          ...req.headers,
          host: hostname,
          "x-forwarded-host": hostname,
          ...(req.headers.origin ? { origin: `http://${hostname}` } : {}),
        },
      },
      (incoming) => {
        res.writeHead(incoming.statusCode ?? 502, incoming.headers);
        incoming.pipe(res);
      },
    );
    upstream.on("error", () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  });
  await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  await admin.user.create({
    data: {
      name: "Other tenant user",
      email: `outsider-${suffix}@example.test`,
      password: hashPassword(password),
    },
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    expect((await request.get(`${base}/login`)).status()).toBe(421);
    expect(
      (
        await request.get(`/api/internal/domain-allowed?domain=${hostname}`)
      ).status(),
    ).toBe(403);
    await admin.tenantDomain.update({
      where: { tenantId },
      data: {
        verifiedAt: new Date(),
        verifiedUntil: new Date(Date.now() + 86400000),
      },
    });
    expect(
      (
        await request.get(`/api/internal/domain-allowed?domain=${hostname}`)
      ).status(),
    ).toBe(204);
    await page.goto(`${base}/login`);
    await expect(
      page.getByRole("heading", {
        name: `Browser Center ${suffix}`,
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Platform sign-in" }),
    ).toHaveCount(0);
    await page
      .getByLabel("Email address")
      .fill(`outsider-${suffix}@example.test`);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(
      "You do not have access to this typing center.",
    );
    await page.getByLabel("Email address").fill(ownerEmail);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`**/t/${tenantId}/overview`);
    expect((await context.request.get(`${base}/platform`)).status()).toBe(403);
    expect(
      (await context.request.get(`${base}/t/${otherId}/overview`)).status(),
    ).toBe(403);
    const workspaces = await context.request.get(`${base}/workspaces`, {
      maxRedirects: 0,
    });
    expect(workspaces.headers().location).toBe(`/t/${tenantId}/overview`);
    await admin.tenantDomain.update({
      where: { tenantId },
      data: { verifiedUntil: new Date(0) },
    });
    expect(
      (await context.request.get(`${base}/t/${tenantId}/overview`)).status(),
    ).toBe(421);
    expect(
      (
        await request.get(`/api/internal/domain-allowed?domain=${hostname}`)
      ).status(),
    ).toBe(403);
  } finally {
    await context.close();
    await new Promise<void>((resolve) => gateway.close(() => resolve()));
    await admin.tenantDomain.deleteMany({ where: { tenantId } });
  }
});

test("owner creates staff login from Employees; staff is limited to its role and branch", async ({
  page,
  browser,
}) => {
  await login(page, ownerEmail);
  await page.goto(`/t/${tenantId}/employees?id=new`);
  await page
    .getByLabel("Employee name", { exact: true })
    .fill("Login test staff");
  await page.getByLabel("Staff number", { exact: true }).fill("LOGIN-TEST");
  await page.getByLabel("Job title", { exact: true }).fill("Typist");
  await page
    .getByRole("button", { name: "Save employee", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Login & permissions", exact: true }),
  ).toBeVisible();
  const employeeUrl = page.url();
  const form = page.locator("form").filter({
    has: page.getByRole("button", {
      name: "Create staff login",
      exact: true,
    }),
  });
  const email = `staff-login-${suffix}@example.test`;
  await form.getByLabel("Login email", { exact: true }).fill(email);
  await form.getByLabel("Staff password", { exact: true }).fill(password);
  await form.getByRole("button", { name: "Show staff password" }).click();
  await expect(
    form.getByLabel("Staff password", { exact: true }),
  ).toHaveAttribute("type", "text");
  await form
    .getByRole("button", { name: "Create staff login", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Save login access", exact: true }),
  ).toBeVisible();
  const member = await admin.membership.findFirstOrThrow({
    where: { tenantId, user: { email } },
  });
  expect(member.branchIds).toHaveLength(1);
  await page.getByRole("link", { name: "My profile", exact: true }).click();
  await expect(
    page
      .locator("aside")
      .getByRole("button", { name: "Sign out", exact: true }),
  ).toHaveCount(0);
  await page.waitForURL("**/profile?*");
  const profileUrl = page.url();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(profileUrl);
  expect(
    (await page.context().cookies()).some((c) => c.name === "erp_session"),
  ).toBe(true);
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Sign out", exact: true })
    .press("Enter");
  await expect(page).toHaveURL(/\/login$/);
  await page.goto(`/t/${tenantId}/overview`);
  await expect(page).toHaveURL(/\/login/);
  await login(page, email);
  await page.goto(`/t/${tenantId}/overview`);
  await expect(
    page.getByRole("link", { name: "Customers", exact: true }),
  ).toBeVisible();
  for (const name of [
    "Team members",
    "Employees",
    "Roles & permissions",
    "Expenses",
    "Payments",
  ])
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Switch branch", { exact: true })).toHaveCount(
    0,
  );

  const secondBranch = await admin.branch.create({
    data: { tenantId, name: "Assigned second branch", code: "STAFF2" },
  });
  const forbiddenBranch = await admin.branch.create({
    data: { tenantId, name: "Unassigned branch", code: "PRIVATE" },
  });
  await admin.membership.update({
    where: { id: member.id },
    data: { branchIds: [...member.branchIds, secondBranch.id] },
  });
  await page.reload();
  const switcher = page
    .locator("header")
    .getByLabel("Switch branch", { exact: true });
  await expect(switcher.locator("option")).toHaveCount(3);
  await expect(
    switcher.locator(`option[value="${forbiddenBranch.id}"]`),
  ).toHaveCount(0);
  await switcher.selectOption(secondBranch.id);
  await expect(switcher).toHaveValue(secondBranch.id);
  await page.goto(`/t/${tenantId}/overview?branch=${forbiddenBranch.id}`);
  await expect(
    page.getByText("This workspace could not be opened.", { exact: true }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/customers?id=new`);
  await expect(
    page.getByRole("heading", { name: "New customer", exact: true }),
  ).toBeVisible();
  await page.goto(`/t/${tenantId}/roles`);
  await expect(
    page.getByText("This workspace could not be opened.", { exact: true }),
  ).toBeVisible();
  const ownerContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  try {
    await login(ownerPage, ownerEmail);
    await ownerPage.goto(employeeUrl);
    await ownerPage.getByLabel("Login status").selectOption("false");
    await ownerPage
      .getByRole("button", { name: "Save login access", exact: true })
      .click();
    await expect(
      ownerPage.getByText("Staff access saved. Previous sessions signed out.", {
        exact: true,
      }),
    ).toBeVisible();
    await page.goto(`/t/${tenantId}/overview`);
    await expect(page).toHaveURL(/\/login/);
  } finally {
    await ownerContext.close();
  }
});
