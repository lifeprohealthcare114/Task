import React from 'react';
import { useApp } from '../../hooks/useApp';

export default function Toast() {
  const { toastState } = useApp();

  return (
    <div
      id="ts"
      role="status"
      aria-live="polite"
      className={toastState.visible ? 'on' : ''}
    >
      {toastState.message}
    </div>
  );
}
