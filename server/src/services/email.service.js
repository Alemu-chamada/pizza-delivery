const nodemailer = require('nodemailer');
const {
  PRIMARY_ADMIN_EMAIL,
  RESET_CODE_EXPIRY_MINUTES,
} = require('../config/constants');

const EMAIL_ADDRESS_REGEX = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

class EmailService {
  /**
   * Normalize EMAIL_FROM into valid RFC 5322 format (`Name <email@domain>` or `email@domain`).
   * Repairs unbracketed values like `"Manna Crust user@example.com"` safely.
   * @param {string} [raw]
   * @returns {{ valid: boolean, formatted: string, address: string }}
   */
  static parseFromAddress(raw = process.env.EMAIL_FROM) {
    const trimmed = String(raw || '').trim().replace(/^["'](.*)["']$/, '$1').trim();
    if (!trimmed) {
      return {
        valid: false,
        formatted: 'Manna Crust <noreply@mannacrust.com>',
        address: 'noreply@mannacrust.com',
      };
    }

    const bracketMatch = trimmed.match(/^(.*)<([^>]+)>$/);
    if (bracketMatch) {
      const displayName = bracketMatch[1].trim().replace(/^["']|["']$/g, '').trim();
      const address = bracketMatch[2].trim().toLowerCase();
      if (!EMAIL_ADDRESS_REGEX.test(address)) {
        return { valid: false, formatted: '', address: '' };
      }
      return {
        valid: true,
        formatted: displayName ? `${displayName} <${address}>` : address,
        address,
      };
    }

    if (EMAIL_ADDRESS_REGEX.test(trimmed)) {
      const address = trimmed.toLowerCase();
      return { valid: true, formatted: address, address };
    }

    // Handle malformed unbracketed `"Display Name email@domain.com"`
    const parts = trimmed.split(/\s+/);
    const maybeAddress = parts[parts.length - 1].toLowerCase();
    if (parts.length > 1 && EMAIL_ADDRESS_REGEX.test(maybeAddress)) {
      const displayName = parts.slice(0, -1).join(' ').replace(/^["']|["']$/g, '').trim();
      return {
        valid: true,
        formatted: displayName ? `${displayName} <${maybeAddress}>` : maybeAddress,
        address: maybeAddress,
      };
    }

    return { valid: false, formatted: '', address: '' };
  }

  /**
   * Resolve formatted sender header safely.
   * @returns {string}
   */
  static getFromAddress() {
    const parsed = EmailService.parseFromAddress(process.env.EMAIL_FROM);
    if (parsed.valid && parsed.formatted) {
      return parsed.formatted;
    }
    return 'Manna Crust <noreply@mannacrust.com>';
  }

  /**
   * Check if SMTP host, port, credentials, and sender address are validly configured.
   * @returns {boolean}
   */
  static isConfigured() {
    const host = (process.env.EMAIL_HOST || '').trim();
    const portNum = Number(process.env.EMAIL_PORT);
    const user = (process.env.EMAIL_USER || '').trim();
    const pass = (process.env.EMAIL_PASS || '').trim();

    if (!host || !user || !pass) return false;
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return false;

    const h = host.toLowerCase();
    const u = user.toLowerCase();
    const p = pass.toLowerCase();
    const hasPlaceholder = (val) => (
      val.includes('placeholder') || val.includes('your_') || val.includes('example.com')
    );
    if (hasPlaceholder(h) || hasPlaceholder(u) || hasPlaceholder(p)) {
      return false;
    }

    const from = process.env.EMAIL_FROM;
    if (from !== undefined && String(from).trim() !== '') {
      const parsedFrom = EmailService.parseFromAddress(from);
      if (!parsedFrom.valid || parsedFrom.address.includes('yourverifieddomain')) {
        return false;
      }
    }

    return true;
  }

  /**
   * Create configured Nodemailer transporter.
   * @returns {object} Nodemailer transporter instance
   */
  static getTransporter() {
    const port = Number(process.env.EMAIL_PORT) || 2525;
    const isImplicitTls = port === 465;
    const requireStartTls = port === 587;

    return nodemailer.createTransport({
      host: (process.env.EMAIL_HOST || 'sandbox.smtp.mailtrap.io').trim(),
      port,
      secure: isImplicitTls,
      ...(requireStartTls ? { requireTLS: true } : {}),
      auth: {
        user: (process.env.EMAIL_USER || '').trim(),
        pass: (process.env.EMAIL_PASS || '').trim(),
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }

  /**
   * Send email via configured transporter and verify relay acceptance.
   * Never logs SMTP credentials, API keys, OTP codes, or message bodies.
   * @param {object} mailOptions
   * @param {string} context
   * @returns {Promise<object>}
   */
  static async sendMailSafe(mailOptions, context = 'email') {
    const transporter = EmailService.getTransporter();
    const recipient = String(mailOptions.to || '');
    const recipientDomain = recipient.includes('@') ? recipient.split('@')[1] : 'unknown';
    const fromParsed = EmailService.parseFromAddress(mailOptions.from);

    try {
      const info = await transporter.sendMail(mailOptions);
      const rejected = Array.isArray(info?.rejected) ? info.rejected : [];
      const accepted = Array.isArray(info?.accepted) ? info.accepted : [];

      if (rejected.length > 0 && accepted.length === 0) {
        const err = new Error(`SMTP relay rejected recipient for ${context}.`);
        err.code = 'SMTP_RECIPIENT_REJECTED';
        err.rejectedCount = rejected.length;
        err.response = typeof info?.response === 'string' ? info.response.slice(0, 180) : '';
        throw err;
      }

      if (process.env.NODE_ENV !== 'test') {
        console.log('[EmailService] Email accepted by SMTP relay:', JSON.stringify({
          context,
          host: (process.env.EMAIL_HOST || '').trim(),
          port: Number(process.env.EMAIL_PORT) || 2525,
          fromAddress: fromParsed.address || 'unknown',
          recipientDomain,
          messageId: info?.messageId || null,
          acceptedCount: accepted.length,
          rejectedCount: rejected.length,
        }));
      }

      return info;
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.error('[EmailService] SMTP delivery failed:', JSON.stringify({
          context,
          host: (process.env.EMAIL_HOST || '').trim(),
          port: Number(process.env.EMAIL_PORT) || 2525,
          fromAddress: fromParsed.address || 'unknown',
          recipientDomain,
          code: err?.code || null,
          responseCode: err?.responseCode || null,
          command: err?.command || null,
          response: typeof err?.response === 'string' ? err.response.slice(0, 180) : null,
          message: err?.message || 'Unknown SMTP error',
        }));
      }
      throw err;
    }
  }

  /**
   * Send 6-digit email verification code.
   * @param {string} to - Recipient email address
   * @param {string} code - 6-digit verification code
   * @returns {Promise<object>} Nodemailer send result
   */
  static async sendVerificationCodeEmail(to, code) {
    const from = EmailService.getFromAddress();

    const mailOptions = {
      from,
      to,
      subject: 'Your Verification Code — Manna Crust',
      text: `Welcome to Manna Crust! Your 6-digit email verification code is: ${code}\nThis code will expire in 15 minutes. If you did not create an account, please ignore this email.`,
      html: `
        <div style="font-family: 'Plus Jakarta Sans', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background-color: #faf7f2; border-radius: 16px; border: 1px solid #e7e5e4;">
          <div style="text-align: center; margin-bottom: 24px;">
            <h1 style="color: #c2410c; margin: 0; font-size: 26px; font-weight: 800;">Manna Crust</h1>
            <p style="color: #78716c; font-size: 13px; margin-top: 4px;">Artisan Pizza Delivery</p>
          </div>
          <div style="background-color: #ffffff; padding: 28px; border-radius: 12px; border: 1px solid #e7e5e4; text-align: center;">
            <h2 style="color: #1c1917; margin-top: 0; font-size: 20px;">Verify Your Email Address</h2>
            <p style="color: #57534e; font-size: 14px; line-height: 1.6; margin-bottom: 24px;">
              Thank you for signing up! Enter the 6-digit verification code below to activate your account:
            </p>
            <div style="background-color: #f5f5f4; border: 2px dashed #c2410c; border-radius: 12px; padding: 18px 24px; display: inline-block; margin-bottom: 24px;">
              <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #c2410c; font-family: monospace;">${code}</span>
            </div>
            <p style="color: #78716c; font-size: 12px; line-height: 1.5; margin: 0;">
              This code will expire in <strong>15 minutes</strong>.<br />
              If you didn't create an account with Manna Crust, you can safely ignore this email.
            </p>
          </div>
          <p style="text-align: center; color: #a8a29e; font-size: 11px; margin-top: 24px;">
            &copy; ${new Date().getFullYear()} Manna Crust Pizza Delivery. All rights reserved.
          </p>
        </div>
      `,
    };

    return EmailService.sendMailSafe(mailOptions, 'verification-code');
  }

  /**
   * Send account verification email with raw token (backward compatibility).
   * @param {string} to - Recipient email address
   * @param {string} rawToken - Raw UUID verification token or 6-digit code
   * @returns {Promise<object>} Nodemailer send result
   */
  static async sendVerificationEmail(to, rawToken) {
    if (typeof rawToken === 'string' && /^\d{6}$/.test(rawToken.trim())) {
      return EmailService.sendVerificationCodeEmail(to, rawToken);
    }
    const clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
    const verificationUrl = `${clientOrigin}/verify-email?token=${rawToken}`;
    const from = EmailService.getFromAddress();

    const mailOptions = {
      from,
      to,
      subject: 'Verify Your Email — Manna Crust',
      text: `Welcome to Manna Crust! Please verify your email by clicking the link: ${verificationUrl}\nThis link expires in 24 hours.`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #E63946;">Welcome to Manna Crust!</h2>
          <p>Thank you for registering. Please click the button below to verify your email address:</p>
          <p style="margin: 30px 0;">
            <a href="${verificationUrl}" style="background-color: #E63946; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; font-weight: bold;">Verify Email Address</a>
          </p>
          <p>Or copy and paste this link into your browser:</p>
          <p><a href="${verificationUrl}">${verificationUrl}</a></p>
          <p style="color: #666; font-size: 12px; margin-top: 30px;">This link will expire in 24 hours. If you did not create an account, please ignore this email.</p>
        </div>
      `,
    };

    return EmailService.sendMailSafe(mailOptions, 'verification-link');
  }

  /**
   * Send 6-digit password reset verification code email.
   * @param {string} to - Recipient email address
   * @param {string} code - 6-digit verification code
   * @param {number} [expiryMinutes] - Expiration window in minutes
   * @returns {Promise<object>} Nodemailer send result
   */
  static async sendPasswordResetCodeEmail(to, code, expiryMinutes = RESET_CODE_EXPIRY_MINUTES) {
    const from = EmailService.getFromAddress();

    const mailOptions = {
      from,
      to,
      subject: 'Password Reset Verification Code — Manna Crust',
      text: [
        'Manna Crust — Password Reset Request',
        '',
        `Your 6-digit password reset verification code is: ${code}`,
        '',
        `This code will expire in ${expiryMinutes} minutes.`,
        'For your security, do not share this code with anyone. Manna Crust staff will never ask for your verification code.',
        '',
        'If you did not request a password reset, you can safely ignore this email—your current password has not been changed. If you suspect unauthorized activity, please sign in and update your password immediately.',
      ].join('\n'),
      html: `
        <div style="font-family: 'Plus Jakarta Sans', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background-color: #faf7f2; border-radius: 16px; border: 1px solid #e7e5e4;">
          <div style="text-align: center; margin-bottom: 24px;">
            <h1 style="color: #c2410c; margin: 0; font-size: 26px; font-weight: 800;">Manna Crust</h1>
            <p style="color: #78716c; font-size: 13px; margin-top: 4px;">Artisan Pizza Delivery</p>
          </div>
          <div style="background-color: #ffffff; padding: 28px; border-radius: 12px; border: 1px solid #e7e5e4; text-align: center;">
            <h2 style="color: #1c1917; margin-top: 0; font-size: 20px;">Reset Your Password</h2>
            <p style="color: #57534e; font-size: 14px; line-height: 1.6; margin-bottom: 24px;">
              We received a request to reset the password for your Manna Crust account. Enter the 6-digit verification code below to continue:
            </p>
            <div style="background-color: #f5f5f4; border: 2px dashed #c2410c; border-radius: 12px; padding: 18px 24px; display: inline-block; margin-bottom: 24px;">
              <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #c2410c; font-family: monospace;">${code}</span>
            </div>
            <p style="color: #44403c; font-size: 13px; line-height: 1.6; margin: 0 0 12px;">
              This verification code expires in <strong>${expiryMinutes} minutes</strong>.
            </p>
            <p style="color: #b91c1c; font-size: 12px; font-weight: 600; line-height: 1.5; margin: 0 0 16px; background-color: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 10px 12px;">
              Do not share this code with anyone. Manna Crust will never call or email asking for your verification code.
            </p>
            <p style="color: #78716c; font-size: 12px; line-height: 1.5; margin: 0;">
              Didn&apos;t request a password reset? You can safely ignore this email and no changes will be made to your account. If you are concerned about unauthorized access, please review your account security.
            </p>
          </div>
          <p style="text-align: center; color: #a8a29e; font-size: 11px; margin-top: 24px;">
            &copy; ${new Date().getFullYear()} Manna Crust Pizza Delivery. All rights reserved.
          </p>
        </div>
      `,
    };

    return EmailService.sendMailSafe(mailOptions, 'password-reset-code');
  }

  /**
   * Send notice when a password reset is requested on a Google-only account.
   * Prevents silent local password creation while helping the legitimate owner.
   * @param {string} to - Recipient email address
   * @returns {Promise<object>} Nodemailer send result
   */
  static async sendGoogleOnlyResetNoticeEmail(to) {
    const from = EmailService.getFromAddress();

    const mailOptions = {
      from,
      to,
      subject: 'Sign-In Assistance — Manna Crust',
      text: [
        'Manna Crust — Account Sign-In Information',
        '',
        'We received a password reset request for this email address.',
        'Your Manna Crust account uses Google Sign-In and does not have a separate local password.',
        'To access your account, please return to Manna Crust and choose "Continue with Google".',
        '',
        'If you did not request this email, you can safely ignore it.',
      ].join('\n'),
      html: `
        <div style="font-family: 'Plus Jakarta Sans', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background-color: #faf7f2; border-radius: 16px; border: 1px solid #e7e5e4;">
          <div style="text-align: center; margin-bottom: 24px;">
            <h1 style="color: #c2410c; margin: 0; font-size: 26px; font-weight: 800;">Manna Crust</h1>
            <p style="color: #78716c; font-size: 13px; margin-top: 4px;">Artisan Pizza Delivery</p>
          </div>
          <div style="background-color: #ffffff; padding: 28px; border-radius: 12px; border: 1px solid #e7e5e4;">
            <h2 style="color: #1c1917; margin-top: 0; font-size: 20px;">Google Sign-In Account</h2>
            <p style="color: #57534e; font-size: 14px; line-height: 1.6;">
              We received a password reset request for your Manna Crust account. Your account is linked exclusively to <strong>Google Sign-In</strong> and does not use a local password.
            </p>
            <p style="color: #57534e; font-size: 14px; line-height: 1.6;">
              Please return to the login page and click <strong>Continue with Google</strong> to sign in safely.
            </p>
            <p style="color: #78716c; font-size: 12px; line-height: 1.5; margin-top: 16px;">
              If you did not make this request, you can safely ignore this message.
            </p>
          </div>
        </div>
      `,
    };

    return EmailService.sendMailSafe(mailOptions, 'google-only-reset-notice');
  }

  /**
   * Send password reset email (supports 6-digit verification codes or legacy token).
   * @param {string} to - Recipient email address
   * @param {string} rawToken - 6-digit reset code or raw reset token
   * @returns {Promise<object>} Nodemailer send result
   */
  static async sendPasswordResetEmail(to, rawToken) {
    if (typeof rawToken === 'string' && /^\d{6}$/.test(rawToken.trim())) {
      return EmailService.sendPasswordResetCodeEmail(to, rawToken.trim());
    }
    const clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
    const resetUrl = `${clientOrigin}/reset-password?token=${rawToken}`;
    const from = EmailService.getFromAddress();

    const mailOptions = {
      from,
      to,
      subject: 'Password Reset Request — Manna Crust',
      text: `You requested a password reset. Please click the link to choose a new password: ${resetUrl}\nThis link expires in 1 hour.`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #E63946;">Password Reset Request</h2>
          <p>We received a request to reset your password. Click the button below to set a new password:</p>
          <p style="margin: 30px 0;">
            <a href="${resetUrl}" style="background-color: #E63946; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; font-weight: bold;">Reset Password</a>
          </p>
          <p>Or copy and paste this link into your browser:</p>
          <p><a href="${resetUrl}">${resetUrl}</a></p>
          <p style="color: #666; font-size: 12px; margin-top: 30px;">This link will expire in 1 hour. If you did not request a password reset, please ignore this email.</p>
        </div>
      `,
    };

    return EmailService.sendMailSafe(mailOptions, 'password-reset-link');
  }

  /**
   * Resolve administrator alert email recipient cleanly without old dev placeholders.
   * @returns {string}
   */
  static getAdminAlertEmail() {
    const configured = process.env.ADMIN_ALERT_EMAIL || process.env.ADMIN_EMAIL;
    if (!configured || configured.trim() === '') {
      console.warn(
        `[EmailService] ADMIN_ALERT_EMAIL is not configured. Falling back to ${PRIMARY_ADMIN_EMAIL}`,
      );
      return PRIMARY_ADMIN_EMAIL;
    }
    return configured.trim();
  }

  /**
   * Send compensating alert email to administrator when an inventory decrement
   * fails in degraded fallback mode (standalone MongoDB / no transaction support).
   * Plan Reference: project_plan.md §9.7
   * @param {object} details - { orderId, optionId, reason }
   * @returns {Promise<object>} Nodemailer send result
   */
  static async sendInventoryFailureAlert({ orderId, optionId, reason }) {
    const adminEmail = EmailService.getAdminAlertEmail();
    const from = EmailService.getFromAddress();

    const mailOptions = {
      from,
      to: adminEmail,
      subject: `[ALERT] Compensating Fallback Inventory Failure on Order ${orderId}`,
      text: `Compensating Fallback Inventory Alert:\n\nOrder ID: ${orderId}\nFailed Option ID: ${optionId}\nReason: ${reason}\n\nPlease review inventory manually. The customer payment was processed and the order remains confirmed per §9.7.`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #D90429;">Compensating Fallback Inventory Alert</h2>
          <p>An inventory decrement write failed during degraded sequenced fallback on confirmed order:</p>
          <ul>
            <li><strong>Order ID:</strong> ${orderId}</li>
            <li><strong>Option ID:</strong> ${optionId}</li>
            <li><strong>Reason:</strong> ${reason}</li>
          </ul>
          <p>The order remains marked as paid because payment was processed. Please reconcile inventory manually.</p>
        </div>
      `,
    };

    return EmailService.sendMailSafe(mailOptions, 'inventory-failure-alert');
  }

  /**
   * Send aggregated low-stock alert email to administrator.
   * Plan Reference: project_plan.md §4.2 (FR-A06), §10.5, §17.3
   * @param {Array<object>} items - List of inventory items below their threshold
   * @returns {Promise<object>} Nodemailer send result
   */
  static async sendLowStockAlert(items) {
    if (!items || items.length === 0) {
      return null;
    }

    const adminEmail = EmailService.getAdminAlertEmail();
    const from = EmailService.getFromAddress();

    const plainTextList = items
      .map((item) => `- ${item.name} (${item.category}): Current Stock = ${item.currentStock} ${item.unit || 'units'} (Threshold: ${item.lowStockThreshold} ${item.unit || 'units'})`)
      .join('\n');

    const htmlRows = items
      .map((item) => {
        const optionDetail = item.linkedPizzaOption && item.linkedPizzaOption.name
          ? ` / Option: ${item.linkedPizzaOption.name}`
          : '';
        return `
          <tr style="border-bottom: 1px solid #e5e7eb;">
            <td style="padding: 10px; font-weight: bold; color: #111827;">${item.name}${optionDetail}</td>
            <td style="padding: 10px; color: #4b5563; text-transform: capitalize;">${item.category}</td>
            <td style="padding: 10px; font-weight: bold; color: #dc2626;">${item.currentStock} ${item.unit || 'units'}</td>
            <td style="padding: 10px; color: #6b7280;">${item.lowStockThreshold} ${item.unit || 'units'}</td>
          </tr>
        `;
      })
      .join('');

    const mailOptions = {
      from,
      to: adminEmail,
      subject: `[ALERT] Low Stock Inventory Warning — ${items.length} Item${items.length > 1 ? 's' : ''} Below Threshold`,
      text: `Low Stock Inventory Alert\n\nThe following ${items.length} ingredient(s) have fallen below their configured low-stock thresholds:\n\n${plainTextList}\n\nPlease sign in to the Admin Dashboard to restock these items promptly.`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 650px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 8px;">
          <h2 style="color: #dc2626; border-bottom: 2px solid #dc2626; padding-bottom: 10px;">
            ⚠️ Low Stock Inventory Alert
          </h2>
          <p style="color: #374151; font-size: 15px;">
            The automated inventory check detected that the following <strong>${items.length}</strong> ingredient${items.length > 1 ? 's are' : ' is'} currently below minimum threshold levels:
          </p>

          <table style="width: 100%; border-collapse: collapse; margin: 20px 0; text-align: left; font-size: 14px;">
            <thead>
              <tr style="background-color: #f3f4f6; color: #374151;">
                <th style="padding: 10px; border-bottom: 2px solid #e5e7eb;">Ingredient</th>
                <th style="padding: 10px; border-bottom: 2px solid #e5e7eb;">Category</th>
                <th style="padding: 10px; border-bottom: 2px solid #e5e7eb;">Current Stock</th>
                <th style="padding: 10px; border-bottom: 2px solid #e5e7eb;">Threshold</th>
              </tr>
            </thead>
            <tbody>
              ${htmlRows}
            </tbody>
          </table>

          <p style="color: #4b5563; font-size: 14px; margin-top: 20px;">
            Please access the Administrative Portal to adjust stock quantities as replenishment arrives.
          </p>
        </div>
      `,
    };

    return EmailService.sendMailSafe(mailOptions, 'low-stock-alert');
  }

  /**
   * Send new confirmed order alert email to administrator.
   * @param {object} details
   * @returns {Promise<object>}
   */
  static async sendNewOrderAlert({
    orderId,
    customerName,
    customerEmail,
    totalPrice,
    quantity = 1,
    txRef = '',
  }) {
    const adminEmail = EmailService.getAdminAlertEmail();
    const from = EmailService.getFromAddress();
    const shortId = String(orderId).slice(-6).toUpperCase();

    const mailOptions = {
      from,
      to: adminEmail,
      subject: `[Manna Crust] New Confirmed Order #${shortId} (${Number(totalPrice).toFixed(2)} ETB)`,
      text: [
        `New confirmed order #${shortId}`,
        `Customer: ${customerName || 'Customer'} (${customerEmail || 'N/A'})`,
        `Quantity: ${quantity}`,
        `Total Paid: ${Number(totalPrice).toFixed(2)} ETB`,
        txRef ? `Chapa txRef: ${txRef}` : '',
      ].filter(Boolean).join('\n'),
    };

    return EmailService.sendMailSafe(mailOptions, 'new-order-alert');
  }

  /**
   * Send failed or verification-error payment alert email to administrator.
   * @param {object} details
   * @returns {Promise<object>}
   */
  static async sendFailedPaymentAlert({
    txRef,
    customerName,
    customerEmail,
    amount,
    status,
    reason,
  }) {
    const adminEmail = EmailService.getAdminAlertEmail();
    const from = EmailService.getFromAddress();

    const mailOptions = {
      from,
      to: adminEmail,
      subject: `[Manna Crust] Payment ${status || 'failed'} (${txRef})`,
      text: [
        `Payment alert for transaction ${txRef}`,
        `Status: ${status || 'failed'}`,
        `Customer: ${customerName || 'Customer'} (${customerEmail || 'N/A'})`,
        `Amount: ${Number(amount || 0).toFixed(2)} ETB`,
        reason ? `Reason: ${reason}` : '',
      ].filter(Boolean).join('\n'),
    };

    return EmailService.sendMailSafe(mailOptions, 'failed-payment-alert');
  }
}

module.exports = EmailService;
