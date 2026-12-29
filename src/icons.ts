import {
  ArrowDownUp, Blend, BookmarkPlus, Brush, Camera, Contrast, createElement, Dices, Download, Droplets, Frame,
  ImagePlus, Layers, Minus, Mountain, Paintbrush, Palette, Plus, Printer, RotateCcw, Share, ShoppingBasket,
  SlidersHorizontal, SquareSplitHorizontal, Sun, Thermometer, Wind, X,
} from 'lucide'

const icons = {
  basket: ShoppingBasket,
  body: Mountain,
  brush: Brush,
  camera: Camera,
  compare: SquareSplitHorizontal,
  contrast: Contrast,
  dice: Dices,
  download: Download,
  frame: Frame,
  image: ImagePlus,
  keep: BookmarkPlus,
  layers: Layers,
  light: Sun,
  mess: Wind,
  minus: Minus,
  order: ArrowDownUp,
  palette: Palette,
  plus: Plus,
  printer: Printer,
  remove: X,
  reset: RotateCcw,
  share: Share, ShoppingBasket,
  sliders: SlidersHorizontal,
  stroke: Paintbrush,
  vibrancy: Droplets,
  warmth: Thermometer,
  wet: Blend,
}

export type Icon = keyof typeof icons

export const icon = (name: Icon) =>
  createElement(icons[name], { width: 18, height: 18, 'stroke-width': 2, 'aria-hidden': 'true' })

/** Puts an icon in each place in the page that asks for one. */
export function placeIcons() {
  for (const place of document.querySelectorAll<HTMLElement>('i[data-icon]')) {
    place.replaceWith(icon(place.dataset.icon as Icon))
  }
}
