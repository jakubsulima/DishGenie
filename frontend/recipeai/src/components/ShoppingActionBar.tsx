import { useEffect, useState } from 'react';
import { useLanguage } from '../context/languageContext';

export default function ShoppingActionBar({ onAdd, onFinish, disabled = false, addDisabled = false }: { onAdd: () => void; onFinish: () => void; disabled?: boolean; addDisabled?: boolean }) {
  const { t } = useLanguage();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setKeyboardOpen(window.innerHeight - viewport.height > 150);
    viewport.addEventListener('resize', update); update();
    return () => viewport.removeEventListener('resize', update);
  }, []);
  return <div className="shopping-action-bar" hidden={keyboardOpen} role="group" aria-label={t('Shopping actions')}>
    <div className="mx-auto flex max-w-4xl gap-3">
      <button type="button" className="min-h-12 rounded-xl border border-primary/20 px-5 py-3 font-semibold disabled:opacity-40" disabled={addDisabled} onClick={onAdd}>＋ {t('Add')}</button>
      <button type="button" className="min-h-12 flex-1 rounded-xl bg-primary px-4 py-3 font-semibold text-white disabled:opacity-40" disabled={disabled} onClick={onFinish}>{t('Finish shopping')}</button>
    </div>
  </div>;
}
