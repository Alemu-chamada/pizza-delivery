import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Mail, ShieldCheck } from 'lucide-react';
import { AuthShell } from '../components/layout/AuthShell';
import { Input, PasswordInput, Button, Alert, GoogleIcon } from '../components/common/UI';
import { useAuth } from '../context/AuthContext';
import * as authApi from '../api/auth.api';

export function AdminLogin() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { adminLogin } = useAuth();

  const [form, setForm] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const errCode = searchParams.get('error');
    if (errCode) {
      const errorMap = {
        cancelled: 'Google sign-in was cancelled.',
        google_cancelled: 'Google sign-in was cancelled.',
        admin_oauth_unauthorized: 'This Google account is not authorized for administrator access.',
        google_account_mismatch: 'This Google account does not match the linked administrator identity.',
        google_oauth_not_configured: 'Google OAuth is not configured yet in the server environment.',
        unverified_google_email: 'Your Google email must be verified to sign in.',
        invalid_state: 'Security verification failed during Google sign-in. Please try again.',
        oauth_failed: 'Google authentication failed. Please try again or use your admin password.',
      };
      setServerError(errorMap[errCode] || 'Google authentication failed. Please try again.');
    }
  }, [searchParams]);

  const handleGoogleAdminAuth = () => {
    window.location.href = authApi.getGoogleAuthUrl('/admin', '/admin/login');
  };

  const submit = async (e) => {
    e.preventDefault();
    setServerError("");
    const x = {};
    if (!/\S+@\S+\.\S+/.test(form.email)) x.email = "Enter a valid administrator email.";
    if (!form.password) x.password = "Please enter your administrator password.";
    setErrors(x);

    if (!Object.keys(x).length) {
      setLoading(true);
      try {
        const res = await adminLogin({
          email: form.email.trim().toLowerCase(),
          password: form.password,
        });
        if (res?.success) {
          navigate("/admin");
        } else {
          setServerError(res?.message || "Invalid administrative credentials.");
        }
      } catch (err) {
        setServerError(
          err?.response?.data?.message || "Invalid administrator credentials or unauthorized role."
        );
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <AuthShell
      title="Manna Crust Admin"
      subtitle="Sign in with your administrative credentials to manage kitchen operations."
      badgeText="Manna Crust · Admin Portal"
    >
      <div className="space-y-5">
        <Button
          type="button"
          variant="secondary"
          onClick={handleGoogleAdminAuth}
          className="w-full flex items-center justify-center gap-3 border border-stone-300 bg-white hover:bg-cream"
        >
          <GoogleIcon className="h-5 w-5" />
          <span>Continue with Google</span>
        </Button>

        <div className="relative my-2 text-center">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-stone-200" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-white px-3 font-semibold tracking-wider text-stone-400">
              or sign in with email
            </span>
          </div>
        </div>

        <form className="space-y-5" onSubmit={submit} noValidate>
          {serverError && <Alert type="error">{serverError}</Alert>}
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 flex items-center gap-2">
            <ShieldCheck size={16} className="shrink-0 text-amber-600" />
            <span>Restricted to authorized kitchen managers and inventory administrators.</span>
          </div>
          <Input
            label="Admin email address"
            placeholder="admin@mannacrust.com"
            type="email"
            icon={Mail}
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            error={errors.email}
          />
          <PasswordInput
            label="Admin password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            error={errors.password}
            placeholder="Enter administrator password"
          />
          <div className="flex justify-end text-sm">
            <Link
              className="font-bold text-tomato hover:underline"
              to="/forgot-password"
              state={{ from: '/admin/login' }}
            >
              Forgot password?
            </Link>
          </div>
          <Button className="w-full" loading={loading}>
            Sign in to Admin <ArrowRight size={17} />
          </Button>
          <p className="text-center text-sm text-stone-600">
            Not an administrator?{" "}
            <Link className="font-bold text-tomato" to="/login">
              Customer login
            </Link>
          </p>
        </form>
      </div>
    </AuthShell>
  );
}
