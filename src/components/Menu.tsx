import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem {
  readonly label: string;
  readonly keys?: string;
  readonly disabled?: boolean;
  readonly run: () => void;
}
export interface MenuState {
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly items: readonly (MenuItem | null)[];
}

/** Context menu. A null item is a separator. */
export function Menu({
  menu,
  onClose,
}: {
  menu: MenuState;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: menu.x, top: menu.y });
  useLayoutEffect(() => {
    const { width, height } = box.current!.getBoundingClientRect();
    setAt({
      left: Math.max(4, Math.min(menu.x, innerWidth - width - 4)),
      top: Math.max(4, Math.min(menu.y, innerHeight - height - 4)),
    });
    const back = document.activeElement as HTMLElement | null;
    box.current!.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
    return () => {
      if (document.activeElement === document.body && back?.isConnected)
        back.focus();
    };
  }, [menu]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  return createPortal(
    <div
      className="menu"
      role="menu"
      aria-label={menu.label}
      ref={box}
      style={at}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || e.key === 'Tab') {
          e.preventDefault();
          return onClose();
        }
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const all = [
          ...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled)'),
        ];
        const now = all.indexOf(document.activeElement as HTMLElement);
        all[(now + step + all.length) % all.length]?.focus();
      }}
    >
      {menu.items.map((item, i) =>
        item ? (
          <button
            type="button"
            role="menuitem"
            key={item.label}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.run();
            }}
          >
            {item.label}
            {item.keys && <kbd>{item.keys}</kbd>}
          </button>
        ) : (
          <hr key={i} />
        ),
      )}
    </div>,
    document.body,
  );
}

/** Edits a name in place: Enter or leaving the field keeps it, Escape does not. */
export function NameField({
  value,
  label,
  onDone,
}: {
  value: string;
  label: string;
  onDone: (name: string | null) => void;
}) {
  const done = useRef(false);
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name && name.trim() && name.trim() !== value ? name.trim() : null);
  };
  return (
    <input
      className="name-field"
      aria-label={label}
      defaultValue={value}
      maxLength={32}
      autoFocus
      onFocus={(e) => e.target.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(e.currentTarget.value);
        if (e.key === 'Escape') finish(null);
      }}
    />
  );
}
