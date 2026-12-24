import { shortDuration } from '@/i18n/duration';
import { uiText, useUiLanguage } from "@/i18n/uiText";
// Premium Story Library Component
import React, { useState, useEffect } from 'react';
import { GRADES, type Grade } from "@/lib/grades";
import { readsAtLabel, storyGrades } from "@/lib/readingLevelMap";
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Heart, Search, Trash2, Play, BookOpen, Clock, Tag } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import useEmblaCarousel from 'embla-carousel-react';

import { toast } from '@/hooks/use-toast';
import { PremiumStoryManager, SavedStory } from '@/services/premiumStoryManager';
import { DifficultyLevel, Story } from '@/types/index';
import { BatchImageService } from '@/services/BatchImageService';
import { DebugLogger } from '@/services/DebugLogger';

interface PremiumStoryLibraryProps {
  onLoadStory: (story: Story) => void;
  onStartNewStory: () => void;
  currentStory?: Story;
  pageImages?: Record<number, string>; // CRITICAL: Add pageImages prop for saving
}

export const PremiumStoryLibrary: React.FC<PremiumStoryLibraryProps> = ({
  onLoadStory,
  onStartNewStory,
  currentStory,
  pageImages = {} // CRITICAL: Extract pageImages prop
}) => {
  useUiLanguage();
  const [savedStories, setSavedStories] = useState<SavedStory[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  // Story level filter: a grade, or all. Old level names stay internal (docs/reading-levels.md).
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('all');
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState<string | null>(null);
  const { isMobile, isTablet } = useIsMobile();
  const isDeck = isMobile || isTablet;
  const pageSize = isMobile ? 6 : isTablet ? 8 : 12;
  const [page, setPage] = useState(1);
  const [emblaRef] = useEmblaCarousel({ align: 'start', dragFree: false, loop: false });
  const [generatingImages, setGeneratingImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    loadSavedStories();
  }, []);

  const loadSavedStories = async () => {
    try {
      setLoading(true);
      const stories = await PremiumStoryManager.getSavedStories('created_at');
      setSavedStories(stories);
      setPage(1);
    } catch (error) {
      DebugLogger.error('story', 'Error loading saved stories', error);
      toast({
        title: uiText("Error"),
        description: uiText("Failed to load your saved stories."),
        variant: 'destructive'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async () => {
    if (!searchQuery.trim() && selectedDifficulty === 'all' && !showFavoritesOnly) {
      loadSavedStories();
      return;
    }

    try {
      setLoading(true);
      const filters: any = {};
      
      
      if (showFavoritesOnly) {
        filters.isFavorite = true;
      }

      const found = await PremiumStoryManager.searchStories(searchQuery, filters);
      const stories = selectedDifficulty === 'all'
        ? found
        : found.filter((st) => storyGrades(st.readingGrade, st.difficulty).includes(selectedDifficulty as Grade));
      setSavedStories(stories);
      setPage(1);
    } catch (error) {
      DebugLogger.error('story', 'Error searching stories', error);
      toast({
        title: uiText("Error"),
        description: uiText("Failed to search stories."),
        variant: 'destructive'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleToggleFavorite = async (storyId: string) => {
    try {
      await PremiumStoryManager.toggleFavorite(storyId);
      setSavedStories(prev => 
        prev.map(story => 
          story.id === storyId 
            ? { ...story, isFavorite: !story.isFavorite }
            : story
        )
      );
      toast({
        title: uiText("Success"),
        description: uiText("Story favorite status updated."),
      });
    } catch (error) {
      DebugLogger.error('story', 'Error toggling favorite', error);
      toast({
        title: uiText("Error"),
        description: uiText("Failed to update favorite status."),
        variant: 'destructive'
      });
    }
  };

  const handleDeleteStory = async (storyId: string) => {
    try {
      await PremiumStoryManager.deleteSavedStory(storyId);
      setSavedStories(prev => prev.filter(story => story.id !== storyId));
      setDeleteDialogOpen(null);
      toast({
        title: uiText("Success"),
        description: uiText("Story deleted successfully."),
      });
    } catch (error) {
      DebugLogger.error('story', 'Error deleting story', error);
      toast({
        title: uiText("Error"),
        description: uiText("Failed to delete story."),
        variant: 'destructive'
      });
    }
  };

  const handleSaveCurrentStory = async () => {
    if (!currentStory) {
      toast({
        title: uiText("No Story"),
        description: uiText("No current story to save."),
        variant: 'destructive'
      });
      return;
    }

    try {
      const userInfo = {
        name: 'Premium User',
        age: 8,
        grade: '2nd' as any,
        nativeLanguage: 'en' as any,
        learningGoal: 'improve-english-reading' as any,
        avatar: { type: 'prefer-not-to-answer' as any, skinTone: 'medium' as any },
        favoriteColor: 'blue',
        favoriteAnimal: 'dog',
        hobbies: 'reading',
        favoriteFood: 'cookies',
        specialRequest: ''
      };

      // CRITICAL FIX: Use pageImages prop instead of empty object
      const storyToSave = {
        ...currentStory,
        imageCacheMetadata: pageImages // Use actual current images from CleanStoryDisplay
      };

      const saved = await PremiumStoryManager.saveStory(storyToSave, userInfo, ['recent'], false);
      
      toast({
        title: uiText("Success"),
        description: saved.pictures && saved.pictures.kept < saved.pictures.wanted
          ? uiText("Story saved, but some pictures were not. Save it again in a moment.")
          : uiText("Story saved to your library!"),
      });
      
      loadSavedStories();
    } catch (error) {
      DebugLogger.error('story', 'Error saving story', error);
      toast({
        title: uiText("Error"),
        description: uiText("Failed to save story."),
        variant: 'destructive'
      });
    }
  };

  // Phase 3: Library error recovery helper functions
  const hasPartialImages = (story: SavedStory): boolean => {
    // Check if story has content to potentially generate images for
    const storyArray = Array.isArray(story.content) ? story.content : [];
    return storyArray.length > 0; // Show button for all stories with content
  };

  const handleGenerateMissingImages = async (story: SavedStory) => {
    if (generatingImages[story.id]) return;
    
    setGeneratingImages(prev => ({ ...prev, [story.id]: true }));
    
    try {
      const userInfo = {
        name: 'Premium User',
        age: 8,
        grade: '2nd' as any,
        nativeLanguage: 'en' as any,
        learningGoal: 'improve-english-reading' as any,
        avatar: { type: 'prefer-not-to-answer' as any, skinTone: 'medium' as any },
        favoriteColor: 'blue',
        favoriteAnimal: 'dog',
        hobbies: 'reading',
        favoriteFood: 'cookies',
        specialRequest: ''
      };

      const existingImages: Record<number, string> = {};
      // For now, assume no existing images since we don't have that data structure
      
      const storyArray = Array.isArray(story.content) ? story.content : [];
      if (!storyArray.length) return;

      const updatedImages = await BatchImageService.generateMissingImages(
        storyArray,
        existingImages,
        userInfo,
        {
          onProgress: (completed, total) => {
            DebugLogger.log('image', 'Generating images progress', { completed, total });
          }
        }
      );

      DebugLogger.log('image', 'Generated images for library story', updatedImages);

      toast({
        title: uiText("Success"),
        description: uiText("Images generated successfully!"),
      });

      loadSavedStories();
    } catch (error) {
      DebugLogger.error('image', 'Error generating missing images', error);
      toast({
        title: uiText("Error"),
        description: uiText("Failed to generate images."),
        variant: 'destructive'
      });
    } finally {
      setGeneratingImages(prev => ({ ...prev, [story.id]: false }));
    }
  };

  const formatDate = (date: Date) => {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(date);
  };


  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
        <span className="ml-2">{uiText("Loading your story library...")}</span>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* No heading of its own: the page around it (My Stories, Story Library) has the one heading. */}
      {currentStory && (
        <div className="flex justify-end gap-2">
          <Button onClick={handleSaveCurrentStory} variant="outline">
            <BookOpen className="w-4 h-4 mr-2" />
            {uiText("Save Current Story")}
          </Button>
        </div>
      )}

      {/* Search and Filters */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <CardTitle className="text-lg">{uiText("Find Your Stories")}</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col lg:flex-row gap-3 lg:gap-4 items-stretch lg:items-end">
            <div className="flex-1">
              <Input
                placeholder={uiText("Search stories by title...")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
              />
            </div>
            <Select value={selectedDifficulty} onValueChange={(value) => setSelectedDifficulty(value)}>
              <SelectTrigger className="h-auto min-h-10 w-full text-start lg:w-44 [&>span]:line-clamp-none" data-testid="library-reads-at">
                <SelectValue placeholder={uiText("Story level: any grade")} />
              </SelectTrigger>
              <SelectContent className="z-50">
                <SelectItem value="all">{uiText("Story level: any grade")}</SelectItem>
                {GRADES.map((g) => (
                  <SelectItem key={g} value={g}>{readsAtLabel(g)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant={showFavoritesOnly ? "default" : "outline"}
              onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}
              className="w-full lg:w-auto"
            >
              <Heart className={`w-4 h-4 mr-2 ${showFavoritesOnly ? 'fill-current' : ''}`} />
              {uiText("Favorites")}
            </Button>
            <Button onClick={handleSearch} className="w-full lg:w-auto">
              <Search className="w-4 h-4 mr-2" />
              {uiText("Search")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Stories Grid */}
      {savedStories.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center p-12">
            <BookOpen className="w-16 h-16 text-muted-foreground mb-4" />
            <h3 className="text-xl font-semibold mb-2">{uiText("No Stories Yet")}</h3>
            <p className="text-muted-foreground text-center mb-4">
              {uiText("Start creating amazing stories to build your personal library!")}
            </p>
            <Button onClick={onStartNewStory}>
              {uiText("Create Your First Story")}
            </Button>
          </CardContent>
        </Card>
) : isDeck ? (
          <div className="overflow-hidden touch-pan-y" ref={emblaRef}>
            <div className="flex gap-4">
              {savedStories.map((story) => (
                <div key={story.id} className="basis-[88%] md:basis-[70%] shrink-0">
                  <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader>
                      <div className="flex justify-between items-start">
                        <div className="flex-1">
                          <CardTitle className="text-base sm:text-lg line-clamp-2">{story.title}</CardTitle>
                          <CardDescription className="mt-1 text-xs sm:text-sm">
                            {formatDate(story.createdAt)}
                          </CardDescription>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleToggleFavorite(story.id)}
                          aria-label={story.isFavorite ? uiText("Unfavorite") : uiText("Favorite")}
                        >
                          <Heart 
                            className={`w-4 h-4 ${
                              story.isFavorite 
                                ? 'fill-red-500 text-red-500' 
                                : 'text-muted-foreground hover:text-red-500'
                            }`} 
                          />
                        </Button>
                      </div>
                    </CardHeader>

                    <CardContent>
                      <div className="space-y-3">
                        <div className="flex items-center gap-3 flex-wrap">
                          <Badge variant="secondary" data-testid="story-reads-at">{readsAtLabel(story.readingGrade, story.difficulty)}</Badge>
                          <div className="flex items-center text-xs sm:text-sm text-muted-foreground">
                            <Clock className="w-3 h-3 mr-1" />
                            {shortDuration(story.estimatedReadingTime)}
                          </div>
                          <div className="flex items-center text-xs sm:text-sm text-muted-foreground">
                            <BookOpen className="w-3 h-3 mr-1" />
                            {story.wordCount} {uiText("words")}
                          </div>
                        </div>
                      </div>
                    </CardContent>

                    <CardFooter className="flex items-center gap-2">
                      <Button 
                        onClick={() => onLoadStory({ ...story.content, savedId: story.id } as Story)}
                        className="flex-1"
                      >
                        <Play className="w-4 h-4 mr-2" />
                        {uiText("Read Story")}
                      </Button>
                      
                      {hasPartialImages(story) && (
                        <Button 
                          variant="outline" 
                          size="sm"
                          onClick={() => handleGenerateMissingImages(story)}
                          disabled={generatingImages[story.id]}
                          className="text-xs"
                        >
                          {generatingImages[story.id] ? uiText("Generating...") : uiText("Fix Images")}
                        </Button>
                      )}

                      <Dialog open={deleteDialogOpen === story.id} onOpenChange={(open) => setDeleteDialogOpen(open ? story.id : null)}>
                        <DialogTrigger asChild>
                          <Button variant="outline" size="icon" aria-label={uiText("Delete story")}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </DialogTrigger>
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle>{uiText("Delete Story")}</DialogTitle>
                            <DialogDescription>
                              {uiText("Are you sure you want to delete \"")}{story.title}{uiText("\"? This action cannot be undone.")}
                            </DialogDescription>
                          </DialogHeader>
                          <DialogFooter>
                            <Button 
                              variant="outline" 
                              onClick={() => setDeleteDialogOpen(null)}
                            >
                              {uiText("Cancel")}
                            </Button>
                            <Button 
                              variant="destructive" 
                              onClick={() => handleDeleteStory(story.id)}
                            >
                              {uiText("Delete")}
                            </Button>
                          </DialogFooter>
                        </DialogContent>
                      </Dialog>
                    </CardFooter>
                  </Card>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4 md:gap-6">
            {(() => {
              const totalPages = Math.max(1, Math.ceil(savedStories.length / pageSize));
              const start = (page - 1) * pageSize;
              const end = start + pageSize;
              const displayedStories = savedStories.slice(start, end);
              return (
                <>
                  {displayedStories.map((story) => (
                    <Card key={story.id} className="hover:shadow-lg transition-shadow">
                      <CardHeader>
                        <div className="flex justify-between items-start">
                          <div className="flex-1">
                            <CardTitle className="text-base sm:text-lg line-clamp-2">{story.title}</CardTitle>
                            <CardDescription className="mt-1 text-xs sm:text-sm">
                              {formatDate(story.createdAt)}
                            </CardDescription>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleFavorite(story.id)}
                          >
                            <Heart 
                              className={`w-4 h-4 ${
                                story.isFavorite 
                                  ? 'fill-red-500 text-red-500' 
                                  : 'text-muted-foreground hover:text-red-500'
                              }`} 
                            />
                          </Button>
                        </div>
                      </CardHeader>
                      
                      <CardContent>
                        <div className="space-y-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge variant="secondary" data-testid="story-reads-at">{readsAtLabel(story.readingGrade, story.difficulty)}</Badge>
                            <div className="flex items-center text-xs sm:text-sm text-muted-foreground">
                              <Clock className="w-3 h-3 mr-1" />
                              {shortDuration(story.estimatedReadingTime)}
                            </div>
                            <div className="flex items-center text-xs sm:text-sm text-muted-foreground">
                              <BookOpen className="w-3 h-3 mr-1" />
                              {story.wordCount} {uiText("words")}
                            </div>
                          </div>
                          
                          {story.tags.length > 0 && (
                            <div className="hidden sm:flex flex-wrap gap-1">
                              {story.tags.slice(0, 3).map((tag, index) => (
                                <Badge key={index} variant="secondary" className="text-xs">
                                  <Tag className="w-2 h-2 mr-1" />
                                  {tag}
                                </Badge>
                              ))}
                              {story.tags.length > 3 && (
                                <Badge variant="secondary" className="text-xs">
                                  +{story.tags.length - 3} {uiText("more")}
                                </Badge>
                              )}
                            </div>
                          )}
                        </div>
                      </CardContent>
          
                      <CardFooter className="flex justify-between">
                        <Button 
                          onClick={() => onLoadStory({ ...story.content, savedId: story.id } as Story)}
                          className="flex-1 mr-2"
                        >
                          <Play className="w-4 h-4 mr-2" />
                          {uiText("Read Story")}
                        </Button>
                        
                        <Dialog open={deleteDialogOpen === story.id} onOpenChange={(open) => setDeleteDialogOpen(open ? story.id : null)}>
                          <DialogTrigger asChild>
                            <Button variant="outline" size="sm">
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </DialogTrigger>
                          <DialogContent>
                            <DialogHeader>
                              <DialogTitle>{uiText("Delete Story")}</DialogTitle>
                              <DialogDescription>
                                {uiText("Are you sure you want to delete \"")}{story.title}{uiText("\"? This action cannot be undone.")}
                              </DialogDescription>
                            </DialogHeader>
                            <DialogFooter>
                              <Button 
                                variant="outline" 
                                onClick={() => setDeleteDialogOpen(null)}
                              >
                                {uiText("Cancel")}
                              </Button>
                              <Button 
                                variant="destructive" 
                                onClick={() => handleDeleteStory(story.id)}
                              >
                                {uiText("Delete")}
                              </Button>
                            </DialogFooter>
                          </DialogContent>
                        </Dialog>
                      </CardFooter>
                    </Card>
                  ))}
                  {/* Pagination Controls */}
                  <div className="col-span-full flex items-center justify-center gap-2 mt-2">
                    <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                      {uiText("Prev")}
                    </Button>
                    <span className="text-sm text-muted-foreground">{uiText("Page")} {page} {uiText("of")} {Math.max(1, Math.ceil(savedStories.length / pageSize))}</span>
                    <Button variant="outline" size="sm" disabled={page >= Math.ceil(savedStories.length / pageSize)} onClick={() => setPage((p) => Math.min(Math.ceil(savedStories.length / pageSize), p + 1))}>
                      {uiText("Next")}
                    </Button>
                  </div>
                </>
              );
            })()}
          </div>
      )}
    </div>
  );
};

export default PremiumStoryLibrary;