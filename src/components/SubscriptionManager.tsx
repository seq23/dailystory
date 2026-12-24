import { uiText, useUiLanguage } from "@/i18n/uiText";
import { useState, useEffect } from "react";
import { DebugLogger } from '@/services/DebugLogger';
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { RefreshCw, CreditCard, Calendar, CheckCircle, XCircle } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { RedeemCodeCard } from "@/components/RedeemCodeCard";
import { PAYMENT_TROUBLE, checkoutBody, checkoutErrorMessage, premiumUntilLabel } from "@/lib/accessCode";
import { type BillingIntent, clearBillingIntent, peekBillingIntent } from "@/lib/billingIntent";

interface SubscriptionData {
  subscribed: boolean;
  subscription_tier?: string;
  subscription_end?: string;
  premium_until?: string | null;
  via_code?: boolean;
}

export const SubscriptionManager = ({ showComparison = true }: { showComparison?: boolean }) => {
  useUiLanguage();
  const [subscriptionData, setSubscriptionData] = useState<SubscriptionData | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  // From the trial-ending email: offer the one thing the link asked for.
  const [intent, setIntent] = useState<BillingIntent | null>(() => peekBillingIntent());
  useEffect(() => { if (intent === "keep") clearBillingIntent(); }, [intent]);
  const dismissIntent = () => { clearBillingIntent(); setIntent(null); };

  const billingFlow = async (flow: "yearly" | "cancel") => {
    try {
      setLoading(true);
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) {
        toast.error(uiText("Please sign in to manage subscription"));
        return;
      }
      const { data, error } = await supabase.functions.invoke('customer-portal', {
        body: { flow },
        headers: { Authorization: `Bearer ${session.session.access_token}` },
      });
      if (error) { toast.error(uiText(PAYMENT_TROUBLE)); return; }
      if (flow === "yearly") {
        dismissIntent();
        toast.success(data?.already ? uiText("You're already on the yearly plan.") : uiText("Switched to yearly: $99 a year."));
        void checkSubscription();
        return;
      }
      if (data?.url) { clearBillingIntent(); window.location.href = data.url; }
      else toast.error(uiText("Billing page didn't open. Please try again."));
    } catch (error) {
      toast.error(uiText(PAYMENT_TROUBLE));
      DebugLogger.error('error', 'Billing flow failed', { error });
    } finally {
      setLoading(false);
    }
  };

  const checkSubscription = async () => {
    try {
      setRefreshing(true);
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) {
        toast.error(uiText("Please sign in to check subscription status"));
        return;
      }

      const { data, error } = await supabase.functions.invoke('check-subscription', {
        headers: {
          Authorization: `Bearer ${session.session.access_token}`,
        },
      });

      if (error) {
        DebugLogger.error('error', 'Subscription check API error', { error });
        if (error.message?.includes("STRIPE_SECRET_KEY")) {
          toast.info(uiText(PAYMENT_TROUBLE));
        } else {
          toast.error(uiText("Failed to check subscription status"));
        }
        return;
      }

      setSubscriptionData(data);
    } catch (error) {
      DebugLogger.error('error', 'Subscription check operation failed', { error });
      toast.error(uiText("Failed to check subscription status"));
    } finally {
      setRefreshing(false);
    }
  };

  const openCustomerPortal = async () => {
    try {
      setLoading(true);
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) {
        toast.error(uiText("Please sign in to manage subscription"));
        return;
      }

      const { data, error } = await supabase.functions.invoke('customer-portal', {
        headers: {
          Authorization: `Bearer ${session.session.access_token}`,
        },
      });

      if (error) {
        if (error.message?.includes("STRIPE_SECRET_KEY")) {
          toast.error(uiText(PAYMENT_TROUBLE));
        } else {
          toast.error(uiText(PAYMENT_TROUBLE));
        }
        return;
      }

      if (data?.url) {
        window.location.href = data.url;
      } else {
        toast.error(uiText("Billing page didn't open. Please try again."));
      }
    } catch (error) {
      toast.error(uiText("Failed to open customer portal"));
      DebugLogger.error('error', 'Customer portal operation failed', { error });
    } finally {
      setLoading(false);
    }
  };

  const startCheckout = async (plan: "monthly" | "annual") => {
    try {
      setLoading(true);
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) {
        toast.error(uiText("Please sign in to subscribe"));
        return;
      }

      const { data, error } = await supabase.functions.invoke('create-checkout', {
        body: checkoutBody(plan),
        headers: {
          Authorization: `Bearer ${session.session.access_token}`,
        },
      });

      if (error) {
        const refused = await checkoutErrorMessage(error, data);
        if (refused) {
          toast.error(uiText(refused));
        } else if (error.message?.includes("STRIPE_SECRET_KEY")) {
          toast.error(uiText(PAYMENT_TROUBLE));
        } else {
          toast.error(uiText(PAYMENT_TROUBLE));
        }
        return;
      }

      if (data?.url) {
        // Same tab: a new tab opened after an await is blocked on iPhone and iPad.
        window.location.href = data.url;
      } else {
        toast.error(uiText("Checkout didn't open. Please try again."));
      }
    } catch (error) {
      toast.error(uiText("Checkout didn't open. Please try again."));
      DebugLogger.error('error', 'Stripe checkout operation failed', { error });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    checkSubscription();
  }, []);

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString();
  };

  return (
    <div className="space-y-6">
      {(intent === "yearly" || intent === "cancel") && (
        <Card className="border-primary" data-testid="billing-intent">
          <CardHeader>
            <CardTitle>{intent === "yearly" ? uiText("Switch to yearly: $99, saves $56") : uiText("Cancel before your trial ends")}</CardTitle>
            <CardDescription>
              {intent === "yearly"
                ? uiText("Your plan becomes $99 a year. During your free week nothing is charged until it ends.")
                : uiText("You won't be charged. Your stories stay saved either way.")}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button onClick={() => billingFlow(intent)} disabled={loading}>
              {intent === "yearly" ? uiText("Switch to yearly") : uiText("Go to cancel")}
            </Button>
            <Button variant="outline" onClick={dismissIntent} disabled={loading}>{uiText("Not now")}</Button>
          </CardContent>
        </Card>
      )}
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold">{uiText("Your plan")}</h2>
        <Button 
          variant="outline" 
          size="sm" 
          onClick={checkSubscription}
          disabled={refreshing}
        >
          <RefreshCw className={`w-4 h-4 mr-2 ${refreshing ? 'animate-spin' : ''}`} />
          {uiText("Check again")}
        </Button>
      </div>

      {subscriptionData && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                {subscriptionData.subscribed ? (
                  <>
                    <CheckCircle className="w-5 h-5 text-green-500" />
                    {uiText("Premium is on")}
                  </>
                ) : (
                  <>
                    <XCircle className="w-5 h-5 text-muted-foreground" />
                    {uiText("Free account")}
                  </>
                )}
              </CardTitle>
              {subscriptionData.subscription_tier && (
                <Badge variant="secondary">
                  {subscriptionData.subscription_tier === 'monthly' ? uiText("Monthly")
                    : subscriptionData.subscription_tier === 'annual' ? uiText("Yearly")
                    : subscriptionData.subscription_tier}
                </Badge>
              )}
            </div>
            <CardDescription>
              {subscriptionData.subscribed
                ? uiText("Every Premium feature is on for all your children.")
                : uiText("Use a code, or pick a plan, for unlimited stories.")}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {subscriptionData.subscribed ? (
              <div className="space-y-4">
                {subscriptionData.via_code && subscriptionData.premium_until ? (
                  <div className="flex items-center gap-2 text-sm text-green-800" data-testid="premium-until">
                    <Calendar className="w-4 h-4" />
                    <span>{premiumUntilLabel(subscriptionData.premium_until)} {uiText("(from your code). No card on file.")}</span>
                  </div>
                ) : subscriptionData.subscription_end && (
                  <div className="flex items-center gap-2 text-sm text-gray-600">
                    <Calendar className="w-4 h-4" />
                    <span>{uiText("Renews on")} {formatDate(subscriptionData.subscription_end)}</span>
                  </div>
                )}
                {!subscriptionData.via_code && <div className="flex gap-3 flex-wrap">
                  <Button onClick={openCustomerPortal} disabled={loading}>
                    <CreditCard className="w-4 h-4 mr-2" />
                    {loading ? uiText("Opening...") : uiText("Manage Subscription")}
                  </Button>
                  <Button variant="outline" onClick={() => setCancelOpen(true)}>
                    {uiText("Cancel Subscription")}
                  </Button>
                  <Button variant="secondary" onClick={() => window.open('mailto:hello@time-2-read.com?subject=School%20or%20family%20plan','_blank')}>
                    {uiText("Ask about school plans")}
                  </Button>
                </div>}
              </div>
            ) : (
              <div className="space-y-4">
              <RedeemCodeCard onRedeemed={() => checkSubscription()} />
              <div className="grid md:grid-cols-2 gap-4">
                <Card className="border-primary/20">
                  <CardContent className="p-4">
                    <h3 className="font-semibold mb-2">{uiText("Monthly Plan")}</h3>
                    <div className="text-2xl font-bold text-primary mb-4">
                      $12.99<span className="text-sm text-gray-500">{uiText("/month")}</span>
                    </div>
                    <Button 
                      onClick={() => startCheckout("monthly")} 
                      disabled={loading}
                      className="w-full"
                    >
                      {uiText("Subscribe Monthly")}
                    </Button>
                  </CardContent>
                </Card>
                <Card className="border-green-500/20 bg-green-50/50">
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="font-semibold">{uiText("Annual Plan")}</h3>
                      <Badge className="bg-green-500">{uiText("Save $57 (36%)")}</Badge>
                    </div>
                    <div className="text-2xl font-bold text-primary mb-4">
                      $99<span className="text-sm text-gray-500">{uiText("/year")}</span>
                    </div>
                    <Button 
                      onClick={() => startCheckout("annual")} 
                      disabled={loading}
                      className="w-full bg-green-700 hover:bg-green-800"
                    >
                      {uiText("Subscribe Annually")}
                    </Button>
                  </CardContent>
                </Card>
              </div>
              <p className="text-xs text-muted-foreground text-center mt-2" data-testid="secure-checkout">{uiText("Secure checkout in US dollars, by Stripe.")}</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

{showComparison && (
        <Card className="border-dashed">
          <CardHeader>
            <CardTitle>{uiText("Free vs Premium")}</CardTitle>
            <CardDescription>{uiText("What you get with Premium compared to Free")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid md:grid-cols-2 gap-2 text-sm">
              <li>{uiText("• Unlimited stories vs. daily limit")}</li>
              <li>{uiText("• Live page-by-page generation")}</li>
              <li>{uiText("• Save stories to your library")}</li>
              <li>{uiText("• Vocabulary tracking and progress")}</li>
              <li>{uiText("• Parent / Teacher dashboard insights")}</li>
            </ul>
          </CardContent>
        </Card>
      )}

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{uiText("Why are you cancelling?")}</DialogTitle>
          </DialogHeader>
          <Textarea
            placeholder={uiText("Optional: Your feedback helps us improve")}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            rows={4}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelOpen(false)}>{uiText("Back")}</Button>
            <Button
              onClick={async () => {
                try {
                  if (cancelReason.trim()) {
                    await supabase.from('feedback').insert({
                      message: cancelReason.trim(),
                      category: 'cancellation',
                      user_agent: navigator.userAgent,
                      page_url: window.location.href,
                    });
                  }
                } catch (e) {
                  DebugLogger.error('error', 'Failed to record cancellation feedback', { error: e });
                } finally {
                  setCancelOpen(false);
                  openCustomerPortal();
                }
              }}
            >
              {uiText("Continue to Cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};