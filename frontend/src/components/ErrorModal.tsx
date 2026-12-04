import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { ActiveModalInfo } from '../types/inspection';

interface ErrorModalProps {
  modal: ActiveModalInfo | null;
  onClose: () => void;
  onPrimaryAction: (modal: ActiveModalInfo) => void;
}

export const ErrorModal: React.FC<ErrorModalProps> = ({ modal, onClose, onPrimaryAction }) => {
  if (!modal) return null;

  const secondaryLabel = modal.type === 'NETWORK_ERROR' ? '돌아가기' : '닫기';
  const primaryLabel =
    modal.type === 'NETWORK_ERROR'
      ? '다시 시도'
      : modal.type === 'ENCRYPTED_PDF'
      ? '파일 교체'
      : '확인';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card">
        <div className="modal-title-row">
          <AlertTriangle size={22} className="modal-icon" />
          <h3>{modal.title}</h3>
        </div>
        <p className="modal-desc">{modal.description}</p>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {secondaryLabel}
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => onPrimaryAction(modal)}
          >
            {primaryLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
