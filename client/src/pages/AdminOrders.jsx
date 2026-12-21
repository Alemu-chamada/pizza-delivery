import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, Eye, X } from 'lucide-react';
import { AdminLayout } from '../components/layout/AdminLayout';
import { Card, Input, Button, StatusBadge, Toast, Loader } from '../components/common/UI';
import { formatPaymentStatus, getPaymentTone, getOrderStatusTone, isPaidStatus } from '../utils/formatters';
import * as adminApi from '../api/admin.api';

function OrderDetailModal({ order, onClose }) {
  if (!order) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-5 backdrop-blur-sm">
      <Card className="w-full max-w-lg p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
              Order #{order.id}
            </span>
            <h2 className="mt-1 font-display text-2xl font-bold">{order.customer}</h2>
            <p className="text-xs text-stone-500">{order.customerEmail} · {order.date}</p>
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
          <div className="rounded-2xl bg-stone-50 p-4">
            <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
              Pizza configuration
            </span>
            <p className="mt-1 font-semibold text-ink">{order.config}</p>
          </div>

          <div className="rounded-2xl bg-stone-50 p-4">
            <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
              Delivery information
            </span>
            <p className="mt-1 text-stone-700">
              <b>Address:</b> {order.deliveryDetails?.address || 'Not provided'}
            </p>
            <p className="mt-1 text-stone-700">
              <b>Phone:</b> {order.deliveryDetails?.phone || 'Not provided'}
            </p>
            {order.deliveryDetails?.notes && (
              <p className="mt-1 text-stone-700">
                <b>Notes:</b> {order.deliveryDetails.notes}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-2xl bg-stone-50 p-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">Total</span>
              <p className="mt-1 font-display text-xl font-bold text-tomato">
                {Number(order.total).toFixed(2)} ETB
              </p>
            </div>
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-stone-400">Status</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <StatusBadge tone={getPaymentTone(order.paymentStatus)}>
                  {formatPaymentStatus(order.paymentStatus)}
                </StatusBadge>
                <StatusBadge tone={getOrderStatusTone(order.orderStatus)}>
                  {order.orderStatus}
                </StatusBadge>
              </div>
            </div>
            {order.txRef && (
              <div className="col-span-2 border-t border-stone-200 pt-2 text-xs">
                <span className="text-stone-400">Transaction Ref:</span>{' '}
                <b className="font-mono">{order.txRef}</b>
                {order.paymentReference && (
                  <>
                    {' · '}
                    <span className="text-stone-400">Chapa Ref:</span>{' '}
                    <b className="font-mono">{order.paymentReference}</b>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-stone-50 p-4 text-xs">
            <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
              Order history & timeline
            </span>
            <div className="mt-2 space-y-1.5 text-stone-600">
              <p><b>Placed:</b> {order.date}</p>
              {order.paidAt && (
                <p><b>Payment verified:</b> {new Date(order.paidAt).toLocaleString()}</p>
              )}
              {order.updatedAt && (
                <p><b>Last status update:</b> {new Date(order.updatedAt).toLocaleString()}</p>
              )}
              <p><b>Current stage:</b> {order.orderStatus}</p>
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <Button variant="secondary" onClick={onClose}>Close</Button>
        </div>
      </Card>
    </div>
  );
}

export function AdminOrders() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view');

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [confirming, setConfirming] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [updating, setUpdating] = useState(false);
  const [toast, setToast] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('All');
  const [paymentStatus, setPaymentStatus] = useState('paid');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const statuses = ['Order Received', 'In Kitchen', 'Sent to Delivery'];

  const fetchOrders = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAllOrders({
        status,
        paymentStatus: paymentStatus === 'All' ? undefined : paymentStatus,
        search,
        dateFrom,
        dateTo,
      });
      const rawOrders = res?.data?.orders || (Array.isArray(res?.data) ? res.data : []);
      if (res?.success && rawOrders) {
        const formatted = rawOrders.map((order) => {
          const items = order.items || {};
          const configParts = [
            items.base?.name,
            items.sauce?.name,
            items.cheese?.name,
            ...(items.vegetables?.map((v) => v.name) || []),
          ].filter(Boolean);

          const step =
            order.orderStatus === 'Sent to Delivery'
              ? 2
              : order.orderStatus === 'In Kitchen'
              ? 1
              : 0;

          return {
            id: order._id,
            customer: order.customer?.name || order.customer?.email || 'Customer',
            customerEmail: order.customer?.email || '',
            rawDate: order.createdAt,
            date: new Date(order.createdAt).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }),
            config: `${(order.quantity || 1) > 1 ? `${order.quantity}× ` : ''}${configParts.join(' · ') || 'Custom pizza'}`,
            deliveryDetails: order.deliveryDetails || null,
            total: order.totalPrice,
            paymentStatus: order.paymentStatus,
            orderStatus: order.orderStatus,
            txRef: order.txRef || null,
            paymentReference: order.paymentReference || null,
            paidAt: order.paidAt || null,
            updatedAt: order.updatedAt || null,
            step,
          };
        });
        setOrders(formatted);
      } else {
        setError('Failed to load orders.');
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Error fetching admin orders');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (view) return;
    const timer = setTimeout(() => {
      fetchOrders();
    }, search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [view, status, paymentStatus, dateFrom, dateTo, search]);

  if (view === 'loading' || (loading && !view)) {
    return (
      <AdminLayout
        title="Orders"
        subtitle="Manage confirmed paid customer orders across the kitchen workflow."
      >
        <div className="grid min-h-[45vh] place-items-center text-center">
          <div>
            <Loader />
            <h2 className="mt-5 font-display text-2xl font-bold">Loading orders</h2>
            <p className="mt-2 text-sm text-stone-500">Retrieving confirmed order queue…</p>
          </div>
        </div>
      </AdminLayout>
    );
  }

  if (view === 'error' || error) {
    return (
      <AdminLayout
        title="Orders"
        subtitle="Manage confirmed paid customer orders across the kitchen workflow."
      >
        <div className="grid min-h-[45vh] place-items-center text-center">
          <Card className="max-w-md p-8">
            <AlertCircle className="mx-auto text-red-600" size={44} />
            <h2 className="mt-5 font-display text-2xl font-bold">Couldn’t load orders</h2>
            <p className="mt-2 text-sm leading-6 text-stone-500">
              {error || 'The request was interrupted. Try loading this view again.'}
            </p>
            <Button className="mt-6" onClick={() => (view ? setParams({}) : fetchOrders())}>
              Retry
            </Button>
          </Card>
        </div>
      </AdminLayout>
    );
  }

  const advance = async () => {
    if (!confirming || confirming.step >= 2) return;
    const nextStatus = statuses[confirming.step + 1];
    setUpdating(true);
    try {
      const res = await adminApi.updateOrderStatus(confirming.id, nextStatus);
      if (res?.success) {
        setOrders((prev) =>
          prev.map((order) =>
            order.id === confirming.id
              ? { ...order, step: confirming.step + 1, orderStatus: nextStatus }
              : order
          )
        );
        setConfirming(null);
        setToast(`Order #${confirming.id} updated to ${nextStatus}.`);
      } else {
        setToast('Failed to update order status.');
      }
    } catch (err) {
      setToast(err?.response?.data?.message || 'Error updating order status.');
    } finally {
      setUpdating(false);
    }
  };

  const filteredOrders = orders.filter(
    (order) =>
      `${order.customer} ${order.customerEmail} ${order.id} ${order.txRef || ''}`
        .toLowerCase()
        .includes(search.toLowerCase())
  );

  return (
    <AdminLayout
      title="Orders"
      subtitle="Manage confirmed customer orders and advance them through kitchen stages."
    >
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_auto_auto]">
        <Input
          label="Search orders"
          placeholder="Order ID, customer, email, or txRef"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <label className="block space-y-2 text-sm font-semibold">
          Order status
          <select
            aria-label="Filter orders by status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="block h-12 w-full rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold outline-none focus:border-tomato"
          >
            <option>All</option>
            {statuses.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label className="block space-y-2 text-sm font-semibold">
          Payment status
          <select
            aria-label="Filter orders by payment status"
            value={paymentStatus}
            onChange={(event) => setPaymentStatus(event.target.value)}
            className="block h-12 w-full rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold outline-none focus:border-tomato"
          >
            <option value="paid">Paid (Confirmed)</option>
            <option value="All">All confirmed</option>
          </select>
        </label>
        <Input
          label="From date"
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
        />
        <Input
          label="To date"
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
        />
      </div>

      <div className="space-y-4">
        {filteredOrders.length === 0 ? (
          <Card className="p-8 text-center text-stone-500">
            No confirmed orders found matching your filter criteria.
          </Card>
        ) : (
          filteredOrders.map((order) => (
            <Card key={order.id} className="p-5 sm:p-6">
              <div className="grid gap-5 xl:grid-cols-[1fr_1.6fr_auto] xl:items-center">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                    #{order.id}
                  </span>
                  <h3 className="mt-1 font-display text-xl font-bold">{order.customer}</h3>
                  <p className="mt-1 text-xs text-stone-500">{order.date}</p>
                </div>
                <div>
                  <p className="text-sm leading-6 text-stone-600">{order.config}</p>
                  {order.deliveryDetails?.address && (
                    <p className="mt-1 text-xs text-stone-500">
                      Deliver to: {order.deliveryDetails.address}
                      {order.deliveryDetails.phone ? ` · ${order.deliveryDetails.phone}` : ''}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="mr-2 font-bold">{Number(order.total).toFixed(2)} ETB</span>
                    <StatusBadge tone={getPaymentTone(order.paymentStatus)}>
                      {formatPaymentStatus(order.paymentStatus)}
                    </StatusBadge>
                    <StatusBadge tone={getOrderStatusTone(order.orderStatus)}>
                      {order.orderStatus}
                    </StatusBadge>
                    {order.txRef && (
                      <span className="font-mono text-[11px] text-stone-400">{order.txRef}</span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => setSelectedOrder(order)}>
                    <Eye size={15} /> Details
                  </Button>
                  <Button
                    disabled={order.step >= 2 || !isPaidStatus(order.paymentStatus)}
                    onClick={() => setConfirming(order)}
                  >
                    {order.step >= 2
                      ? 'Final stage'
                      : !isPaidStatus(order.paymentStatus)
                      ? 'Awaiting payment'
                      : 'Advance status'}
                    {order.step < 2 && isPaidStatus(order.paymentStatus) && <ArrowRight size={15} />}
                  </Button>
                </div>
              </div>
            </Card>
          ))
        )}
      </div>

      {selectedOrder && (
        <OrderDetailModal order={selectedOrder} onClose={() => setSelectedOrder(null)} />
      )}

      {confirming && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-5 backdrop-blur-sm">
          <Card className="w-full max-w-md p-7 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-100 text-amber-700">
              <AlertCircle />
            </span>
            <h2 className="mt-5 font-display text-2xl font-bold">Confirm status update</h2>
            <p className="mt-3 text-sm leading-6 text-stone-600">
              Move order <b>#{confirming.id}</b> from <b>{confirming.orderStatus}</b> to{' '}
              <b>{statuses[confirming.step + 1]}</b>?
            </p>
            <div className="mt-7 flex justify-center gap-3">
              <Button variant="secondary" onClick={() => setConfirming(null)} disabled={updating}>
                Cancel
              </Button>
              <Button loading={updating} onClick={advance}>
                Confirm update
              </Button>
            </div>
          </Card>
        </div>
      )}
      <Toast message={toast} onClose={() => setToast('')} />
    </AdminLayout>
  );
}
