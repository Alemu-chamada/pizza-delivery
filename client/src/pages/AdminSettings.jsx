import React, { useEffect, useState } from 'react';
import { Bell, Lock, LogOut, ShieldCheck, User } from 'lucide-react';
import { AdminLayout } from '../components/layout/AdminLayout';
import { Card, Input, PasswordInput, Button, Alert, ConfirmDialog, Toast, Loader } from '../components/common/UI';
import { useAuth } from '../context/AuthContext';
import * as adminApi from '../api/admin.api';

export function AdminSettings() {
  const { logout, refreshUser } = useAuth();
  const [profile, setProfile] = useState({
    name: '',
    email: '',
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
  const [profileError, setProfileError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [toast, setToast] = useState('');
  const [confirmLogout, setConfirmLogout] = useState(false);

  useEffect(() => {
    adminApi.getAdminProfile()
      .then((res) => {
        if (res?.success && res?.data?.profile) {
          setProfile({
            name: res.data.profile.name || '',
            email: res.data.profile.email || '',
            notificationPreferences: {
              lowStockAlerts: res.data.profile.notificationPreferences?.lowStockAlerts ?? true,
              newOrderAlerts: res.data.profile.notificationPreferences?.newOrderAlerts ?? true,
              failedPaymentAlerts: res.data.profile.notificationPreferences?.failedPaymentAlerts ?? true,
            },
          });
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileError('');
    setSavingProfile(true);
    try {
      const res = await adminApi.updateAdminProfile(profile);
      if (res?.success) {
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
        setToast('Administrator password updated successfully.');
      }
    } catch (err) {
      setPasswordError(err?.response?.data?.message || 'Failed to change password.');
    } finally {
      setSavingPassword(false);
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
    <AdminLayout title="Admin Settings" subtitle="Manage administrator profile, notification preferences, and security.">
      <div className="grid gap-6 lg:grid-cols-2">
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

          <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div className="flex items-center gap-3">
              <ShieldCheck size={22} className="text-green-700" />
              <div>
                <b className="block text-sm">Session security</b>
                <span className="text-xs text-stone-500">Sign out of your administrative session.</span>
              </div>
            </div>
            <Button variant="secondary" onClick={() => setConfirmLogout(true)}>
              <LogOut size={15} /> Log out
            </Button>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmLogout}
        title="Log out of Admin Portal?"
        message="Your current administrative session cookie will be revoked."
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
