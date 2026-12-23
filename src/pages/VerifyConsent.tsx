import { uiText, useUiLanguage } from "@/i18n/uiText";
import { useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Loader2, CheckCircle, XCircle, Clock, ArrowLeft, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";

// The page a consent email opens. Loading it records nothing: the button does.
// The function's answers (supabase/functions/confirm-parental-consent) become these screens.
const ANSWERS = ["recorded", "already", "expired", "invalid"] as const;
type Screen = (typeof ANSWERS)[number] | "ask" | "sending" | "unknown";

export default function VerifyConsent() {
  useUiLanguage();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const [screen, setScreen] = useState<Screen>(token ? "ask" : "invalid");

  const confirm = async () => {
    setScreen("sending");
    try {
      const { data, error } = await supabase.functions.invoke("confirm-parental-consent", { body: { token } });
      const consent = (data as { consent?: unknown } | null)?.consent;
      setScreen((!error && ANSWERS.find((known) => known === consent)) || "unknown");
    } catch {
      setScreen("unknown");
    }
  };

  const pressable = screen === "ask" || screen === "sending" || screen === "unknown";

  const content = {
    ask: {
      icon: <ShieldCheck className="w-16 h-16 text-primary" aria-hidden />,
      title: uiText("Give your consent"),
      body: uiText("This link was sent to you so you can give consent for a child's Time-2-Read reading profile. Nothing is recorded until you press the button."),
    },
    recorded: {
      icon: <CheckCircle className="w-16 h-16 text-primary" aria-hidden />,
      title: uiText("Consent recorded"),
      body: uiText("Thank you. Your consent has been recorded."),
    },
    already: {
      icon: <CheckCircle className="w-16 h-16 text-primary" aria-hidden />,
      title: uiText("Already Verified"),
      body: uiText("Your consent was already recorded for this link."),
    },
    expired: {
      icon: <Clock className="w-16 h-16 text-yellow-500" aria-hidden />,
      title: uiText("Link Expired"),
      body: uiText("This link has expired. For help, write to privacy@time-2-read.com."),
    },
    invalid: {
      icon: <XCircle className="w-16 h-16 text-destructive" aria-hidden />,
      title: uiText("This link does not work"),
      body: uiText("Open the link from the newest email we sent you, or write to privacy@time-2-read.com."),
    },
    unknown: {
      icon: <XCircle className="w-16 h-16 text-destructive" aria-hidden />,
      title: uiText("Not confirmed yet"),
      body: uiText("We could not confirm that your consent was recorded. Please press the button again."),
    },
  }[screen === "sending" ? "ask" : screen];

  return (
    <div className="min-h-screen bg-gradient-hero flex items-center justify-center p-4">
      <Card className="w-full max-w-md bg-white/95 backdrop-blur-sm">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-4">{content.icon}</div>
          <CardTitle className="text-2xl">{content.title}</CardTitle>
          <CardDescription aria-live="polite">{content.body}</CardDescription>
        </CardHeader>
        <CardContent className="text-center space-y-4">
          {pressable && (
            <>
              <Button size="mobile" className="w-full gap-2" onClick={confirm} disabled={screen === "sending"}>
                {screen === "sending" && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
                {screen === "sending" ? uiText("Saving…") : uiText("I consent")}
              </Button>
              <p className="text-sm text-muted-foreground">
                {uiText("If you did not set up this profile, close this page.")}{" "}
                <Link to="/privacy" className="underline">{uiText("Privacy Policy")}</Link>
              </p>
            </>
          )}
          {!pressable && (
            <Button asChild variant="outline" size="mobile" className="w-full gap-2">
              <Link to="/">
                <ArrowLeft className="w-4 h-4" aria-hidden />
                {screen === "recorded" || screen === "already" ? uiText("Go to Time-2-Read") : uiText("Back to Home")}
              </Link>
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
