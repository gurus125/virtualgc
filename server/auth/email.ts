import nodemailer from "nodemailer";
import { config } from "../config";
import { log } from "../log";

/**
 * Replaceable email layer. With SMTP configured it sends real mail;
 * otherwise (development) it prints the link to the server log.
 */
export interface Mailer {
  sendMagicLink(to: string, name: string, link: string): Promise<void>;
}

class SmtpMailer implements Mailer {
  private t = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
  async sendMagicLink(to: string, name: string, link: string) {
    await this.t.sendMail({
      from: config.smtp.from,
      to,
      subject: "Your login link",
      text: `Hi ${name},\n\nTap this link to log in (valid for 15 minutes):\n${link}\n\nIf you did not ask for this, ignore this email.`,
      html: `<p>Hi ${escapeHtml(name)},</p><p><a href="${link}" style="display:inline-block;padding:12px 20px;background:#10b981;color:#000;border-radius:8px;text-decoration:none;font-weight:600">Log in</a></p><p>The link is valid for 15 minutes. If you did not ask for this, ignore this email.</p>`,
    });
  }
}

/** Last link per address, readable only through the dev/test routes. */
export const devLastLinks = new Map<string, string>();

class ConsoleMailer implements Mailer {
  async sendMagicLink(to: string, _name: string, link: string) {
    if (!config.dev) {
      log.error("email.not_configured: set SMTP_HOST to send login links", { to });
      return;
    }
    devLastLinks.set(to, link);
    log.info("email.magic_link (dev: no SMTP configured)", { to, link });
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export const mailer: Mailer = config.smtp.host ? new SmtpMailer() : new ConsoleMailer();
