import "dotenv/config";
import { randomBytes } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { db, scoped, audit } from "../src/lib/db";
import { hashPassword } from "../src/lib/crypto";
async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Local demo only");
  const email = "staff@example.test";
  if (await db.user.findUnique({ where: { email } })) {
    console.log("Staff account already exists; see .env.demo");
    return;
  }
  const password = randomBytes(18).toString("base64url");
  await scoped("seed", "", true, async (tx) => {
    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { slug: "al-noor" },
    });
    const role = await tx.role.findUniqueOrThrow({
      where: { tenantId_name: { tenantId: tenant.id, name: "Typing staff" } },
    });
    const branch = await tx.branch.findFirstOrThrow({
      where: { tenantId: tenant.id, active: true },
    });
    const user = await tx.user.create({
      data: {
        email,
        name: "Demo Typing Staff",
        password: hashPassword(password),
      },
    });
    await tx.membership.create({
      data: {
        tenantId: tenant.id,
        userId: user.id,
        roleId: role.id,
        branchIds: [branch.id],
      },
    });
    await audit(
      tx,
      "seed",
      null,
      "demo.staff_created",
      "Local typing staff login created",
    );
  });
  await appendFile(
    ".env.demo",
    `\nSTAFF_EMAIL=${email}\nSTAFF_PASSWORD=${password}\n`,
    { mode: 0o600 },
  );
  console.log(`Staff login: ${email}\nPassword: ${password}`);
}
main().finally(() => db.$disconnect());
