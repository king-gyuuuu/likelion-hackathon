import React from 'react';
import type { ActiveModalInfo } from '../types/inspection';
import { WarnIcon } from './Icons';

interface ErrorModalProps {
  modal: ActiveModalInfo | null;
  onClose: () => void;
  onPrimaryAction: (modal: ActiveModalInfo) => void;
}

/** 업로드 화면의 오류 안내 (입력 오류·업로드 실패·암호화 PDF) */
export const ErrorModal: React.FC<ErrorModalProps> = ({ modal, onClose, onPrimaryAction }) => {
  if (!modal) return null;
  const secondaryLabel = modal.type === 'NETWORK_ERROR' ? '돌아가기' : '닫기';
  const primaryLabel = modal.type === 'NETWORK_ERROR' ? '다시 시도' : modal.type === 'ENCRYPTED_PDF' ? '파일 교체' : '확인';
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="error-modal-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="error-modal-title" className="modal-title"><WarnIcon size={26} />{modal.title}</h2>
        <div className="modal-body">{modal.description}</div>
        <div className="modal-actions">
          {modal.type !== 'INPUT_ERROR' && <button type="button" className="btn" onClick={onClose}>{secondaryLabel}</button>}
          <button type="button" className="btn btn-primary" onClick={() => onPrimaryAction(modal)}>{primaryLabel}</button>
        </div>
      </div>
    </div>
  );
};
