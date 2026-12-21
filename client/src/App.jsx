import React, { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { Toast, Loader } from './components/common/UI';
import { ErrorBoundary } from './components/common/ErrorBoundary';

// Pages
import { Home } from './pages/Home';
import { Dashboard } from './pages/Dashboard';
import { Account } from './pages/Account';
import { Register } from './pages/Register';
import { Login } from './pages/Login';
import { VerifyEmail } from './pages/VerifyEmail';
import { ForgotPassword } from './pages/ForgotPassword';
import { ResetPassword } from './pages/ResetPassword';
import { AccessState } from './pages/AccessState';
import { PizzaBuilder } from './pages/PizzaBuilder';
import { Checkout } from './pages/Checkout';
import { Payment } from './pages/Payment';
import { MyOrders } from './pages/MyOrders';
import { OrderTracking } from './pages/OrderTracking';
import { AdminOverview } from './pages/AdminOverview';
import { AdminInventory } from './pages/AdminInventory';
import { AdminOrders } from './pages/AdminOrders';
import { AdminMenu } from './pages/AdminMenu';
import { AdminCustomers } from './pages/AdminCustomers';
import { AdminPayments } from './pages/AdminPayments';
import { AdminNotifications } from './pages/AdminNotifications';
import { AdminSettings } from './pages/AdminSettings';
import { NotFound } from './pages/NotFound';

// Re-exports for component consumers and figma make kit compatibility
export {
  Logo,
  Button,
  Input,
  PasswordInput,
  Card,
  Badge,
  Alert,
  Loader,
  Skeleton,
  Toast,
  ConfirmDialog,
  StatusBadge,
} from './components/common/UI';
export { PizzaOptionCard } from './components/builder/PizzaOptionCard';
export { OrderStatusProgress } from './components/orders/OrderStatusProgress';
export { OrderCard } from './components/orders/OrderCard';

function RequireAuth({ children }) {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <main className="grid min-h-[60vh] place-items-center bg-cream">
        <Loader />
      </main>
    );
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ returnTo: `${location.pathname}${location.search}` }}
      />
    );
  }

  return children;
}

function GuestOnly({ children }) {
  const { isAuthenticated, isAdmin, loading } = useAuth();

  if (loading) {
    return (
      <main className="grid min-h-[60vh] place-items-center bg-cream">
        <Loader />
      </main>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={isAdmin ? "/admin" : "/dashboard"} replace />;
  }

  return children;
}

function AdminAccess({ children }) {
  const { isAuthenticated, isAdmin, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <main className="grid min-h-[60vh] place-items-center bg-cream">
        <Loader />
      </main>
    );
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ returnTo: `${location.pathname}${location.search}` }}
      />
    );
  }

  if (!isAdmin) {
    return <AccessState type="forbidden" />;
  }

  return children;
}

function AppRoutes() {
  const [toast, setToast] = useState("");
  const location = useLocation();
  const { logout } = useAuth();

  useEffect(() => {
    window.scrollTo(0, 0);
    const section = location.pathname.split("/").filter(Boolean)[0] || "home";
    const labels = {
      home: "Home",
      account: "Account",
      admin: "Admin",
      build: "Pizza Builder",
      checkout: "Checkout",
      dashboard: "Dashboard",
      orders: "Orders",
      payment: "Payment",
      login: "Login",
      register: "Register",
    };
    document.title = `${labels[section] || "Manna Crust"} · Manna Crust`;
  }, [location.pathname]);

  const handleLogout = async () => {
    await logout();
    setToast("You’ve been logged out.");
  };

  return (
    <div className="min-h-screen bg-cream text-ink">
      <Navbar onLogout={handleLogout} />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route
          path="/dashboard"
          element={
            <RequireAuth>
              <Dashboard />
            </RequireAuth>
          }
        />
        <Route
          path="/account"
          element={
            <RequireAuth>
              <Account />
            </RequireAuth>
          }
        />
        <Route
          path="/register"
          element={
            <GuestOnly>
              <Register />
            </GuestOnly>
          }
        />
        <Route
          path="/login"
          element={
            <GuestOnly>
              <Login />
            </GuestOnly>
          }
        />
        <Route path="/admin/login" element={<Navigate to="/login" replace />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/login-required" element={<AccessState type="login" />} />
        <Route path="/forbidden" element={<AccessState type="forbidden" />} />
        <Route path="/session-expired" element={<AccessState type="expired" />} />
        <Route path="/build" element={<PizzaBuilder />} />
        <Route
          path="/checkout"
          element={
            <RequireAuth>
              <Checkout />
            </RequireAuth>
          }
        />
        <Route
          path="/payment"
          element={
            <RequireAuth>
              <Payment />
            </RequireAuth>
          }
        />
        <Route
          path="/orders"
          element={
            <RequireAuth>
              <MyOrders />
            </RequireAuth>
          }
        />
        <Route
          path="/orders/:id"
          element={
            <RequireAuth>
              <OrderTracking />
            </RequireAuth>
          }
        />
        <Route
          path="/admin"
          element={
            <AdminAccess>
              <AdminOverview />
            </AdminAccess>
          }
        />
        <Route
          path="/admin/inventory"
          element={
            <AdminAccess>
              <AdminInventory />
            </AdminAccess>
          }
        />
        <Route
          path="/admin/orders"
          element={
            <AdminAccess>
              <AdminOrders />
            </AdminAccess>
          }
        />
        <Route
          path="/admin/menu"
          element={
            <AdminAccess>
              <AdminMenu />
            </AdminAccess>
          }
        />
        <Route
          path="/admin/customers"
          element={
            <AdminAccess>
              <AdminCustomers />
            </AdminAccess>
          }
        />
        <Route
          path="/admin/payments"
          element={
            <AdminAccess>
              <AdminPayments />
            </AdminAccess>
          }
        />
        <Route
          path="/admin/notifications"
          element={
            <AdminAccess>
              <AdminNotifications />
            </AdminAccess>
          }
        />
        <Route
          path="/admin/settings"
          element={
            <AdminAccess>
              <AdminSettings />
            </AdminAccess>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Footer />
      <Toast message={toast} onClose={() => setToast("")} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </ErrorBoundary>
  );
}
