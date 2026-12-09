import { codeEmail, welcomeEmail } from './email-templates';

describe('codeEmail', () => {
  it.each(['verify_email', 'reset_password', 'login_otp'] as const)(
    'puts the %s code in both the text and HTML parts',
    (purpose) => {
      const email = codeEmail(purpose, '042917');

      expect(email.subject).toMatch(/Nexora/);
      expect(email.text).toContain('042917');
      expect(email.html).toContain('042917');
      expect(email.text).toContain('expires in 10 minutes');
    },
  );

  it('escapes anything inserted into the HTML', () => {
    const email = codeEmail('verify_email', '<b>1</b>');

    expect(email.html).not.toContain('<b>1</b>');
    expect(email.html).toContain('&lt;b&gt;1&lt;/b&gt;');
  });

  it('refuses phone verification, which goes by SMS', () => {
    expect(() => codeEmail('verify_phone', '123456')).toThrow(/SMS/);
  });
});

describe('welcomeEmail', () => {
  it('greets by first name and carries the verification code', () => {
    const email = welcomeEmail('Ada Lovelace', '519003');

    expect(email.subject).toBe('Welcome to Nexora — verify your email');
    expect(email.text).toContain('Welcome, Ada.');
    expect(email.html).toContain('Welcome, Ada.');
    expect(email.text).toContain('519003');
    expect(email.html).toContain('519003');
  });

  it('falls back to a generic greeting without a name', () => {
    expect(welcomeEmail(null, '519003').text).toContain('Welcome to Nexora.');
    expect(welcomeEmail('   ', '519003').text).toContain('Welcome to Nexora.');
  });

  it('escapes the name in HTML', () => {
    const email = welcomeEmail('<script>x</script>', '519003');

    expect(email.html).not.toContain('<script>');
  });
});
