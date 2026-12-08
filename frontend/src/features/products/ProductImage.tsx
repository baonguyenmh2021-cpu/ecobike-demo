import { useEffect, useState } from 'react';

function resolveLocalProductArtwork(src: string, alt: string): string {
  if (src !== '/assets/images/product-placeholder.webp') {
    return src;
  }
  const normalized = alt.toLowerCase();
  if (normalized.includes('trẻ em')) {
    return '/assets/images/kids-bike.webp';
  }
  if (normalized.includes('xe máy điện')) {
    return '/assets/images/electric-scooter.webp';
  }
  if (
    normalized.includes('địa hình') ||
    normalized.includes('thể thao') ||
    normalized.includes('xe đua') ||
    normalized.includes('xe gấp')
  ) {
    return '/assets/images/mountain-bike.webp';
  }
  if (
    normalized.includes('mũ') ||
    normalized.includes('phanh') ||
    normalized.includes('phụ tùng') ||
    normalized.includes('phụ kiện') ||
    normalized.includes('bơm') ||
    normalized.includes('khóa') ||
    normalized.includes('đèn') ||
    normalized.includes('sạc') ||
    normalized.includes('ắc quy')
  ) {
    return '/assets/images/accessory-gear.webp';
  }
  return src;
}

export default function ProductImage({
  src,
  alt,
  compact = false,
}: {
  src: string | null | undefined;
  alt: string;
  compact?: boolean;
}) {
  const resolvedSrc = src ? resolveLocalProductArtwork(src, alt) : src;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  if (!resolvedSrc || failed) {
    return (
      <span
        className={compact ? 'image-fallback compact' : 'image-fallback'}
        aria-label={`${alt}: chưa có ảnh`}
      >
        {compact ? 'Ảnh' : 'EcoBike'}
      </span>
    );
  }

  return <img src={resolvedSrc} alt={alt} onError={() => setFailed(true)} />;
}
