// components/QuickView.tsx
'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { useFloatingCart } from '@/context/CartContext';
import { toProductView, FlattenedProductView } from '@/lib/productView';
import { PLACEHOLDER_IMAGE } from '@/lib/api';
import { getProductUrl } from '@/utils/urlHelper';
import { recordRecentlyViewed } from '@/lib/recentlyViewed';
import CloseButtonIconLG from '@/components/Icons/CloseButtonIconLG';
import ZoomableProductImage from '@/components/Product/ZoomableProductImage';
import FacebookIconMD from '@/components/Icons/FacebookIconMD';
import WhatsappIconMD from '@/components/Icons/WhatsappIconMD';
import TelegramIconMD from '@/components/Icons/TelegramIconMD';

export interface QuickViewProps {
    product: any;
    onClose: () => void;
}

/**
 * A modal preview of a product, opened from a product card.
 */
const QuickView: React.FC<QuickViewProps> = ({ product, onClose }) => {
    const [quantity, setQuantity] = useState<number>(1);
    const [activeImage, setActiveImage] = useState<number>(0);
    const [shareUrl, setShareUrl] = useState<string>('');
    const { addToCart } = useFloatingCart();
    const router = useRouter();

    const view: FlattenedProductView | null = toProductView(product);

    useEffect(() => {
        setShareUrl(view ? getProductUrl(view) : '');
    }, [view]);

    useEffect(() => {
        setQuantity(1);
        setActiveImage(0);
        if (view) {
            recordRecentlyViewed(view);
        }
    }, [product?.id]);

    if (!view) return null;

    const gallery = view.gallery && view.gallery.length > 0 ? view.gallery : [view.image].filter(Boolean);
    const currentImage = gallery[Math.min(activeImage, gallery.length - 1)] || view.image || PLACEHOLDER_IMAGE;

    const buyable = view.purchasable && view.defaultVariantId;

    const handleQuantityChange = (action: 'increase' | 'decrease') => {
        setQuantity((prev) => {
            if (action === 'increase') {
                return Math.min(prev + 1, view.stockQuantity || prev + 1);
            }
            if (action === 'decrease' && prev > 1) return prev - 1;
            return prev;
        });
    };

    const handleAddToCart = async () => {
        if (!buyable) {
            toast.error('This product is currently unavailable.');
            return;
        }

        await addToCart(view.defaultVariantId, quantity, view.name);
        onClose();
    };

    const handleBuyNow = async () => {
        if (!buyable) {
            toast.error('This product is currently unavailable.');
            return;
        }

        await addToCart(view.defaultVariantId, quantity, view.name);
        onClose();
        router.push('/checkout');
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

                                {view.description && (
                                    <p className="text-gray mt-3 text-sm leading-6 line-clamp-5">
                                        {view.description}
                                    </p>
                                )}

                                <div className="mt-4">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            router.push(`/product/${view.id}/${view.slug}`);
                                        }}
                                        className="inline-flex items-center gap-2 rounded-md border border-primary px-4 py-2 text-sm font-semibold text-primary hover:bg-primary hover:text-white transition-colors cursor-pointer"
                                    >
                                        <span>View full details</span>
                                        <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                            <path d="M5 12h14" />
                                            <path d="m12 5 7 7-7 7" />
                                        </svg>
                                    </button>
                                </div>

                                <div style={{ marginTop: 'auto', paddingTop: '16px' }}>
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
                                    </div>

                                    {/* Stretched Action Buttons */}
                                    <div className="grid grid-cols-2 gap-4 pt-4 text-base font-bold sm:text-lg">
                                        <button
                                            type="button"
                                            disabled={!buyable}
                                            onClick={handleAddToCart}
                                            className="bg-dark-ash hover:bg-gray disabled:bg-dark-ash/40 rounded-md p-2.5 text-white transition-colors uppercase tracking-wider text-sm font-semibold cursor-pointer disabled:cursor-not-allowed"
                                        >
                                            ADD TO CART
                                        </button>

                                        <button
                                            type="button"
                                            disabled={!buyable}
                                            onClick={handleBuyNow}
                                            className="bg-primary hover:bg-dark-primary disabled:bg-primary/40 rounded-md p-2.5 text-white uppercase transition-colors tracking-wider text-sm font-semibold cursor-pointer disabled:cursor-not-allowed"
                                        >
                                            BUY NOW
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {gallery.length > 1 && (
                                <div className="pdp-gallery-thumbs col-span-full md:col-span-6 lg:col-span-5">
                                    <div className="flex flex-wrap gap-2 justify-center md:justify-start">
                                        {gallery.map((img, idx) => (
                                            <button
                                                key={idx}
                                                type="button"
                                                aria-label={`View image ${idx + 1}`}
                                                onClick={() => setActiveImage(idx)}
                                                className={`w-16 h-16 rounded border border-light-white overflow-hidden transition-all bg-white cursor-pointer ${
                                                    activeImage === idx ? 'shadow-sm opacity-100' : 'opacity-70 hover:opacity-100'
                                                }`}
                                                style={{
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
                    </div>
                </div>
            </div>
        </div>
    );
};

export default QuickView;
