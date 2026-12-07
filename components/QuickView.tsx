// components/QuickView.tsx
'use client';

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { useFloatingCart } from '@/context/CartContext';
import { toProductView, selectableVariants, variantOptionAxes, VariantView, FlattenedProductView } from '@/lib/productView';
import { cartApi, rememberVariantImage, PLACEHOLDER_IMAGE } from '@/lib/api';
import { getProductUrl } from '@/utils/urlHelper';
import { recordRecentlyViewed } from '@/lib/recentlyViewed';
import { trackViewContent, trackAddToCart } from '@/utils/fbpixel';
import CloseButtonIconLG from '@/components/Icons/CloseButtonIconLG';
import ZoomableProductImage from '@/components/Product/ZoomableProductImage';
import FacebookIconMD from '@/components/Icons/FacebookIconMD';
import WhatsappIconMD from '@/components/Icons/WhatsappIconMD';
import TelegramIconMD from '@/components/Icons/TelegramIconMD';

export interface QuickViewProps {
    product: any;
    onClose: () => void;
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

/**
 * A modal preview of a product, opened from a product card.
 */
const QuickView: React.FC<QuickViewProps> = ({ product, onClose }) => {
    const [quantity, setQuantity] = useState<number>(1);
    const [activeImage, setActiveImage] = useState<number>(0);
    const [selection, setSelection] = useState<Record<string, string | number>>({});
    const [selectedColors, setSelectedColors] = useState<string[]>([]);
    const [isAdding, setIsAdding] = useState<boolean>(false);
    const [shareUrl, setShareUrl] = useState<string>('');
    const { addToCart, fetchCart } = useFloatingCart();
    const router = useRouter();

    const view: FlattenedProductView | null = useMemo(() => toProductView(product), [product]);
    const variants = useMemo(() => selectableVariants(view), [view]);
    const axes = useMemo(() => variantOptionAxes(view), [view]);
    const colorAxis = useMemo(
        () => axes.find((a) => a.name.toLowerCase() === 'color' || a.name.toLowerCase() === 'colour') ?? null,
        [axes]
    );

    const selectedVariant = useMemo<VariantView | null>(() => {
        if (variants.length === 0) return view?.defaultVariant ?? null;
        const chosen = Object.entries(selection);
        const matches = variants.filter((variant) =>
            chosen.every(([axis, value]) => {
                const vVal = getVariantAttributeValue(variant, axis);
                return vVal !== null && vVal.toLowerCase() === String(value).toLowerCase();
            })
        );
        if (matches.length === 0) return view?.defaultVariant ?? variants[0] ?? null;
        return matches[0];
    }, [variants, selection, view?.defaultVariant]);

    useEffect(() => {
        setShareUrl(view ? getProductUrl(view) : '');
    }, [view]);

    useEffect(() => {
        setQuantity(1);
        setActiveImage(0);
        if (view) {
            recordRecentlyViewed(view);
            trackViewContent({
                id: view.id,
                name: view.name,
                price: view.price,
                category: view.category?.name,
            });
            const initial: Record<string, string | number> = {};
            const baseVariant = view.defaultVariant ?? variants[0] ?? null;
            for (const axis of axes) {
                const preferred = getVariantAttributeValue(baseVariant, axis.name);
                initial[axis.name] = preferred ?? axis.values[0]?.label ?? '';
            }
            setSelection(initial);
            const colorKey = Object.keys(initial).find((k) => k.toLowerCase() === 'color' || k.toLowerCase() === 'colour');
            setSelectedColors(colorKey && initial[colorKey] ? [String(initial[colorKey])] : []);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [product?.id]);

    const handleSelect = useCallback((axisName: string, value: string | number) => {
        setSelection((prev) => ({ ...prev, [axisName]: value }));
    }, []);

    const handleToggleColor = useCallback((axisName: string, colorLabel: string) => {
        const lower = colorLabel.toLowerCase();
        setSelectedColors((prev) => {
            const exists = prev.some((c) => c.toLowerCase() === lower);
            return exists ? prev.filter((c) => c.toLowerCase() !== lower) : [...prev, colorLabel];
        });
        handleSelect(axisName, colorLabel);
    }, [handleSelect]);

    const selectedVariantsToAdd = useMemo<VariantView[]>(() => {
        if (variants.length === 0) {
            return view?.defaultVariant ? [view.defaultVariant] : [];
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
    }, [variants, view?.defaultVariant, colorAxis, selectedVariant, selectedColors, selection]);

    if (!view) return null;

    const gallery = view.gallery && view.gallery.length > 0 ? view.gallery : [view.image].filter(Boolean);
    const currentImage = gallery[Math.min(activeImage, gallery.length - 1)] || view.image || PLACEHOLDER_IMAGE;

    const buyable = selectedVariantsToAdd.length > 0;

    const handleQuantityChange = (action: 'increase' | 'decrease') => {
        setQuantity((prev) => {
            if (action === 'increase') {
                return Math.min(prev + 1, selectedVariant?.stockQuantity || view.stockQuantity || prev + 1);
            }
            if (action === 'decrease' && prev > 1) return prev - 1;
            return prev;
        });
    };

    const resolveVariantImage = useCallback((variant: VariantView): string | null => {
        if (variant.image) return variant.image;
        if (colorAxis) {
            const vColor = getVariantAttributeValue(variant, colorAxis.name);
            const colorIdx = colorAxis.values.findIndex(
                (v) => String(v.label).toLowerCase() === String(vColor ?? '').toLowerCase()
            );
            if (colorIdx >= 0 && gallery.length > 1 && colorIdx < gallery.length) {
                return gallery[colorIdx];
            }
        }
        return view.image || gallery[0] || null;
    }, [colorAxis, gallery, view.image]);

    const handleAddToCart = async () => {
        if (selectedVariantsToAdd.length === 0) {
            toast.error(colorAxis && selectedColors.length === 0 ? 'Please select at least one color.' : 'This product is currently unavailable.');
            return;
        }

        setIsAdding(true);
        try {
            if (selectedVariantsToAdd.length === 1) {
                rememberVariantImage(selectedVariantsToAdd[0].id, resolveVariantImage(selectedVariantsToAdd[0]));
                await addToCart(selectedVariantsToAdd[0].id, quantity, view.name);
            } else {
                for (const v of selectedVariantsToAdd) {
                    await cartApi.addItem(v.id, quantity, resolveVariantImage(v));
                }
                await fetchCart();
                trackAddToCart({
                    items: selectedVariantsToAdd.map((v) => ({
                        id: v.id,
                        name: view.name,
                        quantity,
                        price: v.price,
                    })),
                    name: view.name,
                });
                const totalAdded = selectedVariantsToAdd.length * quantity;
                toast.success(`Added ${totalAdded} items of "${view.name}" to cart`);
            }
            onClose();
        } catch (err: any) {
            toast.error(err?.message || 'Failed to add to cart');
        } finally {
            setIsAdding(false);
        }
    };

    const handleBuyNow = async () => {
        if (selectedVariantsToAdd.length === 0) {
            toast.error(colorAxis && selectedColors.length === 0 ? 'Please select at least one color.' : 'This product is currently unavailable.');
            return;
        }

        setIsAdding(true);
        try {
            if (selectedVariantsToAdd.length === 1) {
                rememberVariantImage(selectedVariantsToAdd[0].id, resolveVariantImage(selectedVariantsToAdd[0]));
                await addToCart(selectedVariantsToAdd[0].id, quantity, view.name);
            } else {
                for (const v of selectedVariantsToAdd) {
                    await cartApi.addItem(v.id, quantity, resolveVariantImage(v));
                }
                await fetchCart();
                trackAddToCart({
                    items: selectedVariantsToAdd.map((v) => ({
                        id: v.id,
                        name: view.name,
                        quantity,
                        price: v.price,
                    })),
                    name: view.name,
                });
            }
            onClose();
            router.push('/checkout');
        } catch (err: any) {
            toast.error(err?.message || 'Failed to add to cart');
        } finally {
            setIsAdding(false);
        }
    };

    const getShareUrl = (platform: 'facebook' | 'whatsapp' | 'telegram'): string => {
        if (!shareUrl) return '#';

        const encodedUrl = encodeURIComponent(shareUrl);
        const encodedName = encodeURIComponent(view.name);

        switch (platform) {
            case 'facebook':
                return `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`;
            case 'whatsapp':
                return `https://wa.me/?text=${encodedName}%20${encodedUrl}`;
            case 'telegram':
                return `https://t.me/share/url?url=${encodedUrl}&text=${encodedName}`;
            default:
                return '#';
        }
    };

    return (
        <div className="modal-overlay fixed inset-0 z-[99999] flex items-center justify-center bg-black/70">
            <div className="mx-4 md:mx-10 relative max-w-[1300px] w-full shadow-lg bg-white rounded-xl z-[99999]">
                <div className="flex items-center justify-between rounded-t-xl bg-white px-3 py-2.5 border-b-2 border-light-white">
                    <p className="text-dark text-lg leading-normal font-medium">Quick View</p>
                    <button
                        onClick={onClose}
                        aria-label="modal-close-button"
                        type="button"
                        className="focus:outline-none hover:scale-110 transition-transform"
                    >
                        <CloseButtonIconLG />
                    </button>
                </div>
                <div className="px-3 py-3 xl:py-5 bg-white rounded-b-xl">
                    <div className="lg:max-h-[80vh] 3xl:max-h-full overflow-y-auto 2xl:max-w-[1300px]">
                        <div
                            className="text-dark border-light-ash relative grid grid-cols-12 gap-5 border-b pb-4 lg:gap-8 lg:border-none lg:pb-0 xl:gap-12"
                            style={{ rowGap: '12px' }}
                        >
                            <div className="pdp-gallery-main col-span-full py-5 md:col-span-6 md:py-0 lg:col-span-5">
                                <ZoomableProductImage
                                    src={currentImage}
                                    alt={view.name}
                                    gallery={gallery}
                                    activeIndex={Math.min(activeImage, gallery.length - 1)}
                                    onSelectIndex={setActiveImage}
                                    containerClassName="border-light-white mx-auto rounded-md border md:mx-0 bg-white"
                                    imgClassName="w-full aspect-square object-cover rounded-md"
                                />
                                {gallery.length > 1 && (
                                    <div className="pdp-gallery-thumbs" style={{ marginTop: '12px' }}>
                                        <div className="flex flex-wrap gap-2.5 justify-center md:justify-start">
                                            {gallery.map((img, idx) => (
                                                <button
                                                    key={idx}
                                                    type="button"
                                                    aria-label={`View image ${idx + 1}`}
                                                    onClick={() => setActiveImage(idx)}
                                                    className={`rounded-md border border-light-white overflow-hidden transition-all bg-white cursor-pointer ${
                                                        activeImage === idx ? 'shadow-sm opacity-100' : 'opacity-70 hover:opacity-100'
                                                    }`}
                                                    style={{
                                                        width: '96px',
                                                        height: '96px',
                                                        borderBottom: activeImage === idx ? '2px solid var(--color-primary, #1F5DA0)' : undefined,
                                                    }}
                                                >
                                                    <img
                                                        src={img}
                                                        alt=""
                                                        className="w-full h-full object-cover"
                                                        onError={(e: React.SyntheticEvent<HTMLImageElement, Event>) => { e.currentTarget.src = PLACEHOLDER_IMAGE; }}
                                                    />
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div
                                className="pdp-details-col relative col-span-full md:col-span-6 lg:col-span-7"
                                style={{ display: 'flex', flexDirection: 'column' }}
                            >
                                <div>
                                    <h1 className="text-dark text-lg leading-[21px] font-medium md:text-xl md:leading-6 xl:text-[26px] xl:leading-[30px]">
                                        {view.name}
                                    </h1>
                                    {view.category && (
                                        <h2 className="text-primary animate-text-blink mt-2 font-semibold uppercase md:text-base">
                                            {view.category.name}
                                        </h2>
                                    )}
                                </div>

                                <div className="mt-1">
                                    <ul className="flex gap-4 flex-wrap">
                                        <p className="text-primary font-semibold mb-2">Share this product:</p>
                                        <li>
                                            <a
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                aria-label="Share on Facebook"
                                                href={getShareUrl('facebook')}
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
                                                href={getShareUrl('whatsapp')}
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
                                                href={getShareUrl('telegram')}
                                                className="hover:opacity-80 transition-opacity"
                                            >
                                                <TelegramIconMD />
                                            </a>
                                        </li>
                                    </ul>
                                </div>

                                <ul className="text-gray flex items-center gap-2 lg:gap-3 mt-4 flex-wrap">
                                    <li>
                                        <p className="text-base">
                                            <span>SKU : </span>
                                            <span className="font-semibold text-primary">{view.productCode ?? '—'}</span>
                                        </p>
                                    </li>
                                    <li>
                                        <p className="text-base">
                                            <span>Category : </span>
                                            <span className="font-semibold text-primary">{view.category?.name ?? 'Uncategorised'}</span>
                                        </p>
                                    </li>
                                </ul>

                                <div className="mt-4">
                                    <ul className="flex items-center gap-2.5">
                                        <li className="flex items-center font-semibold text-dark text-xl xl:text-[26px]">
                                            <span className="mr-1 text-lg">৳</span>
                                            {view.price}
                                        </li>
                                        {view.onSale && view.compareAtPrice !== null && (
                                            <li className="relative font-semibold text-light-ash line-through">
                                                ৳ {view.compareAtPrice}
                                            </li>
                                        )}
                                    </ul>
                                </div>

                                <p className={`mt-3 font-medium ${view.inStock ? 'text-success' : 'text-danger'}`}>
                                    {view.inStock
                                        ? `In stock (${view.stockQuantity} available)`
                                        : 'Currently out of stock'}
                                </p>

                                {/* Compact Color (multi) & Size (single) Pickers */}
                                {axes.map((axis) => {
                                    const isSize = axis.name.toLowerCase() === 'size';
                                    const isColor = axis.name.toLowerCase() === 'color' || axis.name.toLowerCase() === 'colour';

                                    return (
                                        <div key={axis.name} style={{ marginTop: '14px' }}>
                                            <h3 className="text-dark font-medium text-sm capitalize" style={{ marginBottom: '8px' }}>
                                                {axis.name} :{' '}
                                                <span className="font-semibold text-primary">
                                                    {isColor
                                                        ? (selectedColors.length > 0 ? selectedColors.join(', ') : 'None')
                                                        : selection[axis.name]}
                                                </span>
                                            </h3>
                                            <div className="flex flex-wrap gap-2">
                                                {axis.values.map((option, optionIdx) => {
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
                                                        const colorImg =
                                                            matchingVariant?.image ||
                                                            (gallery.length > 1 && optionIdx < gallery.length ? gallery[optionIdx] : view.image);

                                                        if (colorImg) {
                                                            return (
                                                                <button
                                                                    key={String(option.label)}
                                                                    type="button"
                                                                    disabled={!available}
                                                                    onClick={() => {
                                                                        if (!available) return;
                                                                        handleToggleColor(axis.name, String(option.label));
                                                                        const gIdx = gallery.findIndex((g) => g === colorImg);
                                                                        if (gIdx >= 0) setActiveImage(gIdx);
                                                                        else if (optionIdx < gallery.length) setActiveImage(optionIdx);
                                                                    }}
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

                                                    return (
                                                        <button
                                                            key={String(option.label)}
                                                            type="button"
                                                            disabled={!available}
                                                            onClick={() => (isColor ? handleToggleColor(axis.name, String(option.label)) : handleSelect(axis.name, option.label))}
                                                            className={`rounded-md border px-3 py-1 text-xs font-medium transition-all cursor-pointer ${
                                                                isSelected
                                                                    ? 'border-primary bg-primary text-white'
                                                                    : available
                                                                        ? 'border-slate-300 text-dark hover:border-primary'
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

                                <div style={{ marginTop: '18px' }}>
                                    {/* Quantity Stepper + View full details */}
                                    <div className="flex flex-wrap items-center gap-3 text-base">
                                        <h3 className="font-medium text-dark">Quantity :</h3>
                                        <div
                                            style={{ height: '40px', width: '130px' }}
                                            className="border-primary text-primary flex h-10 w-32 items-center justify-around rounded border-2"
                                        >
                                            <button
                                                type="button"
                                                aria-label="decrease quantity"
                                                className="disabled:text-light-ash p-2 font-semibold hover:opacity-80 transition-opacity cursor-pointer disabled:cursor-not-allowed"
                                                disabled={quantity <= 1}
                                                onClick={() => handleQuantityChange('decrease')}
                                            >
                                                <svg width="11" height="4" viewBox="0 0 11 4" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                                                    <path d="M10.958 0.456468V3.99647H0.367982V0.456468H10.958Z" />
                                                </svg>
                                            </button>
                                            <p className="text-base font-semibold text-dark select-none">{quantity}</p>
                                            <button
                                                type="button"
                                                aria-label="increase quantity"
                                                className="disabled:text-light-ash p-2 font-semibold hover:opacity-80 transition-opacity cursor-pointer disabled:cursor-not-allowed"
                                                onClick={() => handleQuantityChange('increase')}
                                            >
                                                <svg width="13" height="13" viewBox="0 0 13 13" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                                                    <path d="M8.00675 0.256467V12.6645H5.29475V0.256467H8.00675ZM12.5907 5.20047V7.69647H0.686747V5.20047H12.5907Z" />
                                                </svg>
                                            </button>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                onClose();
                                                router.push(`/product/${view.id}/${view.slug}`);
                                            }}
                                            style={{ height: '40px' }}
                                            className="inline-flex items-center gap-2 rounded-md border border-primary px-4 text-sm font-semibold text-primary hover:bg-primary hover:text-white transition-colors cursor-pointer"
                                        >
                                            <span>View full details</span>
                                            <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                <path d="M5 12h14" />
                                                <path d="m12 5 7 7-7 7" />
                                            </svg>
                                        </button>
                                    </div>

                                    {/* Stretched Action Buttons */}
                                    <div className="grid grid-cols-2 gap-4 pt-4 text-base font-bold sm:text-lg">
                                        <button
                                            type="button"
                                            disabled={!buyable || isAdding}
                                            onClick={handleAddToCart}
                                            className="bg-dark-ash hover:bg-gray disabled:bg-dark-ash/40 rounded-md p-2.5 text-white transition-colors uppercase tracking-wider text-sm font-semibold cursor-pointer disabled:cursor-not-allowed"
                                        >
                                            {isAdding ? 'ADDING...' : 'ADD TO CART'}
                                        </button>

                                        <button
                                            type="button"
                                            disabled={!buyable || isAdding}
                                            onClick={handleBuyNow}
                                            className="bg-primary hover:bg-dark-primary disabled:bg-primary/40 rounded-md p-2.5 text-white uppercase transition-colors tracking-wider text-sm font-semibold cursor-pointer disabled:cursor-not-allowed"
                                        >
                                            {isAdding ? 'WAIT...' : 'BUY NOW'}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default QuickView;
