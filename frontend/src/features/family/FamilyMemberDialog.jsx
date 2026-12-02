import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';

export default function FamilyMemberDialog({ title, children, busy, onClose }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;

    if (!dialog.open) {
      dialog.showModal();
    }

    return () => {
      if (dialog.open) {
        dialog.close();
      }
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="family-member-dialog"
      aria-labelledby="family-member-dialog-title"
      onCancel={(event) => {
        event.preventDefault();

        if (!busy) {
          onClose();
        }
      }}
    >
      <div className="family-dialog-layout">
        <div className="family-dialog-header">
          <h2 id="family-member-dialog-title">{title}</h2>

          <IconButton icon={X} label="Close dialog" disabled={busy} onClick={onClose} />
        </div>

        <div className="family-dialog-content">{children}</div>
      </div>
    </dialog>
  );
}
