import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

const transporter = env.mail.host
  ? nodemailer.createTransport({
      host: env.mail.host,
      port: env.mail.port,
      auth: env.mail.user ? { user: env.mail.user, pass: env.mail.pass } : undefined,
    })
  : null;

export async function sendMail({ to, subject, text, html }) {
  if (!transporter) {
    // No SMTP configured: print the email so you can copy links during development.
    console.log(`\n[mail:dev] to=${to}\nsubject=${subject}\n${text}\n`);
    return;
  }
  await transporter.sendMail({ from: env.mail.from, to, subject, text, html: html || undefined });
}
