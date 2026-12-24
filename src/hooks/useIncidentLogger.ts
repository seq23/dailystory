import { supabase } from "@/integrations/supabase/client";
import { EnhancedSecurityValidator } from "@/utils/securityEnhancedValidation";
import { DebugLogger } from "@/services/DebugLogger";

interface IncidentLogData {
  childProfileId?: string;
  /** Kinds of information found, comma separated. Never the text itself. */
  violationType: string;
  contextField: string;
}

export const useIncidentLogger = () => {
  const logIncident = async (data: IncidentLogData) => {
    try {
      // Rate limiting check
      const rateLimitOk = await EnhancedSecurityValidator.checkClientRateLimit(
        'incident_report'
      );
      
      if (!rateLimitOk) {
        return { success: false, error: 'Rate limit exceeded' };
      }

      // Get current user - this will be validated server-side as well
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        DebugLogger.warn('auth', 'No authenticated user for incident logging');
        return { success: false, error: 'Authentication required' };
      }

      // Call the secured edge function (JWT required)
      const { data: result, error } = await supabase.functions.invoke('log-personal-info-incident', {
        body: {
          childProfileId: data.childProfileId,
          violationType: data.violationType,
          contextField: data.contextField,
          // Server will extract IP and user agent from headers
        }
      });

      if (error) {
        DebugLogger.error('auth', 'Failed to log incident:', error.name);
        // Log the failure as a security event
        await EnhancedSecurityValidator.logSecurityEvent('incident_logging_failure', {
          violationType: data.violationType,
          contextField: data.contextField
        });
        return { success: false, error: error.message };
      }

      DebugLogger.log('network', 'Incident logged successfully', result);
      return { 
        success: true, 
        incidentId: result?.incidentId,
        shouldTriggerEmail: result?.shouldTriggerEmail,
        recentIncidentCount: result?.recentIncidentCount
      };
    } catch (err) {
      DebugLogger.error('auth', 'Error logging incident:', err instanceof Error ? err.name : 'unknown');
      // Log the error as a security event
      await EnhancedSecurityValidator.logSecurityEvent('incident_logging_error', {
        violationType: data.violationType,
        contextField: data.contextField
      });
      return { success: false, error: 'Failed to log incident' };
    }
  };

  return { logIncident };
};