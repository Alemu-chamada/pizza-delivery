import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Bell,
  ChefHat,
  CreditCard,
  LayoutDashboard,
  Package,
  Settings,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { Badge } from '../common/UI';

export function AdminLayout({ children, title, subtitle, alertCount = 0 }) {
  const location = useLocation();
  const tabs = [
    ['/admin', 'Overview', LayoutDashboard],
    ['/admin/orders', 'Orders', ChefHat],
    ['/admin/menu', 'Menu', UtensilsCrossed],
    ['/admin/inventory', 'Inventory', Package],
    ['/admin/customers', 'Customers', Users],
    ['/admin/payments', 'Payments', CreditCard],
    ['/admin/notifications', 'Notifications', Bell],
    ['/admin/settings', 'Settings', Settings],
  ];

  return (
    <main className="min-h-screen bg-stone-100">
      <section className="bg-ink text-white">
        <div className="mx-auto max-w-7xl px-5 pb-0 pt-8 sm:px-8 sm:pt-12">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Badge>Manna Crust · Admin Panel</Badge>
            <Link
              to="/admin/notifications"
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-stone-200 transition hover:bg-white/10"
            >
              <Bell size={14} className={alertCount > 0 ? 'text-amber-400' : 'text-stone-400'} />
              <span>{alertCount > 0 ? `${alertCount} Unread` : 'Notifications'}</span>
            </Link>
          </div>
          <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h1 className="font-display text-3xl font-bold sm:text-5xl">{title}</h1>
              <p className="mt-2.5 max-w-2xl text-sm leading-6 text-stone-400">{subtitle}</p>
            </div>
          </div>
          <nav className="mt-8 flex gap-1 overflow-x-auto pb-0" aria-label="Admin navigation">
            {tabs.map(([to, label, Icon]) => {
              const active = location.pathname === to;
              return (
                <Link
                  key={to}
                  to={to}
                  className={`inline-flex items-center gap-2 whitespace-nowrap rounded-t-xl px-4 py-3 text-sm font-bold transition ${
                    active
                      ? 'bg-stone-100 text-ink'
                      : 'text-stone-400 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon size={15} />
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10">{children}</div>
    </main>
  );
}
