// components/FbPixelTracker.tsx
'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { fbTrack, initFacebookPixel } from '@/utils/fbpixel';

export default function FbPixelTracker(): null {
  const pathname = usePathname();
  const isFirstRender = useRef(true);

  useEffect(() => {
    initFacebookPixel();
  }, []);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    fbTrack('PageView');
  }, [pathname]);

  return null;
}
