import { parseStoryChoices, storyChoiceInstruction, type StoryChoices } from "../_shared/storyChoices.ts";
import { endingKindInstruction, lastPageMessage, isEndingKind, withClosingLine } from "../_shared/storyEndings.ts";
// Streamlined Story Generation Handler
// Processes pre-processed bundles from frontend services  
// Uses shared validation utilities for consistent page generation

import { getStoryPrompt, getExpertStoryPrompt, formatUserPrompt, resolvePromptPlaceholders, getExpectedPages, getPerPageTokenLimit, mapGradeToExpertLevel, normalizeGradeFormat, type DifficultyLevel, type ExpertGradeLevel } from "../_shared/storyPrompts.ts";
import { expertGradeForGrade, audienceThemesForSystemPrompt, type Grade } from "../_shared/grades.ts";
import { chatCompletionWithFallback, lastProviderAttempts, modelOf, PROVIDER_HEADER, textChainConfigured, type Provider } from "../_shared/storyTextProvider.ts";
import { logStoryFailure } from "../_shared/storyFailureLog.ts";
import { practiceWordsFromPrompt, missingPracticeWords, practiceWordsRequired, weaveMissingWords } from "../_shared/practiceWords.ts";
import { storyTextProblem, wholeStoryTextProblem, completePagesOf } from "../_shared/storyOutputCheck.ts";
import { gradeProfile } from "../_shared/grades.ts";
import { capWords, completeSentencesOf, maxKeptWordsForGrade, maxSentenceWordsForGrade, livePageFromAnswer, livePageInstruction, livePageProblem, livePageTokenBudget, minWordsForGrade, wholeStoryProblem, wordCount } from "../_shared/livePage.ts";

/**
 * One story request answers within this (27 Oct 2026): the site's Supabase client gives
 * up on story generation after STORY_FETCH_TIMEOUT_MS (45 s, src/integrations/supabase/client.ts).
 * 26 s left the free tier's first model too little time on a long live page.
 */
export const STORY_REQUEST_BUDGET_MS = 40_000;
import { readsAtGradeOf, gradePromptWords } from "../_shared/gradeWords.ts";
import { applyGradeWordRule, type PageRewriter } from "../_shared/gradeWordRule.ts";
import { logGradeWordShare } from "../_shared/gradeWordShareLog.ts";
import { 
  parseIntoPages as sharedParseIntoPages, 
  mapDifficultyToLevel,
  type ValidationLevel 
} from "../_shared/validation-utils.ts";
import { resolveAllPlaceholders } from '../_shared/placeholderResolver.ts';
import { UnifiedValidator, type ValidationConfig } from '../_shared/unifiedValidator.ts';
import { childLook } from "../_shared/imagePrompt.ts";
import { safeErrorMessage, safePropertyAccess, safeModelAccess } from '../_shared/errorPatterns.ts';
import { DifficultyLevelMapper } from '../_shared/DifficultyLevelMapper.ts';
import { classifyError, getRetryEnhancement, ErrorCategory } from './errorClassification.ts';
import { RequestDeduplicator } from '../_shared/RequestDeduplicator.ts';

// Phase 2: Cultural context now embedded in StaticDataCache (no external imports needed)

// Import cost tracking and error classification  
import { checkDailyLimit, trackTextCost, getDailyCostSummary } from './CostTracker.ts';

// ============================================================================
// 🚨 CRITICAL RESTORATION: StaticDataCache Integration (ERROR-058 Fix)
// ============================================================================
// CONTEXT: Story generation REQUIRES StaticDataCache for:
// - Cultural names, foods, celebrations (66 protected African American names)
// - Model chain arrays (returns ARRAY not OBJECT for .map() calls)
// - Educational vocabulary integration
// - Hair color mapping for character consistency
//
// ARCHITECTURAL RULE: 
// ✅ Story Generation = Full StaticDataCache integration (cultural authenticity)
// ✅ Image Generation = Lean inline data (performance optimization)
//
// DO NOT REMOVE StaticDataCache imports from story generation without explicit approval
// See: docs/STORY_GENERATION_STATICDATACACHE_RESTORATION_2025-10-01.md
// ============================================================================
import { 
  getModelChainOptimized,
  getHairColorMapping,
  getSystemSettings,
  processAvatarIdentityFromCache,
  getCulturalContextArrays,
  getUserVocabularyCache,
  setUserVocabularyCache
} from './StaticDataCache.ts';


// CORS headers - moved to top to fix ReferenceError
const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface StreamlinedBundle {
  sessionId: string;
  storyContent: string;
  avatarData: {
    skinTone?: string;
  };
  systemSettings: {
    gradeLevel: number;
    complianceTarget: number;
  };
}

interface StreamlinedConfig {
  sessionType: 'free' | 'premium' | 'repair';
  pageNumber: number;
  existingStory?: string;
  isEndingPage?: boolean;
  selectedChoice?: string;
  /** How the child wants the story to end: home, cheer or find. Anything else is ignored. */
  endingKind?: string;
  // Repair-specific configuration
  repairAttempt?: number;
  originalContent?: string[];
  repairReasons?: string[];
}

// Hair color mapping using cached data (performance optimized)
function getHairColorForSkinTone(skinTone: string | undefined): string[] | null {
  if (!skinTone) return null;
  const mapping = getHairColorMapping();
  return (mapping as any)[skinTone] || null;
}

export async function handleStreamlinedGeneration(requestBody: any) {
  const { bundle, config }: { bundle: StreamlinedBundle; config: StreamlinedConfig & { expertGradeLevel?: string; difficulty?: string } } = requestBody ?? {};

  // A request without a story bundle is a bad request, not a crash: a probe without
  // systemSettings logged "Cannot read properties of undefined (reading 'gradeLevel')".
  if (!bundle || typeof bundle.storyContent !== 'string' || !bundle.storyContent.trim() || !config || typeof config !== 'object') {
    return new Response(JSON.stringify({ success: false, error: 'bundle.storyContent and config are required', errorType: 'bad_request' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
  if (!bundle.systemSettings || typeof bundle.systemSettings !== 'object') {
    (bundle as any).systemSettings = { gradeLevel: 2 };
  }
  const requestDeadline = Date.now() + STORY_REQUEST_BUDGET_MS;
  // Only a Premium ending page carries a pick, and only one of the three known words.
  const endingKind = config.sessionType === 'premium' && config.isEndingPage && isEndingKind(config.endingKind)
    ? config.endingKind
    : undefined;
  if (config && typeof config === 'object') (config as any).requestDeadline = requestDeadline;
  
  // PHASE 1: Daily Cost Limit Check
  const { canProceed, remaining, currentCost } = checkDailyLimit();
  
  if (!canProceed) {
    console.error('🚨 DAILY COST LIMIT EXCEEDED');
    return new Response(JSON.stringify({
      success: false,
      error: 'Daily generation limit reached. Please try again tomorrow.',
      errorType: 'daily_limit_exceeded',
      metadata: {
        currentCost: currentCost.toFixed(4),
        dailyLimit: '5.00'
      }
    }), {
      status: 429,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
  
  console.log(`💰 Daily cost check: $${currentCost.toFixed(4)} / $5.00 (Remaining: $${remaining.toFixed(4)})`);
  
  // PHASE 2: Provider key check. Story text goes to Workers AI, then the paid OpenAI API
  // (../_shared/storyTextProvider.ts): at least one of them must have its secrets.
  const hasTextProvider = textChainConfigured((k) => Deno.env.get(k));

  if (!hasTextProvider) {
    console.error('❌ CRITICAL: no text provider key is set');
    await logStoryFailure({ stage: 'edge', errorType: 'api_key_missing', message: 'No text provider secrets are set (CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_WORKERS_AI_TOKEN, or OPENAI_API_KEY)', providerAttempts: [], sessionId: bundle?.sessionId ?? null, pageNumber: config?.pageNumber ?? null });
    return new Response(JSON.stringify({
      success: false,
      error: 'No story text provider key is configured. Please check Supabase secrets.',
      errorType: 'api_key_missing'
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
  
  try {
    // PRIORITY: Use expertGradeLevel or difficulty from config if provided
    let effectiveDifficulty: DifficultyLevel | ExpertGradeLevel;
    let expertGrade: ExpertGradeLevel | null = null;
    
    if (config.expertGradeLevel) {
      // Direct expert grade level passed from Netflix service
      expertGrade = config.expertGradeLevel as ExpertGradeLevel;
      effectiveDifficulty = expertGrade;
      console.log(`🎓 STREAMLINED: Using direct expert grade level: ${expertGrade}`);
    } else if (config.difficulty) {
      // Direct difficulty passed from Netflix service - CONVERT FRONTEND TO BACKEND
      const originalDifficulty = config.difficulty;
      
      // Clients send config.difficulty ALREADY converted to a backend value
      // (NetflixStyleStoryService, LiveGenerationService). Read it backend-first:
      // "beginner" is Pre-K/K here. Converting it again as a frontend value turned
      // every Pre-K/K story into a 1st–2nd grade ("easy") one. docs/reading-levels.md.
      effectiveDifficulty = DifficultyLevelMapper.fromBackendValue(originalDifficulty) ?? DifficultyLevelMapper.toBackend(originalDifficulty);
      
      console.log(`🔄 DIFFICULTY: "${originalDifficulty}" → "${effectiveDifficulty}" (backend)`);
      
      // BULLETPROOF GRADE NORMALIZATION: Try to normalize any grade format
      const normalizedGrade = normalizeGradeFormat(originalDifficulty);
      if (normalizedGrade) {
        expertGrade = normalizedGrade;
        console.log(`🎓 STREAMLINED: Normalized "${originalDifficulty}" → "${expertGrade}" (expert grade)`);
      } else {
        console.log(`📚 STREAMLINED: Using converted backend difficulty: ${effectiveDifficulty}`);
      }
    } else {
      // Fallback to system grade level mapping
      expertGrade = mapGradeToExpertLevel(bundle.systemSettings.gradeLevel);
      effectiveDifficulty = expertGrade || mapGradeLevelToDifficulty(bundle.systemSettings.gradeLevel);
      console.log(`🔄 STREAMLINED: Fallback mapping - Grade ${bundle.systemSettings.gradeLevel} → ${effectiveDifficulty}`);
    }
    
    // Extract userInfo from already-resolved bundle - MOVED UP before first use
    let userInfo = {};
    try {
      const matches = bundle.storyContent.match(/Character Info: ({.*})/);
      if (matches) {
        userInfo = JSON.parse(matches[1] ?? '{}');
        // Add avatar data from separate field (clean prompts) - FIXED STRUCTURE
        if (bundle.avatarData?.skinTone) {
          userInfo = { 
            ...userInfo, 
            avatar: { 
              skinTone: bundle.avatarData.skinTone, 
              type: (userInfo as any).avatar?.type || 'prefer-not-to-answer' 
            } 
          };
        }
      }
    } catch (e) {
      console.warn('Could not extract userInfo from bundle, using defaults');
    }

    // Phase 1: Check for cached user vocabulary before any database calls
    let userVocabularyCached = [];
    if (userInfo && (userInfo as any).id) {
      userVocabularyCached = getUserVocabularyCache((userInfo as any).id, (userInfo as any).childId);
      if (userVocabularyCached.length > 0) {
        console.log(`📚 Using cached user vocabulary: ${userVocabularyCached.length} words`);
      }
    }

    // BULLETPROOF PROMPT RESOLUTION: Multiple fallback layers prevent undefined crashes
    let promptConfig: any;
    
    console.log(`🔍 [DIFFICULTY-MAPPING] {
  original: "${config.difficulty || 'N/A'}",
  normalized: "${effectiveDifficulty}",
  expertGrade: ${expertGrade},
  isValidBackendLevel: ${DifficultyLevelMapper.isValidBackendLevel(effectiveDifficulty as string)}
}`);
    
    if (expertGrade) {
      // Try expert grade first
      promptConfig = getExpertStoryPrompt(expertGrade);
      console.log(`🎓 PROMPT_RESOLUTION: Expert grade "${expertGrade}" → ${promptConfig ? 'SUCCESS' : 'FAILED'}`);
    } else {
      // Use regular difficulty - now guaranteed to be backend format
      console.log(`📚 PROMPT_RESOLUTION: Attempting backend difficulty "${effectiveDifficulty}"`);
      promptConfig = getStoryPrompt(effectiveDifficulty as DifficultyLevel);
      console.log(`📚 PROMPT_RESOLUTION: Backend difficulty "${effectiveDifficulty}" → ${promptConfig ? 'SUCCESS' : 'FAILED'}`);
    }
    
    // ULTIMATE FALLBACK: Never allow undefined prompts
    if (!promptConfig || !promptConfig.systemPrompt) {
      console.error(`🚨 CRITICAL FALLBACK TRIGGERED: No valid prompt found for expertGrade="${expertGrade}", effectiveDifficulty="${effectiveDifficulty}"`);
      console.error(`🚨 FALLBACK CONTEXT:`, {
        originalConfigDifficulty: config.difficulty,
        convertedEffectiveDifficulty: effectiveDifficulty,
        configExpertGradeLevel: config.expertGradeLevel,
        bundleGradeLevel: bundle.systemSettings.gradeLevel,
        expertGrade,
        difficultyMappingUsed: config.difficulty ? `"${config.difficulty}" → "${effectiveDifficulty}"` : 'none'
      });
      
      promptConfig = getStoryPrompt('easy');
      console.log(`✅ EMERGENCY FALLBACK: Using "easy" difficulty as ultimate safety net`);
    }
    
    // Final safety check - this should NEVER fail after our fixes
    if (!promptConfig || !promptConfig.systemPrompt) {
      const errorMsg = 'CRITICAL: All prompt resolution methods failed - system integrity compromised';
      console.error(`🚨 ${errorMsg}`);
      throw new Error(errorMsg);
    }
    
    console.log(`✅ PROMPT_RESOLUTION: Final success - using prompt with systemPrompt length: ${promptConfig.systemPrompt.length}`);

    // Bundle already contains resolved natural language - use directly
    let finalSystemPrompt = promptConfig.systemPrompt;
    // Words from Reads at, themes from the real age: the THEMES line outranks "mature themes" (../_shared/grades.ts).
    finalSystemPrompt += audienceThemesForSystemPrompt(bundle.storyContent);
    let finalUserPrompt = bundle.storyContent;

    // Parse control line from bundle - Enhanced with fail-soft defaults
    let ctrlData = null;
    try {
      const ctrlMatch = bundle.storyContent.match(/<CTRL>(.*?)<\/CTRL>/);
      if (ctrlMatch) {
        ctrlData = JSON.parse(ctrlMatch[1] ?? 'null');
        console.log('🎭 Parsed voice control data:', ctrlData);
      }
    } catch (error) {
      console.warn('⚠️ Could not parse control data, using fail-soft defaults');
      
      // Fail-soft: Create minimal control data structure
      ctrlData = {
        vf: { id: 'neutral_v0', cad: 12, var: 3, fig: 0.45, hum: 0.5, warm: 0.85, nar: 'storybook' },
        iu: { mode: 'direct', rules: { u: { max: 4 }, c: { max: 3 }, a: { max: 2 }, f: { max: 1 }, h: { max: 1 } } },
        ah: { u: 0.8, c: 0.6, a: 0.5, f: 0.3, h: 0.4 }, // neutral affinity baseline
        themes: "AI_GENERATE_THEMES",
        level: effectiveDifficulty || 'medium'
      };
    }

    // Lean validation: ensure consistent data structure
    if (ctrlData?.iu) {
      // Handle legacy caps format (convert to rules)
      if (ctrlData.iu.caps && !ctrlData.iu.rules) {
        ctrlData.iu.rules = ctrlData.iu.caps;
        delete ctrlData.iu.caps;
        console.warn('🔄 Converted legacy iu.caps to iu.rules format');
      }
      
      // Ensure rules exist
      if (!ctrlData.iu.rules || typeof ctrlData.iu.rules !== 'object') {
        ctrlData.iu.rules = { u: { max: 4 }, c: { max: 3 }, a: { max: 2 }, f: { max: 1 }, h: { max: 1 } };
        console.warn('⚠️ Missing iu.rules, using defaults');
      }
    }

    // Helper function to safely format themes data
    function formatThemesForDisplay(themes: any): string {
      if (!themes) return ''; // Silent fail - let AI decide
      if (Array.isArray(themes)) return themes.join(', ');
      if (typeof themes === 'object') {
        const allThemes = [
          ...(themes.primary || []),
          ...(themes.setting || []),
          ...(themes.characters || [])
        ];
        return allThemes.join(', ');
      }
      if (typeof themes === 'string') return themes;
      return ''; // Any other case - silent fail
    }

    // Add fail-soft instructions to system prompt
    if (ctrlData) {
      finalSystemPrompt += `\n\nCONTROL PARAMETERS: ${JSON.stringify(ctrlData)}
- Voice characteristics: ${ctrlData.vf?.nar || 'storybook'} narrative style
- Input integration mode: ${ctrlData.iu?.mode || 'direct'}
- Affinity hints: ${JSON.stringify(ctrlData.ah || {})} (prioritize high-scoring inputs)
- Input usage rules: ${JSON.stringify(ctrlData.iu || {})} (max mentions per input type - NOT character limits)
- Theme focus: ${formatThemesForDisplay(ctrlData.themes) || 'let AI decide'}
- Level: ${ctrlData.level || 'medium'}`;
    }

    finalSystemPrompt += `\n\nUSER INPUT INTEGRATION RULES:
• NEVER truncate or abbreviate user names, foods, hobbies, animals, or colors
• Use complete user inputs as provided (e.g., "Alexandria" not "Alex", "pizza" not "p")
• maxUses values control story mentions only (how many times to weave input into narrative)
• minGaps values control spacing (minimum pages/beats between mentions)
• mode: "direct" = explicit mentions, "subtle" = woven naturally into context

FAIL-SOFT RULES:
- If CTRL data is missing or minimal, choose reasonable defaults and continue
- Never reference missing information or apologize for limitations
- Always produce a complete story regardless of input quality
- Use provided user inputs only if they exist, otherwise omit gracefully
- Default to gentle, age-appropriate themes if none specified`;

    finalSystemPrompt += `\n\nCULTURAL INTEGRATION:
• Use getCulturalContext() when character names, foods, or celebrations are needed
• Select elements that enhance story authenticity - don't force inclusion
• Blend cultural details naturally into narrative flow
• Respect cultural accuracy and avoid stereotypes`;
    
    // Add available functions to system prompt
    finalSystemPrompt += `\n\nAVAILABLE FUNCTIONS:
- getCulturalContext(userInfo) - Fetch culturally relevant character names, foods, and celebrations when needed`;
    
    // CONTINUATION MODE: Enhanced continuation instructions for premium live generation
    if (config.existingStory) {
      console.log('🔄 STREAMLINED: Applying enhanced continuation-specific prompt instructions');
      console.log('🔄 STREAMLINED: Session details:', {
        sessionId: bundle.sessionId,
        sessionType: config.sessionType,
        pageNumber: config.pageNumber,
        existingStoryLength: config.existingStory.length,
        isEndingPage: config.isEndingPage
      });
      
      const continuationInstructions = `

CONTINUATION INSTRUCTIONS (Premium Live Mode):
This is a continuing story session. Pick up seamlessly where the previous page ended.

ANTI-RESTART GUARDRAILS:
- Do not restart the scene or re-introduce the protagonist
- Do not begin with a recap or formulaic openings like "As [Name] remained..." or "[Name] stood..."
- Continue the exact scene and respond to the last line of the prior page
- Vary your opening sentence structure; do not reuse prior opening phrases
- Build forward momentum naturally without meta "to be continued" signals

NARRATIVE CONTINUITY:
- Preserve established characters, personalities, relationships, and story state
- Maintain setting, tone, voice, and plot arcs
- Honor conflicts, mysteries, and story threads already set up
- Continue character development trajectories

NEVER-ENDING STORY MODE:
- NEVER conclude the story unless config.isEndingPage is explicitly true
- Always assume the story continues beyond this page
- Use gentle hooks, twists, pauses, and continuation beats as natural momentum (per voice catalog guidance)
- Introduce plot developments that sustain long-term storytelling
- Build character growth opportunities across multiple pages

PAGE COMPLETION RULES:
1. Always write complete sentences with proper punctuation (. ! ?)
2. End each page with proper punctuation (. ! ?)
3. If you reach your target length mid-sentence, COMPLETE that sentence before stopping
4. Each output is ONE PAGE of a never-ending multi-page story
5. Never conclude the story unless explicitly requested with config.isEndingPage=true

CONTINUATION DIRECTIVE:
This is page ${config.pageNumber || 1} of an ongoing story. The previous page's content has been provided in the conversation history above. Continue naturally from where you left off, maintaining consistency and forward momentum.`;
      
      finalSystemPrompt += '\n\n' + continuationInstructions;
      
      // Add session-specific debugging for continuation context
      console.log('🔄 STREAMLINED: Continuation context prepared for session:', bundle.sessionId);
    }
    
    // REPAIR MODE: Enhance prompts with repair-specific instructions
    if (config.sessionType === 'repair' && config.originalContent && config.repairReasons) {
      console.log('🔧 STREAMLINED: Applying repair-specific prompt enhancements');
      
      const repairInstructions = `
REPAIR REQUEST (Attempt ${config.repairAttempt || 1}):
The following content had these issues: ${config.repairReasons.join(', ')}

ORIGINAL CONTENT TO REPAIR:
${config.originalContent.join(' ')}

REPAIR INSTRUCTIONS:
- Fix vocabulary that's too advanced or inappropriate
- Ensure appropriate content length
- Maintain story coherence and age-appropriate language
- Keep the same characters and core narrative
- Address the specific issues mentioned above

Generate a corrected version that addresses these issues while keeping the story engaging.`;
      
      finalSystemPrompt += '\n\n' + repairInstructions;
      finalUserPrompt = bundle.storyContent + '\n\nPlease repair the content based on the instructions above.';
    }
    
    // WHOLE STORY (guest): a set number of pages, then stop. The level prompts say
    // "continue indefinitely", so every model ran to its token budget and was
    // rejected as cut off; no guest got a story (27 Oct 2026).
    if (config.sessionType !== 'premium') {
      const pagesWanted = Math.max(6, Math.min(12, getExpectedPages(effectiveDifficulty as any) || 8));
      const storyGrade = readsAtGradeOf(userInfo, expertGrade, effectiveDifficulty);
      finalSystemPrompt += `\n\nWHOLE STORY (this overrides "continue indefinitely" above): write exactly ${pagesWanted} pages, each separated by *** on its own line, then STOP. Do not write more pages. The story does not end; the last page closes with a gentle hook.`;
      // The page length is the reader's grade (../_shared/grades.ts), not the level prompt's token count.
      finalSystemPrompt += ` Each page: ${gradeProfile(storyGrade)?.wordsPerPage ?? '20-40 words per page'}, never fewer than ${minWordsForGrade(storyGrade)} words.`;
    }

    // LIVE PAGE: one page at the reader's grade length, new text, an ending when asked
    // (../_shared/livePage.ts). The level prompts ask for many short *** pages; a live
    // call shows one, so without this a 2nd grader got a 12-word page.
    if (config.sessionType === 'premium') {
      const pageGrade = readsAtGradeOf(userInfo, expertGrade, effectiveDifficulty);
      finalSystemPrompt += livePageInstruction(pageGrade, { ending: !!config.isEndingPage });
      finalSystemPrompt += endingKindInstruction(endingKind);
      if (!config.isEndingPage) finalSystemPrompt += storyChoiceInstruction(pageGrade);
      if (typeof config.selectedChoice === 'string' && config.selectedChoice.trim()) {
        finalUserPrompt += `\nThe reader chose this next action (story direction only): ${JSON.stringify(config.selectedChoice.slice(0, 200))}. Make this action happen on the next page. Keep the story going.`;
      }
    }

    const aiPrompt = {
      systemPrompt: finalSystemPrompt,
      userPrompt: finalUserPrompt // Already resolved by 4-tier system or enhanced for repair
    };
    
    // Generate story text (Workers AI, then OpenAI) - pass the effective grade level for token calculation
    const effectiveGradeLevel = expertGrade ? 
      (parseInt(expertGrade.replace('grade', '')) || bundle.systemSettings.gradeLevel) : 
      bundle.systemSettings.gradeLevel;
    
    // Use service-aware token limits based on difficulty and service type
    const generated = await generateStoryText(aiPrompt, effectiveGradeLevel, userInfo, undefined, effectiveDifficulty, config, bundle.sessionId, bundle);

    let storyText = generated.text;
    const choices = config.sessionType === 'premium' && !config.isEndingPage ? generated.choices : undefined;

    // Soft grade-word rule (../_shared/gradeWordRule.ts): a page below its grade's share
    // of grade-level words is rewritten ONCE and the better version kept. It never
    // throws and never fails the story; the measured shares are logged.
    const readsAt = readsAtGradeOf(userInfo, expertGrade, effectiveDifficulty);
    let gradeWordReport = null;
    if (readsAt) {
      try {
        const ruled = await applyGradeWordRule(storyText, readsAt, rewritePageWithProvider(userInfo, requestDeadline, minWordsForGrade(readsAt)), storySeedOf(bundle.sessionId));
        storyText = ruled.text;
        gradeWordReport = ruled.report;
        void logGradeWordShare(ruled.report, bundle.sessionId ?? null, config?.pageNumber ?? null);
      } catch (ruleError) {
        console.warn('⚠️ Grade-word rule skipped:', safeErrorMessage(ruleError));
      }
    }
    
    // PHASE 5: Bulk Story Processing - Apply validation, grammar, placeholders to ENTIRE story ONCE
    // Compute validation level first
    const validationLevel = expertGrade ? 
      mapDifficultyToLevel(expertGrade) : 
      mapDifficultyToLevel(effectiveDifficulty as DifficultyLevel);
    
    // Step 1: Apply UnifiedValidator to entire story with actual token budget
    const actualTokenBudget = effectiveDifficulty ? getServiceAwareTokenLimit(effectiveDifficulty, config) : getServiceSpecificFallback(config);
    const validationConfig: ValidationConfig = {
      mode: config.sessionType === 'free' ? 'guest' : 'live',
      level: validationLevel,
      userLanguage: 'en',
      actualTokenBudget,
      retryAttempt: config.repairAttempt || 0,
      isEndingPage: config.isEndingPage || false
    };
    
    console.log(`🔍 Validation Config: mode=${validationConfig.mode}, actualTokenBudget=${actualTokenBudget}, retryAttempt=${config.repairAttempt || 0}`);
    
    const validationResult = UnifiedValidator.validateContent(storyText, validationConfig);
    
    // Detect service type for proper page parsing
    const serviceType = getServiceType(config);
    console.log(`🎯 Service Type Detected: ${serviceType}`);
    
    // NETFLIX INTEGRATION: Apply Netflix-specific page validation for free users
    if (config.sessionType === 'free' && serviceType === 'netflix') {
      console.log('🎬 NETFLIX VALIDATION: Applying 6-page minimum for guest users');
      const { validateNetflixStoryWithPageMinimum } = await import('../_shared/netflix-page-validation.ts');
      
      // Parse initial pages for Netflix validation
      const initialPages = sharedParseIntoPages(storyText, validationLevel, serviceType);
      
      const netflixValidation = validateNetflixStoryWithPageMinimum(
        storyText,
        validationLevel,
        initialPages
      );
      
      console.log(`🎬 NETFLIX RESULT:`, {
        isValid: netflixValidation.isValid,
        pageCount: netflixValidation.pages.length,
        wasForceSplit: netflixValidation.wasForceSplit,
        wordCountBypassed: netflixValidation.wordCountBypassed,
        reason: netflixValidation.reason
      });
      
      // Use Netflix-validated pages for subsequent processing
      if (netflixValidation.isValid) {
        // Apply placeholder resolution to Netflix-validated content
        const userInfoWithName = { ...userInfo, name: (userInfo as any).name || 'Child' };
        const placeholderResolved = resolveAllPlaceholders(storyText, { userInfo: userInfoWithName });
        
        return new Response(JSON.stringify({
          success: true,
          story: placeholderResolved,
          pages: netflixValidation.pages,
          vocabCompliance: 0.85, // Default for force-split scenarios
          metadata: {
            processingMode: 'netflix-validated',
            endingKind,
            servedBy: servedBy(), // which tier and model wrote it (../_shared/storyTextProvider.ts)
            gradeLevel: bundle.systemSettings.gradeLevel,
            netflixValidation: {
              wasForceSplit: netflixValidation.wasForceSplit,
              wordCountBypassed: netflixValidation.wordCountBypassed,
              originalPageCount: initialPages.length,
              finalPageCount: netflixValidation.pages.length
            }
          }
        }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }
    
    // Check if validation requires retry with hints
    if (validationResult.decision === 'RETRY_WITH_HINT' && (config.repairAttempt || 0) < 2) {
      console.log(`🔄 RETRY WITH HINT: Validation suggests retry (attempt ${(config.repairAttempt || 0) + 1})`);
      console.log('Validation hints:', validationResult.hints);
      
      // Append hints to the AI prompt and retry generation
      const hintsText = validationResult.hints ? 
        '\n\nIMPORTANT REQUIREMENTS:\n' + validationResult.hints.join('\n') : '';
      
      const retryPrompt = {
        systemPrompt: aiPrompt.systemPrompt + hintsText,
        userPrompt: aiPrompt.userPrompt + hintsText
      };
      
      // Retry with updated config
      const retryConfig = {
        ...config,
        repairAttempt: (config.repairAttempt || 0) + 1
      };
      
      console.log(`🔄 Retrying generation with hints (attempt ${retryConfig.repairAttempt})`);
      const retryGenerated = await generateStoryText(retryPrompt, effectiveGradeLevel, userInfo, undefined, effectiveDifficulty, retryConfig, bundle.sessionId, bundle);
      
      const retryStoryText = retryGenerated.text;

      // Validate the retry result
      const retryValidationResult = UnifiedValidator.validateContent(retryStoryText, {
        ...validationConfig,
        retryAttempt: retryConfig.repairAttempt,
        isEndingPage: config.isEndingPage || false
      });
      
      if (retryValidationResult.decision === 'ACCEPT' || retryValidationResult.decision === 'REPAIR_AND_SPLIT') {
        console.log(`✅ Retry successful with decision: ${retryValidationResult.decision}`);
        // Use the retry result with proper service detection
        const userInfoWithName = { ...userInfo, name: (userInfo as any).name || 'Child' };
        const retryPlaceholderResolved = withClosingLine(resolveAllPlaceholders(retryStoryText, { userInfo: userInfoWithName }), endingKind);
        const retryPages = sharedParseIntoPages(retryPlaceholderResolved, validationLevel, serviceType);
        
        // Calculate educational standards compliance for retry result
        let retryVocabCompliance = 1.0;
        try {
          // Use modern complexity analysis instead of static word matching
          retryVocabCompliance = calculateEducationalCompliance(retryPlaceholderResolved, effectiveGradeLevel);
        } catch (error) {
          // Silent fallback to high compliance
          retryVocabCompliance = 0.9;
        }
        
        return new Response(JSON.stringify({
          success: true,
          story: retryPlaceholderResolved,
          pages: retryPages,
          choices: config.sessionType === 'premium' && !config.isEndingPage ? retryGenerated.choices : undefined,
          vocabCompliance: retryVocabCompliance,
          metadata: {
            processingMode: 'retry-with-hints',
            endingKind,
            servedBy: servedBy(), // which tier and model wrote it (../_shared/storyTextProvider.ts)
            gradeLevel: bundle.systemSettings.gradeLevel,
            vocabularyCompliance: retryVocabCompliance,
            retryAttempt: retryConfig.repairAttempt,
            originalValidationDecision: validationResult.decision,
            retryValidationDecision: retryValidationResult.decision
          }
        }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      } else {
        console.log(`⚠️ Retry still failed with decision: ${retryValidationResult.decision}, proceeding with original`);
        // Fall through to use original result with any available fixes
      }
    }
    
    // Step 2: Apply placeholder resolution to entire story ONCE (grammar processing moved to process-story-content)
    const userInfoWithName = { ...userInfo, name: (userInfo as any).name || 'Child' };
    const placeholderResolved = withClosingLine(resolveAllPlaceholders(storyText, { userInfo: userInfoWithName }), endingKind);
    
    // Step 4: THEN parse into pages using shared validation utilities with service detection
    const pages = sharedParseIntoPages(placeholderResolved, validationLevel, serviceType);
    
    // Calculate educational standards compliance
    let vocabCompliance = 1.0;
    try {
      // Use modern complexity analysis instead of static word matching
      vocabCompliance = calculateEducationalCompliance(placeholderResolved, effectiveGradeLevel);
    } catch (error) {
      // Silent fallback to high compliance
      vocabCompliance = 0.9;
    }
    
    // Return streamlined response with bulk-processed story
    return new Response(JSON.stringify({
      success: true,
      story: placeholderResolved,
      pages: pages, // Use bulk-processed pages
      choices,
      vocabCompliance,
      metadata: {
        processingMode: 'streamlined-bulk',
        endingKind,
            servedBy: servedBy(), // which tier and model wrote it (../_shared/storyTextProvider.ts)
        gradeLevel: bundle.systemSettings.gradeLevel,
        vocabularyCompliance: vocabCompliance,
        gradeWordShare: gradeWordReport
      }
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
    
  } catch (error) {
    console.error('❌ STREAMLINED: Generation failed:', error);
    
    // Enhanced error categorization
    let errorType = 'unknown_error';
    let userMessage = 'Story generation failed';
    
    if (error instanceof Error) {
      const errorMessage = safeErrorMessage(error).toLowerCase();
      if (errorMessage.includes('api key') || errorMessage.includes('unauthorized')) {
        errorType = 'api_key_error';
        userMessage = 'AI service authentication failed. Please try again.';
      } else if (errorMessage.includes('rate limit') || errorMessage.includes('quota')) {
        errorType = 'rate_limit_error';
        userMessage = 'AI service is busy. Please try again in a moment.';
      } else if (errorMessage.includes('model') || errorMessage.includes('availability')) {
        errorType = 'model_unavailable';
        userMessage = 'AI model temporarily unavailable. Please try again.';
      } else if (errorMessage.includes('all ai generation attempts failed')) {
        errorType = 'ai_generation_failed';
        userMessage = 'AI generation failed after multiple attempts. Please try again.';
      }
    }
    
    // Every failed story is written down server-side (story_generation_failures),
    // so Backup Mode in a family's browser is never invisible to us.
    const providerAttempts = lastProviderAttempts();
    await logStoryFailure({
      stage: 'edge',
      errorType,
      message: safeErrorMessage(error),
      providerAttempts,
      sessionId: requestBody?.bundle?.sessionId ?? requestBody?.config?.sessionId ?? null,
      pageNumber: requestBody?.config?.pageNumber ?? null,
    });

    return new Response(JSON.stringify({
      success: false,
      error: userMessage,
      errorType,
      providerAttempts: providerAttempts.map((a) => ({ provider: a.provider, status: a.status }))
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
}

function mapGradeLevelToDifficulty(gradeLevel: number): DifficultyLevel {
  const mappings: Record<number, DifficultyLevel> = {
    0: 'beginner',  // pre-reader (frontend)
    1: 'easy',      // beginner (frontend)  
    2: 'medium',    // developing (frontend)
    3: 'hard',      // independent (frontend)
  };
  
  const result = mappings[gradeLevel] || 'expert';
  console.log(`🔄 Grade Level Fallback Mapping: Grade ${gradeLevel} → "${result}" (backend difficulty)`);
  
  return result;
}

/**
 * Get per-page token limits directly from system prompts - SINGLE SOURCE OF TRUTH
 */
function getPerPageTokenLimitLocal(difficulty: DifficultyLevel | ExpertGradeLevel): number {
  try {
    // Ensure we're working with backend difficulty values only
    let backendDifficulty = difficulty;
    if (!DifficultyLevelMapper.isValidBackendLevel(difficulty as string)) {
      backendDifficulty = DifficultyLevelMapper.toBackend(difficulty as string);
      console.log(`🔄 Token Limit Conversion: "${difficulty}" → "${backendDifficulty}"`);
    }
    
    // Import the function from storyPrompts and call it
    const tokenLimit = getPerPageTokenLimit(backendDifficulty);
    console.log(`📊 Token Limit for "${backendDifficulty}": ${tokenLimit}`);
    return tokenLimit;
  } catch (error) {
    console.error(`❌ Failed to get per-page token limit for ${difficulty}:`, error);
    // Fallback to known values from system prompts
    const fallbacks: Record<string, number> = {
      'beginner': 15,  // Level0: "15 tokens per page"
      'easy': 60,      // Level1: "60 tokens per page"
      'medium': 75,    // Level2: "75 tokens per page" - FIXED from 250
      'hard': 120,     // Level3: "120 tokens per page" - FIXED from 350
      'expert': 180,   // Level4: "180 tokens per page" - FIXED from 500
      'grade6': 350,   // Grade6: "350 tokens per page" - FIXED from 500
      'grade7': 350,   // Grade7: "350 tokens per page" - FIXED from 500
      'grade8': 350,   // Grade8: "350 tokens per page" - FIXED from 500
      'grade9': 350,   // Grade9: "350 tokens per page" - FIXED from 500
      'grade10': 350,  // Grade10: "350 tokens per page" - FIXED from 500
    };
    return fallbacks[difficulty] || 350;
  }
}

/**
 * Get Netflix token limits (full story) = per-page × expected pages
 */
function getNetflixTokenLimit(difficulty: DifficultyLevel | ExpertGradeLevel): number {
  const perPageTokens = getPerPageTokenLimitLocal(difficulty);
  const expectedPages = getExpectedPages(difficulty);
  const netflixLimit = perPageTokens * expectedPages;
  
  console.log(`📚 Netflix token limit for ${difficulty}: ${perPageTokens}/page × ${expectedPages} pages = ${netflixLimit} tokens`);
  return netflixLimit;
}

/**
 * Get Live token limits (single page) = per-page limit only
 */
function getLiveTokenLimit(difficulty: DifficultyLevel | ExpertGradeLevel): number {
  const liveLimit = getPerPageTokenLimitLocal(difficulty);
  
  console.log(`📄 Live token limit for ${difficulty}: ${liveLimit} tokens per page`);
  return liveLimit;
}

/**
 * Service-specific fallback token limits
 */
function getServiceSpecificFallback(config?: StreamlinedConfig): number {
  const isLiveGeneration = config?.sessionType === 'premium';
  return isLiveGeneration ? 350 : 1500; // Live: 350 (single page), Netflix: 1500 (multiple pages)
}

/**
 * Determine service type based on config
 */
function getServiceType(config?: StreamlinedConfig): 'netflix' | 'live' {
  // Netflix service: Guest users (sessionType: 'free') get full stories
  // Live service: Premium users (sessionType: 'premium') get page-by-page generation
  
  const isLiveGeneration = config?.sessionType === 'premium';
  const serviceType = isLiveGeneration ? 'live' : 'netflix';
  
  console.log(`🎯 Service Type Detection:`, {
    sessionType: config?.sessionType,
    pageNumber: config?.pageNumber,
    hasExistingStory: !!config?.existingStory,
    isLiveGeneration,
    detectedService: serviceType
  });
  
  return serviceType;
}

/**
 * Service-aware token limit function - detects Netflix vs Live automatically
 */
function getServiceAwareTokenLimit(difficulty: DifficultyLevel | ExpertGradeLevel, config?: StreamlinedConfig): number {
  // Simplified service detection logic
  const isLiveGeneration = config?.sessionType === 'premium';
  const isNetflixGeneration = config?.sessionType === 'free';
  
  console.log(`🎯 Service Detection: sessionType=${config?.sessionType}, pageNumber=${config?.pageNumber}, hasExistingStory=${!!config?.existingStory}`);
  console.log(`🎯 Service Decision: isLive=${isLiveGeneration}, isNetflix=${isNetflixGeneration}`);
  
  if (isLiveGeneration) {
    const limit = getLiveTokenLimit(difficulty);
    console.log(`📄 Using Live token limit: ${limit}`);
    return limit;
  } else {
    const limit = getNetflixTokenLimit(difficulty);
    console.log(`📺 Using Netflix token limit: ${limit}`);
    return limit;
  }
}

async function generateStoryText(prompt: { systemPrompt: string; userPrompt: string }, gradeLevel: number, userInfo?: any, customTokenLimit?: number, difficulty?: DifficultyLevel | ExpertGradeLevel, config?: StreamlinedConfig, sessionId?: string, bundleForDebug?: any): Promise<{ text: string; choices?: StoryChoices }> {
  // Protected token limit calculation with service-specific fallbacks
  let maxTokens: number;
  try {
    maxTokens = customTokenLimit || (difficulty ? getServiceAwareTokenLimit(difficulty, config) : getServiceSpecificFallback(config));
  } catch (tokenError) {
    console.warn('⚠️ Token limit calculation failed, using service-specific fallback:', safeErrorMessage(tokenError));
    maxTokens = getServiceSpecificFallback(config);
  }

  // A whole guest story gets room for all its pages at the grade's length; the level
  // prompts' "15 tokens per page" left 180 tokens for 12 pages.
  const isWholeStory = config?.sessionType !== 'premium';
  if (isWholeStory) {
    const maxWords = Number(gradeProfile(readsAtGradeOf(userInfo, difficulty, difficulty))?.wordsPerPage.match(/(\d+)\s*[-–]\s*(\d+)/)?.[2] ?? 50);
    const pages = Math.max(6, Math.min(12, getExpectedPages(difficulty as any) || 8));
    maxTokens = Math.max(maxTokens, Math.ceil((maxWords * 1.6 + 15) * pages));
  }
  const requestDeadline: number | undefined = (config as any)?.requestDeadline;

  // The reader's grade sets the page floor and the live page's token budget
  // (../_shared/livePage.ts, ../_shared/grades.ts minWordsPerPage).
  const isLivePage = config?.sessionType === 'premium';
  const pageGrade = readsAtGradeOf(userInfo, difficulty, difficulty);
  const minWords = minWordsForGrade(pageGrade);
  if (isLivePage) maxTokens = Math.max(maxTokens, livePageTokenBudget(pageGrade)) + (config?.isEndingPage ? 0 : 120);
  const previousPages = config?.existingStory ?? '';
  
  const apiKey = Deno.env.get('OPENAI_API_KEY');
  
  // Enhanced avatar processing using StaticDataCache - UNIVERSAL coverage
  let enhancedUserPrompt = prompt.userPrompt;
  
  // Phase 3: Vocabulary Caching Integration - Inject cached vocabulary BEFORE generation
  const enhancedPromptWithVocabulary = preprocessVocabularyFromCache(enhancedUserPrompt, readsAtGradeOf(userInfo, difficulty, difficulty), storySeedOf(sessionId));
  enhancedUserPrompt = enhancedPromptWithVocabulary.prompt;
  const vocabCachePerformance = enhancedPromptWithVocabulary.performance;
  
  try {
    // Use userInfo which already contains avatar data from bundle
    const completeAvatarInfo = userInfo;
    // `bundle` is not in scope here (it lives in handleStreamlinedGeneration): the
    // ReferenceError was swallowed below, so hair colour and pronouns never reached the prompt.
    const avatarInfo = processAvatarIdentityFromCache(completeAvatarInfo, sessionId);
    
    // The words and the pictures describe one child: the same look, from the same settings.
    const reader = userInfo as { name?: string; age?: number; nativeLanguage?: string; favoriteColor?: string; avatarType?: string; avatar?: { skinTone?: string; type?: string } };
    if (reader.name) {
      const look = childLook({ ...reader, avatar: { skinTone: reader.avatar?.skinTone, type: reader.avatarType || reader.avatar?.type } });
      enhancedUserPrompt += `\nPhysical description (if you describe ${reader.name}'s hair or clothes, use exactly this): ${reader.name} has ${look.hair} and wears ${look.outfit}.`;
    }
    
    // Universal gender/pronoun enhancement  
    if (avatarInfo && avatarInfo.completeGenderInfo && avatarInfo.name) {
      enhancedUserPrompt += `\nCharacter pronouns: ${avatarInfo.name} is a ${avatarInfo.completeGenderInfo}.`;
    }
    
    // Add clear directives for AI story creation
    enhancedUserPrompt += `\n\nCREATIVE Suggestions (guidelines, not hard rules):
- Weave in user preferences naturally:
  - favoriteColor → objects, clothing, scenery, atmosphere
  - favoriteAnimal → companion, helper, or encountered character
  - hobbies/skills → problem-solving, challenges, abilities
  - favoriteFood → meals, discoveries, celebrations
- Subtly reflect cultural background: You have access to getCulturalContext() function for authentic cultural elements. Use as background details only - never stereotypical or plot-central. Frequency: 1-2 brief mentions maximum per story.
- Use natural storytelling flow with engaging openings, smooth transitions, and satisfying conclusions.

- Use vocabulary integration liberally.`;
    
  } catch (avatarError) {
    console.warn('⚠️ Avatar processing failed:', safeErrorMessage(avatarError));
  }

  // No cache for story text (27 Oct 2026). The old last-known-good cache keyed a page by
  // page number and level ONLY (UniversalLKGCache.createRequestHash ignores sessionId and
  // storyContent), so one child's page could be served to another, and a page could come
  // back again. Every page is written fresh. Guard: src/test/guards/live-page.test.ts.

  // Enhanced AI Generation with Intelligent Circuit Breaker
  let storyText = '';
  let pageChoices: StoryChoices | undefined;
  let attempt = 1;
  // Practice words: one retry when the answer leaves some out; its text is kept as a last resort.
  let practiceRetried = false;
  let practiceFallbackText = '';
  let currentModelIndex = 0;
  let retriesOnCurrentModel = 0;
  const maxRetriesPerModel = 2;
  const startTime = Date.now(); // Track processing time
  let currentModel: any; // Define currentModel in function scope for debug logging
  
  // Protected expert detection and model chain initialization
  let isExpertLevel: boolean;
  let modelProgression: any[];
  let systemSettings: any;
  let maxAttempts: number;
  
  try {
    isExpertLevel = expertGradeForGrade(gradeLevel) !== null; // 6th–10th, ../_shared/grades.ts
    modelProgression = getModelChainOptimized(isExpertLevel);
    systemSettings = getSystemSettings();
    maxAttempts = safePropertyAccess(systemSettings, 'maxAttempts', { expert: 6, regular: 3 })[isExpertLevel ? 'expert' : 'regular'];
  } catch (initError) {
    console.warn('⚠️ Model chain initialization failed, using defaults:', safeErrorMessage(initError));
    isExpertLevel = expertGradeForGrade(gradeLevel) !== null; // 6th–10th, ../_shared/grades.ts
    modelProgression = [{ name: 'gpt-5-2025-08-07', description: 'Primary Model', paramName: 'max_completion_tokens', supportsTemperature: false }];
    systemSettings = { baseInstructions: '\n\nGenerate high-quality, age-appropriate story content.' };
    maxAttempts = isExpertLevel ? 6 : 3;
  }
  
  console.log(`🎯 Intelligent Circuit Breaker: ${isExpertLevel ? 'EXPERT' : 'REGULAR'} mode - ${maxAttempts} attempts available`);
  
  const baseInstructions = safePropertyAccess(systemSettings, 'baseInstructions', '\n\nGenerate high-quality, age-appropriate story content.');

  while (attempt <= maxAttempts && !storyText) {
    try {
      // Protected model access with bounds checking
      currentModel = currentModelIndex < modelProgression.length 
        ? safeModelAccess(modelProgression[currentModelIndex])
        : { name: 'gpt-5-2025-08-07', description: 'Fallback Model', paramName: 'max_completion_tokens', supportsTemperature: false };
      
      console.log(`🤖 AI Attempt ${attempt}/${maxAttempts} using ${currentModel.name} (${currentModel.description}) - Model ${currentModelIndex + 1}/${modelProgression.length}, Retry ${retriesOnCurrentModel + 1}/${maxRetriesPerModel}:`, { 
        gradeLevel,
        tokenBudget: maxTokens,
        qualityFirst: attempt === 1,
        hasTargetVocabulary: enhancedUserPrompt.includes('Priority vocabulary')
      });
      
      // Attempt 1: Base prompt + complete instructions
      // Attempt 2: Same complete instructions + reliability emphasis
      // The last page of a live story. The shared block above says "never conclude", and the
      // continue message asks for the next action, so an ending page got one more page.
      const lastPage = config?.sessionType === 'premium' && !!config?.isEndingPage;
      let enhancedSystemPrompt = prompt.systemPrompt + (lastPage ? '' : baseInstructions);
      let finalUserPrompt = enhancedUserPrompt;
      
      // Progressive retry enhancement with *** reminders based on attempt number
      if (isExpertLevel) {
        if (attempt === 2) {
          enhancedSystemPrompt += `\n\nQUALITY ENHANCEMENT: Second attempt with intelligent model - focus on sophisticated narrative structure and advanced vocabulary integration.`;
        } else if (attempt >= 3) {
          enhancedSystemPrompt += `\n\nRELIABILITY EMPHASIS: Attempt ${attempt}/${maxAttempts} - prioritize completion and reliability while maintaining quality. Generate any engaging story content that meets the requirements above.`;
          finalUserPrompt += ` Create engaging story with natural flow and clear narrative structure. Include all target vocabulary naturally.`;
        }
      } else if (attempt === 2) {
        enhancedSystemPrompt += `\n\nRELIABILITY EMPHASIS: Final attempt before template fallback - prioritize completion and reliability. Generate any engaging story content that meets the requirements above.`;
        finalUserPrompt += ` Create any engaging story with natural flow and clear narrative structure. Include all target vocabulary naturally.`;
      }
      
      // Protected API call with correct model parameters and enhanced logging
      const apiBody: any = {
        model: safePropertyAccess(currentModel, 'name', 'gpt-5-2025-08-07'),
        messages: [
          { role: 'system', content: enhancedSystemPrompt },
          { role: 'user', content: finalUserPrompt },
          // Multi-turn conversation for continuation pages
          ...(config?.existingStory ? [
            { role: 'assistant', content: config.existingStory },
            { role: 'user', content: lastPage
              ? lastPageMessage(config.endingKind)
              : 'Continue the story from where you left off. If the last sentence was incomplete, complete it first, then continue naturally with the next action.' }
          ] : [])
        ]
      };
      
  // PHASE 3: Enhanced token limits with reasoning overhead for newer models
  try {
    const paramName = safePropertyAccess(currentModel, 'paramName', 'max_completion_tokens');
    let adjustedTokens = Math.min(maxTokens, 100000); // Base limit
    
    apiBody[paramName] = adjustedTokens;
    console.log(`🎯 Service-Aware Token Limit: ${apiBody[paramName]} (${difficulty ? `${difficulty} - ${config?.pageNumber ? 'Live' : 'Netflix'}` : `grade ${gradeLevel}`})`);
  } catch (paramError) {
    console.warn('⚠️ Parameter assignment failed, using default:', safeErrorMessage(paramError));
    apiBody.max_completion_tokens = Math.min(maxTokens, 100000);
  }
      
      // Add temperature for legacy models that support it
      if (safePropertyAccess(currentModel, 'supportsTemperature', false)) {
        apiBody.temperature = 0.8;
      }
      
      console.log(`🔍 API Request attempt ${attempt}:`, {
        model: currentModel.name,
        tokenValidation: 'DISABLED',
        supportsTemperature: !!currentModel.supportsTemperature,
        promptLength: enhancedSystemPrompt.length + finalUserPrompt.length,
        note: 'Service-aware token limits applied - Netflix (full story) vs Live (per page)'
      });
      
      // PHASE 1B: Wrap the text call with request deduplication
      const dedupKey = RequestDeduplicator.createKey({
        functionName: 'generate-adaptive-story',
        sessionId: sessionId || 'unknown',
        pageNumber: config?.pageNumber || 1,
        content: enhancedUserPrompt.substring(0, 100)
      });
      
      const response = await RequestDeduplicator.deduplicate(
        dedupKey,
        async () => {
          // Workers AI, then the paid OpenAI API (../_shared/storyTextProvider.ts); the child's name is
          // masked before it leaves and put back in the returned text.
          const sent = await chatCompletionWithFallback(apiBody, {
            privateNames: [userInfo?.name, userInfo?.displayName],
            // Only real story text reaches a page: no planning text, nothing cut off (../_shared/storyOutputCheck.ts).
            // A whole story cut by the budget keeps its complete pages.
            // Live: long enough for the grade, no repeated sentence, not a copy of the
            // story so far (../_shared/livePage.ts). Whole story: the same, averaged.
            accept: (text, finishReason) => isWholeStory
              ? (wholeStoryTextProblem(text, finishReason) ?? wholeStoryProblem(finishReason === 'length' ? (completePagesOf(text) ?? text) : text, null, minWords))
              : livePageProblem(parseStoryChoices(text, pageGrade).text, finishReason, { minWords, previous: previousPages, maxSentenceWords: maxSentenceWordsForGrade(pageGrade) }),
            deadline: requestDeadline,
          });
          const rejected = sent.attempts.filter((a) => (a.error ?? '').startsWith('rejected:'));
          if (rejected.length) {
            // Fire-and-forget: which model wrote something unusable, and why.
            logStoryFailure({ stage: 'edge', errorType: 'output_rejected', message: rejected.map((a) => `${a.model}: ${a.error}`).join(' | '), providerAttempts: rejected, sessionId: sessionId ?? null, pageNumber: config?.pageNumber ?? null });
          }
          console.log('📡 Story text provider', { provider: sent.provider, attempts: sent.attempts.map((a) => `${a.provider} ${a.model ?? ''} ${a.status ?? '-'}`) });
          return sent.response;
        },
        50000 // 50s timeout (aligned with backend orchestrator budget)
      );

      console.log(`🔍 API Response attempt ${attempt}:`, {
        status: response.status,
        statusText: response.statusText,
        headers: Object.fromEntries(response.headers.entries())
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`❌ API Error ${response.status} on attempt ${attempt}:`, {
          status: response.status,
          statusText: response.statusText,
          errorBody: errorText,
          model: currentModel?.name || 'unknown'
        });
        
        // Store failed AI prompt for debugging (inline console logging)
        console.log(`❌ [DEBUG] Failed AI prompt for session ${sessionId}:`, {
          systemPromptChars: enhancedSystemPrompt.length, // never the text: it holds the child's name (R-KID-01)
          userPromptChars: finalUserPrompt.length,
          model: currentModel.name,
          tokenLimit: apiBody[safePropertyAccess(currentModel, 'paramName', 'max_completion_tokens')],
          pageNumber: config?.pageNumber || 1,
          attempt: attempt,
          success: false,
          bundleKeys: Object.keys(bundleForDebug ?? {}),
          apiResponse: {
            status: response.status,
            statusText: response.statusText,
            errorBody: errorText,
            error: `API Error ${response.status}`,
            content: errorText
          }
        });
        
        throw new Error(`API Error ${response.status}: ${errorText}`);
      }

      const data = await response.json();
      console.log(`🔍 API Response data attempt ${attempt}:`, {
        hasChoices: !!data.choices,
        choicesLength: data.choices?.length || 0,
        firstChoiceContent: data.choices?.[0]?.message?.content ? 'present' : 'missing',
        contentLength: data.choices?.[0]?.message?.content?.length || 0,
        usage: data.usage
      });
      
      // Phase 3: Cost Tracking Integration
      if (data.usage && sessionId) {
        const inputTokens = data.usage.prompt_tokens || 0;
        const outputTokens = data.usage.completion_tokens || 0;
        // The route that wrote this page (Workers AI, or OpenAI when Workers AI failed).
        const servedProvider: Provider = response.headers.get(PROVIDER_HEADER) === 'openai' ? 'openai' : 'workers-ai';
        const modelName = modelOf(servedProvider);
        
        try {
          const costResult = trackTextCost(inputTokens, outputTokens, modelName, sessionId);
          console.log(`💰 Cost tracked for session ${sessionId}:`, {
            model: modelName,
            cost: costResult.cost.toFixed(6),
            dailyTotal: costResult.dailyTotal.toFixed(4),
            limitExceeded: costResult.limitExceeded,
            processingTime: Date.now() - startTime
          });

          // Persist cost data to database for analytics dashboard
          try {
            const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.57.4');
            const supabaseClient = createClient(
              Deno.env.get('SUPABASE_URL') ?? '',
              Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
            );

            await supabaseClient.from('cost_tracking').insert({
              session_id: sessionId,
              user_id: null, // Will be linked by session
              input_tokens: inputTokens,
              output_tokens: outputTokens,
              cost: costResult.cost,
              model_used: modelName,
              operation_type: 'story_generation',
              provider: servedProvider,
              api_endpoint: 'chat/completions',
              pricing_model: 'tokens',
              quantity_used: inputTokens + outputTokens,
              unit_cost: costResult.cost / (inputTokens + outputTokens)
            });

            console.log(`📊 Cost data persisted to database for session ${sessionId}`);
          } catch (dbError) {
            console.warn('Failed to persist cost data to database:', dbError);
          }
          
          // Check if limit exceeded after this request
          if (costResult.limitExceeded) {
            console.warn('🚨 Daily cost limit exceeded after this generation');
          }
        } catch (costError) {
          console.warn('⚠️ Cost tracking failed:', safeErrorMessage(costError));
        }
      }
      
      storyText = data.choices?.[0]?.message?.content || '';
      if (isLivePage) {
        const parsed = parseStoryChoices(storyText, pageGrade);
        storyText = parsed.text;
        pageChoices = config?.isEndingPage ? undefined : parsed.choices;
      }
      if (isWholeStory && data.choices?.[0]?.finish_reason === 'length') storyText = completePagesOf(storyText) ?? storyText;
      // A live page cut by the budget shows only its complete sentences (../_shared/livePage.ts).
      if (isLivePage && data.choices?.[0]?.finish_reason === 'length') storyText = completeSentencesOf(storyText) ?? storyText;
      // A live call shows ONE page: markers removed, echoed earlier pages dropped.
      if (isLivePage && storyText) storyText = capWords(livePageFromAnswer(storyText, previousPages), maxKeptWordsForGrade(pageGrade));
      
      // PHASE 2: Function Call Detection and Execution
      if (storyText && hasFunctionCalls(storyText)) {
        console.log('🔧 Function calls detected in AI response, executing functions...');
        
        try {
          const executedContent = await executeFunctionCalls(storyText, {
            userInfo: userInfo,
            gradeLevel: gradeLevel,
            difficulty: difficulty
          });
          
          if (executedContent !== storyText) {
            // Re-inject the executed content back to AI for final processing
            storyText = await reInjectExecutedContent(executedContent, enhancedSystemPrompt, [userInfo?.name, userInfo?.displayName], currentModel || 'gpt-4o-mini');
            console.log('✅ Function calls executed and content re-injected successfully');
          }
        } catch (functionError) {
          console.warn('⚠️ Function execution failed, using original content:', safeErrorMessage(functionError));
          // Continue with original content - don't break the story generation
        }
      }
      
      // PHASE 3: Detect reasoning tokens consuming all budget without content
      const usage = data.usage || {};
      const reasoningTokens = usage.completion_tokens_details?.reasoning_tokens || 0;
      const contentLength = storyText?.length || 0;
      
      if (reasoningTokens > 0 && contentLength < 50) {
        console.log(`⚠️ REASONING TOKEN ISSUE: Model ${currentModel.name} used ${reasoningTokens} reasoning tokens but produced ${contentLength} chars. Advancing to content-focused model.`);
        
        // Store reasoning token failure for debugging (inline console logging)
        console.log(`⚠️ [DEBUG] Reasoning token failure for session ${sessionId}:`, {
          systemPromptChars: enhancedSystemPrompt.length, // never the text: it holds the child's name (R-KID-01)
          userPromptChars: finalUserPrompt.length,
          model: currentModel.name,
          tokenLimit: apiBody[safePropertyAccess(currentModel, 'paramName', 'max_completion_tokens')],
          pageNumber: config?.pageNumber || 1,
          attempt: attempt,
          success: false,
          bundleKeys: Object.keys(bundleForDebug ?? {}),
          apiResponse: {
            status: response.status,
            contentLength,
            usage: data.usage,
            reasoningTokenFailure: true,
            reasoningTokens
          }
        });
        
        // Skip to next model (prefer content-focused models)
        currentModelIndex++;
        retriesOnCurrentModel = 0;
        if (currentModelIndex >= modelProgression.length) {
          console.error('❌ All models failed including reasoning token fallback');
          throw new Error('All AI generation attempts failed - reasoning models consuming tokens without content');
        }
        
        attempt++;
        continue;
      }
      
      // Store successful AI prompt for debugging (inline console logging)
      console.log(`✅ [DEBUG] Successful AI prompt for session ${sessionId}:`, {
        systemPromptChars: enhancedSystemPrompt.length, // never the text: it holds the child's name (R-KID-01)
        userPromptChars: finalUserPrompt.length,
        model: currentModel.name,
        tokenLimit: apiBody[safePropertyAccess(currentModel, 'paramName', 'max_completion_tokens')],
        pageNumber: config?.pageNumber || 1,
        attempt: attempt,
        success: true,
        bundleKeys: Object.keys(bundleForDebug ?? {}),
        apiResponse: {
          status: response.status,
          contentLength: storyText?.length || 0,
          usage: data.usage,
          hasChoices: !!data.choices,
          choicesLength: data.choices?.length || 0
        }
      });
      
      if (storyText && storyText.trim()) {
        // The parent's practice words: every one in the story (../_shared/practiceWords.ts).
        // A whole story (pages split by ***) or the ending page must carry all that are
        // still missing; a live page carries its share. Missing → one retry naming them;
        // still missing → woven in, so no word is ever dropped.
        const practice = practiceWordsFromPrompt(enhancedUserPrompt);
        if (practice.length) {
          const remaining = missingPracticeWords(config?.existingStory ?? '', practice);
          const required = practiceWordsRequired(remaining.length, {
            wholeStory: storyText.includes('***') && !config?.existingStory,
            endingPage: !!config?.isEndingPage,
            difficulty: String(difficulty ?? ''),
          });
          const missing = missingPracticeWords(storyText, remaining);
          const used = remaining.length - missing.length;
          if (used < required) {
            if (!practiceRetried && attempt < maxAttempts) {
              practiceRetried = true;
              console.log(`📚 Practice words missing (${missing.join(', ')}): retrying with them named`);
              enhancedUserPrompt += `\n\nYou left out practice words. Use EACH of these words in the story, spelled exactly: ${missing.slice(0, required - used).join(', ')}.`;
              practiceFallbackText = storyText;
              storyText = '';
              attempt++;
              continue;
            }
            storyText = weaveMissingWords(storyText, missing.slice(0, required - used));
            console.log(`📚 Practice words woven in as a last resort: ${missing.slice(0, required - used).join(', ')}`);
          }
        }
        const vocabularyUsage = extractVocabularyUsage(storyText, enhancedUserPrompt);
        console.log(`✅ [AI-DEBUG] SUCCESS with ${currentModel.name}:`, { 
          attempt,
          contentLength: storyText.length,
          model: currentModel.name,
          processingTime: `${Date.now() - startTime}ms`,
          vocabularyTracking: vocabularyUsage,
          vocabularyCachePerformance: vocabCachePerformance, // Phase 3: Cache performance tracking
          gradeLevel,
          hasPageMarkers: storyText.includes('***'),
          wordCount: storyText.split(/\s+/).length,
          estimatedTokens: Math.ceil(storyText.split(/\s+/).length * 1.3)
        });
        
        // Enhanced vocabulary tracking for analytics (user vocabulary preserved)
        if (vocabularyUsage.hasTargetVocabulary && vocabularyUsage.usedWords.length > 0) {
          console.log(`📚 User vocabulary tracking: ${vocabularyUsage.usedWords.length} priority words used`);
        }
        
        // Track educational standards compliance for analytics
        try {
          const words = storyText.split(/\s+/).filter(w => w.length > 0);
          const systemCompliance = calculateEducationalCompliance(storyText, gradeLevel);
          console.log(`📊 Educational standards compliance: ${Math.round(systemCompliance * 100)}% for grade ${gradeLevel}`);
          
          // Add system compliance to vocabulary tracking
          vocabularyUsage.systemCompliance = systemCompliance;
          vocabularyUsage.systemValidWords = Math.round(systemCompliance * words.length);
          vocabularyUsage.systemTotalWords = words.length;
        } catch (error) {
          console.warn('⚠️ Educational compliance calculation failed, using fallback');
          vocabularyUsage.systemCompliance = 0.9;
        }
        
        break;
      } else {
        console.log(`❌ ${currentModel.name} produced empty content:`, {
          contentChars: storyText?.length ?? 0,
          attempt,
          model: currentModel.name,
          usage: data.usage,
          contentPath: 'choices[0].message.content',
          hasChoices: !!data.choices,
          choicesLength: data.choices?.length || 0,
          hasMessageContent: !!data.choices?.[0]?.message?.content
        });
        
        // PHASE 2: Treat empty content as an error to trigger model switching
        const emptyContentError = new Error(`Model ${currentModel.name} produced empty content`);
        throw emptyContentError;
      }
      
    } catch (error) {
      console.error(`❌ Generation attempt ${attempt} failed:`, {
        error: safeErrorMessage(error),
        model: safePropertyAccess(currentModel, 'name', 'unknown'),
        attempt: attempt,
        maxAttempts: maxAttempts,
        currentModelIndex,
        retriesOnCurrentModel
      });
      
      // Protected Error Classification
      let classifiedError;
      let retryEnhancement = '';
      
      try {
        classifiedError = classifyError(error instanceof Error ? error : new Error(String(error)));
        retryEnhancement = getRetryEnhancement(classifiedError.category, attempt);
        console.log(`📊 Error Classification: ${classifiedError.category}, Retry same model: ${classifiedError.shouldRetryWithSameModel}, Fallback: ${classifiedError.shouldFallbackToNextModel}`);
      } catch (classificationError) {
        console.warn('⚠️ Error classification failed, using default fallback:', safeErrorMessage(classificationError));
        classifiedError = { 
          category: 'system_error', 
          shouldRetryWithSameModel: false, 
          shouldFallbackToNextModel: true 
        };
      }
      
      if (classifiedError.shouldRetryWithSameModel && retriesOnCurrentModel < maxRetriesPerModel) {
        // Content validation errors - retry same model with enhanced prompts
        retriesOnCurrentModel++;
        if (retryEnhancement) {
          enhancedUserPrompt += `\n\n${retryEnhancement}`;
        }
        console.log(`🔄 Retrying same model with content enhancement (${retriesOnCurrentModel}/${maxRetriesPerModel})`);
      } else {
        // API error or max retries reached - move to next model
        currentModelIndex++;
        retriesOnCurrentModel = 0;
        if (currentModelIndex >= modelProgression.length) {
          // A good first answer held back only for a practice-word retry is kept (woven in below).
          if (practiceFallbackText) break;
          console.error('❌ All AI generation attempts failed');
          throw new Error('All AI generation attempts failed');
        }
        const nextModelName = safePropertyAccess(modelProgression[currentModelIndex], 'name', 'next model');
        console.log(`🔄 Moving to next model: ${nextModelName}`);
      }
      
      attempt++;
      
      if (attempt > maxAttempts) {
        if (practiceFallbackText) break;
        console.error('❌ Maximum attempts reached');
        throw new Error('All AI generation attempts failed');
      }
    }
  }

  if (!storyText?.trim() && practiceFallbackText) {
    // The retry for practice words failed: keep the first answer, with the words woven in.
    const words = practiceWordsFromPrompt(enhancedUserPrompt);
    storyText = weaveMissingWords(practiceFallbackText, missingPracticeWords(practiceFallbackText, missingPracticeWords(config?.existingStory ?? '', words)));
  }

  if (!storyText?.trim()) {
    console.error('❌ All AI generation attempts failed:', {
      totalAttempts: maxAttempts,
      modelsAttempted: modelProgression.map(m => m.model),
      isExpertLevel,
      gradeLevel,
      currentModelIndex,
      retriesOnCurrentModel
    });
    throw new Error(`All AI generation attempts failed after ${maxAttempts} attempts with models: ${modelProgression.map(m => m.model).join(', ')}`);
  }

  const cleanedStory = cleanStoryText(storyText);
  return { text: cleanedStory, choices: pageChoices };
}

// Helper function for vocabulary tracking
function extractVocabularyUsage(storyText: string, userPrompt: string): any {
  const vocabMatch = userPrompt.match(/Priority vocabulary to include: ([^\n]+)/);
  if (!vocabMatch) return { hasTargetVocabulary: false };
  
  const targetWords = (vocabMatch[1] ?? '').split(', ').filter(word => word.trim());
  const usedWords = targetWords.filter(word => 
    storyText.toLowerCase().includes(word.toLowerCase())
  );
  
  return {
    hasTargetVocabulary: true,
    targetWords,
    usedWords,
    usageRate: `${usedWords.length}/${targetWords.length}`,
    missingWords: targetWords.filter(word => !usedWords.includes(word))
  };
}

function cleanStoryText(text: string): string {
  return text
    .replace(/\*\*.*?\*\*/g, '') // Remove bold formatting
    .replace(/^(Page|Chapter|\d+\.)\s*[:\-]?\s*/gmi, '') // Remove page markers
    .replace(/\n\n+/g, '\n\n') // Normalize spacing
    .trim();
}

function cleanPageBreakMarkers(text: string): string {
  return text.replace(/\s*\*\*\*\s*/g, '').trim();
}

// ============================================================================
// FUNCTION EXECUTION SYSTEM - Phase 2-4 Implementation
// ============================================================================

/**
 * Phase 2: Detect if AI response contains function calls
 */
function hasFunctionCalls(storyText: string): boolean {
  const functionCallPatterns = [
    /getCulturalContext\s*\([^)]*\)/gi
  ];
  
  return functionCallPatterns.some(pattern => pattern.test(storyText));
}

/**
 * Phase 3: Execute function calls found in AI response
 */
async function executeFunctionCalls(storyText: string, context: any): Promise<string> {
  let processedText = storyText;
  
  console.log('🔧 Executing function calls with context:', {
    hasUserInfo: !!context.userInfo,
    gradeLevel: context.gradeLevel,
    difficulty: context.difficulty
  });
  
  // Execute getCulturalContext() calls
  const culturalMatches = [...processedText.matchAll(/getCulturalContext\s*\([^)]*\)/gi)];
  for (const match of culturalMatches) {
    try {
      const culturalArrays = getCulturalContextArrays();
      const userInfo = context.userInfo || {};
      
      // Detect cultural context from user language/background  
      let culturalKey = 'en-general'; // Default
      let regionName = 'GENERAL ENGLISH';

      const skinTone = userInfo?.avatarIdentity?.skinTone || userInfo?.avatar?.skinTone;
      if (userInfo?.nativeLanguage && skinTone) {
        const lang = userInfo.nativeLanguage.toLowerCase();
        const isDarkSkin = skinTone === 'dark';
        
        if (lang === 'en' && isDarkSkin) {
          // English + dark skin = African American
          culturalKey = 'en-african-american';
          regionName = 'AFRICAN-AMERICAN';
        } else if (lang === 'es' && isDarkSkin) {
          // Spanish + dark skin = Afro-Latina
          culturalKey = 'es-afro-latina';
          regionName = 'AFRO-LATINA';
        } else if (lang === 'fr' && isDarkSkin) {
          // French + dark skin = Francophone African
          culturalKey = 'fr-francophone-african';
          regionName = 'FRANCOPHONE AFRICAN';
        } else if (lang !== 'en') {
          // Non-English (any skin tone) = their regional arrays
          if (lang === 'es') {
            culturalKey = 'es';
            regionName = 'SPANISH/LATINO';
          } else if (lang === 'fr') {
            culturalKey = 'fr';
            regionName = 'FRENCH';
          } else if (lang === 'zh') {
            culturalKey = 'zh';
            regionName = 'CHINESE';
          } else if (lang === 'hi') {
            culturalKey = 'hi';
            regionName = 'HINDI/INDIAN';
          } else if (lang === 'pt') {
            culturalKey = 'pt';
            regionName = 'PORTUGUESE';
          } else if (lang === 'ar') {
            culturalKey = 'ar';
            regionName = 'ARABIC';
          }
        }
        // English + non-dark skin = NO cultural arrays (stays default 'en-general')
      }
      
      const selectedCultural = culturalArrays[culturalKey];
      
      if (selectedCultural) {
        const culturalContent = `DETECTED REGION: ${regionName}

AVAILABLE CULTURAL ELEMENTS:
Names: [${selectedCultural.characterNames.map((name: string) => `"${name}"`).join(', ')}]
Foods: [${selectedCultural.commonFoods.map((food: string) => `"${food}"`).join(', ')}]
Celebrations: [${selectedCultural.celebrations.map((cel: string) => `"${cel}"`).join(', ')}]
Values: [${selectedCultural.values.map((val: string) => `"${val}"`).join(', ')}]
Sports: [${selectedCultural.sports.map((sport: string) => `"${sport}"`).join(', ')}]

INTEGRATION GUIDANCE: Select elements that authentically enhance your story. Quality over quantity - choose what fits naturally rather than forcing inclusion.`;
        
        processedText = processedText.replace(match[0], culturalContent);
        console.log('✅ Executed getCulturalContext() successfully');
      } else {
        processedText = processedText.replace(match[0], 'diverse cultural elements');
        console.log('⚠️ getCulturalContext() returned null, using fallback');
      }
    } catch (error) {
      processedText = processedText.replace(match[0], 'diverse cultural elements');
      console.warn('❌ getCulturalContext() execution failed:', safeErrorMessage(error));
    }
  }
  
  return processedText;
}

/**
 * Phase 4: Re-inject executed content back to AI for final processing
 */
async function reInjectExecutedContent(executedContent: string, systemPrompt: string, privateNames: Array<string | undefined>, currentModel: any): Promise<string> {
  console.log('🔄 Re-injecting executed content back to AI for final processing');
  
  const reInjectionPrompt = `${systemPrompt}

FUNCTION EXECUTION COMPLETE:
The following content contains executed function results that need to be integrated into a cohesive story format. Please rewrite this content as a natural, flowing story that incorporates all the provided elements seamlessly.

CONTENT TO PROCESS:
${executedContent}

Please generate the final story version with natural narrative flow.`;

  try {
    const apiBody: any = {
      model: safePropertyAccess(currentModel, 'name', 'gpt-5-2025-08-07'),
      messages: [
        { role: 'system', content: 'You are a story writer. Convert the provided content with function results into a natural, flowing story.' },
        { role: 'user', content: reInjectionPrompt }
      ]
    };
    
    // Use same token configuration as original model
    const paramName = safePropertyAccess(currentModel, 'paramName', 'max_completion_tokens');
    apiBody[paramName] = 2000; // Sufficient for rewriting
    
    if (safePropertyAccess(currentModel, 'supportsTemperature', false)) {
      apiBody.temperature = 0.7;
    }
    
    const { response } = await chatCompletionWithFallback(apiBody, { privateNames: privateNames.filter((n): n is string => !!n), accept: (text, finishReason) => storyTextProblem(text, finishReason) });
    
    if (!response.ok) {
      console.warn('⚠️ Re-injection API call failed, using executed content as-is');
      return executedContent;
    }
    
    const data = await response.json();
    const reprocessedContent = data.choices?.[0]?.message?.content || executedContent;
    
    console.log('✅ Content successfully re-injected and reprocessed by AI');
    return reprocessedContent;
    
  } catch (error) {
    console.warn('❌ Re-injection failed, using executed content as-is:', safeErrorMessage(error));
    return executedContent;
  }
}

/**
 * Calculate educational standards compliance using complexity analysis
 */
function calculateEducationalCompliance(content: string, gradeLevel: number): number {
  // Modern educational compliance using complexity analysis
  const words = content.toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(word => word.length > 0);
  
  if (words.length === 0) return 1.0;
  
  // Calculate educational appropriateness based on word complexity
  const simpleWords = words.filter(word => word.length <= 4).length;
  const mediumWords = words.filter(word => word.length >= 5 && word.length <= 7).length;
  const complexWords = words.filter(word => word.length >= 8).length;
  
  // Grade-appropriate complexity scoring
  let score = 0.85; // Base score for educational appropriateness
  
  if (gradeLevel <= 1) {
    // Pre-K to 1st grade: favor simple words
    score = Math.min(1.0, 0.7 + (simpleWords / words.length) * 0.3);
  } else if (gradeLevel <= 2) {
    // 2nd-3rd grade: balanced simple/medium
    score = Math.min(1.0, 0.6 + ((simpleWords + mediumWords) / words.length) * 0.4);
  } else {
    // 4th+ grade: allow complexity
    score = Math.min(1.0, 0.8 + (mediumWords + complexWords) / words.length * 0.2);
  }
  
  return Math.round(score * 100) / 100;
}

// Phase 3: Vocabulary Caching Enhancement - Preprocessing Function  
function preprocessVocabularyFromCache(userPrompt: string, readsAt: Grade | null, seed = 0): { prompt: string; performance: any } {
  const gradeLevel = readsAt;
  const startTime = Date.now();
  let enhancedPrompt = userPrompt;
  
  try {
    // The child's Reads-at grade words, from the one copy of the standard lists
    // (../_shared/gradeWords.ts: Dolch, Fry 1,000, Academic Word List). This called
    // getVocabularyCache, which was never imported: the ReferenceError was caught below,
    // so no grade word ever reached a prompt.
    const systemVocabulary = readsAt ? gradePromptWords(readsAt, seed, 15) : [];
    
    // Extract any existing user-specified vocabulary from prompt
    const existingVocabMatch = userPrompt.match(/Priority vocabulary to include: ([^\n]+)/);
    let userSpecifiedWords: string[] = [];
    
    if (existingVocabMatch) {
      userSpecifiedWords = (existingVocabMatch[1] ?? '').split(', ').map(w => w.trim()).filter(w => w);
    }
    
    // Combine vocabularies with user words taking priority
    const combinedVocabulary = [...new Set([...userSpecifiedWords, ...systemVocabulary.slice(0, 15)])];
    
    // Inject vocabulary into the prompt BEFORE AI generation
    if (combinedVocabulary.length > 0) {
      const vocabularySection = `\nPriority vocabulary to include: ${combinedVocabulary.join(', ')}`;
      
      // Replace existing vocabulary or append new one
      if (existingVocabMatch) {
        enhancedPrompt = enhancedPrompt.replace(/Priority vocabulary to include: [^\n]+/, vocabularySection.trim());
      } else {
        enhancedPrompt += vocabularySection;
      }
    }
    
    const processingTime = Date.now() - startTime;
    const performance = {
      cacheHit: true,
      processingTime: `${processingTime}ms`,
      systemVocabCount: systemVocabulary.length,
      userVocabCount: userSpecifiedWords.length,
      combinedVocabCount: combinedVocabulary.length,
      gradeLevel,
      vocabularySource: 'cached'
    };
    
    console.log(`📚 Vocabulary Cache Integration: Grade ${gradeLevel} - ${combinedVocabulary.length} words injected (${systemVocabulary.length} cached + ${userSpecifiedWords.length} user) in ${processingTime}ms`);
    
    return { prompt: enhancedPrompt, performance };
    
  } catch (error) {
    console.warn('⚠️ Vocabulary cache integration failed, using original prompt:', safeErrorMessage(error));
    
    const performance = {
      cacheHit: false,
      processingTime: `${Date.now() - startTime}ms`,
      error: safeErrorMessage(error),
      gradeLevel,
      vocabularySource: 'fallback'
    };
    
    return { prompt: userPrompt, performance };
  }
}
/** The route/model that answered last, e.g. "workers-ai @cf/google/gemma-4-26b-a4b-it". */
function servedBy(): string | null {
  const ok = lastProviderAttempts().filter((a) => !a.error).pop();
  return ok ? `${ok.provider} ${ok.model ?? ''}`.trim() : null;
}

/** A stable number from the session id, so a session's grade words rotate but stay put on a retry. */
function storySeedOf(sessionId: unknown): number {
  const t = String(sessionId ?? '');
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) >>> 0;
  return h;
}

/** One page rewrite through the same provider chain as the story (masked names, real-text check). */
function rewritePageWithProvider(userInfo: any, deadline?: number, minWords = 0): PageRewriter {
  return async (page, request) => {
    const sent = await chatCompletionWithFallback({
      model: (getModelChainOptimized(false)?.[0] as any)?.name ?? 'gpt-5-2025-08-07',
      messages: [{ role: 'system', content: request.system }, { role: 'user', content: request.user }],
      max_completion_tokens: Math.max(200, Math.ceil(page.split(/\s+/).length * 3)),
    }, {
      privateNames: [userInfo?.name, userInfo?.displayName].filter((n): n is string => typeof n === 'string' && !!n),
      // A rewrite may not drop the page below its grade's floor (../_shared/livePage.ts).
      accept: (text, finishReason) => storyTextProblem(text, finishReason, Math.min(80, Math.floor(page.length / 2)))
        ?? (wordCount(text) < Math.min(minWords, wordCount(page)) ? `too short (${wordCount(text)} words)` : null),
      deadline,
    });
    if (!sent.response.ok) return null;
    const data = await sent.response.json();
    const content = data?.choices?.[0]?.message?.content;
    return typeof content === 'string' ? content : null;
  };
}
