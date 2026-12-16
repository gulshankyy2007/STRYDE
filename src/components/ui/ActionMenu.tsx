import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface ActionMenuItem {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: 'default' | 'warning' | 'danger';
  disabled?: boolean;
  onSelect: () => void;
}

interface ActionMenuProps {
  triggerLabel: string;
  triggerContent: React.ReactNode;
  items: ActionMenuItem[];
  triggerClassName?: string;
}

export const ActionMenu: React.FC<ActionMenuProps> = ({
  triggerLabel,
  triggerContent,
  items,
  triggerClassName = '',
}) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = menuRef.current?.offsetWidth || 200;
    const menuHeight = menuRef.current?.offsetHeight || items.length * 40 + 16;
    const pad = 8;

    // Clamp horizontally within viewport
    let left = rect.right - menuWidth;
    if (left < pad) left = rect.left;
    if (left + menuWidth > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - menuWidth - pad);
    }

    // Flip upward if insufficient space below (accounting for mobile bottom nav)
    const bottomSafe = window.innerWidth < 768 ? 72 : 16;
    const spaceBelow = window.innerHeight - rect.bottom - bottomSafe;
    let top = rect.bottom + 6;
    if (spaceBelow < menuHeight && rect.top > menuHeight + 16) {
      top = Math.max(pad, rect.top - menuHeight - 6);
    }

    setPos({ top, left });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#262A32] bg-[#1C1F25] px-2.5 py-1.5 text-xs font-medium text-[#F4F5F7] hover:bg-[#262A32] cursor-pointer ${triggerClassName}`}
      >
        {triggerContent}
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={triggerLabel}
            style={{ top: `${pos.top}px`, left: `${pos.left}px` }}
            className="fixed z-50 w-52 max-w-[calc(100vw-16px)] rounded-xl border border-[#262A32] bg-[#1C1F25] p-1.5 shadow-2xl space-y-0.5"
          >
            {items.map((item) => {
              const Icon = item.icon;
              const toneClass =
                item.tone === 'danger'
                  ? 'text-[#EF4444] hover:bg-[#EF4444]/10'
                  : item.tone === 'warning'
                  ? 'text-[#F59E0B] hover:bg-[#F59E0B]/10'
                  : 'text-[#F4F5F7] hover:bg-[#262A32]';
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                  className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 ${toneClass}`}
                >
                  {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
};
