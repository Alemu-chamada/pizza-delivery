import React, { useEffect, useState, useRef } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { Card, Badge, Button, Loader, StatusBadge } from '../components/common/UI';
import { useAuth } from '../context/AuthContext';
import * as ordersApi from '../api/orders.api';

const isTestGateway = import.meta.env.VITE_PAYMENT_MODE === 'test';
const DRAFT_STORAGE_KEY = 'manna_crust_checkout_draft';

const paymentStates = {
  creating: ['Creating checkout', 'Connecting to Chapa secure payment gateway.'],
  redirecting: ['Complete payment on Chapa', 'Finish your payment on the Chapa hosted checkout page.'],
  verifying: ['Verifying payment', 'Confirming your transaction directly with Chapa.'],
  pending: ['Payment pending', 'Chapa reports your payment is still pending.'],
  verification_error: [
    'Checking payment confirmation',
    'We are still confirming your payment with Chapa. Do not worry — no duplicate order will be created.',
  ],
};

function sanitizeRef(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.split('?')[0].split('&')[0].trim();
}

function readDraft() {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveDraft(patch) {
  try {
    const current = readDraft() || {};
    sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    // ignore storage quota errors
  }
}

export function Payment() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated, loading: authLoading } = useAuth();

  const savedDraft = readDraft();
  const selections = location.state?.selections || savedDraft?.selections;
  const options = location.state?.options || savedDraft?.options;
  const quantity = location.state?.quantity || savedDraft?.quantity || 1;
  const deliveryDetails = location.state?.deliveryDetails || savedDraft?.deliveryDetails || {};
  const initialTotal = location.state?.total || savedDraft?.total || 0;

  const rawTxRef = (
    params.get('tx_ref')
    || params.get('trx_ref')
    || params.get('txRef')
    || params.get('merchant_reference')
    || params.get('payment_reference')
  );
  const txRefParam = sanitizeRef(rawTxRef);
  const statusParam = (params.get('status') || '').toLowerCase();

  const [activeTxRef, setActiveTxRef] = useState(
    txRefParam || sessionStorage.getItem('last_chapa_tx_ref') || ''
  );
  const [activeOrderId, setActiveOrderId] = useState(
    location.state?.orderId || sessionStorage.getItem('last_chapa_order_id') || ''
  );
  const [paymentState, setPaymentState] = useState(
    txRefParam ? 'verifying' : (params.get('state') || 'creating')
  );
  const [orderData, setOrderData] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [total, setTotal] = useState(initialTotal);
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [retrying, setRetrying] = useState(false);

  const initAttempted = useRef(false);
  const verifyAttempted = useRef(false);

  const handleVerifiedSuccess = (data) => {
    sessionStorage.removeItem('last_chapa_tx_ref');
    sessionStorage.removeItem('last_chapa_order_id');
    sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    setOrderData({
      id: data.orderId,
      total: data.total,
      paymentReference: data.paymentReference || null,
    });
    setTotal(data.total);
    setErrorMessage('');
    setPaymentState('success');
  };

  const verifyWithBackend = async (customRef) => {
    const ref = sanitizeRef(customRef || txRefParam || activeTxRef);
    if (!ref && !activeOrderId) {
      setErrorMessage('No transaction reference available to verify.');
      setPaymentState('failed');
      return;
    }

    setPaymentState('verifying');
    setErrorMessage('');
    try {
      const verifyRes = await ordersApi.verifyPayment({
        txRef: ref || undefined,
        orderId: activeOrderId || undefined,
      });

      if (verifyRes?.success && verifyRes?.data?.pending) {
        if (verifyRes.data.orderId) {
          setActiveOrderId(verifyRes.data.orderId);
          sessionStorage.setItem('last_chapa_order_id', verifyRes.data.orderId);
        }
        if (statusParam === 'cancelled') {
          setPaymentState('cancelled');
          setErrorMessage('Payment was cancelled. Your order has not been placed.');
        } else {
          setPaymentState('pending');
          setErrorMessage(
            verifyRes.message || 'Your payment is still pending with Chapa. No order has been placed yet.'
          );
        }
        return;
      }

      if (verifyRes?.success && verifyRes?.data?.isConfirmed) {
        handleVerifiedSuccess(verifyRes.data);
        return;
      }

      if (verifyRes?.success && verifyRes?.data?.paymentStatus === 'paid') {
        handleVerifiedSuccess(verifyRes.data);
        return;
      }

      setErrorMessage(
        verifyRes?.message || 'Payment was unsuccessful. Your order has not been placed.'
      );
      setPaymentState('failed');
    } catch (err) {
      const status = err?.response?.status;
      const errData = err?.response?.data?.data || {};
      const msg = err?.response?.data?.message || err?.message || '';

      if (errData.code === 'VERIFICATION_ERROR' || status >= 500) {
        setPaymentState('verification_error');
        setErrorMessage(
          msg || 'Payment confirmation is currently being checked with Chapa. Please check again in a moment.'
        );
        return;
      }

      if (errData.code === 'PAYMENT_CANCELLED' || statusParam === 'cancelled') {
        setPaymentState('cancelled');
        setErrorMessage('Payment was cancelled. Your order has not been placed.');
        return;
      }

      if (msg.toLowerCase().includes('pending')) {
        setPaymentState('pending');
        setErrorMessage('Payment is still pending on Chapa. Complete payment or check status again.');
        return;
      }

      setErrorMessage(
        msg || 'Payment was unsuccessful. Your order has not been placed.'
      );
      setPaymentState('failed');
    }
  };

  const handleRetryPayment = async () => {
    setRetrying(true);
    setErrorMessage('');
    try {
      let res;
      if (activeOrderId || activeTxRef) {
        res = await ordersApi.retryPayment({
          orderId: activeOrderId || undefined,
          txRef: activeTxRef || undefined,
        });
      } else if (selections?.base && selections?.sauce && selections?.cheese) {
        res = await ordersApi.createOrder({
          base: selections.base,
          sauce: selections.sauce,
          cheese: selections.cheese,
          vegetables: selections.vegetables || [],
          quantity,
          deliveryDetails,
        });
      } else {
        navigate('/checkout', { state: { selections, options, quantity, deliveryDetails } });
        return;
      }

      if (!res?.success || !res?.data?.checkoutUrl) {
        throw new Error(res?.message || 'Could not start a new payment attempt.');
      }

      const { amount, checkoutUrl: chapaUrl, orderId, txRef } = res.data;
      setTotal(amount || total);
      setCheckoutUrl(chapaUrl);
      if (orderId) {
        setActiveOrderId(orderId);
        sessionStorage.setItem('last_chapa_order_id', orderId);
      }
      if (txRef) {
        setActiveTxRef(txRef);
        sessionStorage.setItem('last_chapa_tx_ref', txRef);
      }
      saveDraft({ selections, options, quantity, deliveryDetails, total: amount || total });

      setPaymentState('redirecting');
      window.location.href = chapaUrl;
    } catch (err) {
      setErrorMessage(
        err?.response?.data?.message || err?.message || 'Could not start a new Chapa payment attempt.'
      );
      setPaymentState('failed');
    } finally {
      setRetrying(false);
    }
  };

  // 1. Handle return from Chapa with transaction reference
  useEffect(() => {
    if (authLoading) return;
    if (!txRefParam) return;
    if (!isAuthenticated) {
      navigate('/login', { state: { returnTo: `/payment?tx_ref=${encodeURIComponent(txRefParam)}` } });
      return;
    }
    if (verifyAttempted.current) return;
    verifyAttempted.current = true;

    verifyWithBackend(txRefParam);
  }, [txRefParam, statusParam, isAuthenticated, authLoading]);

  // 2. Handle initial checkout creation
  useEffect(() => {
    if (authLoading || txRefParam) return;

    const queryState = params.get('state');
    if (queryState && queryState !== 'creating') {
      setPaymentState(queryState);
      return;
    }

    if (!selections) {
      if (paymentState !== 'success' && paymentState !== 'failed' && paymentState !== 'cancelled') {
        setErrorMessage('No active checkout session. Please build your pizza first.');
        setPaymentState('failed');
      }
      return;
    }

    if (!isAuthenticated) {
      navigate('/login', { state: { returnTo: '/checkout', selections, options, quantity, deliveryDetails } });
      return;
    }

    if (initAttempted.current) return;
    initAttempted.current = true;

    async function launchChapaCheckout() {
      try {
        setPaymentState('creating');
        saveDraft({ selections, options, quantity, deliveryDetails, total: initialTotal });

        const res = await ordersApi.createOrder({
          base: selections.base,
          sauce: selections.sauce,
          cheese: selections.cheese,
          vegetables: selections.vegetables || [],
          quantity,
          deliveryDetails,
        });

        if (!res?.success || !res?.data) {
          throw new Error(res?.message || 'Failed to initialize order with Chapa');
        }

        const { amount, checkoutUrl: chapaUrl, orderId, txRef } = res.data;
        setTotal(amount || initialTotal);
        setCheckoutUrl(chapaUrl);
        if (orderId) {
          setActiveOrderId(orderId);
          sessionStorage.setItem('last_chapa_order_id', orderId);
        }
        if (txRef) {
          setActiveTxRef(txRef);
          sessionStorage.setItem('last_chapa_tx_ref', txRef);
        }

        if (chapaUrl) {
          setPaymentState('redirecting');
          const popup = window.open(chapaUrl, '_blank');
          if (!popup || popup.closed || typeof popup.closed === 'undefined') {
            window.location.href = chapaUrl;
          }
        } else {
          throw new Error('No checkout URL returned by Chapa.');
        }
      } catch (err) {
        setErrorMessage(
          err?.response?.data?.message
          || err?.message
          || 'Could not initialize Chapa checkout. Your order has not been placed.'
        );
        setPaymentState('failed');
      }
    }

    launchChapaCheckout();
  }, [selections, isAuthenticated, authLoading, params, txRefParam, navigate, initialTotal]);

  // 3. Poll payment status while user completes payment in Chapa window
  useEffect(() => {
    if (paymentState !== 'redirecting' || !activeTxRef) return;

    const interval = setInterval(async () => {
      try {
        const verifyRes = await ordersApi.verifyPayment({ txRef: activeTxRef });
        if (verifyRes?.success && (verifyRes?.data?.isConfirmed || verifyRes?.data?.paymentStatus === 'paid')) {
          clearInterval(interval);
          handleVerifiedSuccess(verifyRes.data);
        }
      } catch (err) {
        const code = err?.response?.data?.data?.code;
        if (code === 'PAYMENT_FAILED' || code === 'PAYMENT_CANCELLED') {
          clearInterval(interval);
          setErrorMessage(
            err?.response?.data?.message || 'Payment was unsuccessful. Your order has not been placed.'
          );
          setPaymentState(code === 'PAYMENT_CANCELLED' ? 'cancelled' : 'failed');
        }
      }
    }, 4000);

    return () => clearInterval(interval);
  }, [paymentState, activeTxRef]);

  if (paymentState === 'success') {
    return (
      <PaymentResult
        success
        total={orderData?.total || total}
        orderReference={orderData?.id}
        paymentReference={orderData?.paymentReference}
      />
    );
  }

  if (paymentState === 'failed' || paymentState === 'cancelled') {
    return (
      <PaymentResult
        success={false}
        cancelled={paymentState === 'cancelled'}
        total={total}
        errorMessage={errorMessage}
        selections={selections}
        options={options}
        quantity={quantity}
        deliveryDetails={deliveryDetails}
        retrying={retrying}
        onRetryPayment={handleRetryPayment}
      />
    );
  }

  const content = paymentStates[paymentState] || paymentStates.creating;
  const isWaitingCheck = paymentState === 'pending' || paymentState === 'verification_error';

  return (
    <main className="grid min-h-[75vh] place-items-center bg-cream px-5 py-16">
      <Card className="w-full max-w-lg p-7 text-center sm:p-10">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-red-50 text-tomato">
          {isWaitingCheck ? <Clock size={30} /> : <Loader />}
        </span>
        <div className="mt-4">
          <Badge>{isTestGateway ? 'Chapa Secure Checkout · Test Mode' : 'Chapa Secure Checkout'}</Badge>
        </div>
        <h1 className="mt-5 font-display text-3xl font-bold">{content[0]}</h1>
        <p className="mt-3 text-sm leading-6 text-stone-600">{content[1]}</p>

        {errorMessage && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
            {errorMessage}
          </p>
        )}

        {(checkoutUrl || isWaitingCheck) && (
          <div className="mt-6 flex flex-col gap-3">
            {checkoutUrl && (
              <a href={checkoutUrl} target="_blank" rel="noopener noreferrer">
                <Button className="w-full gap-2">
                  Open Chapa Checkout <ExternalLink size={16} />
                </Button>
              </a>
            )}
            <Button
              variant={checkoutUrl ? 'secondary' : 'primary'}
              className="w-full gap-2"
              onClick={() => verifyWithBackend(activeTxRef)}
            >
              <RefreshCw size={16} /> Check payment status
            </Button>
            {isWaitingCheck && (
              <Button
                variant="secondary"
                className="w-full gap-2"
                loading={retrying}
                onClick={handleRetryPayment}
              >
                <RotateCcw size={16} /> Start a fresh payment attempt
              </Button>
            )}
          </div>
        )}

        <div className="mt-7 rounded-2xl bg-stone-50 p-4 text-left text-xs leading-5 text-stone-500">
          Your order is only placed and sent to the kitchen after Manna Crust confirms payment directly with Chapa in Ethiopian Birr (ETB).
        </div>
      </Card>
    </main>
  );
}

function PaymentResult({
  success,
  cancelled,
  total,
  orderReference,
  paymentReference,
  errorMessage,
  selections,
  options,
  quantity,
  deliveryDetails,
  retrying,
  onRetryPayment,
}) {
  return (
    <main className="grid min-h-[75vh] place-items-center bg-cream px-5 py-16">
      <Card className="w-full max-w-xl overflow-hidden text-center">
        <div className={`px-7 py-9 ${success ? 'bg-green-50' : 'bg-red-50'}`}>
          <span
            className={`mx-auto grid h-20 w-20 place-items-center rounded-full bg-white shadow-sm ${
              success ? 'text-green-600' : 'text-red-600'
            }`}
          >
            {success ? <CheckCircle2 size={42} /> : <AlertCircle size={42} />}
          </span>
          <h1 className="mt-5 font-display text-3xl font-bold">
            {success
              ? 'Payment successful'
              : cancelled
              ? 'Payment cancelled'
              : 'Payment unsuccessful'}
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            {success
              ? 'Your Manna Crust pizza order has been verified with Chapa and received by the kitchen.'
              : cancelled
              ? 'Payment was cancelled. Your order has not been placed and no charge was made.'
              : errorMessage || 'Payment was unsuccessful. Your order has not been placed.'}
          </p>
        </div>

        {success ? (
          <div className="p-7 sm:p-8">
            <div className="grid grid-cols-2 gap-4 rounded-2xl bg-stone-50 p-5 text-left">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                  Order reference
                </span>
                <b className="mt-1 block truncate">#{orderReference}</b>
              </div>
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                  Total paid
                </span>
                <b className="mt-1 block">{Number(total).toFixed(2)} ETB</b>
              </div>
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                  Payment
                </span>
                <div className="mt-2">
                  <StatusBadge tone="success">Paid via Chapa</StatusBadge>
                </div>
              </div>
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                  Order status
                </span>
                <div className="mt-2">
                  <StatusBadge tone="warning">Order Received</StatusBadge>
                </div>
              </div>
              {paymentReference && (
                <div className="col-span-2 border-t border-stone-200 pt-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-stone-400">
                    Chapa reference
                  </span>
                  <b className="mt-1 block truncate text-xs">{paymentReference}</b>
                </div>
              )}
            </div>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <Link className="flex-1" to={`/orders/${orderReference}`}>
                <Button className="w-full">Track order</Button>
              </Link>
              <Link className="flex-1" to="/orders">
                <Button variant="secondary" className="w-full">
                  My orders
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          <div className="p-7 sm:p-8">
            <p className="mb-5 rounded-xl bg-stone-50 p-3.5 text-xs leading-5 text-stone-600">
              Your pizza selections and delivery details have been preserved so you can try again without starting over.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button className="flex-1" loading={retrying} onClick={onRetryPayment}>
                <RotateCcw size={16} /> Try again
              </Button>
              <Link
                className="flex-1"
                to="/checkout"
                state={{ selections, options, quantity, deliveryDetails }}
              >
                <Button variant="secondary" className="w-full">
                  Return to order summary
                </Button>
              </Link>
            </div>
          </div>
        )}
      </Card>
    </main>
  );
}
