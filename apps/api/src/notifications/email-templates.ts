import type { CodePurpose } from './notifications.service';

export type EmailMessage = { subject: string; text: string; html: string };

type EmailPurpose = Exclude<CodePurpose, 'verify_phone'>;

/** Codes expire after this many minutes (see VerificationCodesService). */
const CODE_TTL_MINUTES = 10;

const copy: Record<
  EmailPurpose,
  { subject: string; heading: string; intro: string; outro: string }
> = {
  verify_email: {
    subject: 'Verify your email for Nexora',
    heading: 'Verify your email',
    intro:
      'Enter this code in the Nexora app to confirm this is your email address.',
    outro: 'If you did not create a Nexora account, you can ignore this email.',
  },
  reset_password: {
    subject: 'Reset your Nexora password',
    heading: 'Reset your password',
    intro: 'Enter this code in the Nexora app, then choose a new password.',
    outro:
      'If you did not ask to reset your password, you can ignore this email — your password stays the same.',
  },
  login_otp: {
    subject: 'Your Nexora sign-in code',
    heading: 'Your sign-in code',
    intro: 'Enter this code in the Nexora app to sign in.',
    outro: 'If you did not try to sign in, you can ignore this email.',
  },
};

/** Email for a one-time code: verification, password reset or sign-in. */
export function codeEmail(purpose: CodePurpose, code: string): EmailMessage {
  if (purpose === 'verify_phone') {
    throw new Error('Phone verification codes are sent by SMS, not email');
  }
  const { subject, heading, intro, outro } = copy[purpose];
  return renderEmail({
    subject,
    heading,
    paragraphs: [intro],
    code,
    notes: [`The code expires in ${CODE_TTL_MINUTES} minutes.`, outro],
  });
}

/**
 * First email after signing up with email and password: a welcome that also carries the
 * verification code, so the new user gets one email instead of two.
 */
export function welcomeEmail(name: string | null, code: string): EmailMessage {
  const firstName = name?.trim().split(/\s+/)[0];
  return renderEmail({
    subject: 'Welcome to Nexora — verify your email',
    heading: firstName ? `Welcome, ${firstName}.` : 'Welcome to Nexora.',
    paragraphs: [
      'Nexora is your second brain: a calm place for notes, book highlights and what you learn each day, all connected and easy to find again.',
      'To finish setting up, enter this code in the app to verify your email address.',
    ],
    code,
    notes: [
      `The code expires in ${CODE_TTL_MINUTES} minutes. You can send a new one any time from your profile.`,
      'If you did not create a Nexora account, you can ignore this email.',
    ],
  });
}

type EmailContent = {
  subject: string;
  heading: string;
  paragraphs: string[];
  code: string;
  /** Small print under the code. */
  notes: string[];
};

/**
 * Renders the shared layout: a plain-text part (read by some clients and spam filters) and a
 * simple HTML part in the app's editorial style, using only inline styles and tables so it
 * renders in Gmail, Outlook and Apple Mail.
 */
function renderEmail({
  subject,
  heading,
  paragraphs,
  code,
  notes,
}: EmailContent): EmailMessage {
  const text = [
    heading,
    '',
    ...paragraphs.flatMap((paragraph) => [paragraph, '']),
    `    ${code}`,
    '',
    ...notes.flatMap((note) => [note, '']),
    '— Nexora',
  ].join('\n');

  const paragraphRows = paragraphs
    .map(
      (paragraph) => `
        <tr>
          <td style="font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:27px;color:#4A4741;padding-bottom:20px;">${escapeHtml(paragraph)}</td>
        </tr>`,
    )
    .join('');

  const noteRows = notes
    .map(
      (note, index) => `
        <tr>
          <td style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#6E6A63;padding-top:${index === 0 ? 16 : 12}px;">${escapeHtml(note)}</td>
        </tr>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#FBFAF7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBFAF7;">
  <tr>
    <td align="center" style="padding:40px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;">
        <tr>
          <td style="font-family:Georgia,'Times New Roman',serif;font-size:20px;font-style:italic;color:#191817;padding-bottom:32px;">Nexora</td>
        </tr>
        <tr>
          <td style="font-family:Georgia,'Times New Roman',serif;font-size:32px;line-height:38px;color:#191817;padding-bottom:16px;">${escapeHtml(heading)}</td>
        </tr>${paragraphRows}
        <tr>
          <td style="border-top:1px solid #191817;border-bottom:1px solid #E4E0D8;padding:22px 0;font-family:'Courier New',Courier,monospace;font-size:34px;letter-spacing:10px;color:#191817;text-align:center;">${escapeHtml(code)}</td>
        </tr>${noteRows}
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  return { subject, text, html };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
