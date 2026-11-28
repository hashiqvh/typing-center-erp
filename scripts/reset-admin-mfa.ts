import "dotenv/config";
import { db, scoped, audit } from "../src/lib/db";
async function main() {
  const email = process.env.ADMIN_EMAIL;
  if (!email || process.env.CONFIRM_MFA_RESET !== "yes")
    throw new Error(
      "Set ADMIN_EMAIL and CONFIRM_MFA_RESET=yes after verifying the account owner.",
    );
  const u = await db.user.findUniqueOrThrow({ where: { email } });
  if (!u.platform) throw new Error("Not a platform administrator");
  await scoped("operator", "", true, async (tx) => {
    await tx.user.update({
      where: { id: u.id },
      data: { totpSecret: null, totpEnabled: false, lastTotpStep: 0 },
    });
    await tx.session.deleteMany({ where: { userId: u.id } });
    await audit(tx, "operator", null, "admin.mfa_reset", u.id);
  });
  console.log(
    "MFA reset and sessions revoked. Enrollment required at next sign-in.",
  );
}
main().finally(() => db.$disconnect());
