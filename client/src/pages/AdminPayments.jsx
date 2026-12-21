import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, CreditCard, Eye, ShieldAlert, X } from 'lucide-react';
import { AdminLayout } from '../components/layout/AdminLayout';
import { Card, Input, Button, StatusBadge, Loader } from '../components/common/UI';
import { formatPaymentStatus, getPaymentTone } from '../utils/formatters';
import * as adminApi from '../api/admin.api';

function PaymentDetailModal({ payment, onClose }) {
  if (!payment) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-5 backdrop-blur-sm">
      <Card className="max-h-[88vh] w-full max-w-lg overflow-y-auto p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
              Payment Verification Audit
            </span>
            <h2 className="mt-1 font-display text-2xl font-bold break-all">{payment.txRef}</h2>
            <p className="text-xs text-stone-500">
              {payment.customer?.name || 'Customer'} ({payment.customer?.email || 'N/A'})
            </p>
          </div>
          <button
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-full bg-stone-100 hover:bg-stone-200"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3 rounded-2xl bg-stone-50 p-4">
            <div>
              <span className="text-xs text-stone-400">Amount</span>
              <p className="mt-1 font-display text-xl font-bold text-tomato">
                {Number(payment.amount || 0).toFixed(2)} {payment.currency || 'ETB'}
              </p>
            </div>
            <div>
              <span className="text-xs text-stone-400">Status</span>
              <div className="mt-1">
                <StatusBadge tone={getPaymentTone(payment.status)}>
                  {formatPaymentStatus(payment.status)}
                </StatusBadge>
              </div>
            </div>
            <div>
              <span className="text-xs text-stone-400">Verification state</span>
              <p className="mt-1 font-semibold capitalize">
                {(payment.verificationState || 'pending').replace('_', ' ')}
              </p>
            </div>
            <div>
              <span className="text-xs text-stone-400">Chapa reference</span>
              <p className="mt-1 font-mono text-xs break-all">
                {payment.providerReference || 'Not assigned yet'}
              </p>
            </div>
            <div>
              <span className="text-xs text-stone-400">Order</span>
              <p className="mt-1 font-mono text-xs">
                {payment.orderId ? `#${String(payment.orderId).slice(-6).toUpperCase()}` : '—'}
                {payment.orderStatus ? ` (${payment.orderStatus})` : ''}
              </p>
            </div>
            <div>
              <span className="text-xs text-stone-400">Gateway fee / API</span>
              <p className="mt-1 text-xs">
                {Number(payment.gatewayCharge || 0).toFixed(2)} ETB · Chapa {payment.apiVersion || 'v1'}
              </p>
            </div>
            {payment.verifiedAt && (
              <div className="col-span-2 border-t border-stone-200 pt-2 text-xs text-stone-600">
                <b>Verified at:</b> {new Date(payment.verifiedAt).toLocaleString()}
              </div>
            )}
            {payment.failureReason && (
              <div className="col-span-2 rounded-xl bg-red-50 p-3 text-xs text-red-700">
                <b>Failure / verification note:</b> {payment.failureReason}
              </div>
            )}
          </div>

          {Array.isArray(payment.webhookEvents) && payment.webhookEvents.length > 0 && (
            <div className="rounded-2xl bg-stone-50 p-4">
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                Webhook Events ({payment.webhookEvents.length})
              </span>
              <div className="mt-2 space-y-1.5 text-xs">
                {payment.webhookEvents.map((ev, idx) => (
                  <div key={idx} className="flex justify-between text-stone-600">
                    <span>{ev.event || 'webhook'} ({ev.status || 'ok'})</span>
                    <span>{ev.receivedAt ? new Date(ev.receivedAt).toLocaleString() : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 flex justify-end">
          <Button variant="secondary" onClick={onClose}>Close</Button>
        </div>
      </Card>
    </div>
  );
}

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
  const [selectedPayment, setSelectedPayment] = useState(null);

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
            <option value="cancelled">Cancelled only</option>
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
                <th className="px-5 py-4 font-bold text-right">Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan="8" className="px-5 py-8 text-center text-stone-500">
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
                    <td className="px-5 py-4 text-right">
                      <Button variant="secondary" onClick={() => setSelectedPayment(p)}>
                        <Eye size={14} /> Details
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {selectedPayment && (
        <PaymentDetailModal payment={selectedPayment} onClose={() => setSelectedPayment(null)} />
      )}
    </AdminLayout>
  );
}
