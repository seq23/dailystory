// Clean Deploy: 2025-01-30T12:00:00Z - Enhanced with resilient loader
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "../_shared/serve.ts";
import { memoizedImport, createTieredSupabaseClient, createImportFailureResponse } from '../_shared/resilientLoader.ts';
import { DifficultyLevelMapper } from '../_shared/DifficultyLevelMapper.ts';
import { getPerPageTokenLimit, getStoryPrompt, formatUserPrompt, resolvePromptPlaceholders } from '../_shared/storyPrompts.ts';
import { ENHANCED_LEVEL_0_VOCABULARY } from '../_shared/vocabulary/dolchPrePrimer.ts';
import { handleStreamlinedGeneration } from './streamlined-handler.ts';
import { groupStoryResponse } from '../_shared/groupStory.ts';
import { privacyLaneForRequest, withPrivacyLane } from '../_shared/privacyLane.ts';
import { checkFreeStoryAllowance, freeLimitResponse, writeStoryPage, type AllowanceResult } from '../_shared/freeStoryAllowance.ts';
import { paidCallRefusal, adminUserIds, identifyCaller, chargeCall } from "../_shared/paidCallGuardDeno.ts";

// Supabase client will be created inside handler for better error handling

const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-t2r-guest',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, HEAD',
  'Access-Control-Max-Age': '600',
  'Vary': 'Origin, Access-Control-Request-Headers',
}

// Diagnostic function to check API key availability
function validateOpenAIApiKey(): { isValid: boolean; error?: string } {
  const apiKey = Deno.env.get('OPENAI_API_KEY');
  console.log('🔍 DIAGNOSTIC: Checking OpenAI API key availability', {
    hasApiKey: !!apiKey,
    keyPrefix: apiKey ? apiKey.substring(0, 7) + '...' : 'none',
    timestamp: new Date().toISOString()
  });
  
  if (!apiKey) {
    return { isValid: false, error: 'OPENAI_API_KEY environment variable not set' };
  }
  
  if (!apiKey.startsWith('sk-')) {
    return { isValid: false, error: 'Invalid OpenAI API key format' };
  }
  
  if (apiKey.length < 20) {
    return { isValid: false, error: 'OpenAI API key appears to be incomplete' };
  }
  
  return { isValid: true };
}

// ============================================================================
// SIMPLIFIED STORY GENERATION - DEBLOATED VERSION
// Template processing moved to dedicated template-service edge function
// ============================================================================

// Name formatting utilities for proper capitalization
class NameFormatter {
  static capitalize(name: string): string {
    if (!name || typeof name !== 'string') return '';
    
    const trimmed = name.trim();
    if (!trimmed) return '';
    
    // Handle hyphenated names (Mary-Jane -> Mary-Jane)
    if (trimmed.includes('-')) {
      return trimmed.split('-')
        .map(part => this.capitalizeWord(part))
        .join('-');
    }
    
    // Handle multiple words (Mary Jane -> Mary Jane)
    if (trimmed.includes(' ')) {
      return trimmed.split(' ')
        .map(part => this.capitalizeWord(part))
        .join(' ');
    }
    
    // Single word
    return this.capitalizeWord(trimmed);
  }
  
  private static capitalizeWord(word: string): string {
    if (!word) return '';
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  }
}

// Color converter utility
const HEX_TO_COLOR_MAP: Record<string, string> = {
  '#3B82F6': 'blue',
  '#EF4444': 'red', 
  '#10B981': 'green',
  '#F59E0B': 'yellow',
  '#8B5CF6': 'purple',
  '#EC4899': 'pink',
  '#F97316': 'orange',
  '#06B6D4': 'cyan',
  '#84CC16': 'lime',
  '#6366F1': 'indigo',
  '#14B8A6': 'teal',
  '#F43F5E': 'rose',
  '#A855F7': 'violet',
  '#22C55E': 'emerald'
};

function ensureColorName(color: string | undefined): string {
  if (!color) return 'blue';
  if (!color?.startsWith('#')) {
    return color || 'blue';
  }
  const colorName = HEX_TO_COLOR_MAP[color.toLowerCase()];
  return colorName || 'blue';
}

// Hair color mapping for English speakers only
function getHairColorForSkinTone(skinTone: string | undefined): string | null {
  if (!skinTone) return null;
  
  const hairColorMap: Record<string, string> = {
    'pale': 'red hair',
    'light': 'blonde hair', 
    'medium': 'brown hair',
    'olive': 'black hair',
    'dark': 'textured natural hair'
  };
  
  return hairColorMap[skinTone] || null;
}

// All template arrays removed - moved to template-service edge function
// This saves ~900 lines of hardcoded template data

// Removed: EnhancedFallbackManager - replaced by template-service edge function

// Removed: getFallbackTemplate and getEnhancedFallbackPages - replaced by template-service calls

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { 
      status: 204, 
      headers: corsHeaders 
    });
  }

  // Health endpoint
  if (req.method === 'HEAD' && new URL(req.url).pathname === '/health') {
    return new Response(null, { 
      status: 200, 
      headers: { 
        ...corsHeaders,
        'x-health': 'true', 
        'Cache-Control': 'no-store' 
      }
    });
  }

  // Health check endpoint
  if (req.method === 'GET' || req.method === 'HEAD') {
    console.log('📊 Health check requested');
    return new Response(JSON.stringify({ status: 'healthy' }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }

  // Paid call (../_shared/paidCallGuard.ts): a signed-in user or a guest pass (the
  // guest sample story), never the anon key alone; limited per user, per guest, per
  // guest IP and per day. If the counter cannot be reached the call is refused (503),
  // and the guest page shows its backup story.
  {
    const refused = await paidCallRefusal(req, 'generate-adaptive-story', corsHeaders, { signInFor: 'to make a new story' });
    if (refused) return refused;
  }

  // ── Fire-and-forget: Log anonymous geo from Cloudflare CDN headers ──
  try {
    const country = req.headers.get('cf-ipcountry') || req.headers.get('x-country') || null;
    if (country) {
      const region = req.headers.get('cf-ipregion') || req.headers.get('x-region') || null;
      const city = req.headers.get('cf-ipcity') || req.headers.get('x-city') || null;
      const geoClient = await createTieredSupabaseClient().catch(() => null);
      if (geoClient) {
        // Upsert: increment request_count for today's country/region/city combo
        geoClient.rpc('upsert_daily_country_stat', {
          p_country: country,
          p_region: region,
          p_city: city,
        }).then(() => {}).catch(() => {});
        // If RPC doesn't exist yet, fall back to insert
        geoClient.from('daily_country_stats').upsert({
          stat_date: new Date().toISOString().split('T')[0],
          country,
          region,
          city,
          request_count: 1,
        }, { onConflict: 'stat_date,country,region,city' }).then(() => {}).catch(() => {});
      }
    }
  } catch (_geoErr) {
    // Non-blocking — never fail the main request
  }

  // Read request body once at the top to avoid double consumption
  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch (error) {
    console.error('❌ Failed to read request body:', error);
    return new Response(JSON.stringify({ 
      success: false, 
      error: 'Failed to read request body' 
    }), { 
      status: 400, 
      headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
    });
  }

  // Input validation
  try {
    const parsed = JSON.parse(rawBody);
    const { safeValidateRequest } = await import('../_shared/inputValidation.ts');
    const { StoryRequestSchema } = await import('../_shared/inputValidation.ts');
    const result = safeValidateRequest(StoryRequestSchema, parsed);
    if (!result.success) {
      console.warn('⚠️ Input validation failed:', result.error);
      return new Response(JSON.stringify({ success: false, error: 'Invalid request data' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
  } catch (valErr) {
    // If validation module fails to load, allow request (fail open) but log
    console.warn('Input validation skipped:', valErr);
  }

  // Create Supabase client inside handler for better error handling
  let supabase;
  try {
    supabase = await createTieredSupabaseClient();
  } catch (error) {
    console.error('Failed to create Supabase client:', error);
    
    // TIER 3: Emergency Template Service Fallback - Fixed detection and body forwarding
    if (error instanceof Error && (((error.message || '').toLowerCase().includes('supabase_unavailable')) || ((error.message || '').toLowerCase().includes('service unavailable')))) {
      console.log('🚨 TIER 3 ACTIVATED: Routing to template service for emergency content generation');
      
      try {
        // Use the already-read request body
        
        const templateServiceUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/template-service`;
        console.log('📡 Calling template service at:', templateServiceUrl);
        
        const templateResponse = await fetch(templateServiceUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${Deno.env.get('SUPABASE_ANON_KEY')}`
          },
          body: rawBody // Forward original body intact
        });
        
        if (templateResponse.ok) {
          console.log('✅ Template service responded successfully - forwarding response');
          return templateResponse;
        } else {
          console.error('❌ Template service failed:', templateResponse.status);
        }
      } catch (templateError) {
        console.error('💥 Template service error:', templateError);
      }
    }
    
    // TIER 4 NUCLEAR FALLBACK: Emergency rhyming content when all systems fail
    console.log('🚨🚨 TIER 4 ACTIVATED: Nuclear fallback - Emergency rhyming content');
    
    try {
      // Parse request body to extract user info for personalized emergency content
      let userInfo = null;
      try {
        const requestData = JSON.parse(rawBody);
        userInfo = requestData.config?.userInfo || requestData.userInfo;
      } catch (parseError) {
        console.log('⚠️ Could not parse user info for emergency content, using defaults');
      }
      
      const userName = userInfo?.name || 'Friend';
      
      // Emergency rhyming content templates (recreated from ErrorHandlingManager)
      const rhymingTemplates = [
        [
          `Oh dear ${userName}, our story machine took a little rest,`,
          `Sometimes computers need breaks to work their very best!`,
          `Click the magic "Try Again" button that you can see,`,
          `And soon a wonderful new story there will be!`
        ],
        [
          `Whoops-a-daisy ${userName}, our story elves went to play,`,
          `They're fixing all the gears in their magical way!`,
          `Press "Try Again" when you're ready for more fun,`,
          `Your amazing adventure has only just begun!`
        ],
        [
          `Hello there ${userName}, our story box needs a snack,`,
          `Give it just a moment and it will bounce right back!`,
          `The "Try Again" button is your magical key,`,
          `To unlock the stories that are waiting to be free!`
        ]
      ];
      
      // Add helpful instruction for max retries
      const maxRetryMessage = [
        `If three little tries don't make it quite right,`,
        `Don't worry, don't fret - everything's still bright!`,
        `Come back in a few minutes to try once more,`,
        `Or tell us what happened - we'd love to explore!`
      ];
      
      // Select random template
      const randomIndex = Math.floor(Math.random() * rhymingTemplates.length);
      const emergencyContent = [...rhymingTemplates[randomIndex], ...maxRetryMessage];
      
      // Return emergency response in proper story format
      const emergencyResponse = {
        success: true,
        pages: emergencyContent,
        source: 'emergency_fallback',
        difficulty: userInfo?.difficulty || 'beginner',
        rhymes: true,
        explanation: 'Emergency creative content activated when all story generation systems are unavailable',
        metadata: {
          tier: 4,
          fallback_type: 'nuclear_emergency',
          template_index: randomIndex,
          timestamp: new Date().toISOString()
        }
      };
      
      console.log('✅ TIER 4 SUCCESS: Emergency rhyming content generated');
      
      return new Response(JSON.stringify(emergencyResponse), {
        status: 503, // Service unavailable but with emergency content
        headers: { 
          ...corsHeaders, 
          'Content-Type': 'application/json',
          'X-Emergency-Fallback': 'true',
          'X-Story-Source': 'tier4_nuclear'
        }
      });
      
    } catch (emergencyError) {
      console.error('💥💥 TIER 4 FAILED: Even emergency content failed:', emergencyError);
    }
    
    return createImportFailureResponse(error, 'generate-adaptive-story');
  }

  // Log request diagnostics
  const contentType = req.headers.get('content-type') || 'unknown';
  const contentLength = req.headers.get('content-length') || 'unknown';
  console.log('📨 REQUEST DIAGNOSTICS:', {
    method: req.method,
    contentType,
    contentLength,
    timestamp: new Date().toISOString()
  });

  // Safe request body parsing
  let requestBody = null;
  
  try {
    // Use the already-read raw body
    
    // Check for empty body
    if (!rawBody || rawBody.trim().length === 0) {
      console.warn('⚠️ Empty request body received');
      return new Response(JSON.stringify({
        success: false,
        error: 'Empty body; expected JSON with { bundle, config }'
      }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Parse JSON safely
    try {
      requestBody = JSON.parse(rawBody);
      console.log('✅ Request body parsed successfully', {
        hasBundle: !!requestBody.bundle,
        hasConfig: !!requestBody.config
      });
    } catch (jsonError) {
      console.error('❌ Invalid JSON in request body:', jsonError instanceof Error ? jsonError.message : String(jsonError));
      return new Response(JSON.stringify({
        success: false,
        error: 'Invalid JSON'
      }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // "Read to a group" (/schools/read): the server builds the whole prompt from a topic and a
    // grade, and applies the same free-story allowance to a body of its own (../_shared/groupStory.ts).
    if (requestBody.group !== undefined) {
      return await groupStoryResponse(requestBody, corsHeaders, {
        allowance: (body) => checkFreeStoryAllowance(req, body),
        refuse: (refused) => freeLimitResponse(refused as Parameters<typeof freeLimitResponse>[0], corsHeaders),
        write: (allowed, run) => writeStoryPage(allowed as AllowanceResult, corsHeaders, run),
      });
    }

    // PAYWALL: a signed-in account without a subscription gets 3 free stories in total.
    const allowance = await checkFreeStoryAllowance(req, requestBody);
    if (!allowance.allowed) {
      console.log('🔒 Free story limit reached', { used: allowance.used, limit: allowance.limit });
      return freeLimitResponse(allowance, corsHeaders);
    }

    // UNIFIED 4-TIER ARCHITECTURE: Handle pre-processed bundles from StoryGenerationService
    if (requestBody.bundle) {
      console.log('🎯 Processing bundle request');
      // School children's text only on no-training/no-retention routes (../_shared/privacyLane.ts).
      // Decided from the signed-in account in the database; every model call in the handler inherits it.
      const lane = await privacyLaneForRequest(req, requestBody);
      return await writeStoryPage(allowance, corsHeaders, () => withPrivacyLane(lane, () => handleStreamlinedGeneration(requestBody)));
    }
    
    // Missing bundle - proper error message
    console.warn('⚠️ Request missing bundle parameter');
    return new Response(JSON.stringify({
      success: false,
      error: 'Legacy direct calls deprecated. Please send { bundle, config }'
    }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
    
  } catch (error) {
    console.error('💥 Story generation UNHANDLED error:', {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      timestamp: new Date().toISOString()
    });
    
    // Ensure CORS headers on all error responses
    return new Response(JSON.stringify({
      success: false,
      error: error instanceof Error ? error.message : 'Story generation failed'
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});