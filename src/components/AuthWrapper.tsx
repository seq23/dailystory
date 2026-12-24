import { useState, useEffect, lazy, Suspense } from "react";
import { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { DebugLogger } from '@/services/DebugLogger';
import { GuestExperience } from "@/components/GuestExperience";
import { AdaptiveEnhancedLoading } from "@/components/AdaptiveEnhancedLoading";
import { EnhancedSubscriptionManager } from "@/services/enhancedSubscriptionManager";
import { useLocation } from "react-router-dom";
import { ManagedTimers } from '@/utils/TimerManager';

// A visitor who is not signed in never downloads the signed-in app.
const AuthenticatedApp = lazy(() => import("@/components/AuthenticatedApp").then((m) => ({ default: m.AuthenticatedApp })));

export const AuthWrapper = () => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const location = useLocation();

  // Premium status is determined server-side via EnhancedSubscriptionManager
  // Removed window.__IS_PREMIUM to prevent client-side bypass

  // Clean up orphaned story URL parameters on app initialization
  useEffect(() => {
    const urlParams = new URLSearchParams(location.search);
    if (urlParams.has('session') && urlParams.get('session') === 'story') {
      // Check if there's actually an active story session
      const hasActiveSession = Boolean(
        localStorage.getItem('story-session-data') || 
        sessionStorage.getItem('last_story_text')
      );
      
      if (!hasActiveSession) {
        DebugLogger.log('auth', 'Clearing orphaned story URL parameters');
        window.history.replaceState(window.history.state, '', '/');
      }
    }
  }, [location.search]);

  useEffect(() => {
    // 1) Listen for auth changes FIRST (sync-only updates inside handler)
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      setUser(session?.user ?? null);
      
      // Clear caches when auth state changes
      EnhancedSubscriptionManager.clearCache();
      
      // Clear all caches and session data ONLY on actual sign-out.
      // (Previously cleared on every "no user" event including INITIAL_SESSION,
      // which wiped the guest sessionStorage on every page load and broke
      // guest refresh-resume — Gate B2 fix.)
      if (event === 'SIGNED_OUT') {
        localStorage.removeItem('story-session-data');
        sessionStorage.clear();
      }
      
      // CIRCUIT BREAKER: Trigger background subscription sync on sign-in (non-blocking, with backoff)
      if (event === 'SIGNED_IN' && session?.user) {
        // Check dev feature flag
        const syncEnabled = localStorage.getItem('billing_sync_enabled') !== 'false';
        if (!syncEnabled) {
          DebugLogger.log('auth', 'Background subscription sync disabled by dev flag');
          return;
        }
        
        // Check circuit breaker backoff
        const backoffUntil = sessionStorage.getItem('billing_sync_backoff_until');
        if (backoffUntil && Date.now() < parseInt(backoffUntil)) {
          DebugLogger.log('auth', 'Background subscription sync skipped (circuit breaker backoff)');
          return;
        }
        
        // Attempt sync with timeout and circuit breaker
        const syncPromise = supabase.functions.invoke('sync-subscription-status', {
          headers: { Authorization: `Bearer ${session.access_token}` }
        });
        
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error('sync timeout')), 2500)
        );
        
        Promise.race([syncPromise, timeoutPromise])
          .catch(() => {
            // Track failure and implement circuit breaker
            const failureCount = parseInt(sessionStorage.getItem('billing_sync_failures') || '0') + 1;
            sessionStorage.setItem('billing_sync_failures', String(failureCount));
            
            if (failureCount >= 2) {
              // Activate circuit breaker: 15-minute backoff
              const backoffUntil = Date.now() + (15 * 60 * 1000);
              sessionStorage.setItem('billing_sync_backoff_until', String(backoffUntil));
              DebugLogger.log('auth', `Circuit breaker activated: billing sync backoff until ${new Date(backoffUntil).toISOString()}`);
            }
            
            DebugLogger.log('auth', 'Background subscription sync skipped (offline/unavailable)');
          })
          .then(() => {
            // Reset failure count on success
            sessionStorage.removeItem('billing_sync_failures');
            sessionStorage.removeItem('billing_sync_backoff_until');
          });
      }
    });

    // 2) Then get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return <AdaptiveEnhancedLoading isPremium={false} reason="auth" />;
  }

  // Logged out = Guest (free trial)
  if (!user) {
    return <GuestExperience />;
  }

  // ALL authenticated users are premium - no gating
  return (
    <Suspense fallback={<AdaptiveEnhancedLoading isPremium={false} reason="auth" />}>
      <AuthenticatedApp user={user} />
    </Suspense>
  );
};