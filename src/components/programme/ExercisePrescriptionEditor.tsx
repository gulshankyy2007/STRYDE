import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Repeat2, Trash2 } from 'lucide-react';
import { Button } from '../ui/primitives';
import { makeId } from '../../services/workoutRepository';
import type { LibraryExercise, PrescribedExerciseSnapshot } from '../../types/workout';

interface ExercisePrescriptionEditorProps {
  exercises: PrescribedExerciseSnapshot[];
  library: LibraryExercise[];
  onChange: (next: PrescribedExerciseSnapshot[]) => void;
}

export const ExercisePrescriptionEditor: React.FC<ExercisePrescriptionEditorProps> = ({
  exercises,
  library,
  onChange,
}) => {
  const [selectedLibId, setSelectedLibId] = useState('');
  const [customName, setCustomName] = useState('');
  const [newSets, setNewSets] = useState(3);
  const [newReps, setNewReps] = useState('8-12');
  const [newRest, setNewRest] = useState('90 sec');
  const [replacingIdx, setReplacingIdx] = useState<number | null>(null);
  const [replaceLibId, setReplaceLibId] = useState('');
  const [replaceCustomName, setReplaceCustomName] = useState('');

  const normalizeOrder = (list: PrescribedExerciseSnapshot[]) =>
    list.map((ex, i) => ({ ...ex, orderIndex: i + 1 }));

  const activeLibrary = library.filter((l) => !l.isArchived);

  const handleAdd = () => {
    const libItem = activeLibrary.find((l) => l.id === selectedLibId);
    const name = (libItem ? libItem.name : customName).trim();
    if (!name) return;

    const sets = Math.min(10, Math.max(1, Number(newSets) || libItem?.defaultSets || 3));
    const entry: PrescribedExerciseSnapshot = {
      exerciseId: libItem?.id ?? makeId('ex-custom'),
      orderIndex: exercises.length + 1,
      name,
      targetSets: sets,
      targetSetsDisplay: String(sets),
      targetRepsDisplay: newReps.trim() || libItem?.defaultRepsDisplay || '8-12',
      restLabel: newRest.trim() || libItem?.defaultRestLabel || '90 sec',
      category: libItem?.category ?? 'Custom',
      measurementType: libItem?.measurementType ?? 'weight_reps',
      description: libItem?.description ?? '',
    };

    onChange(normalizeOrder([...exercises, entry]));
    setSelectedLibId('');
    setCustomName('');
    setNewSets(3);
    setNewReps('8-12');
    setNewRest('90 sec');
  };

  const handleUpdate = (idx: number, patch: Partial<PrescribedExerciseSnapshot>) => {
    const next = exercises.map((ex, i) => {
      if (i !== idx) return ex;
      const merged: PrescribedExerciseSnapshot = { ...ex, ...patch };
      if (patch.targetSets !== undefined) {
        const clamped = Math.min(10, Math.max(1, Math.round(patch.targetSets) || 1));
        merged.targetSets = clamped;
        merged.targetSetsDisplay = String(clamped);
      }
      return merged;
    });
    onChange(normalizeOrder(next));
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= exercises.length) return;
    const copy = [...exercises];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onChange(normalizeOrder(copy));
    setReplacingIdx(null);
  };

  const handleRemove = (idx: number) => {
    onChange(normalizeOrder(exercises.filter((_, i) => i !== idx)));
    if (replacingIdx === idx) setReplacingIdx(null);
  };

  const handleConfirmReplace = (idx: number) => {
    const libItem = activeLibrary.find((l) => l.id === replaceLibId);
    const name = (libItem ? libItem.name : replaceCustomName).trim();
    if (!name) return;

    handleUpdate(idx, {
      exerciseId: libItem?.id ?? makeId('ex-custom'),
      name,
      category: libItem?.category ?? exercises[idx].category ?? 'Custom',
      measurementType: libItem?.measurementType ?? exercises[idx].measurementType ?? 'weight_reps',
      description: libItem?.description ?? '',
    });
    setReplacingIdx(null);
    setReplaceLibId('');
    setReplaceCustomName('');
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
          Exercises ({exercises.length})
        </span>
      </div>

      {/* Existing exercise list */}
      {exercises.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#262A32] bg-[#0D0E10] px-3 py-4 text-center text-xs text-[#9CA3AF]">
          No exercises added yet. Add at least one exercise below.
        </div>
      ) : (
        <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
          {exercises.map((ex, idx) => (
            <div
              key={`${ex.exerciseId}-${idx}`}
              className="rounded-lg border border-[#262A32] bg-[#0D0E10] p-2.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-bold text-[#C4F82A] tabular-nums shrink-0">
                    #{idx + 1}
                  </span>
                  <span className="text-xs font-semibold text-[#F4F5F7] truncate">{ex.name}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Move ${ex.name} up`}
                    disabled={idx === 0}
                    onClick={() => handleMove(idx, -1)}
                    className="p-1 rounded text-[#9CA3AF] hover:text-[#F4F5F7] disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${ex.name} down`}
                    disabled={idx === exercises.length - 1}
                    onClick={() => handleMove(idx, 1)}
                    className="p-1 rounded text-[#9CA3AF] hover:text-[#F4F5F7] disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Replace ${ex.name}`}
                    onClick={() => {
                      setReplacingIdx(replacingIdx === idx ? null : idx);
                      setReplaceLibId('');
                      setReplaceCustomName('');
                    }}
                    className="p-1 rounded text-[#9CA3AF] hover:text-[#38BDF8] cursor-pointer"
                  >
                    <Repeat2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${ex.name}`}
                    onClick={() => handleRemove(idx)}
                    className="p-1 rounded text-[#9CA3AF] hover:text-[#EF4444] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {replacingIdx === idx && (
                <div className="rounded-md border border-[#38BDF8]/30 bg-[#15171B] p-2 space-y-1.5">
                  <select
                    aria-label={`Select replacement for ${ex.name}`}
                    value={replaceLibId}
                    onChange={(e) => {
                      setReplaceLibId(e.target.value);
                      if (e.target.value) setReplaceCustomName('');
                    }}
                    className="w-full rounded border border-[#262A32] bg-[#0D0E10] px-2 py-1 text-xs text-[#F4F5F7]"
                  >
                    <option value="">Choose from Library…</option>
                    {activeLibrary.map((lib) => (
                      <option key={lib.id} value={lib.id}>
                        {lib.name} ({lib.category})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={replaceCustomName}
                    onChange={(e) => {
                      setReplaceCustomName(e.target.value);
                      if (e.target.value) setReplaceLibId('');
                    }}
                    placeholder="Or enter custom replacement name"
                    className="w-full rounded border border-[#262A32] bg-[#0D0E10] px-2 py-1 text-xs text-[#F4F5F7]"
                  />
                  <div className="flex justify-end gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setReplacingIdx(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleConfirmReplace(idx)}
                    >
                      Replace
                    </Button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="text-[10px] text-[#9CA3AF]">Sets</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    aria-label={`${ex.name} sets`}
                    value={ex.targetSets}
                    onChange={(e) =>
                      handleUpdate(idx, { targetSets: Number(e.target.value) || 1 })
                    }
                    className="mt-0.5 w-full rounded border border-[#262A32] bg-[#15171B] px-2 py-1 text-xs text-[#F4F5F7] tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-[#9CA3AF]">Reps</span>
                  <input
                    type="text"
                    aria-label={`${ex.name} reps`}
                    value={ex.targetRepsDisplay}
                    onChange={(e) =>
                      handleUpdate(idx, { targetRepsDisplay: e.target.value })
                    }
                    className="mt-0.5 w-full rounded border border-[#262A32] bg-[#15171B] px-2 py-1 text-xs text-[#F4F5F7] tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-[#9CA3AF]">Rest</span>
                  <input
                    type="text"
                    aria-label={`${ex.name} rest`}
                    value={ex.restLabel}
                    onChange={(e) => handleUpdate(idx, { restLabel: e.target.value })}
                    className="mt-0.5 w-full rounded border border-[#262A32] bg-[#15171B] px-2 py-1 text-xs text-[#F4F5F7]"
                  />
                </label>
              </div>
              <input
                type="text"
                aria-label={`${ex.name} notes`}
                value={ex.description ?? ''}
                onChange={(e) => handleUpdate(idx, { description: e.target.value })}
                placeholder="Optional prescription note / cue"
                className="w-full rounded border border-[#262A32] bg-[#15171B] px-2 py-1 text-[11px] text-[#9CA3AF] focus:text-[#F4F5F7] focus:outline-none"
              />
            </div>
          ))}
        </div>
      )}

      {/* Add new exercise row */}
      <div className="rounded-lg border border-[#262A32] bg-[#121418] p-2.5 space-y-2">
        <p className="text-[11px] font-semibold text-[#C4F82A]">Add Exercise</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <select
            aria-label="Select exercise from library"
            value={selectedLibId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedLibId(id);
              const found = activeLibrary.find((l) => l.id === id);
              if (found) {
                setCustomName('');
                setNewSets(found.defaultSets);
                setNewReps(found.defaultRepsDisplay);
                setNewRest(found.defaultRestLabel);
              }
            }}
            className="w-full rounded-md border border-[#262A32] bg-[#0D0E10] px-2.5 py-1.5 text-xs text-[#F4F5F7]"
          >
            <option value="">Pick from Exercise Library…</option>
            {activeLibrary.map((lib) => (
              <option key={lib.id} value={lib.id}>
                {lib.name} ({lib.category})
              </option>
            ))}
          </select>
          <input
            type="text"
            aria-label="Custom exercise name"
            value={customName}
            onChange={(e) => {
              setCustomName(e.target.value);
              if (e.target.value) setSelectedLibId('');
            }}
            placeholder="Or type custom exercise name"
            className="w-full rounded-md border border-[#262A32] bg-[#0D0E10] px-2.5 py-1.5 text-xs text-[#F4F5F7]"
          />
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <input
            type="number"
            min={1}
            max={10}
            aria-label="New exercise sets"
            value={newSets}
            onChange={(e) => setNewSets(Number(e.target.value) || 1)}
            placeholder="Sets"
            className="rounded-md border border-[#262A32] bg-[#0D0E10] px-2 py-1 text-xs text-[#F4F5F7] tabular-nums"
          />
          <input
            type="text"
            aria-label="New exercise reps"
            value={newReps}
            onChange={(e) => setNewReps(e.target.value)}
            placeholder="8-12"
            className="rounded-md border border-[#262A32] bg-[#0D0E10] px-2 py-1 text-xs text-[#F4F5F7] tabular-nums"
          />
          <input
            type="text"
            aria-label="New exercise rest"
            value={newRest}
            onChange={(e) => setNewRest(e.target.value)}
            placeholder="90 sec"
            className="rounded-md border border-[#262A32] bg-[#0D0E10] px-2 py-1 text-xs text-[#F4F5F7]"
          />
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!selectedLibId && !customName.trim()}
          onClick={handleAdd}
          className="w-full"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Exercise to Workout</span>
        </Button>
      </div>
    </div>
  );
};
