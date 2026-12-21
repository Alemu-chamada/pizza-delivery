import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, ShieldCheck, User } from 'lucide-react';
import {
  Card,
  Badge,
  Button,
  Input,
  PasswordInput,
  Alert,
  ConfirmDialog,
  Loader,
  Toast,
} from '../components/common/UI';
import { AccessState } from './AccessState';
import { useAuth } from '../context/AuthContext';
import * as authApi from '../api/auth.api';

export function Account() {
  const { user, logout, refreshUser, isAuthenticated, isAdmin, loading } = useAuth();
  const [confirm, setConfirm] = useState(false);
  const [name, setName] = useState(user?.name || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [passwords, setPasswords] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    setName(user?.name || '');
  }, [user?.name]);

  if (loading) {
    return (
      <main className="grid min-h-[60vh] place-items-center bg-cream">
        <Loader />
      </main>
    );
  }

  if (!isAuthenticated || !user) {
    return <AccessState type="login" />;
  }

  const initial = user.name ? user.name.slice(0, 1).toUpperCase() : "U";

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileError('');
    if (!name.trim()) {
      setProfileError('Full name cannot be empty.');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await authApi.updateProfile({ name: name.trim() });
      if (res?.success) {
        await refreshUser();
        setToast('Profile updated successfully.');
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
    if (!passwords.currentPassword || !passwords.newPassword) {
      setPasswordError('Enter your current password and a new password.');
      return;
    }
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
      const res = await authApi.changePassword({
        currentPassword: passwords.currentPassword,
        newPassword: passwords.newPassword,
      });
      if (res?.success) {
        setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
        setToast('Password updated successfully.');
      }
    } catch (err) {
      setPasswordError(err?.response?.data?.message || 'Failed to update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <main className="min-h-[70vh] bg-cream px-5 py-12 sm:px-8 sm:py-16">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <Badge>
            <User size={13} /> Account
          </Badge>
          <h1 className="mt-4 font-display text-4xl font-bold sm:text-5xl">Your profile</h1>
          <p className="mt-3 text-stone-600">
            Manage your account details, password, and active session.
          </p>
        </div>

        <Card className="overflow-hidden">
          <div className="flex flex-col justify-between gap-5 bg-ink p-6 text-white sm:flex-row sm:items-center sm:p-8">
            <div className="flex items-center gap-5">
              <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-tomato text-xl font-bold">
                {initial}
              </span>
              <div>
                <h2 className="font-display text-2xl font-bold">{user.name}</h2>
                <p className="mt-1 text-sm text-stone-400">{user.email}</p>
              </div>
            </div>
            {isAdmin && (
              <Link to="/admin">
                <Button>Open Admin Panel</Button>
              </Link>
            )}
          </div>

          <div className="grid gap-6 p-6 sm:grid-cols-2 lg:grid-cols-4 sm:p-8">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                Full name
              </span>
              <p className="mt-2 font-semibold">{user.name}</p>
            </div>
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                Email address
              </span>
              <p className="mt-2 break-all font-semibold">{user.email}</p>
            </div>
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                Account role
              </span>
              <p className="mt-2 font-semibold capitalize">{user.role}</p>
            </div>
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                Sign-in method
              </span>
              <p className="mt-2 font-semibold">
                {user.googleLinked
                  ? (user.hasPassword ? 'Email & Google linked' : 'Google Sign-In')
                  : 'Email & password'}
              </p>
            </div>
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-red-50 text-tomato">
                <User size={18} />
              </span>
              <div>
                <h2 className="font-display text-2xl font-bold">Profile details</h2>
                <p className="text-xs text-stone-500">Update the display name used on your orders.</p>
              </div>
            </div>
            <form onSubmit={handleSaveProfile} className="mt-6 space-y-4">
              {profileError && <Alert type="error">{profileError}</Alert>}
              <Input
                label="Full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Input
                label="Email address"
                value={user.email}
                disabled
                className="bg-stone-50 text-stone-500"
              />
              <Button type="submit" loading={savingProfile}>
                Save profile
              </Button>
            </form>
          </Card>

          <Card className="p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-red-50 text-tomato">
                <Lock size={18} />
              </span>
              <div>
                <h2 className="font-display text-2xl font-bold">Password & security</h2>
                <p className="text-xs text-stone-500">Secure httpOnly cookie session.</p>
              </div>
            </div>

            {user.hasPassword === false ? (
              <div className="mt-6 rounded-2xl bg-stone-50 p-4 text-sm text-stone-600">
                Your account signs in using Google Sign-In and does not use a local password.
              </div>
            ) : (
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
                <Button type="submit" loading={savingPassword}>
                  Update password
                </Button>
              </form>
            )}

            <div className="mt-6 flex items-center justify-between border-t border-stone-100 pt-5">
              <div className="flex items-center gap-2 text-xs text-stone-500">
                <ShieldCheck size={16} className="text-green-700" />
                <span>End your current authenticated session</span>
              </div>
              <Button variant="secondary" onClick={() => setConfirm(true)}>
                Log out
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirm}
        title="Log out of your account?"
        message="You’ll need to sign in again to access saved orders and account details."
        confirmLabel="Log out"
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          logout();
        }}
      />
      <Toast message={toast} onClose={() => setToast('')} />
    </main>
  );
}
