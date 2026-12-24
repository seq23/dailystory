import DOMPurify from 'dompurify';
import { LeanSecurity } from './LeanSecurity';
import type { IncidentKind } from '../../supabase/functions/_shared/incidentFields';

/** What a parent reads: one plain line per kind, never the name of the check that found it. */
const PLAIN_LINE = {
  address: 'Looks like an address',
  phone_number: 'Looks like a phone number',
  school: 'Looks like a school name',
  full_name: 'Looks like a full name',
  birth_date: 'Looks like a birth date',
  contact: 'Looks like contact details',
  personal_detail: 'Looks like private details',
  email: 'Looks like an email or web address',
} satisfies Partial<Record<IncidentKind, string>>;

export class InputSanitizer {
  private static config = {
    ALLOWED_TAGS: [],
    ALLOWED_ATTR: [],
    KEEP_CONTENT: true,
    RETURN_DOM: false,
    RETURN_DOM_FRAGMENT: false,
    RETURN_DOM_IMPORT: false,
    SANITIZE_DOM: true,
    WHOLE_DOCUMENT: false,
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input']
  };

  /**
   * Sanitize user input for story generation
   */
  static sanitizeStoryInput(input: string): string {
    if (!input || typeof input !== 'string') return '';
    
    // Remove script tags and dangerous content
    const cleaned = DOMPurify.sanitize(input.trim(), this.config);
    
    // Additional validation for story content
    const words = cleaned.split(/\s+/);
    if (words.length > 50) {
      return words.slice(0, 50).join(' ') + '...';
    }
    
    return cleaned;
  }

  /**
   * Sanitize user profile information
   */
  static sanitizeUserInfo(input: string): string {
    if (!input || typeof input !== 'string') return '';
    
    const cleaned = DOMPurify.sanitize(input.trim(), this.config);
    
    // Limit length for user profile fields
    return cleaned.length > 100 ? cleaned.slice(0, 100) : cleaned;
  }

  /**
   * Sanitize theme input for validation
   */
  static sanitizeThemeInput(input: string): string {
    if (!input || typeof input !== 'string') return '';
    
    // First sanitize with DOMPurify
    const cleaned = DOMPurify.sanitize(input.trim(), this.config);
    
    // Additional theme-specific cleaning
    return cleaned
      .replace(/[<>\"']/g, '') // Remove remaining dangerous characters
      .replace(/\s+/g, ' ') // Normalize whitespace
      .trim()
      .slice(0, 50); // Limit length
  }

  /**
   * Validate and sanitize file names or IDs
   */
  static sanitizeIdentifier(input: string): string {
    if (!input || typeof input !== 'string') return '';
    
    // Remove all non-alphanumeric characters except hyphens and underscores
    return input.replace(/[^a-zA-Z0-9\-_]/g, '').slice(0, 50);
  }

  // Advanced character substitution patterns for leetspeak detection
  private static readonly leetspeakPatterns = [
    { pattern: /[0o]/gi, replacement: 'o' },
    { pattern: /[1!|]/gi, replacement: 'i' },
    { pattern: /[3e]/gi, replacement: 'e' },
    { pattern: /[4a@]/gi, replacement: 'a' },
    { pattern: /[5s\$]/gi, replacement: 's' },
    { pattern: /[7t]/gi, replacement: 't' },
    { pattern: /[8b]/gi, replacement: 'b' },
    { pattern: /[9g]/gi, replacement: 'g' },
    { pattern: /[6g]/gi, replacement: 'g' },
    { pattern: /[2z]/gi, replacement: 'z' },
    { pattern: /[+t]/gi, replacement: 't' },
    { pattern: /[\*]/gi, replacement: '' },
    { pattern: /[_]/gi, replacement: '' }
  ];

  // Semantic context patterns for inappropriate combinations
  private static readonly semanticPatterns = [
    { pattern: /\b(bad|hot|sexy|fine|nasty)\s+(hoe?s?|girl?s?|boy?s?|bitch|chick?s?)\b/gi, reason: 'inappropriate description' },
    { pattern: /\b(big|huge|small|tiny)\s+(boob?s?|tit?s?|butt?s?|ass|dick?s?|penis|vagina)\b/gi, reason: 'inappropriate body reference' },
    { pattern: /\b(having|want|need|like)\s+(sex|intercourse|coitus|fucking|mating)\b/gi, reason: 'inappropriate sexual content' },
    { pattern: /\b(my|our|the)\s+(house|home|address|location)\s+(at|on|is)\s+\d/gi, reason: 'personal location information', kind: 'address' as const },
    { pattern: /\b(born|birthday|bday)\s+(on|at|in)?\s*\d+[\/\-\.]\d+/gi, reason: 'personal birth information', kind: 'birth_date' as const },
    { pattern: /\b(call|text|email|contact)\s+me\s+(at|on)?\s*[\d\-\(\)]/gi, reason: 'personal contact request', kind: 'contact' as const }
  ];

  /**
   * Multi-pass text normalization for comprehensive detection
   */
  private static normalizeText(input: string): string {
    let normalized = input.toLowerCase().trim();
    
    // Pass 1: Apply leetspeak substitutions
    this.leetspeakPatterns.forEach(({ pattern, replacement }) => {
      normalized = normalized.replace(pattern, replacement);
    });
    
    // Pass 3: Remove extra spaces and punctuation for word boundary detection
    normalized = normalized.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ');
    
    return normalized;
  }

  /**
   * Enhanced COPPA compliance validation with multi-layered semantic analysis
   */
  static validateChildSafeInput(input: string, context: 'name' | 'interest' | 'theme' | 'general' = 'general'): {
    isValid: boolean;
    issues: string[];
    suggestions?: string[];
    /** Which kinds of personal information were found. Never the text. */
    kinds?: IncidentKind[];
  } {
    if (!input || typeof input !== 'string') {
      return { isValid: false, issues: ['Input is required'] };
    }

    const cleaned = input.trim();
    // A whole wish may be as long as the story server accepts (500).
    const maxLength = context === 'name' || context === 'theme' ? 50 : context === 'interest' ? 100 : 500;
    if (cleaned.length > maxLength) {
      return {
        isValid: false,
        issues: [`Input exceeds the maximum length of ${maxLength} characters`],
        suggestions: [`Please keep input within ${maxLength} characters`],
      };
    }
    const normalized = this.normalizeText(cleaned);
    const issues: string[] = [];
    const suggestions: string[] = [];
    const kinds = new Set<IncidentKind>();

    // Pass 1: Check content using lean security
    const unsafeLanguage = /\b(stupid|stopid|hell|heck|sucks?|hate|violen(?:ce|t)|fight(?:ing)?|war|weapons?)\b/i;
    const isClean = LeanSecurity.isContentClean(cleaned) &&
      LeanSecurity.isContentClean(normalized) && !unsafeLanguage.test(normalized);
    if (!isClean) {
      issues.push('Contains inappropriate language or content');
      if (context === 'name') {
        suggestions.push('Please use only your child\'s first name without inappropriate words');
      } else if (context === 'interest') {
        suggestions.push('Try child-friendly activities like "reading", "animals", "sports"');
      } else if (context === 'theme') {
        suggestions.push('Consider fun, age-appropriate themes like "adventure", "friendship", "magic"');
      } else {
        suggestions.push('Please use appropriate language suitable for children');
      }
    }

    // Pass 2: Check semantic context patterns for inappropriate combinations
    for (const { pattern, reason, kind } of this.semanticPatterns) {
      pattern.lastIndex = 0;
      const matchesNormalized = pattern.test(normalized);
      pattern.lastIndex = 0;
      if (matchesNormalized || pattern.test(cleaned)) {
        issues.push(kind ? PLAIN_LINE[kind] : `Contains ${reason} not suitable for children`);
        if (kind) kinds.add(kind);
        suggestions.push('Please rephrase using child-friendly language');
      }
    }

    // Pass 3: Enhanced personal information patterns
    const personalInfoPatterns = {
      contact: /\b(phone|email|address|location|where\s+(i|we|you)\s+live|(meet|contact|call|text|find)\s+me)\b/i,
      personal: /\b((last|full|real)[\s-]*name|password|ssn|social\s*security|birth\s*date|birth\s*day\s+is)\b/i,
      personalInfo: /\b(\d{3}[-.]?\d{3}[-.]?\d{4}|\(\d{3}\)\s*\d{3}[-.]?\d{4}|\d{3}-?\d{2}-?\d{4})\b/,
      // A house number, up to four name words (never a small joining word), then a whole street word.
      addresses: /\b\d+\s+(?:(?!(?:a|an|the|to|of|in|on|and|or|who|that|is|are|with|for|go|goes|find|finds)\b)[A-Za-z'.]+\s+){1,4}\b(street|st|avenue|ave|road|rd|drive|dr|lane|ln|boulevard|blvd|way|ct|court|place|pl|circle|cir|trail|pkwy|parkway|hunt)\b(?!\s+(?:a|an|the|to)\b)/i,
      birthdays: /\b(0?[1-9]|1[0-2])[\/\-\.](0?[1-9]|[12][0-9]|3[01])[\/\-\.](\d{2,4})\b/,
      myHouse: /\b(my\s+address|where\s+i\s+live|my\s+(house|home)\s+(number|(is\s+)?(at|on))|i\s+live\s+at|i\s+live\s+on\s+\d)\b/i,
      school: /\b(elementary|(middle|high)\s+school)\b/i,
      spokenPhone: /\b(?:zero|one|two|three|four|five|six|seven|eight|nine)(?:[\s-]+(?:zero|one|two|three|four|five|six|seven|eight|nine)){6,}\b/i,
      name: /\s/,
    };

    // Pass 4: Context-specific validation
    const contextChecks = {
      name: ['personal', 'personalInfo', 'addresses', 'birthdays', 'school', 'spokenPhone', 'name'],
      interest: ['contact', 'personalInfo', 'addresses', 'birthdays', 'myHouse', 'school', 'spokenPhone'],
      theme: ['contact', 'personal', 'personalInfo', 'addresses', 'birthdays', 'myHouse', 'school', 'spokenPhone'],
      general: ['contact', 'personal', 'personalInfo', 'addresses', 'birthdays', 'myHouse', 'school', 'spokenPhone']
    };

    const checksToRun = contextChecks[context] || contextChecks.general;
    const kindOf: Record<keyof typeof personalInfoPatterns, keyof typeof PLAIN_LINE> = {
      contact: 'contact',
      personal: 'personal_detail',
      personalInfo: 'phone_number',
      addresses: 'address',
      birthdays: 'birth_date',
      myHouse: 'address',
      school: 'school',
      spokenPhone: 'phone_number',
      name: 'full_name',
    };
    
    for (const checkType of checksToRun) {
      const pattern = personalInfoPatterns[checkType as keyof typeof personalInfoPatterns];
      // "Lincoln High" is a school; "flies high" and "jump really high" are not.
      const namedSchool = checkType === 'school' &&
        /\b(at|to)\s+[A-Z][a-z]+(\s+[A-Z][a-z]+)?\s+(High|Middle)\b/.test(cleaned);
      if (namedSchool || pattern.test(cleaned) || pattern.test(normalized)) {
        issues.push(PLAIN_LINE[kindOf[checkType as keyof typeof personalInfoPatterns]]);
        kinds.add(kindOf[checkType as keyof typeof personalInfoPatterns]);
        
        if (context === 'name') {
          suggestions.push('Please use only your child\'s first name');
        } else {
          suggestions.push('Please remove any personal information like addresses, phone numbers, or birthdays');
        }
      }
    }

    // URL or email detection
    if (/[@.]/.test(cleaned) && (cleaned.includes('.com') || cleaned.includes('@'))) {
      issues.push(PLAIN_LINE.email);
      kinds.add('email');
      suggestions.push('Please remove any email addresses or websites');
    }

    // Phone and zip numbers: seven or more digits however they are spaced, or five in a row.
    // "200 stars", "the year 3000" and "counts down 5 4 3 2 1" are not.
    if (/(?:\d[\s.\-()]*){7,}|\d{5}/.test(cleaned)) {
      issues.push('Number sequences detected - avoid sharing personal numbers');
      kinds.add('number_sequence');
      suggestions.push('Please remove any phone numbers or personal identifiers');
    }

    return {
      isValid: issues.length === 0,
      issues: [...new Set(issues)], // two checks can find one kind
      suggestions: suggestions.length > 0 ? suggestions : undefined,
      kinds: [...kinds]
    };
  }

  /**
   * Real-time validation for form fields
   */
  static validateFieldRealtime(field: string, value: string, context: 'name' | 'interest' | 'theme' | 'general' = 'general'): {
    sanitized: string;
    validation: ReturnType<typeof InputSanitizer.validateChildSafeInput>;
  } {
    const sanitized = this.sanitizeUserInfo(value);
    const validation = this.validateChildSafeInput(value, context);
    
    return { sanitized, validation };
  }
}

/**
 * The script-capable elements (script, iframe, object, embed) that `input` would create if it were
 * rendered as HTML, read by the browser's own HTML parser. A regex such as /<script.*?<\/script>/
 * misses `</script >`, upper case, line breaks and unclosed tags (CodeQL js/bad-tag-filter).
 */
export function activeMarkupIn(input: string): string[] {
  if (!/[<]/.test(input)) return [];
  const doc = new DOMParser().parseFromString(input, 'text/html');
  return [...new Set([...doc.querySelectorAll('script, iframe, object, embed')].map((el) => el.localName))];
}
