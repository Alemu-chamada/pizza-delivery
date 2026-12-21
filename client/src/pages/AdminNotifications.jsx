import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Bell, Check, CheckCheck, Settings } from 'lucide-react';
import { AdminLayout } from '../components/layout/AdminLayout';
import { Card, Button, StatusBadge, Loader, Toast } from '../components/common/UI';
import * as adminApi from '../api/admin.api';

const TYPE_LABELS = {
  low_stock: 'Low Stock',
  confirmed_order: 'New Order',
  failed_payment: 'Failed Payment',
  verification_issue: 'Verification Issue',
  system: 'System',
};

export function AdminNotifications() {
  const [notifications, setNotifications] = useState([]);
  const [preferences, setPreferences] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [toast, setToast] = useState('');

  const fetchNotifications = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi.getNotifications();
      if (res?.success && res?.data) {
        setNotifications(res.data.notifications || []);
        setPreferences(res.data.preferences || {});
      } else {
        setError('Failed to load notifications.');
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Error loading notifications.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  const toggleRead = async (notification) => {
    const nextRead = !notification.read;
    try {
      const res = await adminApi.markNotificationRead(notification.id, nextRead);
      if (res?.success) {
        setNotifications((prev) =>
          prev.map((n) => (n.id === notification.id ? { ...n, read: nextRead } : n)),
        );
      }
    } catch (err) {
      setToast(err?.response?.data?.message || 'Could not update notification state.');
    }
  };

  const markAllRead = async () => {
    try {
      const ids = notifications.map((n) => n.id);
      const res = await adminApi.markAllNotificationsRead(ids);
      if (res?.success) {
        setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
        setToast('All notifications marked as read.');
      }
    } catch (err) {
      setToast(err?.response?.data?.message || 'Could not mark notifications as read.');
    }
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const filtered = notifications.filter((n) => {
    if (filter === 'unread') return !n.read;
    if (filter === 'orders') return n.type === 'confirmed_order';
    if (filter === 'inventory') return n.type === 'low_stock';
    if (filter === 'payments') return n.type === 'failed_payment' || n.type === 'verification_issue';
    if (filter === 'system') return n.type === 'system';
    return true;
  });

  if (loading) {
    return (
      <AdminLayout
        title="Notifications"
        subtitle="Operational alerts, kitchen orders, payment failures, and system status."
      >
        <div className="grid min-h-[45vh] place-items-center"><Loader /></div>
      </AdminLayout>
    );
  }

  if (error) {
    return (
      <AdminLayout
        title="Notifications"
        subtitle="Operational alerts, kitchen orders, payment failures, and system status."
      >
        <div className="grid min-h-[45vh] place-items-center text-center">
          <Card className="max-w-md p-8">
            <AlertCircle className="mx-auto text-red-600" size={44} />
            <h2 className="mt-4 font-display text-2xl font-bold">Couldn’t load notifications</h2>
            <p className="mt-2 text-sm text-stone-500">{error}</p>
            <Button className="mt-6" onClick={fetchNotifications}>Retry</Button>
          </Card>
        </div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout
      title="Notifications"
      subtitle="Stay on top of new orders, low-stock alerts, failed payments, and system health."
      alertCount={unreadCount}
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            ['all', `All (${notifications.length})`],
            ['unread', `Unread (${unreadCount})`],
            ['orders', 'Orders'],
            ['inventory', 'Low Stock'],
            ['payments', 'Payments'],
            ['system', 'System'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-full px-4 py-2 text-xs font-bold transition ${
                filter === key
                  ? 'bg-ink text-white'
                  : 'border border-stone-200 bg-white text-stone-600 hover:border-stone-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={markAllRead} disabled={unreadCount === 0}>
            <CheckCheck size={15} /> Mark all read
          </Button>
          <Link to="/admin/settings">
            <Button variant="secondary">
              <Settings size={15} /> Email alert preferences
            </Button>
          </Link>
        </div>
      </div>

      <Card className="mb-6 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-bold text-ink">
            <Bell size={15} className="text-tomato" />
            <span>Admin Email Alert Channels:</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusBadge tone={preferences.newOrderAlerts !== false ? 'success' : 'neutral'}>
              New Orders: {preferences.newOrderAlerts !== false ? 'On' : 'Off'}
            </StatusBadge>
            <StatusBadge tone={preferences.lowStockAlerts !== false ? 'success' : 'neutral'}>
              Low Stock: {preferences.lowStockAlerts !== false ? 'On' : 'Off'}
            </StatusBadge>
            <StatusBadge tone={preferences.failedPaymentAlerts !== false ? 'success' : 'neutral'}>
              Failed Payments: {preferences.failedPaymentAlerts !== false ? 'On' : 'Off'}
            </StatusBadge>
          </div>
        </div>
      </Card>

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <Card className="p-8 text-center text-sm text-stone-500">
            No notifications match this filter.
          </Card>
        ) : (
          filtered.map((n) => (
            <Card
              key={n.id}
              className={`p-5 transition ${n.read ? 'opacity-75' : 'border-l-4 border-l-tomato'}`}
            >
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone={
                        n.severity === 'danger'
                          ? 'danger'
                          : n.severity === 'warning'
                          ? 'warning'
                          : n.severity === 'success'
                          ? 'success'
                          : 'info'
                      }
                    >
                      {TYPE_LABELS[n.type] || 'Alert'}
                    </StatusBadge>
                    {!n.read && (
                      <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-tomato">
                        Unread
                      </span>
                    )}
                    <span className="text-xs text-stone-400">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <h3 className="mt-2 font-display text-lg font-bold text-ink">{n.title}</h3>
                  <p className="mt-1 text-sm text-stone-600">{n.message}</p>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => toggleRead(n)}
                  className="shrink-0"
                >
                  <Check size={14} />
                  {n.read ? 'Mark unread' : 'Mark read'}
                </Button>
              </div>
            </Card>
          ))
        )}
      </div>
      <Toast message={toast} onClose={() => setToast('')} />
    </AdminLayout>
  );
}
