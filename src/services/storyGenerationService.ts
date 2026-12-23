import type { StoryChoices } from "../../supabase/functions/_shared/storyChoices";
// Unified Story Generation Service with 4-Layer Priority System
import { practiceWordsPromptLine } from "../../supabase/functions/_shared/practiceWords";
import { isFreeLimitError, announceFreeLimitReached, FREE_LIMIT_CODE } from '@/lib/freeStoryAllowance';

export class FreeStoryLimitError extends Error {
  readonly code = FREE_LIMIT_CODE;
  constructor() {
    super(FREE_LIMIT_CODE);
    this.name = 'FreeStoryLimitError';
  }
}
// Voice Layer replaces Creative Seeds - AI chooses voice with theme priority and level clamping
// Sends fully resolved bundles to streamlined edge function

import { supabase } from "@/integrations/supabase/client";
import { DebugLogger } from '@/services/DebugLogger';
import type { UserInfo, DifficultyLevel, LearningGoal, AvatarType } from "@/types";
import { VocabularyService, type VocabularyIntegration } from "./vocabularyService";
import { extractThemeIntent, type ThemeIntent } from "@/utils/themeIntent";
import { getCulturalGuidanceString } from './StaticDataCache';
import { VoiceCatalogIntegration } from './voiceCatalog/VoiceCatalogIntegration';
import { generateSessionId, generateSessionIdWithPrefix } from '@/utils/sessionId';
import { safeThemeJoin } from "@/lib/utils";

import { LevelClampingService } from './voiceCatalog/LevelClampingService';
import { GRADES, normalizeGrade, promptReadingLevelForGrade, storyAudienceLine, typicalGradeForAge } from '@/lib/grades';
import { BACKEND_DIFFICULTIES } from "@/lib/grades";

export interface StoryGenerationBundle {
  sessionId: string;              // Session identifier for debugging and caching
  storyContent: string;           // Fully resolved story requirements
  avatarData: {                   // Separate avatar data for clean prompts
    skinTone?: string;
  };
  systemSettings: {              // Minimal system requirements
    gradeLevel: number;
    complianceTarget: number;
  };
}

export interface StoryGenerationResult {
  success: boolean;
  story?: string;
  pages?: string[];
  choices?: StoryChoices;
  error?: string;
  metadata?: {
    vocabCompliance: number;
    processingTime: number;
    authorVoice: string;
    /** The ending pick the server says it wrote to. */
    endingKind?: string;
  };
}

/**
 * Safe error message extraction utility
 */
function safeErrorMessage(error: any): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error occurred';
}

export class StoryGenerationService {
  /**
   * Generate story using 4-layer priority system
   */
  static async generateStory(
    userInfo: UserInfo,
    config: {
      sessionType?: 'free' | 'premium';
      pageNumber?: number;
      existingStory?: string;
      expertGradeLevel?: string;
      difficulty?: string;
      sessionId?: string;
      isEndingPage?: boolean;
      selectedChoice?: string;
      endingKind?: string;
    }
  ): Promise<StoryGenerationResult> {
    try {
      DebugLogger.log('story', 'Starting 4-layer story generation pipeline');
      DebugLogger.log('story', 'Config received', {
        sessionType: config.sessionType,
        pageNumber: config.pageNumber,
        expertGradeLevel: config.expertGradeLevel,
        difficulty: config.difficulty,
        userDifficultyLevel: userInfo.difficultyLevel
      });
      
      // PROCESSING PIPELINE (simplified to 5 steps)
      
      // Step 1: UserInfo (already available)
      
      // PHASE 1: Protected 4-Layer Parallelization with Silent Fallbacks
      let vocabularyIntegration: VocabularyIntegration;
      let themeIntent: ThemeIntent;  
      let voiceIntegrationResult: any;

      try {
        vocabularyIntegration = await VocabularyService.fetchAllVocabulary(userInfo);
      } catch (error) {
        DebugLogger.warn('story', `Layer 2 (Vocabulary) failed silently: ${safeErrorMessage(error)}`);
        vocabularyIntegration = {
          userSpecified: { formWords: [], specialRequestWords: [], teacherWords: [] },
          systemVocabulary: { level: 2, complianceTarget: 0.7 },
          metadata: { totalUserWords: 0, priorityInstructions: 'AI selects appropriate vocabulary', sources: ['ai_fallback'] }
        };
      }

      try {
        themeIntent = extractThemeIntent(userInfo);
      } catch (error) {
        DebugLogger.warn('story', `Layer 3 (Theme) failed silently: ${safeErrorMessage(error)}`);
        themeIntent = {
          theme: ['adventure'], // AI-friendly default
          setting: ['magical world'],
          characters: ['brave hero'],
          keywords: [],
          rawInput: 'AI creates engaging adventure story'
        };
      }

      // LAYER 4: Voice Selection with Raw Themes - Backend Handles Processing
      try {
        // Pass raw themes to backend for AI-driven processing
        
        // Select voice with cross-level search and fail-soft capability
        const difficulty = this.mapToDifficultyLevel(config.difficulty || userInfo.difficultyLevel || 'easy');
        voiceIntegrationResult = await VoiceCatalogIntegration.selectAndPrepareVoice(
          userInfo, 
          difficulty,
          {
            themes: themeIntent.theme,  // Raw themes - backend processes
            warmthPreference: 0.7,
            humorPreference: 0.6
          }
        );

        // Add fail-soft flag for downstream processing
        if (voiceIntegrationResult) {
          voiceIntegrationResult.processingMetadata = {
            ...voiceIntegrationResult.processingMetadata,
            failSoftUsed: false
          };
        }
        
        // Apply level clamping
        const clampedVoice = LevelClampingService.applyConstraints(
          voiceIntegrationResult.selectedVoice, 
          difficulty, 
          userInfo.age
        );
        voiceIntegrationResult.selectedVoice = clampedVoice;
        
        DebugLogger.log('story', `Voice Layer 4: Selected and clamped voice: ${voiceIntegrationResult.selectedVoice.pn}`);
      } catch (error) {
        DebugLogger.warn('story', `Layer 4 (Voice) failed silently: ${safeErrorMessage(error)}`);
        // Fallback voice integration
        voiceIntegrationResult = {
          selectedVoice: { pn: 'AI Narrator', id: 'fallback' },
          storyBundle: 'AI creates engaging story based on user preferences',
          compatibilityScore: 0.5,
          processingMetadata: { fallbackUsed: true }
        };
      }
      
      // Step 4: PlaceholderResolution with 4-layer priority (now includes voice layer)
      const resolvedResult = await this.resolveAllPlaceholders(
        userInfo,
        vocabularyIntegration,
        themeIntent,
        voiceIntegrationResult
      );
      
      // Step 5: Send resolved string to edge function
      const generationBundle: StoryGenerationBundle = {
        sessionId: config.sessionId || generateSessionId(),
        storyContent: resolvedResult.storyContent,
        avatarData: resolvedResult.avatarData,
        systemSettings: VocabularyService.getSystemSettings(vocabularyIntegration)
      };

      DebugLogger.log('story', `Session ID: ${generationBundle.sessionId}`);
      DebugLogger.log('story', 'Generation bundle prepared', {
        sessionId: generationBundle.sessionId,
        storyContentLength: resolvedResult.storyContent.length,
        gradeLevel: generationBundle.systemSettings.gradeLevel,
        avatarDataPresent: !!resolvedResult.avatarData.skinTone
      });

      const result = await this.callStreamlinedEdgeFunction(generationBundle, config);
      
      return result;
      
    } catch (error) {
      DebugLogger.error('story', 'Story generation failed', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * 4-Layer Priority System with Voice Layer
   */
  private static async resolveAllPlaceholders(
    userInfo: UserInfo,
    vocabularyIntegration: VocabularyIntegration,
    themeIntent: ThemeIntent,
    voiceIntegrationResult: any
  ): Promise<{ storyContent: string; avatarData: { skinTone?: string } }> {
    
    // LAYER 1 - Essential User Info Only (SECURITY FIX: Remove skin tone from AI-visible data)
    const essentialUserInfo = {
      name: userInfo.name || "Child whose name no one could say",
      age: userInfo.age || 5,
      nativeLanguage: userInfo.nativeLanguage || 'en',
      avatarType: userInfo.avatar?.type,
      // REMOVED: avatarSkinTone - kept separate for edge function hair mapping only
      difficultyLevel: userInfo.difficultyLevel, // Needed for story complexity
      // The child's school grade (Pre-K … 10th), else the usual grade for their age
      gradeLevel: normalizeGrade(userInfo.grade ?? userInfo.gradeLevel) ?? typicalGradeForAge(userInfo.age || 5),
      // USER PREFERENCES - only include if they exist, don't force defaults
      ...(userInfo.favoriteColor && { favoriteColor: userInfo.favoriteColor }),
      ...(userInfo.favoriteAnimal && { favoriteAnimal: userInfo.favoriteAnimal }),
      ...(userInfo.favoriteFood && { favoriteFood: userInfo.favoriteFood }),
      ...(userInfo.hobbies && { hobbies: userInfo.hobbies })
    };

    // SEPARATE SKIN TONE HANDLING: Keep for edge function hair mapping only
    const separateAvatarData = {
      skinTone: userInfo.avatar?.skinTone
    };

    // LAYER 2 - Theme Intent Analysis (pulls from Layer 1 specialRequest only)
    let specialRequestContent = '';
    if (themeIntent.theme.length > 0 || themeIntent.setting.length > 0 || 
        themeIntent.characters.length > 0 || themeIntent.keywords.length > 0) {
      // Structured theme intent found
      const themeElements = [];
      if (themeIntent.theme.length > 0) themeElements.push(`themes: ${safeThemeJoin(themeIntent.theme)}`);
      if (themeIntent.setting.length > 0) themeElements.push(`settings: ${safeThemeJoin(themeIntent.setting)}`);
      if (themeIntent.characters.length > 0) themeElements.push(`characters: ${safeThemeJoin(themeIntent.characters)}`);
      if (themeIntent.keywords.length > 0) themeElements.push(`keywords: ${safeThemeJoin(themeIntent.keywords)}`);
      specialRequestContent = themeElements.join('; ');
    } else if (themeIntent.rawInput) {
      // Fallback to raw specialRequest - let AI determine all creative elements
      specialRequestContent = themeIntent.rawInput;
    } else {
      // Ultimate fallback
      specialRequestContent = userInfo.specialRequest || 'AI determines appropriate themes';
    }

    // LAYER 3 - Vocabulary Requirements (pulls from ALL vocabulary sources)
    const allUserVocabWords = VocabularyService.getUserVocabulary(vocabularyIntegration);
    const systemSettings = VocabularyService.getSystemSettings(vocabularyIntegration);
    
    // LAYER 3 - Vocabulary Requirements (Conditional Integration)
    const vocabSources = [];
    if (vocabularyIntegration.userSpecified.formWords.length > 0) vocabSources.push('form input');
    if (vocabularyIntegration.userSpecified.specialRequestWords.length > 0) vocabSources.push('special request');
    if (vocabularyIntegration.userSpecified.teacherWords.length > 0) vocabSources.push('teacher words');

    // The parent's practice words ("Any words to practice?"): every one must be in the
    // story. The server reads this exact line back and checks the answer
    // (supabase/functions/_shared/practiceWords.ts).
    const practiceLine = practiceWordsPromptLine([
      ...vocabularyIntegration.userSpecified.formWords,
      ...vocabularyIntegration.userSpecified.specialRequestWords,
    ]);

    // Create vocabulary compliance configuration
    const vocabularyConfig = {
      hasUserWords: allUserVocabWords.length > 0,
      userWords: allUserVocabWords,
      sources: vocabSources,
      gradeLevel: systemSettings.gradeLevel,
      complianceTarget: systemSettings.complianceTarget,
      difficultyLevel: essentialUserInfo.difficultyLevel
    };

    // Validate vocabulary integration
    try {
      const vocabularyValidation = VocabularyService.validateSentenceWithPriority(
        essentialUserInfo.name || 'test', 
        vocabularyIntegration, 
        essentialUserInfo.name
      );
      
      if (vocabularyConfig.hasUserWords && vocabularyValidation.compliancePercentage < 0.5) {
        DebugLogger.warn('story', 'Low vocabulary compliance detected', vocabularyValidation);
      }
    } catch (error) {
      DebugLogger.error('story', 'Vocabulary validation error', error);
    }

    // LAYER 4 - Voice Integration with Level Clamping
    let voiceControlParams = '';
    if (voiceIntegrationResult.selectedVoice && !voiceIntegrationResult.processingMetadata?.fallbackUsed) {
      // Generate clamped control parameters for AI
      if (voiceIntegrationResult.selectedVoice.clampingApplied) {
        voiceControlParams = LevelClampingService.generateClampedControlParams(voiceIntegrationResult.selectedVoice);
      } else {
        // Standard voice fingerprint
        voiceControlParams = JSON.stringify({
          voiceName: voiceIntegrationResult.selectedVoice.pn,
          voiceCharacteristics: voiceIntegrationResult.selectedVoice.resolvedElements?.tones?.slice(0, 3) || ['engaging'],
          userIntegrationStyle: voiceIntegrationResult.selectedVoice.uig || {},
          themeAlignment: voiceIntegrationResult.selectedVoice.resolvedElements?.themes?.slice(0, 2) || ['adventure'],
          levelAppropriate: true
        });
      }
    } else {
      // Fallback voice guidance
      voiceControlParams = JSON.stringify({
        voiceName: 'AI Narrator',
        voiceCharacteristics: ['warm', 'engaging', 'age-appropriate'],
        userIntegrationStyle: 'moderate',
        themeAlignment: themeIntent.theme,
        levelAppropriate: true
      });
    }

    // Enhanced Natural Language Template (more AI-friendly)
    // GATE D: Randomize preferences — pick 1-2 of the available prefs per story
    // so the AI doesn't cram every favorite into every page. Profile data still
    // persists in DB; this only controls per-story prompt injection.
    let userPreferences = '';
    {
      const allPrefs: string[] = [];
      if (essentialUserInfo.favoriteColor) allPrefs.push(`favorite color: ${essentialUserInfo.favoriteColor}`);
      if (essentialUserInfo.favoriteAnimal) allPrefs.push(`favorite animal: ${essentialUserInfo.favoriteAnimal}`);
      if (essentialUserInfo.favoriteFood) allPrefs.push(`favorite food: ${essentialUserInfo.favoriteFood}`);
      if (essentialUserInfo.hobbies) allPrefs.push(`hobbies: ${essentialUserInfo.hobbies}`);

      if (allPrefs.length > 0) {
        // Shuffle and take 1-2 random preferences
        const shuffled = [...allPrefs].sort(() => Math.random() - 0.5);
        const pickCount = Math.min(allPrefs.length, 1 + Math.floor(Math.random() * 2)); // 1 or 2
        const picked = shuffled.slice(0, pickCount);
        userPreferences = `User preferences (weave naturally, do not force all): ${picked.join(', ')}. `;
      }
    }

    // CULTURAL CONTEXT INTEGRATION
    const reconstructedUserInfo: UserInfo = {
      ...essentialUserInfo,
      grade: essentialUserInfo.gradeLevel,
      learningGoal: 'improve-english-reading' as LearningGoal,
      avatar: {
        type: (essentialUserInfo.avatarType || 'prefer-not-to-answer') as AvatarType,
        skinTone: separateAvatarData.skinTone || 'light'
      },
      specialRequest: themeIntent.rawInput || userInfo.specialRequest || ''
    };
    const culturalContext = getCulturalGuidanceString(reconstructedUserInfo);

    const readerLevel = promptReadingLevelForGrade(essentialUserInfo.gradeLevel);
    // Words from Reads at; topics and themes from the child's real age and school grade.
    const audienceLine = storyAudienceLine({
      age: userInfo.age,
      readsAt: userInfo.readingGrade ?? essentialUserInfo.gradeLevel,
      schoolGrade: userInfo.schoolGrade,
    });
    const educationalStandards = this.getEducationalVocabularyInstructions(vocabularyConfig.gradeLevel, vocabularyConfig.difficultyLevel)
      + (readerLevel ? ` The reader is in ${readerLevel}.` : '');
    
      // Generate single CTRL line instead of verbose template  
      const { ResourceLoader } = await import('./failSoft/ResourceLoader');
      const ctrlLine = ResourceLoader.buildControlLine(
        essentialUserInfo,
        themeIntent,
        voiceIntegrationResult,
        vocabularyConfig.difficultyLevel
      );

    // Determine main character: default to user unless specialRequest specifies custom character
    const hasCustomCharacter = /about (a|an|the) .+/i.test(specialRequestContent) || 
                              /story of .+/i.test(specialRequestContent) ||
                              /featuring .+/i.test(specialRequestContent);

    const mainCharacterPrompt = hasCustomCharacter
      ? `Create a never-ending story about: ${specialRequestContent}. The reader is ${essentialUserInfo.name}, age ${essentialUserInfo.age}.`
      : `Create a never-ending story for ${essentialUserInfo.name}, age ${essentialUserInfo.age}. ${userPreferences}Theme: ${specialRequestContent}.`;

    const STORY_TEMPLATE = `${ctrlLine}

${mainCharacterPrompt}

${audienceLine}
${practiceLine ? `\n${practiceLine}\n` : ''}
${vocabularyConfig.hasUserWords 
  ? `🎯 VOCABULARY REQUIREMENTS:
1. CRITICAL PRIORITY - INCLUDE ALL 100%: Use ALL of these user-specified words naturally in your story: ${vocabularyConfig.userWords.join(', ')} (sources: ${vocabularyConfig.sources.join(', ')}). These words were specifically requested by the user/teacher and must be woven into the narrative.
2. EDUCATIONAL VOCABULARY - TARGET 50%+ USAGE: ${educationalStandards}. Use at least half of these grade-level words to support learning goals while maintaining story flow.
3. DIFFICULTY CONTEXT: Story difficulty level is ${vocabularyConfig.difficultyLevel}
4. FALLBACK: Age-appropriate vocabulary for ${essentialUserInfo.age}-year-olds`
  : `📚 VOCABULARY REQUIREMENTS - EDUCATIONAL FOCUS:
1. PRIMARY VOCABULARY - TARGET 50%+ USAGE: ${educationalStandards}. Use at least half of these educational words to support grade-level learning goals.
2. DIFFICULTY CONTEXT: Story difficulty level is ${vocabularyConfig.difficultyLevel}
3. FALLBACK: Age-appropriate vocabulary for ${essentialUserInfo.age}-year-olds
4. EMERGENCY: Simple vocabulary for ages 7-10 if needed`}

${culturalContext ? `${culturalContext} ` : ''}Character Info: ${JSON.stringify(essentialUserInfo)}`;

    return {
      storyContent: STORY_TEMPLATE.trim(),
      avatarData: separateAvatarData
    };
  }

  /**
   * Call the streamlined edge function with fully resolved bundle
   */
  private static async callStreamlinedEdgeFunction(
    bundle: StoryGenerationBundle,
    config: any
  ): Promise<StoryGenerationResult> {
    const startTime = Date.now();
    
    try {
      DebugLogger.log('network', 'Calling streamlined edge function');
      
      const { data, error } = await supabase.functions.invoke('generate-adaptive-story', {
        body: {
          // Pass original resolved bundle with rich creative guidance
          bundle: bundle,
          config: {
            sessionType: config.sessionType || 'free',
            pageNumber: config.pageNumber || 1,
            existingStory: config.existingStory,
            expertGradeLevel: config.expertGradeLevel,
            difficulty: config.difficulty,
            isEndingPage: config.isEndingPage,
            selectedChoice: config.selectedChoice,
            endingKind: config.endingKind,
            // One story = one sessionId, so the server counts a free story once, not per retry
            sessionId: config.sessionId
          }
        }
      });

      const processingTime = Date.now() - startTime;

      // PAYWALL: the server refused a new story (free limit used). Show the
      // trial paywall; never fall through to template content.
      if (isFreeLimitError(error, data)) {
        announceFreeLimitReached();
        throw new FreeStoryLimitError();
      }

      if (error) {
        throw new Error(error.message || 'Edge function error');
      }

      if (!data || !data.success) {
        throw new Error(data?.error || 'Story generation failed');
      }

      DebugLogger.log('network', 'Story generation successful', {
        processingTime,
        pagesGenerated: data.pages?.length || 0,
        storyLength: data.story?.length || 0
      });

      // Phase 2: Apply centralized grammar processing via process-story-content
      DebugLogger.log('story', 'Applying centralized grammar processing');
      
      let processedPages = data.pages;
      try {
        const { data: processResult, error: processError } = await supabase.functions.invoke('process-story-content', {
          body: {
            pages: data.pages || [],
            userInfo: this.reconstructUserInfoFromBundle(bundle),
            sessionId: generateSessionIdWithPrefix('ai-generation')
          }
        });

        if (processError) {
          DebugLogger.warn('story', 'Grammar processing failed, using raw pages', processError);
        } else if (processResult?.success && processResult?.processedPages) {
          processedPages = processResult.processedPages;
          DebugLogger.log('story', 'Grammar processing successful', processResult.processingMetadata);
        }
      } catch (processError) {
        DebugLogger.warn('story', 'Grammar processing failed, using raw pages', processError);
      }

      return {
        success: true,
        story: data.story,
        pages: processedPages,
        choices: data.choices,
        metadata: {
          vocabCompliance: data.vocabCompliance || 0,
          processingTime,
          authorVoice: 'AI-Selected',
          endingKind: data.metadata?.endingKind
        }
      };

    } catch (error) {
      DebugLogger.error('network', 'Edge function call failed', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Map string difficulty to DifficultyLevel enum
   */
  private static mapToDifficultyLevel(difficulty?: string): DifficultyLevel {
    const validLevels: DifficultyLevel[] = [...BACKEND_DIFFICULTIES];
    const normalized = difficulty?.toLowerCase() as DifficultyLevel;
    return validLevels.includes(normalized) ? normalized : 'easy';
  }

  /**
   * Validate story against vocabulary integration
   */
  static validateGeneratedStory(
    story: string,
    vocabularyIntegration: VocabularyIntegration,
    userName?: string
  ): { isValid: boolean; compliance: number; issues: string[] } {
    const validation = VocabularyService.validateSentenceWithPriority(
      story,
      vocabularyIntegration,
      userName
    );

    const issues: string[] = [];
    
    if (validation.invalidWords.length > 0) {
      issues.push(`Invalid words: ${validation.invalidWords.join(', ')}`);
    }
    
    if (validation.compliancePercentage < vocabularyIntegration.systemVocabulary.complianceTarget) {
      issues.push(`Low vocabulary compliance: ${Math.round(validation.compliancePercentage * 100)}%`);
    }

    return {
      isValid: validation.isValid,
      compliance: validation.compliancePercentage,
      issues
    };
  }

  /**
   * Get educational vocabulary instructions based on grade level and difficulty
   */
  private static getEducationalVocabularyInstructions(gradeLevel: number, difficultyLevel?: string): string {
    const gradeInstructions = {
      0: "📚 VOCABULARY TARGET (use 50%+ of these): Pre-K vocabulary following Dolch Pre-Primer sight words (40 essential words like: a, and, away, big, blue, can, come, down, find, for). These are foundational reading words for Pre-K learners.",
      1: "📚 VOCABULARY TARGET (use 50%+ of these): 1st-2nd grade vocabulary following Dolch Primer + Fry's First 100 words (includes: after, again, an, any, as, ask, by, could, every, fly, from, give, going, had, has, her, him, his, how, just). These support early reading development.",
      2: "📚 VOCABULARY TARGET (use 50%+ of these): 2nd-3rd grade vocabulary following Dolch Grade 1-2 + Fry's words 101-300 (includes: around, because, before, best, both, buy, call, cold, does, don't, fast, first, five, found, gave, goes, green, its, made, many, off, or, pull, read, right, sing, sit, sleep, tell, their, these, those, upon, us, use, very, wash, which, why, wish, work, would, write, your). These words build reading fluency.",
      3: "📚 VOCABULARY TARGET (use 50%+ of these): 4th-5th grade vocabulary following Common Core Grade 4-5 + Fry's words 301-600 (includes more complex words like: beautiful, country, decided, discover, during, enough, especially, February, finally, happened, important, interesting, library, neither, probably, question, surprised, together, usually, weight). These expand academic vocabulary.",
      4: "📚 VOCABULARY TARGET (use 50%+ of these): Middle/high school vocabulary following Academic Word List + Oxford 3000 + Common Core Tier 2 academic vocabulary (includes sophisticated words like: analyze, approach, appropriate, assume, category, concept, consist, constitute, create, define, demonstrate, element, establish, estimate, evaluate, factor, identify, indicate, individual, interpret, method, occur, percent, period, policy, principle, procedure, process, require, research, respond, role, section, significant, similar, source, specific, structure, theory, vary). These prepare for advanced academic work."
    };
    
    const baseInstruction = gradeInstructions[gradeLevel as keyof typeof gradeInstructions] || gradeInstructions[1];
    
    // Add difficulty-specific guidance
    const difficultyGuidance = difficultyLevel ? ` Focus on ${difficultyLevel} level complexity within this grade range.` : '';
    
    return baseInstruction + difficultyGuidance;
  }

  /**
   * Extract user data from resolved bundle for formatUserPrompt (also used for process-story-content)
   */
  private static extractUserInfoFromBundle(storyContent: string): Record<string, any> {
    let extractedData: Record<string, any> = {
      userName: 'Child',
      specialRequest: 'adventure story',
      vocabularyInstructions: 'age-appropriate vocabulary',
      seed: Math.floor(Math.random() * 10000)
    };
    
    try {
      // Safe Character Info JSON extraction with validation
      const matches = storyContent.match(/Character Info: ({.*})/);
      if (matches?.[1]) {
        try {
          const parsed = JSON.parse(matches[1]);
          if (parsed && typeof parsed === 'object') {
            extractedData = { ...extractedData, ...parsed };
          }
        } catch (jsonError) {
          DebugLogger.warn('story', 'JSON parsing failed, using AI defaults', safeErrorMessage(jsonError));
        }
      }
      
      // Safe regex-based extraction with null checks
      const vocabMatch = storyContent.match(/Vocabulary: (.*?)(?:\.|$)/);
      if (vocabMatch?.[1]) {
        extractedData.vocabularyInstructions = vocabMatch[1];
      }
      
      const themeMatch = storyContent.match(/Theme: (.*?)(?:\.|Vocabulary)/);
      if (themeMatch?.[1]) {
        extractedData.specialRequest = themeMatch[1];
      }
      
    } catch (error) {
      DebugLogger.warn('story', 'Bundle extraction failed, AI will create appropriate content', safeErrorMessage(error));
    }
    
    return extractedData;
  }

  /**
   * Reconstruct UserInfo object from bundle for grammar processing compatibility
   */
  private static reconstructUserInfoFromBundle(bundle: StoryGenerationBundle): UserInfo {
    // Extract character info from storyContent
    const extractedData = this.extractUserInfoFromBundle(bundle.storyContent);
    
    // Reconstruct UserInfo interface
    return {
      name: extractedData.name || extractedData.userName || 'Child',
      age: extractedData.age || 5,
      nativeLanguage: extractedData.nativeLanguage || 'en',
      difficultyLevel: extractedData.difficultyLevel || 'beginner',
      gradeLevel: normalizeGrade(extractedData.gradeLevel) ?? GRADES[0],
      grade: normalizeGrade(extractedData.gradeLevel) ?? GRADES[0],
      learningGoal: 'improve-english-reading' as LearningGoal,
      avatar: {
        type: (extractedData.avatarType || 'prefer-not-to-answer') as AvatarType,
        skinTone: 'light'
      },
      specialRequest: extractedData.specialRequest || '',
      favoriteColor: extractedData.favoriteColor,
      favoriteAnimal: extractedData.favoriteAnimal, 
      favoriteFood: extractedData.favoriteFood,
      hobbies: extractedData.hobbies
    };
  }

  /**
   * Map grade level to difficulty for backward compatibility
   */
  private static mapGradeLevelToDifficulty(gradeLevel: number): string {
    if (gradeLevel === 0) return 'beginner';
    if (gradeLevel === 1) return 'easy';
    if (gradeLevel === 2) return 'medium';
    if (gradeLevel === 3) return 'hard';
    return 'expert';
  }

  /**
   * Get processing analytics
   */
  static getProcessingAnalytics() {
    return {
      cacheHits: 0, // TODO: Implement cache analytics
      averageProcessingTime: 0,
      vocabularySources: ['form', 'special_request', 'teacher_words', 'system'],
      totalGenerations: 0
    };
  }
}