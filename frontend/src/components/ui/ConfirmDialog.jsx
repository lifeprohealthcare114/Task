import React from 'react';

export default function ConfirmDialog({ message, onConfirm, onCancel }) {
  return (
    <div>
      <p>{message}</p>
      <p>
        <button
          type="button"
          className="bt d"
          onClick={() => {
            if (onConfirm) onConfirm();
          }}
        >
          Yes
        </button>{' '}
        <button
          type="button"
          className="bt s"
          onClick={() => {
            if (onCancel) onCancel();
          }}
        >
          Cancel
        </button>
      </p>
    </div>
  );
}
