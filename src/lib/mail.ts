import nodemailer from "nodemailer";
export async function sendMail(to: string, subject: string, text: string) {
  if (!process.env.SMTP_URL) {
    if (process.env.NODE_ENV === "production")
      throw new Error("SMTP is not configured");
    return false;
  }
  await nodemailer.createTransport(process.env.SMTP_URL).sendMail({
    from: process.env.MAIL_FROM ?? "ERP <noreply@example.com>",
    to,
    subject,
    text,
  });
  return true;
}
export function appUrl() {
  return process.env.APP_URL ?? "http://localhost:3000";
}
