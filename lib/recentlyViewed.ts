// lib/recentlyViewed.ts

import { FlattenedProductView } from '@/lib/productView';

const STORAGE_KEY = 'kq_recently_viewed_products';
const MAX_ITEMS = 10;

/**
 * Reads recently viewed products from localStorage, optionally excluding a product ID.
 */
export function getRecentlyViewed(excludeId?: number | string): FlattenedProductView[] {
    if (typeof window === 'undefined') return [];
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (item): item is FlattenedProductView =>
                Boolean(item && item.id && item.slug && item.name) &&
                (excludeId === undefined || String(item.id) !== String(excludeId))
        );
    } catch {
        return [];
    }
}

/**
 * Prepends a product view to the recently viewed list in localStorage (deduped by id).
 */
export function recordRecentlyViewed(item: FlattenedProductView | null | undefined): void {
    if (typeof window === 'undefined' || !item?.id || !item?.slug) return;
    try {
        const existing = getRecentlyViewed(item.id);
        const updated = [item, ...existing].slice(0, MAX_ITEMS);
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
        // Ignore storage quota or private-browsing errors.
    }
}
