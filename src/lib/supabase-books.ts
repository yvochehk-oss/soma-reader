import type { Book, Chapter, Language } from '../types';
import { classicFirstPublication } from '../data/classic-publication';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || import.meta.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const FALLBACK_COVER = 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?q=80&w=800&auto=format&fit=crop';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  // Surface the misconfiguration to the developer console early, but keep the
  // catalogue loader usable in pure static contexts (the prebuilt
  // /catalog/books.json snapshot already covers the homepage).
  // eslint-disable-next-line no-console
  console.warn('[Soma] VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is missing; live Supabase fallback will be skipped.');
}

type BookRow = {
  id: string;
  parent_book_id: string | null;
  slug: string;
  title: string;
  author_name: string;
  description: string;
  cover_url: string | null;
  language_code: Language;
  category: string;
  tags: string[] | null;
  total_chapters: number;
  is_featured: boolean;
  published_at: string | null;
  created_at: string;
};

type ChapterRow = {
  id: string;
  chapter_number: number;
  title: string;
  content: string;
  word_count: number;
  published_at: string | null;
};

function headers() {
  return { apikey: SUPABASE_ANON_KEY ?? "", authorization: `Bearer ${SUPABASE_ANON_KEY ?? ""}` };
}

function canCallSupabase() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

function titleCase(value: string) {
  const normalized = value.trim().toLowerCase().replace(/[_]+/g, '-');
  const canonical: Record<string, string> = {
    romance: 'Romance',
    thriller: 'Thriller',
    'sci-fi': 'Sci-Fi',
    historical: 'Historical',
    fantasy: 'Fantasy',
    contemporary: 'Contemporary',
    'urban-fantasy': 'Urban Fantasy',
  };
  return canonical[normalized] ?? value.replace(/[-_]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: headers() });
  if (!response.ok) throw new Error(`Supabase request failed (${response.status}).`);
  return response.json() as Promise<T>;
}

async function fetchPublishedBookRows(): Promise<BookRow[]> {
  // Generated during every production build and preloaded by index.html. The
  // direct query remains a development/failure fallback when Supabase is
  // explicitly configured.
  try {
    const response = await fetch('/catalog/books.json');
    if (response.ok) return response.json() as Promise<BookRow[]>;
  } catch {
    // Continue with the live Supabase fallback below.
  }

  if (!canCallSupabase()) return [];
  return fetchPublishedBookRowsFromSupabase();
}

async function fetchPublishedBookRowsFromSupabase(): Promise<BookRow[]> {
  if (!canCallSupabase()) return [];
  const now = new Date().toISOString();
  const query = new URLSearchParams({
    select: 'id,parent_book_id,slug,title,author_name,description,cover_url,language_code,category,tags,total_chapters,is_featured,published_at,created_at',
    status: 'eq.published',
    or: `(published_at.is.null,published_at.lte.${now})`,
    order: 'is_featured.desc,created_at.desc',
  });
  return readJson<BookRow[]>(`${SUPABASE_URL}/rest/v1/books?${query}`);
}

export async function fetchLiveBooksFromSupabase(): Promise<Book[]> {
  return mapBookRows(await fetchPublishedBookRows());
}

export async function refreshLiveBooksFromSupabase(): Promise<Book[]> {
  // The deployed catalogue is a complete, build-time snapshot. Treat missing
  // live configuration as a failed refresh so callers retain that snapshot
  // instead of replacing a visible library with an empty array.
  if (!canCallSupabase()) throw new Error('Supabase is not configured for live catalogue refresh.');
  return mapBookRows(await fetchPublishedBookRowsFromSupabase());
}

function mapBookRows(rows: BookRow[]): Book[] {
  const pairedIds = new Set(rows.flatMap((row) => [row.parent_book_id, rows.some((candidate) => candidate.parent_book_id === row.id) ? row.id : null]).filter(Boolean));

  return rows.map((row, index) => {
    const tags = row.tags ?? [];
    const isBilingualAvailable = pairedIds.has(row.id) || Boolean(row.parent_book_id);
    const status: Book['status'] = tags.some((tag) => tag.toLowerCase() === 'completed')
      ? 'Completed'
      : isBilingualAvailable
        ? 'Bilingual'
        : row.is_featured
          ? 'Hot'
          : 'Free';
    return {
      id: row.slug,
      databaseId: row.id,
      parentBookId: row.parent_book_id,
      language: row.language_code,
      title: row.title,
      author: row.author_name || 'Soma Originals',
      category: titleCase(row.category || 'other'),
      rating: 9.8,
      heatMetric: row.is_featured ? 'Featured' : `${row.total_chapters} chapters`,
      description: row.description || 'A story available on Soma.',
      coverImage: row.cover_url || FALLBACK_COVER,
      rank: index + 1,
      status,
      isEditorChoice: row.is_featured,
      isBilingualAvailable,
      chaptersCount: row.total_chapters,
      chapters: [],
      // `published_at` is the Soma upload time, not the work's publication
      // date. Show a verified catalogue value for classics and omit the field
      // for other books rather than presenting a false year.
      publishedYear: classicFirstPublication(row.slug) ?? '',
      tags,
    };
  });
}

export function selectLocalizedBooks(books: Book[], language: Language): Book[] {
  const byDatabaseId = new Map(books.map((book) => [book.databaseId, book]));
  const groups = new Map<string, Book[]>();

  for (const book of books) {
    const rootId = book.parentBookId ?? book.databaseId ?? book.id;
    groups.set(rootId, [...(groups.get(rootId) ?? []), book]);
  }

  return [...groups.values()]
    .flatMap((versions) => {
      const english = versions.find((book) => book.language === 'en');
      const swahili = versions.find((book) => book.language === 'sw');
      const selected = versions.find((book) => book.language === language);

      // The catalogue is language-specific. A paired edition may still be used
      // by the detail/reader language switch, but it must never be used as a
      // fallback card on the homepage for the other language.
      if (!selected) return [];

      const root = selected.parentBookId ? byDatabaseId.get(selected.parentBookId) : selected;
      const availableLanguages = new Set(versions.map((book) => book.language).filter(Boolean));

      return [{
        ...selected,
        title: english?.title ?? root?.title ?? selected.title,
        titleSwahili: swahili?.title,
        description: english?.description ?? root?.description ?? selected.description,
        descriptionSwahili: swahili?.description,
        rank: Math.min(...versions.map((book) => book.rank ?? Number.MAX_SAFE_INTEGER)),
        status: availableLanguages.size > 1 ? 'Bilingual' as const : selected.status,
        isBilingualAvailable: availableLanguages.size > 1,
      }];
    })
    .sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER));
}

type ApiChapterItem = {
  id?: string;
  number: number;
  title: string;
  content: string;
};

async function fetchBookChaptersFromSameOriginApi(book: Book): Promise<Chapter[]> {
  if (!book.id) throw new Error(`Missing book slug for ${book.title}.`);
  const pageSize = 20;
  const maxPages = 200;
  const collected: Chapter[] = [];
  let from = 1;

  for (let page = 0; page < maxPages; page += 1) {
    const response = await fetch(`/api/books/${encodeURIComponent(book.id)}/chapters?from=${from}&limit=${pageSize}`);
    if (!response.ok) throw new Error(`Chapter API request failed (${response.status}).`);
    const payload = await response.json() as { chapters?: ApiChapterItem[] };
    const batch = Array.isArray(payload.chapters) ? payload.chapters : [];
    if (batch.length === 0) break;

    for (const item of batch) {
      collected.push({
        id: item.id || `${book.id}-${item.number}`,
        number: item.number,
        title: item.title,
        content: item.content,
        wordCount: item.content.trim().split(/\s+/).filter(Boolean).length,
        releaseDate: '',
      });
    }

    if (batch.length < pageSize) break;
    const lastNumber = batch[batch.length - 1].number;
    if (!Number.isInteger(lastNumber) || lastNumber < from) break;
    from = lastNumber + 1;
  }

  return collected;
}

export async function fetchBookChaptersFromSupabase(book: Book): Promise<Chapter[]> {
  if (canCallSupabase() && book.databaseId) {
    try {
      const now = new Date().toISOString();
      const query = new URLSearchParams({
        select: 'id,chapter_number,title,content,word_count,published_at',
        book_id: `eq.${book.databaseId}`,
        status: 'eq.published',
        or: `(published_at.is.null,published_at.lte.${now})`,
        order: 'chapter_number.asc',
      });
      const rows = await readJson<ChapterRow[]>(`${SUPABASE_URL}/rest/v1/chapters?${query}`);
      return rows.map((row) => ({
        id: row.id,
        number: row.chapter_number,
        title: row.title,
        content: row.content,
        wordCount: row.word_count || row.content.trim().split(/\s+/).filter(Boolean).length,
        releaseDate: row.published_at?.slice(0, 10) || '',
      }));
    } catch (supabaseError) {
      // Fall back to the edge-cached same-origin chapter API if direct
      // Supabase REST is unreachable or blocked in the reader's network.
      try {
        const fallbackChapters = await fetchBookChaptersFromSameOriginApi(book);
        if (fallbackChapters.length > 0) return fallbackChapters;
      } catch {
        // Surface the original Supabase failure when fallback also fails.
      }
      throw supabaseError;
    }
  }

  return fetchBookChaptersFromSameOriginApi(book);
}
