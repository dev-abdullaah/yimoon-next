// app/(marketing)/landing/[slug]/page.tsx
'use client';

import React, { useState, useMemo, useCallback, useEffect, FormEvent, useRef } from 'react';
import Link from 'next/link';
import { toast } from 'react-hot-toast';
import { useParams, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useFloatingCart } from '@/context/CartContext';
import { useAuth } from '@/context/AuthContext';
import { catalogApi, cartApi, reviewApi, checkoutApi, PLACEHOLDER_IMAGE } from '@/lib/api';
import { toProductView, selectableVariants, variantOptionAxes, VariantView } from '@/lib/productView';
import { getProductRelativeUrl, getCategoryRelativeUrl } from '@/utils/urlHelper';
import { trackViewContent, trackAddToCart, trackInitiateCheckout, trackPurchase } from '@/utils/fbpixel';
import ProductDescription from '@/components/Product/ProductDescription';

/** Star row for a 0–5 rating. */
interface RatingStarsProps {
    average: number | string;
    count?: number;
    size?: string;
}

function RatingStars({ average, count = 0, size = 'text-sm' }: RatingStarsProps) {
    const rounded = Math.round(Number(average) || 0);

    return (
        <span className="inline-flex items-center gap-1">
            <span className={`inline-flex ${size} text-warning`} aria-hidden="true">
                {[1, 2, 3, 4, 5].map((star) => (
                    <svg
                        key={star}
                        width="16"
                        height="16"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                        className={star <= rounded ? 'text-warning' : 'text-light-ash'}
                    >
                        <path d="M10 1.5l2.47 5.01 5.53.8-4 3.9.94 5.5L10 14.2l-4.94 2.6.94-5.5-4-3.9 5.53-.8L10 1.5z" />
                    </svg>
                ))}
            </span>
            <span className="sr-only">{average} out of 5 stars</span>
            {count > 0 && (
                <span className="text-xs text-gray">({count} review{count === 1 ? '' : 's'})</span>
            )}
        </span>
    );
}

function getVariantAttributeValue(variant: any, axisName: string): string | null {
    if (!variant) return null;
    const axisLower = axisName.toLowerCase();
    if ((axisLower === 'color' || axisLower === 'colour') && variant.color?.name) {
        return String(variant.color.name);
    }
    if (axisLower === 'size' && variant.size?.name) {
        return String(variant.size.name);
    }
    const val = variant.attributes?.[axisName] ?? variant.attributes?.[axisLower];
    if (val !== undefined && val !== null) {
        const label = typeof val === 'object' ? ((val as any).name ?? (val as any).value) : val;
        return label !== undefined && label !== null ? String(label) : null;
    }
    return null;
}

export default function ProductLandingPage() {
    const params = useParams<{ slug: string }>();
    const slug = params?.slug;
    const searchParams = useSearchParams();

    const { clearCart } = useFloatingCart();
    const { isAuthenticated } = useAuth();

    // Product and Multi-Variant Selection States
    const [activeImage, setActiveImage] = useState<number>(0);
    // Map of variantId -> quantity (> 0 means checked/selected)
    const [selectedQuantities, setSelectedQuantities] = useState<Record<string, number>>({});
    // Active size variantId per color card dropdown (keyed by lowercase color name)
    const [colorCardVariantId, setColorCardVariantId] = useState<Record<string, string>>({});
    // Which color card's custom size dropdown is currently open
    const [openSizeMenuColor, setOpenSizeMenuColor] = useState<string | null>(null);
    // Fallback single-product quantity when product has no selectable variants
    const [singleQuantity, setSingleQuantity] = useState<number>(1);
    // Active color tab/highlight for gallery preview when multiple colors exist
    const [focusedColor, setFocusedColor] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<string>('specifications');

    useEffect(() => {
        if (!openSizeMenuColor) return;
        const handleOutside = (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('[data-lp-dropdown]')) return;
            setOpenSizeMenuColor(null);
        };
        const handleEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setOpenSizeMenuColor(null);
        };
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('keydown', handleEsc);
        return () => {
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('keydown', handleEsc);
        };
    }, [openSizeMenuColor]);

    // Fetch available shipping rules from backend (Delivery Charges & Free Shipping settings)
    const { data: paymentMethodsData } = useQuery({
        queryKey: ['checkoutPaymentMethods'],
        queryFn: () => checkoutApi.getPaymentMethods(),
        staleTime: 5 * 60 * 1000,
    });

    const shippingConfig =
        paymentMethodsData?.data?.shipping ??
        paymentMethodsData?.shipping ??
        null;

    const chargeShipping: boolean = Boolean(shippingConfig?.charge_shipping ?? true);
    const defaultBackendZone: 'inside_dhaka' | 'outside_dhaka' =
        shippingConfig?.default_zone === 'inside_dhaka' ? 'inside_dhaka' : 'outside_dhaka';
    const insideDhakaRate: number = Number(shippingConfig?.zones?.inside_dhaka?.flat_rate ?? 70);
    const outsideDhakaRate: number = Number(shippingConfig?.zones?.outside_dhaka?.flat_rate ?? 100);
    const insideDhakaFreeThreshold: number | null =
        shippingConfig?.zones?.inside_dhaka?.free_threshold !== undefined && shippingConfig?.zones?.inside_dhaka?.free_threshold !== null
            ? Number(shippingConfig.zones.inside_dhaka.free_threshold)
            : null;
    const outsideDhakaFreeThreshold: number | null =
        shippingConfig?.zones?.outside_dhaka?.free_threshold !== undefined && shippingConfig?.zones?.outside_dhaka?.free_threshold !== null
            ? Number(shippingConfig.zones.outside_dhaka.free_threshold)
            : null;

    // Landing Page Direct Checkout States
    const [customerName, setCustomerName] = useState<string>('');
    const [phoneNumber, setPhoneNumber] = useState<string>('');
    const [address, setAddress] = useState<string>('');
    const [shippingZone, setShippingZone] = useState<'inside_dhaka' | 'outside_dhaka'>('outside_dhaka');
    const hasUserPickedZoneRef = useRef<boolean>(false);
    const [notes, setNotes] = useState<string>('');
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
    const [formErrors, setFormErrors] = useState<{ name?: string; phone?: string; address?: string }>({});
    const [placedOrder, setPlacedOrder] = useState<any | null>(null);

    // Sync default zone from backend once loaded (if user hasn't picked one yet)
    useEffect(() => {
        if (!shippingConfig || hasUserPickedZoneRef.current) return;
        setShippingZone(defaultBackendZone);
    }, [shippingConfig, defaultBackendZone]);

    // UTM / Ad campaign attribution state
    const [utmData, setUtmData] = useState<{
        source?: string;
        medium?: string;
        campaign?: string;
        content?: string;
        term?: string;
        fbclid?: string;
        ttclid?: string;
    }>({});

    const hasTrackedCheckoutRef = useRef<boolean>(false);


    // Fetch product by slug or ID
    const { data, isLoading, error } = useQuery({
        queryKey: ['landing-product', slug],
        queryFn: () => (slug ? catalogApi.getProduct(slug) : null),
        retry: 1,
        enabled: Boolean(slug),
    });

    const product = useMemo(() => toProductView(data?.data ?? data), [data]);
    const variants = useMemo(() => selectableVariants(product), [product]);
    const axes = useMemo(() => variantOptionAxes(product), [product]);

    // Parse and persist UTM tracking parameters
    useEffect(() => {
        if (!searchParams) return;
        const utm = {
            source: searchParams.get('utm_source') || undefined,
            medium: searchParams.get('utm_medium') || undefined,
            campaign: searchParams.get('utm_campaign') || undefined,
            content: searchParams.get('utm_content') || undefined,
            term: searchParams.get('utm_term') || undefined,
            fbclid: searchParams.get('fbclid') || undefined,
            ttclid: searchParams.get('ttclid') || undefined,
        };

        if (Object.values(utm).some(Boolean)) {
            setUtmData(utm);
            try {
                sessionStorage.setItem('kq_landing_utm', JSON.stringify(utm));
            } catch {
                // ignore storage error
            }
        } else {
            try {
                const stored = sessionStorage.getItem('kq_landing_utm');
                if (stored) setUtmData(JSON.parse(stored));
            } catch {
                // ignore
            }
        }
    }, [searchParams]);

    // Track Facebook Pixel ViewContent event
    useEffect(() => {
        if (!product) return;
        trackViewContent({
            id: product.id,
            name: product.name,
            price: product.price,
            category: product.category?.name,
        });
    }, [product]);

    const colorAxis = useMemo(
        () => axes.find((a) => a.name.toLowerCase() === 'color' || a.name.toLowerCase() === 'colour') ?? null,
        [axes]
    );
    const sizeAxis = useMemo(
        () => axes.find((a) => a.name.toLowerCase() === 'size') ?? null,
        [axes]
    );
    const hasVariants = variants.length > 0;
    const hasColorOptions = Boolean(colorAxis && colorAxis.values.length > 0);
    const hasSizeOptions = Boolean(sizeAxis && sizeAxis.values.length > 0);

    const selectionLabelBn =
        hasColorOptions && hasSizeOptions
            ? 'কালার ও সাইজ'
            : hasColorOptions
                ? 'কালার'
                : hasSizeOptions
                    ? 'সাইজ'
                    : 'প্রোডাক্ট';

    const selectionCtaText = `${selectionLabelBn} সিলেক্ট করুন`;
    const selectionHeadingText =
        hasColorOptions || hasSizeOptions
            ? `আপনার পছন্দের ${selectionLabelBn} সিলেক্ট করুন`
            : 'প্রোডাক্টের পরিমাণ সিলেক্ট করুন';
    const selectionSubtitleText =
        hasColorOptions && hasSizeOptions
            ? 'একাধিক কালার কার্ডে টিক (✓) দিয়ে সাইজ ও পরিমাণ নির্ধারণ করুন'
            : hasColorOptions
                ? 'একাধিক কালার কার্ডে টিক (✓) দিয়ে পরিমাণ নির্ধারণ করুন'
                : hasSizeOptions
                    ? 'একাধিক সাইজ কার্ডে টিক (✓) দিয়ে পরিমাণ নির্ধারণ করুন'
                    : 'আপনার প্রয়োজন অনুযায়ী প্রোডাক্টের পরিমাণ নির্ধারণ করুন';

    // Initialize default selection once product loads
    useEffect(() => {
        if (!product) return;

        if (variants.length > 0) {
            if (sizeAxis) {
                // Require explicit size selection before a card can be selected
                setSelectedQuantities({});
                setColorCardVariantId({});
                setFocusedColor(colorAxis?.values[0] ? String(colorAxis.values[0].label) : null);
            } else {
                const preferred =
                    (product.defaultVariant && (product.defaultVariant.inStock || product.defaultVariant.purchasable)
                        ? product.defaultVariant
                        : null) ??
                    variants.find((v) => v.inStock || v.purchasable) ??
                    variants[0];

                if (preferred && (preferred.inStock || preferred.purchasable)) {
                    setSelectedQuantities({ [String(preferred.id)]: 1 });
                    const prefColor = getVariantAttributeValue(preferred, 'Color');
                    setFocusedColor(prefColor);
                } else {
                    setSelectedQuantities({});
                    setFocusedColor(colorAxis?.values[0] ? String(colorAxis.values[0].label) : null);
                }
            }
        } else {
            setSelectedQuantities({});
            setSingleQuantity(1);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [product?.id]);

    // Build ordered list of selected line items
    const selectedItems = useMemo<{ variant: VariantView; quantity: number }[]>(() => {
        if (!hasVariants) {
            if (!product?.defaultVariant || singleQuantity <= 0) return [];
            return [{ variant: product.defaultVariant, quantity: singleQuantity }];
        }
        return variants
            .filter((v) => (selectedQuantities[String(v.id)] || 0) > 0)
            .map((v) => ({ variant: v, quantity: selectedQuantities[String(v.id)] }));
    }, [hasVariants, variants, selectedQuantities, product?.defaultVariant, singleQuantity]);

    // Primary variant for header price/stock display (focused color or first selected or default)
    const displayVariant = useMemo<VariantView | null>(() => {
        if (selectedItems.length > 0) return selectedItems[0].variant;
        if (focusedColor) {
            const match = variants.find(
                (v) => getVariantAttributeValue(v, 'Color')?.toLowerCase() === focusedColor.toLowerCase()
            );
            if (match) return match;
        }
        return product?.defaultVariant ?? variants[0] ?? null;
    }, [selectedItems, focusedColor, variants, product?.defaultVariant]);

    // Checked colors (when product has a Color axis)
    const checkedColors = useMemo<Set<string>>(() => {
        const set = new Set<string>();
        if (!colorAxis) return set;
        for (const item of selectedItems) {
            const c = getVariantAttributeValue(item.variant, 'Color');
            if (c) set.add(c.toLowerCase());
        }
        return set;
    }, [colorAxis, selectedItems]);

    // Helper: switch gallery image if a variant has a matching image
    const syncGalleryToVariant = useCallback((variant: VariantView | null | undefined, galleryList: string[]) => {
        if (!variant?.image) return;
        const idx = galleryList.findIndex((img) => img === variant.image);
        if (idx >= 0) setActiveImage(idx);
    }, []);

    // Toggle a specific variant checkbox
    const toggleVariantSelection = useCallback((variant: VariantView, galleryList: string[]) => {
        if (!variant.inStock && !variant.purchasable) return;
        const key = String(variant.id);
        setSelectedQuantities((prev) => {
            const next = { ...prev };
            if (next[key]) {
                delete next[key];
            } else {
                next[key] = 1;
                syncGalleryToVariant(variant, galleryList);
            }
            return next;
        });
    }, [syncGalleryToVariant]);

    // Toggle an entire color card checkbox
    const toggleColorCheckbox = useCallback((colorLabel: string, galleryList: string[]) => {
        const colorLower = colorLabel.toLowerCase();
        const colorVariants = variants.filter(
            (v) => getVariantAttributeValue(v, 'Color')?.toLowerCase() === colorLower
        );
        if (colorVariants.length === 0) return;

        const hasSizesForColor = Boolean(sizeAxis) && colorVariants.some(
            (v) => Boolean(getVariantAttributeValue(v, 'Size'))
        );

        setFocusedColor(colorLabel);

        const anyCurrentlyChecked = colorVariants.some((v) => (selectedQuantities[String(v.id)] || 0) > 0);
        if (anyCurrentlyChecked) {
            setSelectedQuantities((prev) => {
                const next = { ...prev };
                for (const v of colorVariants) {
                    delete next[String(v.id)];
                }
                return next;
            });
            if (hasSizesForColor) {
                setColorCardVariantId((prev) => {
                    const next = { ...prev };
                    delete next[colorLower];
                    return next;
                });
            }
            return;
        }

        const freeSizeOnlyVariant =
            colorVariants.length === 1 &&
            /^free[\s_-]*size$/i.test((getVariantAttributeValue(colorVariants[0], 'Size') || '').trim())
                ? colorVariants[0]
                : null;

        const activeId =
            colorCardVariantId[colorLower] ??
            (freeSizeOnlyVariant ? String(freeSizeOnlyVariant.id) : undefined);
        if (hasSizesForColor && !activeId) {
            toast.error('দয়া করে প্রথমে সাইজ সিলেক্ট করুন');
            setOpenSizeMenuColor(colorLower);
            return;
        }

        const preferredVariant =
            (activeId ? colorVariants.find((v) => String(v.id) === activeId && (v.inStock || v.purchasable)) : null) ??
            colorVariants.find((v) => v.inStock || v.purchasable);

        if (!preferredVariant) {
            toast.error(`${colorLabel} কালারটি বর্তমানে স্টকে নেই`);
            return;
        }

        setSelectedQuantities((prev) => ({ ...prev, [String(preferredVariant.id)]: 1 }));
        syncGalleryToVariant(preferredVariant, galleryList);
    }, [variants, sizeAxis, selectedQuantities, colorCardVariantId, syncGalleryToVariant]);

    // Handle changing the Size dropdown on a color card
    const handleColorCardSizeChange = useCallback((colorLabel: string, newVariantId: string) => {
        const colorLower = colorLabel.toLowerCase();
        const colorVariants = variants.filter(
            (v) => getVariantAttributeValue(v, 'Color')?.toLowerCase() === colorLower
        );
        const targetVariant = colorVariants.find((v) => String(v.id) === newVariantId);
        if (!targetVariant || (!targetVariant.inStock && !targetVariant.purchasable)) return;

        setColorCardVariantId((prev) => ({ ...prev, [colorLower]: newVariantId }));

        setSelectedQuantities((prev) => {
            const next = { ...prev };
            // Move existing quantity from the previous size of this color (or default to 1 and check the card)
            let prevQty = 0;
            for (const v of colorVariants) {
                const k = String(v.id);
                if (next[k]) {
                    prevQty += next[k];
                    delete next[k];
                }
            }
            const ceiling = targetVariant.stockQuantity || Infinity;
            next[newVariantId] = Math.min(prevQty > 0 ? prevQty : 1, ceiling);
            return next;
        });
    }, [variants]);

    // Adjust quantity for a specific checked variant
    const updateVariantQuantity = useCallback((variant: VariantView, delta: number) => {
        const key = String(variant.id);
        const ceiling = variant.stockQuantity || Infinity;
        setSelectedQuantities((prev) => {
            const current = prev[key] || 0;
            const nextQty = current + delta;
            if (nextQty <= 0) {
                const copy = { ...prev };
                delete copy[key];
                return copy;
            }
            return { ...prev, [key]: Math.min(nextQty, ceiling) };
        });
    }, []);

    // Fallback single-variant quantity change
    const handleSingleQuantityChange = useCallback((action: 'increase' | 'decrease') => {
        const ceiling = product?.defaultVariant?.stockQuantity || product?.stockQuantity || Infinity;
        if (action === 'increase') {
            setSingleQuantity((prev) => Math.min(prev + 1, ceiling));
        } else {
            setSingleQuantity((prev) => Math.max(1, prev - 1));
        }
    }, [product?.defaultVariant?.stockQuantity, product?.stockQuantity]);

    // Financial & Shipping Calculations
    const effectivePrice = displayVariant?.price ?? product?.price ?? 0;
    const comparePrice = displayVariant?.compareAtPrice ?? product?.compareAtPrice ?? null;
    const hasDiscount = comparePrice !== null && Number(comparePrice) > Number(effectivePrice);
    const saveAmount = hasDiscount ? Math.round(Number(comparePrice) - Number(effectivePrice)) : 0;
    const brandName = typeof product?.brand === 'object' && product?.brand !== null
        ? ((product.brand as any).name || 'King Queen')
        : (product?.brand || 'King Queen');

    const totalQuantity = useMemo(
        () => selectedItems.reduce((sum, item) => sum + item.quantity, 0),
        [selectedItems]
    );
    const subtotal = useMemo(
        () => selectedItems.reduce((sum, item) => sum + item.variant.price * item.quantity, 0),
        [selectedItems]
    );
    const activeZoneFreeThreshold = shippingZone === 'inside_dhaka' ? insideDhakaFreeThreshold : outsideDhakaFreeThreshold;
    const activeZoneBaseFee = shippingZone === 'inside_dhaka' ? insideDhakaRate : outsideDhakaRate;
    const isFreeDeliveryEligible = !chargeShipping || (activeZoneFreeThreshold !== null && subtotal >= activeZoneFreeThreshold);
    const isFreeShipping = subtotal > 0 && isFreeDeliveryEligible;
    const shippingCost = !chargeShipping ? 0 : (subtotal > 0 && isFreeDeliveryEligible ? 0 : activeZoneBaseFee);
    const grandTotal = subtotal + shippingCost;

    // Smooth scroll to Direct Order Form
    const scrollToOrderForm = (e?: React.MouseEvent) => {
        if (e) e.preventDefault();
        if (!hasTrackedCheckoutRef.current && product) {
            hasTrackedCheckoutRef.current = true;
            trackInitiateCheckout({
                items:
                    selectedItems.length > 0
                        ? selectedItems.map((i) => ({
                            id: i.variant.id,
                            name: product.name,
                            quantity: i.quantity,
                            price: i.variant.price,
                        }))
                        : [{ id: product.id, name: product.name, quantity: 1, price: effectivePrice }],
                value: grandTotal,
            });
        }
        const el = document.getElementById('order-form');
        if (el) {
            el.scrollIntoView({ behavior: 'smooth' });
        }
    };

    // Form Validation
    const validateForm = (): boolean => {
        const errors: { name?: string; phone?: string; address?: string } = {};

        if (!customerName.trim() || customerName.trim().length < 2) {
            errors.name = 'দয়া করে আপনার পূর্ণ নাম লিখুন';
        }

        const phoneClean = phoneNumber.trim().replace(/[^\d+]/g, '');
        const bdMobileRegex = /^(?:\+?88)?01[3-9]\d{8}$/;
        if (!phoneClean || !bdMobileRegex.test(phoneClean)) {
            errors.phone = 'সঠিক ১১ ডিজিটের মোবাইল নাম্বার দিন (যেমন: 01712345678)';
        }

        if (!address.trim() || address.trim().length < 5) {
            errors.address = 'দয়া করে সম্পূর্ণ ঠিকানা লিখুন (বাসা/রোড, থানা, জেলা)';
        }

        setFormErrors(errors);
        return Object.keys(errors).length === 0;
    };

    // Handle Direct Order Placement
    const handleDirectOrder = async (e: FormEvent) => {
        e.preventDefault();

        if (!validateForm()) {
            toast.error('দয়া করে ফর্মের লাল চিহ্নিত তথ্যগুলো সঠিক করুন');
            return;
        }

        if (!product) return;

        if (selectedItems.length === 0) {
            toast.error(`অর্ডার করতে কমপক্ষে একটি ${selectionLabelBn} সিলেক্ট করুন`);
            const selectorEl = document.getElementById('variant-selector');
            if (selectorEl) selectorEl.scrollIntoView({ behavior: 'smooth' });
            return;
        }

        const unavailableItem = selectedItems.find(
            (item) => !item.variant.purchasable && !item.variant.inStock
        );
        if (unavailableItem) {
            toast.error('সিলেক্ট করা একটি আইটেম বর্তমানে স্টকে নেই');
            return;
        }

        setIsSubmitting(true);

        try {
            // Synchronize cart with all selected landing items
            await clearCart();
            for (const item of selectedItems) {
                await cartApi.addItem(item.variant.id, item.quantity);
            }

            const pixelItems = selectedItems.map((i) => ({
                id: i.variant.id,
                name: product.name,
                quantity: i.quantity,
                price: i.variant.price,
            }));

            trackAddToCart({
                items: pixelItems,
                name: product.name,
                value: subtotal,
            });

            if (!hasTrackedCheckoutRef.current) {
                hasTrackedCheckoutRef.current = true;
                trackInitiateCheckout({
                    items: pixelItems,
                    value: grandTotal,
                });
            }

            // Construct order attribution notes
            const utmParts = Object.entries(utmData)
                .filter(([_, v]) => Boolean(v))
                .map(([k, v]) => `${k}=${v}`)
                .join(', ');

            const orderNotes = notes.trim()
                ? `${notes.trim()}${utmParts ? ` [Ad Attribution: ${utmParts}]` : ''}`
                : (utmParts ? `[Ad Attribution: ${utmParts}]` : '');

            const payload = {
                recipient_name: customerName.trim(),
                phone_number: phoneNumber.trim(),
                line1: address.trim(),
                city: shippingZone === 'inside_dhaka' ? 'Dhaka' : 'Outside Dhaka',
                postal_code: '1200',
                country: 'BD',
                payment_method: 'cod',
                instructions: orderNotes,
                comment: orderNotes,
            };

            const response = await checkoutApi.placeOrder(payload);
            const orderData = response?.data?.order || response?.order || response?.data || response;

            setPlacedOrder(orderData);
            await clearCart();
            toast.success('🎉 আপনার অর্ডারটি সফলভাবে সম্পন্ন হয়েছে!');

            // Track Meta Pixel Purchase event
            trackPurchase({
                items: selectedItems.map((i) => ({
                    id: i.variant.id,
                    name: product.name,
                    quantity: i.quantity,
                    price: i.variant.price,
                })),
                name: product.name,
                value: grandTotal,
                orderId: String(orderData?.order_number || orderData?.id || ''),
            });

            // Scroll up to confirmation block smoothly
            const formSection = document.getElementById('order-form');
            if (formSection) {
                formSection.scrollIntoView({ behavior: 'smooth' });
            }
        } catch (err: any) {
            toast.error(err?.message || 'অর্ডার করতে সমস্যা হয়েছে। দয়া করে আবার চেষ্টা করুন বা ফোনে যোগাযোগ করুন।');
        } finally {
            setIsSubmitting(false);
        }
    };

    if (isLoading) {
        return <ProductSkeleton />;
    }

    if (error || !product) {
        return (
            <div className="container mx-auto px-5 md:px-7 lg:px-12 py-20 text-center">
                <h1 className="text-2xl font-semibold text-dark">প্রোডাক্টটি পাওয়া যায়নি</h1>
                <p className="mt-2 text-gray">
                    দুঃখিত, আপনি যে প্রোডাক্টটির ল্যান্ডিং পেইজ খুঁজছেন তা বর্তমানে সক্রিয় নেই অথবা মুছে ফেলা হয়েছে।
                </p>
                <Link href="/catalog" className="bg-primary mt-6 inline-block rounded-md px-6 py-2.5 text-white font-medium hover:bg-dark-primary transition-colors">
                    অন্যান্য প্রোডাক্ট দেখুন
                </Link>
            </div>
        );
    }

    const gallery = product.gallery.length ? product.gallery : [PLACEHOLDER_IMAGE];
    const reviewList = data?.data?.reviews ?? data?.reviews ?? [];
    const trimmedDesc = (product.description ?? '').trim();
    const isLongDescription = trimmedDesc.length > 280 || trimmedDesc.split(/\r?\n/).filter(Boolean).length > 4;

    const heroActionsBlock = (
        <>
            {/* Hero Quick CTA */}
            <div className="lp-cta-row" style={isLongDescription ? { marginTop: '24px' } : undefined}>
                <button
                    type="button"
                    onClick={() => document.getElementById('variant-selector')?.scrollIntoView({ behavior: 'smooth' })}
                    className="lp-cta-btn"
                >
                    <span>{selectionCtaText}</span>
                    <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 14l-7 7m0 0l-7-7m7 7V3" />
                    </svg>
                </button>
                <span className="lp-no-advance-badge">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ color: '#059669', flexShrink: 0 }}>
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <path d="m9 12 2 2 4-4" />
                    </svg>
                    <span>অগ্রিম পেমেন্ট ছাড়াই অর্ডার করুন</span>
                </span>
            </div>

            {/* Micro Trust Strip */}
            <div className="lp-trust-grid">
                <div className="lp-trust-card">
                    <svg width="20" height="20" style={{ color: 'var(--color-primary, #045e40)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                    </svg>
                    <span>ক্যাশ অন ডেলিভারি</span>
                </div>
                <div className="lp-trust-card">
                    <svg width="20" height="20" style={{ color: 'var(--color-primary, #045e40)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                    <span>পণ্য দেখে পেমেন্ট</span>
                </div>
                <div className="lp-trust-card">
                    <svg width="20" height="20" style={{ color: 'var(--color-primary, #045e40)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                    <span>দ্রুত ডেলিভারি</span>
                </div>
            </div>
        </>
    );
    const discountPercent = hasDiscount && Number(comparePrice) > 0
        ? Math.round((1 - Number(effectivePrice) / Number(comparePrice)) * 100)
        : 0;
    const freeShippingProgress = activeZoneFreeThreshold && activeZoneFreeThreshold > 0
        ? Math.min(100, Math.round((subtotal / activeZoneFreeThreshold) * 100))
        : (isFreeDeliveryEligible ? 100 : 0);

    return (
        <main className="lp-page">
            {/* Top Offer Announcement Bar */}
            <div className="lp-topbar">
                <div className="lp-topbar-inner">
                    <span className="inline-flex items-center gap-2">
                        <span className="lp-pulse-dot" />
                        {!chargeShipping ? (
                            <span>সারা দেশে <strong style={{ color: '#6ee7b7' }}>ফ্রি ডেলিভারি</strong></span>
                        ) : activeZoneFreeThreshold !== null ? (
                            <span>৳{activeZoneFreeThreshold}+ অর্ডারে <strong style={{ color: '#6ee7b7' }}>সারা দেশে ফ্রি ডেলিভারি</strong></span>
                        ) : (
                            <span>সারা দেশে দ্রুত ডেলিভারি সুবিধা</span>
                        )}
                    </span>
                    <span style={{ color: '#64748b' }}>•</span>
                    <span style={{ color: '#cbd5e1' }}>পণ্য হাতে পেয়ে টাকা পরিশোধের সুবিধা</span>
                </div>
            </div>

            <div className="lp-container">
                {/* Breadcrumb Navigation */}
                <nav aria-label="Breadcrumb" className="lp-breadcrumb">
                    <ol>
                        <li><Link href="/" className="hover:text-primary transition-colors">Home</Link></li>
                        <li aria-hidden="true">/</li>
                        <li><Link href="/catalog" className="hover:text-primary transition-colors">Shop</Link></li>
                        {product.category && (
                            <>
                                <li aria-hidden="true">/</li>
                                <li>
                                    <Link href={getCategoryRelativeUrl(product.category)} className="hover:text-primary transition-colors">
                                        {product.category.name}
                                    </Link>
                                </li>
                            </>
                        )}
                        <li aria-hidden="true">/</li>
                        <li aria-current="page" style={{ color: '#0f172a', fontWeight: 600 }}>{product.name}</li>
                    </ol>
                </nav>

                {/* HERO SECTION: Sticky Gallery + Conversion Configurator */}
                <section className="lp-hero">
                    {/* Gallery Column */}
                    <div className="lp-gallery">
                        <div className="lp-main-image-wrap">
                            {hasDiscount && (
                                <div className="lp-discount-badge">
                                    {discountPercent > 0 ? `-${discountPercent}% OFF` : `Save ৳${saveAmount}`}
                                </div>
                            )}
                            <img
                                src={gallery[Math.min(activeImage, gallery.length - 1)]}
                                alt={product.name}
                                width="640"
                                height="640"
                                className="lp-main-image"
                                onError={(e) => { (e.target as HTMLImageElement).src = PLACEHOLDER_IMAGE; }}
                            />
                        </div>

                        {gallery.length > 1 && (
                            <div className="lp-thumbs">
                                {gallery.map((image, index) => (
                                    <button
                                        key={image + index}
                                        type="button"
                                        aria-label={`Show image ${index + 1}`}
                                        aria-current={index === activeImage}
                                        onClick={() => setActiveImage(index)}
                                        className={`lp-thumb-btn ${index === activeImage ? 'active' : ''}`}
                                    >
                                        <img
                                            src={image}
                                            alt=""
                                            width="80"
                                            height="80"
                                            onError={(e) => { (e.target as HTMLImageElement).src = PLACEHOLDER_IMAGE; }}
                                        />
                                    </button>
                                ))}
                            </div>
                        )}

                        {isLongDescription && heroActionsBlock}
                    </div>

                    {/* Product Configurator Column */}
                    <div className="lp-info">
                        {/* Category, Brand, Title & Rating */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            <div className="lp-meta-row">
                                <span className="lp-brand-pill">{brandName}</span>
                                {product.productCode && (
                                    <span className="lp-sku">SKU: {product.productCode}</span>
                                )}
                                <span className={`lp-stock-pill ${displayVariant?.inStock ?? product.inStock ? '' : 'out'}`}>
                                    <span className="lp-stock-dot" />
                                    {displayVariant?.inStock ?? product.inStock
                                        ? `স্টকে আছে (${displayVariant?.stockQuantity ?? product.stockQuantity})`
                                        : 'স্টক আউট'}
                                </span>
                            </div>

                            <h1 className="lp-title">{product.name}</h1>

                            {(product.rating?.count > 0 || reviewList.length > 0) && (
                                <div>
                                    <RatingStars average={product.rating?.average || 5} count={product.rating?.count || reviewList.length} />
                                </div>
                            )}
                        </div>

                        {/* Price Card */}
                        <div className="lp-price-card">
                            <div className="lp-price-group">
                                <span className="lp-price-current">৳{effectivePrice}</span>
                                {hasDiscount && (
                                    <span className="lp-price-compare">৳{comparePrice}</span>
                                )}
                            </div>
                            {hasDiscount && (
                                <span className="lp-save-pill">
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                                        <line x1="7" y1="7" x2="7.01" y2="7" />
                                    </svg>
                                    <span>সাশ্রয় ৳{saveAmount}</span>
                                </span>
                            )}
                        </div>

                        {/* Product Description (Shown at the top in Hero) */}
                        {product.description && (
                            <div className="lp-desc-box">
                                <ProductDescription description={product.description} />
                            </div>
                        )}

                        {!isLongDescription && heroActionsBlock}
                    </div>
                </section>

                {/* =========================================================================
                    COLOR SELECTION CARDS SECTION (UNDER GALLERY & DESCRIPTION)
                    ========================================================================= */}
                <section id="variant-selector" className="scroll-mt-8 lp-cards-section">
                    <div className="lp-cards-header">
                        <div>
                            <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
                                {selectionHeadingText}
                            </h2>
                            <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0' }}>
                                {selectionSubtitleText}
                            </p>
                        </div>
                        {totalQuantity > 0 && (
                            <div className="lp-selected-summary-pill">
                                <span className="lp-selected-summary-count">
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--color-primary, #045e40)' }}>
                                        <path d="M20 6L9 17l-5-5" />
                                    </svg>
                                    <span>{totalQuantity} পিস সিলেক্টেড</span>
                                </span>
                                <span className="lp-selected-summary-divider" aria-hidden="true" />
                                <span className="lp-selected-summary-total">৳{subtotal}</span>
                            </div>
                        )}
                    </div>

                    {hasVariants && colorAxis ? (
                        <div className="lp-cards-grid">
                            {colorAxis.values.map((option, colorIdx) => {
                                const colorLabel = String(option.label);
                                const colorLower = colorLabel.toLowerCase();
                                const colorVariants = variants.filter(
                                    (v) => getVariantAttributeValue(v, 'Color')?.toLowerCase() === colorLower
                                );
                                const hasStock = colorVariants.some((v) => v.inStock || v.purchasable);

                                const hasSizesForColor = Boolean(sizeAxis) && colorVariants.some(
                                    (v) => Boolean(getVariantAttributeValue(v, 'Size'))
                                );

                                // Determine active variant for this card (auto-select if only "Free Size" exists)
                                const freeSizeOnlyVariant =
                                    colorVariants.length === 1 &&
                                    /^free[\s_-]*size$/i.test((getVariantAttributeValue(colorVariants[0], 'Size') || '').trim())
                                        ? colorVariants[0]
                                        : null;
                                const checkedVariantForColor = colorVariants.find(
                                    (v) => (selectedQuantities[String(v.id)] || 0) > 0
                                );
                                const selectedSizeId =
                                    (checkedVariantForColor ? String(checkedVariantForColor.id) : null) ??
                                    colorCardVariantId[colorLower] ??
                                    (freeSizeOnlyVariant ? String(freeSizeOnlyVariant.id) : '');
                                const activeVariant = hasSizesForColor
                                    ? (selectedSizeId ? colorVariants.find((v) => String(v.id) === selectedSizeId) ?? null : null)
                                    : (checkedVariantForColor ?? colorVariants.find((v) => v.inStock || v.purchasable) ?? colorVariants[0] ?? null);

                                const qty = activeVariant ? (selectedQuantities[String(activeVariant.id)] || 0) : 0;
                                const isChecked = qty > 0;
                                const maxStock = activeVariant?.stockQuantity || Infinity;
                                const cardImage =
                                    activeVariant?.image ||
                                    colorVariants.find((v) => v.image)?.image ||
                                    gallery[colorIdx % gallery.length] ||
                                    PLACEHOLDER_IMAGE;

                                return (
                                    <div
                                        key={colorLabel}
                                        className={`lp-product-card ${!hasStock ? 'disabled' : isChecked ? 'checked' : ''}`}
                                    >
                                        {/* Card Top Bar with Checkbox + Color Name */}
                                        <label
                                            className="lp-card-top"
                                            style={{ cursor: hasStock ? 'pointer' : 'not-allowed' }}
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                                <input
                                                    type="checkbox"
                                                    checked={isChecked}
                                                    disabled={!hasStock}
                                                    onChange={() => toggleColorCheckbox(colorLabel, gallery)}
                                                    className="sr-only"
                                                />
                                                <span aria-hidden="true" className={`lp-checkbox-box ${isChecked ? 'checked' : ''}`}>
                                                    {isChecked && (
                                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 13l4 4L19 7" />
</svg>
                                                    )}
                                                </span>
                                                {option.hex && (
                                                    <span className="lp-swatch" style={{ backgroundColor: option.hex }} />
                                                )}
                                                <span style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                    {colorLabel}
                                                </span>
                                            </div>
                                            <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--color-primary, #045e40)', flexShrink: 0 }}>
                                                ৳{activeVariant?.price ?? effectivePrice}
                                            </span>
                                        </label>

                                        {/* Single Color Image */}
                                        <div
                                            className="lp-card-img-wrap"
                                            onClick={() => hasStock && toggleColorCheckbox(colorLabel, gallery)}
                                        >
                                            <img
                                                src={cardImage}
                                                alt={`${product.name} - ${colorLabel}`}
                                                className="lp-card-img"
                                                onError={(e) => { (e.target as HTMLImageElement).src = PLACEHOLDER_IMAGE; }}
                                            />
                                            {!hasStock && (
                                                <div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(255,255,255,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                    <span style={{ backgroundColor: '#dc2626', color: '#fff', fontSize: '11px', fontWeight: 700, padding: '4px 10px', borderRadius: '9999px' }}>
                                                        স্টক শেষ
                                                    </span>
                                                </div>
                                            )}
                                        </div>

                                        {/* Card Controls: Custom Size Dropdown + (- / +) Stepper */}
                                        <div className="lp-card-body">
                                            <div className="lp-card-controls">
                                                {hasSizesForColor && (
                                                    <div className="lp-dropdown" data-lp-dropdown>
                                                        <button
                                                            type="button"
                                                            aria-label={`${colorLabel} size`}
                                                            aria-expanded={openSizeMenuColor === colorLower}
                                                            disabled={!hasStock}
                                                            onClick={() =>
                                                                setOpenSizeMenuColor((prev) => (prev === colorLower ? null : colorLower))
                                                            }
                                                            className={`lp-dropdown-trigger ${openSizeMenuColor === colorLower ? 'open' : ''}`}
                                                        >
                                                            <span
                                                                style={{
                                                                    overflow: 'hidden',
                                                                    textOverflow: 'ellipsis',
                                                                    whiteSpace: 'nowrap',
                                                                    fontSize: '14px',
                                                                    textTransform: activeVariant ? 'uppercase' : 'none',
                                                                    color: activeVariant ? '#0f172a' : '#64748b',
                                                                }}
                                                            >
                                                                {activeVariant
                                                                    ? (getVariantAttributeValue(activeVariant, 'Size') || activeVariant?.name || 'SIZE').toUpperCase()
                                                                    : 'Select'}
                                                            </span>
                                                            <svg
                                                                width="14"
                                                                height="14"
                                                                viewBox="0 0 20 20"
                                                                fill="currentColor"
                                                                style={{
                                                                    flexShrink: 0,
                                                                    color: '#64748b',
                                                                    transition: 'transform 0.15s ease',
                                                                    transform: openSizeMenuColor === colorLower ? 'rotate(180deg)' : 'rotate(0deg)',
                                                                }}
                                                            >
                                                                <path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" />
                                                            </svg>
                                                        </button>

                                                        {openSizeMenuColor === colorLower && (
                                                            <div role="listbox" aria-label={`${colorLabel} sizes`} className="lp-dropdown-menu">
                                                                {colorVariants.map((variant) => {
                                                                    const sizeLabel = (getVariantAttributeValue(variant, 'Size') || variant.name || 'Standard').toUpperCase();
                                                                    const vAvail = variant.inStock || variant.purchasable;
                                                                    const isOptSelected = String(variant.id) === selectedSizeId;
                                                                    return (
                                                                        <button
                                                                            key={variant.id}
                                                                            type="button"
                                                                            role="option"
                                                                            aria-selected={isOptSelected}
                                                                            disabled={!vAvail}
                                                                            onClick={() => {
                                                                                handleColorCardSizeChange(colorLabel, String(variant.id));
                                                                                setOpenSizeMenuColor(null);
                                                                            }}
                                                                            className={`lp-dropdown-item ${isOptSelected ? 'selected' : ''}`}
                                                                        >
                                                                            <span>{sizeLabel}</span>
                                                                            {!vAvail ? (
                                                                                <span style={{ fontSize: '10px', color: '#dc2626', textTransform: 'none' }}>শেষ</span>
                                                                            ) : isOptSelected ? (
                                                                                <svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor">
                                                                                    <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                                                                </svg>
                                                                            ) : null}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                <div className="lp-stepper">
                                                    <button
                                                        type="button"
                                                        aria-label={`Decrease ${colorLabel}`}
                                                        disabled={!hasStock || qty <= 0}
                                                        onClick={() => activeVariant && updateVariantQuantity(activeVariant, -1)}
                                                    >
                                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                                                            <path d="M5 12h14" />
                                                        </svg>
                                                    </button>
                                                    <span>{qty}</span>
                                                    <button
                                                        type="button"
                                                        aria-label={`Increase ${colorLabel}`}
                                                        disabled={!hasStock || qty >= maxStock}
                                                        onClick={() => {
                                                            if (hasSizesForColor && !activeVariant) {
                                                                toast.error('দয়া করে প্রথমে সাইজ সিলেক্ট করুন');
                                                                setOpenSizeMenuColor(colorLower);
                                                                return;
                                                            }
                                                            if (activeVariant) updateVariantQuantity(activeVariant, 1);
                                                        }}
                                                    >
                                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                                                            <path d="M12 5v14M5 12h14" />
                                                        </svg>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : hasVariants ? (
                        /* Single-Axis Variant Cards */
                        <div className="lp-cards-grid">
                            {variants.map((variant, idx) => {
                                const label =
                                    (axes[0] ? getVariantAttributeValue(variant, axes[0].name) : null) ||
                                    variant.name ||
                                    'Standard';
                                const colorHex = variant.color?.code || null;
                                const qty = selectedQuantities[String(variant.id)] || 0;
                                const isChecked = qty > 0;
                                const available = variant.inStock || variant.purchasable;
                                const maxStock = variant.stockQuantity || Infinity;
                                const cardImage = variant.image || gallery[idx % gallery.length] || PLACEHOLDER_IMAGE;

                                return (
                                    <div
                                        key={variant.id}
                                        className={`lp-product-card ${!available ? 'disabled' : isChecked ? 'checked' : ''}`}
                                    >
                                        <label className="lp-card-top" style={{ cursor: available ? 'pointer' : 'not-allowed' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                                <input
                                                    type="checkbox"
                                                    checked={isChecked}
                                                    disabled={!available}
                                                    onChange={() => toggleVariantSelection(variant, gallery)}
                                                    className="sr-only"
                                                />
                                                <span aria-hidden="true" className={`lp-checkbox-box ${isChecked ? 'checked' : ''}`}>
                                                    {isChecked && (
                                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 13l4 4L19 7" />
</svg>
                                                    )}
                                                </span>
                                                {colorHex && <span className="lp-swatch" style={{ backgroundColor: colorHex }} />}
                                                <span style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                    {label}
                                                </span>
                                            </div>
                                            <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--color-primary, #045e40)', flexShrink: 0 }}>
                                                ৳{variant.price}
                                            </span>
                                        </label>

                                        <div
                                            className="lp-card-img-wrap"
                                            onClick={() => available && toggleVariantSelection(variant, gallery)}
                                        >
                                            <img
                                                src={cardImage}
                                                alt={`${product.name} - ${label}`}
                                                className="lp-card-img"
                                                onError={(e) => { (e.target as HTMLImageElement).src = PLACEHOLDER_IMAGE; }}
                                            />
                                        </div>

                                        <div className="lp-card-body">
                                            <div className="lp-card-controls">
                                                <span style={{ fontSize: '12px', fontWeight: 600, color: available ? '#047857' : '#dc2626' }}>
                                                    {available ? 'স্টকে আছে' : 'স্টক শেষ'}
                                                </span>
                                                <div className="lp-stepper">
                                                    <button
                                                        type="button"
                                                        aria-label={`Decrease ${label}`}
                                                        disabled={!available || qty <= 0}
                                                        onClick={() => updateVariantQuantity(variant, -1)}
                                                    >
                                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                                                            <path d="M5 12h14" />
                                                        </svg>
                                                    </button>
                                                    <span>{qty}</span>
                                                    <button
                                                        type="button"
                                                        aria-label={`Increase ${label}`}
                                                        disabled={!available || qty >= maxStock}
                                                        onClick={() => updateVariantQuantity(variant, 1)}
                                                    >
                                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                                                            <path d="M12 5v14M5 12h14" />
                                                        </svg>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        /* Fallback Single Product Card */
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px', borderRadius: '12px', border: '1px solid #e2e8f0', backgroundColor: '#f8fafc' }}>
                            <span style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>{product.name}</span>
                            <div className="lp-stepper" style={{ flex: 'none', width: '124px' }}>
                                <button
                                    type="button"
                                    aria-label="decrease quantity"
                                    disabled={singleQuantity <= 1}
                                    onClick={() => handleSingleQuantityChange('decrease')}
                                >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                                        <path d="M5 12h14" />
                                    </svg>
                                </button>
                                <span>{singleQuantity}</span>
                                <button
                                    type="button"
                                    aria-label="increase quantity"
                                    disabled={singleQuantity >= (product.defaultVariant?.stockQuantity || product.stockQuantity || Infinity)}
                                    onClick={() => handleSingleQuantityChange('increase')}
                                >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                                        <path d="M12 5v14M5 12h14" />
                                    </svg>
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Live Selection Tray & Free Delivery Progress + Order CTA */}
                    {hasVariants && selectedItems.length > 0 && (
                        <div className="lp-selection-tray">
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>
                                <span>সিলেক্ট করা আইটেম ({totalQuantity} পিস)</span>
                                <span style={{ color: 'var(--color-primary, #045e40)', fontSize: '18px', fontWeight: 700 }}>মোট: ৳{subtotal}</span>
                            </div>
                            <div className="lp-selection-chips">
                                {selectedItems.map(({ variant, quantity: itemQty }) => {
                                    const cName = getVariantAttributeValue(variant, 'Color');
                                    const sName = getVariantAttributeValue(variant, 'Size')?.toUpperCase();
                                    const label = [cName, sName].filter(Boolean).join(' / ') || variant.name || 'Standard';
                                    return (
                                        <span key={variant.id} className="lp-chip">
                                            <span>{label} × {itemQty}</span>
                                            <button
                                                type="button"
                                                aria-label={`Remove ${label}`}
                                                onClick={() => updateVariantQuantity(variant, -itemQty)}
                                                style={{ background: 'none', border: 'none', color: '#64748b', fontSize: '16px', fontWeight: 600, cursor: 'pointer', padding: '0 2px', lineHeight: 1 }}
                                            >
                                                ×
                                            </button>
                                        </span>
                                    );
                                })}
                            </div>
                            {( !chargeShipping || activeZoneFreeThreshold !== null ) && (
                                <div>
                                    <div className="lp-progress-track">
                                        <div
                                            className={`lp-progress-fill ${isFreeShipping ? 'done' : ''}`}
                                            style={{ width: `${freeShippingProgress}%` }}
                                        />
                                    </div>
                                    {!isFreeDeliveryEligible && activeZoneFreeThreshold !== null ? (
                                        <p style={{ fontSize: '13.5px', lineHeight: 1.35, color: '#334155', marginTop: '5px', marginBottom: 0 }}>
                                            আরও <strong style={{ color: '#0f172a' }}>৳{Math.max(0, activeZoneFreeThreshold - subtotal)}</strong> টাকার পণ্য যোগ করলে <strong style={{ color: '#047857' }}>ফ্রি ডেলিভারি</strong> পাবেন
                                        </p>
                                    ) : (
                                        <p style={{ fontSize: '13.5px', lineHeight: 1.35, color: '#047857', fontWeight: 600, marginTop: '5px', marginBottom: 0 }}>
                                            ✓ আপনি ফ্রি ডেলিভারি পাচ্ছেন — ডেলিভারি চার্জ ৳০!
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    <div className="lp-cta-row" style={{ justifyContent: 'center' }}>
                        <button
                            type="button"
                            onClick={scrollToOrderForm}
                            className="lp-cta-btn"
                        >
                            <span>অর্ডার কনফার্ম করতে নিচে যান</span>
                            <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19 14l-7 7m0 0l-7-7m7 7V3" />
                            </svg>
                        </button>
                    </div>
                </section>

                {/* =========================================================================
                    LANDING PAGE ENHANCEMENT: DIRECT 1-PAGE CHECKOUT ORDER FORM
                    ========================================================================= */}
                <section
                    id="order-form"
                    className="scroll-mt-10 lp-checkout-card w-full"
                >
                        {placedOrder ? (
                            /* Order Success State View */
                            <div className="text-center py-6 space-y-5">
                                <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                                    <svg className="h-10 w-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                                    </svg>
                                </div>

                                <h2 className="text-2xl font-bold text-emerald-700 md:text-3xl">
                                    🎉 আপনার অর্ডারটি সফলভাবে সম্পন্ন হয়েছে!
                                </h2>
                                <p className="text-base text-gray-700">
                                    অর্ডার নম্বর:{' '}
                                    <span className="font-bold text-dark">
                                        #{placedOrder.order_number_short || placedOrder.order_number || placedOrder.id}
                                    </span>
                                </p>

                                <div className="mx-auto max-w-xl rounded-xl landing-summary-card p-6 text-left text-sm space-y-2.5">
                                    <p><strong className="text-gray-900">কাস্টমার নাম:</strong> {customerName}</p>
                                    <p><strong className="text-gray-900">মোবাইল নাম্বার:</strong> {phoneNumber}</p>
                                    <p><strong className="text-gray-900">ডেলিভারি ঠিকানা:</strong> {address}</p>
                                    <p>
                                        <strong className="text-gray-900">অর্ডারকৃত পণ্য:</strong>{' '}
                                        {product.name} —{' '}
                                        {selectedItems
                                            .map(({ variant, quantity: itemQty }) => {
                                                const cName = getVariantAttributeValue(variant, 'Color');
                                                const sName = getVariantAttributeValue(variant, 'Size')?.toUpperCase();
                                                const label = [cName, sName].filter(Boolean).join(' / ') || variant.name || 'Standard';
                                                return `${label} × ${itemQty}`;
                                            })
                                            .join(', ')}
                                    </p>
                                    <p><strong className="text-gray-900">মোট প্রদেয় টাকা:</strong> <span className="font-bold text-primary text-base">৳ {grandTotal.toFixed(2)}</span> (ক্যাশ অন ডেলিভারি)</p>
                                </div>

                                <p className="text-sm text-gray max-w-lg mx-auto">
                                    আমাদের কাস্টমার কেয়ার প্রতিনিধি শীঘ্রই আপনার সাথে ফোনে যোগাযোগ করে অর্ডারটি কনফার্ম করবেন। যেকোনো তথ্যের জন্য আমাদের সাথে যোগাযোগ করতে পারেন।
                                </p>

                                <div className="pt-4 flex flex-wrap justify-center gap-4">
                                    <button
                                        type="button"
                                        onClick={() => {
                                             setPlacedOrder(null);
                                             setSingleQuantity(1);
                                        }}
                                        className="bg-primary hover:bg-dark-primary text-white rounded-md px-6 py-2.5 text-sm font-semibold transition-colors cursor-pointer"
                                    >
                                        আরেকটি অর্ডার করুন
                                    </button>
                                    <Link
                                        href="/catalog"
                                        className="border border-slate-300 text-dark hover:bg-slate-50 rounded-md px-6 py-2.5 text-sm font-semibold transition-colors"
                                    >
                                        অন্যান্য প্রোডাক্ট দেখুন
                                    </Link>
                                </div>
                            </div>
                        ) : (
                            /* Direct Order Form */
                            <div>
                                <div className="text-center pb-5 mb-6 border-b landing-divider">
                                    <h2 className="text-xl md:text-2xl font-bold text-dark">
                                        সরাসরি অর্ডার করতে নিচের ফর্মটি পূরণ করুন
                                    </h2>
                                    <p className="mt-1 text-sm text-gray">
                                        কোনো অগ্রিম পেমেন্ট নেই — পণ্য হাতে পেয়ে মূল্য পরিশোধ করুন (ক্যাশ অন ডেলিভারি)
                                    </p>

                                    {/* Promotional Free Shipping Notice */}
                                    {(!chargeShipping || activeZoneFreeThreshold !== null) && (
                                        <div className="lp-free-ship-banner">
                                            <span>
                                                {!chargeShipping
                                                    ? '🎁 সারাদেশে ডেলিভারি চার্জ সম্পূর্ণ ফ্রি!'
                                                    : `🎁 ৳${activeZoneFreeThreshold}+ অর্ডার করলেই সারাদেশে ডেলিভারি চার্জ সম্পূর্ণ ফ্রি!`}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                <form onSubmit={handleDirectOrder} className="lp-checkout-grid w-full min-w-0">
                                    {/* Billing & Shipping Details (7 cols) */}
                                    <div className="space-y-4 min-w-0 w-full">
                                        <h3 className="font-bold text-dark text-base border-b landing-divider pb-2.5 flex items-center gap-2">
                                            <span>১. আপনার ডেলিভারি তথ্য</span>
                                        </h3>

                                        <div>
                                            <label htmlFor="customer-name" className="block text-sm font-semibold text-dark mb-1.5">
                                                আপনার পূর্ণ নাম <span className="text-danger">*</span>
                                            </label>
                                            <input
                                                id="customer-name"
                                                type="text"
                                                placeholder="আপনার পূর্ণ নাম"
                                                value={customerName}
                                                onChange={(e) => {
                                                    setCustomerName(e.target.value);
                                                    if (formErrors.name) setFormErrors((prev) => ({ ...prev, name: undefined }));
                                                }}
                                                className={`landing-input ${formErrors.name ? 'landing-input-error' : ''}`}
                                            />
                                            {formErrors.name && (
                                                <p className="mt-1 text-xs text-danger font-medium">{formErrors.name}</p>
                                            )}
                                        </div>

                                        <div>
                                            <label htmlFor="customer-phone" className="block text-sm font-semibold text-dark mb-1.5">
                                                মোবাইল নাম্বার <span className="text-danger">*</span>
                                            </label>
                                            <input
                                                id="customer-phone"
                                                type="tel"
                                                placeholder="মোবাইল নাম্বার"
                                                value={phoneNumber}
                                                onChange={(e) => {
                                                    setPhoneNumber(e.target.value);
                                                    if (formErrors.phone) setFormErrors((prev) => ({ ...prev, phone: undefined }));
                                                }}
                                                className={`landing-input ${formErrors.phone ? 'landing-input-error' : ''}`}
                                            />
                                            {formErrors.phone && (
                                                <p className="mt-1 text-xs text-danger font-medium">{formErrors.phone}</p>
                                            )}
                                        </div>

                                        <div>
                                            <label htmlFor="customer-address" className="block text-sm font-semibold text-dark mb-1.5">
                                                সম্পূর্ণ ঠিকানা (বাসা নং, রোড, থানা, জেলা) <span className="text-danger">*</span>
                                            </label>
                                            <textarea
                                                id="customer-address"
                                                rows={2}
                                                placeholder="আপনার পূর্ণ ঠিকানা বিস্তারিত লিখুন"
                                                value={address}
                                                onChange={(e) => {
                                                    setAddress(e.target.value);
                                                    if (formErrors.address) setFormErrors((prev) => ({ ...prev, address: undefined }));
                                                }}
                                                className={`landing-input ${formErrors.address ? 'landing-input-error' : ''}`}
                                            />
                                            {formErrors.address && (
                                                <p className="mt-1 text-xs text-danger font-medium">{formErrors.address}</p>
                                            )}
                                        </div>

                                        <div>
                                            <label className="block text-sm font-semibold text-dark mb-1.5">
                                                ডেলিভারি এরিয়া সিলেক্ট করুন
                                            </label>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                <label
                                                    onClick={() => {
                                                        hasUserPickedZoneRef.current = true;
                                                        setShippingZone('inside_dhaka');
                                                    }}
                                                    className={`flex items-center gap-3 landing-radio-card ${
                                                        shippingZone === 'inside_dhaka' ? 'selected' : ''
                                                    }`}
                                                >
                                                    <input
                                                        type="radio"
                                                        name="shipping_zone"
                                                        value="inside_dhaka"
                                                        checked={shippingZone === 'inside_dhaka'}
                                                        onChange={() => {
                                                            hasUserPickedZoneRef.current = true;
                                                            setShippingZone('inside_dhaka');
                                                        }}
                                                        className="w-4 h-4 text-primary accent-primary cursor-pointer shrink-0"
                                                    />
                                                    <div className="flex-1 min-w-0 flex items-center justify-between">
                                                        <span className="font-semibold text-sm">ঢাকার ভিতরে</span>
                                                        <span className="text-xs font-semibold ml-2">
                                                            {!chargeShipping || (insideDhakaFreeThreshold !== null && subtotal >= insideDhakaFreeThreshold && subtotal > 0)
                                                                ? <span className="text-emerald-600 font-bold">ফ্রি (৳ 0)</span>
                                                                : `৳ ${insideDhakaRate.toFixed(2)}`}
                                                        </span>
                                                    </div>
                                                </label>

                                                <label
                                                    onClick={() => {
                                                        hasUserPickedZoneRef.current = true;
                                                        setShippingZone('outside_dhaka');
                                                    }}
                                                    className={`flex items-center gap-3 landing-radio-card ${
                                                        shippingZone === 'outside_dhaka' ? 'selected' : ''
                                                    }`}
                                                >
                                                    <input
                                                        type="radio"
                                                        name="shipping_zone"
                                                        value="outside_dhaka"
                                                        checked={shippingZone === 'outside_dhaka'}
                                                        onChange={() => {
                                                            hasUserPickedZoneRef.current = true;
                                                            setShippingZone('outside_dhaka');
                                                        }}
                                                        className="w-4 h-4 text-primary accent-primary cursor-pointer shrink-0"
                                                    />
                                                    <div className="flex-1 min-w-0 flex items-center justify-between">
                                                        <span className="font-semibold text-sm">ঢাকার বাহিরে</span>
                                                        <span className="text-xs font-semibold ml-2">
                                                            {!chargeShipping || (outsideDhakaFreeThreshold !== null && subtotal >= outsideDhakaFreeThreshold && subtotal > 0)
                                                                ? <span className="text-emerald-600 font-bold">ফ্রি (৳ 0)</span>
                                                                : `৳ ${outsideDhakaRate.toFixed(2)}`}
                                                        </span>
                                                    </div>
                                                </label>
                                            </div>
                                        </div>

                                        <div>
                                            <label htmlFor="customer-notes" className="block text-sm font-semibold text-dark mb-1.5">
                                                মন্তব্য (ঐচ্ছিক)
                                            </label>
                                            <input
                                                id="customer-notes"
                                                type="text"
                                                placeholder="আপনার মন্তব্য লিখুন"
                                                value={notes}
                                                onChange={(e) => setNotes(e.target.value)}
                                                className="landing-input"
                                            />
                                        </div>
                                    </div>

                                    {/* Order Summary & Submit (5 cols) */}
                                    <div className="flex flex-col justify-between landing-summary-card p-4 sm:p-5 min-w-0 w-full overflow-hidden">
                                        <div className="space-y-4 min-w-0 w-full">
                                            <h3 className="font-bold text-dark text-base border-b landing-subdivider pb-2.5 flex items-center justify-between">
                                                <span>২. অর্ডার সামারি</span>
                                                {totalQuantity > 0 && (
                                                    <span className="text-xs font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                                                        {totalQuantity} পিস
                                                    </span>
                                                )}
                                            </h3>

                                            {/* Selected Items List */}
                                            {selectedItems.length === 0 ? (
                                                <div className="rounded-lg border border-dashed border-amber-300 bg-amber-50 p-3 text-center space-y-2">
                                                    <p className="text-xs font-medium text-amber-800">
                                                        কোনো {selectionLabelBn} সিলেক্ট করা হয়নি।
                                                    </p>
                                                    <button
                                                        type="button"
                                                        onClick={() => document.getElementById('variant-selector')?.scrollIntoView({ behavior: 'smooth' })}
                                                        className="text-xs font-bold text-primary underline cursor-pointer"
                                                    >
                                                        উপরে গিয়ে {selectionLabelBn} সিলেক্ট করুন
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className="space-y-3 border-b landing-subdivider pb-3">
                                                    {selectedItems.map(({ variant, quantity: itemQty }) => {
                                                        const cName = getVariantAttributeValue(variant, 'Color');
                                                        const sName = getVariantAttributeValue(variant, 'Size')?.toUpperCase();
                                                        const variantLabel = [cName, sName].filter(Boolean).join(' / ') || variant.name;
                                                        const lineTotal = variant.price * itemQty;
                                                        const maxStock = variant.stockQuantity || Infinity;

                                                        return (
                                                            <div key={variant.id} className="flex gap-2.5 items-start min-w-0 w-full">
                                                                <img
                                                                    src={variant.image || gallery[activeImage] || PLACEHOLDER_IMAGE}
                                                                    alt={product.name}
                                                                    className="w-11 h-11 object-cover rounded-lg border border-gray-200 shrink-0 mt-0.5"
                                                                />
                                                                <div className="flex-1 min-w-0">
                                                                    <h4 className="text-xs sm:text-sm font-semibold text-dark leading-snug break-words" title={product.name}>
                                                                        {product.name}
                                                                    </h4>
                                                                    {variantLabel && (
                                                                        <p className="text-xs text-gray mt-0.5">{variantLabel}</p>
                                                                    )}
                                                                    <div className="flex items-center gap-2 mt-1.5">
                                                                        <span className="text-xs font-semibold text-primary">৳ {variant.price}</span>
                                                                        <div className="inline-flex items-center border border-gray-200 rounded bg-white">
                                                                            <button
                                                                                type="button"
                                                                                aria-label="Decrease quantity"
                                                                                onClick={() => {
                                                                                    if (hasVariants) {
                                                                                        updateVariantQuantity(variant, -1);
                                                                                    } else {
                                                                                        handleSingleQuantityChange('decrease');
                                                                                    }
                                                                                }}
                                                                                disabled={!hasVariants && singleQuantity <= 1}
                                                                                className="w-6 h-6 flex items-center justify-center font-bold text-dark hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                                                                            >
                                                                                -
                                                                            </button>
                                                                            <span className="w-5 text-center text-xs font-bold text-dark">{itemQty}</span>
                                                                            <button
                                                                                type="button"
                                                                                aria-label="Increase quantity"
                                                                                disabled={itemQty >= maxStock}
                                                                                onClick={() => {
                                                                                    if (hasVariants) {
                                                                                        updateVariantQuantity(variant, 1);
                                                                                    } else {
                                                                                        handleSingleQuantityChange('increase');
                                                                                    }
                                                                                }}
                                                                                className="w-6 h-6 flex items-center justify-center font-bold text-dark hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                                                                            >
                                                                                +
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                                <div className="text-right shrink-0 pl-1">
                                                                    <span className="text-sm font-bold text-dark whitespace-nowrap">৳ {lineTotal}</span>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {/* Cost Breakdown */}
                                            <div className="space-y-2 border-t landing-subdivider pt-3 text-sm">
                                                <div className="flex justify-between text-gray">
                                                    <span>পণ্যের মোট মূল্য:</span>
                                                    <span className="font-semibold text-dark">৳ {subtotal.toFixed(2)}</span>
                                                </div>
                                                <div className="flex justify-between text-gray">
                                                    <span>ডেলিভারি চার্জ:</span>
                                                    <span className={`font-semibold ${isFreeShipping ? 'text-emerald-600 font-bold' : 'text-dark'}`}>
                                                        {isFreeShipping ? 'ফ্রি (৳ 0.00)' : `৳ ${shippingCost.toFixed(2)}`}
                                                    </span>
                                                </div>
                                                <div className="flex justify-between text-base font-bold text-dark border-t landing-subdivider pt-2.5">
                                                    <span>সর্বমোট প্রদেয়:</span>
                                                    <span className="text-primary text-xl">৳ {grandTotal.toFixed(2)}</span>
                                                </div>
                                            </div>

                                            {/* Cash on delivery notice */}
                                            <div className="landing-cod-notice flex items-center gap-2 text-xs">
                                                <span>✓</span>
                                                <span>ক্যাশ অন ডেলিভারি (পণ্য পেয়ে টাকা পরিশোধ করুন)</span>
                                            </div>
                                        </div>

                                        <div className="pt-5">
                                            <button
                                                type="submit"
                                                disabled={isSubmitting || selectedItems.length === 0}
                                                className="bg-primary hover:bg-dark-primary disabled:bg-primary/50 text-white w-full rounded-lg py-3.5 px-4 font-bold text-base uppercase tracking-wider transition-all shadow hover:shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                                            >
                                                {isSubmitting ? (
                                                    <span>অর্ডার প্রসেস হচ্ছে...</span>
                                                ) : (
                                                    <span>অর্ডার কনফার্ম করুন — ৳ {grandTotal.toFixed(2)}</span>
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                </form>
                            </div>
                        )}
                    </section>

                    {/* Product Information Tabs */}
                    <section aria-labelledby="product-info-section" className="pt-2">
                        <h2 id="product-info-section" className="sr-only">Product Information Tabs</h2>
                        <div
                            role="tablist"
                            aria-label="Product Information Tabs"
                            className="scrollbar-hidden text-dark-ash border-light-white mb-5 inline-flex w-full space-x-2 overflow-x-auto border-b text-sm md:w-auto"
                        >
                            {[
                                ['description', 'Description'],
                                ['specifications', 'Specifications'],
                                ['reviews', `Reviews (${reviewList.length})`],
                                ['shipping', 'Delivery & Return'],
                            ].map(([key, label]) => (
                                <button
                                    key={key}
                                    role="tab"
                                    id={`tab-${key}`}
                                    type="button"
                                    aria-selected={activeTab === key}
                                    onClick={() => setActiveTab(key)}
                                    className={`hover:text-dark-primary inline min-w-max cursor-pointer px-4 pb-2 font-bold transition-all duration-300 ease-in-out ${
                                        activeTab === key
                                            ? 'text-primary border-b-2 border-primary'
                                            : 'text-gray border-b-2 border-transparent'
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>

                        <div className="catalog-card p-5 break-words">
                            {activeTab === 'description' && (
                                <div className="text-gray text-sm md:text-base">
                                    <ProductDescription description={product.description} />
                                </div>
                            )}

                            {activeTab === 'specifications' && (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm text-left">
                                        <tbody>
                                            <tr className="border-b border-light-white">
                                                <td className="py-2.5 font-medium text-dark w-1/3">Brand</td>
                                                <td className="py-2.5 text-gray">{brandName}</td>
                                            </tr>
                                            {product.productCode && (
                                                <tr className="border-b border-light-white">
                                                    <td className="py-2.5 font-medium text-dark">SKU</td>
                                                    <td className="py-2.5 text-gray">{product.productCode}</td>
                                                </tr>
                                            )}
                                            {product.category && (
                                                <tr className="border-b border-light-white">
                                                    <td className="py-2.5 font-medium text-dark">Category</td>
                                                    <td className="py-2.5 text-gray">{product.category.name}</td>
                                                </tr>
                                            )}
                                            <tr>
                                                <td className="py-2.5 font-medium text-dark">Availability</td>
                                                <td className="py-2.5 text-gray">{product.inStock ? 'In Stock' : 'Out of Stock'}</td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                            )}

                            {activeTab === 'reviews' && (
                                <ReviewList reviews={reviewList} isAuthenticated={isAuthenticated} productId={product.id} />
                            )}

                            {activeTab === 'shipping' && (
                                <div className="text-gray text-sm md:text-base space-y-3 leading-6">
                                    <p className="font-semibold text-dark">Delivery Information:</p>
                                    <ul className="space-y-1" style={{ listStyle: 'none', paddingLeft: 0 }}>
                                        <li>Inside Dhaka City: 2–3 working days (Standard delivery charge applies).</li>
                                        <li>Outside Dhaka City: 3–5 working days via reliable nationwide courier service.</li>
                                        <li>Cash on Delivery available all over Bangladesh.</li>
                                    </ul>
                                    <p className="font-semibold text-dark pt-3">Replacement & Return Policy:</p>
                                    <ul className="space-y-1" style={{ listStyle: 'none', paddingLeft: 0 }}>
                                        <li><strong className="text-dark">15 Days</strong> replacement policy for damaged, defective, or incorrect items.</li>
                                        <li>Products must be unused, unaltered, with original packaging and invoice intact.</li>
                                        <li>Dedicated customer support ready to assist you 7 days a week.</li>
                                    </ul>
                                </div>
                            )}
                        </div>
                    </section>

            </div>

            {/* Mobile Sticky Order Bar */}
            <div className="lp-sticky-bar">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1, overflow: 'hidden' }}>
                    <img
                        src={gallery[activeImage] || PLACEHOLDER_IMAGE}
                        alt=""
                        style={{ width: '40px', height: '40px', objectFit: 'cover', borderRadius: '8px', border: '1px solid #e2e8f0', flexShrink: 0 }}
                    />
                    <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
                        <div style={{ fontSize: '12px', fontWeight: 600, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {product.name}
                        </div>
                        <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-primary, #045e40)' }}>
                            {totalQuantity > 0 ? `৳${subtotal} (${totalQuantity} পিস)` : `৳${effectivePrice}`}
                        </div>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={scrollToOrderForm}
                    className="lp-cta-btn"
                    style={{ padding: '9px 16px', fontSize: '13px', borderRadius: '10px', flexShrink: 0 }}
                >
                    অর্ডার করুন
                </button>
            </div>
        </main>
    );
}

interface Review {
    id: number | string;
    author?: { name?: string };
    rating: number;
    created_at?: string;
    is_verified_purchase?: boolean;
    comment: string;
}

interface ReviewListProps {
    reviews: Review[];
    isAuthenticated: boolean;
    productId: string | number;
}

/**
 * Reviews list and review submission form
 */
function ReviewList({ reviews, isAuthenticated, productId }: ReviewListProps) {
    const [rating, setRating] = useState<number>(5);
    const [comment, setComment] = useState<string>('');
    const [submitting, setSubmitting] = useState<boolean>(false);

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();

        if (!comment.trim()) {
            toast.error('Please write your review before submitting.');
            return;
        }

        setSubmitting(true);

        try {
            await reviewApi.createReview(productId, { rating, comment: comment.trim() });
            setComment('');
            toast.success('Thank you — your review has been submitted.');
        } catch (err: any) {
            toast.error(err.message || 'Could not submit your review');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
            <div className="lg:col-span-2 space-y-4">
                {reviews.length === 0 ? (
                    <p className="text-gray">No reviews yet. Be the first to review this product.</p>
                ) : (
                    reviews.map((review) => (
                        <article key={review.id} className="border-b border-light-white pb-4">
                            <div className="flex items-center justify-between gap-3">
                                <span className="font-semibold text-dark">{review.author?.name ?? 'Customer'}</span>
                                <RatingStars average={review.rating} />
                            </div>
                            <p className="mt-1 text-xs text-gray">
                                {review.created_at ? new Date(review.created_at).toLocaleDateString('en-GB') : ''}
                                {review.is_verified_purchase && ' · Verified purchase'}
                            </p>
                            <p className="mt-2 text-gray leading-6">{review.comment}</p>
                        </article>
                    ))
                )}
            </div>

            <div className="lg:col-span-1">
                {isAuthenticated ? (
                    <form onSubmit={submit} className="space-y-3 rounded-md border border-light-white p-4">
                        <h3 className="font-semibold text-dark">Write a review</h3>
                        <div>
                            <label htmlFor="review-rating" className="block text-sm text-gray mb-1">Rating</label>
                            <select
                                id="review-rating"
                                value={rating}
                                onChange={(e) => setRating(Number(e.target.value))}
                                className="w-full rounded border border-light-ash px-3 py-2 text-sm"
                            >
                                {[5, 4, 3, 2, 1].map((value) => (
                                    <option key={value} value={value}>{value} star{value === 1 ? '' : 's'}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="review-comment" className="block text-sm text-gray mb-1">Your review</label>
                            <textarea
                                id="review-comment"
                                rows={4}
                                value={comment}
                                onChange={(e) => setComment(e.target.value)}
                                className="w-full rounded border border-light-ash px-3 py-2 text-sm"
                            />
                        </div>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="bg-primary w-full rounded px-4 py-2 text-sm font-semibold text-white disabled:bg-light-ash hover:bg-dark-primary transition-colors"
                        >
                            {submitting ? 'Submitting…' : 'Submit review'}
                        </button>
                    </form>
                ) : (
                    <p className="rounded-md border border-light-white p-4 text-sm text-gray">
                        <Link href="/login" className="text-primary font-medium hover:underline">Sign in</Link> to leave a review.
                    </p>
                )}
            </div>
        </div>
    );
}

/**
 * Skeleton loader matching the complete product layout
 */
function ProductSkeleton() {
    return (
        <main className="container mx-auto px-5 md:px-7 lg:px-12 py-5 md:py-8">
            <div className="h-4 w-48 bg-slate-200 animate-pulse rounded mb-6" />
            <section className="mb-8 space-y-10">
                <div className="grid grid-cols-12 gap-6 lg:gap-8 xl:gap-12">
                    <div className="col-span-full md:col-span-6 lg:col-span-5">
                        <div className="aspect-square w-full rounded-md bg-slate-200 animate-pulse" />
                        <div className="flex gap-2.5 mt-3">
                            {[...Array(4)].map((_, i) => (
                                <div key={i} className="w-16 h-16 rounded-md bg-slate-200 animate-pulse" />
                            ))}
                        </div>
                    </div>
                    <div className="col-span-full md:col-span-6 lg:col-span-7 space-y-4">
                        <div className="h-8 w-3/4 rounded bg-slate-200 animate-pulse" />
                        <div className="h-4 w-1/3 rounded bg-slate-200 animate-pulse" />
                        <div className="h-10 w-1/2 rounded bg-slate-200 animate-pulse mt-4" />
                        <div className="h-6 w-1/4 rounded bg-slate-200 animate-pulse" />
                        <div className="h-12 w-full rounded bg-slate-200 animate-pulse mt-6" />
                    </div>
                </div>
            </section>
        </main>
    );
}
