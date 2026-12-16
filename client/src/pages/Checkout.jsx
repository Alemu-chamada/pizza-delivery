import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CreditCard, MapPin, Phone, ReceiptText, ShieldCheck } from 'lucide-react';
import { Badge, Button, Card, Input } from '../components/common/UI';
import { PizzaDetails } from '../components/builder/PizzaDetails';
import { useAuth } from '../context/AuthContext';

const DRAFT_STORAGE_KEY = 'manna_crust_checkout_draft';

function readCheckoutDraft() {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function Checkout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const isTestGateway = import.meta.env.VITE_PAYMENT_MODE === 'test';
  const savedDraft = readCheckoutDraft();

  const selections = location.state?.selections || savedDraft?.selections;
  const options = location.state?.options || savedDraft?.options || { base: [], sauce: [], cheese: [], vegetables: [] };

  const [quantity, setQuantity] = useState(location.state?.quantity || savedDraft?.quantity || 1);
  const [delivery, setDelivery] = useState(
    location.state?.deliveryDetails || savedDraft?.deliveryDetails || { address: '', phone: '', notes: '' },
  );
  const [errors, setErrors] = useState({});

  if (!selections || !selections.base || !selections.sauce || !selections.cheese) {
    return (
      <main className="grid min-h-[70vh] place-items-center bg-cream px-5 py-16 text-center">
        <Card className="max-w-md p-8">
          <ReceiptText className="mx-auto text-stone-400" size={44} />
          <h2 className="mt-5 font-display text-2xl font-bold">No pizza selected</h2>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            Please choose your base, sauce, cheese, and vegetables first.
          </p>
          <Link to="/build">
            <Button className="mt-6">Open Pizza Builder</Button>
          </Link>
        </Card>
      </main>
    );
  }

  const selectedPrimary = ["base", "sauce", "cheese"].map((k) =>
    (options[k] || []).find((item) => item.id === selections[k])
  ).filter(Boolean);

  const selectedVegetables = (options.vegetables || []).filter((item) =>
    (selections.vegetables || []).includes(item.id)
  );

  const unitPrice = [...selectedPrimary, ...selectedVegetables].reduce(
    (sum, item) => sum + (Number(item.price) || 0),
    0
  );
  const total = unitPrice * quantity;

  const handleProceedToPayment = () => {
    const nextErrors = {};
    if (!delivery.address.trim() || delivery.address.trim().length < 5) {
      nextErrors.address = 'Please enter a complete delivery street address.';
    }
    if (!delivery.phone.trim() || delivery.phone.trim().length < 7) {
      nextErrors.phone = 'Please enter a valid contact phone number.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const cleanDelivery = {
      address: delivery.address.trim(),
      phone: delivery.phone.trim(),
      notes: delivery.notes.trim(),
    };

    try {
      sessionStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          selections,
          options,
          quantity,
          deliveryDetails: cleanDelivery,
        }),
      );
    } catch {
      // ignore storage errors
    }

    if (!isAuthenticated) {
      navigate('/login', {
        state: {
          returnTo: '/checkout',
          selections,
          options,
          quantity,
          deliveryDetails: cleanDelivery,
        },
      });
      return;
    }

    navigate('/payment?state=creating', {
      state: {
        selections,
        total,
        options,
        quantity,
        deliveryDetails: cleanDelivery,
      },
    });
  };

  return (
    <main className="min-h-screen bg-cream">
      <section className="border-b border-stone-200 bg-white">
        <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8">
          <Badge>
            <ReceiptText size={13} /> Order summary
          </Badge>
          <h1 className="mt-4 font-display text-4xl font-bold sm:text-5xl">One last look.</h1>
          <p className="mt-3 text-stone-600">Review your pizza and delivery details before moving to secure payment.</p>
        </div>
      </section>

      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 sm:px-8 lg:grid-cols-[1fr_23rem] lg:py-14">
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="relative h-52 sm:h-64">
              <img
                src="/images/promo-pizza.jpg"
                alt="Your custom Manna Crust pizza ready for checkout"
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
              <span className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
              <h2 className="absolute bottom-5 left-6 font-display text-2xl font-bold text-white">
                Your custom pizza
              </h2>
            </div>
            <div className="p-6 sm:p-8">
              <PizzaDetails options={options} selections={selections} />
              <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-stone-100 pt-5">
                <Link
                  to="/build"
                  state={{ selections, options }}
                  className="inline-flex items-center gap-2 text-sm font-bold text-tomato"
                >
                  <ArrowLeft size={16} /> Edit pizza
                </Link>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-semibold text-stone-600">Quantity</span>
                  <div className="inline-flex items-center rounded-full border border-stone-200 bg-stone-50 p-1">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      className="grid h-8 w-8 place-items-center rounded-full font-bold hover:bg-white"
                      aria-label="Decrease quantity"
                    >
                      −
                    </button>
                    <span className="w-8 text-center text-sm font-bold">{quantity}</span>
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.min(10, q + 1))}
                      className="grid h-8 w-8 place-items-center rounded-full font-bold hover:bg-white"
                      aria-label="Increase quantity"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </Card>

          <Card className="p-6 sm:p-8">
            <h2 className="font-display text-2xl font-bold">Delivery details</h2>
            <p className="mt-1 text-sm text-stone-500">Where should we deliver your hot pizza?</p>
            <div className="mt-6 space-y-4">
              <Input
                label="Delivery address"
                icon={MapPin}
                placeholder="Bole Sub-city, Street 12, Building B, Apt 4"
                value={delivery.address}
                onChange={(e) => setDelivery({ ...delivery, address: e.target.value })}
                error={errors.address}
              />
              <Input
                label="Contact phone number"
                icon={Phone}
                placeholder="+251 911 234 567"
                value={delivery.phone}
                onChange={(e) => setDelivery({ ...delivery, phone: e.target.value })}
                error={errors.phone}
              />
              <Input
                label="Delivery notes (optional)"
                placeholder="Gate code, landmark, or call on arrival"
                value={delivery.notes}
                onChange={(e) => setDelivery({ ...delivery, notes: e.target.value })}
              />
            </div>
          </Card>
        </div>

        <aside>
          <Card className="p-6 lg:sticky lg:top-28">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-red-50 text-tomato">
                <CreditCard size={21} />
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-stone-400">Payment summary</p>
                <h2 className="font-display text-xl font-bold">Amount due</h2>
              </div>
            </div>

            <div className="mt-6 space-y-3 border-y border-stone-200 py-5 text-sm">
              <div className="flex justify-between text-stone-600">
                <span>Unit price</span>
                <span>{unitPrice.toFixed(2)} ETB</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Quantity</span>
                <span>×{quantity}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Delivery</span>
                <span className="font-bold text-green-700">Free</span>
              </div>
            </div>

            <div className="flex items-center justify-between py-6">
              <span className="font-bold">Total</span>
              <span className="font-display text-3xl font-bold text-tomato">
                {total.toFixed(2)} ETB
              </span>
            </div>

            <Button className="w-full" onClick={handleProceedToPayment}>
              Proceed to payment <ArrowRight size={17} />
            </Button>

            <div className="mt-4 flex items-start gap-2 text-xs leading-5 text-stone-500">
              <ShieldCheck size={16} className="mt-0.5 shrink-0 text-green-700" />
              <span>
                {isTestGateway
                  ? 'Payment is securely handled by Chapa (Test Mode). No card details are stored here.'
                  : 'Payment is securely handled by Chapa. No card details are stored here.'}
              </span>
            </div>
            <p className="mt-4 text-xs leading-5 text-stone-500">
              Authoritative pricing and inventory availability will be verified by the backend.
            </p>
          </Card>
        </aside>
      </div>
    </main>
  );
}
