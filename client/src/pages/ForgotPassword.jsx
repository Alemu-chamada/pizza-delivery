import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, Mail, RotateCw, ShieldAlert } from 'lucide-react';
import { AuthShell } from '../components/layout/AuthShell';
import { Input, PasswordInput, Button, Alert } from '../components/common/UI';
import * as authApi from '../api/auth.api';

export function ForgotPassword({ initialStep = 'request' }) {
  const location = useLocation();
  const [params] = useSearchParams();

  const returnLoginPath = location.state?.from === '/admin/login' ? '/admin/login' : '/login';
  const initialEmail = (params.get('email') || location.state?.email || '').trim().toLowerCase();
  const initialCode = (params.get('code') || '').replace(/\D/g, '').slice(0, 6);

  const [step, setStep] = useState(
    initialStep === 'reset' || (initialEmail && initialCode.length === 6) ? 'reset' : 'request',
  );
  const [email, setEmail] = useState(initialEmail);
  const [digits, setDigits] = useState(() => {
    const arr = ['', '', '', '', '', ''];
    initialCode.split('').forEach((ch, idx) => {
      arr[idx] = ch;
    });
    return arr;
  });
  const [passwords, setPasswords] = useState({ password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  const inputRefs = useRef([]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const clearDigits = () => {
    setDigits(['', '', '', '', '', '']);
    inputRefs.current[0]?.focus();
  };

  const handleRequestCode = async (e) => {
    e.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    setServerError('');
    setInfoMessage('');

    if (!/\S+@\S+\.\S+/.test(normalizedEmail)) {
      setErrors({ email: 'Enter a valid email address.' });
      return;
    }

    setErrors({});
    setLoading(true);
    try {
      const res = await authApi.forgotPassword(normalizedEmail);
      setEmail(normalizedEmail);
      setInfoMessage(
        res?.message
          || 'If an account exists with that email address, a password reset code has been sent.',
      );
      setCooldown(res?.data?.cooldownSeconds || 60);
      setStep('reset');
    } catch (err) {
      if (err?.response?.status === 429) {
        const rem = Number(err?.response?.data?.remainingSeconds) || 60;
        setCooldown(rem);
        setServerError(
          err?.response?.data?.message || `Please wait ${rem} seconds before requesting another reset code.`,
        );
      } else {
        setServerError(
          err?.response?.data?.message || 'Unable to process password reset request right now.',
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (!/\S+@\S+\.\S+/.test(normalizedEmail)) {
      setErrors({ email: 'Enter a valid email address.' });
      return;
    }

    setResending(true);
    setServerError('');
    setInfoMessage('');
    try {
      const res = await authApi.forgotPassword(normalizedEmail);
      setInfoMessage(
        res?.message
          || 'If an account exists with that email address, a password reset code has been sent.',
      );
      setCooldown(res?.data?.cooldownSeconds || 60);
      clearDigits();
    } catch (err) {
      if (err?.response?.status === 429) {
        const rem = Number(err?.response?.data?.remainingSeconds) || 60;
        setCooldown(rem);
        setServerError(
          err?.response?.data?.message || `Please wait ${rem} seconds before requesting another reset code.`,
        );
      } else {
        setServerError(
          err?.response?.data?.message || 'Unable to resend verification code right now.',
        );
      }
    } finally {
      setResending(false);
    }
  };

  const handleDigitChange = (index, value) => {
    const cleanValue = value.replace(/\D/g, '');
    if (cleanValue.length > 1) {
      const chars = cleanValue.slice(0, 6).split('');
      const next = [...digits];
      chars.forEach((ch, idx) => {
        next[idx] = ch;
      });
      setDigits(next);
      setErrors((prev) => ({ ...prev, code: '' }));
      const nextFocus = Math.min(chars.length, 5);
      inputRefs.current[nextFocus]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleanValue;
    setDigits(next);
    setErrors((prev) => ({ ...prev, code: '' }));
    if (cleanValue && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    const normalizedEmail = email.trim().toLowerCase();
    const code = digits.join('');
    const nextErrors = {};

    if (!/\S+@\S+\.\S+/.test(normalizedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!/^\d{6}$/.test(code)) {
      nextErrors.code = 'Enter all 6 digits of your verification code.';
    }
    if (passwords.password.length < 8) {
      nextErrors.password = 'New password must be at least 8 characters.';
    }
    if (passwords.password !== passwords.confirm) {
      nextErrors.confirm = 'Passwords do not match.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setLoading(true);
    try {
      const res = await authApi.resetPassword({
        email: normalizedEmail,
        code,
        password: passwords.password,
      });
      if (res?.success) {
        setStep('done');
      } else {
        setServerError(res?.message || 'Unable to reset password.');
      }
    } catch (err) {
      setServerError(
        err?.response?.data?.message || 'Invalid or expired verification code. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title={
        step === 'done'
          ? 'Password updated'
          : step === 'reset'
            ? 'Enter verification code'
            : 'Reset your password'
      }
      subtitle={
        step === 'done'
          ? 'Your password has been updated cleanly.'
          : step === 'reset'
            ? 'Enter the 6-digit code sent to your email along with your new password.'
            : 'Enter your registered customer or administrator email to receive a 6-digit reset code.'
      }
    >
      {step === 'done' ? (
        <div className="space-y-5 text-center">
          <CheckCircle2 className="mx-auto text-green-600" size={52} />
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-bold text-ink">Ready to sign in</h2>
            <p className="text-sm text-stone-600">
              All previous active sessions have been signed out for your security. Log in with your new password.
            </p>
          </div>
          <Link to={returnLoginPath} className="block">
            <Button className="w-full">Continue to login</Button>
          </Link>
        </div>
      ) : step === 'request' ? (
        <form className="space-y-5" onSubmit={handleRequestCode} noValidate>
          {serverError && <Alert type="error">{serverError}</Alert>}
          <Input
            label="Registered email address"
            placeholder="you@example.com"
            type="email"
            icon={Mail}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={errors.email}
          />
          <Button className="w-full" loading={loading}>
            Send verification code
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <button
              type="button"
              onClick={() => {
                setServerError('');
                setStep('reset');
              }}
              className="font-semibold text-stone-600 hover:text-ink"
            >
              Already have a code?
            </button>
            <Link className="font-bold text-tomato hover:underline" to={returnLoginPath}>
              Back to login
            </Link>
          </div>
        </form>
      ) : (
        <form className="space-y-5" onSubmit={handleResetSubmit} noValidate>
          {infoMessage && <Alert type="success">{infoMessage}</Alert>}
          {serverError && <Alert type="error">{serverError}</Alert>}

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-stone-500">
                Account email
              </span>
              <button
                type="button"
                onClick={() => {
                  setServerError('');
                  setInfoMessage('');
                  setStep('request');
                }}
                className="text-xs font-bold text-tomato hover:underline"
              >
                Change email
              </button>
            </div>
            <Input
              placeholder="you@example.com"
              type="email"
              icon={Mail}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={errors.email}
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold text-ink">
              6-digit verification code
            </label>
            <div className="flex justify-between gap-2">
              {digits.map((digit, index) => (
                <input
                  key={index}
                  ref={(el) => {
                    inputRefs.current[index] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  aria-label={`Verification code digit ${index + 1}`}
                  value={digit}
                  onChange={(e) => handleDigitChange(index, e.target.value)}
                  onKeyDown={(e) => handleDigitKeyDown(index, e)}
                  className="h-12 w-full rounded-xl border border-stone-300 bg-white text-center font-mono text-xl font-bold text-ink transition focus:border-tomato focus:outline-none focus:ring-2 focus:ring-tomato/20"
                />
              ))}
            </div>
            {errors.code && <p className="mt-1.5 text-xs font-medium text-red-600">{errors.code}</p>}
            <div className="mt-2.5 flex items-center justify-between text-xs text-stone-500">
              <span className="inline-flex items-center gap-1">
                <ShieldAlert size={13} className="text-amber-600" />
                Expires in 15 minutes
              </span>
              <button
                type="button"
                onClick={handleResend}
                disabled={cooldown > 0 || resending}
                className="inline-flex items-center gap-1.5 font-bold text-tomato disabled:cursor-not-allowed disabled:text-stone-400"
              >
                <RotateCw size={13} className={resending ? 'animate-spin' : ''} />
                {cooldown > 0 ? `Resend code in ${cooldown}s` : resending ? 'Sending...' : 'Resend code'}
              </button>
            </div>
          </div>

          <PasswordInput
            label="New password"
            placeholder="Minimum 8 characters"
            value={passwords.password}
            onChange={(e) => setPasswords({ ...passwords, password: e.target.value })}
            error={errors.password}
          />
          <PasswordInput
            label="Confirm new password"
            placeholder="Re-enter your new password"
            value={passwords.confirm}
            onChange={(e) => setPasswords({ ...passwords, confirm: e.target.value })}
            error={errors.confirm}
          />

          <Button className="w-full" loading={loading}>
            <KeyRound size={16} />
            Reset password
          </Button>

          <Link className="block text-center text-sm font-bold text-tomato hover:underline" to={returnLoginPath}>
            Back to login
          </Link>
        </form>
      )}
    </AuthShell>
  );
}
