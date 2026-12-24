import type { ReactNode } from 'react'
import type { HeroBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SidebarBrandMarkOwnerProps, SidebarBrandNameOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { BrandKey } from './locales.ts'

/**
 * Render the H monogram: two stems and a crossbar in the current text color.
 * @param props - the requested square edge in pixels.
 * @returns the decorative monogram.
 */
export function HarnessMonogram({ size }: { size: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 5h3.5v14H6zM14.5 5H18v14h-3.5zM9.5 10.25h5v3.5h-5z" fill="currentColor" />
    </svg>
  )
}

/**
 * Render the sidebar mark: the monogram in the collapsed rail, where it is the only brand content, and nothing beside
 * the expanded name.
 * @param props - the host's mark size and placement.
 * @returns the monogram, or nothing.
 */
export function HarnessBrandMark({ size, placement }: SidebarBrandMarkOwnerProps): ReactNode {
  return placement === 'rail' ? <HarnessMonogram size={size} /> : null
}

/** Props of {@link HarnessBrandName}. */
export interface HarnessBrandNameProps extends SidebarBrandNameOwnerProps {
  /** This package's copy. */
  t: (key: BrandKey) => string
}

/**
 * Render the sidebar name as text.
 * @param props - the package copy.
 * @returns the product name.
 */
export function HarnessBrandName({ t }: HarnessBrandNameProps): ReactNode {
  return <span>{t('brand.name')}</span>
}

/**
 * Leave the blank home's headline without a mark.
 * @param _props - the hero mark size, unused.
 * @returns nothing.
 */
export function NoHeroMark(_props: HeroBrandMarkOwnerProps): ReactNode {
  return null
}
