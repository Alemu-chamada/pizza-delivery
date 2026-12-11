import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, Pencil, Plus, X } from 'lucide-react';
import { AdminLayout } from '../components/layout/AdminLayout';
import { Card, Input, Button, StatusBadge, Badge, Toast, Loader } from '../components/common/UI';
import * as adminApi from '../api/admin.api';

function inventoryStatus(item) {
  const stock = Number(item.stock ?? item.currentStock ?? 0);
  const threshold = Number(item.threshold ?? item.lowStockThreshold ?? 0);
  if (stock === 0) return { label: "Out of Stock", tone: "danger" };
  if (stock < threshold) return { label: "Low Stock", tone: "warning" };
  return { label: "Healthy", tone: "success" };
}

function StockUpdateModal({ item, onClose, onSave }) {
  const [quantity, setQuantity] = useState(String(item.stock));
  const [threshold, setThreshold] = useState(String(item.threshold));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    const value = Number(quantity);
    const threshValue = Number(threshold);
    if (quantity === "" || Number.isNaN(value) || value < 0) {
      setError("Enter a stock quantity of zero or greater.");
      return;
    }
    if (threshold === "" || Number.isNaN(threshValue) || threshValue < 0) {
      setError("Enter a low-stock threshold of zero or greater.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      await onSave(item.id, value, threshValue);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to update stock settings.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-5 backdrop-blur-sm">
      <Card className="w-full max-w-md p-6 sm:p-8">
        <div className="flex items-start justify-between">
          <div>
            <Badge>Update stock</Badge>
            <h2 className="mt-4 font-display text-2xl font-bold">{item.ingredient}</h2>
            <p className="mt-2 text-sm text-stone-500">
              Current quantity: <b>{item.stock} {item.unit}</b>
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
        <div className="mt-6 space-y-4">
          <Input
            label={`New quantity (${item.unit})`}
            type="number"
            min="0"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
          <Input
            label="Low-stock alert threshold"
            type="number"
            min="0"
            value={threshold}
            onChange={(event) => setThreshold(event.target.value)}
            error={error}
          />
        </div>
        <div className="mt-7 flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button loading={loading} onClick={save}>
            Save stock
          </Button>
        </div>
      </Card>
    </div>
  );
}

function CreateOptionModal({ onClose, onCreated }) {
  const [form, setForm] = useState({
    category: 'vegetable',
    name: '',
    description: '',
    basePrice: '40',
    currentStock: '50',
    lowStockThreshold: '20',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Option name is required.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await onCreated({
        category: form.category,
        name: form.name.trim(),
        description: form.description.trim(),
        basePrice: Number(form.basePrice),
        currentStock: Number(form.currentStock),
        lowStockThreshold: Number(form.lowStockThreshold),
      });
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to create option.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-5 backdrop-blur-sm">
      <Card className="w-full max-w-md p-6 sm:p-8">
        <div className="flex items-start justify-between">
          <div>
            <Badge>New menu ingredient</Badge>
            <h2 className="mt-3 font-display text-2xl font-bold">Add pizza option</h2>
          </div>
          <button
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-full bg-stone-100 hover:bg-stone-200"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit} className="mt-5 space-y-4">
          <label className="block space-y-2 text-sm font-semibold">
            Category
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="block h-12 w-full rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold outline-none focus:border-tomato"
            >
              <option value="base">Base</option>
              <option value="sauce">Sauce</option>
              <option value="cheese">Cheese</option>
              <option value="vegetable">Vegetable</option>
            </select>
          </label>
          <Input
            label="Name"
            placeholder="Truffle Mushrooms"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <Input
            label="Description"
            placeholder="Roasted wild mushrooms with herbs"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <div className="grid grid-cols-3 gap-3">
            <Input
              label="Price (ETB)"
              type="number"
              min="0"
              value={form.basePrice}
              onChange={(e) => setForm({ ...form, basePrice: e.target.value })}
            />
            <Input
              label="Initial stock"
              type="number"
              min="0"
              value={form.currentStock}
              onChange={(e) => setForm({ ...form, currentStock: e.target.value })}
            />
            <Input
              label="Threshold"
              type="number"
              min="0"
              value={form.lowStockThreshold}
              onChange={(e) => setForm({ ...form, lowStockThreshold: e.target.value })}
            />
          </div>
          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" loading={loading}>
              Create option
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export function AdminInventory() {
  const [params, setParams] = useSearchParams();
  const view = params.get("view");

  const [tab, setTab] = useState("stock");
  const [items, setItems] = useState([]);
  const [menuOptions, setMenuOptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [editing, setEditing] = useState(null);
  const [creatingOption, setCreatingOption] = useState(false);
  const [toast, setToast] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");

  const fetchInventory = async () => {
    setLoading(true);
    setError(null);
    try {
      const [invRes, optRes] = await Promise.all([
        adminApi.getInventory(),
        adminApi.getAdminOptions().catch(() => ({ success: false, data: { options: [] } })),
      ]);
      const rawList = invRes?.data?.items || invRes?.data?.inventory || (Array.isArray(invRes?.data) ? invRes.data : []);
      if (invRes?.success && rawList) {
        const formatted = rawList.map((item) => {
          const rawCat = (item.category || "General").toLowerCase();
          const capCat = rawCat.charAt(0).toUpperCase() + rawCat.slice(1);
          return {
            id: item._id,
            ingredient: item.name,
            category: capCat,
            stock: item.currentStock,
            threshold: item.lowStockThreshold,
            unit: item.unit || "units",
          };
        });
        setItems(formatted);
      } else {
        setError("Failed to load inventory items.");
      }
      if (optRes?.success && optRes?.data?.options) {
        setMenuOptions(optRes.data.options);
      }
    } catch (err) {
      setError(err?.response?.data?.message || "Error fetching inventory");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (view) return;
    fetchInventory();
  }, [view]);

  if (view === "loading" || (loading && !view)) {
    return (
      <AdminLayout
        title="Inventory"
        subtitle="Manage ingredient availability using item-specific stock thresholds."
      >
        <div className="grid min-h-[45vh] place-items-center text-center">
          <div>
            <Loader />
            <h2 className="mt-5 font-display text-2xl font-bold">Loading inventory items</h2>
            <p className="mt-2 text-sm text-stone-500">Preparing the latest stock levels…</p>
          </div>
        </div>
      </AdminLayout>
    );
  }

  if (view === "error" || error) {
    return (
      <AdminLayout
        title="Inventory"
        subtitle="Manage ingredient availability using item-specific stock thresholds."
      >
        <div className="grid min-h-[45vh] place-items-center text-center">
          <Card className="max-w-md p-8">
            <AlertCircle className="mx-auto text-red-600" size={44} />
            <h2 className="mt-5 font-display text-2xl font-bold">Couldn’t load inventory</h2>
            <p className="mt-2 text-sm leading-6 text-stone-500">
              {error || "The request was interrupted. Try loading this view again."}
            </p>
            <Button className="mt-6" onClick={() => (view ? setParams({}) : fetchInventory())}>
              Retry
            </Button>
          </Card>
        </div>
      </AdminLayout>
    );
  }

  const handleSaveStock = async (itemId, newStock, newThreshold) => {
    const res = await adminApi.updateInventoryItem(itemId, newStock, newThreshold);
    if (res?.success) {
      setItems((prev) =>
        prev.map((it) => (it.id === itemId ? { ...it, stock: newStock, threshold: newThreshold } : it))
      );
      setEditing(null);
      setToast("Stock level updated successfully.");
    }
  };

  const handleToggleAvailability = async (opt) => {
    try {
      const res = await adminApi.updateAdminOption(opt._id, { isAvailable: !opt.isAvailable });
      if (res?.success) {
        setMenuOptions((prev) =>
          prev.map((o) => (o._id === opt._id ? { ...o, isAvailable: !opt.isAvailable } : o)),
        );
        setToast(`${opt.name} marked as ${!opt.isAvailable ? 'available' : 'unavailable'}.`);
      }
    } catch (err) {
      setToast(err?.response?.data?.message || 'Failed to update menu option.');
    }
  };

  const handleCreateOption = async (payload) => {
    const res = await adminApi.createAdminOption(payload);
    if (res?.success) {
      setCreatingOption(false);
      setToast(`Added ${payload.name} to menu and inventory.`);
      fetchInventory();
    }
  };

  const filteredItems = items.filter(
    (item) =>
      (category === "All" || item.category.toLowerCase() === category.toLowerCase()) &&
      item.ingredient.toLowerCase().includes(search.toLowerCase())
  );

  const filteredOptions = menuOptions.filter(
    (opt) =>
      (category === "All" || opt.category.toLowerCase() === category.toLowerCase()) &&
      opt.name.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <AdminLayout
      title="Inventory & Menu"
      subtitle="Manage ingredient availability, alert thresholds, and pizza builder menu options."
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-stone-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab("stock")}
            className={`rounded-full px-4 py-2 text-xs font-bold transition ${
              tab === "stock" ? "bg-ink text-white" : "text-stone-600 hover:text-ink"
            }`}
          >
            Inventory Stock
          </button>
          <button
            type="button"
            onClick={() => setTab("options")}
            className={`rounded-full px-4 py-2 text-xs font-bold transition ${
              tab === "options" ? "bg-ink text-white" : "text-stone-600 hover:text-ink"
            }`}
          >
            Menu Options ({menuOptions.length})
          </button>
        </div>

        {tab === "options" && (
          <Button onClick={() => setCreatingOption(true)}>
            <Plus size={16} /> Add ingredient
          </Button>
        )}
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-[1fr_12rem]">
        <Input
          label="Search ingredients"
          placeholder="Search by name"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <label className="block space-y-2 text-sm font-semibold">
          Category
          <select
            aria-label="Filter inventory by category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="block h-12 w-full rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold outline-none focus:border-tomato"
          >
            <option>All</option>
            <option>Base</option>
            <option>Sauce</option>
            <option>Cheese</option>
            <option>Vegetable</option>
          </select>
        </label>
      </div>

      {tab === "stock" ? (
        <Card className="overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs uppercase tracking-wider text-stone-500">
                <tr>
                  {["Ingredient", "Category", "Current Stock", "Threshold", "Unit", "Status", ""].map(
                    (label) => (
                      <th key={label} className="px-5 py-4 font-bold">
                        {label}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredItems.map((item) => {
                  const status = inventoryStatus(item);
                  return (
                    <tr key={item.id} className="hover:bg-stone-50/70">
                      <td className="px-5 py-4 font-bold">{item.ingredient}</td>
                      <td className="px-5 py-4">{item.category}</td>
                      <td className="px-5 py-4 font-bold">{item.stock}</td>
                      <td className="px-5 py-4 text-stone-500">{item.threshold}</td>
                      <td className="px-5 py-4 text-stone-500">{item.unit}</td>
                      <td className="px-5 py-4">
                        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button variant="secondary" onClick={() => setEditing(item)}>
                          <Pencil size={14} /> Update
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-stone-100 md:hidden">
            {filteredItems.map((item) => {
              const status = inventoryStatus(item);
              return (
                <div key={item.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <b>{item.ingredient}</b>
                      <p className="mt-1 text-xs text-stone-500">{item.category}</p>
                    </div>
                    <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-3 rounded-xl bg-stone-50 p-3 text-xs">
                    <div>
                      <span className="text-stone-400">Stock</span>
                      <b className="mt-1 block">{item.stock}</b>
                    </div>
                    <div>
                      <span className="text-stone-400">Threshold</span>
                      <b className="mt-1 block">{item.threshold}</b>
                    </div>
                    <div>
                      <span className="text-stone-400">Unit</span>
                      <b className="mt-1 block">{item.unit}</b>
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    className="mt-4 w-full"
                    onClick={() => setEditing(item)}
                  >
                    <Pencil size={14} /> Update stock
                  </Button>
                </div>
              );
            })}
          </div>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs uppercase tracking-wider text-stone-500">
                <tr>
                  <th className="px-5 py-4 font-bold">Option</th>
                  <th className="px-5 py-4 font-bold">Category</th>
                  <th className="px-5 py-4 font-bold">Price</th>
                  <th className="px-5 py-4 font-bold">Stock</th>
                  <th className="px-5 py-4 font-bold">Status</th>
                  <th className="px-5 py-4 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredOptions.map((opt) => (
                  <tr key={opt._id} className="hover:bg-stone-50/70">
                    <td className="px-5 py-4">
                      <b>{opt.name}</b>
                      <p className="text-xs text-stone-500">{opt.description}</p>
                    </td>
                    <td className="px-5 py-4 capitalize">{opt.category}</td>
                    <td className="px-5 py-4 font-bold">{Number(opt.basePrice).toFixed(2)} ETB</td>
                    <td className="px-5 py-4">{opt.currentStock}</td>
                    <td className="px-5 py-4">
                      <StatusBadge tone={opt.isAvailable ? 'success' : 'neutral'}>
                        {opt.isAvailable ? 'Available' : 'Hidden'}
                      </StatusBadge>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Button
                        variant="secondary"
                        onClick={() => handleToggleAvailability(opt)}
                      >
                        {opt.isAvailable ? 'Disable' : 'Enable'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {editing && (
        <StockUpdateModal
          item={editing}
          onClose={() => setEditing(null)}
          onSave={handleSaveStock}
        />
      )}
      {creatingOption && (
        <CreateOptionModal
          onClose={() => setCreatingOption(false)}
          onCreated={handleCreateOption}
        />
      )}
      <Toast message={toast} onClose={() => setToast("")} />
    </AdminLayout>
  );
}
