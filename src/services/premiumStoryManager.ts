// Premium Story Management Service
import { supabase } from '@/integrations/supabase/client';
import { DebugLogger } from '@/services/DebugLogger';
import { Story, UserInfo, DifficultyLevel } from '@/types/index';
import { deleteStoryAndPictures, keepStoryPictures, picturesInStory } from '@/services/savedStoryPictures';

export interface SavedStory {
  id: string;
  title: string;
  content: Story;
  difficulty: DifficultyLevel;
  /** The grade it was written at; older saves have none (their card shows the grade band). */
  readingGrade?: string | null;
  wordCount: number;
  estimatedReadingTime: number;
  userPreferences: Record<string, any>;
  tags: string[];
  isFavorite: boolean;
  createdAt: Date;
  updatedAt: Date;
  /** Set by a save: pictures the story has, and how many of them are now stored with it. */
  pictures?: { kept: number; wanted: number };
}

export interface UserPreferences {
  id?: string;
  userId: string;
  displayName?: string;
  age?: number;
  gradeLevel?: string;
  nativeLanguage?: string;
  learningGoal?: string;
  avatarType?: string;
  avatarSkinTone?: string;
  readingPreferences?: Record<string, any>;
  storyPreferences?: Record<string, any>;
  isPremium?: boolean;
}

export interface StoryCollection {
  id: string;
  name: string;
  description?: string;
  storyIds: string[];
  isDefault: boolean;
  createdAt: Date;
}

export class PremiumStoryManager {
  
  /**
   * Save a story for premium users
   */
  static async saveStory(
    story: Story,
    userInfo: UserInfo,
    tags: string[] = [],
    isFavorite: boolean = false,
    imageCacheMetadata?: any
  ): Promise<SavedStory> {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw new Error('User must be authenticated to save stories');
    }

    const savedStoryData = {
      user_id: user.id,
      title: story.title,
      content: story as any, // JSON serializable
      difficulty: story.difficulty,
      // The grade the story was written at, shown on its card as "Reads at …".
      reading_grade: (story as { readingGrade?: string }).readingGrade ?? null,
      word_count: story.wordCount,
      estimated_reading_time: story.estimatedReadingTime,
      user_preferences: {
        name: userInfo.name,
        age: userInfo.age
        // Personalization data (avatar, colors, etc.) will come from child profiles when active child is selected
      } as any, // JSON serializable
      tags,
      is_favorite: isFavorite,
      image_cache_metadata: imageCacheMetadata || {}
    };

    // Re-saving a story opened from the library updates that entry instead of adding a copy
    // (26 Oct 2026: a re-opened story saved again as a second entry, retitled with the parent's
    // name). The library entry keeps its own title.
    const storyKey = (story as any)?.id ? String((story as any).id) : null;
    const existing = storyKey
      ? (await supabase
          .from('saved_stories')
          .select('id, title')
          .eq('user_id', user.id)
          .eq('content->>id', storyKey)
          .limit(1)
          .maybeSingle()).data
      : null;

    const { data, error } = existing
      ? await supabase
          .from('saved_stories')
          .update({ ...savedStoryData, title: existing.title, updated_at: new Date().toISOString() } as any)
          .eq('id', existing.id)
          .eq('user_id', user.id)
          .select()
          .single()
      : await supabase
          .from('saved_stories')
          .insert(savedStoryData)
          .select()
          .single();

    if (error) {
      DebugLogger.error('auth', `Error saving story: ${error.message}`);
      throw new Error('Failed to save story');
    }

    // The record is saved; now copy its pictures into the account's own storage.
    const saved = this.mapToSavedStory(data);
    saved.pictures = await keepStoryPictures(saved.id, picturesInStory(story, imageCacheMetadata));
    return saved;
  }

  /**
   * Get all saved stories for the current user
   */
  static async getSavedStories(sortBy: 'created_at' | 'title' | 'difficulty' = 'created_at'): Promise<SavedStory[]> {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw new Error('User must be authenticated to view saved stories');
    }

    const { data, error } = await supabase
      .from('saved_stories')
      .select('*')
      .eq('user_id', user.id)
      .order(sortBy, { ascending: sortBy === 'title' });

    if (error) {
      DebugLogger.error('auth', `Error fetching saved stories: ${error.message}`);
      throw new Error('Failed to fetch saved stories');
    }

    return (data || []).map(this.mapToSavedStory);
  }

  /**
   * Get a specific saved story by ID
   */
  static async getSavedStory(storyId: string): Promise<SavedStory | null> {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw new Error('User must be authenticated');
    }

    const { data, error } = await supabase
      .from('saved_stories')
      .select('*')
      .eq('id', storyId)
      .eq('user_id', user.id)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return null; // Story not found
      }
      DebugLogger.error('auth', `Error fetching saved story: ${error.message}`);
      throw new Error('Failed to fetch saved story');
    }

    return this.mapToSavedStory(data);
  }

  /**
   * Delete a saved story
   */
  static async deleteSavedStory(storyId: string): Promise<void> {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw new Error('User must be authenticated');
    }

    try {
      // The server removes the stored pictures first, then the record.
      await deleteStoryAndPictures(storyId);
    } catch (error) {
      DebugLogger.error('auth', `Error deleting story: ${error instanceof Error ? error.message : error}`);
      throw new Error('Failed to delete story');
    }
  }

  /**
   * Toggle favorite status of a story
   */
  static async toggleFavorite(storyId: string): Promise<void> {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw new Error('User must be authenticated');
    }

    // First get current status
    const { data: currentStory, error: fetchError } = await supabase
      .from('saved_stories')
      .select('is_favorite')
      .eq('id', storyId)
      .eq('user_id', user.id)
      .single();

    if (fetchError) {
      throw new Error('Story not found');
    }

    const { error } = await supabase
      .from('saved_stories')
      .update({ is_favorite: !currentStory.is_favorite })
      .eq('id', storyId)
      .eq('user_id', user.id);

    if (error) {
      DebugLogger.error('auth', `Error updating favorite status: ${error.message}`);
      throw new Error('Failed to update favorite status');
    }
  }

  /**
   * Save or update user preferences (simplified for account holder only)
   */
  static async saveUserPreferences(userInfo: UserInfo): Promise<UserPreferences> {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw new Error('User must be authenticated');
    }

    const preferences = {
      user_id: user.id,
      display_name: userInfo.name,
      age: userInfo.age,
      grade_level: userInfo.grade,
      native_language: userInfo.nativeLanguage,
      learning_goal: userInfo.learningGoal,
      avatar_type: 'prefer-not-to-answer', // Account holder has neutral avatar
      avatar_skin_tone: 'medium',
      is_premium: true
    };

    const { data, error } = await supabase
      .from('user_preferences')
      .upsert(preferences, { onConflict: 'user_id' })
      .select()
      .single();

    if (error) {
      DebugLogger.error('auth', `Error saving user preferences: ${error.message}`);
      throw new Error('Failed to save user preferences');
    }

    return this.mapToUserPreferences(data);
  }

  /**
   * Get user preferences
   */
  static async getUserPreferences(): Promise<UserPreferences | null> {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return null;
    }

    const { data, error } = await supabase
      .from('user_preferences')
      .select('*')
      .eq('user_id', user.id)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return null; // No preferences found
      }
      DebugLogger.error('auth', `Error fetching user preferences: ${error.message}`);
      throw new Error('Failed to fetch user preferences');
    }

    return this.mapToUserPreferences(data);
  }

  /**
   * Search saved stories
   */
  static async searchStories(query: string, filters?: {
    difficulty?: DifficultyLevel;
    tags?: string[];
    isFavorite?: boolean;
  }): Promise<SavedStory[]> {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw new Error('User must be authenticated');
    }

    let queryBuilder = supabase
      .from('saved_stories')
      .select('*')
      .eq('user_id', user.id);

    // Text search in title
    if (query) {
      queryBuilder = queryBuilder.ilike('title', `%${query}%`);
    }

    // Apply filters
    if (filters?.difficulty) {
      queryBuilder = queryBuilder.eq('difficulty', filters.difficulty);
    }

    if (filters?.isFavorite !== undefined) {
      queryBuilder = queryBuilder.eq('is_favorite', filters.isFavorite);
    }

    if (filters?.tags && filters.tags.length > 0) {
      queryBuilder = queryBuilder.overlaps('tags', filters.tags);
    }

    const { data, error } = await queryBuilder.order('created_at', { ascending: false });

    if (error) {
      DebugLogger.error('auth', `Error searching stories: ${error.message}`);
      throw new Error('Failed to search stories');
    }

    return (data || []).map(this.mapToSavedStory);
  }

  /**
   * Convert UserInfo to UserPreferences format (account holder only)
   */
  static userInfoToPreferences(userInfo: UserInfo): UserPreferences {
    return {
      userId: '', // Will be set when saving
      displayName: userInfo.name,
      age: userInfo.age,
      gradeLevel: userInfo.grade,
      nativeLanguage: userInfo.nativeLanguage,
      learningGoal: userInfo.learningGoal,
      avatarType: 'prefer-not-to-answer',
      avatarSkinTone: 'medium',
      isPremium: true
    };
  }

  /**
   * Convert UserPreferences to UserInfo format (account holder only)
   */
  static preferencesToUserInfo(preferences: UserPreferences): UserInfo {
    return {
      name: preferences.displayName || '',
      age: preferences.age || 6,
      grade: (preferences.gradeLevel as any) || 'K',
      nativeLanguage: (preferences.nativeLanguage as any) || 'en',
      learningGoal: (preferences.learningGoal as any) || 'improve-english-reading',
      avatar: {
        type: 'prefer-not-to-answer',
        skinTone: 'medium'
      },
      // All preferences left optional - no dishonest assumptions
      specialRequest: ''
    };
  }

  // Helper methods
  private static mapToSavedStory(data: any): SavedStory {
    return {
      id: data.id,
      title: data.title,
      content: data.content,
      difficulty: data.difficulty,
      readingGrade: data.reading_grade ?? data.content?.readingGrade ?? null,
      wordCount: data.word_count,
      estimatedReadingTime: data.estimated_reading_time,
      userPreferences: data.user_preferences,
      tags: data.tags || [],
      isFavorite: data.is_favorite,
      createdAt: new Date(data.created_at),
      updatedAt: new Date(data.updated_at)
    };
  }

  private static mapToUserPreferences(data: any): UserPreferences {
    return {
      id: data.id,
      userId: data.user_id,
      displayName: data.display_name,
      age: data.age,
      gradeLevel: data.grade_level,
      nativeLanguage: data.native_language,
      learningGoal: data.learning_goal,
      avatarType: data.avatar_type,
      avatarSkinTone: data.avatar_skin_tone,
      readingPreferences: data.reading_preferences,
      storyPreferences: data.story_preferences,
      isPremium: data.is_premium
    };
  }
}

export default PremiumStoryManager;