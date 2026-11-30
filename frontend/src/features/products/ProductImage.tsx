import { useEffect, useState } from 'react';

export default function ProductImage({ src, alt, compact = false }: {
  src: string | null | undefined; alt: string; compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <span className={compact ? 'image-fallback compact' : 'image-fallback'} aria-label={`${alt}: chưa có ảnh`}>{compact ? 'Ảnh' : 'EcoBike'}</span>;
  return <img src={src} alt={alt} onError={() => setFailed(true)} />;
}
