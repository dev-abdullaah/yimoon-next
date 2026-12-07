// utils/fbpixel.ts
import { FACEBOOK_PIXEL_ID } from '@/lib/config';

declare global {
    interface Window {
        fbq?: any;
        _fbq?: any;
    }
}

export interface PixelItem {
    id: string | number;
    name?: string;
    quantity?: number;
    price?: number;
}

export const initFacebookPixel = (): void => {
    if (typeof window === 'undefined' || !FACEBOOK_PIXEL_ID) return;

    if (typeof window.fbq !== 'function') {
        (function (f: any, b: any, e: any, v: any, n?: any, t?: any, s?: any) {
            if (f.fbq) return;
            n = f.fbq = function () {
                n.callMethod
                    ? n.callMethod.apply(n, arguments)
                    : n.queue.push(arguments);
            };
            if (!f._fbq) f._fbq = n;
            n.push = n;
            n.loaded = !0;
            n.version = '2.0';
            n.queue = [];
            t = b.createElement(e);
            t.async = !0;
            t.src = v;
            s = b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t, s);
        })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');

        if (typeof window.fbq === 'function') {
            window.fbq('init', FACEBOOK_PIXEL_ID);
            window.fbq('track', 'PageView');
        }
    }
};

export const fbTrack = (event: string, data: Record<string, any> = {}): void => {
    if (typeof window !== 'undefined' && FACEBOOK_PIXEL_ID && typeof window.fbq === 'function') {
        window.fbq('track', event, data);
    }
};

function buildContents(items: PixelItem[]) {
    return items.map((item) => ({
        id: String(item.id),
        quantity: Number(item.quantity) || 1,
        item_price: Number(item.price) || 0,
    }));
}

export const trackViewContent = (params: {
    id: string | number;
    name?: string;
    price?: number;
    category?: string;
    currency?: string;
}): void => {
    const value = Number(params.price) || 0;
    fbTrack('ViewContent', {
        content_ids: [String(params.id)],
        content_name: params.name,
        content_category: params.category,
        content_type: 'product',
        contents: [{ id: String(params.id), quantity: 1, item_price: value }],
        value,
        currency: params.currency ?? 'BDT',
    });
};

export const trackAddToCart = (params: {
    items: PixelItem[];
    name?: string;
    value?: number;
    currency?: string;
}): void => {
    const contents = buildContents(params.items);
    const numItems = contents.reduce((sum, c) => sum + c.quantity, 0);
    const computedValue =
        params.value !== undefined
            ? Number(params.value)
            : contents.reduce((sum, c) => sum + c.item_price * c.quantity, 0);

    fbTrack('AddToCart', {
        content_ids: contents.map((c) => c.id),
        content_name: params.name ?? params.items[0]?.name,
        content_type: 'product',
        contents,
        num_items: numItems,
        value: computedValue,
        currency: params.currency ?? 'BDT',
    });
};

export const trackInitiateCheckout = (params: {
    items: PixelItem[];
    value: number;
    currency?: string;
}): void => {
    const contents = buildContents(params.items);
    const numItems = contents.reduce((sum, c) => sum + c.quantity, 0);
    fbTrack('InitiateCheckout', {
        content_ids: contents.map((c) => c.id),
        content_type: 'product',
        contents,
        num_items: numItems,
        value: Number(params.value) || 0,
        currency: params.currency ?? 'BDT',
    });
};

export const trackPurchase = (params: {
    items: PixelItem[];
    value: number;
    orderId?: string;
    name?: string;
    currency?: string;
}): void => {
    const contents = buildContents(params.items);
    const numItems = contents.reduce((sum, c) => sum + c.quantity, 0);
    fbTrack('Purchase', {
        content_ids: contents.map((c) => c.id),
        content_name: params.name,
        content_type: 'product',
        contents,
        num_items: numItems,
        value: Number(params.value) || 0,
        order_id: params.orderId || undefined,
        currency: params.currency ?? 'BDT',
    });
};
