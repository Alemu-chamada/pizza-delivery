import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Package,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
  Users,
} from 'lucide-react';
import { AdminLayout } from '../components/layout/AdminLayout';
import { Card, StatusBadge, Loader, Button } from '../components/common/UI';
import { formatPaymentStatus, getPaymentTone, getOrderStatusTone } from '../utils/formatters';
import * as adminApi from '../api/admin.api';

function inventoryStatus(item) {
  const stock = Number(item.stock ?? item.currentStock ?? 0);
  const threshold = Number(item.threshold ?? item.lowStockThreshold ?? 0);
  if (stock === 0) return { label: 'Out of Stock', tone: 'danger' };
  if (stock < threshold) return { label: 'Low Stock', tone: 'warning' };
  return { label: 'Healthy', tone: 'success' };
}

export function AdminOverview() {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getDashboardSummary();
      if (res?.success && res?.data) {
        setDashboard(res.data);
      } else {
        setError('Failed to load dashboard data');
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to load admin overview data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  if (loading) {
    return (
      <AdminLayout
        title="Kitchen overview"
        subtitle="Verified revenue, active orders, analytics, and inventory alerts for Manna Crust."
      >
        <div className="grid min-h-[45vh] place-items-center text-center">
          <div>
            <Loader />
            <h2 className="mt-5 font-display text-2xl font-bold">Loading dashboard</h2>
            <p className="mt-2 text-sm text-stone-500">Preparing the latest operational metrics…</p>
          </div>
        </div>
      </AdminLayout>
    );
  }

  if (error || !dashboard) {
    return (
      <AdminLayout
        title="Kitchen overview"
        subtitle="Verified revenue, active orders, analytics, and inventory alerts for Manna Crust."
      >
        <div className="grid min-h-[45vh] place-items-center text-center">
          <Card className="max-w-md p-8">
            <AlertCircle className="mx-auto text-red-600" size={44} />
            <h2 className="mt-5 font-display text-2xl font-bold">Couldn’t load overview</h2>
            <p className="mt-2 text-sm text-stone-500">{error}</p>
            <Button className="mt-6" onClick={fetchData}>
              Retry
            </Button>
          </Card>
        </div>
      </AdminLayout>
    );
  }

  const { summary, analytics, recentActivity, notifications = [] } = dashboard;
  const revenueSeries = analytics?.revenueOverTime || [];
  const maxRevenue = Math.max(1, ...revenueSeries.map((d) => Number(d.revenue) || 0));
  const popularOptions = analytics?.popularOptions || [];
  const maxOptionCount = Math.max(1, ...popularOptions.map((o) => Number(o.count) || 0));
  const statusDist = analytics?.orderStatusDistribution || [];

  const summaryCards = [
    ['Total Orders', String(summary.totalOrders || 0), ShoppingBag, 'Verified confirmed orders'],
    ["Today's Orders", String(summary.todaysOrders || 0), Calendar, 'Confirmed today'],
    ['Verified Revenue', `${Number(summary.totalRevenue || 0).toFixed(2)} ETB`, CreditCard, 'Paid via Chapa only'],
    ['Pending Kitchen', String(summary.pendingOrders || 0), Clock, 'Received or in kitchen'],
    ['Completed Orders', String(summary.completedOrders || 0), CheckCircle2, 'Sent to delivery'],
    ['Total Customers', String(summary.totalCustomers || 0), Users, 'Registered accounts'],
    ['Low-Stock Items', String(summary.lowStockCount || 0), Package, `Of ${summary.totalInventoryItems || 0} ingredients`],
  ];

  return (
    <AdminLayout
      title="Kitchen overview"
      subtitle="Verified revenue, active orders, analytics, and operational alerts for Manna Crust."
      alertCount={summary.unreadNotifications ?? notifications.filter((n) => !n.read).length}
    >
      <div className="mb-5 flex items-center justify-end">
        <Button variant="secondary" onClick={fetchData}>
          <RefreshCw size={15} /> Refresh metrics
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {summaryCards.map(([label, value, Icon, hint]) => (
          <Card key={label} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                  {label}
                </span>
                <div className="mt-2 truncate font-display text-2xl font-bold text-ink sm:text-3xl">
                  {value}
                </div>
                <p className="mt-1 text-xs text-stone-500">{hint}</p>
              </div>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-red-50 text-tomato">
                <Icon size={19} />
              </span>
            </div>
          </Card>
        ))}
      </div>

      {/* Analytics Row */}
      <div className="mt-7 grid gap-6 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold">Revenue & Orders Over Time</h2>
              <p className="mt-1 text-xs text-stone-500">
                Last 14 days (strictly verified paid transactions in ETB).
              </p>
            </div>
            <TrendingUp className="text-tomato" size={20} />
          </div>
          <div className="mt-6 flex h-44 items-end gap-2 overflow-x-auto pb-2">
            {revenueSeries.map((day) => {
              const heightPct = Math.max(4, Math.round(((Number(day.revenue) || 0) / maxRevenue) * 100));
              return (
                <div
                  key={day.date}
                  className="group flex min-w-[2.2rem] flex-1 flex-col items-center gap-2"
                  title={`${day.date}: ${Number(day.revenue).toFixed(2)} ETB (${day.orders} orders)`}
                >
                  <span className="text-[10px] font-bold text-stone-500 opacity-0 transition group-hover:opacity-100">
                    {day.orders}
                  </span>
                  <div className="flex h-28 w-full items-end rounded-lg bg-stone-100 p-1">
                    <div
                      className="w-full rounded-md bg-tomato transition-all"
                      style={{ height: `${day.revenue > 0 ? heightPct : 4}%`, opacity: day.revenue > 0 ? 1 : 0.25 }}
                    />
                  </div>
                  <span className="text-[10px] font-semibold text-stone-400">
                    {day.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="p-6">
          <h2 className="font-display text-xl font-bold">Order Status Distribution</h2>
          <p className="mt-1 text-xs text-stone-500">Confirmed kitchen workflow stages.</p>
          <div className="mt-5 space-y-4">
            {statusDist.map((row) => {
              const total = Math.max(1, summary.totalOrders || 0);
              const pct = Math.round((row.count / total) * 100);
              return (
                <div key={row.status}>
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-stone-700">{row.status}</span>
                    <span className="text-ink">{row.count} ({pct}%)</span>
                  </div>
                  <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-stone-100">
                    <div className="h-full rounded-full bg-tomato" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-7 border-t border-stone-100 pt-5">
            <h3 className="font-display text-base font-bold">Most Popular Options</h3>
            {popularOptions.length === 0 ? (
              <p className="mt-2 text-xs text-stone-500">No confirmed orders yet.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {popularOptions.slice(0, 5).map((opt) => (
                  <div key={opt._id} className="text-xs">
                    <div className="flex justify-between font-semibold">
                      <span className="truncate pr-2">{opt.name}</span>
                      <span className="text-stone-500">{opt.count}×</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-stone-100">
                      <div
                        className="h-full rounded-full bg-amber-500"
                        style={{ width: `${Math.round((opt.count / maxOptionCount) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Recent Orders & Low Stock */}
      <div className="mt-7 grid gap-6 lg:grid-cols-[1.35fr_.65fr]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-stone-100 p-6">
            <div>
              <h2 className="font-display text-2xl font-bold">Recent confirmed orders</h2>
              <p className="mt-1 text-sm text-stone-500">Latest verified orders in the kitchen.</p>
            </div>
            <Link to="/admin/orders" className="text-sm font-bold text-tomato">
              View all
            </Link>
          </div>
          {(recentActivity?.recentOrders || []).length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">No confirmed orders recorded yet.</div>
          ) : (
            <div className="divide-y divide-stone-100">
              {recentActivity.recentOrders.map((order) => {
                const items = order.items || {};
                const configParts = [
                  items.base?.name,
                  items.sauce?.name,
                  items.cheese?.name,
                  ...(items.vegetables?.map((v) => v.name) || []),
                ].filter(Boolean);
                const customerName = order.customer?.name || order.customer?.email || 'Guest';

                return (
                  <div
                    key={order._id}
                    className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <b className="text-sm">
                        #{order._id.slice(-6).toUpperCase()} · {customerName}
                      </b>
                      <p className="mt-1 truncate text-xs text-stone-500">
                        {configParts.join(' · ') || 'Custom pizza'} · {Number(order.totalPrice).toFixed(2)} ETB
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <StatusBadge tone={getPaymentTone(order.paymentStatus)}>
                        {formatPaymentStatus(order.paymentStatus)}
                      </StatusBadge>
                      <StatusBadge tone={getOrderStatusTone(order.orderStatus)}>
                        {order.orderStatus}
                      </StatusBadge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="p-6">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold">Low-stock alerts</h2>
              <p className="mt-1 text-sm text-stone-500">
                Ingredients below their alert threshold.
              </p>
            </div>
            <AlertCircle className="text-amber-600" />
          </div>
          {(recentActivity?.lowStockItems || []).length === 0 ? (
            <div className="mt-6 rounded-2xl bg-green-50 p-4 text-xs font-semibold text-green-800">
              All inventory levels are currently healthy!
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              {recentActivity.lowStockItems.map((item) => {
                const status = inventoryStatus(item);
                return (
                  <div key={item._id} className="rounded-2xl bg-stone-50 p-4">
                    <div className="flex justify-between gap-3">
                      <b className="text-sm">{item.name}</b>
                      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                    </div>
                    <p className="mt-2 text-xs text-stone-500">
                      {item.currentStock} {item.unit || 'units'} remaining · threshold {item.lowStockThreshold}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
          <Link to="/admin/inventory" className="mt-5 inline-block text-xs font-bold text-tomato">
            Manage inventory →
          </Link>
        </Card>
      </div>

      {/* Latest Customers, Recent Payment Events & Notifications */}
      <div className="mt-7 grid gap-6 lg:grid-cols-3">
        <Card className="p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold">Latest customers</h2>
            <Link to="/admin/customers" className="text-xs font-bold text-tomato">
              View all
            </Link>
          </div>
          {(recentActivity?.recentCustomers || []).length === 0 ? (
            <p className="mt-4 text-xs text-stone-500">No customers registered yet.</p>
          ) : (
            <div className="mt-4 divide-y divide-stone-100">
              {recentActivity.recentCustomers.map((c) => (
                <div key={c._id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <b className="truncate text-sm">{c.name}</b>
                    <StatusBadge tone={c.isVerified ? 'success' : 'neutral'}>
                      {c.isVerified ? 'Verified' : 'Unverified'}
                    </StatusBadge>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-stone-500">{c.email}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold">Recent payment events</h2>
            <Link to="/admin/payments" className="text-xs font-bold text-tomato">
              Audit log
            </Link>
          </div>
          {(recentActivity?.recentPaymentEvents || []).length === 0 ? (
            <p className="mt-4 text-xs text-stone-500">No payment events recorded yet.</p>
          ) : (
            <div className="mt-4 divide-y divide-stone-100">
              {recentActivity.recentPaymentEvents.slice(0, 6).map((evt) => (
                <div key={evt._id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <b className="truncate text-xs">{evt.txRef}</b>
                    <StatusBadge tone={getPaymentTone(evt.status)}>
                      {formatPaymentStatus(evt.status)}
                    </StatusBadge>
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    {evt.customer?.name || 'Customer'} · {Number(evt.amount).toFixed(2)} ETB
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card id="notifications" className="p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold">Notifications</h2>
            <Link to="/admin/notifications" className="text-xs font-bold text-tomato">
              Manage all
            </Link>
          </div>
          {notifications.length === 0 ? (
            <p className="mt-4 text-xs text-stone-500">No operational alerts right now.</p>
          ) : (
            <div className="mt-4 space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`rounded-xl border p-3 text-xs ${
                    n.severity === 'danger'
                      ? 'border-red-200 bg-red-50/70'
                      : n.severity === 'warning'
                      ? 'border-amber-200 bg-amber-50/70'
                      : n.severity === 'info'
                      ? 'border-blue-200 bg-blue-50/70'
                      : 'border-green-200 bg-green-50/70'
                  } ${n.read ? 'opacity-70' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <b className="block text-ink">{n.title}</b>
                    {!n.read && (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-tomato" title="Unread" />
                    )}
                  </div>
                  <p className="mt-0.5 text-stone-600">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </AdminLayout>
  );
}
