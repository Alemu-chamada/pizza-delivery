import React, { useEffect, useState } from 'react';
import { AlertCircle, Eye, Search, ShieldOff, ShieldCheck, User, X } from 'lucide-react';
import { AdminLayout } from '../components/layout/AdminLayout';
import { Card, Input, Button, StatusBadge, Loader, Toast } from '../components/common/UI';
import { formatPaymentStatus, getOrderStatusTone, getPaymentTone } from '../utils/formatters';
import * as adminApi from '../api/admin.api';

function CustomerDetailModal({ customerId, onClose, onRestrictionChanged }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await adminApi.getCustomerDetails(customerId);
        if (mounted && res?.success) {
          setData(res.data);
        } else if (mounted) {
          setError('Could not load customer details.');
        }
      } catch (err) {
        if (mounted) setError(err?.response?.data?.message || 'Error loading customer details');
      } finally {
        if (mounted) setLoading(false);
      }
    }
    load();
    return () => {
      mounted = false;
    };
  }, [customerId]);

  const handleToggleRestriction = async () => {
    if (!data?.customer) return;
    const nextRestricted = !data.customer.isRestricted;
    setToggling(true);
    try {
      const res = await adminApi.updateCustomerRestriction(customerId, {
        isRestricted: nextRestricted,
        reason: nextRestricted ? 'Restricted by administrator' : '',
      });
      if (res?.success) {
        setData((prev) => ({
          ...prev,
          customer: {
            ...prev.customer,
            isRestricted: nextRestricted,
            restrictedReason: nextRestricted ? 'Restricted by administrator' : '',
          },
        }));
        onRestrictionChanged?.(customerId, nextRestricted);
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to update customer restriction.');
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-5 backdrop-blur-sm">
      <Card className="max-h-[88vh] w-full max-w-2xl overflow-y-auto p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-red-50 text-tomato">
              <User size={22} />
            </span>
            <div>
              <h2 className="font-display text-2xl font-bold">
                {data?.customer?.name || 'Customer details'}
              </h2>
              <p className="text-xs text-stone-500">{data?.customer?.email || ''}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-full bg-stone-100 hover:bg-stone-200"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {loading ? (
          <div className="grid min-h-[14rem] place-items-center"><Loader /></div>
        ) : error ? (
          <p className="mt-6 text-sm text-red-600">{error}</p>
        ) : (
          <div className="mt-6 space-y-6">
            <div className="grid grid-cols-2 gap-4 rounded-2xl bg-stone-50 p-4 text-sm sm:grid-cols-4">
              <div>
                <span className="text-xs text-stone-400">Confirmed orders</span>
                <b className="mt-1 block text-lg">{data.customer.totalOrders}</b>
              </div>
              <div>
                <span className="text-xs text-stone-400">Verified spending</span>
                <b className="mt-1 block text-lg text-tomato">
                  {Number(data.customer.totalSpent || 0).toFixed(2)} ETB
                </b>
              </div>
              <div>
                <span className="text-xs text-stone-400">Auth provider</span>
                <b className="mt-1 block capitalize">{data.customer.authProvider || 'local'}</b>
              </div>
              <div>
                <span className="text-xs text-stone-400">Status</span>
                <div className="mt-1 flex flex-wrap gap-1">
                  <StatusBadge tone={data.customer.isVerified ? 'success' : 'neutral'}>
                    {data.customer.isVerified ? 'Verified' : 'Unverified'}
                  </StatusBadge>
                  {data.customer.isRestricted && (
                    <StatusBadge tone="danger">Restricted</StatusBadge>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 p-4 text-xs">
              <div>
                <b className="block text-sm text-ink">Account access</b>
                <span className="text-stone-500">
                  {data.customer.isRestricted
                    ? 'Account is currently restricted and cannot sign in.'
                    : 'Account is active and permitted to place orders.'}
                </span>
              </div>
              <Button
                variant="secondary"
                loading={toggling}
                onClick={handleToggleRestriction}
              >
                {data.customer.isRestricted ? (
                  <><ShieldCheck size={14} /> Restore access</>
                ) : (
                  <><ShieldOff size={14} /> Restrict account</>
                )}
              </Button>
            </div>

            <div>
              <h3 className="font-display text-lg font-bold">Confirmed Order History</h3>
              {(data.orders || []).length === 0 ? (
                <p className="mt-2 text-sm text-stone-500">No confirmed orders yet.</p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {data.orders.map((order) => (
                    <div
                      key={order._id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 p-4 text-sm"
                    >
                      <div>
                        <b>#{order._id.slice(-6).toUpperCase()}</b>
                        <p className="mt-0.5 text-xs text-stone-500">
                          {[
                            order.items?.base?.name,
                            order.items?.sauce?.name,
                            order.items?.cheese?.name,
                            ...(order.items?.vegetables?.map((v) => v.name) || []),
                          ].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <b>{Number(order.totalPrice).toFixed(2)} ETB</b>
                        <StatusBadge tone={getOrderStatusTone(order.orderStatus)}>
                          {order.orderStatus}
                        </StatusBadge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {(data.paymentAttempts || []).length > 0 && (
              <div>
                <h3 className="font-display text-lg font-bold">Recent Payment Attempts</h3>
                <div className="mt-3 space-y-2">
                  {data.paymentAttempts.slice(0, 6).map((p) => (
                    <div
                      key={p._id}
                      className="flex items-center justify-between rounded-xl bg-stone-50 px-4 py-2.5 text-xs"
                    >
                      <span className="font-mono font-semibold">{p.txRef}</span>
                      <div className="flex items-center gap-2">
                        <span>{Number(p.amount).toFixed(2)} ETB</span>
                        <StatusBadge tone={getPaymentTone(p.status)}>
                          {formatPaymentStatus(p.status)}
                        </StatusBadge>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

export function AdminCustomers() {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [toast, setToast] = useState('');

  const fetchCustomers = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi.getCustomers();
      if (res?.success && res?.data?.customers) {
        setCustomers(res.data.customers);
      } else {
        setError('Failed to load customers.');
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Error fetching customers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
  }, []);

  if (loading) {
    return (
      <AdminLayout title="Customers" subtitle="View registered customers, order counts, and verified spending.">
        <div className="grid min-h-[45vh] place-items-center"><Loader /></div>
      </AdminLayout>
    );
  }

  if (error) {
    return (
      <AdminLayout title="Customers" subtitle="View registered customers, order counts, and verified spending.">
        <div className="grid min-h-[45vh] place-items-center text-center">
          <Card className="max-w-md p-8">
            <AlertCircle className="mx-auto text-red-600" size={44} />
            <h2 className="mt-4 font-display text-2xl font-bold">Couldn’t load customers</h2>
            <p className="mt-2 text-sm text-stone-500">{error}</p>
            <Button className="mt-6" onClick={fetchCustomers}>Retry</Button>
          </Card>
        </div>
      </AdminLayout>
    );
  }

  const filtered = customers.filter((c) =>
    `${c.name} ${c.email}`.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <AdminLayout title="Customers" subtitle="Directory of registered Manna Crust customers and verified purchase totals.">
      <div className="mb-5 max-w-md">
        <Input
          label="Search customers"
          icon={Search}
          placeholder="Search by customer name or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50 text-xs uppercase tracking-wider text-stone-500">
              <tr>
                <th className="px-5 py-4 font-bold">Customer</th>
                <th className="px-5 py-4 font-bold">Auth</th>
                <th className="px-5 py-4 font-bold">Status</th>
                <th className="px-5 py-4 font-bold">Confirmed Orders</th>
                <th className="px-5 py-4 font-bold">Verified Spending</th>
                <th className="px-5 py-4 font-bold">Joined</th>
                <th className="px-5 py-4 font-bold text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-stone-500">
                    No customers match your search.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c._id} className="hover:bg-stone-50/70">
                    <td className="px-5 py-4">
                      <b>{c.name}</b>
                      <p className="text-xs text-stone-500">{c.email}</p>
                    </td>
                    <td className="px-5 py-4 capitalize">{c.authProvider || 'local'}</td>
                    <td className="px-5 py-4">
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge tone={c.isVerified ? 'success' : 'neutral'}>
                          {c.isVerified ? 'Verified' : 'Unverified'}
                        </StatusBadge>
                        {c.isRestricted && <StatusBadge tone="danger">Restricted</StatusBadge>}
                      </div>
                    </td>
                    <td className="px-5 py-4 font-bold">{c.totalOrders}</td>
                    <td className="px-5 py-4 font-bold text-tomato">
                      {Number(c.totalSpent || 0).toFixed(2)} ETB
                    </td>
                    <td className="px-5 py-4 text-xs text-stone-500">
                      {new Date(c.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Button variant="secondary" onClick={() => setSelectedId(c._id)}>
                        <Eye size={14} /> View
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {selectedId && (
        <CustomerDetailModal
          customerId={selectedId}
          onClose={() => setSelectedId(null)}
          onRestrictionChanged={(id, nextRestricted) => {
            setCustomers((prev) =>
              prev.map((c) => (c._id === id ? { ...c, isRestricted: nextRestricted } : c)),
            );
            setToast(
              nextRestricted
                ? 'Customer account restricted and active sessions revoked.'
                : 'Customer account restriction lifted.',
            );
          }}
        />
      )}
      <Toast message={toast} onClose={() => setToast('')} />
    </AdminLayout>
  );
}
