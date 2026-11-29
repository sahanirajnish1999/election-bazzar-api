import nodemailer, { Transporter } from "nodemailer";

export interface SendOtpEmailPayload {
  to: string;
  name?: string;
  otp: string;
  expiryMinutes?: number;
}

export interface AccountCreatedEmailPayload {
  to: string;
  name: string;
  roleLabel: "Admin" | "SubAdmin";
  branchName?: string;
  branchCode?: string;
  password: string;
  createdByName: string;
}

let cachedTransporter: Transporter | null = null;

const getTransporter = (): Transporter | null => {
  const user = process.env.EMAIL_USER?.trim();
  const rawPass = process.env.EMAIL_PASS?.trim();

  if (!user || !rawPass) {
    console.warn(
      "[EMAIL] EMAIL_USER or EMAIL_PASS is not configured in .env; skipping email delivery"
    );
    return null;
  }

  // Gmail app passwords can have spaces ("vorc xyws tgcq biuh") or be compact ("vorcxywstgcqbiuh")
  // Both work in nodemailer, but trimming and keeping as-is is standard.
  const pass = rawPass.replace(/["']/g, "").trim();

  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
    });
  }

  return cachedTransporter;
};

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Sends a 6-digit OTP verification email for login
 */
export const sendOtpEmail = async (
  payload: SendOtpEmailPayload
): Promise<{ success: boolean; messageId?: string; error?: string }> => {
  const transporter = getTransporter();
  if (!transporter) {
    return {
      success: false,
      error: "Email transporter not configured. Please check EMAIL_USER and EMAIL_PASS.",
    };
  }

  const from = process.env.EMAIL_USER!.trim();
  const userName = (payload.name || "Customer").trim();
  const subject = `${payload.otp} is your Canvas verification code`;
  const expiry = payload.expiryMinutes || 10;

  const text = [
    `Hello ${userName},`,
    "",
    `Your verification code for Canvas login is: ${payload.otp}`,
    "",
    `This OTP is valid for ${expiry} minutes. Please do not share this code with anyone.`,
    "",
    "If you did not request this login, you can safely ignore this email.",
    "",
    "Best regards,",
    "The Canvas Team",
  ].join("\n");

  const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <title>Canvas Login Verification</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f7f4ec; margin: 0; padding: 24px; color: #1c1917; }
        .container { max-width: 480px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px border #e7e5e4; box-shadow: 0 10px 25px rgba(0,0,0,0.06); }
        .header { background: #1c1917; padding: 24px; text-align: center; }
        .header h1 { margin: 0; color: #ffffff; font-size: 20px; font-weight: 600; letter-spacing: 0.5px; }
        .content { padding: 32px 28px; }
        .greeting { font-size: 16px; font-weight: 500; margin-bottom: 12px; color: #292524; }
        .desc { font-size: 14px; line-height: 1.6; color: #57534e; margin-bottom: 24px; }
        .otp-box { background: #fafaf9; border: 2px dashed #d6d3d1; border-radius: 12px; padding: 18px; text-align: center; margin: 24px 0; }
        .otp-code { font-family: 'Courier New', monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #ea580c; margin: 0; }
        .expiry-note { font-size: 12px; color: #78716c; margin-top: 16px; text-align: center; }
        .footer { background: #fafaf9; padding: 18px 24px; text-align: center; font-size: 11px; color: #a8a29e; border-top: 1px solid #f5f5f4; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>Canvas</h1>
        </div>
        <div class="content">
          <div class="greeting">Hello ${escapeHtml(userName)},</div>
          <div class="desc">
            Please use the verification code below to securely log in to your account.
          </div>
          
          <div class="otp-box">
            <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 1px; color: #78716c;">Your One-Time Password</p>
            <div class="otp-code">${escapeHtml(payload.otp)}</div>
          </div>

          <div class="expiry-note">
            ⏳ This code is valid for <strong>${expiry} minutes</strong>.<br>
            For your security, never share this OTP with anyone.
          </div>
        </div>
        <div class="footer">
          If you didn't request this code, you can safely disregard this email.<br>
          © ${new Date().getFullYear()} Canvas. All rights reserved.
        </div>
      </div>
    </body>
    </html>
  `.trim();

  try {
    const info = await transporter.sendMail({
      from: `"Canvas Security" <${from}>`,
      to: payload.to,
      subject,
      text,
      html,
    });
    console.log(`[EMAIL] OTP sent successfully to ${payload.to} (Message ID: ${info.messageId})`);
    return { success: true, messageId: info.messageId };
  } catch (err: any) {
    console.error("[EMAIL] Failed to send OTP email:", err?.message || err);
    return { success: false, error: err?.message || "Failed to send email" };
  }
};

/**
 * Sends notification email when a new Admin or SubAdmin account is provisioned
 */
export const sendAccountCreatedEmail = async (
  payload: AccountCreatedEmailPayload
): Promise<void> => {
  const transporter = getTransporter();
  if (!transporter) return;

  const from = process.env.EMAIL_USER!.trim();
  const subject = `Your ${payload.roleLabel} Account Has Been Created`;
  const text = [
    `Hello ${payload.name},`,
    "",
    `Your ${payload.roleLabel} account has been created by ${payload.createdByName}.`,
    ...(payload.branchCode ? [`Branch Code: ${payload.branchCode}`] : []),
    ...(payload.branchName ? [`Branch: ${payload.branchName}`] : []),
    `Email: ${payload.to}`,
    `Password: ${payload.password}`,
    "",
    "Please keep these credentials secure and update your password after logging in.",
  ].join("\n");

  const branchCodeHtml = payload.branchCode
    ? `<li><strong>Branch Code:</strong> ${escapeHtml(payload.branchCode)}</li>`
    : "";
  const branchHtml = payload.branchName
    ? `<li><strong>Branch:</strong> ${escapeHtml(payload.branchName)}</li>`
    : "";

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #222;">
      <h2>Welcome, ${escapeHtml(payload.name)}</h2>
      <p>Your <strong>${escapeHtml(payload.roleLabel)}</strong> account has been created by <strong>${escapeHtml(payload.createdByName)}</strong>.</p>
      <ul>
        ${branchCodeHtml}
        ${branchHtml}
        <li><strong>Email:</strong> ${escapeHtml(payload.to)}</li>
        <li><strong>Password:</strong> ${escapeHtml(payload.password)}</li>
      </ul>
      <p>Please keep these credentials secure and update your password after logging in.</p>
    </div>
  `.trim();

  try {
    await transporter.sendMail({
      from,
      to: payload.to,
      subject,
      text,
      html,
    });
  } catch (err) {
    console.error("Failed to send account creation email:", err);
  }
};

export default {
  sendOtpEmail,
  sendAccountCreatedEmail,
};
