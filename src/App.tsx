import React from "react";
import { useUiLanguage } from "@/i18n/uiText";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useMatch } from "react-router-dom";
import { RetainedReader } from "@/components/RetainedReader";
import { MobileWrapper } from "@/components/MobileWrapper";
import { FloatingFeedback } from "@/components/FloatingFeedback";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import SessionEnded from "./pages/SessionEnded";
import StylePreview from "./pages/StylePreview";

import Pricing from "./pages/Pricing";
import Privacy from "./pages/Privacy";
import Terms from "./pages/Terms";
import Auth from "./pages/Auth";
import Institutions from "./pages/Institutions";
import SampleClass from "./pages/SampleClass";
import GroupRead from "./pages/GroupRead";
import { GROUP_PATH } from "./lib/groupStory";
import ResetPassword from "./pages/ResetPassword";
import PromptTesting from "./pages/PromptTesting";
import { AdminOnly } from "./components/AdminOnly";
import TemplateTestingPage from "./pages/TemplateTestingPage";
import CCPA from "./pages/CCPA";
import Accessibility from "./pages/Accessibility";
import GDPR from "./pages/GDPR";
import FERPA from "./pages/FERPA";
import VerifyConsent from "./pages/VerifyConsent";
import { DirectionProvider } from "@radix-ui/react-direction";
import { useTranslation } from "react-i18next";
import DataTransfers from "./pages/DataTransfers";
import Subprocessors from "./pages/Subprocessors";
import About from "./pages/About";
import { BookCompanion, BookCompanionIndex, COMPANION_BOOKS } from "./pages/BookCompanion";
import { PromptStudio } from "./components/PromptStudio";
import PaymentSuccess from "./pages/PaymentSuccess";
import PaymentCancel from "./pages/PaymentCancel";
import Unsubscribe from "./pages/Unsubscribe";
import LandingPage from "./pages/LandingPage";
import { landingPages } from "./data/landingPages";
import VoiceAdmin from "./pages/admin/VoiceAdmin";
import VoiceHUD from "./components/VoiceHUD";
import { AudioFallbackNotification } from "./components/AudioFallbackNotification";
import { VoiceHoverController } from "./components/VoiceHoverController";
import { UnifiedDebugMonitor } from "./components/UnifiedDebugMonitor";
import { devToolsAllowed } from "./lib/devTools";
import { CookieConsent } from "./components/CookieConsent";
// Import debug services conditionally for performance
import { DebugLogger } from "./services/DebugLogger";
import { initializeViteLogGrouper, cleanupViteLogGrouper } from "./utils/viteLogGrouper";
import AccountDeletedNotice from "@/components/AccountDeletedNotice";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: 5 * 60 * 1000, // 5 minutes
      gcTime: 10 * 60 * 1000, // 10 minutes
    },
  },
});

/** "Read to a group" goes on a shared screen: none of the app's pop-ups, voice panel or banners. */
function AppChrome({ children }: { children: React.ReactNode }) {
  return useMatch(GROUP_PATH) ? null : <>{children}</>;
}

// These pages are written in English only. Say so, or an Arabic or Urdu reader sees them laid out backwards.
const English = ({ children }: { children: React.ReactNode }) => (
  <DirectionProvider dir="ltr"><div dir="ltr" lang="en">{children}</div></DirectionProvider>
);

const App = () => {
  useUiLanguage();
  // Radix tabs, menus and selects lay themselves out left to right unless told otherwise.
  const { i18n } = useTranslation();
  // Initialize development tools conditionally for performance
  React.useEffect(() => {
    // Migrate console logging to DebugLogger
    DebugLogger.log('performance', 'App component loaded successfully');
    
    // Only initialize debug services when in debug mode for performance
    const isDebugMode = DebugLogger.isDebugEnabled();
    
    if (isDebugMode) {
      // Lazy load debug services only when needed
      Promise.all([
        import("./services/AdvancedPerformanceMonitor"),
        import("./services/NetworkDebugger"),
        import("./services/ABTestingFramework")
      ]).then(() => {
        DebugLogger.log('performance', 'Debug services loaded for debug mode');
      }).catch(error => {
        DebugLogger.error('performance', 'Failed to load debug services', error);
      });
    }
    
    // Initialize Vite log grouper in development
    initializeViteLogGrouper();
    
    return () => {
      cleanupViteLogGrouper();
    };
  }, []);

  return (
    <DirectionProvider dir={i18n.dir()}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <MobileWrapper>
            <BrowserRouter>
              <AppChrome>
                <Toaster />
                <Sonner />
                <AccountDeletedNotice />
              </AppChrome>
            
              <RetainedReader reader={<Index />}><Routes>
                <Route path="/" element={null} />
                <Route path="/session-ended" element={<SessionEnded />} />
                <Route path="/style-preview" element={<StylePreview />} />
              
                <Route path="/pricing" element={<Pricing />} />
                <Route path="/auth" element={<Auth />} />
                <Route path="/schools" element={<Institutions />} />
                <Route path="/schools/sample" element={<SampleClass />} />
                <Route path={GROUP_PATH} element={<GroupRead />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/privacy" element={<English><Privacy /></English>} />
                <Route path="/terms" element={<English><Terms /></English>} />
                <Route path="/prompt-testing" element={<AdminOnly><PromptTesting /></AdminOnly>} />
                <Route path="/template-testing" element={<AdminOnly><TemplateTestingPage /></AdminOnly>} />
                <Route path="/prompt-studio" element={<AdminOnly><PromptStudio /></AdminOnly>} />
                <Route path="/ccpa" element={<English><CCPA /></English>} />
                <Route path="/accessibility" element={<English><Accessibility /></English>} />
                <Route path="/gdpr" element={<English><GDPR /></English>} />
                <Route path="/ferpa" element={<English><FERPA /></English>} />
                <Route path="/verify-consent" element={<VerifyConsent />} />
                {/* Same page: where confirm-parental-consent sends a reader who opens it directly. */}
                <Route path="/confirm-consent" element={<VerifyConsent />} />
                <Route path="/data-transfers" element={<English><DataTransfers /></English>} />
                <Route path="/subprocessors" element={<English><Subprocessors /></English>} />
                <Route path="/about" element={<English><About /></English>} />
                <Route path="/success" element={<PaymentSuccess />} />
                <Route path="/cancel" element={<PaymentCancel />} />
                <Route path="/unsubscribe" element={<Unsubscribe />} />
                <Route path="/admin/voices" element={<AdminOnly><VoiceAdmin /></AdminOnly>} />
                <Route path="/amazon" element={<BookCompanionIndex />} />
                {COMPANION_BOOKS.map((b) => (
                  <Route key={b.slug} path={`/amazon/${b.slug}`} element={<BookCompanion slug={b.slug} />} />
                ))}
                {landingPages.map((p) => (
                  <Route
                    key={p.slug}
                    path={`/${p.slug}`}
                    element={<LandingPage slug={p.slug} />}
                  />
                ))}
                <Route path="*" element={<NotFound />} />
              </Routes></RetainedReader>
              <AppChrome>
                <VoiceHUD />
                <FloatingFeedback />
                <AudioFallbackNotification />
                {/* Developer panel: dev builds and admins only (src/lib/devTools.ts) */}
                {devToolsAllowed() && <UnifiedDebugMonitor />}
                <CookieConsent />
              </AppChrome>
            </BrowserRouter>
          </MobileWrapper>
        </TooltipProvider>
      </QueryClientProvider>
    </DirectionProvider>
  );
};

export default App;
