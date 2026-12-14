// Copyright (c) 2026 Théo Penavaire
// SPDX-License-Identifier: BUSL-1.1
// See LICENSE in the repository root for full terms.

import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import RiverSidebar from "@/components/Home/RiverSidebar";
import ArticleBody from "@/components/Reader/ArticleBody";
import ArticleHeroImage from "@/components/Reader/ArticleHeroImage";
import ArticleMeta from "@/components/Reader/ArticleMeta";
import KeyboardShortcutsHint from "@/components/Reader/KeyboardShortcutsHint";
import NextArticleCard from "@/components/Reader/NextArticleCard";
import ReaderHeader from "@/components/Reader/ReaderHeader";
import ReadingProgressBar from "@/components/common/ReadingProgressBar";
import { Button } from "@/components/untitled-ui/base/buttons/button";
import { announce } from "@/lib/announcer";
import { isLetterCode } from "@/lib/keyboard";
import { queryKeys, mergeRiverRows, queryItemPage } from "@/lib/queries";
import { getReaderNavigation } from "@/lib/reader/reader";
import { useReaderContent } from "@/lib/reader/useReaderContent";
import { isTypingTarget } from "@/lib/river/useRiverKeyboardNav";
import { useAppliedRefreshVersion } from '@/lib/push-events';
import { useRiverScope } from "@/providers/river-scope-provider";
import { useCategories, useFeeds, useFeedsPending, useReadState, useRiver } from "@/providers/feeds-provider";
import { usePreferences } from "@/providers/preferences-provider";
import type { RiverPage } from "../../../shared/contracts";

export interface ReaderProps {
  itemId: string;
  onNavigateToItem: (id: number) => void;
  onNavigateHome: () => void;
  savedView?: boolean;
  onShowFeed?: () => void;
}

/** Loads one page while `enabled`, and merges its rows into the river unless the effect ran again first. */
function useFetchRowIntoRiver(enabled: boolean, load: () => Promise<RiverPage>, merge: (rows: RiverPage['rows']) => void): void {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    load()
      .then((page) => {
        if (!cancelled) {
          merge(page.rows);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled, load, merge]);
}

function ArticleNotFound({ saved, onNavigateHome }: { saved: boolean; onNavigateHome: () => void }) {
  const { t } = useTranslation('reader');
  return (
    <div className="flex h-full w-full items-center justify-center">
      <div className="text-center">
        <p className="mb-4 text-tertiary">{t('notFound')}</p>
        <Button color="secondary" onPress={onNavigateHome}>
          {saved ? t('backToSaved') : t('backToHome')}
        </Button>
      </div>
    </div>
  );
}

export default function Reader({ itemId, onNavigateToItem, onNavigateHome, savedView = false, onShowFeed }: ReaderProps) {
  const { t } = useTranslation('reader');
  const id = Number(itemId);
  const feeds = useFeeds();
  const categories = useCategories();
  const { markRead, toggleRead } = useReadState();
  const { preferences } = usePreferences();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const queryClient = useQueryClient();

  // Shares Home's window and cache: same scope, same query key, so navigation follows whatever
  // Home is currently scoped to instead of maintaining its own separate view of the river.
  const { scope } = useRiverScope(feeds, savedView);
  const awaitingFeeds = useFeedsPending() && !savedView;
  const { data } = useRiver(scope, !awaitingFeeds);
  const riverItems = useMemo(() => data?.pages.flatMap((page) => page.rows) ?? [], [data]);
  const currentItem = useMemo(() => riverItems.find((item) => item.id === id), [riverItems, id]);
  const currentItemId = currentItem?.id;
  const isRead = useCallback((candidateId: number) => !!riverItems.find((item) => item.id === candidateId)?.readAt, [riverItems]);
  const navigation = useMemo(() => getReaderNavigation(riverItems, id, isRead), [riverItems, id, isRead]);
  const readerHighlightedLinks = useMemo(() => new Set(currentItem ? [currentItem.feedLink] : []), [currentItem]);
  const appliedRefreshVersion = useAppliedRefreshVersion();
  const content = useReaderContent(currentItem, appliedRefreshVersion);

  const mergeRows = useCallback((rows: RiverPage['rows']) => {
    if (rows.length === 0) {
      return;
    }
    queryClient.setQueryData<InfiniteData<RiverPage>>(queryKeys.river(scope), (current) => (current ? mergeRiverRows(current, rows) : current));
  }, [queryClient, scope]);

  // A deep link to an item outside the loaded window: fetch the exact row directly.
  const loadDeepLinkRow = useCallback(
    () => queryItemPage({ workspaceId: scope.workspaceId, ...(scope.saved ? { saved: true } : {}) }, undefined, 1, [id]),
    [id, scope.workspaceId, scope.saved],
  );
  useFetchRowIntoRiver(!currentItem && !Number.isNaN(id), loadDeepLinkRow, mergeRows);

  // `nextUnread` found nothing locally: ask main for the next unread row past this one's cursor.
  const loadNextRow = useCallback(() => {
    if (!currentItem) {
      return Promise.resolve({ rows: [] });
    }
    const cursor = { publishedAt: currentItem.publishedAt, id: currentItem.id, ...(scope.saved ? { savedAt: currentItem.savedAt } : {}) };
    return queryItemPage({ ...scope, ...(scope.saved ? {} : { unreadOnly: true }) }, cursor, 1);
  }, [currentItem, scope]);
  useFetchRowIntoRiver(currentItem !== undefined && !(scope.saved ? navigation.next : navigation.nextUnread), loadNextRow, mergeRows);

  useEffect(() => {
    if (currentItemId !== undefined) {
      markRead(currentItemId);
    }
    // Route reuse means this effect must re-run per article id, not once on mount.
  }, [currentItemId, markRead]);

  useEffect(() => {
    if (!preferences.keyboardNavigation) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || isTypingTarget(event.target)) {
        return;
      }
      if (event.key === "Escape") {
        onNavigateHome();
      } else if (isLetterCode(event, "j") && navigation.next) {
        onNavigateToItem(navigation.next.id);
      } else if (isLetterCode(event, "k") && navigation.previous) {
        onNavigateToItem(navigation.previous.id);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onNavigateHome, onNavigateToItem, navigation.next, navigation.previous, preferences.keyboardNavigation]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) {
      return;
    }

    el.scrollTop = 0;
    setProgress(0);

    const handleScroll = () => {
      const max = el.scrollHeight - el.clientHeight;
      setProgress(max > 0 ? Math.min(100, (el.scrollTop / max) * 100) : 0);
    };
    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleScroll);
  }, [currentItemId]);

  if (!currentItem) {
    return <ArticleNotFound saved={!!scope.saved} onNavigateHome={onNavigateHome} />;
  }

  const nextTarget = scope.saved ? navigation.next : navigation.nextUnread;
  const nextKind = !scope.saved && nextTarget && !nextTarget.readAt ? "unread" : "article";

  const handleToggleRead = () => {
    const willBeRead = !currentItem.readAt;
    toggleRead(currentItem.id, !!currentItem.readAt);
    announce(willBeRead ? t('announce.read') : t('announce.unread'));
  };

  return (
    <div className="flex h-full w-full overflow-hidden">
      <RiverSidebar
        feeds={feeds}
        savedView={savedView}
        categories={categories}
        showOnlyLinks={readerHighlightedLinks}
        onSetVisibility={() => savedView && onShowFeed ? onShowFeed() : onNavigateHome()}
        onFeedDeleted={() => onNavigateHome()}
      />

      <div className="relative flex flex-1 flex-col overflow-hidden">
        <ReadingProgressBar progress={progress} />
        <ReaderHeader
          item={currentItem}
          savedView={!!scope.saved}
          onNavigateHome={onNavigateHome}
          onToggleRead={handleToggleRead}
          onPrevious={() => navigation.previous && onNavigateToItem(navigation.previous.id)}
          onNext={() => navigation.next && onNavigateToItem(navigation.next.id)}
          hasPrevious={!!navigation.previous}
          hasNext={!!navigation.next}
        />

        <div ref={scrollRef} className="flex-1 overflow-y-auto px-6.5 pb-25">
          <article className="mx-auto max-w-[700px] pt-11">
            <ArticleMeta item={currentItem} wordCount={content.wordCount} />

            <h1 dir="auto" className="mb-4.5 text-4xl leading-tight text-pretty text-primary">{currentItem.title}</h1>

            {content.standfirst && <p dir="auto" className="mb-6.5 text-lg leading-relaxed text-pretty text-secondary">{content.standfirst}</p>}

            <ArticleHeroImage src={currentItem.image} />

            {content.isLoading && (
              <p className="mb-4 text-sm text-tertiary">{t('loadingFull')}</p>
            )}

            <ArticleBody key={currentItemId} html={content.html} sourceUrl={currentItem.link ?? undefined} />

            {content.isUnavailable && (
              <p className="mb-4 text-sm text-tertiary">{t('unavailable')}</p>
            )}

            {content.isFailed && (
              <p className="mb-4 text-sm text-tertiary">{t('failed')}</p>
            )}

            {nextTarget && <NextArticleCard item={nextTarget} kind={nextKind} onClick={() => onNavigateToItem(nextTarget.id)} />}

            {preferences.keyboardNavigation && <KeyboardShortcutsHint />}
          </article>
        </div>
      </div>
    </div>
  );
}
