import nodemailer from 'nodemailer';

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getEnvVar(...names: string[]): string | undefined {
  for (const name of names) {
    const matchedKey = Object.keys(process.env).find(
      (k) => k.trim().toUpperCase() === name.toUpperCase()
    );
    const val = matchedKey ? process.env[matchedKey]?.trim() : undefined;
    if (val) return val;
  }
  return undefined;
}

export function isEmailServiceConfigured(): boolean {
  const resendKey = getEnvVar('RESEND_API_KEY');
  const smtpUser = getEnvVar('SMTP_USER', 'GMAIL_USER', 'EMAIL_USER');
  const smtpPass = getEnvVar('SMTP_PASS', 'GMAIL_APP_PASSWORD', 'EMAIL_PASS');
  return Boolean(resendKey || (smtpUser && smtpPass));
}

export interface SendOtpEmailResult {
  sent: boolean;
  notConfigured?: boolean;
  provider?: 'resend' | 'smtp';
  error?: string;
}

export async function sendPasswordResetOtpEmail(params: {
  to: string;
  fullName?: string;
  code: string;
  systemName?: string;
}): Promise<SendOtpEmailResult> {
  const to = String(params.to || '').trim();
  const code = String(params.code || '').trim();
  const fullName = escapeHtml(params.fullName || 'المستخدم الكريم');
  const systemName = escapeHtml(params.systemName || 'سَنَد Tax - مساعد الجمارك والضرائب');

  const subject = `رمز التحقق لإعادة تعيين كلمة المرور - ${params.systemName || 'سَنَد Tax'}`;
  const textBody = `مرحباً ${params.fullName || ''}،\n\nرمز التحقق الخاص بك لإعادة تعيين كلمة المرور هو: ${code}\nهذا الرمز صالح لمدة 10 دقائق فقط.\nإذا لم تطلب تغيير كلمة المرور، يرجى تجاهل هذه الرسالة.`;

  const htmlBody = `
    <div dir="rtl" style="font-family: 'Segoe UI', Tahoma, Arial, sans-serif; background-color: #f8fafc; padding: 32px 16px; color: #0f172a;">
      <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 20px rgba(15, 42, 36, 0.08);">
        <div style="background: linear-gradient(135deg, #0b1f1a, #0f2a24); padding: 24px 28px; color: #ffffff; text-align: right;">
          <div style="font-size: 18px; font-weight: 700; margin-bottom: 4px;">${systemName}</div>
          <div style="font-size: 12px; color: #a7d9c0;">استعادة وتعيين كلمة المرور</div>
        </div>
        <div style="padding: 28px; text-align: right; line-height: 1.7;">
          <p style="margin: 0 0 12px 0; font-size: 15px;">مرحباً <strong>${fullName}</strong>،</p>
          <p style="margin: 0 0 20px 0; font-size: 14px; color: #475569;">
            تم استلام طلب لإعادة تعيين كلمة المرور الخاصة بحسابك. يرجى إدخال رمز التحقق التالي في نافذة استعادة كلمة المرور:
          </p>
          <div style="background: #f0fdf4; border: 1.5px dashed #10b981; border-radius: 12px; padding: 18px; text-align: center; margin: 20px 0;">
            <div style="font-size: 11px; color: #065f46; font-weight: 600; margin-bottom: 6px;">رمز التحقق السري</div>
            <div dir="ltr" style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #0b1f1a; font-family: monospace;">${escapeHtml(code)}</div>
          </div>
          <p style="margin: 0 0 8px 0; font-size: 12px; color: #64748b;">
            • صلاحية هذا الرمز <strong>10 دقائق</strong> فقط من وقت الإرسال.
          </p>
          <p style="margin: 0; font-size: 12px; color: #64748b;">
            • إذا لم تقم بطلب تغيير كلمة المرور، يرجى تجاهل هذا البريد وعدم مشاركة الرمز مع أي شخص.
          </p>
        </div>
        <div style="background: #f1f5f9; padding: 14px 28px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0;">
          رسالة آلية من منظومة ${systemName}
        </div>
      </div>
    </div>
  `;

  // 1. Try Resend HTTP API first if configured
  const resendKey = getEnvVar('RESEND_API_KEY');
  if (resendKey) {
    try {
      const fromEmail = getEnvVar('SMTP_FROM', 'EMAIL_FROM') || 'onboarding@resend.dev';
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [to],
          subject,
          html: htmlBody,
          text: textBody,
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        console.error('[Email Resend Error]', resp.status, errBody);
        return { sent: false, provider: 'resend', error: 'تعذر إرسال البريد الإلكتروني عبر مزود الإرسال.' };
      }
      return { sent: true, provider: 'resend' };
    } catch (err: any) {
      console.error('[Email Resend Exception]', err);
      return { sent: false, provider: 'resend', error: err?.message || 'خطأ في الاتصال بمزود البريد.' };
    }
  }

  // 2. Try Nodemailer SMTP / Gmail
  const smtpUser = getEnvVar('SMTP_USER', 'GMAIL_USER', 'EMAIL_USER');
  const rawSmtpPass = getEnvVar('SMTP_PASS', 'GMAIL_APP_PASSWORD', 'EMAIL_PASS');
  const smtpHost = getEnvVar('SMTP_HOST');
  const smtpPort = Number(getEnvVar('SMTP_PORT') || 587);
  const smtpPass =
    rawSmtpPass && (!smtpHost || smtpHost.toLowerCase().includes('gmail'))
      ? rawSmtpPass.replace(/\s+/g, '')
      : rawSmtpPass;

  if (smtpUser && smtpPass) {
    try {
      const transporter = smtpHost
        ? nodemailer.createTransport({
            host: smtpHost,
            port: smtpPort,
            secure: smtpPort === 465,
            auth: { user: smtpUser, pass: smtpPass },
          })
        : nodemailer.createTransport({
            service: 'gmail',
            auth: { user: smtpUser, pass: smtpPass },
          });

      const fromAddress = getEnvVar('SMTP_FROM', 'EMAIL_FROM') || smtpUser;
      await transporter.sendMail({
        from: fromAddress,
        to,
        subject,
        text: textBody,
        html: htmlBody,
      });

      return { sent: true, provider: 'smtp' };
    } catch (err: any) {
      console.error('[Email SMTP Error]', err);
      return { sent: false, provider: 'smtp', error: err?.message || 'فشل إرسال البريد الإلكتروني عبر SMTP.' };
    }
  }

  return {
    sent: false,
    notConfigured: true,
    error: 'خدمة إرسال البريد الإلكتروني غير مُعدّة حالياً على الخادم.',
  };
}
