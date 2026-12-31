import { ACCESS, ACCESS_LEVELS, type Access, describeAccess } from '@shared/access';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';

interface AccessMenuProps {
  value: Access;
  /** 项目里的默认权限由项目规则决定。 */
  inProject: boolean;
  onChange(access: Access): void;
}

/** 输入框里的权限选择。每一档都要说清楚 Bot 能做什么，所以不用原生下拉框。 */
export function AccessMenu({ value, inProject, onChange }: AccessMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...(root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const from = items.indexOf(document.activeElement as HTMLElement);
    items[(from + step + items.length) % items.length]?.focus();
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 只统一处理里面按钮的键盘操作。
    <div
      ref={root}
      className="access"
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={value === 'full' ? 'chip chip-full' : 'chip'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`权限：${ACCESS[value].label}`}
        title={describeAccess(value, inProject)}
        onClick={() => setOpen(!open)}
      >
        {ACCESS[value].label}
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label="这段对话的权限" className="access-menu">
          {ACCESS_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              role="menuitemradio"
              aria-checked={level === value}
              className="access-item"
              onClick={() => {
                close();
                if (level !== value) onChange(level);
              }}
            >
              <strong>{ACCESS[level].label}</strong>
              <span className="muted small">{describeAccess(level, inProject)}</span>
            </button>
          ))}
          <p className="muted small access-note">
            对外发送、花钱始终先问你，密码和钥匙串始终不能读取。
          </p>
        </div>
      )}
    </div>
  );
}
