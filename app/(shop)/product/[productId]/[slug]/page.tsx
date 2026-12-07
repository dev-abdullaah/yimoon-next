// app/(shop)/product/[productId]/[slug]/page.tsx
'use client';

import React, { useState, useMemo, useCallback, useEffect, FormEvent } from 'react';
import Link from 'next/link';
import { toast } from 'react-hot-toast';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useFloatingCart } from '@/context/CartContext';
import { useAuth } from '@/context/AuthContext';
import { catalogApi, cartApi, recommendationApi, reviewApi, wishlistApi, rememberVariantImage, PLACEHOLDER_IMAGE } from '@/lib/api';
import { toProductView, selectableVariants, variantOptionAxes, VariantView, FlattenedProductView } from '@/lib/productView';
import { getRecentlyViewed, recordRecentlyViewed } from '@/lib/recentlyViewed';
import { getProductRelativeUrl, getCategoryRelativeUrl } from '@/utils/urlHelper';
import { trackViewContent, trackAddToCart } from '@/utils/fbpixel';
import { ProductCard } from '@/components/Home/Products/ProductRow';
import QuickView from '@/components/QuickView';
import ZoomableProductImage from '@/components/Product/ZoomableProductImage';
import ProductDescription from '@/components/Product/ProductDescription';
import useQuickView from '@/hooks/useQuickView';
import FacebookIconMD from '@/components/Icons/FacebookIconMD';
import WhatsappIconMD from '@/components/Icons/WhatsappIconMD';
import TelegramIconMD from '@/components/Icons/TelegramIconMD';
import WishListIconLG from '@/components/Icons/WishListIconLG';
import RightArrowIconLG from '@/components/Icons/RightArrowIconLG';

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

const Product = () => {
    const params = useParams<{ productId: string; slug: string }>();
    const productId = params?.productId;
    const slug = params?.slug;
    const router = useRouter();
    const { addToCart, cartItems, increaseQty, decreaseQty, fetchCart } = useFloatingCart();
    const { isAuthenticated } = useAuth();

    const [quantity, setQuantity] = useState<number>(1);
    const [activeImage, setActiveImage] = useState<number>(0);
    const [selection, setSelection] = useState<Record<string, string | number>>({});
    const [selectedColors, setSelectedColors] = useState<string[]>([]);
    const [activeTab, setActiveTab] = useState<string>('description');
    const [isAdding, setIsAdding] = useState<boolean>(false);
    const [inWishlist, setInWishlist] = useState<boolean>(false);
    const [recentlyViewed, setRecentlyViewed] = useState<FlattenedProductView[]>([]);

    const {
        selectedProduct,
        showQuickView,
        handleQuickViewOpen,
        handleQuickViewClose,
    } = useQuickView();

    const { data, isLoading, error } = useQuery({
        queryKey: ['product', slug],
        queryFn: () => (slug ? catalogApi.getProduct(slug) : null),
        retry: 0,
        enabled: Boolean(slug),
    });

    const product = useMemo(() => toProductView(data?.data ?? data), [data]);

    // Keep canonical URL synchronized & track recently viewed products
    useEffect(() => {
        if (!product) return;

        setRecentlyViewed(getRecentlyViewed(product.id));
        recordRecentlyViewed(product);

        if (String(product.id) !== String(productId) || product.slug !== slug) {
            router.replace(getProductRelativeUrl(product));
        }
    }, [product, productId, slug, router]);

    useEffect(() => {
        if (!product) return;
        trackViewContent({
            id: product.id,
            name: product.name,
            price: product.price,
            category: product.category?.name,
        });
    }, [product?.id]);

    const variants = useMemo(() => selectableVariants(product), [product]);
    const axes = useMemo(() => variantOptionAxes(product), [product]);

    /**
     * Resolves the selected variant based on user attribute choices.
     */
    const selectedVariant = useMemo<VariantView | null>(() => {
        if (variants.length === 0) return product?.defaultVariant ?? null;

        const chosen = Object.entries(selection);
        const matches = variants.filter((variant) => chosen.every(([axis, value]) => {
            const vVal = getVariantAttributeValue(variant, axis);
            return vVal !== null && vVal.toLowerCase() === String(value).toLowerCase();
        }));

        if (matches.length === 0) return product?.defaultVariant ?? variants[0] ?? null;
        if (matches.length === 1) return matches[0];

        return [...matches].sort((a, b) => a.price - b.price)[0];
    }, [variants, selection, product?.defaultVariant]);

    // Initialize option choices
    useEffect(() => {
        if (!product) return;

        const initial: Record<string, string | number> = {};

        for (const axis of axes) {
            const preferred = getVariantAttributeValue(selectedVariant, axis.name);
            initial[axis.name] = preferred ?? axis.values[0]?.label ?? '';
        }

        setSelection(initial);
        const colorKey = Object.keys(initial).find((k) => k.toLowerCase() === 'color' || k.toLowerCase() === 'colour');
        setSelectedColors(colorKey && initial[colorKey] ? [String(initial[colorKey])] : []);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [product?.id, axes.length]);

    // Clamp quantity to available stock
    useEffect(() => {
        const ceiling = selectedVariant?.stockQuantity || 0;
        setQuantity((prev) => (ceiling > 0 ? Math.min(prev, ceiling) : prev));
    }, [selectedVariant?.id, selectedVariant?.stockQuantity]);

    // Related products query
    const relatedQuery = useQuery({
        queryKey: ['related', product?.id, product?.category?.id],
        queryFn: async () => {
            if (!product?.id) return [];
            try {
                const res = await recommendationApi.related(product.id);
                const list = res?.data?.products ?? res?.products ?? [];
                if (list.length > 0) return list;
            } catch {
                // fall through to category fallback
            }

            if (product.category?.slug) {
                const catRes = await catalogApi.getCategoryProducts(product.category.slug, { per_page: 7 });
                const catList = catRes?.data ?? catRes ?? [];
                return catList.filter((p: any) => p.id !== product.id);
            }
            return [];
        },
        enabled: Boolean(product?.id),
    });

    const related = useMemo(() => {
        const raw = Array.isArray(relatedQuery.data)
            ? relatedQuery.data
            : (relatedQuery.data?.data?.products ?? relatedQuery.data?.products ?? []);
        return raw.map(toProductView).filter((entry: any) => entry && entry.id !== product?.id).slice(0, 6);
    }, [relatedQuery.data, product?.id]);

    // Wishlist check
    const wishlistQuery = useQuery({
        queryKey: ['wishlist', 'check', selectedVariant?.id],
        queryFn: () => (selectedVariant?.id ? wishlistApi.checkWishlist(selectedVariant.id) : null),
        enabled: isAuthenticated && Boolean(selectedVariant?.id),
    });

    useEffect(() => {
        const payload = wishlistQuery.data?.data ?? wishlistQuery.data;
        if (payload) setInWishlist(Boolean(payload.in_wishlist ?? payload.exists));
    }, [wishlistQuery.data]);

    const cartLine = useMemo(() => {
        return cartItems.find((item) => item.variantId === selectedVariant?.id);
    }, [cartItems, selectedVariant?.id]);

    const cartQuantity = cartLine ? cartLine.quantity : 0;
    const displayQuantity = cartQuantity > 0 ? cartQuantity : quantity;

    const handleSelect = useCallback((axisName: string, value: string | number) => {
        setSelection((prev) => {
            const next = { ...prev, [axisName]: value };

            const stillValid = selectableVariants({ variants }).some((variant) =>
                Object.entries(next).every(([axis, chosen]) => {
                    const vVal = getVariantAttributeValue(variant, axis);
                    return vVal !== null && vVal.toLowerCase() === String(chosen).toLowerCase();
                })
            );

            return stillValid ? next : { [axisName]: value };
        });
    }, [variants]);

    const handleQuantityChange = useCallback(async (action: 'increase' | 'decrease') => {
        if (cartLine) {
            if (action === 'increase') {
                const ceiling = selectedVariant?.stockQuantity || cartLine.maxQuantity || Infinity;
                if (cartLine.quantity < ceiling) {
                    await increaseQty(cartLine.id);
                } else {
                    toast.error(`Only ${ceiling} items available in stock.`);
                }
            } else if (action === 'decrease') {
                await decreaseQty(cartLine.id);
            }
        } else {
            if (action === 'increase') {
                const ceiling = selectedVariant?.stockQuantity || Infinity;
                setQuantity((prev) => Math.min(prev + 1, ceiling));
            } else if (action === 'decrease') {
                setQuantity((prev) => Math.max(1, prev - 1));
            }
        }
    }, [cartLine, selectedVariant?.stockQuantity, increaseQty, decreaseQty]);

    const colorAxis = useMemo(
        () => axes.find((a) => a.name.toLowerCase() === 'color' || a.name.toLowerCase() === 'colour') ?? null,
        [axes]
    );

    const selectedVariantsToAdd = useMemo<VariantView[]>(() => {
        if (variants.length === 0) {
            return product?.defaultVariant ? [product.defaultVariant] : [];
        }
        if (!colorAxis) {
            return selectedVariant ? [selectedVariant] : [];
        }
        if (selectedColors.length === 0) return [];

        const otherEntries = Object.entries(selection).filter(
            ([k]) => k.toLowerCase() !== 'color' && k.toLowerCase() !== 'colour'
        );

        const resolved: VariantView[] = [];
        for (const colorVal of selectedColors) {
            const match = variants.find((variant) => {
                const vColor = getVariantAttributeValue(variant, colorAxis.name);
                if (!vColor || vColor.toLowerCase() !== colorVal.toLowerCase()) return false;
                return otherEntries.every(([axis, chosen]) => {
                    const vVal = getVariantAttributeValue(variant, axis);
                    return vVal !== null && vVal.toLowerCase() === String(chosen).toLowerCase();
                });
            });
            if (match && (match.purchasable || match.inStock)) {
                resolved.push(match);
            }
        }
        return resolved;
    }, [variants, product?.defaultVariant, colorAxis, selectedVariant, selectedColors, selection]);

    const handleToggleColor = useCallback((axisName: string, colorLabel: string) => {
        const lower = colorLabel.toLowerCase();
        setSelectedColors((prev) => {
            const exists = prev.some((c) => c.toLowerCase() === lower);
            if (exists) {
                return prev.filter((c) => c.toLowerCase() !== lower);
            }
            return [...prev, colorLabel];
        });
        handleSelect(axisName, colorLabel);
    }, [handleSelect]);

    const handleAddToCart = useCallback(async (thenCheckout = false) => {
        const targets = selectedVariantsToAdd;
        if (targets.length === 0) {
            toast.error(colorAxis && selectedColors.length === 0
                ? 'Please select at least one color.'
                : 'This option is currently unavailable.');
            return;
        }

        setIsAdding(true);

        try {
            const productGallery = product?.gallery?.length ? product.gallery : [PLACEHOLDER_IMAGE];
            const resolveColorImage = (variant: VariantView): string | null => {
                if (variant.image) return variant.image;
                if (colorAxis) {
                    const vColor = getVariantAttributeValue(variant, colorAxis.name);
                    const colorIdx = colorAxis.values.findIndex(
                        (v) => String(v.label).toLowerCase() === String(vColor ?? '').toLowerCase()
                    );
                    if (colorIdx >= 0 && productGallery.length > 1 && colorIdx < productGallery.length) {
                        return productGallery[colorIdx];
                    }
                }
                return product?.image || productGallery[0] || null;
            };

            if (targets.length === 1 && !thenCheckout) {
                const qtyToAdd = cartLine ? 1 : quantity;
                rememberVariantImage(targets[0].id, resolveColorImage(targets[0]));
                await addToCart(targets[0].id, qtyToAdd, product?.name);
                return;
            }

            for (const target of targets) {
                await cartApi.addItem(target.id, quantity, resolveColorImage(target));
            }
            await fetchCart();

            trackAddToCart({
                items: targets.map((t) => ({
                    id: t.id,
                    name: product?.name,
                    quantity,
                    price: t.price,
                })),
                name: product?.name,
            });

            const totalAdded = targets.length * quantity;
            toast.success(`Added ${totalAdded} item${totalAdded > 1 ? 's' : ''} of "${product?.name}" to cart`);

            if (thenCheckout) {
                router.push('/checkout');
            }
        } catch (err: any) {
            toast.error(err?.message || 'Failed to add to cart');
        } finally {
            setIsAdding(false);
        }
    }, [selectedVariantsToAdd, colorAxis, selectedColors.length, cartLine, quantity, addToCart, fetchCart, product?.name, router]);

    const handleWishlist = useCallback(async () => {
        if (!isAuthenticated) {
            toast.error('Please sign in to use your wishlist.');
            router.push('/login');
            return;
        }

        if (!selectedVariant) return;

        try {
            if (inWishlist) {
                await wishlistApi.removeFromWishlist(selectedVariant.id);
                setInWishlist(false);
                toast.success('Removed from wishlist');
            } else {
                await wishlistApi.addToWishlist(selectedVariant.id);
                setInWishlist(true);
                toast.success('Added to wishlist');
            }
        } catch (err: any) {
            toast.error(err.message || 'Could not update your wishlist');
        }
    }, [isAuthenticated, inWishlist, selectedVariant, router]);

    if (isLoading) {
        return <ProductSkeleton />;
    }

    if (error || !product) {
        return (
            <div className="container mx-auto px-5 md:px-7 lg:px-12 py-20 text-center">
                <h1 className="text-2xl font-semibold text-dark">Product not found</h1>
                <p className="mt-2 text-gray">
                    This product may have been removed or is no longer available.
                </p>
                <Link href="/catalog" className="bg-primary mt-6 inline-block rounded-md px-6 py-2.5 text-white font-medium hover:bg-dark-primary transition-colors">
                    Continue Shopping
                </Link>
            </div>
        );
    }

    const gallery = product.gallery.length ? product.gallery : [PLACEHOLDER_IMAGE];
    const shareUrl = typeof window !== 'undefined' ? window.location.href : '';

    const shareLinks = {
        facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`,
        whatsapp: `https://wa.me/?text=${encodeURIComponent(`${product.name} ${shareUrl}`)}`,
        telegram: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(product.name)}`,
    };

    const reviewList = data?.data?.reviews ?? data?.reviews ?? [];

    const effectivePrice = selectedVariant?.price ?? product.price ?? 0;
    const comparePrice = selectedVariant?.compareAtPrice ?? product.compareAtPrice ?? null;
    const hasDiscount = comparePrice !== null && Number(comparePrice) > Number(effectivePrice);
    const saveAmount = hasDiscount ? Math.round(Number(comparePrice) - Number(effectivePrice)) : 0;
    const brandName = typeof product.brand === 'object' && product.brand !== null
        ? ((product.brand as any).name || 'King Queen')
        : (product.brand || 'King Queen');

    const sidebarProduct = recentlyViewed[0] ?? related[0] ?? null;
    const isShowingRecentlyViewed = Boolean(recentlyViewed[0]);

    const renderProductCard = (entry: any) => (
        <ProductCard
            key={entry.id}
            product={entry}
            quantity={cartItems.find((line) => line.variantId === entry.defaultVariantId)?.quantity ?? 0}
            onAdd={() => {
                addToCart(entry.defaultVariantId, 1, entry.name);
            }}
            onIncrease={() => {
                const line = cartItems.find((item) => item.variantId === entry.defaultVariantId);
                if (line) increaseQty(line.id);
            }}
            onDecrease={() => {
                const line = cartItems.find((item) => item.variantId === entry.defaultVariantId);
                if (line) decreaseQty(line.id);
            }}
            onQuickView={handleQuickViewOpen}
        />
    );

    return (
        <main className="container mx-auto px-5 md:px-7 lg:px-12 py-5 md:py-8">
            {/* Breadcrumb Navigation */}
            <nav aria-label="Breadcrumb" className="text-sm text-gray mb-6">
                <ol className="flex flex-wrap items-center gap-1.5">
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
                    <li aria-current="page" className="text-dark font-medium truncate max-w-[250px] sm:max-w-none">{product.name}</li>
                </ol>
            </nav>

            <section className="mb-8 grid grid-cols-4 gap-8 xl:gap-12 2xl:grid-cols-5">
                {/* Main Product Column (Col 1-4) */}
                <div className="col-span-4">
                    <div
                        className="text-dark border-light-ash relative grid grid-cols-12 gap-6 border-b lg:gap-8 lg:border-none xl:gap-12"
                        style={{ rowGap: '12px', paddingBottom: '16px' }}
                    >
                        {/* Gallery Section (5 Columns) */}
                        <div className="pdp-gallery-main col-span-full py-2 md:col-span-6 md:py-0 lg:col-span-5">
                            <ZoomableProductImage
                                src={gallery[Math.min(activeImage, gallery.length - 1)]}
                                alt={product.name}
                                gallery={gallery}
                                activeIndex={Math.min(activeImage, gallery.length - 1)}
                                onSelectIndex={setActiveImage}
                                containerClassName="rounded-md border border-light-white bg-white"
                                imgClassName="aspect-square w-full object-cover rounded-md"
                            />
                        </div>

                        {/* Product Details Section (7 Columns) */}
                        <div
                            className="pdp-details-col relative col-span-full md:col-span-6 lg:col-span-7"
                            style={{ display: 'flex', flexDirection: 'column' }}
                        >
                            <div>
                                <h1 className="text-dark text-xl leading-snug font-medium md:text-2xl xl:text-[28px] xl:leading-[34px]">
                                    {product.name}
                                </h1>
                                <h2 className="text-primary animate-text-blink mt-2 font-semibold uppercase text-xs md:text-sm tracking-wide">
                                    Available online and in-store
                                </h2>
                                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-3">
                                        <p className="text-sm text-gray">
                                            <span>Brand : </span>
                                            <span className="font-semibold text-primary">{brandName}</span>
                                        </p>
                                        {product.productCode && (
                                            <>
                                                <span className="text-light-ash">|</span>
                                                <p className="text-sm text-gray">
                                                    <span>SKU : </span>
                                                    <span className="font-semibold text-primary">{product.productCode}</span>
                                                </p>
                                            </>
                                        )}
                                    </div>
                                    <RatingStars average={product.rating.average} count={product.rating.count} />
                                </div>
                            </div>

                            {/* Price Block */}
                            <div className="pt-3 border-t mt-3 sm:flex items-center lg:items-start justify-between" style={{ borderColor: '#e5e7eb' }}>
                                <ul className="border-l-[6px] border-success px-3 flex items-center gap-4">
                                    <li>
                                        <p className="flex items-center font-semibold text-dark text-3xl xl:text-4xl">
                                            <span className="mr-1 text-2xl xl:text-3xl">৳</span> {effectivePrice}
                                        </p>
                                    </li>
                                    {hasDiscount && (
                                        <>
                                            <li>
                                                <p className="my-auto relative font-semibold flex items-center text-xl xl:text-2xl text-light-ash">
                                                    <span className="mr-0.5 text-lg">৳</span>
                                                    {comparePrice}
                                                    <span className="absolute inset-0 w-full h-[2px] bg-danger transform rotate-[-6deg] top-1/2 -translate-y-1/2" />
                                                </p>
                                            </li>
                                            <li>
                                                <p className="bg-danger text-white px-2 text-xs sm:text-[13px] font-semibold flex items-center gap-1 rounded-md py-0.5">
                                                    <span className="font-medium text-[11px] sm:text-xs">Save</span>
                                                    <span className="text-xs font-medium">৳</span>
                                                    <span>{saveAmount}</span>
                                                </p>
                                            </li>
                                        </>
                                    )}
                                </ul>
                            </div>

                            {/* Stock Indicator */}
                            <div className="my-3 space-y-2">
                                <p className="text-sm">
                                    <span className="text-gray">Stock : </span>
                                    <span className={`font-semibold ${selectedVariant?.inStock ?? product.inStock ? 'text-success' : 'text-danger'}`}>
                                        {selectedVariant?.inStock ?? product.inStock
                                            ? `In Stock (${selectedVariant?.stockQuantity ?? product.stockQuantity} available)`
                                            : 'Currently Out of Stock'}
                                    </span>
                                </p>
                            </div>

                            {/* Variant Pickers (Size, Color, etc.) */}
                            {axes.map((axis) => {
                                const isSize = axis.name.toLowerCase() === 'size';
                                const isColor = axis.name.toLowerCase() === 'color' || axis.name.toLowerCase() === 'colour';

                                return (
                                    <div key={axis.name} style={{ marginTop: '16px' }}>
                                        <h3 className="text-dark font-medium text-sm capitalize" style={{ marginBottom: '10px' }}>
                                            {axis.name} :{' '}
                                            <span className="font-semibold text-primary">
                                                {isColor
                                                    ? (selectedColors.length > 0 ? selectedColors.join(', ') : 'None')
                                                    : selection[axis.name]}
                                            </span>
                                        </h3>
                                        <div className="flex flex-wrap gap-2.5">
                                            {axis.values.map((option) => {
                                                const isSelected = isColor
                                                    ? selectedColors.some((c) => c.toLowerCase() === String(option.label).toLowerCase())
                                                    : String(selection[axis.name] ?? '').toLowerCase() === String(option.label).toLowerCase();

                                                const available = variants.some((variant) => {
                                                    const vVal = getVariantAttributeValue(variant, axis.name);
                                                    if (vVal === null || vVal.toLowerCase() !== String(option.label).toLowerCase()) return false;
                                                    if (isSelected || isColor) return variant.inStock || variant.purchasable;

                                                    return Object.entries(selection).every(([name, chosen]) => {
                                                        if (name.toLowerCase() === axis.name.toLowerCase()) return true;
                                                        const otherVal = getVariantAttributeValue(variant, name);
                                                        return otherVal !== null && otherVal.toLowerCase() === String(chosen).toLowerCase();
                                                    });
                                                });

                                                if (isSize) {
                                                    return (
                                                        <button
                                                            key={String(option.label)}
                                                            type="button"
                                                            disabled={!available}
                                                            onClick={() => handleSelect(axis.name, option.label)}
                                                            aria-label={`select-size-${option.label}`}
                                                            style={{
                                                                height: '36px',
                                                                minWidth: '48px',
                                                                padding: '0 14px',
                                                                borderRadius: '8px',
                                                                fontSize: '13px',
                                                                fontWeight: 600,
                                                                textTransform: 'uppercase',
                                                                border: isSelected
                                                                    ? '1px solid var(--color-primary, #045e40)'
                                                                    : available
                                                                        ? '1px solid #cbd5e1'
                                                                        : '1px solid #e2e8f0',
                                                                backgroundColor: isSelected
                                                                    ? 'var(--color-primary, #045e40)'
                                                                    : available
                                                                        ? '#ffffff'
                                                                        : '#f8fafc',
                                                                color: isSelected
                                                                    ? '#ffffff'
                                                                    : available
                                                                        ? '#334155'
                                                                        : '#94a3b8',
                                                                boxShadow: isSelected
                                                                    ? '0 2px 6px -1px color-mix(in srgb, var(--color-primary, #045e40) 35%, transparent)'
                                                                    : 'none',
                                                                textDecoration: !available ? 'line-through' : 'none',
                                                                cursor: available ? 'pointer' : 'not-allowed',
                                                                transition: 'all 0.15s ease',
                                                            }}
                                                        >
                                                            {option.label}
                                                        </button>
                                                    );
                                                }

                                                if (isColor) {
                                                    const matchingVariant = variants.find((v) => {
                                                        const vVal = getVariantAttributeValue(v, axis.name);
                                                        return vVal !== null && vVal.toLowerCase() === String(option.label).toLowerCase();
                                                    });
                                                    const optionIdx = axis.values.findIndex(
                                                        (v) => String(v.label).toLowerCase() === String(option.label).toLowerCase()
                                                    );
                                                    const colorImg =
                                                        matchingVariant?.image ||
                                                        (gallery.length > 1 && optionIdx >= 0 && optionIdx < gallery.length
                                                            ? gallery[optionIdx]
                                                            : product.image);
                                                    const isClickable = axis.values.length > 1 && available;

                                                    if (colorImg) {
                                                        const handleColorClick = () => {
                                                            if (!available) return;
                                                            handleToggleColor(axis.name, String(option.label));
                                                            const galleryIdx = gallery.findIndex((g) => g === colorImg);
                                                            if (galleryIdx >= 0) {
                                                                setActiveImage(galleryIdx);
                                                            } else if (optionIdx >= 0 && optionIdx < gallery.length) {
                                                                setActiveImage(optionIdx);
                                                            }
                                                        };

                                                        return (
                                                            <button
                                                                key={String(option.label)}
                                                                type="button"
                                                                disabled={!available}
                                                                onClick={handleColorClick}
                                                                aria-label={`select-color-${option.label}`}
                                                                title={String(option.label)}
                                                                style={{
                                                                    position: 'relative',
                                                                    width: '72px',
                                                                    height: '72px',
                                                                    borderRadius: '10px',
                                                                    overflow: 'hidden',
                                                                    backgroundColor: '#ffffff',
                                                                    border: isSelected
                                                                        ? '2px solid var(--color-primary, #045e40)'
                                                                        : '1px solid #cbd5e1',
                                                                    boxShadow: isSelected
                                                                        ? '0 0 0 3px color-mix(in srgb, var(--color-primary, #045e40) 20%, transparent)'
                                                                        : 'none',
                                                                    opacity: !available ? 0.4 : isSelected ? 1 : 0.72,
                                                                    cursor: available ? 'pointer' : 'not-allowed',
                                                                    transition: 'all 0.15s ease',
                                                                    padding: 0,
                                                                }}
                                                            >
                                                                <img
                                                                    src={colorImg}
                                                                    alt={String(option.label)}
                                                                    className="h-full w-full object-cover"
                                                                    onError={(e) => { (e.target as HTMLImageElement).src = PLACEHOLDER_IMAGE; }}
                                                                />
                                                                {isSelected && (
                                                                    <span
                                                                        aria-hidden="true"
                                                                        style={{
                                                                            position: 'absolute',
                                                                            top: '4px',
                                                                            right: '4px',
                                                                            width: '18px',
                                                                            height: '18px',
                                                                            borderRadius: '9999px',
                                                                            backgroundColor: 'var(--color-primary, #045e40)',
                                                                            color: '#ffffff',
                                                                            display: 'flex',
                                                                            alignItems: 'center',
                                                                            justifyContent: 'center',
                                                                            boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
                                                                        }}
                                                                    >
                                                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                                                            <path d="M5 13l4 4L19 7" />
                                                                        </svg>
                                                                    </span>
                                                                )}
                                                            </button>
                                                        );
                                                    }
                                                }

                                                if (isColor && option.hex) {
                                                    const isLightColor = option.hex.toUpperCase() === '#FFFFFF' || option.hex.toUpperCase() === '#FFF' || option.hex.toUpperCase() === '#F5F5DC';
                                                    return (
                                                        <button
                                                            key={String(option.label)}
                                                            type="button"
                                                            disabled={!available}
                                                            onClick={() => handleToggleColor(axis.name, String(option.label))}
                                                            aria-label={`select-color-${option.label}`}
                                                            className={`relative w-9 h-9 rounded-full transition-all flex items-center justify-center cursor-pointer shadow-xs ${
                                                                isSelected
                                                                    ? 'border-2 border-primary ring-2 ring-primary ring-offset-2 scale-105'
                                                                    : 'border-2 border-slate-300 hover:border-slate-400'
                                                            } ${!available ? 'opacity-40 cursor-not-allowed' : ''}`}
                                                            style={{ backgroundColor: option.hex }}
                                                            title={String(option.label)}
                                                        >
                                                            {isSelected && (
                                                                <svg
                                                                    className={`w-4 h-4 ${isLightColor ? 'text-slate-900' : 'text-white'}`}
                                                                    fill="none"
                                                                    viewBox="0 0 24 24"
                                                                    stroke="currentColor"
                                                                    strokeWidth="3"
                                                                >
                                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                                                </svg>
                                                            )}
                                                        </button>
                                                    );
                                                }

                                                return (
                                                    <button
                                                        key={String(option.label)}
                                                        type="button"
                                                        disabled={!available}
                                                        onClick={() => handleSelect(axis.name, option.label)}
                                                        className={`rounded-md border px-3.5 py-1.5 text-sm font-medium transition-all cursor-pointer ${
                                                            isSelected
                                                                ? 'border-primary bg-primary text-white shadow-xs'
                                                                : available
                                                                    ? 'border-slate-300 text-dark hover:border-primary hover:text-primary'
                                                                    : 'border-light-ash text-light-ash cursor-not-allowed line-through'
                                                        }`}
                                                    >
                                                        {option.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })}

                            {/* Single product thumbnail when product has no color variants */}
                            {!axes.some((a) => a.name.toLowerCase() === 'color' || a.name.toLowerCase() === 'colour') && (product.image || gallery[0]) && (
                                <div className="mt-4">
                                    <div
                                        style={{
                                            width: '60px',
                                            height: '60px',
                                            borderBottom: '2px solid var(--color-primary, #1F5DA0)',
                                            cursor: 'default',
                                        }}
                                        className="overflow-hidden rounded-md border border-light-white bg-white shadow-sm"
                                    >
                                        <img
                                            src={product.image || gallery[0]}
                                            alt={product.name}
                                            className="h-full w-full object-cover"
                                            onError={(e) => { (e.target as HTMLImageElement).src = PLACEHOLDER_IMAGE; }}
                                        />
                                    </div>
                                </div>
                            )}

                            {/* Social Share Section */}
                            <div className="mt-4">
                                <p className="text-primary font-semibold text-sm">Share On Social Media</p>
                                <ul className="mt-1 flex gap-3.5">
                                    <li>
                                        <a
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            aria-label="Share on Facebook"
                                            href={shareLinks.facebook}
                                            className="hover:opacity-80 transition-opacity"
                                        >
                                            <FacebookIconMD />
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            aria-label="Share on WhatsApp"
                                            href={shareLinks.whatsapp}
                                            className="hover:opacity-80 transition-opacity"
                                        >
                                            <WhatsappIconMD />
                                        </a>
                                    </li>
                                    <li>
                                        <a
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            aria-label="Share on Telegram"
                                            href={shareLinks.telegram}
                                            className="hover:opacity-80 transition-opacity"
                                        >
                                            <TelegramIconMD />
                                        </a>
                                    </li>
                                </ul>
                            </div>

                            {/* Bottom-aligned Quantity & Action Buttons */}
                            <div style={{ marginTop: 'auto', paddingTop: '12px' }}>
                                {/* Quantity Stepper */}
                                <div className="flex items-center gap-3 text-base">
                                    <h3 className="font-medium text-dark">Quantity :</h3>
                                    <div
                                        style={{ height: '40px', width: '130px' }}
                                        className="border-primary text-primary flex h-10 w-32 items-center justify-around rounded border-2"
                                    >
                                        <button
                                            type="button"
                                            aria-label="decrease quantity"
                                            disabled={cartLine ? false : quantity <= 1}
                                            onClick={() => handleQuantityChange('decrease')}
                                            className="disabled:text-light-ash p-2 font-semibold hover:opacity-80 transition-opacity cursor-pointer disabled:cursor-not-allowed"
                                        >
                                            <svg width="11" height="4" viewBox="0 0 11 4" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                                                <path d="M10.958 0.456468V3.99647H0.367982V0.456468H10.958Z" />
                                            </svg>
                                        </button>
                                        <p className="text-base font-semibold text-dark select-none">{displayQuantity}</p>
                                        <button
                                            type="button"
                                            aria-label="increase quantity"
                                            disabled={
                                                cartLine
                                                    ? cartLine.quantity >= (selectedVariant?.stockQuantity || cartLine.maxQuantity || Infinity)
                                                    : quantity >= (selectedVariant?.stockQuantity || Infinity)
                                            }
                                            onClick={() => handleQuantityChange('increase')}
                                            className="disabled:text-light-ash p-2 font-semibold hover:opacity-80 transition-opacity cursor-pointer disabled:cursor-not-allowed"
                                        >
                                            <svg width="13" height="13" viewBox="0 0 13 13" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                                                <path d="M8.00675 0.256467V12.6645H5.29475V0.256467H8.00675ZM12.5907 5.20047V7.69647H0.686747V5.20047H12.5907Z" />
                                            </svg>
                                        </button>
                                    </div>

                                    <button
                                        type="button"
                                        aria-label={inWishlist ? 'Remove from wishlist' : 'Add to wishlist'}
                                        aria-pressed={inWishlist}
                                        onClick={handleWishlist}
                                        style={{ width: '40px', height: '40px', minWidth: '40px', minHeight: '40px' }}
                                        className={`border-primary text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded border-2 transition-all cursor-pointer ${
                                            inWishlist ? 'bg-red-50' : 'hover:bg-primary/5'
                                        }`}
                                        title={inWishlist ? 'In your wishlist (click to remove)' : 'Add to wishlist'}
                                    >
                                        <WishListIconLG
                                            className="h-6 w-6 transition-transform hover:scale-110"
                                            style={{ width: '24px', height: '24px' }}
                                            fill={inWishlist ? 'currentColor' : 'none'}
                                            stroke="currentColor"
                                        />
                                    </button>
                                </div>

                                {/* Action Buttons */}
                                <div className="grid grid-cols-2 gap-4 pt-4 pb-1 text-base font-bold sm:text-lg lg:border-b mt-2" style={{ borderColor: '#e5e7eb' }}>
                                    <button
                                        type="button"
                                        className="bg-dark-ash hover:bg-gray disabled:bg-dark-ash/40 rounded-md p-2.5 text-white transition-colors uppercase tracking-wider text-sm font-semibold"
                                        aria-label="Add to Cart"
                                        onClick={() => handleAddToCart(false)}
                                        disabled={selectedVariantsToAdd.length === 0 || isAdding}
                                    >
                                        {isAdding ? 'ADDING...' : 'ADD TO CART'}
                                    </button>
                                    <button
                                        type="button"
                                        className="bg-primary hover:bg-dark-primary disabled:bg-primary/40 rounded-md p-2.5 text-white uppercase transition-colors tracking-wider text-sm font-semibold"
                                        aria-label="Buy Now"
                                        onClick={() => handleAddToCart(true)}
                                        disabled={selectedVariantsToAdd.length === 0 || isAdding}
                                    >
                                        {isAdding ? 'PROCESSING...' : 'BUY NOW'}
                                    </button>
                                </div>

                                {cartQuantity > 0 && (
                                    <p className="mt-2 text-sm text-gray">
                                        <span className="font-semibold text-primary">{cartQuantity}</span> already in your{' '}
                                        <Link href="/cart" className="text-primary font-medium hover:underline">cart</Link>.
                                    </p>
                                )}
                            </div>
                        </div>

                        {/* Gallery Thumbnails Row (below main image on md+, between image and details on mobile) */}
                        {gallery.length > 1 && (
                            <div className="pdp-gallery-thumbs col-span-full md:col-span-6 lg:col-span-5">
                                <div className="flex flex-wrap gap-2.5">
                                    {gallery.map((image, index) => (
                                        <button
                                            key={image + index}
                                            type="button"
                                            aria-label={`Show image ${index + 1}`}
                                            aria-current={index === activeImage}
                                            onClick={() => setActiveImage(index)}
                                            className={`overflow-hidden rounded-md border border-light-white transition-all bg-white cursor-pointer ${
                                                index === activeImage ? 'shadow-sm opacity-100' : 'opacity-70 hover:opacity-100'
                                            }`}
                                            style={{
                                                width: '96px',
                                                height: '96px',
                                                borderBottom: index === activeImage ? '2px solid var(--color-primary, #1F5DA0)' : undefined,
                                            }}
                                        >
                                            <img
                                                src={image}
                                                alt=""
                                                width="96"
                                                height="96"
                                                className="h-full w-full object-cover"
                                                onError={(e) => { (e.target as HTMLImageElement).src = PLACEHOLDER_IMAGE; }}
                                            />
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Product Information Tabs */}
                    <section aria-labelledby="product-info-section">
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

                {/* Right Sidebar - Most Recently Viewed or You May Also Like (Col 5 on 2xl) */}
                {sidebarProduct && (
                    <div className="col-span-full grid grid-cols-1 md:grid-cols-2 gap-6 2xl:col-span-1">
                        <section
                            aria-labelledby="sidebar-product-heading"
                            className="text-dark bg-slate-100 3xl:py-5 3xl:px-6 rounded-xl p-4 text-sm font-medium 2xl:col-span-2"
                        >
                            <h2
                                id="sidebar-product-heading"
                                className="text-dark font-semibold text-base mb-4 pb-2"
                                style={{ borderBottom: '1px solid #e5e7eb' }}
                            >
                                {isShowingRecentlyViewed ? 'Recently Viewed' : 'You May Also Like'}
                            </h2>
                            <div className="max-w-xs mx-auto 2xl:max-w-none">
                                {renderProductCard(sidebarProduct)}
                            </div>
                        </section>
                    </div>
                )}

                {/* Related Products Section */}
                <div className="relative col-span-full mt-4">
                    {showQuickView && (
                        <QuickView
                            product={selectedProduct}
                            onClose={handleQuickViewClose}
                        />
                    )}

                    <div className="sm:rounded-default -mx-5 px-5 py-6 sm:mx-0 md:px-7 lg:py-8 2xl:px-11 bg-slate-100 text-dark rounded-xl">
                        <div className="flex items-center justify-between lg:px-6">
                            <div>
                                <h2 className="font-semibold text-xl md:text-2xl xl:text-3xl capitalize">
                                    Related Products
                                </h2>
                            </div>
                            <Link
                                className="text-dark hover:text-primary transition-colors flex items-center md:gap-1 text-sm font-semibold md:text-base xl:text-xl"
                                href={product.category ? getCategoryRelativeUrl(product.category) : '/catalog'}
                            >
                                See More<span className="sr-only">Related Products Collection</span>
                                <RightArrowIconLG />
                            </Link>
                        </div>
                        <div className="py-4 lg:py-6 lg:px-6">
                            {related.length > 0 ? (
                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                                    {related.map((entry: any) => renderProductCard(entry))}
                                </div>
                            ) : (
                                <p className="text-center py-8 text-gray">No related products found.</p>
                            )}
                        </div>
                    </div>
                </div>
            </section>
        </main>
    );
};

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
            <section className="mb-8 grid grid-cols-4 gap-8 xl:gap-12 2xl:grid-cols-5">
                <div className="col-span-4 space-y-10">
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
                </div>
                <div className="col-span-full 2xl:col-span-1 hidden 2xl:block">
                    <div className="h-[580px] rounded-xl bg-slate-100 animate-pulse p-4 space-y-6">
                        {[...Array(5)].map((_, i) => (
                            <div key={i} className="h-16 w-full bg-slate-200 rounded" />
                        ))}
                    </div>
                </div>
            </section>
        </main>
    );
}

export default Product;
