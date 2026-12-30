import {
  type FormEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { NoticeContext } from '../useHives';

interface ModalProps {
  title: string;
  submitLabel: string;
  danger?: boolean;
  children: ReactNode;
  /** 返回 `true` 才关闭，失败时保留用户填的内容。 */
  onSubmit(): Promise<boolean>;
  onClose(): void;
}

/** 用原生 dialog，焦点锁定和 Esc 关闭由浏览器处理。 */
export function Modal({ title, submitLabel, danger, children, onSubmit, onClose }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const notice = useContext(NoticeContext);
  // 顶部提示会被遮罩挡住，所以提交失败的原因在对话框里再显示一次。
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // 直接开始填写。默认会聚焦第一个控件，那可能是一排单选按钮。
    dialog?.querySelector<HTMLElement>('input:not([type="radio"]), textarea')?.focus();
    return () => dialog?.close();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await onSubmit()) onClose();
    else setFailed(true);
  }

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form onSubmit={submit}>
        <h2 id={titleId}>{title}</h2>
        {children}
        {failed && notice && (
          <p className="modal-error error" role="alert">
            {notice}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            取消
          </button>
          <button type="submit" className={`button ${danger ? 'button-danger' : 'button-primary'}`}>
            {submitLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
