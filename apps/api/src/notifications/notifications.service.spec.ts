import { ServiceUnavailableException } from '@nestjs/common';

import { loadEnv, type Env } from '../config/env';
import { maskEmail, NotificationsService } from './notifications.service';

const sendMail = jest.fn();
const verify = jest.fn();
const close = jest.fn();
const createTransport = jest.fn((_options: unknown) => ({
  sendMail,
  verify,
  close,
}));

jest.mock('nodemailer', () => ({
  createTransport: (options: unknown) => createTransport(options),
}));

const base = {
  DATABASE_URL: 'postgres://localhost/nexora',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  CODE_HASH_SECRET: 'y'.repeat(32),
};

const smtpEnv: Env = loadEnv({
  ...base,
  MAIL_TRANSPORT: 'smtp',
  MAIL_FROM: 'Nexora <no-reply@example.com>',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  SMTP_USER: 'apikey',
  SMTP_PASS: 'secret',
});

describe('NotificationsService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('configures an encrypted SMTP connection with short timeouts', () => {
    new NotificationsService(smtpEnv);

    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.example.com',
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user: 'apikey', pass: 'secret' },
        connectionTimeout: 10_000,
      }),
    );
  });

  it('sends the code email from MAIL_FROM', async () => {
    sendMail.mockResolvedValueOnce({ messageId: '<id@example.com>' });
    const service = new NotificationsService(smtpEnv);

    await service.sendEmailCode(
      'reader@example.com',
      'reset_password',
      '123456',
    );

    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'Nexora <no-reply@example.com>',
        to: 'reader@example.com',
        subject: 'Reset your Nexora password',
        text: expect.stringContaining('123456'),
        html: expect.stringContaining('123456'),
      }),
    );
  });

  it('sends the welcome email with the code', async () => {
    sendMail.mockResolvedValueOnce({ messageId: '<id@example.com>' });
    const service = new NotificationsService(smtpEnv);

    await service.sendWelcomeEmail(
      'reader@example.com',
      'Reader One',
      '654321',
    );

    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'reader@example.com',
        subject: 'Welcome to Nexora — verify your email',
        text: expect.stringContaining('654321'),
      }),
    );
  });

  it('turns an SMTP failure into a 503 instead of leaking the error', async () => {
    sendMail.mockRejectedValueOnce(new Error('535 Authentication failed'));
    const service = new NotificationsService(smtpEnv);

    await expect(
      service.sendEmailCode('reader@example.com', 'verify_email', '123456'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('does not fail startup when the SMTP check fails', async () => {
    verify.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    const service = new NotificationsService(smtpEnv);

    await expect(service.onModuleInit()).resolves.toBeUndefined();
  });

  it('only logs codes with the log transport', async () => {
    const service = new NotificationsService(loadEnv(base));

    await service.sendEmailCode('reader@example.com', 'verify_email', '123456');

    expect(createTransport).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('masks addresses for logs', () => {
    expect(maskEmail('reader@example.com')).toBe('r***@example.com');
  });
});
