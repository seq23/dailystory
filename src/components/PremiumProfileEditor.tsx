import { uiText, useUiLanguage } from "@/i18n/uiText";
import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { DebugLogger } from '@/services/DebugLogger';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { User, Save, CheckCircle, BookOpen } from "lucide-react";
import { useLanguageSync } from "@/hooks/useLanguageSync";
import type { UserInfo, Grade, LanguageCode } from "@/types";

interface PremiumProfileEditorProps {
  userInfo: UserInfo;
  onSave: (updatedUserInfo: UserInfo) => void;
  onCancel: () => void;
  /** Opens the one place children are listed and edited (My account). */
  onManageChildren: () => void;
}

export const PremiumProfileEditor = ({ userInfo, onSave, onCancel, onManageChildren }: PremiumProfileEditorProps) => {
  useUiLanguage();
  const { toast } = useToast();
  // Ensure default values to prevent persistence issues
  const [formData, setFormData] = useState<UserInfo>({
    ...userInfo,
    name: userInfo.name || 'Reader',
    age: userInfo.age || 7,
    grade: userInfo.grade || 'K',
    nativeLanguage: userInfo.nativeLanguage || 'en',
    difficultyLevel: userInfo.difficultyLevel || 'beginner'
  });
  const [isSaving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const { syncLanguagesForPremium } = useLanguageSync();


  useEffect(() => {
    const changed = JSON.stringify(formData) !== JSON.stringify(userInfo);
    setHasChanges(changed);
  }, [formData, userInfo]);

  const handleSave = async () => {
    setSaving(true);
    try {
      DebugLogger.log('ui', 'PremiumProfileEditor: Saving reading settings...', {
        name: formData.name,
        age: formData.age,
        grade: formData.grade,
        nativeLanguage: formData.nativeLanguage,
        difficultyLevel: formData.difficultyLevel
      });
      await onSave(formData);
      toast({
        title: uiText("Saved: reading settings"),
        description: uiText("Language and reading level are saved for your children's stories."),
        duration: 4000,
      });
      setHasChanges(false);
      DebugLogger.log('ui', 'PremiumProfileEditor: Reading settings saved');
    } catch (error) {
      DebugLogger.error('auth', 'PremiumProfileEditor: Save failed', error);
      toast({
        title: uiText("Save Failed"),
        description: uiText("Unable to save your changes. Please try again in a moment."),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    if (hasChanges) {
      if (confirm(uiText('Are you sure? Your changes will be lost.'))) {
        onCancel();
      }
    } else {
      onCancel();
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-gradient-primary/20 rounded-full">
            <User className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-foreground">{uiText("Reading settings")}</h1>
            <p className="text-muted-foreground">{uiText("Language and reading level for stories. Each child's name, grade and picture are under \"Your children\".")}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Basic Information */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <User className="w-5 h-5" />
              {uiText("Language")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="language">{uiText("Native Language")}</Label>
              <Select
                value={formData.nativeLanguage}
                onValueChange={(value) => {
                  const newLanguage = value as LanguageCode;
                  syncLanguagesForPremium(newLanguage, (language) => {
                    setFormData(prev => ({ ...prev, nativeLanguage: language }));
                  });
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder={uiText("Select language")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="en">{uiText("English")}</SelectItem>
                  <SelectItem value="es">{uiText("Spanish")}</SelectItem>
                  <SelectItem value="fr">{uiText("French")}</SelectItem>
                  <SelectItem value="ar">{uiText("Arabic")}</SelectItem>
                  <SelectItem value="zh">{uiText("Chinese")}</SelectItem>
                  <SelectItem value="hi">{uiText("Hindi")}</SelectItem>
                  <SelectItem value="pt">{uiText("Portuguese")}</SelectItem>
                  <SelectItem value="ur">{uiText("Urdu")}</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {uiText("Changing your native language will update the interface language. Story content and navigation will remain in their original format.")}
              </p>
            </div>

          </CardContent>
        </Card>

        {/* Reading & Story Preferences */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookOpen className="w-5 h-5" />
              {uiText("Reading & Story Preferences")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1 rounded-md border border-muted/60 p-3">
              <p className="font-medium">{uiText("Reading level: set for each child")}</p>
              <p className="text-sm text-muted-foreground">
                {uiText("Each child starts at their school grade. While reading, tap \"Make it easier\" or \"Make it harder\" on the story page; the next page changes and that child's level is remembered for their next story.")}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="storyLanguage">{uiText("Story Language Preference")}</Label>
              <Select
                value={"en"}
                onValueChange={(value) => setFormData(prev => ({ ...prev, storyLanguagePreference: value as LanguageCode }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder={uiText("Select story language")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="en">{uiText("English Stories")}</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{uiText("Only English is supported for stories at this time.")}</p>
            </div>
          </CardContent>
        </Card>

        {/* Children: name, grade, age and picture live on each child */}
        <Card className="border-muted/60 lg:col-span-2">
          <CardContent className="pt-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium">{uiText("Your children")}</p>
              <p className="text-sm text-muted-foreground">{uiText("Names, grades and pictures are kept on each child.")}</p>
            </div>
            <Button variant="outline" onClick={onManageChildren}>{uiText("Manage your children →")}</Button>
          </CardContent>
        </Card>
      </div>

      {/* Action Buttons */}
      <div className="flex items-center justify-between pt-6 border-t">
        <Button
          variant="outline"
          onClick={handleCancel}
          disabled={isSaving}
        >
          {uiText("Cancel")}
        </Button>
        
        <div className="flex items-center gap-3">
          {hasChanges && (
            <Badge variant="secondary" className="animate-pulse">
              {uiText("Unsaved changes")}
            </Badge>
          )}
          <Button
            onClick={handleSave}
            disabled={!hasChanges || isSaving}
            className="min-w-[120px]"
          >
            {isSaving ? (
              <>
                <Save className="w-4 h-4 mr-2 animate-spin" />
                {uiText("Saving...")}
              </>
            ) : (
              <>
                <CheckCircle className="w-4 h-4 mr-2" />
                {uiText("Save settings")}
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
};