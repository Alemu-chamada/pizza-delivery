import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Mail } from 'lucide-react';
import { AuthShell } from '../components/layout/AuthShell';
import { Input, PasswordInput, Button, Alert, GoogleIcon } from '../components/common/UI';
import { useAuth } from '../context/AuthContext';
import * as authApi from '../api/auth.api';

export function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { login } = useAuth();

  const explicitReturnTo = location.state?.returnTo || "";
  const returnTo = explicitReturnTo || "/dashboard";
  const [form, setForm] = useState({
    email: location.state?.email || "",
    password: "",
    rememberMe: false,
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const errCode = searchParams.get('error');
    if (errCode) {
      const errorMap = {
        cancelled: 'Google sign-in was cancelled.',
        google_cancelled: 'Google sign-in was cancelled.',
        account_restricted: 'Your account has been restricted. Please contact support.',
        admin_oauth_unauthorized: 'This Google account is not authorized for administrator access.',
        google_account_mismatch: 'This Google account does not match the linked administrator identity.',
        google_oauth_not_configured: 'Google OAuth is not configured yet in server environment.',
        unverified_google_email: 'Your Google email is unverified. Please verify your email with Google first.',
        invalid_state: 'Security verification failed during Google sign-in. Please try again.',
        oauth_failed: 'Google authentication failed. Please try again or use your password.',
      };
      setServerError(errorMap[errCode] || 'Google authentication failed. Please try again.');
    }
  }, [searchParams]);

  const handleGoogleAuth = () => {
    window.location.href = authApi.getGoogleAuthUrl(returnTo, '/login');
  };

  const submit = async (e) => {
    e.preventDefault();
    setServerError("");
    const x = {};
    if (!/\S+@\S+\.\S+/.test(form.email)) x.email = "Enter a valid email address.";
    if (!form.password) x.password = "Please enter your password.";
    setErrors(x);

    if (!Object.keys(x).length) {
      setLoading(true);
      try {
        const res = await login({
          email: form.email.trim().toLowerCase(),
          password: form.password,
          rememberMe: form.rememberMe,
        });
        if (res?.success) {
          const userObj = res?.data?.user || res?.data?.data?.user || res?.user;
          const authRole = userObj?.role || res?.data?.role;
          const checkoutState = {
            selections: location.state?.selections,
            options: location.state?.options,
            quantity: location.state?.quantity,
            deliveryDetails: location.state?.deliveryDetails,
          };
          if (authRole === 'admin') {
            const adminTarget = explicitReturnTo && explicitReturnTo !== '/login'
              ? explicitReturnTo
              : '/admin';
            navigate(adminTarget, { replace: true, state: checkoutState });
          } else {
            const customerTarget = explicitReturnTo && !explicitReturnTo.startsWith('/admin')
              ? explicitReturnTo
              : '/dashboard';
            navigate(customerTarget, { replace: true, state: checkoutState });
          }
        } else {
          setServerError(res?.message || "Invalid credentials.");
        }
      } catch (err) {
        setServerError(
          err?.response?.data?.message || "Invalid email or password. Please try again."
        );
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to Manna Crust — your next custom creation is only a few clicks away."
    >
      <div className="space-y-5">
        <Button
          type="button"
          variant="secondary"
          onClick={handleGoogleAuth}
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
              or continue with email
            </span>
          </div>
        </div>

        <form className="space-y-5" onSubmit={submit} noValidate>
        {serverError && (
          <div className="space-y-2">
            <Alert type="error">{serverError}</Alert>
            {serverError.toLowerCase().includes("verify") && (
              <div className="text-right text-xs">
                <Link
                  to="/verify-email"
                  state={{ email: form.email.trim().toLowerCase() }}
                  className="font-bold text-tomato hover:underline"
                >
                  Enter your 6-digit verification code →
                </Link>
              </div>
            )}
          </div>
        )}
        <Input
          label="Email address"
          placeholder="alex@example.com"
          type="email"
          icon={Mail}
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          error={errors.email}
        />
        <PasswordInput
          label="Password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          error={errors.password}
        />
        <label className="flex items-center gap-2.5 text-xs font-semibold text-stone-600">
          <input
            type="checkbox"
            checked={form.rememberMe}
            onChange={(e) => setForm({ ...form, rememberMe: e.target.checked })}
            className="h-4 w-4 accent-tomato"
          />
          Keep me signed in on this device (7 days)
        </label>
        <div className="flex justify-end items-center text-sm">
          <Link className="font-bold text-tomato hover:underline" to="/forgot-password">
            Forgot password?
          </Link>
        </div>
        <Button className="w-full" loading={loading}>
          Log in <ArrowRight size={17} />
        </Button>
        <p className="text-center text-sm text-stone-600">
          New here?{" "}
          <Link className="font-bold text-tomato" to="/register">
            Create an account
          </Link>
        </p>
      </form>
    </div>
  </AuthShell>
  );
}
