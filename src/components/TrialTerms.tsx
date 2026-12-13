import { uiText, useUiLanguage } from "@/i18n/uiText";
import { PLAN_PRICES, TRIAL_DAYS } from "@/lib/freeStoryAllowance";
import type { TrialPlan } from "@/lib/trialCheckout";

/**
 * The renewal terms shown right beside every "Start free trial" button (risk row R-SUB-01;
 * federal ROSCA and state auto-renewal laws): the price per period, that the plan renews
 * automatically until cancelled, where to cancel, and that starting the trial is consent.
 * Pinned by src/test/guards/trial-renewal-terms.test.tsx.
 */
export function TrialTerms({ plans, className = "" }: { plans: TrialPlan[]; className?: string }) {
  useUiLanguage();
  return (
    <div className={`text-xs text-muted-foreground space-y-1 ${className}`} data-testid="trial-terms">
      {plans.map((plan) => (
        <p key={plan} data-testid={`trial-terms-${plan}`}>
          {plan === "monthly"
            ? uiText("{{days}} days free, then {{price}} a month. Renews automatically every month until you cancel.", { days: TRIAL_DAYS, price: PLAN_PRICES.monthly.label })
            : uiText("{{days}} days free, then {{price}} a year. Renews automatically every year until you cancel.", { days: TRIAL_DAYS, price: PLAN_PRICES.annual.label })}
        </p>
      ))}
      <p>{uiText("By starting the trial, you agree it renews automatically until you cancel. Cancel any time in Grown-up settings; cancel before the trial ends and you pay nothing.")}</p>
    </div>
  );
}
