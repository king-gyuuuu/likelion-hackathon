// 선 아이콘 (stroke, currentColor). 장식이 아닌 곳에서는 옆에 글자가 함께 있다.
import type { ReactNode } from 'react';

function Svg({ children, size = 18, stroke = 1.8 }: { children: ReactNode; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

type P = { size?: number };

export const ShieldIcon = ({ size = 22 }: P) => (
  <Svg size={size}><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z" /><path d="m9 12 2 2 4-4" /></Svg>
);
export const UploadIcon = ({ size }: P) => (
  <Svg size={size}><path d="M12 15V4M7 9l5-5 5 5" /><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></Svg>
);
export const PulseIcon = ({ size }: P) => (
  <Svg size={size}><path d="M3 12h4l2-5 4 10 2-5h6" /></Svg>
);
export const ChartIcon = ({ size }: P) => (
  <Svg size={size}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></Svg>
);
export const DocIcon = ({ size }: P) => (
  <Svg size={size}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></Svg>
);
export const FileIcon = ({ size = 18 }: P) => (
  <Svg size={size}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></Svg>
);
export const ImageIcon = ({ size = 18 }: P) => (
  <Svg size={size}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></Svg>
);
export const ClockIcon = ({ size = 16 }: P) => (
  <Svg size={size}><circle cx="12" cy="12" r="8.5" /><path d="M12 8v4l2.5 1.5" /></Svg>
);
export const LockIcon = ({ size = 16 }: P) => (
  <Svg size={size}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Svg>
);
export const CheckIcon = ({ size = 14 }: P) => (
  <Svg size={size} stroke={2.4}><path d="m5 12 4.5 4.5L19 7" /></Svg>
);
export const AlertIcon = ({ size = 14 }: P) => (
  <Svg size={size} stroke={2.4}><path d="M12 7v6M12 17h.01" /></Svg>
);
export const XIcon = ({ size = 14 }: P) => (
  <Svg size={size} stroke={2.4}><path d="M7 7l10 10M17 7 7 17" /></Svg>
);
export const WarnIcon = ({ size = 22 }: P) => (
  <Svg size={size}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></Svg>
);
export const RefreshIcon = ({ size = 16 }: P) => (
  <Svg size={size}><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></Svg>
);
export const TrashIcon = ({ size = 16 }: P) => (
  <Svg size={size}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></Svg>
);
export const ArrowRightIcon = ({ size = 16 }: P) => (
  <Svg size={size}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>
);
export const ArrowLeftIcon = ({ size = 16 }: P) => (
  <Svg size={size}><path d="M19 12H5M11 6l-6 6 6 6" /></Svg>
);
export const LayersIcon = ({ size = 18 }: P) => (
  <Svg size={size}><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5" /></Svg>
);
export const SparkIcon = ({ size = 18 }: P) => (
  <Svg size={size}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" /></Svg>
);
export const CompareIcon = ({ size = 18 }: P) => (
  <Svg size={size}><rect x="3" y="4" width="7" height="16" rx="1.5" /><rect x="14" y="4" width="7" height="16" rx="1.5" /><path d="M10 12h4" /></Svg>
);
export const UserIcon = ({ size = 18 }: P) => (
  <Svg size={size}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></Svg>
);
export const TableIcon = ({ size = 16 }: P) => (
  <Svg size={size}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 10v10" /></Svg>
);
