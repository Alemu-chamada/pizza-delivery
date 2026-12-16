import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Card, Badge, StatusBadge } from '../components/common/UI';
import { OrderStatusProgress } from '../components/orders/OrderStatusProgress';
import { OrderScreenState } from '../components/orders/OrderScreenState';
import { formatPaymentStatus, getPaymentTone, getOrderStatusTone } from '../utils/formatters';
import * as ordersApi from '../api/orders.api';

export function OrderTracking() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const view = params.get("view");

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchStatus = async (isInitial = false) => {
    if (isInitial) setLoading(true);
    try {
      const res = await ordersApi.getOrderStatus(id);
      if (res?.success && res.data) {
        const data = res.data;
        const step =
          data.orderStatus === 'Sent to Delivery'
            ? 2
            : data.orderStatus === 'In Kitchen'
            ? 1
            : 0;

        const items = data.items || {};
        const configParts = [
          items.base?.name,
          items.sauce?.name,
          items.cheese?.name,
          ...(items.vegetables?.map((v) => v.name) || []),
        ].filter(Boolean);

        setOrder({
          id: data.orderId || id,
          date: new Date(data.createdAt || Date.now()).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }),
          config: configParts.join(' · ') || 'Custom handcrafted pizza',
          quantity: data.quantity || 1,
          deliveryDetails: data.deliveryDetails || null,
          total: data.totalAmount || data.totalPrice || 0,
          paymentStatus: data.paymentStatus || 'pending',
          isConfirmed: Boolean(data.isConfirmed || data.paymentStatus === 'paid'),
          txRef: data.txRef || null,
          orderStatus: data.orderStatus || 'Order Received',
          step,
        });
        setError(null);
      } else {
        if (isInitial) setError('Order not found');
      }
    } catch (err) {
      if (isInitial) {
        setError(err?.response?.data?.message || 'Error tracking order');
      }
    } finally {
      if (isInitial) setLoading(false);
    }
  };

  useEffect(() => {
    if (view) return;
    fetchStatus(true);

    // 5-second polling interval for real-time tracking
    const interval = setInterval(() => {
      fetchStatus(false);
    }, 5000);

    return () => clearInterval(interval);
  }, [id, view]);

  if (view) {
    return (
      <main className="bg-cream">
        <OrderScreenState type={view} onRetry={() => setParams({})} />
      </main>
    );
  }

  if (loading) {
    return (
      <main className="bg-cream">
        <OrderScreenState type="loading" />
      </main>
    );
  }

  if (error || !order) {
    return (
      <main className="bg-cream">
        <OrderScreenState type="error" onRetry={() => fetchStatus(true)} />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-cream">
      <section className="border-b border-stone-200 bg-white">
        <div className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
          <Link
            to="/orders"
            className="inline-flex items-center gap-2 text-sm font-bold text-stone-500 hover:text-tomato"
          >
            <ArrowLeft size={16} /> Back to orders
          </Link>
          <div className="mt-6 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div>
              <Badge>Live order status</Badge>
              <h1 className="mt-4 font-display text-4xl font-bold">Track order #{order.id}</h1>
              <p className="mt-3 text-stone-600">{order.date}</p>
            </div>
            <div className="flex gap-3">
              <div>
                <span className="text-xs font-bold text-stone-400">PAYMENT</span>
                <div className="mt-2">
                  <StatusBadge tone={getPaymentTone(order.paymentStatus)}>
                    {formatPaymentStatus(order.paymentStatus)}
                  </StatusBadge>
                </div>
              </div>
              <div>
                <span className="text-xs font-bold text-stone-400">ORDER STATUS</span>
                <div className="mt-2">
                  <StatusBadge tone={getOrderStatusTone(order.orderStatus)}>
                    {order.orderStatus}
                  </StatusBadge>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 sm:px-8 lg:grid-cols-[1fr_20rem] lg:py-14">
        <div className="space-y-6">
          {!order.isConfirmed ? (
            <Card className="border-amber-200 bg-amber-50 p-6 sm:p-8">
              <p className="text-xs font-bold uppercase tracking-widest text-amber-800">
                Payment required
              </p>
              <h2 className="mt-2 font-display text-2xl font-bold text-ink">
                This order has not been confirmed yet
              </h2>
              <p className="mt-2 text-sm leading-6 text-stone-700">
                Payment is currently <b>{formatPaymentStatus(order.paymentStatus)}</b>. Orders are only sent to the kitchen once Chapa confirms payment.
              </p>
              {order.txRef && (
                <Link
                  to={`/payment?tx_ref=${encodeURIComponent(order.txRef)}`}
                  className="mt-5 inline-flex items-center gap-2 rounded-full bg-tomato px-5 py-2.5 text-sm font-bold text-white"
                >
                  Check or retry payment
                </Link>
              )}
            </Card>
          ) : (
            <Card className="p-6 sm:p-8">
              <p className="text-xs font-bold uppercase tracking-widest text-tomato">Order journey</p>
              <div className="mt-8">
                <OrderStatusProgress currentStep={order.step} />
              </div>
            </Card>
          )}
          <Card className="p-6 sm:p-8">
            <h2 className="font-display text-2xl font-bold">Pizza summary</h2>
            <p className="mt-4 text-sm leading-7 text-stone-600">
              {order.quantity > 1 ? `${order.quantity}× ` : ''}
              {order.config}
            </p>
            {order.deliveryDetails?.address && (
              <div className="mt-5 border-t border-stone-100 pt-4 text-sm text-stone-600">
                <p>
                  <b className="text-ink">Delivery address:</b> {order.deliveryDetails.address}
                </p>
                {order.deliveryDetails.phone && (
                  <p className="mt-1">
                    <b className="text-ink">Phone:</b> {order.deliveryDetails.phone}
                  </p>
                )}
                {order.deliveryDetails.notes && (
                  <p className="mt-1">
                    <b className="text-ink">Notes:</b> {order.deliveryDetails.notes}
                  </p>
                )}
              </div>
            )}
          </Card>
        </div>

        <Card className="h-fit p-6 lg:sticky lg:top-28">
          <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
            Order total
          </span>
          <div className="mt-2 font-display text-4xl font-bold text-tomato">
            {Number(order.total).toFixed(2)} ETB
          </div>
          <div className="mt-6 border-t border-stone-200 pt-5 text-sm">
            <div className="flex justify-between">
              <span className="text-stone-500">Reference</span>
              <b className="truncate max-w-[10rem]">{order.id}</b>
            </div>
            <div className="mt-3 flex justify-between">
              <span className="text-stone-500">Payment</span>
              <b>{formatPaymentStatus(order.paymentStatus)}</b>
            </div>
          </div>
          <p className="mt-6 rounded-xl bg-stone-50 p-4 text-xs leading-5 text-stone-500">
            This page automatically updates every 5 seconds as the kitchen prepares and dispatches your order.
          </p>
        </Card>
      </div>
    </main>
  );
}
