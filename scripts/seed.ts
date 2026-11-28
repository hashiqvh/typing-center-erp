import "dotenv/config";
import { db, scoped, audit } from "../src/lib/db";
import { hashPassword } from "../src/lib/crypto";
import { presets } from "../src/lib/permissions";
async function main() {
  const production = process.env.NODE_ENV === "production";
  if (production) throw new Error("Demo seed is disabled in production");
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 12)
    throw new Error(
      "Set DEMO_PASSWORD (at least 12 characters) before seeding",
    );
  await scoped("seed", "", true, async (tx) => {
    const plan = await tx.plan.upsert({
      where: { name: "Business" },
      create: {
        name: "Business",
        monthlyPrice: 249,
        maxBranches: 5,
        maxUsers: 25,
        storageMb: 2048,
      },
      update: {},
    });
    await tx.plan.upsert({
      where: { name: "Starter" },
      create: {
        name: "Starter",
        monthlyPrice: 99,
        maxBranches: 1,
        maxUsers: 5,
        storageMb: 512,
      },
      update: {},
    });
    await tx.plan.upsert({
      where: { name: "Scale" },
      create: {
        name: "Scale",
        monthlyPrice: 499,
        maxBranches: 15,
        maxUsers: 100,
        storageMb: 10240,
      },
      update: {},
    });
    const tenant = await tx.tenant.upsert({
      where: { slug: "al-noor" },
      create: {
        name: "Al Noor Typing Center",
        arabicName: "مركز النور للطباعة",
        slug: "al-noor",
        email: "hello@alnoor.example",
        address: "Al Karama, Dubai",
        planId: plan.id,
        subscription: "trial",
        renewsAt: new Date(Date.now() + 30 * 86400000),
      },
      update: {},
    });
    const branch = await tx.branch.upsert({
      where: { tenantId_code: { tenantId: tenant.id, code: "KARAMA" } },
      create: {
        tenantId: tenant.id,
        name: "Al Karama",
        code: "KARAMA",
        address: "Al Karama, Dubai",
      },
      update: {},
    });
    await tx.branch.upsert({
      where: { tenantId_code: { tenantId: tenant.id, code: "DEIRA" } },
      create: {
        tenantId: tenant.id,
        name: "Deira",
        code: "DEIRA",
        address: "Deira, Dubai",
      },
      update: {},
    });
    for (const [name, p] of Object.entries(presets))
      await tx.role.upsert({
        where: { tenantId_name: { tenantId: tenant.id, name } },
        create: {
          tenantId: tenant.id,
          name,
          permissions: p,
          owner: name === "Owner",
        },
        update: {},
      });
    const owner = await tx.role.findUniqueOrThrow({
      where: { tenantId_name: { tenantId: tenant.id, name: "Owner" } },
    });
    const user = await tx.user.upsert({
      where: { email: "owner@example.test" },
      create: {
        name: "Amina Hassan",
        email: "owner@example.test",
        password: hashPassword(password),
      },
      update: {},
    });
    await tx.membership.upsert({
      where: { tenantId_userId: { tenantId: tenant.id, userId: user.id } },
      create: {
        tenantId: tenant.id,
        userId: user.id,
        roleId: owner.id,
        branchIds: [branch.id],
      },
      update: {},
    });
    await audit(
      tx,
      "seed",
      null,
      "demo.seeded",
      "Created local demonstration workspace",
    );
  });
  console.log(
    "Demo workspace ready. Login: owner@example.test (password supplied through DEMO_PASSWORD).",
  );
}
main().finally(() => db.$disconnect());
