import { useState, useCallback } from 'react';
import { validateTheme } from '@/utils/themeValidation';
import { InputSanitizer } from '@/utils/inputSanitizer';
import { useIncidentLogger } from './useIncidentLogger';
import { useChildProfiles } from './useChildProfiles';
import type { IncidentKind } from '../../supabase/functions/_shared/incidentFields';

interface ValidationState {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  hasTriedSubmit: boolean;
  hasCoppaViolation: boolean;
}

export const useValidationOnSubmit = () => {
  const { logIncident } = useIncidentLogger();
  const { activeChild } = useChildProfiles();
  const [validationState, setValidationState] = useState<ValidationState>({
    isValid: true,
    errors: [],
    warnings: [],
    hasTriedSubmit: false,
    hasCoppaViolation: false
  });

  const validateField = useCallback((value: string, field: string, context: 'name' | 'interest' | 'theme' | 'general' = 'general') => {
    let errors: string[] = [];
    let hasCoppaViolation = false;
    let kinds: IncidentKind[] = [];

    if (field === 'theme' && value) {
      // Use theme validation for themes
      const result = validateTheme(value);
      if (!result.valid) {
        errors = result.errors;
        hasCoppaViolation = result.coppaViolation;
      }
    } else if (value) {
      // Use input sanitizer for other fields
      const validation = InputSanitizer.validateChildSafeInput(value, context);
      if (!validation.isValid) {
        errors = validation.issues;
        kinds = validation.kinds ?? [];
        // Any kind found means personal information. The wording is for the parent only.
        hasCoppaViolation = kinds.length > 0;
      }
    }

    return { 
      isValid: errors.length === 0, 
      errors, 
      hasCoppaViolation,
      kinds
    };
  }, []);

  const validateFormOnSubmit = useCallback(async (formData: Record<string, any>) => {
    let allErrors: string[] = [];
    let hasCoppaViolation = false;

    // Skip structured data fields that don't need COPPA text validation
    const STRUCTURED_DATA_FIELDS = ['avatar', 'age', 'gradeLevel'];

    // Validate each field in the form
    for (const [key, value] of Object.entries(formData)) {
      // Skip structured data fields
      if (STRUCTURED_DATA_FIELDS.includes(key)) {
        continue;
      }
      if (value) {
        const context = key === 'displayName' ? 'name' : 
                      key === 'themes' ? 'theme' : 'general';
        
        const validation = validateField(String(value), key, context);
        if (!validation.isValid) {
          allErrors.push(...validation.errors);
          if (validation.hasCoppaViolation) {
            hasCoppaViolation = true;
            
            // Log incident for real-time tracking: the kind and the field, never the text.
            // Not awaited: a slow or failed log must not delay the refusal or change it.
            void logIncident({
              childProfileId: activeChild?.id,
              violationType: validation.kinds.join(', ') || 'personal_info',
              contextField: key
            }).catch(() => {});
          }
        }
      }
    }

    setValidationState({
      isValid: allErrors.length === 0,
      errors: [...new Set(allErrors)], // the dialog checks the wish twice (as typed and composed)
      warnings: [],
      hasTriedSubmit: true,
      hasCoppaViolation
    });

    return allErrors.length === 0;
  }, [validateField, logIncident, activeChild]);

  const resetValidation = useCallback(() => {
    setValidationState({
      isValid: true,
      errors: [],
      warnings: [],
      hasTriedSubmit: false,
      hasCoppaViolation: false
    });
  }, []);

  return {
    validationState,
    validateFormOnSubmit,
    resetValidation,
    validateField
  };
};