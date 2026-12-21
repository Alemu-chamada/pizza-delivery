import React, { useEffect, useState } from 'react';
import { AlertCircle, Pencil, Plus, Trash2, X } from 'lucide-react';
import { AdminLayout } from '../components/layout/AdminLayout';
import { Card, Input, Button, StatusBadge, Badge, Toast, Loader, ConfirmDialog } from '../components/common/UI';
import * as adminApi from '../api/admin.api';

function OptionModal({ option, onClose, onSaved }) {
  const isEdit = Boolean(option?._id);
  const [form, setForm] = useState({
    category: option?.category || 'vegetable',
    name: option?.name || '',
    description: option?.description || '',
    basePrice: String(option?.basePrice ?? '40'),
    imageUrl: option?.imageUrl || '/images/options/default-pizza.svg',
    isAvailable: option?.isAvailable !== undefined ? option.isAvailable : true,
    currentStock: String(option?.currentStock ?? '50'),
    lowStockThreshold: String(option?.lowStockThreshold ?? '20'),
    unit: option?.unit || 'units',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Option name is required.');
      return;
    }
    const priceNum = Number(form.basePrice);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      setError('Price must be 0 or greater.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      if (isEdit) {
        await onSaved('edit', option._id, {
          category: form.category,
          name: form.name.trim(),
          description: form.description.trim(),
          basePrice: priceNum,
          imageUrl: form.imageUrl.trim() || '/images/options/default-pizza.svg',
          isAvailable: form.isAvailable,
        });
      } else {
        await onSaved('create', null, {
          category: form.category,
          name: form.name.trim(),
          description: form.description.trim(),
          basePrice: priceNum,
          imageUrl: form.imageUrl.trim() || '/images/options/default-pizza.svg',
          isAvailable: form.isAvailable,
          currentStock: Number(form.currentStock),
          lowStockThreshold: Number(form.lowStockThreshold),
          unit: form.unit.trim() || 'units',
        });
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to save menu option.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-5 backdrop-blur-sm">
      <Card className="w-full max-w-lg p-6 sm:p-8">
        <div className="flex items-start justify-between">
          <div>
            <Badge>{isEdit ? 'Edit menu option' : 'New menu option'}</Badge>
            <h2 className="mt-3 font-display text-2xl font-bold">
              {isEdit ? `Edit ${option.name}` : 'Add pizza option'}
            </h2>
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
          <div className="grid gap-3 sm:grid-cols-2">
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
              label="Price (ETB)"
              type="number"
              min="0"
              step="0.01"
              value={form.basePrice}
              onChange={(e) => setForm({ ...form, basePrice: e.target.value })}
            />
          </div>

          <Input
            label="Name"
            placeholder="Artisan Sourdough"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />

          <Input
            label="Description"
            placeholder="Short appetizing description for customers"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />

          <div className="flex items-center gap-3">
            <img
              src={form.imageUrl || '/images/options/default-pizza.svg'}
              alt={form.name || 'Option preview'}
              onError={(e) => {
                e.currentTarget.src = '/images/options/default-pizza.svg';
              }}
              className="h-14 w-14 shrink-0 rounded-xl border border-stone-200 object-cover bg-stone-50"
            />
            <div className="flex-1">
              <Input
                label="Image path or URL"
                placeholder="/images/options/thin-crust.jpg"
                value={form.imageUrl}
                onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
              />
            </div>
          </div>

          {!isEdit && (
            <div className="grid grid-cols-3 gap-3">
              <Input
                label="Initial stock"
                type="number"
                min="0"
                value={form.currentStock}
                onChange={(e) => setForm({ ...form, currentStock: e.target.value })}
              />
              <Input
                label="Low threshold"
                type="number"
                min="0"
                value={form.lowStockThreshold}
                onChange={(e) => setForm({ ...form, lowStockThreshold: e.target.value })}
              />
              <Input
                label="Unit"
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
              />
            </div>
          )}

          <label className="flex items-center gap-2.5 text-sm font-semibold text-ink">
            <input
              type="checkbox"
              checked={form.isAvailable}
              onChange={(e) => setForm({ ...form, isAvailable: e.target.checked })}
              className="h-4 w-4 accent-tomato"
            />
            Available for customers in Pizza Builder
          </label>

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" loading={loading}>
              {isEdit ? 'Save changes' : 'Create option'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export function AdminMenu() {
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [modalOption, setModalOption] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState('');

  const fetchOptions = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAdminOptions();
      if (res?.success && res?.data?.options) {
        setOptions(res.data.options);
      } else {
        setError('Failed to load pizza menu options.');
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Error loading menu options');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOptions();
  }, []);

  const handleSaved = async (mode, optionId, payload) => {
    if (mode === 'edit') {
      const res = await adminApi.updateAdminOption(optionId, payload);
      if (res?.success) {
        setModalOption(null);
        setToast(`Updated "${payload.name}".`);
        fetchOptions();
      }
    } else {
      const res = await adminApi.createAdminOption(payload);
      if (res?.success) {
        setModalOption(null);
        setToast(`Added "${payload.name}" to the menu.`);
        fetchOptions();
      }
    }
  };

  const handleToggle = async (opt) => {
    try {
      const res = await adminApi.updateAdminOption(opt._id, { isAvailable: !opt.isAvailable });
      if (res?.success) {
        setOptions((prev) =>
          prev.map((o) => (o._id === opt._id ? { ...o, isAvailable: !opt.isAvailable } : o)),
        );
        setToast(`${opt.name} is now ${!opt.isAvailable ? 'active' : 'deactivated'}.`);
      }
    } catch (err) {
      setToast(err?.response?.data?.message || 'Failed to update availability.');
    }
  };

  const handleDelete = async (opt) => {
    setDeleting(true);
    try {
      const res = await adminApi.deleteAdminOption(opt._id);
      if (res?.success) {
        setOptions((prev) => prev.filter((o) => o._id !== opt._id));
        setConfirmDelete(null);
        setToast(`Removed "${opt.name}".`);
      }
    } catch (err) {
      setConfirmDelete(null);
      setToast(
        err?.response?.data?.message
          || 'Cannot delete option referenced by existing orders. Deactivate it instead.',
      );
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <AdminLayout title="Menu Management" subtitle="Configure pizza bases, sauces, cheeses, and toppings.">
        <div className="grid min-h-[45vh] place-items-center text-center">
          <Loader />
        </div>
      </AdminLayout>
    );
  }

  if (error) {
    return (
      <AdminLayout title="Menu Management" subtitle="Configure pizza bases, sauces, cheeses, and toppings.">
        <div className="grid min-h-[45vh] place-items-center text-center">
          <Card className="max-w-md p-8">
            <AlertCircle className="mx-auto text-red-600" size={44} />
            <h2 className="mt-4 font-display text-2xl font-bold">Couldn’t load menu</h2>
            <p className="mt-2 text-sm text-stone-500">{error}</p>
            <Button className="mt-6" onClick={fetchOptions}>Retry</Button>
          </Card>
        </div>
      </AdminLayout>
    );
  }

  const filtered = options.filter(
    (opt) =>
      (category === 'All' || opt.category.toLowerCase() === category.toLowerCase())
      && `${opt.name} ${opt.description}`.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <AdminLayout title="Menu Management" subtitle="Add, edit, price, and activate pizza ingredients across categories.">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="grid flex-1 gap-3 sm:grid-cols-[1fr_12rem]">
          <Input
            label="Search menu options"
            placeholder="Search by ingredient name"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label className="block space-y-2 text-sm font-semibold">
            Category
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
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
        <Button onClick={() => setModalOption({})}>
          <Plus size={16} /> Add pizza option
        </Button>
      </div>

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
                <th className="px-5 py-4 font-bold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filtered.map((opt) => (
                <tr key={opt._id} className="hover:bg-stone-50/70">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <img
                        src={opt.imageUrl || '/images/options/default-pizza.svg'}
                        alt={opt.name}
                        onError={(e) => {
                          e.currentTarget.src = '/images/options/default-pizza.svg';
                        }}
                        className="h-10 w-10 shrink-0 rounded-lg border border-stone-200 object-cover bg-stone-50"
                      />
                      <div className="min-w-0">
                        <b>{opt.name}</b>
                        <p className="mt-0.5 max-w-xs truncate text-xs text-stone-500">{opt.description}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4 capitalize">{opt.category}</td>
                  <td className="px-5 py-4 font-bold">{Number(opt.basePrice).toFixed(2)} ETB</td>
                  <td className="px-5 py-4">{opt.currentStock} {opt.unit || 'units'}</td>
                  <td className="px-5 py-4">
                    <StatusBadge tone={opt.isAvailable ? 'success' : 'neutral'}>
                      {opt.isAvailable ? 'Active' : 'Inactive'}
                    </StatusBadge>
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-2">
                      <Button variant="secondary" onClick={() => setModalOption(opt)}>
                        <Pencil size={14} /> Edit
                      </Button>
                      <Button variant="secondary" onClick={() => handleToggle(opt)}>
                        {opt.isAvailable ? 'Deactivate' : 'Activate'}
                      </Button>
                      <Button
                        variant="ghost"
                        className="text-red-600 hover:bg-red-50"
                        onClick={() => setConfirmDelete(opt)}
                        title="Delete (only if unused in historical orders)"
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {modalOption && (
        <OptionModal
          option={modalOption}
          onClose={() => setModalOption(null)}
          onSaved={handleSaved}
        />
      )}
      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title={`Delete "${confirmDelete?.name}"?`}
        message="Options referenced by historical orders cannot be deleted and must be deactivated instead."
        confirmLabel="Delete option"
        loading={deleting}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => handleDelete(confirmDelete)}
      />
      <Toast message={toast} onClose={() => setToast('')} />
    </AdminLayout>
  );
}
