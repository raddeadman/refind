import { ImageOffIcon } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import { apiBlob } from '@/api/fetcher'
import { getGetPhotoQueryKey, getGetPhotoUrl } from '@/api/generated/items/items'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/** One item photo (reporter, officers and admins only), loaded with the JWT. */
export function ItemPhoto({ photoId, alt, className }: { photoId: string; alt: string; className?: string }) {
  const { data, isError } = useQuery({
    queryKey: getGetPhotoQueryKey(photoId),
    queryFn: ({ signal }) => apiBlob(getGetPhotoUrl(photoId), signal),
    staleTime: 60 * 60 * 1000, // the API caches photos for an hour too
    retry: false,
  })
  const url = useMemo(() => (data ? URL.createObjectURL(data) : null), [data])
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url)
  }, [url])

  if (isError) {
    return (
      <div className={cn('flex items-center justify-center rounded-lg bg-muted text-muted-foreground', className)}>
        <ImageOffIcon className="size-5" aria-label="Photo unavailable" />
      </div>
    )
  }
  if (!url) return <Skeleton className={cn('rounded-lg', className)} />
  return <img src={url} alt={alt} className={cn('rounded-lg object-cover', className)} />
}
