import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GROUP_BACKUP_STORY } from "@/data/groupBackupStory";
import { uiGradeLabel } from "@/i18n/gradeLabel";
import { PageByline } from "@/components/PageByline";
import { usePageHead } from "@/hooks/usePageHead";
import { GRADES, type Grade } from "@/lib/grades";
import {
  fetchGroupStory,
  GROUP_TOPIC_IDS,
  readGroupReading,
  saveGroupReading,
  type GroupReading,
  type GroupTopic,
} from "@/lib/groupStory";
import { browserTTSService } from "@/services/BrowserTTSService";
import "./GroupRead.css";

/*
 * "Read to a group": one story on a shared screen, with no account and no names. It is its own
 * screen, not the reader: no timer, price, account, child switcher or menu on any step, signed in
 * or not. Nothing here reads a profile or writes anything about a child.
 * Guards: src/test/guards/group-read.test.tsx and e2e/group-read.spec.ts.
 */

/** The voice reads a sentence at a time: long utterances are cut off by some browsers. */
const sentencesOf = (text: string) =>
  [...text.matchAll(/[^\s].*?(?:[.!?]+["”’)]*(?=\s|$)|$)/g)].map((m) => ({ text: m[0], from: m.index }));

type Spoken = { from: number; to: number; word: number } | null;

/** The words, with the sentence being read marked, and the word too when the voice says where it is. */
function Words({ text, spoken }: { text: string; spoken: Spoken }) {
  if (!spoken) return <>{text}</>;
  let at = 0;
  return (
    <>
      {text.split(/(\s+)/).map((part, i) => {
        const from = at;
        at += part.length;
        if (from < spoken.from || from >= spoken.to || !part.trim()) return part;
        const word = spoken.word >= from && spoken.word < at;
        return (
          <span key={i} className={word ? "is-word" : "is-sentence"}>
            {part}
          </span>
        );
      })}
    </>
  );
}

/**
 * Start gives way to the next screen under the same finger or cursor, so the second click of a
 * double press would land on whatever is there now (Done, on a small phone). It does nothing.
 */
const ignoreSecondClick = (event: MouseEvent) => {
  if (event.detail < 2) return;
  event.preventDefault();
  event.stopPropagation();
};

export default function GroupRead() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  usePageHead("/schools/read", t("groupRead.metaTitle"), t("groupRead.metaDescription"));
  const [reading, setReading] = useState<GroupReading>(readGroupReading);
  const [writing, setWriting] = useState(false);
  const [aloud, setAloud] = useState(false);
  const [spoken, setSpoken] = useState<Spoken>(null);
  const starting = useRef(false);
  const here = useRef(true);
  const stage = useRef<HTMLDivElement>(null);
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;
  const { topic, level, story, page } = reading;
  const last = story ? story.pages.length + 1 : 0;
  const onStoryPage = !!story && page >= 1 && page < last;
  const sayable = !story || page === last ? "" : page === 0 ? story.title : story.pages[page - 1];

  const update = useCallback((next: GroupReading) => {
    saveGroupReading(next);
    setReading(next);
  }, []);

  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  useEffect(() => {
    if (!aloud || !sayable) return;
    let live = true;
    void (async () => {
      for (const sentence of sentencesOf(sayable)) {
        if (!live) return;
        const range = { from: sentence.from, to: sentence.from + sentence.text.length };
        setSpoken({ ...range, word: -1 });
        try {
          await browserTTSService.speak({
            text: sentence.text,
            language: "en",
            rate: 0.85,
            onBoundary: (index) => {
              if (live) setSpoken({ ...range, word: sentence.from + index });
            },
          });
        } catch {
          if (live) setAloud(false);
          return;
        }
      }
      if (live) setSpoken(null);
    })();
    return () => {
      live = false;
      browserTTSService.stop();
      setSpoken(null);
    };
  }, [aloud, sayable]);

  // A new step starts at the top, and a keyboard user is not left on a button that has gone.
  useEffect(() => {
    if (!story) return;
    stage.current?.scrollIntoView?.({ block: "start" });
    if (document.activeElement === document.body) stage.current?.focus({ preventScroll: true });
  }, [story, page]);

  const turn = useCallback(
    (by: number) => {
      if (!story) return;
      const next = Math.min(Math.max(page + by, 0), last);
      if (next !== page) update({ ...reading, page: next });
    },
    [story, page, last, reading, update],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!story || event.altKey || event.ctrlKey || event.metaKey) return;
      // PageDown and PageUp are what a presenter's clicker sends.
      if (event.key === "ArrowRight" || event.key === "PageDown") turn(1);
      else if (event.key === "ArrowLeft" || event.key === "PageUp") turn(-1);
      else if (event.key === " " && !(event.target as Element).closest?.("button, a") && canSpeak && page < last)
        setAloud((on) => !on);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [story, page, last, canSpeak, turn]);

  /** After a mouse or finger press, Space goes back to meaning read aloud, not this button again. */
  const pressed = (event: MouseEvent, act: () => void) => {
    act();
    if (event.detail > 0) stage.current?.focus({ preventScroll: true });
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (starting.current) return;
    starting.current = true;
    const retryId = reading.retryId ?? crypto.randomUUID();
    update({ topic, level, retryId, page: 0 });
    setWriting(true);
    const made = await fetchGroupStory(topic, level, retryId);
    starting.current = false;
    if (!here.current) return;
    setWriting(false);
    update({ topic, level, page: 0, retryId: made ? undefined : retryId, story: made ?? { ...GROUP_BACKUP_STORY, backup: true } });
  };

  const another = () => {
    setAloud(false);
    update({ topic, level, retryId: reading.retryId, page: 0 });
  };

  const done = () => {
    saveGroupReading({ topic, level, retryId: reading.retryId, page: 0 });
    navigate("/schools");
  };

  if (writing) {
    return (
      <main className="group-read" onClickCapture={ignoreSecondClick} onMouseDownCapture={ignoreSecondClick}>
        <div className="group-text" role="status">
          <h1>{t("groupRead.writing")}</h1>
        </div>
        <p className="group-back">
          <Link to="/schools">{t("groupRead.back")}</Link>
        </p>
      </main>
    );
  }

  if (!story) {
    return (
      <main className="group-read">
        <form className="group-choose" onSubmit={start}>
          <p className="group-back">
            <Link to="/schools">← {t("groupRead.back")}</Link>
          </p>
          <h1>{t("groupRead.door")}</h1>
          <fieldset>
            <legend>{t("groupRead.topic")}</legend>
            <div className="group-topics">
              {GROUP_TOPIC_IDS.map((id) => (
                <label key={id}>
                  <input
                    type="radio"
                    name="topic"
                    value={id}
                    checked={topic === id}
                    onChange={() => update({ ...reading, topic: id as GroupTopic })}
                  />
                  <span>{t(`groupRead.topics.${id}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="group-level">
            <span>{t("groupRead.level")}</span>
            <select
              value={level}
              aria-describedby="group-level-hint"
              onChange={(e) => update({ ...reading, level: e.target.value as Grade })}
            >
              {GRADES.map((grade) => (
                <option key={grade} value={grade}>
                  {uiGradeLabel(grade)}
                </option>
              ))}
            </select>
          </label>
          <p id="group-level-hint">{t("groupRead.levelHint")}</p>
          <Button type="submit" size="lg" className="group-start">
            {t("groupRead.start")}
          </Button>
        </form>
        {/* Every public page names who wrote it; not while a story is on the wall. */}
        <div className="group-choose">
          <p className="group-back">
            <Link to="/pricing">{t("groupRead.homeLink")}</Link>
          </p>
          <PageByline />
        </div>
      </main>
    );
  }

  const readButton = canSpeak && page < last && (
    <Button type="button" variant="outline" aria-pressed={aloud} onClick={(e) => pressed(e, () => setAloud(!aloud))}>
      {t(aloud ? "groupRead.pause" : "groupRead.readAloud")}
    </Button>
  );

  return (
    <main
      className="group-read"
      onClickCapture={page === 0 ? ignoreSecondClick : undefined}
      // The second press would also select the words now under it.
      onMouseDownCapture={page === 0 ? ignoreSecondClick : undefined}
    >
      <div className="group-top">
        <span>{onStoryPage && t("groupRead.pageOf", { n: page, total: story.pages.length })}</span>
        {page < last && (
          <Button type="button" variant="outline" onClick={done}>
            {t("groupRead.done")}
          </Button>
        )}
      </div>
      <div className="group-text" ref={stage} tabIndex={-1} aria-live="polite">
        {page === 0 && (
          <>
            <h1 lang="en" dir="ltr">
              <Words text={story.title} spoken={spoken} />
            </h1>
            {story.backup && <p className="group-note">{t("groupRead.keptReady")}</p>}
          </>
        )}
        {onStoryPage && (
          <>
            <h1 className="sr-only" lang="en">
              {story.title}
            </h1>
            <p className="group-page" lang="en" dir="ltr">
              <Words text={story.pages[page - 1]} spoken={spoken} />
            </p>
          </>
        )}
        {page === last && <h1 className="group-end">{t("groupRead.end")}</h1>}
      </div>
      {/* The story is English, so Back stays on the left and Next on the right in every language. */}
      <div className="group-controls" role="group" aria-label={t("groupRead.controls")} dir="ltr">
        {page === 0 && (
          <>
            {readButton}
            <Button type="button" autoFocus onClick={(e) => pressed(e, () => turn(1))}>
              {t("groupRead.startReading")}
            </Button>
          </>
        )}
        {onStoryPage && (
          <>
            <Button type="button" variant="outline" onClick={(e) => pressed(e, () => turn(-1))}>
              {t("groupRead.previous")}
            </Button>
            {readButton}
            <Button type="button" onClick={(e) => pressed(e, () => turn(1))}>
              {t("groupRead.next")}
            </Button>
          </>
        )}
        {page === last && (
          <>
            <Button type="button" onClick={another}>
              {t("groupRead.another")}
            </Button>
            <Button type="button" variant="outline" onClick={done}>
              {t("groupRead.done")}
            </Button>
          </>
        )}
      </div>
    </main>
  );
}
