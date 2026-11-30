// components/Product/ZoomableProductImage.tsx
'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { PLACEHOLDER_IMAGE } from '@/lib/api';

export interface ZoomableProductImageProps {
    src: string;
    alt: string;
    gallery?: string[];
    activeIndex?: number;
    onSelectIndex?: (index: number) => void;
    width?: number | string;
    height?: number | string;
    containerClassName?: string;
    imgClassName?: string;
    zoomScale?: number;
}

interface FlyoutLayout {
    top: number;
    left: number;
    width: number;
    height: number;
    containerWidth: number;
    containerHeight: number;
    lensWidth: number;
    lensHeight: number;
}

/**
 * Industry-standard e-commerce product image zoom:
 * - Desktop hover: translucent lens over the main image + portal-rendered side flyout panel
 *   matching the exact image size and border, with 1:1 lens-to-flyout mapping.
 * - Click / tap: fullscreen portal lightbox with wheel/button zoom (1x–4x), drag-to-pan,
 *   pinch-to-zoom, keyboard navigation, and a bottom thumbnail strip.
 */
export default function ZoomableProductImage({
    src,
    alt,
    gallery,
    activeIndex = 0,
    onSelectIndex,
    width = 540,
    height = 540,
    containerClassName = '',
    imgClassName = '',
    zoomScale = 2.5,
}: ZoomableProductImageProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [isMounted, setIsMounted] = useState(false);

    // Desktop hover-lens + flyout state
    const [isHovering, setIsHovering] = useState(false);
    const [lensPos, setLensPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [percentPos, setPercentPos] = useState<{ x: number; y: number }>({ x: 50, y: 50 });
    const [flyout, setFlyout] = useState<FlyoutLayout | null>(null);

    // Fullscreen lightbox state
    const [isLightboxOpen, setIsLightboxOpen] = useState(false);
    const [lightboxIndex, setLightboxIndex] = useState(activeIndex);
    const [lbScale, setLbScale] = useState(1);
    const [lbPan, setLbPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean }>({
        x: 0,
        y: 0,
        panX: 0,
        panY: 0,
        moved: false,
    });
    const pinchRef = useRef<{ initialDist: number; initialScale: number } | null>(null);
    const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

    const images = gallery && gallery.length > 0 ? gallery : [src];
    const safeLightboxIndex = Math.min(Math.max(lightboxIndex, 0), images.length - 1);
    const lightboxSrc = images[safeLightboxIndex] || src || PLACEHOLDER_IMAGE;

    useEffect(() => {
        setIsMounted(true);
    }, []);

    useEffect(() => {
        if (!isLightboxOpen) {
            setLightboxIndex(activeIndex);
        }
    }, [activeIndex, isLightboxOpen]);

    const updateHoverGeometry = useCallback(
        (clientX: number, clientY: number) => {
            const el = containerRef.current;
            if (!el) return;

            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) return;

            const availableRight = window.innerWidth - rect.right - 24;
            const flyoutWidth = Math.round(rect.width);
            const flyoutHeight = Math.round(rect.height);
            const canShowFlyout = availableRight >= flyoutWidth;

            const lensW = rect.width / zoomScale;
            const lensH = rect.height / zoomScale;

            const relX = clientX - rect.left;
            const relY = clientY - rect.top;

            const clampedLensX = Math.min(Math.max(relX - lensW / 2, 0), Math.max(0, rect.width - lensW));
            const clampedLensY = Math.min(Math.max(relY - lensH / 2, 0), Math.max(0, rect.height - lensH));

            const pctX = Math.min(100, Math.max(0, (relX / rect.width) * 100));
            const pctY = Math.min(100, Math.max(0, (relY / rect.height) * 100));

            setLensPos({ x: clampedLensX, y: clampedLensY });
            setPercentPos({ x: pctX, y: pctY });

            if (canShowFlyout) {
                setFlyout({
                    top: rect.top,
                    left: rect.right + 16,
                    width: flyoutWidth,
                    height: flyoutHeight,
                    containerWidth: rect.width,
                    containerHeight: rect.height,
                    lensWidth: lensW,
                    lensHeight: lensH,
                });
            } else {
                setFlyout(null);
            }
        },
        [zoomScale]
    );

    useEffect(() => {
        if (!isHovering) return;

        // Hide the fixed flyout on page scroll so it never drifts relative to the image.
        const handleScroll = () => setIsHovering(false);
        window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
        return () => window.removeEventListener('scroll', handleScroll, true);
    }, [isHovering]);

    const handlePointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType !== 'mouse') return;
        updateHoverGeometry(e.clientX, e.clientY);
        setIsHovering(true);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType !== 'mouse' || !isHovering) return;
        updateHoverGeometry(e.clientX, e.clientY);
    };

    const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType !== 'mouse') return;
        setIsHovering(false);
    };

    const resetLightboxTransform = useCallback(() => {
        setLbScale(1);
        setLbPan({ x: 0, y: 0 });
    }, []);

    const openLightbox = () => {
        setIsHovering(false);
        setLightboxIndex(activeIndex);
        resetLightboxTransform();
        setIsLightboxOpen(true);
    };

    const closeLightbox = useCallback(() => {
        setIsLightboxOpen(false);
        resetLightboxTransform();
    }, [resetLightboxTransform]);

    const selectLightboxIndex = useCallback(
        (nextIndex: number) => {
            setLightboxIndex(nextIndex);
            resetLightboxTransform();
            onSelectIndex?.(nextIndex);
        },
        [onSelectIndex, resetLightboxTransform]
    );

    const navigateLightbox = useCallback(
        (delta: number) => {
            if (images.length <= 1) return;
            const next = (safeLightboxIndex + delta + images.length) % images.length;
            selectLightboxIndex(next);
        },
        [images.length, safeLightboxIndex, selectLightboxIndex]
    );

    useEffect(() => {
        if (!isLightboxOpen) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                closeLightbox();
            } else if (e.key === 'ArrowLeft') {
                navigateLightbox(-1);
            } else if (e.key === 'ArrowRight') {
                navigateLightbox(1);
            } else if (e.key === '+' || e.key === '=') {
                setLbScale((s) => Math.min(4, Number((s + 0.5).toFixed(2))));
            } else if (e.key === '-') {
                setLbScale((s) => {
                    const next = Math.max(1, Number((s - 0.5).toFixed(2)));
                    if (next === 1) setLbPan({ x: 0, y: 0 });
                    return next;
                });
            }
        };

        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [isLightboxOpen, closeLightbox, navigateLightbox]);

    const handleLightboxWheel = (e: React.WheelEvent<HTMLDivElement>) => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.35 : -0.35;
        setLbScale((prev) => {
            const next = Math.min(4, Math.max(1, Number((prev + delta).toFixed(2))));
            if (next === 1) setLbPan({ x: 0, y: 0 });
            return next;
        });
    };

    const handleLightboxPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointersRef.current.size === 2) {
            const pts = Array.from(activePointersRef.current.values());
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            pinchRef.current = { initialDist: dist, initialScale: lbScale };
            setIsDragging(false);
            return;
        }

        dragStartRef.current = {
            x: e.clientX,
            y: e.clientY,
            panX: lbPan.x,
            panY: lbPan.y,
            moved: false,
        };
        if (lbScale > 1) {
            setIsDragging(true);
        }
    };

    const handleLightboxPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!activePointersRef.current.has(e.pointerId)) return;
        activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointersRef.current.size === 2 && pinchRef.current) {
            const pts = Array.from(activePointersRef.current.values());
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            const nextScale = Math.min(
                4,
                Math.max(1, Number(((dist / pinchRef.current.initialDist) * pinchRef.current.initialScale).toFixed(2)))
            );
            setLbScale(nextScale);
            if (nextScale === 1) setLbPan({ x: 0, y: 0 });
            return;
        }

        if (lbScale > 1 && isDragging) {
            const dx = e.clientX - dragStartRef.current.x;
            const dy = e.clientY - dragStartRef.current.y;
            if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
                dragStartRef.current.moved = true;
            }
            setLbPan({
                x: dragStartRef.current.panX + dx,
                y: dragStartRef.current.panY + dy,
            });
        }
    };

    const handleLightboxPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        activePointersRef.current.delete(e.pointerId);
        if (activePointersRef.current.size < 2) {
            pinchRef.current = null;
        }
        setIsDragging(false);
    };

    const handleLightboxImageClick = (e: React.MouseEvent<HTMLDivElement>) => {
        e.stopPropagation();
        if (dragStartRef.current.moved) {
            dragStartRef.current.moved = false;
            return;
        }
        if (lbScale > 1) {
            resetLightboxTransform();
        } else {
            setLbScale(2.25);
        }
    };

    const handleImageError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
        e.currentTarget.src = PLACEHOLDER_IMAGE;
    };

    const useInnerFallbackZoom = isHovering && !flyout;

    return (
        <>
            <div
                ref={containerRef}
                role="button"
                tabIndex={0}
                aria-label={`Zoom ${alt}`}
                onClick={openLightbox}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openLightbox();
                    }
                }}
                onPointerEnter={handlePointerEnter}
                onPointerMove={handlePointerMove}
                onPointerLeave={handlePointerLeave}
                style={{ cursor: 'crosshair', userSelect: 'none' }}
                className={`relative overflow-hidden ${containerClassName}`}
            >
                <img
                    src={src || PLACEHOLDER_IMAGE}
                    alt={alt}
                    width={width}
                    height={height}
                    decoding="async"
                    onError={handleImageError}
                    style={
                        useInnerFallbackZoom
                            ? {
                                  transformOrigin: `${percentPos.x}% ${percentPos.y}%`,
                                  transform: `scale(${zoomScale})`,
                                  transition: 'transform 150ms ease-out',
                              }
                            : { transition: 'transform 150ms ease-out' }
                    }
                    className={imgClassName}
                />

                {/* Desktop hover lens when side flyout is active */}
                {isHovering && flyout && (
                    <div
                        aria-hidden="true"
                        style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            width: `${flyout.lensWidth}px`,
                            height: `${flyout.lensHeight}px`,
                            transform: `translate3d(${lensPos.x}px, ${lensPos.y}px, 0)`,
                            border: '1px solid rgba(31, 93, 160, 0.35)',
                            borderRadius: '6px',
                            boxSizing: 'border-box',
                            backgroundColor: 'rgba(255, 255, 255, 0.25)',
                            pointerEvents: 'none',
                        }}
                    />
                )}
            </div>

            {/* Desktop Side Zoom Flyout Panel rendered via portal */}
            {isMounted &&
                isHovering &&
                flyout &&
                createPortal(
                    <div
                        aria-hidden="true"
                        style={{
                            position: 'fixed',
                            top: `${flyout.top}px`,
                            left: `${flyout.left}px`,
                            width: `${flyout.width}px`,
                            height: `${flyout.height}px`,
                            zIndex: 1000000,
                            overflow: 'hidden',
                            backgroundColor: '#ffffff',
                            pointerEvents: 'none',
                            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                        }}
                        className="rounded-md border border-light-white"
                    >
                        <img
                            src={src || PLACEHOLDER_IMAGE}
                            alt=""
                            onError={handleImageError}
                            style={{
                                display: 'block',
                                width: `${flyout.containerWidth * zoomScale}px`,
                                height: `${flyout.containerHeight * zoomScale}px`,
                                maxWidth: 'none',
                                maxHeight: 'none',
                                objectFit: 'cover',
                                userSelect: 'none',
                                transform: `translate3d(${-lensPos.x * zoomScale}px, ${-lensPos.y * zoomScale}px, 0)`,
                            }}
                        />
                    </div>,
                    document.body
                )}

            {/* Fullscreen Lightbox Modal rendered via portal */}
            {isMounted &&
                isLightboxOpen &&
                createPortal(
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={`${alt} image zoom`}
                        onClick={closeLightbox}
                        style={{
                            position: 'fixed',
                            inset: 0,
                            zIndex: 1000001,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            backgroundColor: 'rgba(0, 0, 0, 0.92)',
                            padding: '16px',
                        }}
                    >
                        {/* Top toolbar */}
                        <div
                            style={{
                                display: 'flex',
                                width: '100%',
                                maxWidth: '1152px',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '12px',
                                color: '#ffffff',
                            }}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                                {images.length > 1 && (
                                    <span
                                        style={{
                                            flexShrink: 0,
                                            borderRadius: '9999px',
                                            backgroundColor: 'rgba(255, 255, 255, 0.15)',
                                            padding: '4px 12px',
                                            fontSize: '12px',
                                            fontWeight: 500,
                                        }}
                                    >
                                        {safeLightboxIndex + 1} / {images.length}
                                    </span>
                                )}
                                <p className="truncate text-sm font-medium" style={{ color: 'rgba(255,255,255,0.9)' }}>
                                    {alt}
                                </p>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                                <button
                                    type="button"
                                    aria-label="Zoom out"
                                    disabled={lbScale <= 1}
                                    onClick={() => {
                                        setLbScale((s) => {
                                            const next = Math.max(1, Number((s - 0.5).toFixed(2)));
                                            if (next === 1) setLbPan({ x: 0, y: 0 });
                                            return next;
                                        });
                                    }}
                                    style={{
                                        display: 'flex',
                                        width: '36px',
                                        height: '36px',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        borderRadius: '9999px',
                                        backgroundColor: 'rgba(255, 255, 255, 0.16)',
                                        color: '#ffffff',
                                        opacity: lbScale <= 1 ? 0.4 : 1,
                                        cursor: lbScale <= 1 ? 'not-allowed' : 'pointer',
                                    }}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <circle cx="11" cy="11" r="8" />
                                        <path d="m21 21-4.3-4.3" />
                                        <path d="M8 11h6" />
                                    </svg>
                                </button>
                                <span style={{ minWidth: '52px', textAlign: 'center', fontSize: '12px', fontWeight: 600 }}>
                                    {Math.round(lbScale * 100)}%
                                </span>
                                <button
                                    type="button"
                                    aria-label="Zoom in"
                                    disabled={lbScale >= 4}
                                    onClick={() => setLbScale((s) => Math.min(4, Number((s + 0.5).toFixed(2))))}
                                    style={{
                                        display: 'flex',
                                        width: '36px',
                                        height: '36px',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        borderRadius: '9999px',
                                        backgroundColor: 'rgba(255, 255, 255, 0.16)',
                                        color: '#ffffff',
                                        opacity: lbScale >= 4 ? 0.4 : 1,
                                        cursor: lbScale >= 4 ? 'not-allowed' : 'pointer',
                                    }}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <circle cx="11" cy="11" r="8" />
                                        <path d="m21 21-4.3-4.3" />
                                        <path d="M11 8v6" />
                                        <path d="M8 11h6" />
                                    </svg>
                                </button>
                                <button
                                    type="button"
                                    aria-label="Close zoom view"
                                    onClick={closeLightbox}
                                    style={{
                                        display: 'flex',
                                        width: '36px',
                                        height: '36px',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        borderRadius: '9999px',
                                        backgroundColor: 'rgba(255, 255, 255, 0.16)',
                                        color: '#ffffff',
                                        marginLeft: '4px',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M18 6 6 18" />
                                        <path d="m6 6 12 12" />
                                    </svg>
                                </button>
                            </div>
                        </div>

                        {/* Center interactive image stage */}
                        <div
                            style={{
                                position: 'relative',
                                display: 'flex',
                                flex: 1,
                                width: '100%',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                                margin: '8px 0',
                            }}
                        >
                            {images.length > 1 && (
                                <button
                                    type="button"
                                    aria-label="Previous image"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        navigateLightbox(-1);
                                    }}
                                    style={{
                                        position: 'absolute',
                                        left: '12px',
                                        zIndex: 10,
                                        display: 'flex',
                                        width: '44px',
                                        height: '44px',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        borderRadius: '9999px',
                                        backgroundColor: 'rgba(255, 255, 255, 0.16)',
                                        color: '#ffffff',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="m15 18-6-6 6-6" />
                                    </svg>
                                </button>
                            )}

                            <div
                                onWheel={handleLightboxWheel}
                                onPointerDown={handleLightboxPointerDown}
                                onPointerMove={handleLightboxPointerMove}
                                onPointerUp={handleLightboxPointerUp}
                                onPointerCancel={handleLightboxPointerUp}
                                onClick={handleLightboxImageClick}
                                style={{
                                    position: 'relative',
                                    display: 'flex',
                                    maxHeight: '100%',
                                    maxWidth: '90vw',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    overflow: 'hidden',
                                    borderRadius: '8px',
                                    backgroundColor: '#ffffff',
                                    touchAction: 'none',
                                    cursor: lbScale > 1 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in',
                                }}
                            >
                                <img
                                    src={lightboxSrc}
                                    alt={alt}
                                    draggable={false}
                                    onError={handleImageError}
                                    style={{
                                        maxHeight: '72vh',
                                        maxWidth: '88vw',
                                        objectFit: 'contain',
                                        userSelect: 'none',
                                        transform: `translate3d(${lbPan.x}px, ${lbPan.y}px, 0) scale(${lbScale})`,
                                        transition: isDragging ? 'none' : 'transform 150ms ease-out',
                                    }}
                                />
                            </div>

                            {images.length > 1 && (
                                <button
                                    type="button"
                                    aria-label="Next image"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        navigateLightbox(1);
                                    }}
                                    style={{
                                        position: 'absolute',
                                        right: '12px',
                                        zIndex: 10,
                                        display: 'flex',
                                        width: '44px',
                                        height: '44px',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        borderRadius: '9999px',
                                        backgroundColor: 'rgba(255, 255, 255, 0.16)',
                                        color: '#ffffff',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="m9 18 6-6-6-6" />
                                    </svg>
                                </button>
                            )}
                        </div>

                        {/* Bottom thumbnail strip */}
                        {images.length > 1 ? (
                            <div
                                style={{
                                    display: 'flex',
                                    maxWidth: '100%',
                                    alignItems: 'center',
                                    gap: '8px',
                                    overflowX: 'auto',
                                    padding: '4px 0',
                                }}
                                onClick={(e) => e.stopPropagation()}
                            >
                                {images.map((img, idx) => (
                                    <button
                                        key={img + idx}
                                        type="button"
                                        aria-label={`View image ${idx + 1}`}
                                        onClick={() => selectLightboxIndex(idx)}
                                        style={{
                                            width: '56px',
                                            height: '56px',
                                            flexShrink: 0,
                                            overflow: 'hidden',
                                            borderRadius: '6px',
                                            border: idx === safeLightboxIndex ? '2px solid #1F5DA0' : '2px solid rgba(255,255,255,0.3)',
                                            opacity: idx === safeLightboxIndex ? 1 : 0.65,
                                            cursor: 'pointer',
                                        }}
                                    >
                                        <img
                                            src={img}
                                            alt=""
                                            onError={handleImageError}
                                            className="h-full w-full object-cover"
                                        />
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <p style={{ fontSize: '12px', color: 'rgba(255, 255, 255, 0.65)' }}>
                                Scroll or click image to zoom • Drag to pan • Press Esc to close
                            </p>
                        )}
                    </div>,
                    document.body
                )}
        </>
    );
}
