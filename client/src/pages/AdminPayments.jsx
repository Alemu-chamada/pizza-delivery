import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, CreditCard, ShieldAlert } from 'lucide-react';
import { AdminLayout } from '../components/layout/AdminLayout';
import { Card, Input, Button, StatusBadge, Loader } from '../components/common/UI';
import { formatPaymentStatus, getPaymentTone } from '../utils/formatters';
import * as adminApi from '../api/admin.api';

export function AdminPayments() {
  const [payments, setPayments] = useState([]);
  const [summary, setSummary] = useState({
    verifiedRevenue: 0,
    successfulCount: 0,
    pendingCount: 0,
    failedCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');

  const fetchPayments = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getPayments({ status: statusFilter });
      if (res?.success && res?.data) {
        setPayments(res.data.payments || []);
        if (res.data.summary) setSummary(res.data.summary);
      } else {
        setError('Failed to load payment records.');
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Error fetching payment audit log');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPayments();
  }, [statusFilter]);

  if (loading) {
    return (
      <AdminLayout title="Payments" subtitle="Chapa payment attempts, verification status, and verified revenue.">
        <div className="grid min-h-[45vh] place-items-center text-center"><Loader /></div>
      </AdminLayout>
    );
  }

  if (error) {
    return (
      <AdminLayout title="Payments" subtitle="Chapa payment attempts, verification status, and verified revenue.">
        <div className="grid min-h-[45vh] place-items-center text-center">
          <Card className="max-w-md p-8">
            <AlertCircle className="mx-auto text-red-600" size={44} />
            <h2 className="mt-4 font-display text-2xl font-bold">Couldn’t load payments</h2>
            <p className="mt-2 text-sm text-stone-500">{error}</p>
            <Button className="mt-6" onClick={fetchPayments}>Retry</Button>
          </Card>
        </div>
      </AdminLayout>
    );
  }

  const filtered = payments.filter((p) =>
    `${p.txRef || ''} ${p.providerReference || ''} ${p.orderId || ''} ${p.customer?.name || ''} ${p.customer?.email || ''}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  return (
    <AdminLayout
      title="Payments"
      subtitle="Audit all Chapa payment attempts. Only server-verified successful transactions count toward revenue."
    >
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">Verified Revenue</span>
              <div className="mt-2 font-display text-2xl font-bold text-tomato">
                {Number(summary.verifiedRevenue || 0).toFixed(2)} ETB
              </div>
            </div>
            <CreditCard size={20} className="text-tomato" />
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">Successful</span>
              <div className="mt-2 font-display text-2xl font-bold">{summary.successfulCount || 0}</div>
            </div>
            <CheckCircle2 size={20} className="text-green-600" />
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">Pending</span>
              <div className="mt-2 font-display text-2xl font-bold">{summary.pendingCount || 0}</div>
            </div>
            <Clock size={20} className="text-amber-600" />
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">Failed / Cancelled</span>
              <div className="mt-2 font-display text-2xl font-bold">{summary.failedCount || 0}</div>
            </div>
            <ShieldAlert size={20} className="text-red-600" />
          </div>
        </Card>
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-[1fr_14rem]">
        <Input
          label="Search payments"
          placeholder="txRef, Chapa ref, order ID, or customer"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className="block space-y-2 text-sm font-semibold">
          Filter status
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="block h-12 w-full rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold outline-none focus:border-tomato"
          >
            <option value="All">All attempts</option>
            <option value="paid">Successful</option>
            <option value="pending">Pending</option>
            <option value="failed">Failed / Cancelled</option>
          </select>
        </label>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50 text-xs uppercase tracking-wider text-stone-500">
              <tr>
                <th className="px-5 py-4 font-bold">Transaction Ref</th>
                <th className="px-5 py-4 font-bold">Order / Attempt</th>
                <th className="px-5 py-4 font-bold">Customer</th>
                <th className="px-5 py-4 font-bold">Amount</th>
                <th className="px-5 py-4 font-bold">Payment Status</th>
                <th className="px-5 py-4 font-bold">Verification</th>
                <th className="px-5 py-4 font-bold">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan="7" className="px-5 py-8 text-center text-stone-500">
                    No payment records match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p._id} className="hover:bg-stone-50/70">
                    <td className="px-5 py-4">
                      <b className="font-mono text-xs">{p.txRef}</b>
                      {p.providerReference && (
                        <p className="mt-0.5 font-mono text-[11px] text-stone-400">
                          Chapa: {p.providerReference}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4 text-xs">
                      <span className="font-mono text-stone-600">
                        {p.orderId ? `#${String(p.orderId).slice(-6).toUpperCase()}` : '—'}
                      </span>
                      <p className="text-stone-400">Attempt #{p.attemptNumber || 1}</p>
                    </td>
                    <td className="px-5 py-4">
                      <b>{p.customer?.name || 'Customer'}</b>
                      <p className="text-xs text-stone-500">{p.customer?.email || ''}</p>
                    </td>
                    <td className="px-5 py-4 font-bold">{Number(p.amount).toFixed(2)} {p.currency || 'ETB'}</td>
                    <td className="px-5 py-4">
                      <StatusBadge tone={getPaymentTone(p.status)}>
                        {formatPaymentStatus(p.status)}
                      </StatusBadge>
                      {p.failureReason && p.status !== 'paid' && (
                        <p className="mt-1 max-w-xs truncate text-[11px] text-red-600" title={p.failureReason}>
                          {p.failureReason}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4 text-xs capitalize text-stone-600">
                      {(p.verificationState || 'pending').replace('_', ' ')}
                    </td>
                    <td className="px-5 py-4 text-xs text-stone-500">
                      {new Date(p.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </AdminLayout>
  );
}
