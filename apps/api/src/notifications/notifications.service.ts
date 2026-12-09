import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

import { ENV, type Env } from '../config/env';
import { codeEmail, welcomeEmail, type EmailMessage } from './email-templates';

export type CodePurpose =
  'verify_email' | 'verify_phone' | 'login_otp' | 'reset_password';

/**
 * Delivers one-time codes.
 * - Email: `MAIL_TRANSPORT=smtp` sends real email with nodemailer; `log` writes codes to the server
 *   log for development and is refused in production by `loadEnv`.
 * - SMS: only the `log` transport exists until an SMS provider is chosen.
 */
@Injectable()
export class NotificationsService
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(NotificationsService.name);
  private readonly mailer: Transporter | null;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.mailer =
      env.MAIL_TRANSPORT === 'smtp'
        ? createTransport({
            host: env.SMTP_HOST,
            port: env.SMTP_PORT,
            secure: env.SMTP_SECURE,
            // Refuse to send credentials or codes over an unencrypted connection.
            requireTLS: !env.SMTP_SECURE,
            auth: env.SMTP_USER
              ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
              : undefined,
            // Nodemailer's defaults wait minutes; a request should fail fast instead.
            connectionTimeout: 10_000,
            greetingTimeout: 10_000,
            socketTimeout: 20_000,
          })
        : null;
  }

  /** Checks the SMTP login at startup so a wrong host or password shows up immediately. */
  async onModuleInit() {
    if (!this.mailer) {
      return;
    }
    try {
      await this.mailer.verify();
      this.logger.log(
        `SMTP ready: ${this.env.SMTP_HOST}:${this.env.SMTP_PORT}`,
      );
    } catch (error) {
      // Not fatal: the API keeps serving everything else and reports send failures per request.
      this.logger.error(
        `SMTP check failed for ${this.env.SMTP_HOST}:${this.env.SMTP_PORT}: ${describe(error)}`,
      );
    }
  }

  onApplicationShutdown() {
    this.mailer?.close();
  }

  sendEmailCode(to: string, purpose: CodePurpose, code: string): Promise<void> {
    return this.sendEmail(to, purpose, codeEmail(purpose, code), code);
  }

  /** Welcome email for a new email+password account, carrying its verification code. */
  sendWelcomeEmail(
    to: string,
    name: string | null,
    code: string,
  ): Promise<void> {
    return this.sendEmail(to, 'welcome', welcomeEmail(name, code), code);
  }

  /**
   * Sends through SMTP, or logs in development. Failures are logged and become a 503 so callers
   * never see (or leak) raw SMTP errors.
   */
  private async sendEmail(
    to: string,
    kind: string,
    message: EmailMessage,
    code: string,
  ): Promise<void> {
    if (!this.mailer) {
      this.logger.log(
        `[dev mail] to=${to} subject="${message.subject}" code=${code}`,
      );
      return;
    }

    try {
      const info = await this.mailer.sendMail({
        from: this.env.MAIL_FROM,
        to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      this.logger.log(
        `Email "${kind}" sent to ${maskEmail(to)} (${String(info.messageId)})`,
      );
    } catch (error) {
      this.logger.error(
        `Email "${kind}" to ${maskEmail(to)} failed: ${describe(error)}`,
      );
      throw new ServiceUnavailableException(
        'We could not send the email right now. Please try again in a few minutes.',
      );
    }
  }

  async sendSmsCode(
    to: string,
    purpose: CodePurpose,
    code: string,
  ): Promise<void> {
    switch (this.env.SMS_TRANSPORT) {
      case 'log':
        this.logger.log(`[dev sms] to=${to} purpose=${purpose} code=${code}`);
        return;
    }
  }
}

/** `reader@example.com` → `r***@example.com`, so logs do not collect full addresses. */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.charAt(0)}***@${domain}`;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
