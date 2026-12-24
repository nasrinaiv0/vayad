import {useState, type ReactNode} from 'react';
import {EdgeBlur} from '../../components/ui/EdgeBlur';
import {useBarInset} from '../../lib/useBarInset';

/** The title row of a full-screen page. The page scrolls beneath it, so its live height is reserved below. */
export function BackHeader({children}: {children: ReactNode}) {
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  useBarInset('--top-h', [bar], bar?.parentElement);
  return <div className="back-header" ref={setBar}><EdgeBlur/>{children}</div>;
}
