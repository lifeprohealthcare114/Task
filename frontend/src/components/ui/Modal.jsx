import React, { useEffect, useRef } from 'react';
import { useApp } from '../../hooks/useApp';
import ConfirmDialog from './ConfirmDialog';
import ErrorBoundary from './ErrorBoundary';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function DynamicModalContent({ render, closeModal }) {
  return render({ closeModal });
}

export default function Modal(props) {
  const context = useApp();
  const mbRef = useRef(null);
  const closeRef = useRef(null);

  const hasProps = Boolean(props.title || props.children || props.onClose);
  const activeModal = hasProps
    ? { title: props.title, content: props.children, width: props.width, onClose: props.onClose }
    : context.modal;
  const handleClose = hasProps ? props.onClose : (all = false) => context.closeModal(all);
  const isOpen = Boolean(activeModal);
  closeRef.current = handleClose;

  useEffect(() => {
    if (!isOpen || !mbRef.current) return;
    const first = mbRef.current.querySelector(FOCUSABLE);
    if (first) first.focus();
  }, [isOpen, activeModal?.title]);

  useEffect(() => {
    if (!isOpen || !mbRef.current) return undefined;
    const dialog = mbRef.current;
    const previouslyFocused = document.activeElement;
    const first = dialog.querySelector(FOCUSABLE);
    (first || dialog).focus();

    const trapFocus = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = [...dialog.querySelectorAll(FOCUSABLE)];
      if (!items.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === firstItem || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && (document.activeElement === lastItem || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        firstItem.focus();
      }
    };

    document.addEventListener('keydown', trapFocus, true);
    return () => {
      document.removeEventListener('keydown', trapFocus, true);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [isOpen]);

  if (!activeModal) return null;

  const handleBackdropClick = (event) => {
    if (event.target.id === 'md') handleClose?.();
  };

  return (
    <div id="md" className="on" onMouseDown={handleBackdropClick}>
      <div
        ref={mbRef}
        className="mb"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        tabIndex={-1}
        style={activeModal.width ? { width: activeModal.width } : undefined}
      >
        <div className="rw sp">
          <h3 id="modal-title">{activeModal.title}</h3>
          <button type="button" className="x" aria-label="Close" onClick={handleClose}>
            ✕
          </button>
        </div>
        {activeModal.isConfirm ? (
          <ConfirmDialog
            message={activeModal.message}
            onConfirm={async () => {
              handleClose?.(true);
              await activeModal.onConfirm?.();
            }}
            onCancel={() => handleClose?.(false)}
          />
        ) : typeof activeModal.content === 'function' ? (
          <ErrorBoundary title="This window could not load" message="Close it and retry. The rest of the workspace is still available.">
            <DynamicModalContent render={activeModal.content} closeModal={handleClose} />
          </ErrorBoundary>
        ) : (
          activeModal.content
        )}
      </div>
    </div>
  );
}
