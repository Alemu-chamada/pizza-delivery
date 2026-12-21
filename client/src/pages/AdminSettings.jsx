import React, { useEffect, useState } from 'react';
import { Bell, Lock, LogOut, ShieldCheck, Unlink, User } from 'lucide-react';
import { AdminLayout } from '../components/layout/AdminLayout';
import {
  Card,
  Input,
  PasswordInput,
  Button,
  Alert,
  ConfirmDialog,
  Toast,
  Loader,
  GoogleIcon,
  StatusBadge,
} from '../components/common/UI';
import { useAuth } from '../context/AuthContext';
import * as adminApi from '../api/admin.api';
import * as authApi from '../api/auth.api';

export function AdminSettings() {
  const { logout, refreshUser } = useAuth();
  const [profile, setProfile] = useState({
    name: '',
    email: '',
    googleLinked: false,
    hasPassword: true,
    tokenVersion: 0,
    notificationPreferences: {
      lowStockAlerts: true,
      newOrderAlerts: true,
      failedPaymentAlerts: true,
    },
  });
  const [passwords, setPasswords] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [unlinkingGoogle, setUnlinkingGoogle] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [toast, setToast] = useState('');
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  const loadProfile = () => {
    setLoading(true);
    adminApi.getAdminProfile()
      .then((res) => {
        if (res?.success && res?.data?.profile) {
          const p = res.data.profile;
          setProfile({
            name: p.name || '',
            email: p.email || '',
            googleLinked: Boolean(p.googleLinked),
            hasPassword: p.hasPassword !== false,
            tokenVersion: p.tokenVersion || 0,
            notificationPreferences: {
              lowStockAlerts: p.notificationPreferences?.lowStockAlerts ?? true,
              newOrderAlerts: p.notificationPreferences?.newOrderAlerts ?? true,
              failedPaymentAlerts: p.notificationPreferences?.failedPaymentAlerts ?? true,
            },
          });
        }
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadProfile();
  }, []);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileError('');
    setSavingProfile(true);
    try {
      const res = await adminApi.updateAdminProfile({
        name: profile.name,
        email: profile.email,
        notificationPreferences: profile.notificationPreferences,
      });
      if (res?.success) {
        if (res.data?.profile) {
          setProfile((prev) => ({
            ...prev,
            name: res.data.profile.name,
            email: res.data.profile.email,
            googleLinked: Boolean(res.data.profile.googleLinked),
            notificationPreferences: res.data.profile.notificationPreferences,
          }));
        }
        setToast('Admin profile and notification preferences updated.');
        await refreshUser();
      }
    } catch (err) {
      setProfileError(err?.response?.data?.message || 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordError('');
    if (passwords.newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    if (passwords.newPassword !== passwords.confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      const res = await adminApi.changeAdminPassword({
        currentPassword: passwords.currentPassword,
        newPassword: passwords.newPassword,
      });
      if (res?.success) {
        setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
        setProfile((prev) => ({ ...prev, tokenVersion: (prev.tokenVersion || 0) + 1 }));
        setToast('Administrator password updated successfully.');
      }
    } catch (err) {
      setPasswordError(err?.response?.data?.message || 'Failed to change password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleRevokeSessions = async () => {
    setRevokingSessions(true);
    try {
      const res = await adminApi.revokeAdminSessions();
      if (res?.success) {
        setProfile((prev) => ({
          ...prev,
          tokenVersion: res.data?.tokenVersion ?? (prev.tokenVersion + 1),
        }));
        setToast('All other active sessions have been revoked.');
      }
    } catch (err) {
      setToast(err?.response?.data?.message || 'Failed to revoke other sessions.');
    } finally {
      setRevokingSessions(false);
    }
  };

  const handleUnlinkGoogle = async () => {
    setUnlinkingGoogle(true);
    try {
      const res = await adminApi.unlinkAdminGoogle();
      if (res?.success) {
        setProfile((prev) => ({ ...prev, googleLinked: false }));
        setConfirmUnlink(false);
        setToast('Google account association removed.');
        await refreshUser();
      }
    } catch (err) {
      setConfirmUnlink(false);
      setToast(err?.response?.data?.message || 'Could not unlink Google account.');
    } finally {
      setUnlinkingGoogle(false);
    }
  };

  if (loading) {
    return (
      <AdminLayout title="Settings" subtitle="Manage your administrator profile, alerts, and security.">
        <div className="grid min-h-[45vh] place-items-center"><Loader /></div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout title="Admin Settings" subtitle="Manage administrator profile, Google link, notification preferences, and security.">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card className="p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-red-50 text-tomato">
                <User size={19} />
              </span>
              <div>
                <h2 className="font-display text-2xl font-bold">Profile & Alerts</h2>
                <p className="text-xs text-stone-500">Update your display name, email, and operational alerts.</p>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="mt-6 space-y-4">
              {profileError && <Alert type="error">{profileError}</Alert>}
              <Input
                label="Administrator name"
                value={profile.name}
                onChange={(e) => setProfile({ ...profile, name: e.target.value })}
              />
              <Input
                label="Administrator email"
                type="email"
                value={profile.email}
                onChange={(e) => setProfile({ ...profile, email: e.target.value })}
              />

              <div className="space-y-2.5 rounded-2xl bg-stone-50 p-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-500">
                  <Bell size={14} className="text-tomato" /> Notification Preferences
                </div>
                {[
                  ['lowStockAlerts', 'Low-stock threshold email & dashboard alerts'],
                  ['newOrderAlerts', 'New confirmed order alerts'],
                  ['failedPaymentAlerts', 'Failed & verification-error payment alerts'],
                ].map(([key, label]) => (
                  <label key={key} className="flex items-center gap-3 text-sm font-medium text-stone-700">
                    <input
                      type="checkbox"
                      checked={Boolean(profile.notificationPreferences[key])}
                      onChange={(e) => setProfile({
                        ...profile,
                        notificationPreferences: {
                          ...profile.notificationPreferences,
                          [key]: e.target.checked,
                        },
                      })}
                      className="h-4 w-4 accent-tomato"
                    />
                    {label}
                  </label>
                ))}
              </div>

              <Button type="submit" loading={savingProfile}>Save profile & preferences</Button>
            </form>
          </Card>

          <Card className="p-6 sm:p-8">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-stone-100">
                  <GoogleIcon className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="font-display text-2xl font-bold">Google Account Association</h2>
                  <p className="text-xs text-stone-500">
                    Strictly restricted to verified Google email matching <b className="text-ink">{profile.email}</b>.
                  </p>
                </div>
              </div>
              <StatusBadge tone={profile.googleLinked ? 'success' : 'neutral'}>
                {profile.googleLinked ? 'Linked' : 'Not linked'}
              </StatusBadge>
            </div>

            <div className="mt-5 rounded-2xl bg-stone-50 p-4 text-xs leading-5 text-stone-600">
              {profile.googleLinked
                ? `Your administrator account is securely linked to the verified Google account for ${profile.email}. Unrelated Google accounts are blocked.`
                : `Sign in with Google using ${profile.email} or click below to verify and associate your Google account with this admin record.`}
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              {!profile.googleLinked ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    window.location.href = authApi.getGoogleAuthUrl('/admin/settings', '/login');
                  }}
                >
                  <GoogleIcon className="h-4 w-4" /> Link Google account
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  disabled={!profile.hasPassword}
                  onClick={() => setConfirmUnlink(true)}
                >
                  <Unlink size={15} /> Unlink Google account
                </Button>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-red-50 text-tomato">
                <Lock size={19} />
              </span>
              <div>
                <h2 className="font-display text-2xl font-bold">Change Password</h2>
                <p className="text-xs text-stone-500">Uses strong bcrypt hashing and rotates active tokens.</p>
              </div>
            </div>

            <form onSubmit={handleChangePassword} className="mt-6 space-y-4">
              {passwordError && <Alert type="error">{passwordError}</Alert>}
              <PasswordInput
                label="Current password"
                value={passwords.currentPassword}
                onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
              />
              <PasswordInput
                label="New password"
                value={passwords.newPassword}
                onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
              />
              <PasswordInput
                label="Confirm new password"
                value={passwords.confirmPassword}
                onChange={(e) => setPasswords({ ...passwords, confirmPassword: e.target.value })}
              />
              <Button type="submit" loading={savingPassword}>Update password</Button>
            </form>
          </Card>

          <Card className="p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-green-50 text-green-700">
                <ShieldCheck size={20} />
              </span>
              <div>
                <h2 className="font-display text-2xl font-bold">Session & Security</h2>
                <p className="text-xs text-stone-500">
                  httpOnly JWT cookie · Role: <b className="capitalize">{profile.role || 'admin'}</b> · Session token v{profile.tokenVersion || 0}
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <Button
                variant="secondary"
                loading={revokingSessions}
                onClick={handleRevokeSessions}
              >
                Revoke other sessions
              </Button>
              <Button variant="secondary" onClick={() => setConfirmLogout(true)}>
                <LogOut size={15} /> Log out
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmUnlink}
        title="Unlink Google account?"
        message="You will still be able to sign in with your email and password, and can re-link Google later."
        confirmLabel="Unlink Google"
        loading={unlinkingGoogle}
        onCancel={() => setConfirmUnlink(false)}
        onConfirm={handleUnlinkGoogle}
      />
      <ConfirmDialog
        open={confirmLogout}
        title="Log out of your account?"
        message="Your current session cookie will be revoked."
        confirmLabel="Log out"
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => {
          setConfirmLogout(false);
          logout();
        }}
      />
      <Toast message={toast} onClose={() => setToast('')} />
    </AdminLayout>
  );
}
