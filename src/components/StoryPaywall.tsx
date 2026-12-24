import { uiText, useUiLanguage } from "@/i18n/uiText";
import { useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { RedeemCodeCard } from "@/components/RedeemCodeCard";
import { TrialTerms } from "@/components/TrialTerms";
import { startTrialCheckout, type TrialPlan } from "@/lib/trialCheckout";
import { FREE_STORY_LIMIT, HEYGETONMYLEVEL_URL, PLAN_PRICES, TRIAL_DAYS } from "@/lib/freeStoryAllowance";

type Plan = TrialPlan;

/** Shown once an account has used its free stories: start the 7-day trial through Stripe checkout. */
export function StoryPaywall() {
  useUiLanguage();
  const [pending, setPending] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);

  const startTrial = async (plan: Plan) => {
    setPending(plan);
    setError(null);
    const problem = await startTrialCheckout(plan);
    if (problem) {
      setError(problem);
      setPending(null);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-6" data-testid="story-paywall">
      <div className="text-center mb-8">
        <img src="/icon-192.png" alt={uiText("Time-2-Read logo")} className="mx-auto mb-3 h-14 w-14" />
        <h2 className="text-2xl md:text-3xl font-bold text-foreground">
          {uiText("You've read your")} {FREE_STORY_LIMIT} {uiText("free stories")}
        </h2>
        <p className="text-muted-foreground mt-2 max-w-xl mx-auto">
          {uiText("Keep your child (ages 3 to 15) reading every day with new stories made for their level. Try it free for {{days}} days.", { days: TRIAL_DAYS })}
        </p>
      </div>

      <RedeemCodeCard className="max-w-xl mx-auto mb-6" />

      <div className="grid gap-4 md:grid-cols-2">
        {(["monthly", "annual"] as Plan[]).map((plan) => {
          const price = PLAN_PRICES[plan];
          return (
            <Card key={plan} data-testid={`paywall-plan-${plan}`} className={plan === "annual" ? "border-primary/40 shadow-lg" : undefined}>
              <CardContent className="p-6 flex flex-col h-full">
                <div className="text-sm font-medium text-muted-foreground">
                  {plan === "monthly" ? uiText("Monthly") : uiText("Yearly · best value")}
                </div>
                <div className="mt-1 mb-4">
                  <span className="text-3xl font-bold">{price.label}</span>
                  <span className="text-muted-foreground">{uiText(price.period)}</span>
                </div>
                <ul className="space-y-2 text-sm mb-6 flex-1">
                  <li className="flex gap-2"><Check className="w-4 h-4 text-primary mt-0.5 shrink-0" />{uiText("Unlimited personalised stories")}</li>
                  <li className="flex gap-2"><Check className="w-4 h-4 text-primary mt-0.5 shrink-0" />{uiText("Read-aloud, phonics help, and word highlighting from Pre-K to 4th grade")}</li>
                  <li className="flex gap-2"><Check className="w-4 h-4 text-primary mt-0.5 shrink-0" />{uiText("Includes HeyGetOnMyLevel reading practice free")}</li>
                </ul>
                <Button
                  className="w-full"
                  variant={plan === "annual" ? "default" : "outline"}
                  disabled={pending !== null}
                  onClick={() => startTrial(plan)}
                >
                  <Sparkles className="w-4 h-4 mr-2" />
                  {pending === plan ? uiText("Opening checkout…") : uiText("Start {{days}}-day free trial", { days: TRIAL_DAYS })}
                </Button>
                <TrialTerms plans={[plan]} className="mt-3" />
              </CardContent>
            </Card>
          );
        })}
      </div>


      {error && (
        <p role="alert" className="text-sm text-destructive text-center mt-4">
          {error} {uiText("Tap a plan to try again.")}
        </p>
      )}

      <p className="text-xs text-muted-foreground text-center mt-2" data-testid="secure-checkout">{uiText("Secure checkout in US dollars, by Stripe.")}</p>
      <p className="text-xs text-muted-foreground text-center mt-2">
        {uiText("Card required to start the trial. Includes")}{" "}
        <a href={HEYGETONMYLEVEL_URL} target="_blank" rel="noopener noreferrer" className="underline">
          {uiText("HeyGetOnMyLevel")}
        </a>{" "}
        {uiText("reading practice free. Schools and classrooms:")}{" "}
        <a href="mailto:hello@time-2-read.com?subject=School%20pricing" className="underline">{uiText("contact us")}</a>.
      </p>
    </div>
  );
}

export default StoryPaywall;
