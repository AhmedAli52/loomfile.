import { useEffect, useRef, useState } from 'react';

/** A themed dropdown: the choices open as a grid of chips. `choices` is [value, label, group]. */
export default function Picker({ label, value, choices, onChange }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return;
    box.current.querySelector('[aria-checked="true"]')?.focus();
    const outside = (e) => !box.current.contains(e.target) && setOpen(false);
    addEventListener('pointerdown', outside);
    return () => removeEventListener('pointerdown', outside);
  }, [open]);

  function keys(e) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (e.key === 'Escape' || e.key === 'Tab') {
      setOpen(false);
      if (e.key === 'Escape') box.current.firstChild.focus();
    } else if (open && step) {
      e.preventDefault();
      const all = [...box.current.querySelectorAll('[role="menuitemradio"]')];
      all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
    }
  }

  const groups = [...new Set(choices.map((c) => c[2] ?? ''))];
  return (
    <div className="picker" ref={box} onKeyDown={keys} onClick={(e) => e.stopPropagation()}>
      <button type="button" className="trigger" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {choices.find((c) => c[0] === value)?.[1]}
      </button>
      {open && (
        <div className="menu" role="menu">
          {groups.map((group) => (
            <div key={group} role="group" aria-label={group || label}>
              {group && <span className="group">{group}</span>}
              <div className="chips">
                {choices.filter((c) => (c[2] ?? '') === group).map(([v, text]) => (
                  <button type="button" role="menuitemradio" aria-checked={v === value} key={v}
                    onClick={() => { onChange(v); setOpen(false); box.current.firstChild.focus(); }}>{text}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
