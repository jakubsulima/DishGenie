import { useLanguage } from '../context/languageContext';

const steps = ['Promotions', 'Meal plan', 'To buy'] as const;

export default function SimplePlanSteps({ step }: { step: typeof steps[number] }) {
  const { t } = useLanguage();
  return <ol aria-label={t('Meal planning steps')} className="mb-5 grid grid-cols-3 gap-2 sm:mb-7">
    {steps.map(label => <li key={label} aria-current={label === step ? 'step' : undefined}
      className={`border-t-[3px] px-0.5 pt-2 text-xs font-semibold sm:text-sm ${label === step
        ? 'border-accent text-primary' : 'border-primary/15 text-primary/65'}`}>
      {t(label)}
    </li>)}
  </ol>;
}
