// 차트 공통 툴팁. 마우스·키보드 포커스 모두에서 같은 내용을 보여 준다.
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

interface TipState { x: number; y: number; content: ReactNode }
interface TipApi {
  show: (target: Element, content: ReactNode) => void;
  move: (e: { clientX: number; clientY: number }) => void;
  hide: () => void;
}

const Ctx = createContext<TipApi | null>(null);

export function TooltipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<TipState | null>(null);
  const show = useCallback((target: Element, content: ReactNode) => {
    const r = target.getBoundingClientRect();
    setTip({ x: r.left + r.width / 2, y: r.top, content });
  }, []);
  const move = useCallback((e: { clientX: number; clientY: number }) => {
    setTip((t) => (t ? { ...t, x: e.clientX, y: e.clientY - 6 } : t));
  }, []);
  const hide = useCallback(() => setTip(null), []);
  return (
    <Ctx.Provider value={{ show, move, hide }}>
      {children}
      {tip && (
        <div className="viz-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          {tip.content}
        </div>
      )}
    </Ctx.Provider>
  );
}

/** 마크에 붙일 이벤트 묶음: <rect {...tipProps(내용)} /> */
export function useTip() {
  const api = useContext(Ctx);
  return (content: ReactNode) =>
    api
      ? {
          tabIndex: 0,
          onMouseEnter: (e: React.MouseEvent<Element>) => api.show(e.currentTarget, content),
          onMouseMove: (e: React.MouseEvent<Element>) => api.move(e),
          onMouseLeave: api.hide,
          onFocus: (e: React.FocusEvent<Element>) => api.show(e.currentTarget, content),
          onBlur: api.hide,
        }
      : {};
}
