import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  BarChart3,
  Edit3,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useCloudStore } from '../services/cloudStore';
import { createLibraryExercise, updateLibraryExercise } from '../services/programmeRepository';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui/primitives';
import type { ExerciseCategory, LibraryExercise, MeasurementType } from '../types/workout';

const CATEGORIES: Array<'All' | ExerciseCategory> = [
  'All',
  'Chest',
  'Back',
  'Shoulders',
  'Biceps',
  'Triceps',
  'Legs',
  'Core',
  'Custom',
];

const MEASUREMENT_LABELS: Record<MeasurementType, string> = {
  weight_reps: 'Weight & Reps',
  reps_only: 'Repetitions Only',
  unilateral_reps: 'Unilateral Reps (/ side)',
  timed_hold: 'Timed Hold (sec)',
};

export const LibraryPage: React.FC = () => {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'All' | ExerciseCategory>('All');
  const [showArchived, setShowArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LibraryExercise | null>(null);

  const [formName, setFormName] = useState('');
  const [formCat, setFormCat] = useState<ExerciseCategory>('Custom');
  const [formMeasure, setFormMeasure] = useState<MeasurementType>('weight_reps');
  const [formSets, setFormSets] = useState(3);
  const [formReps, setFormReps] = useState('10-12');
  const [formRest, setFormRest] = useState('60 sec');
  const [formDesc, setFormDesc] = useState('');

  const { exerciseLibrary } = useCloudStore();
  const library = useMemo(
    () => [...exerciseLibrary].sort((a, b) => a.name.localeCompare(b.name)),
    [exerciseLibrary]
  );

  const filtered = useMemo(() => {
    if (!library) return [];
    return library.filter((ex) => {
      if (!showArchived && ex.isArchived) return false;
      if (category !== 'All' && ex.category !== category) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (!ex.name.toLowerCase().includes(q) && !ex.description.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [library, search, category, showArchived]);

  const openCreate = () => {
    setEditing(null);
    setFormName('');
    setFormCat('Custom');
    setFormMeasure('weight_reps');
    setFormSets(3);
    setFormReps('10-12');
    setFormRest('60 sec');
    setFormDesc('');
    setModalOpen(true);
  };

  const openEdit = (ex: LibraryExercise) => {
    setEditing(ex);
    setFormName(ex.name);
    setFormCat(ex.category);
    setFormMeasure(ex.measurementType);
    setFormSets(ex.defaultSets);
    setFormReps(ex.defaultRepsDisplay);
    setFormRest(ex.defaultRestLabel);
    setFormDesc(ex.description);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    if (editing) {
      await updateLibraryExercise(editing.id, {
        name: formName.trim(),
        category: formCat,
        measurementType: formMeasure,
        defaultSets: formSets,
        defaultRepsDisplay: formReps.trim() || '10-12',
        defaultRestLabel: formRest.trim() || '60 sec',
        description: formDesc.trim(),
      });
    } else {
      await createLibraryExercise({
        name: formName.trim(),
        category: formCat,
        measurementType: formMeasure,
        defaultSets: formSets,
        defaultRepsDisplay: formReps.trim() || '10-12',
        defaultRestLabel: formRest.trim() || '60 sec',
        description: formDesc.trim(),
      });
    }
    setModalOpen(false);
  };

  const handleToggleArchive = async (ex: LibraryExercise) => {
    await updateLibraryExercise(ex.id, { isArchived: !ex.isArchived });
  };

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        eyebrow="Reusable Movements"
        title="Exercise Library"
        subtitle={`${filtered.length} exercises shown · Deleting or archiving never removes historical logs.`}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowArchived((v) => !v)}
            >
              {showArchived ? 'Hide Archived' : 'Show Archived'}
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              <span>New Exercise</span>
            </Button>
          </>
        }
      />

      {/* Search & Category Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-3" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search exercises by name or description…"
            aria-label="Search exercise library"
            className="w-full rounded-lg border border-[#262A32] bg-[#15171B] pl-9 pr-3 py-2 text-sm text-[#F4F5F7] focus:border-[#C4F82A] focus:outline-none"
          />
        </div>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border shrink-0 transition-colors cursor-pointer ${
              category === cat
                ? 'bg-[#C4F82A] text-[#0D0E10] border-[#C4F82A]'
                : 'bg-[#15171B] text-[#9CA3AF] border-[#262A32] hover:text-[#F4F5F7]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Exercise Cards Grid */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching exercises"
          description="Try a different search term or category, or create a custom exercise."
          action={
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Create Custom Exercise
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filtered.map((ex) => (
          <Card
            key={ex.id}
            className={`p-4 flex flex-col justify-between gap-3 ${ex.isArchived ? 'opacity-60' : ''}`}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Badge variant="accent">{ex.category}</Badge>
                <div className="flex items-center gap-1.5">
                  {ex.isOriginal && <Badge variant="default">Workbook</Badge>}
                  {ex.isArchived && <Badge variant="warning">Archived</Badge>}
                </div>
              </div>
              <h2 className="text-base font-semibold text-[#F4F5F7]">{ex.name}</h2>
              <p className="text-xs text-[#9CA3AF]">
                Default: <span className="text-[#F4F5F7] font-medium tabular-nums">{ex.defaultSets} × {ex.defaultRepsDisplay}</span> · Rest {ex.defaultRestLabel}
              </p>
              <p className="text-[11px] text-[#9CA3AF]">
                {MEASUREMENT_LABELS[ex.measurementType]}
                {ex.description ? ` — ${ex.description}` : ''}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#262A32]">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => navigate(`/history?exercise=${encodeURIComponent(ex.name)}`)}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span>History</span>
              </Button>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => openEdit(ex)} aria-label={`Edit ${ex.name}`}>
                  <Edit3 className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void handleToggleArchive(ex)}
                  aria-label={ex.isArchived ? `Restore ${ex.name}` : `Archive ${ex.name}`}
                >
                  {ex.isArchived ? (
                    <ArchiveRestore className="h-3.5 w-3.5 text-[#22C55E]" />
                  ) : (
                    <Archive className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>
          </Card>
        ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lib-modal-title"
        >
          <Card className="w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#262A32] pb-3">
              <h2 id="lib-modal-title" className="text-base font-semibold text-[#F4F5F7]">
                {editing ? 'Edit Exercise' : 'Create Custom Exercise'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:bg-[#1C1F25]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#9CA3AF]">Exercise Name</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#9CA3AF]">Category</label>
                  <select
                    value={formCat}
                    onChange={(e) => setFormCat(e.target.value as ExerciseCategory)}
                    className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
                  >
                    {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#9CA3AF]">Measurement</label>
                  <select
                    value={formMeasure}
                    onChange={(e) => setFormMeasure(e.target.value as MeasurementType)}
                    className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
                  >
                    {Object.entries(MEASUREMENT_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#9CA3AF]">Default Sets</label>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={formSets}
                    onChange={(e) => setFormSets(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7] tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#9CA3AF]">Reps / Hold</label>
                  <input
                    type="text"
                    value={formReps}
                    onChange={(e) => setFormReps(e.target.value)}
                    className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#9CA3AF]">Rest</label>
                  <input
                    type="text"
                    value={formRest}
                    onChange={(e) => setFormRest(e.target.value)}
                    className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[#9CA3AF]">Description (Optional)</label>
                <textarea
                  rows={2}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  className="w-full rounded-lg border border-[#262A32] bg-[#0D0E10] px-3 py-2 text-sm text-[#F4F5F7]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit">{editing ? 'Save Changes' : 'Create Exercise'}</Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
};
