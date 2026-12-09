import React, { useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import {
  handleFirestoreError,
  OperationType,
  parseFirestoreErrorMessage,
  withWriteTimeout,
} from '../firebase';
import {
  type CategoryFormData,
  type CategoryItem,
  type ContentType,
  type PromptItem,
  SCHEMA_LIMITS,
} from '../types';

interface CategoriesManagerProps {
  db: Firestore;
  categories: CategoryItem[];
  prompts: PromptItem[];
  loading: boolean;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function CategoriesManager({
  db,
  categories,
  prompts,
  loading,
  onNotify,
}: CategoriesManagerProps) {
  const [typeFilter, setTypeFilter] = useState<'all' | ContentType>('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryItem | null>(null);
  const [form, setForm] = useState<CategoryFormData>({
    name: '',
    contentType: 'youtube',
    sortOrder: 0,
    active: true,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CategoryItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const promptCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of prompts) {
      const cats = p.categories?.length
        ? p.categories
        : p.category
        ? [p.category]
        : [];
      for (const catName of cats) {
        const key = `${p.contentType}::${catName}`;
        map.set(key, (map.get(key) || 0) + 1);
      }
    }
    return map;
  }, [prompts]);

  const sortedCategories = useMemo(() => {
    return [...categories]
      .filter((c) => typeFilter === 'all' || c.contentType === typeFilter)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [categories, typeFilter]);

  const openCreateModal = () => {
    const targetType: ContentType = typeFilter === 'image' ? 'image' : 'youtube';
    const matching = categories.filter((c) => c.contentType === targetType);
    const nextSort =
      matching.length > 0 ? Math.max(...matching.map((c) => c.sortOrder ?? 0)) + 1 : 0;

    setEditingCategory(null);
    setForm({
      name: '',
      contentType: targetType,
      sortOrder: nextSort,
      active: true,
    });
    setFormError(null);
    setEditorOpen(true);
  };

  const openEditModal = (cat: CategoryItem) => {
    setEditingCategory(cat);
    setForm({
      name: cat.name,
      contentType: cat.contentType,
      sortOrder: cat.sortOrder ?? 0,
      active: cat.active,
    });
    setFormError(null);
    setEditorOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const name = form.name.trim();
    const sortOrder = Number.isFinite(Number(form.sortOrder))
      ? Math.round(Number(form.sortOrder))
      : 0;

    if (
      name.length < SCHEMA_LIMITS.CATEGORY_NAME_MIN ||
      name.length > SCHEMA_LIMITS.CATEGORY_NAME_MAX
    ) {
      setFormError(`Category name must be 1–${SCHEMA_LIMITS.CATEGORY_NAME_MAX} characters.`);
      return;
    }

    const duplicate = categories.find(
      (c) =>
        c.id !== editingCategory?.id &&
        c.contentType === form.contentType &&
        c.name.toLowerCase() === name.toLowerCase()
    );
    if (duplicate) {
      setFormError(`"${name}" already exists in ${form.contentType} categories.`);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name,
        contentType: form.contentType,
        sortOrder,
        active: Boolean(form.active),
      };

      if (editingCategory) {
        const docPath = `categories/${editingCategory.id}`;
        try {
          await withWriteTimeout(
            updateDoc(doc(db, 'categories', editingCategory.id), payload),
            'Updating category'
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, docPath);
        }
        onNotify('success', `Updated category "${name}".`);
      } else {
        try {
          await withWriteTimeout(
            addDoc(collection(db, 'categories'), payload),
            'Saving category'
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'categories');
        }
        onNotify('success', `Created category "${name}".`);
      }
      setEditorOpen(false);
    } catch (err) {
      const msg = parseFirestoreErrorMessage(err, 'Failed to save category.');
      setFormError(msg);
      onNotify('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (cat: CategoryItem) => {
    const nextActive = !cat.active;
    const docPath = `categories/${cat.id}`;
    try {
      try {
        await withWriteTimeout(
          updateDoc(doc(db, 'categories', cat.id), { active: nextActive }),
          'Updating category status'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      }
      onNotify(
        'success',
        `${cat.name}: ${nextActive ? 'Activated' : 'Deactivated'}.`
      );
    } catch (err) {
      onNotify('error', parseFirestoreErrorMessage(err, 'Failed to update category.'));
    }
  };

  const handleMoveOrder = async (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= sortedCategories.length) return;

    const current = sortedCategories[index];
    const neighbor = sortedCategories[targetIdx];

    let currentNewOrder = neighbor.sortOrder ?? 0;
    let neighborNewOrder = current.sortOrder ?? 0;
    if (currentNewOrder === neighborNewOrder) {
      currentNewOrder = direction === 'up' ? neighborNewOrder - 1 : neighborNewOrder + 1;
    }

    try {
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'categories', current.id), { sortOrder: currentNewOrder });
        batch.update(doc(db, 'categories', neighbor.id), { sortOrder: neighborNewOrder });
        await withWriteTimeout(batch.commit(), 'Reordering categories');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'categories');
      }
      onNotify('success', `Reordered "${current.name}".`);
    } catch (err) {
      onNotify('error', parseFirestoreErrorMessage(err, 'Failed to reorder category.'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const docPath = `categories/${deleteTarget.id}`;
    try {
      try {
        await withWriteTimeout(
          deleteDoc(doc(db, 'categories', deleteTarget.id)),
          'Deleting category'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, docPath);
      }
      onNotify('success', `Deleted category "${deleteTarget.name}".`);
      setDeleteTarget(null);
    } catch (err) {
      onNotify('error', parseFirestoreErrorMessage(err, 'Failed to delete category.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-lg bg-[#111827] border border-slate-800 w-fit">
          {(['all', 'youtube', 'image'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                typeFilter === t
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t === 'all'
                ? `All (${categories.length})`
                : t === 'youtube'
                ? 'Video Chips (youtube)'
                : 'Photo Chips (image)'}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Category
        </button>
      </div>

      {/* Category Table */}
      {loading ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827] divide-y divide-slate-800">
          {[1, 2, 3].map((n) => (
            <div key={n} className="px-4 py-3.5 flex items-center justify-between animate-pulse">
              <div className="h-4 w-40 rounded bg-slate-800" />
              <div className="h-6 w-24 rounded bg-slate-800" />
            </div>
          ))}
        </div>
      ) : categories.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-12 text-center space-y-4">
          <div className="mx-auto w-11 h-11 rounded-lg bg-slate-800/80 flex items-center justify-center text-slate-400">
            <Tags className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-100">
              No dynamic categories configured
            </h3>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              Categories appear in the app&apos;s Video and Photo tabs and show up as clickable selection boxes when adding posts.
            </p>
          </div>
          <div className="flex items-center justify-center pt-2">
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Create Category
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                  <th className="py-3 px-4">Category Label</th>
                  <th className="py-3 px-4">Tab Target</th>
                  <th className="py-3 px-4 text-right">Prompts</th>
                  <th className="py-3 px-4 text-right">Chip Order</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-sm">
                {sortedCategories.map((cat, idx) => {
                  const usedCount =
                    promptCountMap.get(`${cat.contentType}::${cat.name}`) || 0;
                  return (
                    <tr
                      key={cat.id}
                      className="hover:bg-slate-800/35 transition-colors"
                    >
                      <td className="py-3 px-4 font-medium text-slate-100">
                        {cat.name}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-300 whitespace-nowrap">
                        {cat.contentType === 'youtube' ? 'Video (youtube)' : 'Photo (image)'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-400 tabular-nums">
                        {usedCount}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="font-mono text-xs text-slate-300 tabular-nums mr-1">
                            {cat.sortOrder ?? 0}
                          </span>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveOrder(idx, 'up')}
                            className="p-1 rounded border border-slate-800 text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-30 transition-colors"
                            title="Move earlier"
                            aria-label="Move earlier"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === sortedCategories.length - 1}
                            onClick={() => handleMoveOrder(idx, 'down')}
                            className="p-1 rounded border border-slate-800 text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-30 transition-colors"
                            title="Move later"
                            aria-label="Move later"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(cat)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            cat.active
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                              : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {cat.active ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" />
                          )}
                          {cat.active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(cat)}
                            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
                            title="Edit category"
                            aria-label="Edit category"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(cat)}
                            className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                            title="Delete category"
                            aria-label="Delete category"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Category Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <h2 className="text-base font-semibold text-slate-100">
                {editingCategory ? 'Edit Category' : 'New Category'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="p-6 space-y-4">
              {formError && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Category Label <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={SCHEMA_LIMITS.CATEGORY_NAME_MAX}
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g., Cartoon, Faceless, Finance, Documentary"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Tab Target (contentType)
                  </label>
                  <select
                    value={form.contentType}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, contentType: e.target.value as ContentType }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="youtube">Video (youtube)</option>
                    <option value="image">Images (image)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    sortOrder (lower shown first)
                  </label>
                  <input
                    type="number"
                    value={form.sortOrder}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        sortOrder: Number.isFinite(Number(e.target.value))
                          ? Number(e.target.value)
                          : 0,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm((p) => ({ ...p, active: e.target.checked }))}
                  className="w-4 h-4 rounded border-slate-600 bg-[#0B0F17] text-blue-600 focus:ring-blue-500"
                />
                <span className="text-sm text-slate-200">
                  active (Show/hide category chip)
                </span>
              </label>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-sm font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
                >
                  {saving ? 'Saving...' : editingCategory ? 'Save Category' : 'Create Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Category Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-100">Delete Category?</h3>
            <p className="text-sm text-slate-400 leading-relaxed">
              Delete <span className="text-slate-100 font-medium">&ldquo;{deleteTarget.name}&rdquo;</span> ({deleteTarget.contentType})? Existing prompts using this label will keep their stored string until edited.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-sm font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
