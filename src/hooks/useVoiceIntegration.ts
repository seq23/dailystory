import { useRef, useCallback } from 'react';
import { charlotteVoiceService } from '@/services/CharlotteVoiceService';
import { useConversation } from '@11labs/react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

import { useCharlotteAudioCoordination } from './useCharlotteAudioCoordination';
import { DebugLogger } from '@/services/DebugLogger';
import { helperChild, helperVariables, replyTitle, replyWord, type HelperChild } from '@/lib/voiceHelperText';
import { voiceRefusalMessage } from '@/lib/voiceRefusal';

/**
 * Hook to integrate the main UI voice buttons with the SimpleVoiceCommands system
 */
export const useVoiceIntegration = () => {
  const voiceSystemRef = useRef<any>(null);
  const { canCharlotteSpeak, requestCharlotteSpeech, releaseCharlotteSpeech } = useCharlotteAudioCoordination();

  // Enhanced word context resolution function.
  // No log here or in the tools below holds a word or a tool's arguments: the helper knows the
  // child's first name, so either one can carry it.
  const getContextualWord = (providedWord?: string): string => {
    DebugLogger.log('audio', 'Getting contextual word');
    
    if (providedWord && providedWord.trim()) {
      DebugLogger.log('audio', 'Using provided word');
      return providedWord.trim();
    }
    
    // Check global word context (set by InteractiveWord system)
    const hoveredWord = (window as any).__hoveredWord;
    const lastSelectedWord = (window as any).__lastSelectedWord;
    
    DebugLogger.log('audio', 'Global word context:', { hasHovered: !!hoveredWord, hasSelected: !!lastSelectedWord });
    
    if (hoveredWord?.trim()) {
      DebugLogger.log('audio', 'Using hovered word');
      return hoveredWord.trim();
    }
    if (lastSelectedWord?.trim()) {
      DebugLogger.log('audio', 'Using last selected word');
      return lastSelectedWord.trim();
    }
    
    DebugLogger.log('audio', 'No word context found');
    return ''; // Will trigger clarification request
  };

  // A reply is sent to the voice helper: it names a word only when the word is not the reader's name.
  // Set when a session starts, from the server's verdict; null means no name is sent.
  const childRef = useRef<HelperChild | null>(null);
  const said = (word: string) => replyWord(word, childRef.current, (window as any).__userName);

  // Define client tools for voice commands - Enhanced Charlotte/Buddy capabilities
  const clientTools = {
    play: () => {
      DebugLogger.log('audio', 'Voice command: play');
      
      // Check if Charlotte can speak before responding
      if (!canCharlotteSpeak()) {
        DebugLogger.log('audio', 'Charlotte deferring play command due to audio conflict');
        return "I'll wait until the current audio finishes";
      }
      
      const text = (window as any).__pageContentString || '';
      const hash = (window as any).__pageContentHash || undefined;
      
      if (text) {
        // Brief delay to let Charlotte finish her acknowledgment
        setTimeout(() => {
          charlotteVoiceService.charlotteReadStory(text, (wordIndex: number) => {
            // Word highlighting handled by Charlotte's unified service
            DebugLogger.log('audio', `Voice command triggered word highlight: ${wordIndex}`);
          }).catch((error) => DebugLogger.error('audio', 'Voice integration Charlotte story error:', error));
        }, 200);
        return "Got it!"; // Very brief response to avoid audio conflicts
      }
      return "No story content available to read";
    },
    
    stop: () => {
      DebugLogger.log('audio', 'Voice command: stop');
      // Brief delay to let Charlotte finish her acknowledgment
      setTimeout(() => {
        charlotteVoiceService.stop();
      }, 100);
      return "Got it!"; // Very brief response to avoid audio conflicts
    },
    
    pause: () => {
      DebugLogger.log('audio', 'Voice command: pause');
      // Brief delay to let Charlotte finish her acknowledgment
      setTimeout(() => {
        charlotteVoiceService.stop();
      }, 100);
      return "Got it!"; // Very brief response to avoid audio conflicts
    },
    
    next: () => {
      DebugLogger.log('audio', 'Voice command: next page - navigating forward');
      // Brief delay to let Charlotte finish her acknowledgment
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('reader:navigate', { 
          detail: { direction: 'next' } 
        }));
      }, 100);
      return "Going to the next page now!";
    },
    
    previous: () => {
      DebugLogger.log('audio', 'Voice command: previous page - navigating backward');
      // Brief delay to let Charlotte finish her acknowledgment
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('reader:navigate', { 
          detail: { direction: 'prev' } 
        }));
      }, 100);
      return "Going back to the previous page!";
    },
    
    // ENHANCED WORD ASSISTANCE TOOLS with Context Awareness
    wordHelp: (args: any) => {
      const word = getContextualWord(args?.word || args?.text);
      DebugLogger.log('audio', 'Voice command: general word help');
      
      if (word) {
        // Trigger comprehensive word help modal or voice explanation
        window.dispatchEvent(new CustomEvent('voice:wordHelp', { 
          detail: { word, action: 'general' }
        }));
        return `Let me help you with ${said(word)}. I can pronounce it, explain what it means, or break it into syllables!`;
      }
      return "Please tell me which word you'd like help with, or hover over a word and ask again!";
    },

    hearWord: (args: any) => {
      const word = getContextualWord(args?.word || args?.text);
      DebugLogger.log('audio', 'Voice command: hear word');
      
      if (word) {
        // Use existing VoiceHoverController functionality
        window.dispatchEvent(new CustomEvent('voice:hover:word', {
          detail: { word, action: 'hear' }
        }));
        return `Here's how ${said(word)} sounds!`;
      }
      return "Please tell me which word you'd like to hear, or hover over a word and ask again!";
    },

    explainWord: (args: any) => {
      const word = getContextualWord(args?.word || args?.text);
      DebugLogger.log('audio', 'Voice command: explain word');
      
      if (word) {
        // Use existing VoiceHoverController functionality  
        window.dispatchEvent(new CustomEvent('voice:hover:word', {
          detail: { word, action: 'explain' }
        }));
        return `Let me explain what ${said(word)} means!`;
      }
      return "Please tell me which word you'd like me to explain, or hover over a word and ask again!";
    },

    syllableWord: (args: any) => {
      const word = getContextualWord(args?.word || args?.text);
      DebugLogger.log('audio', 'Voice command: syllables');
      
      if (word) {
        // Enhanced syllable breakdown with counting (using Charlotte's service)
        charlotteVoiceService.charlotteSyllableWord(word);
        
        return `Breaking down ${said(word)} into syllables for you!`;
      }
      return "Please tell me which word you'd like me to break into syllables, or hover over a word and ask again!";
    },

    // Quiz commands
    startQuiz: () => {
      DebugLogger.log('audio', 'Voice command: start quiz');
      window.dispatchEvent(new CustomEvent('voice:quiz', {
        detail: { action: 'start' }
      }));
      // Never the title: it can hold the reader's first name.
      const title = replyTitle((window as any).__storyTitle, childRef.current, (window as any).__userName);
      return `Great! Let's start a quiz about ${title ? `"${title}"` : 'your story'}!`;
    },

    askQuestion: (args: any) => {
      DebugLogger.log('audio', 'Voice command: ask question');
      const { question, options } = args || {};
      
      if (question && options) {
        let response = `Here's your question: ${question.question || question}. `;
        if (options && Array.isArray(options)) {
          response += 'Your options are: ';
          options.forEach((option: string, index: number) => {
            response += `${String.fromCharCode(65 + index)}: ${option}. `;
          });
        }
        response += 'What is your answer?';
        return response;
      }
      
      return "Here's your quiz question!";
    },

    processAnswer: (args: any) => {
      DebugLogger.log('audio', 'Voice command: process answer');
      const answer = args?.answer || args?.text || args;
      
      window.dispatchEvent(new CustomEvent('voice:quiz', {
        detail: { 
          action: 'answer', 
          data: { 
            answerText: answer,
            answerIndex: args?.index 
          } 
        }
      }));
      
      return "Got your answer! Let me check that...";
    },

    endQuiz: () => {
      DebugLogger.log('audio', 'Voice command: end quiz');
      window.dispatchEvent(new CustomEvent('voice:quiz', {
        detail: { action: 'end' }
      }));
      return "Great job completing the quiz!";
    }
  };

  const {
    status,
    isSpeaking,
    startSession,
    endSession
  } = useConversation({ 
    clientTools,
    onConnect: () => {
      DebugLogger.log('audio', 'Connected to Charlotte (Buddy) via integration hook');
      
      // Register Charlotte as active voice system
      window.dispatchEvent(new CustomEvent('audio:request', { detail: { system: 'charlotte' } }));
      
      // Dispatch voice status event for UI updates
      window.dispatchEvent(new CustomEvent('voice:status', { 
        detail: { status: 'listening', system: 'elevenlabs' } 
      }));
      
      // No toast here - let ElevenLabs handle connection feedback to avoid duplicates
    },
    onDisconnect: () => {
      DebugLogger.log('audio', 'Disconnected from Charlotte (Buddy) via integration hook');
      
      // Release Charlotte's audio control
      window.dispatchEvent(new CustomEvent('audio:stopped', { detail: { system: 'charlotte' } }));
      
      // Dispatch voice status event for UI updates
      window.dispatchEvent(new CustomEvent('voice:status', { 
        detail: { status: 'idle', system: 'elevenlabs' } 
      }));
      
      toast.info('Charlotte disconnected');
    },
    onError: (error: any) => {
      DebugLogger.error('audio', 'Voice error in integration hook:', error);
      const errorMessage = typeof error === 'string' ? error : error?.message || 'Connection failed';
      toast.error(`Voice error: ${errorMessage}`);
      
      // Dispatch error status
      window.dispatchEvent(new CustomEvent('voice:status', { 
        detail: { status: 'idle', system: 'elevenlabs' } 
      }));
    },
    onMessage: (message) => {
      // The words are not logged: the helper says the child's name.
      DebugLogger.log('audio', 'Voice message received in integration hook', { source: message.source });
    }
  });

  const handleVoiceToggle = useCallback(async () => {
    if (status === 'connected') {
      DebugLogger.log('audio', 'Voice session already connected, ending...');
      // Restore natural pronunciation when ending voice session
      // Natural pronunciation restored (conversation mode no longer needed)
      await endSession();
    } else {
      try {
        DebugLogger.log('audio', 'Starting voice command session via integration hook...');
        
        // Set conversation mode for natural Charlotte speech
        // Conversation mode no longer needed
        
        // Update UI to show connecting state
        window.dispatchEvent(new CustomEvent('voice:status', { 
          detail: { status: 'processing', system: 'elevenlabs' } 
        }));
        
        // Test microphone permissions first
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          DebugLogger.log('audio', 'Microphone access granted');
          stream.getTracks().forEach(track => track.stop()); // Clean up test stream
        } catch (micError) {
          DebugLogger.error('audio', 'Microphone access denied:', micError);
          toast.error('Microphone access required for voice commands');
          // Conversation mode cleanup no longer needed
          window.dispatchEvent(new CustomEvent('voice:status', { 
            detail: { status: 'idle', system: 'elevenlabs' } 
          }));
          return;
        }
        
        // Get signed URL from Supabase  
        DebugLogger.log('audio', 'Requesting ElevenLabs agent signed URL...');
        const { data, error } = await supabase.functions.invoke('elevenlabs-agent-signed-url');
        
        if (error) {
          DebugLogger.error('audio', 'Supabase function error:', error);
          toast.error((await voiceRefusalMessage(error)) ?? `Voice connection failed: ${error.message}`);
          // Conversation mode cleanup no longer needed
          window.dispatchEvent(new CustomEvent('voice:status', { 
            detail: { status: 'idle', system: 'elevenlabs' } 
          }));
          return;
        }
        
        if (!data?.signed_url) {
          DebugLogger.error('audio', 'No signed URL in response:', data);
          toast.error('No signed URL received from ElevenLabs');
          // Conversation mode cleanup no longer needed
          window.dispatchEvent(new CustomEvent('voice:status', { 
            detail: { status: 'idle', system: 'elevenlabs' } 
          }));
          return;
        }
        
        DebugLogger.log('audio', 'Got signed URL, starting session...');
        childRef.current = helperChild(data.first_name_ok, (window as any).__userName);
        const sessionResult = await startSession({ signedUrl: data.signed_url, dynamicVariables: helperVariables(childRef.current) });
        DebugLogger.log('audio', 'Session started successfully:', sessionResult);
      } catch (error: any) {
        DebugLogger.error('audio', 'Failed to start voice session:', error);
        toast.error(`Could not connect to Buddy: ${error.message || 'Unknown error'}`);
        // Conversation mode cleanup no longer needed
        window.dispatchEvent(new CustomEvent('voice:status', { 
          detail: { status: 'idle', system: 'elevenlabs' } 
        }));
      }
    }
  }, [status, startSession, endSession]);

  return {
    status,
    isSpeaking,
    handleVoiceToggle,
    isConnected: status === 'connected',
    isConnecting: status === 'connecting'
  };
};