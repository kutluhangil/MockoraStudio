/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

export interface Asset {
  id: string;
  type: 'logo' | 'product';
  name: string;
  data: string; // Base64
  mimeType: string;
}

export interface PlacedLayer {
  uid: string; // unique instance id
  type?: 'image' | 'text';
  assetId?: string; // Optional for text layers
  text?: string;
  fontFamily?: string;
  fill?: string;
  textAlign?: 'left' | 'center' | 'right';
  curve?: number; // 0 for straight, positive/negative for curve
  strokeColor?: string;
  strokeWidth?: number;
  textBgColor?: string;
  textBgPadding?: number;
  textBgRadius?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  x: number; // percentage 0-100
  y: number; // percentage 0-100
  scale: number; // 1 = 100%
  scaleX?: number;
  scaleY?: number;
  rotation: number;
  opacity?: number;
  blendMode?: 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'color-burn' | 'hard-light' | 'soft-light' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity';
  isLocked?: boolean;
  groupId?: string;
  aspectLocked?: boolean;
}

export interface CustomFont {
  name: string;
  url: string;
}

export interface Template {
  id: string;
  name: string;
  layers: PlacedLayer[];
  productId?: string;
}

export interface GeneratedMockup {
  id: string;
  imageUrl: string;
  prompt: string;
  createdAt: number;
  layers?: PlacedLayer[]; // Store layout used
  productId?: string;
}

export interface MockupLayerInput {
  asset?: Asset;
  placement: PlacedLayer;
}

export interface ProductStyleOptions {
  color?: string;
  gradientEnabled?: boolean;
  gradientType?: 'linear' | 'radial';
  gradientColor1?: string;
  gradientColor2?: string;
  gradientAngle?: number;
}

export type AppView = 'landing' | 'dashboard' | 'assets' | 'studio' | 'gallery';

export interface LoadingState {
  isGenerating: boolean;
  message: string;
}
