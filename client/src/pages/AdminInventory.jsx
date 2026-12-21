import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, History, Pencil, Plus, X } from 'lucide-react';
import { AdminLayout } from '../components/layout/AdminLayout';
import { Card, Input, Button, StatusBadge, Badge, Toast, Loader } from '../components/common/UI';
import * as adminApi from '../api/admin.api';

function inventoryStatus(item) {
  const stock = Number(item.stock ?? item.currentStock ?? 0);
  const threshold = Number(item.threshold ?? item.lowStockThreshold ?? 0);
  if (stock === 0) return { label: 'Out of Stock', tone: 'danger' };
  if (stock < threshold) return { label: 'Low Stock', tone: 'warning' };
  return { label: 'Healthy', tone: 'success' };
}

function StockUpdateModal({ item, onClose, onSave }) {
  const [mode, setMode] = useState('set');
  const [quantity, setQuantity] = useState(String(item.stock));
  const [addAmount, setAddAmount] = useState('25');
  const [threshold, setThreshold] = useState(String(item.threshold));
  const [unit, setUnit] = useState(item.unit || 'units');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    const threshValue = Number(threshold);
    if (threshold === '' || Number.isNaN(threshValue) || threshValue < 0) {
      setError('Enter a low-stock threshold of zero or greater.');
      return;
    }

    const payload = {
      lowStockThreshold: threshValue,
      unit: unit.trim() || 'units',
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    };

    if (mode === 'add') {
      const addVal = Number(addAmount);
      if (addAmount === '' || Number.isNaN(addVal) || addVal <= 0) {
        setError('Enter a positive stock addition amount.');
        return;
      }
      payload.addStock = addVal;
    } else {
      const value = Number(quantity);
      if (quantity === '' || Number.isNaN(value) || value < 0) {
        setError('Enter a stock quantity of zero or greater.');
        return;
      }
      payload.currentStock = value;
    }

    setError('');
    setLoading(true);
    try {
      await onSave(item.id, payload);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to update stock settings.');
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

        <div className="mt-5 inline-flex rounded-full border border-stone-200 bg-stone-50 p-1">
          <button
            type="button"
            onClick={() => setMode('set')}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
              mode === 'set' ? 'bg-ink text-white' : 'text-stone-600'
            }`}
          >
            Set exact stock
          </button>
          <button
            type="button"
            onClick={() => setMode('add')}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
              mode === 'add' ? 'bg-ink text-white' : 'text-stone-600'
            }`}
          >
            + Record stock addition
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {mode === 'set' ? (
            <Input
              label={`New quantity (${unit || item.unit})`}
              type="number"
              min="0"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          ) : (
            <Input
              label={`Add stock to current ${item.stock} (${unit || item.unit})`}
              type="number"
              min="1"
              value={addAmount}
              onChange={(event) => setAddAmount(event.target.value)}
            />
          )}
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Low-stock threshold"
              type="number"
              min="0"
              value={threshold}
              onChange={(event) => setThreshold(event.target.value)}
            />
            <Input
              label="Unit"
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
            />
          </div>
          <Input
            label="Adjustment reason (optional)"
            placeholder="Morning supplier delivery"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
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

function AdjustmentHistoryModal({ item, onClose }) {
  const history = [...(item.adjustmentHistory || [])].reverse();
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-5 backdrop-blur-sm">
      <Card className="max-h-[85vh] w-full max-w-lg overflow-y-auto p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Badge>Adjustment history</Badge>
            <h2 className="mt-3 font-display text-2xl font-bold">{item.ingredient}</h2>
            <p className="mt-1 text-xs text-stone-500">
              Current stock: <b>{item.stock} {item.unit}</b>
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

        <div className="mt-5">
          {history.length === 0 ? (
            <p className="rounded-2xl bg-stone-50 p-5 text-center text-sm text-stone-500">
              No manual stock adjustments recorded for this ingredient yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {history.map((entry, idx) => (
                <div key={idx} className="rounded-2xl border border-stone-200 p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <b className={entry.delta >= 0 ? 'text-green-700' : 'text-red-700'}>
                      {entry.delta >= 0 ? `+${entry.delta}` : entry.delta} {item.unit}
                    </b>
                    <span className="text-stone-400">
                      {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : ''}
                    </span>
                  </div>
                  <p className="mt-1 text-stone-700">
                    {entry.previousStock} → <b>{entry.newStock}</b> {item.unit} · {entry.reason || 'Manual adjustment'}
                  </p>
                  <p className="mt-0.5 text-stone-400">By {entry.adjustedBy || 'Admin'}</p>
                </div>
              ))}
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

function CreateOptionModal({ onClose, onCreated }) {
  const [form, setForm] = useState({
    category: 'vegetable',
    name: '',
    description: '',
    basePrice: '40',
    currentStock: '50',
    lowStockThreshold: '20',
    unit: 'units',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Ingredient name is required.');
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
        unit: form.unit.trim() || 'units',
      });
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to add inventory item.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-5 backdrop-blur-sm">
      <Card className="w-full max-w-md p-6 sm:p-8">
        <div className="flex items-start justify-between">
          <div>
            <Badge>New ingredient & inventory</Badge>
            <h2 className="mt-3 font-display text-2xl font-bold">Add inventory item</h2>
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
            label="Ingredient name"
            placeholder="Roasted Garlic"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <Input
            label="Description"
            placeholder="Slow-roasted sweet garlic cloves"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Menu Price (ETB)"
              type="number"
              min="0"
              value={form.basePrice}
              onChange={(e) => setForm({ ...form, basePrice: e.target.value })}
            />
            <Input
              label="Unit"
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Initial stock"
              type="number"
              min="0"
              value={form.currentStock}
              onChange={(e) => setForm({ ...form, currentStock: e.target.value })}
            />
            <Input
              label="Low-stock threshold"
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
              Add item
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export function AdminInventory() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view');

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [editing, setEditing] = useState(null);
  const [historyItem, setHistoryItem] = useState(null);
  const [creatingOption, setCreatingOption] = useState(false);
  const [toast, setToast] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const fetchInventory = async () => {
    setLoading(true);
    setError(null);
    try {
      const invRes = await adminApi.getInventory();
      const rawList = invRes?.data?.items || invRes?.data?.inventory || (Array.isArray(invRes?.data) ? invRes.data : []);
      if (invRes?.success && rawList) {
        const formatted = rawList.map((item) => {
          const rawCat = (item.category || 'General').toLowerCase();
          const capCat = rawCat.charAt(0).toUpperCase() + rawCat.slice(1);
          return {
            id: item._id,
            ingredient: item.name,
            linkedOptionName: item.linkedPizzaOption?.name || item.name,
            linkedOptionAvailable: item.linkedPizzaOption?.isAvailable ?? true,
            category: capCat,
            stock: item.currentStock,
            threshold: item.lowStockThreshold,
            unit: item.unit || 'units',
            adjustmentHistory: Array.isArray(item.adjustmentHistory) ? item.adjustmentHistory : [],
          };
        });
        setItems(formatted);
      } else {
        setError('Failed to load inventory items.');
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Error fetching inventory');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (view) return;
    fetchInventory();
  }, [view]);

  if (view === 'loading' || (loading && !view)) {
    return (
      <AdminLayout
        title="Inventory"
        subtitle="Manage ingredient stock, thresholds, and low-stock alerts."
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

  if (view === 'error' || error) {
    return (
      <AdminLayout
        title="Inventory"
        subtitle="Manage ingredient stock, thresholds, and low-stock alerts."
      >
        <div className="grid min-h-[45vh] place-items-center text-center">
          <Card className="max-w-md p-8">
            <AlertCircle className="mx-auto text-red-600" size={44} />
            <h2 className="mt-5 font-display text-2xl font-bold">Couldn’t load inventory</h2>
            <p className="mt-2 text-sm leading-6 text-stone-500">
              {error || 'The request was interrupted. Try loading this view again.'}
            </p>
            <Button className="mt-6" onClick={() => (view ? setParams({}) : fetchInventory())}>
              Retry
            </Button>
          </Card>
        </div>
      </AdminLayout>
    );
  }

  const handleSaveStock = async (itemId, payload) => {
    const res = await adminApi.updateInventoryItem(itemId, payload);
    if (res?.success && res?.data?.item) {
      const updated = res.data.item;
      setItems((prev) =>
        prev.map((it) => (
          it.id === itemId
            ? {
              ...it,
              stock: updated.currentStock,
              threshold: updated.lowStockThreshold,
              unit: updated.unit || it.unit,
              adjustmentHistory: Array.isArray(updated.adjustmentHistory)
                ? updated.adjustmentHistory
                : it.adjustmentHistory,
            }
            : it
        ))
      );
      setEditing(null);
      setToast('Stock level updated successfully.');
    }
  };

  const handleCreateOption = async (payload) => {
    const res = await adminApi.createAdminOption(payload);
    if (res?.success) {
      setCreatingOption(false);
      setToast(`Added ${payload.name} to inventory and menu.`);
      fetchInventory();
    }
  };

  const lowStockCount = items.filter((it) => Number(it.stock) < Number(it.threshold)).length;

  const filteredItems = items.filter((item) => {
    const matchesCategory = category === 'All' || item.category.toLowerCase() === category.toLowerCase();
    const matchesSearch = item.ingredient.toLowerCase().includes(search.toLowerCase());
    const matchesLow = !onlyLowStock || Number(item.stock) < Number(item.threshold);
    return matchesCategory && matchesSearch && matchesLow;
  });

  return (
    <AdminLayout
      title="Inventory"
      subtitle="Track current stock, record restocks, and manage low-stock alert thresholds."
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setOnlyLowStock(false)}
            className={`rounded-full px-4 py-2 text-xs font-bold transition ${
              !onlyLowStock ? 'bg-ink text-white' : 'border border-stone-200 bg-white text-stone-600'
            }`}
          >
            All items ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setOnlyLowStock(true)}
            className={`rounded-full px-4 py-2 text-xs font-bold transition ${
              onlyLowStock ? 'bg-amber-600 text-white' : 'border border-stone-200 bg-white text-stone-600'
            }`}
          >
            Low-stock only ({lowStockCount})
          </button>
        </div>

        <Button onClick={() => setCreatingOption(true)}>
          <Plus size={16} /> Add inventory item
        </Button>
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

      <Card className="overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="bg-stone-50 text-xs uppercase tracking-wider text-stone-500">
              <tr>
                {['Ingredient', 'Linked Option', 'Category', 'Current Stock', 'Threshold', 'Unit', 'Status', ''].map(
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
                    <td className="px-5 py-4 text-stone-500">{item.linkedOptionName}</td>
                    <td className="px-5 py-4">{item.category}</td>
                    <td className="px-5 py-4 font-bold">{item.stock}</td>
                    <td className="px-5 py-4 text-stone-500">{item.threshold}</td>
                    <td className="px-5 py-4 text-stone-500">{item.unit}</td>
                    <td className="px-5 py-4">
                      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex gap-2">
                        <Button variant="secondary" onClick={() => setHistoryItem(item)}>
                          <History size={14} /> History
                        </Button>
                        <Button variant="secondary" onClick={() => setEditing(item)}>
                          <Pencil size={14} /> Update
                        </Button>
                      </div>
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
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    className="w-full"
                    onClick={() => setHistoryItem(item)}
                  >
                    <History size={14} /> History
                  </Button>
                  <Button
                    variant="secondary"
                    className="w-full"
                    onClick={() => setEditing(item)}
                  >
                    <Pencil size={14} /> Update stock
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {editing && (
        <StockUpdateModal
          item={editing}
          onClose={() => setEditing(null)}
          onSave={handleSaveStock}
        />
      )}
      {historyItem && (
        <AdjustmentHistoryModal
          item={historyItem}
          onClose={() => setHistoryItem(null)}
        />
      )}
      {creatingOption && (
        <CreateOptionModal
          onClose={() => setCreatingOption(false)}
          onCreated={handleCreateOption}
        />
      )}
      <Toast message={toast} onClose={() => setToast('')} />
    </AdminLayout>
  );
}
